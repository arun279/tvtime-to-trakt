/// <reference types="@cloudflare/workers-types" />

/**
 * POST-only Trakt OAuth token exchange — the one step that must carry
 * `client_secret`, kept server-side so it never reaches the browser.
 *
 *   - `{ code, redirect_uri }` → authorization-code grant at `/oauth/token`;
 *   - `{ device_code }`        → device-flow poll at `/oauth/device/token`.
 *
 * Trakt's status and JSON are forwarded verbatim (the browser needs the status
 * to keep polling the device flow); the secret is never echoed or logged.
 */

import { z } from "zod";
import { TRAKT_API_BASE } from "../../src/core/index";

interface Env {
  TRAKT_CLIENT_ID: string;
  TRAKT_CLIENT_SECRET: string;
}

const requestSchema = z.union([
  z.object({ code: z.string().min(1), redirect_uri: z.string().url() }),
  z.object({ device_code: z.string().min(1) }),
]);

function json(data: unknown, status: number): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const clientId = env.TRAKT_CLIENT_ID;
  const clientSecret = env.TRAKT_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return json({ error: "server_misconfigured" }, 500);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    return json({ error: "invalid_request" }, 400);
  }
  const input = parsed.data;

  let path: string;
  let body: Record<string, string>;
  if ("code" in input) {
    path = "/oauth/token";
    body = {
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirect_uri,
      client_id: clientId,
      client_secret: clientSecret,
    };
  } else {
    path = "/oauth/device/token";
    body = { code: input.device_code, client_id: clientId, client_secret: clientSecret };
  }

  const upstream = await fetch(`${TRAKT_API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const token = await upstream.json().catch(() => null);
  return json(token, upstream.status);
};
