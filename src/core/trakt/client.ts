/**
 * Runtime-agnostic Trakt client (port of `trakt.py`'s `TraktClient`).
 *
 * Two auth paths, one sync surface:
 *   - `authorizeDevice()` — OAuth device flow for the CLI (needs `clientSecret`;
 *     the user pastes an 8-char code at trakt.tv/activate);
 *   - `exchangeCode()` / `setToken()` — for the browser, where the secret-
 *     injecting `/trakt/token` Pages Function performs the exchange and the SPA
 *     only ever holds the resulting access token.
 *
 * Sync calls go straight to `api.trakt.tv` (it sends permissive CORS), batched
 * 100 shows per POST and paced ≥1 s to respect the write rate limit.
 */

import { z } from "zod";
import { defaultSleep, type FetchLike, type Sleep } from "../runtime";
import type { TraktShow, TraktWatchlistShow } from "../types";

export const TRAKT_API_BASE = "https://api.trakt.tv";

/**
 * Trakt's API is behind Cloudflare, which 403s any request with a blank/absent
 * User-Agent before the app is reached — and Trakt's docs ask apps to identify
 * themselves. Browsers set this automatically (so it's ignored there), but
 * Node/undici and Workers send none, so we set it explicitly.
 */
export const TRAKT_USER_AGENT = "tvtime-to-trakt/1.0";

const SHOWS_PER_POST = 100;
const DEVICE_PENDING = 400;

const deviceCodeSchema = z
  .object({
    device_code: z.string(),
    user_code: z.string(),
    verification_url: z.string(),
    expires_in: z.number(),
    interval: z.number().optional(),
  })
  .passthrough();

const tokenSchema = z.object({ access_token: z.string() }).passthrough();

const syncHistoryResponseSchema = z
  .object({
    added: z.object({ episodes: z.number().optional() }).passthrough().optional(),
    not_found: z
      .object({ shows: z.array(z.unknown()).optional() })
      .passthrough()
      .optional(),
  })
  .passthrough();

export class TraktError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TraktError";
  }
}

export interface DeviceAuthorization {
  verificationUrl: string;
  userCode: string;
}

export interface SyncHistoryResult {
  added_episodes: number;
  not_found_shows: unknown[];
}

interface TraktClientOptions {
  clientId: string;
  /** Required for the CLI device flow; never shipped to the browser. */
  clientSecret?: string;
  /** Direct Trakt API base for sync + device flow. */
  apiBaseUrl?: string;
  /** Web only: the `/trakt/token` Function that injects the secret. */
  tokenEndpoint?: string;
  fetch?: FetchLike;
  sleep?: Sleep;
}

export class TraktClient {
  private readonly clientId: string;
  private readonly clientSecret?: string;
  private readonly apiBaseUrl: string;
  private readonly tokenEndpoint?: string;
  private readonly fetchFn: FetchLike;
  private readonly sleep: Sleep;
  private token: string | null = null;

  constructor(options: TraktClientOptions) {
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.apiBaseUrl = (options.apiBaseUrl ?? TRAKT_API_BASE).replace(/\/+$/, "");
    this.tokenEndpoint = options.tokenEndpoint;
    this.fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.sleep = options.sleep ?? defaultSleep;
  }

  get accessToken(): string | null {
    return this.token;
  }

  /** Adopt a token minted elsewhere (e.g. the web `/trakt/token` exchange). */
  setToken(token: string): void {
    this.token = token;
  }

  /**
   * OAuth device flow: post `/oauth/device/code`, hand the user the code via
   * `onPrompt`, then poll `/oauth/device/token` until authorized or expired.
   */
  async authorizeDevice(onPrompt: (auth: DeviceAuthorization) => void): Promise<string> {
    if (!this.clientSecret) throw new TraktError("device flow requires a client secret");

    const start = await this.call("/oauth/device/code", { client_id: this.clientId }, false);
    if (start.status !== 200) {
      throw new TraktError(`could not start device auth: HTTP ${start.status}`);
    }
    const device = deviceCodeSchema.parse(start.data);
    onPrompt({ verificationUrl: device.verification_url, userCode: device.user_code });

    const interval = device.interval ?? 5;
    for (let waited = 0; waited < device.expires_in; waited += interval) {
      await this.sleep(interval * 1000);
      const poll = await this.call(
        "/oauth/device/token",
        { code: device.device_code, client_id: this.clientId, client_secret: this.clientSecret },
        false,
      );
      if (poll.status === 200) {
        this.token = tokenSchema.parse(poll.data).access_token;
        return this.token;
      }
      if (poll.status !== DEVICE_PENDING) {
        throw new TraktError(`authorization failed: HTTP ${poll.status}`);
      }
    }
    throw new TraktError("authorization timed out");
  }

  /** Web flow: POST the redirect `code` to `/trakt/token`, adopt the token. */
  async exchangeCode(code: string, redirectUri?: string): Promise<string> {
    if (!this.tokenEndpoint) throw new TraktError("no token endpoint configured");
    const body = redirectUri ? { code, redirect_uri: redirectUri } : { code };
    const response = await this.fetchFn(this.tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new TraktError(`token exchange failed: HTTP ${response.status}`);
    this.token = tokenSchema.parse(await response.json()).access_token;
    return this.token;
  }

  /** POST `/sync/history` in batches of 100 shows, paced ≥1 s between batches. */
  async syncHistory(
    shows: readonly TraktShow[],
    onBatch?: (batch: { index: number; total: number; added: number }) => void,
  ): Promise<SyncHistoryResult> {
    const batches = chunk(shows, SHOWS_PER_POST);
    let added = 0;
    const notFound: unknown[] = [];
    let index = 0;
    for (const batch of batches) {
      index += 1;
      const { status, data } = await this.call("/sync/history", { shows: batch });
      if (status !== 200 && status !== 201) {
        throw new TraktError(`/sync/history failed: HTTP ${status}`);
      }
      const parsed = syncHistoryResponseSchema.parse(data);
      const episodes = parsed.added?.episodes ?? 0;
      added += episodes;
      notFound.push(...(parsed.not_found?.shows ?? []));
      onBatch?.({ index, total: batches.length, added: episodes });
      await this.sleep(1000);
    }
    return { added_episodes: added, not_found_shows: notFound };
  }

  async syncWatchlist(shows: readonly TraktWatchlistShow[]): Promise<unknown> {
    const { status, data } = await this.call("/sync/watchlist", { shows });
    if (status !== 200 && status !== 201) {
      throw new TraktError(`/sync/watchlist failed: HTTP ${status}`);
    }
    return data;
  }

  private async call(
    path: string,
    body?: unknown,
    authed = true,
  ): Promise<{ status: number; data: unknown }> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "trakt-api-version": "2",
      "trakt-api-key": this.clientId,
      "User-Agent": TRAKT_USER_AGENT,
    };
    if (authed && this.token) headers["Authorization"] = `Bearer ${this.token}`;
    const init: RequestInit = {
      method: body !== undefined ? "POST" : "GET",
      headers,
    };
    if (body !== undefined) init.body = JSON.stringify(body);

    const response = await this.fetchFn(`${this.apiBaseUrl}${path}`, init);
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return { status: response.status, data };
  }
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
