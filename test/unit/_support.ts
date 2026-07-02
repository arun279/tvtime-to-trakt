import type { TvTimeClient, WatchedEpisode } from "../../src/core";

/** Base64url-encode a value (UTF-8 safe, no padding), the way a JWT segment is. */
function b64url(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Build a syntactically valid (unsigned) JWT carrying the given claims. */
export function makeToken(claims: Record<string, unknown>): string {
  return `${b64url({ alg: "RS256", typ: "JWT" })}.${b64url(claims)}.signature`;
}

/** A minimal `Response` stand-in for injected-fetch tests. */
export function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

export interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

/** Records every call and replies from a queue of responder functions. */
export function recordingFetch(responders: ((url: string) => Response)[]): {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  let i = 0;
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, init });
      const responder = responders[Math.min(i, responders.length - 1)];
      i += 1;
      if (!responder) throw new Error("no responder");
      return responder(url);
    },
  };
}

/** A fake `TvTimeClient` that routes `get(path)` to fixed fixtures. */
export function fakeClient(routes: Record<string, unknown | (() => unknown)>): TvTimeClient {
  return {
    get: async (path: string): Promise<unknown> => {
      if (!(path in routes)) throw new Error(`unrouted: ${path}`);
      const route = routes[path];
      return typeof route === "function" ? (route as () => unknown)() : route;
    },
  } as unknown as TvTimeClient;
}

/** Build `n` watched-episode records for completeness math. */
export function watched(n: number, reconstructed = false): WatchedEpisode[] {
  return Array.from({ length: n }, (_, i) => ({
    show_id: 1,
    show: "Show",
    season: 1,
    number: i + 1,
    episode_id: i + 1,
    name: `E${i + 1}`,
    watched_date: null,
    reconstructed,
  }));
}
