import { beforeEach, describe, expect, it } from "vitest";
import { TvTimeClient } from "../../src/core";
import { jsonResponse, makeToken, recordingFetch } from "./_support";

const TOKEN = makeToken({ id: 1, username: "tester" });

let sleeps: number[];
const sleep = async (ms: number): Promise<void> => {
  sleeps.push(ms);
};

beforeEach(() => {
  sleeps = [];
});

describe("TvTimeClient.get retry/backoff", () => {
  it("retries 5xx four times with 1.5·(attempt+1)s backoff, then surfaces the error", async () => {
    const { fetch, calls } = recordingFetch([() => jsonResponse(502, { error: "bad gateway" })]);
    const client = new TvTimeClient({
      baseUrl: "https://api2.tozelabs.com/v2",
      token: TOKEN,
      fetch,
      sleep,
    });
    await expect(client.get("user/1/stats")).rejects.toThrow(/HTTP 502/);
    expect(calls).toHaveLength(4);
    expect(sleeps).toEqual([1500, 3000, 4500, 6000]);
  });

  it("does not retry a deterministic 4xx", async () => {
    const { fetch, calls } = recordingFetch([() => jsonResponse(401, { message: "expired" })]);
    const client = new TvTimeClient({
      baseUrl: "https://api2.tozelabs.com/v2",
      token: TOKEN,
      fetch,
      sleep,
    });
    await expect(client.get("user/1/stats")).rejects.toThrow(/HTTP 401/);
    expect(calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("recovers when a transient failure is followed by success", async () => {
    const { fetch, calls } = recordingFetch([
      () => jsonResponse(502, {}),
      () => jsonResponse(200, { nb_episodes_seen: 42 }),
    ]);
    const client = new TvTimeClient({
      baseUrl: "https://api2.tozelabs.com/v2",
      token: TOKEN,
      fetch,
      sleep,
    });
    await expect(client.get("user/1/stats")).resolves.toEqual({ nb_episodes_seen: 42 });
    expect(calls).toHaveLength(2);
    expect(sleeps).toEqual([1500]);
  });

  it("retries when the network layer rejects", async () => {
    let first = true;
    const { fetch, calls } = recordingFetch([
      () => {
        if (first) {
          first = false;
          throw new Error("ECONNRESET");
        }
        return jsonResponse(200, { ok: true });
      },
    ]);
    const client = new TvTimeClient({ baseUrl: "/tv", token: TOKEN, fetch, sleep });
    await expect(client.get("user/1/stats")).resolves.toEqual({ ok: true });
    expect(calls).toHaveLength(2);
  });
});

describe("TvTimeClient request shape", () => {
  it("sends the common query params and browser-spoofing headers when direct", async () => {
    const { fetch, calls } = recordingFetch([() => jsonResponse(200, [])]);
    const client = new TvTimeClient({
      baseUrl: "https://api2.tozelabs.com/v2",
      token: TOKEN,
      fetch,
      sleep,
    });
    await client.get("show/1/season/2/episodes", { fields: "id,number" });
    const call = calls[0];
    expect(call?.url).toMatch(/^https:\/\/api2\.tozelabs\.com\/v2\/show\/1\/season\/2\/episodes\?/);
    expect(call?.url).toContain("lang=en");
    expect(call?.url).toContain("country_code=us");
    expect(call?.url).toContain("timezone=America%2FChicago");
    expect(call?.url).toContain("source=web");
    expect(decodeURIComponent(call?.url ?? "")).toContain("fields=id,number");
    const headers = call?.init?.headers as Record<string, string>;
    expect(headers["Authorization"]).toMatch(/^Bearer /);
    expect(headers["Origin"]).toBe("https://app.tvtime.com");
    expect(headers["User-Agent"]).toContain("Mozilla");
  });

  it("omits forbidden headers and adds x-proxy-key when talking to the proxy", async () => {
    const { fetch, calls } = recordingFetch([() => jsonResponse(200, [])]);
    const client = new TvTimeClient({
      baseUrl: "/tv",
      token: TOKEN,
      fetch,
      sleep,
      proxyKey: "proxy-secret",
    });
    await client.get("user/1/stats");
    expect(calls[0]?.url.startsWith("/tv/user/1/stats?")).toBe(true);
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers["Origin"]).toBeUndefined();
    expect(headers["User-Agent"]).toBeUndefined();
    expect(headers["x-proxy-key"]).toBe("proxy-secret");
  });
});
