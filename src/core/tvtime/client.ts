/**
 * Runtime-agnostic TV Time (Toze Labs) v2 client.
 *
 * Works two ways with the same code:
 *   - direct  (Node/CLI, Workers) → `baseUrl: "https://api2.tozelabs.com/v2"`,
 *     where we also spoof the browser-only `Origin`/`User-Agent` headers;
 *   - proxied (browser SPA)       → `baseUrl: "/tv"`, where the Pages Function
 *     adds those forbidden headers and we send `x-proxy-key` instead.
 *
 * A faithful port of the reference `client.py`: JWT-derived user id, the five
 * common query params, and a 4-try retry that backs off on 5xx/transport errors
 * but surfaces 4xx immediately.
 */

import { defaultSleep, type FetchLike, type Sleep } from "../runtime";
import { type JwtClaims, jwtClaimsSchema } from "../types";

export const TVTIME_API_BASE = "https://api2.tozelabs.com/v2";
export const TVTIME_AUTH_BASE = "https://auth.tvtime.com/v1";

// A browser `fetch` is forbidden to set these; the direct client (below) and the
// `/tv` proxy Function both inject the same pair, so it lives here once.
export const TVTIME_WEB_ORIGIN = "https://app.tvtime.com";
export const TVTIME_DESKTOP_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0 Safari/537.36";

const DEFAULT_RETRIES = 4;

/** Decode a JWT payload (no signature check — we only need the claims). */
export function decodeJwt(token: string): JwtClaims {
  try {
    const payload = token.split(".")[1];
    if (!payload) throw new Error("missing payload segment");
    const b64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
    return jwtClaimsSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`Not a valid JWT access token: ${reason}`);
  }
}

/** The five query params the TV Time web app sends on every v2 call. */
function tvTimeCommonParams(
  options: {
    lang?: string;
    timezone?: string;
    countryCode?: string;
    source?: string;
    version?: string;
  } = {},
): Record<string, string> {
  return {
    lang: options.lang ?? "en",
    timezone: options.timezone ?? "America/Chicago",
    country_code: options.countryCode ?? "us",
    source: options.source ?? "web",
    version: options.version ?? "2025082201",
  };
}

/**
 * Headers that make a request look like the TV Time web app rather than an
 * anonymous script. A browser `fetch` is forbidden to set `Origin`/`User-Agent`,
 * so we add them only when hitting an absolute upstream directly (Node/Worker);
 * through the same-origin proxy the `/tv` Function injects them and we send the
 * `x-proxy-key` passphrase instead.
 */
export function tvTimeImpersonationHeaders(
  baseUrl: string,
  options: { userAgent?: string; proxyKey?: string } = {},
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (/^https?:\/\//i.test(baseUrl)) {
    headers["Origin"] = TVTIME_WEB_ORIGIN;
    headers["User-Agent"] = options.userAgent ?? TVTIME_DESKTOP_USER_AGENT;
  }
  if (options.proxyKey) headers["x-proxy-key"] = options.proxyKey;
  return headers;
}

class TvTimeError extends Error {
  readonly status: number;
  readonly url: string;
  readonly body: string;

  constructor(status: number, url: string, body = "") {
    super(`HTTP ${status} for ${url} :: ${body.slice(0, 160)}`);
    this.name = "TvTimeError";
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

interface TvTimeClientOptions {
  baseUrl: string;
  token: string;
  fetch?: FetchLike;
  /** Sent as `x-proxy-key` when talking to the same-origin proxy. */
  proxyKey?: string;
  lang?: string;
  timezone?: string;
  countryCode?: string;
  source?: string;
  version?: string;
  userAgent?: string;
  /** Injectable for tests; defaults to `setTimeout`-based sleep. */
  sleep?: Sleep;
}

export class TvTimeClient {
  readonly userId: string;
  readonly username: string;
  readonly claims: JwtClaims;
  readonly baseUrl: string;

  private readonly fetchFn: FetchLike;
  private readonly sleep: Sleep;
  private readonly common: Record<string, string>;
  private readonly headers: Record<string, string>;

  constructor(options: TvTimeClientOptions) {
    const token = options.token.trim();
    this.claims = decodeJwt(token);
    this.userId = this.claims.id != null ? String(this.claims.id) : "";
    if (!this.userId) {
      throw new Error("Token has no user id claim; is it a TV Time access token?");
    }
    this.username = this.claims.username ?? this.userId;
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.sleep = options.sleep ?? defaultSleep;
    this.common = tvTimeCommonParams(options);
    this.headers = {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...tvTimeImpersonationHeaders(this.baseUrl, {
        userAgent: options.userAgent,
        proxyKey: options.proxyKey,
      }),
    };
  }

  private buildUrl(path: string, params?: Record<string, string | number>): string {
    const search = new URLSearchParams(this.common);
    if (params) {
      for (const [key, value] of Object.entries(params)) search.set(key, String(value));
    }
    return `${this.baseUrl}/${path.replace(/^\/+/, "")}?${search.toString()}`;
  }

  /**
   * `GET {base}/{path}`. Retries 5xx / network / decode failures (the backend is
   * flaky mid-shutdown) with `1500·(attempt+1)` ms backoff; 4xx is deterministic
   * and surfaces immediately.
   */
  async get(
    path: string,
    params?: Record<string, string | number>,
    tries = DEFAULT_RETRIES,
  ): Promise<unknown> {
    const url = this.buildUrl(path, params);
    let last: TvTimeError | undefined;
    for (let attempt = 0; attempt < tries; attempt++) {
      let response: Response;
      try {
        response = await this.fetchFn(url, { headers: this.headers });
      } catch (err) {
        last = new TvTimeError(0, url, err instanceof Error ? err.message : String(err));
        await this.sleep(1500 * (attempt + 1));
        continue;
      }
      if (response.ok) {
        try {
          return (await response.json()) as unknown;
        } catch (err) {
          last = new TvTimeError(0, url, err instanceof Error ? err.message : String(err));
          await this.sleep(1500 * (attempt + 1));
          continue;
        }
      }
      const body = await safeText(response);
      if (response.status >= 400 && response.status < 500) {
        throw new TvTimeError(response.status, url, body);
      }
      last = new TvTimeError(response.status, url, body);
      await this.sleep(1500 * (attempt + 1));
    }
    throw last ?? new TvTimeError(0, url, "unknown error");
  }
}

async function safeText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return "";
  }
}
