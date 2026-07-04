import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExportBundle } from "../../src/core";
import {
  connectAndExport,
  connectWithToken,
  resumeTraktRedirect,
  startTraktImport,
} from "../../src/web/orchestrator";
import { initialState, reducer, type WizardEvent } from "../../src/web/state/machine";
import { jsonResponse, makeToken } from "./_support";

const OAUTH_STATE_KEY = "tvt2trakt:oauth-state";
const RUN_KEY = "tvt2trakt:run";
const JWT = makeToken({ id: 42, username: "you" });
const sleep = async (): Promise<void> => {};

/** A dispatcher that folds events through the real reducer, recording each one. */
function harness() {
  let state = initialState();
  const events: WizardEvent[] = [];
  return {
    dispatch: (event: WizardEvent) => {
      events.push(event);
      state = reducer(state, event);
    },
    events,
    get state() {
      return state;
    },
    types(): string[] {
      return events.map((e) => e.type);
    },
  };
}

/** Routes the export's resource reads to fixtures; empty `followed_shows` skips history. */
const tvTimeFetch = async (url: string): Promise<Response> => {
  if (url.includes("/followed_shows")) return jsonResponse(200, []);
  if (url.includes("/stats")) return jsonResponse(200, { nb_episodes_seen: 0 });
  if (url.includes("/for_later")) return jsonResponse(200, []);
  return jsonResponse(200, {});
};

/** The two-step credential sign-in the wizard uses: mint an anon session, then log in. */
function credentialFetch(login: () => Response): (url: string) => Promise<Response> {
  return async (url) => {
    if (url.includes("/auth/login")) return login();
    if (url.endsWith("/user")) return jsonResponse(200, { tvst_access_token: "anon" });
    return tvTimeFetch(url);
  };
}

function sampleRun(shows: ExportBundle["trakt"]["shows"]) {
  const bundle: ExportBundle = {
    resources: {},
    watchHistory: [],
    completeness: {
      ok: true,
      captured_episodes: 0,
      reconstructed_episodes: 0,
      expected_by_followed_shows: 0,
      expected_by_stats: 0,
      shortfall: 0,
      failed_shows: [],
    },
    trakt: { shows, watchlist: [], collisions: [] },
  };
  return { identity: { username: "you", userId: "42" }, bundle };
}

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("connect + export", () => {
  it("runs the export from a pasted token and reaches ready with a bundle", async () => {
    const h = harness();
    await connectWithToken(h.dispatch, JWT, { fetch: tvTimeFetch, sleep });

    expect(h.state.phase).toBe("ready");
    expect(h.state.identity).toEqual({ username: "you", userId: "42" });
    expect(h.types()).toEqual(["CONNECT_START", "CONNECTED", "EXPORT_DONE"]);
    expect(h.state.bundle?.trakt).toBeDefined();
  });

  it("reports a malformed pasted token as an inline token-field error", async () => {
    const h = harness();
    await connectWithToken(h.dispatch, "not-a-jwt", { fetch: tvTimeFetch, sleep });

    expect(h.state.phase).toBe("connect");
    expect(h.state.error?.field).toBe("token");
  });

  it("signs in with credentials, then exports", async () => {
    const h = harness();
    const fetch = credentialFetch(() =>
      jsonResponse(200, { status: "success", data: { jwt_token: JWT } }),
    );

    await connectAndExport(
      h.dispatch,
      { email: "you@example.com", password: "pw" },
      { fetch, sleep },
    );

    expect(h.state.phase).toBe("ready");
    expect(h.state.identity?.username).toBe("you");
  });

  it("maps a rejected sign-in to a retryable, field-less error", async () => {
    const h = harness();
    const fetch = credentialFetch(() => jsonResponse(200, { status: "fail", data: null }));

    await connectAndExport(h.dispatch, { email: "x@y.z", password: "bad" }, { fetch, sleep });

    expect(h.state.phase).toBe("connect");
    expect(h.state.error?.retryable).toBe(true);
    expect(h.state.error?.field).toBeUndefined();
    // The whole reason File mode exists: a stuck sign-in must point at the fallback.
    expect(h.state.error?.message).toMatch(/backup-file option below/i);
  });
});

