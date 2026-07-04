/**
 * Email/password sign-in for TV Time — the real, verified two-step flow.
 *
 * TV Time's login is not a single call, and it is NOT `POST /v2/signin` (that
 * endpoint only ever answers "Can not log-in"). The flow captured from the live
 * app is:
 *
 *   1. Mint a throwaway anonymous session: `POST {tvBaseUrl}/user` with an empty
 *      JSON body returns a `tvst_access_token` (the caller credential for step 2).
 *   2. Log in with that anon token as a Bearer credential:
 *      `POST {authBaseUrl}/login` with `{ username, password }` returns the real
 *      user JWT in `data.jwt_token` — the same token {@link TvTimeClient} uses
 *      for the export, so the rest of the flow is unchanged.
 *
 * Neither host is reachable from a browser directly (no CORS), so the SPA passes
 * the Worker proxy bases (`/tv`, `/auth`); the Node CLI passes the absolute
 * upstreams. `x-signature` is not enforced, so it is not sent.
 */

import type { FetchLike } from "../runtime";
import { tvTimeImpersonationHeaders } from "./client";

/** The client app-version TV Time sends; the login host expects it on the header. */
const TVTIME_APP_VERSION = "2025082201";

/** Shown for a login the host rejected — never leaks which field was wrong. */
const BAD_CREDENTIALS_MESSAGE = "We couldn't sign in — check your email and password.";

interface SignInParams {
  email: string;
  password: string;
  /** Toze Labs API base: `https://api2.tozelabs.com/v2` (Node) or `/tv` (SPA). */
  tvBaseUrl: string;
  /** Auth host base: `https://auth.tvtime.com/v1` (Node) or `/auth` (SPA). */
  authBaseUrl: string;
  fetch?: FetchLike;
}

/** A sign-in the upstream rejected, or that could not be started. */
export class SignInError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "SignInError";
    this.status = status;
  }
}

export async function signIn(params: SignInParams): Promise<{ token: string }> {
  const fetchFn = params.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const anonToken = await mintAnonSession(fetchFn, params.tvBaseUrl);
  const token = await login(fetchFn, params.authBaseUrl, anonToken, params.email, params.password);
  return { token };
}

/** Step 1: create an anonymous user; take its `tvst_access_token`. */
async function mintAnonSession(fetchFn: FetchLike, tvBaseUrl: string): Promise<string> {
  const response = await fetchFn(`${trimBase(tvBaseUrl)}/user`, {
    method: "POST",
    headers: authHeaders(tvBaseUrl),
    body: "{}",
  });
  const body = await readJson(response);
  const token = isRecord(body) ? asString(body["tvst_access_token"]) : undefined;
  if (!response.ok || !token) {
    throw new SignInError(
      "We couldn't start sign-in with TV Time. Please try again in a moment.",
      response.status,
    );
  }
  return token;
}

/** Step 2: exchange credentials (behind the anon Bearer) for the real user JWT. */
async function login(
  fetchFn: FetchLike,
  authBaseUrl: string,
  anonToken: string,
  email: string,
  password: string,
): Promise<string> {
  const response = await fetchFn(`${trimBase(authBaseUrl)}/login`, {
    method: "POST",
    headers: { ...authHeaders(authBaseUrl), Authorization: `Bearer ${anonToken}` },
    body: JSON.stringify({ username: email, password }),
  });
  const token = loginToken(await readJson(response));
  if (!token) throw new SignInError(BAD_CREDENTIALS_MESSAGE, response.status);
  return token;
}

/** The success envelope: `{ status: "success", data: { jwt_token } }`. */
function loginToken(body: unknown): string | undefined {
  if (!isRecord(body) || body["status"] !== "success") return undefined;
  const data = body["data"];
  return isRecord(data) ? asString(data["jwt_token"]) : undefined;
}

function authHeaders(baseUrl: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Accept: "application/json",
    "app-version": TVTIME_APP_VERSION,
    ...tvTimeImpersonationHeaders(baseUrl),
  };
}

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}
