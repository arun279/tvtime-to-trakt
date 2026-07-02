import { describe, expect, it } from "vitest";
import { SignInError, signIn } from "../../src/core";
import { recordingFetch } from "./_support";

const DIRECT = "https://api2.tozelabs.com/v2";
const JWT = "eyJhbGciOiJSUzI1NiJ9.body.sig";

/** A `Response` stand-in that also carries headers (which `_support` omits). */
function signinResponse(opts: { status: number; body?: unknown; authHeader?: string }): Response {
  const text = opts.body === undefined ? "" : JSON.stringify(opts.body);
  return {
    ok: opts.status >= 200 && opts.status < 300,
    status: opts.status,
    headers: {
      get: (name: string): string | null =>
        name.toLowerCase() === "authorization" ? (opts.authHeader ?? null) : null,
    },
    text: async (): Promise<string> => text,
  } as unknown as Response;
}

describe("signIn", () => {
  it("reads the token from the Authorization header and sends the web-app request shape", async () => {
    const { fetch, calls } = recordingFetch([
      () => signinResponse({ status: 200, body: { result: "OK" }, authHeader: `Bearer ${JWT}` }),
    ]);

    const result = await signIn({
      email: "you@example.com",
      password: "hunter2",
      baseUrl: DIRECT,
      fetch,
    });

    expect(result.token).toBe(JWT);

    const call = calls[0];
    expect(call?.init?.method).toBe("POST");
    expect(call?.url).toMatch(/^https:\/\/api2\.tozelabs\.com\/v2\/signin\?/);
    expect(call?.url).toContain("lang=en");
    expect(call?.url).toContain("source=web");
    const headers = call?.init?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["Origin"]).toBe("https://app.tvtime.com");
    expect(headers["User-Agent"]).toContain("Mozilla");
    expect(JSON.parse(String(call?.init?.body))).toEqual({
      username: "you@example.com",
      password: "hunter2",
    });
  });

  it("falls back to a body token field over the proxy and passes x-proxy-key", async () => {
    const { fetch, calls } = recordingFetch([
      () => signinResponse({ status: 200, body: { access_token: JWT } }),
    ]);

    const result = await signIn({
      email: "you@example.com",
      password: "hunter2",
      baseUrl: "/tv",
      fetch,
      proxyKey: "shared-secret",
    });

    expect(result.token).toBe(JWT);
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers["x-proxy-key"]).toBe("shared-secret");
    expect(headers["Origin"]).toBeUndefined();
    expect(calls[0]?.url.startsWith("/tv/signin?")).toBe(true);
  });

  it("throws a typed credentials error on HTTP 401", async () => {
    const { fetch } = recordingFetch([
      () => signinResponse({ status: 401, body: { result: "KO", message: "Can not log-in" } }),
    ]);

    const error = await signIn({
      email: "you@example.com",
      password: "wrong",
      baseUrl: DIRECT,
      fetch,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SignInError);
    expect(error).toMatchObject({
      status: 401,
      message: "We couldn't sign in — check your email and password.",
    });
  });
});
