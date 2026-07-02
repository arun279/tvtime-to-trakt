import { beforeEach, describe, expect, it } from "vitest";
import { TraktClient, type TraktShow } from "../../src/core";
import { jsonResponse, recordingFetch } from "./_support";

let sleeps: number[];
const sleep = async (ms: number): Promise<void> => {
  sleeps.push(ms);
};

beforeEach(() => {
  sleeps = [];
});

function shows(n: number): TraktShow[] {
  return Array.from({ length: n }, (_, i) => ({
    title: `Show ${i}`,
    ids: { tvdb: i + 1 },
    seasons: [],
  }));
}

describe("TraktClient.syncHistory", () => {
  it("batches 100 shows per POST, paces ≥1s, and aggregates the results", async () => {
    const { fetch, calls } = recordingFetch([
      () => jsonResponse(201, { added: { episodes: 100 }, not_found: { shows: [] } }),
      () => jsonResponse(201, { added: { episodes: 100 }, not_found: { shows: [] } }),
      () =>
        jsonResponse(201, { added: { episodes: 50 }, not_found: { shows: [{ title: "Ghost" }] } }),
    ]);
    const client = new TraktClient({ clientId: "cid", fetch, sleep });
    const batches: number[] = [];

    const result = await client.syncHistory(shows(250), (b) => batches.push(b.added));

    expect(result.added_episodes).toBe(250);
    expect(result.not_found_shows).toEqual([{ title: "Ghost" }]);
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([1000, 1000, 1000]);
    expect(batches).toEqual([100, 100, 50]);

    const firstBody = JSON.parse(calls[0]?.init?.body as string);
    const lastBody = JSON.parse(calls[2]?.init?.body as string);
    expect(firstBody.shows).toHaveLength(100);
    expect(lastBody.shows).toHaveLength(50);
    expect(calls[0]?.url).toBe("https://api.trakt.tv/sync/history");
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers["trakt-api-key"]).toBe("cid");
    expect(headers["trakt-api-version"]).toBe("2");
  });

  it("throws on a non-2xx sync response", async () => {
    const { fetch } = recordingFetch([() => jsonResponse(429, { error: "rate limited" })]);
    const client = new TraktClient({ clientId: "cid", fetch, sleep });
    await expect(client.syncHistory(shows(1))).rejects.toThrow(/HTTP 429/);
  });
});

describe("TraktClient auth", () => {
  it("exchanges a redirect code for a token via the token endpoint", async () => {
    const { fetch, calls } = recordingFetch([() => jsonResponse(200, { access_token: "tok_abc" })]);
    const client = new TraktClient({
      clientId: "cid",
      tokenEndpoint: "/trakt/token",
      fetch,
      sleep,
    });

    const token = await client.exchangeCode("auth-code", "https://app.example/return");

    expect(token).toBe("tok_abc");
    expect(client.accessToken).toBe("tok_abc");
    expect(calls[0]?.url).toBe("/trakt/token");
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
      code: "auth-code",
      redirect_uri: "https://app.example/return",
    });
  });

  it("authenticated sync calls carry the bearer token once set", async () => {
    const { fetch, calls } = recordingFetch([() => jsonResponse(200, { added: {} })]);
    const client = new TraktClient({ clientId: "cid", fetch, sleep });
    client.setToken("tok_manual");
    await client.syncHistory(shows(1));
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers["Authorization"]).toBe("Bearer tok_manual");
  });

  it("drives the device flow: prompt, poll while pending, then adopt the token", async () => {
    const { fetch, calls } = recordingFetch([
      () =>
        jsonResponse(200, {
          device_code: "dc",
          user_code: "ABCD1234",
          verification_url: "https://trakt.tv/activate",
          expires_in: 100,
          interval: 1,
        }),
      () => jsonResponse(400, {}),
      () => jsonResponse(200, { access_token: "tok_dev" }),
    ]);
    const client = new TraktClient({ clientId: "cid", clientSecret: "sec", fetch, sleep });

    let prompted: { verificationUrl: string; userCode: string } | undefined;
    const token = await client.authorizeDevice((a) => {
      prompted = a;
    });

    expect(token).toBe("tok_dev");
    expect(prompted).toEqual({
      verificationUrl: "https://trakt.tv/activate",
      userCode: "ABCD1234",
    });
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([1000, 1000]);
  });

  it("rejects device flow without a client secret and code exchange without an endpoint", async () => {
    const { fetch } = recordingFetch([() => jsonResponse(200, {})]);
    const noSecret = new TraktClient({ clientId: "cid", fetch, sleep });
    await expect(noSecret.authorizeDevice(() => {})).rejects.toThrow(/client secret/);
    await expect(noSecret.exchangeCode("x")).rejects.toThrow(/no token endpoint/);
  });
});
