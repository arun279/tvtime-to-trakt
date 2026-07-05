/// <reference types="@cloudflare/workers-types" />

/**
 * Single Worker entry for the Workers-with-static-assets deploy (this account's
 * API token has Workers access but not Pages). It does exactly what the two
 * Pages Functions do — proxy the TV Time API, exchange the Trakt OAuth code —
 * and hands everything else to the static SPA via the ASSETS binding. Shared
 * constants come from src/core so nothing is duplicated with the app.
 */

import { z } from "zod";
import {
  TRAKT_API_BASE,
  TRAKT_USER_AGENT,
  TVTIME_API_BASE,
  TVTIME_AUTH_BASE,
  TVTIME_DESKTOP_USER_AGENT,
  TVTIME_WEB_ORIGIN,
} from "../src/core";

interface Env {
  ASSETS: Fetcher;
  TRAKT_CLIENT_ID?: string;
  TRAKT_CLIENT_SECRET?: string;
}

const tokenRequestSchema = z.union([
  z.object({ code: z.string().min(1), redirect_uri: z.string().url() }),
  z.object({ device_code: z.string().min(1) }),
]);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/tv/")) {
      return proxyPassThrough(request, upstreamFor(TVTIME_API_BASE, url, "/tv/"));
    }
    if (url.pathname.startsWith("/auth/")) {
      return proxyPassThrough(request, upstreamFor(TVTIME_AUTH_BASE, url, "/auth/"));
    }
    if (url.pathname === "/trakt/token") return traktToken(request, env);
    return env.ASSETS.fetch(request);
  },
};

/** Rebuild the upstream URL by swapping the SPA proxy prefix for the real host. */
function upstreamFor(base: string, url: URL, prefix: string): string {
  return `${base}/${url.pathname.slice(prefix.length)}${url.search}`;
}

/**
 * Same-origin pass-through to a TV Time host (neither api2.tozelabs.com nor
 * auth.tvtime.com sends a CORS header, so the browser can't call them directly).
 * Forwards method/body/Authorization + the app-version header, injects the
 * browser-only Origin/User-Agent, and streams the reply through un-cached.
 */
async function proxyPassThrough(request: Request, upstream: string): Promise<Response> {
  const headers = new Headers();
  const authorization = request.headers.get("Authorization");
  if (authorization) headers.set("Authorization", authorization);
  const contentType = request.headers.get("Content-Type");
  if (contentType) headers.set("Content-Type", contentType);
  const appVersion = request.headers.get("app-version");
  if (appVersion) headers.set("app-version", appVersion);
  headers.set("Accept", request.headers.get("Accept") ?? "application/json");
  headers.set("Origin", TVTIME_WEB_ORIGIN);
  headers.set("User-Agent", TVTIME_DESKTOP_USER_AGENT);

  const init: RequestInit = { method: request.method, headers };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(upstream, init);
  } catch (err) {
    return json({ error: "proxy_fetch_failed", detail: String(err), upstream }, 502);
  }
  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  const upstreamType = upstreamResponse.headers.get("Content-Type");
  if (upstreamType) responseHeaders.set("Content-Type", upstreamType);
  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}

/** The Trakt OAuth code/device -> token exchange (client_secret stays server-side). */
async function traktToken(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const { TRAKT_CLIENT_ID: clientId, TRAKT_CLIENT_SECRET: clientSecret } = env;
  if (!clientId || !clientSecret) return json({ error: "server_misconfigured" }, 500);

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const parsed = tokenRequestSchema.safeParse(payload);
  if (!parsed.success) return json({ error: "invalid_request" }, 400);
  const input = parsed.data;

  const body =
    "code" in input
      ? {
          grant_type: "authorization_code",
          code: input.code,
          redirect_uri: input.redirect_uri,
          client_id: clientId,
          client_secret: clientSecret,
        }
      : { code: input.device_code, client_id: clientId, client_secret: clientSecret };
  const path = "code" in input ? "/oauth/token" : "/oauth/device/token";

  const upstream = await fetch(`${TRAKT_API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": TRAKT_USER_AGENT },
    body: JSON.stringify(body),
  });
  const token = await upstream.json().catch(() => null);
  return json(token, upstream.status);
}

function json(data: unknown, status: number): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
