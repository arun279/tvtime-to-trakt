import { describe, expect, it } from "vitest";
import { SignInError, signIn } from "../../src/core";
import { jsonResponse, recordingFetch } from "./_support";

const TV_DIRECT = "https://api2.tozelabs.com/v2";
const AUTH_DIRECT = "https://auth.tvtime.com/v1";
const ANON = "anon.jwt.token";
const JWT = "eyJhbGciOiJSUzI1NiJ9.body.sig";

/** Step 1 reply: an anonymous session carrying the `tvst_access_token`. */
const mintOk = (): Response => jsonResponse(200, { id: "anon-1", tvst_access_token: ANON });
/** Step 2 success envelope: the real user JWT lives in `data.jwt_token`. */
const loginOk = (): Response =>
  jsonResponse(200, { status: "success", data: { id: 42, jwt_token: JWT } });

describe("signIn", () => {
  it("mints an anon session, then logs in and returns data.jwt_token", async () => {
    const { fetch, calls } = recordingFetch([mintOk, loginOk]);

    const result = await signIn({
      email: "you@example.com",
      password: "hunter2",
      tvBaseUrl: TV_DIRECT,
      authBaseUrl: AUTH_DIRECT,
      fetch,
    });

    expect(result.token).toBe(JWT);

    const mint = calls[0];
    expect(mint?.init?.method).toBe("POST");
    expect(mint?.url).toBe("https://api2.tozelabs.com/v2/user");
    expect(String(mint?.init?.body)).toBe("{}");
    const mintHeaders = mint?.init?.headers as Record<string, string>;
    expect(mintHeaders["Content-Type"]).toBe("application/json");
    expect(mintHeaders["app-version"]).toBe("2025082201");
    expect(mintHeaders["Origin"]).toBe("https://app.tvtime.com");
    expect(mintHeaders["Authorization"]).toBeUndefined();

    const loginCall = calls[1];
    expect(loginCall?.init?.method).toBe("POST");
    expect(loginCall?.url).toBe("https://auth.tvtime.com/v1/login");
    const loginHeaders = loginCall?.init?.headers as Record<string, string>;
    expect(loginHeaders["Authorization"]).toBe(`Bearer ${ANON}`);
    expect(loginHeaders["app-version"]).toBe("2025082201");
    expect(JSON.parse(String(loginCall?.init?.body))).toEqual({
      username: "you@example.com",
      password: "hunter2",
    });
  });

  it("omits Origin/User-Agent and keeps proxy paths when using the SPA proxy bases", async () => {
    const { fetch, calls } = recordingFetch([mintOk, loginOk]);

    await signIn({
      email: "you@example.com",
      password: "hunter2",
      tvBaseUrl: "/tv",
      authBaseUrl: "/auth",
      fetch,
    });

    expect(calls[0]?.url).toBe("/tv/user");
    expect(calls[1]?.url).toBe("/auth/login");
    const mintHeaders = calls[0]?.init?.headers as Record<string, string>;
    expect(mintHeaders["Origin"]).toBeUndefined();
    expect(mintHeaders["User-Agent"]).toBeUndefined();
  });

  it("surfaces bad credentials as a check-your-email message (status: fail)", async () => {
    const { fetch } = recordingFetch([
      mintOk,
      () =>
        jsonResponse(200, {
          status: "fail",
          message: "InvalidJWTToken: Invalid username or password",
          data: null,
        }),
    ]);

    const error = await signIn({
      email: "you@example.com",
      password: "wrong",
      tvBaseUrl: TV_DIRECT,
      authBaseUrl: AUTH_DIRECT,
      fetch,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SignInError);
    expect(error).toMatchObject({
      message: "We couldn't sign in — check your email and password.",
    });
  });

  it("fails before the login call when the anon session has no token", async () => {
    const { fetch, calls } = recordingFetch([() => jsonResponse(200, { id: "anon-1" }), loginOk]);

    const error = await signIn({
      email: "you@example.com",
      password: "hunter2",
      tvBaseUrl: TV_DIRECT,
      authBaseUrl: AUTH_DIRECT,
      fetch,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SignInError);
    expect((error as SignInError).message).toMatch(/couldn't start sign-in/i);
    expect(calls).toHaveLength(1);
  });
});
