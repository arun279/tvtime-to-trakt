/// <reference types="@cloudflare/workers-types" />

/**
 * Same-origin pass-through proxy to the TV Time v2 API.
 *
 * TV Time returns no `Access-Control-Allow-Origin`, so a browser cannot read its
 * responses directly. This Function rebuilds the upstream URL from the catch-all
 * path + query string, forwards the caller's method, body and `Authorization`,
 * and injects the `Origin` + `User-Agent` a browser `fetch` is forbidden to set
 * (the upstream rejects requests without them). Exactly one subrequest per
 * invocation; the upstream host is fixed, so this is a relay, not an open proxy.
 * Nothing is parsed, stored or logged.
 */

import {
  TVTIME_API_BASE,
  TVTIME_DESKTOP_USER_AGENT,
  TVTIME_WEB_ORIGIN,
} from "../../src/core/index";

export const onRequest: PagesFunction = async ({ request, params }) => {
  const rawPath = params["path"] ?? "";
  const segments = Array.isArray(rawPath) ? rawPath : [rawPath];
  const { search } = new URL(request.url);
  const upstreamUrl = `${TVTIME_API_BASE}/${segments.filter(Boolean).join("/")}${search}`;

  const headers = new Headers();
  const authorization = request.headers.get("Authorization");
  if (authorization) headers.set("Authorization", authorization);
  const contentType = request.headers.get("Content-Type");
  if (contentType) headers.set("Content-Type", contentType);
  headers.set("Accept", request.headers.get("Accept") ?? "application/json");
  headers.set("Origin", TVTIME_WEB_ORIGIN);
  headers.set("User-Agent", TVTIME_DESKTOP_USER_AGENT);

  const init: RequestInit = { method: request.method, headers };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
  }

  const upstream = await fetch(upstreamUrl, init);

  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  const upstreamType = upstream.headers.get("Content-Type");
  if (upstreamType) responseHeaders.set("Content-Type", upstreamType);
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
};

export const onRequestOptions: PagesFunction = () =>
  new Response(null, {
    status: 204,
    headers: { Allow: "GET, POST, OPTIONS", "Cache-Control": "no-store" },
  });