describe("trakt import (redirect round-trip)", () => {
  it("stashes the run and redirects to Trakt's authorize page", () => {
    vi.stubEnv("VITE_TRAKT_CLIENT_ID", "cid");
    const run = sampleRun([]);
    const h = harness();
    h.dispatch({ type: "CONNECTED", identity: run.identity, token: "" });
    h.dispatch({ type: "EXPORT_DONE", bundle: run.bundle });

    let navigated = "";
    startTraktImport(h.dispatch, run, { navigate: (url) => (navigated = url) });

    expect(h.state.phase).toBe("connectingTrakt");
    const state = sessionStorage.getItem(OAUTH_STATE_KEY);
    expect(state).toBeTruthy();
    expect(sessionStorage.getItem(RUN_KEY)).toBe(JSON.stringify(run));
    expect(navigated).toContain("https://trakt.tv/oauth/authorize?");
    expect(navigated).toContain("response_type=code");
    expect(navigated).toContain("client_id=cid");
    expect(navigated).toContain(`redirect_uri=${encodeURIComponent(window.location.origin)}`);
    expect(navigated).toContain(`state=${state}`);
  });

  it("explains missing setup instead of redirecting when the client id is unset", () => {
    vi.stubEnv("VITE_TRAKT_CLIENT_ID", "");
    const run = sampleRun([]);
    const h = harness();
    h.dispatch({ type: "CONNECTED", identity: run.identity, token: "" });
    h.dispatch({ type: "EXPORT_DONE", bundle: run.bundle });

    let navigated = false;
    startTraktImport(h.dispatch, run, { navigate: () => (navigated = true) });

    expect(navigated).toBe(false);
    expect(h.state.error?.message).toContain("VITE_TRAKT_CLIENT_ID");
  });

  it("when the browser won't persist the run, stays put with an honest, non-retryable error", () => {
    vi.stubEnv("VITE_TRAKT_CLIENT_ID", "cid");
    const run = sampleRun([]);
    const h = harness();
    h.dispatch({ type: "CONNECTED", identity: run.identity, token: "" });
    h.dispatch({ type: "EXPORT_DONE", bundle: run.bundle });
    // jsdom's Storage is a Proxy, so spying on `setItem` sets a storage key
    // instead of the method — stub the whole global to make the write throw.
    vi.stubGlobal("sessionStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota exceeded");
      },
      removeItem: () => {},
      clear: () => {},
    });

    let navigated = false;
    try {
      startTraktImport(h.dispatch, run, { navigate: () => (navigated = true) });
    } finally {
      vi.unstubAllGlobals();
    }

    expect(navigated).toBe(false);
    expect(h.state.phase).toBe("ready");
    // Honest: no false "once you're signed in to Trakt" ordering, and it must not
    // promise a same-tab retry that hits the same storage wall.
    expect(h.state.error?.retryable).toBe(false);
    expect(h.state.error?.message).not.toMatch(/signed in to trakt/i);
    expect(h.state.error?.message).toMatch(/different browser/i);
  });

  it("resumes on return: validates state, exchanges the code, and imports", async () => {
    vi.stubEnv("VITE_TRAKT_CLIENT_ID", "cid");
    const run = sampleRun([{ title: "Show", ids: { tvdb: 1 }, seasons: [] }]);
    sessionStorage.setItem(OAUTH_STATE_KEY, "nonce123");
    sessionStorage.setItem(RUN_KEY, JSON.stringify(run));
    window.history.replaceState(null, "", "/?code=the-code&state=nonce123");

    const fetch = async (url: string): Promise<Response> => {
      if (url.includes("/trakt/token")) return jsonResponse(200, { access_token: "tok" });
      if (url.includes("/sync/history")) {
        return jsonResponse(201, { added: { episodes: 5 }, not_found: { shows: [] } });
      }
      return jsonResponse(200, {});
    };

    const h = harness();
    await resumeTraktRedirect(h.dispatch, { fetch, sleep });

    expect(h.types()).toEqual([
      "CONNECTED",
      "EXPORT_DONE",
      "TRAKT_CONNECT",
      "TRAKT_AUTHED",
      "IMPORT_PROGRESS",
      "IMPORT_DONE",
    ]);
    expect(h.state.phase).toBe("done");
    expect(h.state.result?.added_episodes).toBe(5);
    expect(window.location.search).toBe("");
    expect(sessionStorage.getItem(RUN_KEY)).toBeNull();
    expect(sessionStorage.getItem(OAUTH_STATE_KEY)).toBeNull();
  });

  it("refuses a state that doesn't match the stored nonce (CSRF guard)", async () => {
    vi.stubEnv("VITE_TRAKT_CLIENT_ID", "cid");
    sessionStorage.setItem(OAUTH_STATE_KEY, "expected");
    sessionStorage.setItem(RUN_KEY, JSON.stringify(sampleRun([])));
    window.history.replaceState(null, "", "/?code=c&state=WRONG");
    const fetch = async (): Promise<Response> => jsonResponse(200, {});

    const h = harness();
    await resumeTraktRedirect(h.dispatch, { fetch, sleep });

    expect(h.types()).toEqual(["ERROR"]);
    expect(h.state.error).not.toBeNull();
    expect(sessionStorage.getItem(RUN_KEY)).toBeNull();
  });

  it("is a no-op on a normal load with no redirect params", async () => {
    const h = harness();
    await resumeTraktRedirect(h.dispatch, { fetch: async () => jsonResponse(200, {}), sleep });
    expect(h.events).toHaveLength(0);
  });
});
