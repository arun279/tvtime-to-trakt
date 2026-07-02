// cspell:ignore arun Saldaña — real reference username (samples.json) + a
// deliberately non-ASCII name that exercises UTF-8 base64url decoding.
import { describe, expect, it } from "vitest";
import { decodeJwt, TvTimeClient } from "../../src/core";
import { makeToken } from "./_support";

describe("decodeJwt", () => {
  it("decodes the claims of a real-shaped access token", () => {
    const claims = decodeJwt(makeToken({ id: 4242, username: "testuser" }));
    expect(claims.id).toBe(4242);
    expect(claims.username).toBe("testuser");
  });

  it("handles UTF-8 usernames (base64url payloads carry multibyte chars)", () => {
    expect(decodeJwt(makeToken({ id: 1, username: "Zoë Saldaña" })).username).toBe("Zoë Saldaña");
  });

  it("throws a friendly error on a non-token string", () => {
    expect(() => decodeJwt("not-a-jwt")).toThrow(/Not a valid JWT access token/);
  });
});

describe("TvTimeClient identity", () => {
  it("reads the user id and username straight out of the token", () => {
    const client = new TvTimeClient({
      baseUrl: "https://api2.tozelabs.com/v2",
      token: makeToken({ id: 4242, username: "testuser" }),
    });
    expect(client.userId).toBe("4242");
    expect(client.username).toBe("testuser");
  });

  it("coerces a string id claim and falls back to the id for username", () => {
    const client = new TvTimeClient({
      baseUrl: "/tv",
      token: makeToken({ id: "4242" }),
    });
    expect(client.userId).toBe("4242");
    expect(client.username).toBe("4242");
  });

  it("rejects a token with no id claim", () => {
    expect(
      () => new TvTimeClient({ baseUrl: "/tv", token: makeToken({ username: "nobody" }) }),
    ).toThrow(/no user id claim/);
  });
});
