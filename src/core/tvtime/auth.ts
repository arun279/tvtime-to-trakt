/**
 * Email/password sign-in for TV Time (Toze Labs v2).
 *
 * The CLI is token-only (a pasted `flutter.jwtToken`); the browser wizard needs
 * the credential path (design §3.5 step 1). `POST {baseUrl}/signin` with a body
 * of `{ username, password }`, carrying the same web-app query params and
 * Origin/User-Agent impersonation as {@link TvTimeClient} (reused, not
 * duplicated) so the upstream treats it like the real web client.
 *
 * SUCCESS SHAPE IS UNVERIFIED UNTIL PRODUCTION: this session could capture only
 * the failure response (HTTP 401 `{"result":"KO","message":"Can not log-in"}`),
 * never a valid login, so the token is read defensively — the `Authorization`
 * response header first (the upstream's CORS exposes `Authorization`), then the
 * common body fields a v2 auth response might carry.
 */

import type { FetchLike } from "../runtime";
import { tvTimeCommonParams, tvTimeImpersonationHeaders } from "./client";

interface SignInParams {
  email: string;
  password: string;
  /** Absolute upstream (`https://api2.tozelabs.com/v2`) or the SPA proxy (`/tv`). */
  baseUrl: string;
  fetch?: FetchLike;
  /** Shared passphrase for the same-origin `/tv` proxy. */
  proxyKey?: string;
}

interface SignInResult {
  token: string;
  /**
   * Whatever profile the response carried, if any. The caller reads identity
   * (id, username) from the token's own JWT claims, so this is supplementary.
   */
  user?: unknown;
}

/** A sign-in the upstream rejected, or that returned no usable token. */
export class SignInError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "SignInError";
    this.status = status;
  }
}

export async function signIn(params: SignInParams): Promise<SignInResult> {
  const fetchFn = params.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const base = params.baseUrl.replace(/\/+$/, "");
  const url = `${base}/signin?${new URLSearchParams(tvTimeCommonParams()).toString()}`;

  const response = await fetchFn(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...tvTimeImpersonationHeaders(params.baseUrl, { proxyKey: params.proxyKey }),
    },
    body: JSON.stringify({ username: params.email, password: params.password }),
  });

  const body = await readJson(response);
  if (!response.ok) {
    throw new SignInError(
      response.status === 401
        ? "We couldn't sign in — check your email and password."
        : "We couldn't reach TV Time to sign you in. Please try again in a moment.",
      response.status,
    );
  }

  const token = tokenFrom(response, body);
  if (!token) {
    throw new SignInError(
      "TV Time accepted the sign-in but returned no usable token. Paste your token instead.",
      response.status,
    );
  }
  return { token, user: userFrom(body) };
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => "");
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Header first (CORS-exposed), then `token` / `access_token` / a nested user token. */
function tokenFrom(response: Response, body: unknown): string | undefined {
  const header = response.headers.get("Authorization");
  if (header) {
    const bare = header.replace(/^Bearer\s+/i, "").trim();
    if (bare) return bare;
  }
  if (!isRecord(body)) return undefined;
  const top = firstString(body["token"], body["access_token"]);
  if (top) return top;
  const user = body["user"];
  return isRecord(user) ? firstString(user["token"], user["access_token"]) : undefined;
}

function userFrom(body: unknown): unknown {
  if (!isRecord(body)) return undefined;
  return "user" in body ? body["user"] : body;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}
