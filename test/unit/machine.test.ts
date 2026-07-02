import { describe, expect, it } from "vitest";
import type { ExportBundle, SyncHistoryResult } from "../../src/core";
import {
  initialState,
  reducer,
  type StepError,
  type WizardEvent,
  type WizardState,
} from "../../src/web/state/machine";

const IDENTITY = { username: "you", userId: "42" };

function bundle(): ExportBundle {
  return {
    resources: {},
    watchHistory: [],
    completeness: {
      ok: true,
      captured_episodes: 10,
      reconstructed_episodes: 0,
      expected_by_followed_shows: 10,
      expected_by_stats: 10,
      shortfall: 0,
      failed_shows: [],
    },
    trakt: { shows: [], watchlist: [], collisions: [] },
  };
}

function result(): SyncHistoryResult {
  return { added_episodes: 10, not_found_shows: [] };
}

/** Fold a list of events over the reducer from a starting state. */
function run(events: readonly WizardEvent[], from: WizardState = initialState()): WizardState {
  return events.reduce(reducer, from);
}

describe("wizard machine", () => {
  it("starts at connect with nothing held in memory", () => {
    const state = initialState();
    expect(state.phase).toBe("connect");
    expect(state.busy).toBe(false);
    expect(state.tvTimeToken).toBeNull();
    expect(state.bundle).toBeNull();
    expect(state.error).toBeNull();
  });

  it("walks the full happy path connect → done", () => {
    const state = run([
      { type: "CONNECT_START" },
      { type: "CONNECTED", identity: IDENTITY, token: "jwt" },
      { type: "EXPORT_DONE", bundle: bundle() },
      { type: "TRAKT_CONNECT" },
      { type: "TRAKT_AUTHED", token: "trakt" },
      { type: "IMPORT_DONE", result: result() },
    ]);
    expect(state.phase).toBe("done");
    expect(state.identity).toEqual(IDENTITY);
    expect(state.tvTimeToken).toBe("jwt");
    expect(state.traktToken).toBe("trakt");
    expect(state.result?.added_episodes).toBe(10);
    expect(state.busy).toBe(false);
  });

  it("CONNECT_START toggles busy without leaving connect", () => {
    const state = run([{ type: "CONNECT_START" }]);
    expect(state.phase).toBe("connect");
    expect(state.busy).toBe(true);
  });

  it("ignores events that are illegal for the current phase", () => {
    const start = initialState();
    // EXPORT_DONE only applies while exporting; in connect it is a no-op.
    expect(reducer(start, { type: "EXPORT_DONE", bundle: bundle() })).toBe(start);
    // TRAKT_AUTHED only applies while connecting to Trakt.
    expect(reducer(start, { type: "TRAKT_AUTHED", token: "x" })).toBe(start);
  });

  it("records export progress only while exporting", () => {
    const exporting = run([{ type: "CONNECTED", identity: IDENTITY, token: "jwt" }]);
    const progress = {
      step: "history",
      done: 3,
      total: 9,
      episodes: 120,
      currentShow: "The Bear",
      retrying: 0,
    } as const;
    const next = reducer(exporting, { type: "EXPORT_PROGRESS", progress });
    expect(next.exportProgress).toEqual(progress);
  });

  it("cancelling the export resets everything (Nielsen #3)", () => {
    const exporting = run([{ type: "CONNECTED", identity: IDENTITY, token: "jwt" }]);
    expect(exporting.phase).toBe("exporting");
    const cancelled = reducer(exporting, { type: "CANCEL" });
    expect(cancelled).toEqual(initialState());
  });

  it("stopping the import returns to ready, keeping the bundle for a retry", () => {
    const importing = run([
      { type: "CONNECTED", identity: IDENTITY, token: "jwt" },
      { type: "EXPORT_DONE", bundle: bundle() },
      { type: "TRAKT_CONNECT" },
      { type: "TRAKT_AUTHED", token: "trakt" },
    ]);
    expect(importing.phase).toBe("importing");
    const stopped = reducer(importing, { type: "CANCEL" });
    expect(stopped.phase).toBe("ready");
    expect(stopped.bundle).not.toBeNull();
  });

  it("an error clears busy and is dismissible in place", () => {
    const error: StepError = {
      phase: "connect",
      message: "TV Time didn't accept that email or password.",
      correlationId: "E-ABC123",
      field: "password",
      retryable: false,
    };
    const busyConnect = run([{ type: "CONNECT_START" }]);
    const failed = reducer(busyConnect, { type: "ERROR", error });
    expect(failed.busy).toBe(false);
    expect(failed.error).toEqual(error);
    expect(reducer(failed, { type: "DISMISS_ERROR" }).error).toBeNull();
  });

  it("retrying a working phase clears the error and re-enters the busy state", () => {
    const error: StepError = {
      phase: "connectingTrakt",
      message: "We couldn't reach Trakt.",
      correlationId: "E-DEF456",
      retryable: true,
    };
    const failed = run([
      { type: "CONNECTED", identity: IDENTITY, token: "jwt" },
      { type: "EXPORT_DONE", bundle: bundle() },
      { type: "TRAKT_CONNECT" },
      { type: "ERROR", error },
    ]);
    expect(failed.phase).toBe("connectingTrakt");
    const retried = reducer(failed, { type: "RETRY" });
    expect(retried.error).toBeNull();
    expect(retried.busy).toBe(true);
  });

  it("RESET returns to the initial state from anywhere", () => {
    const done = run([
      { type: "CONNECTED", identity: IDENTITY, token: "jwt" },
      { type: "EXPORT_DONE", bundle: bundle() },
      { type: "TRAKT_CONNECT" },
      { type: "TRAKT_AUTHED", token: "trakt" },
      { type: "IMPORT_DONE", result: result() },
    ]);
    expect(reducer(done, { type: "RESET" })).toEqual(initialState());
  });
});
