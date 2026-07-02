/**
 * The migration wizard as a typed finite-state machine (design §4).
 *
 * Phases follow the linear flow the wireframes describe:
 *   connect → exporting → ready → connectingTrakt → importing → done
 * `busy` marks an async action in flight for the current phase (Screen A's
 * "Signing in…", the Trakt token exchange) so the UI can show a spinner without
 * inventing extra phases. `error` is an orthogonal per-step overlay: any phase
 * can carry one, and clearing it returns to that phase (Nielsen #9 recover
 * in place, never a dead end). Every field the run holds in memory lives here —
 * tokens, the export bundle, the Trakt result — and NOTHING is persisted
 * (design §3.3); this object dies with the tab.
 *
 * The reducer is pure and framework-free so it is trivially unit-testable and so
 * the Preact binding (store.ts) stays a thin adapter.
 */

import type { DeviceAuthorization, ExportBundle, SyncHistoryResult } from "../../core";

export type Phase = "connect" | "exporting" | "ready" | "connectingTrakt" | "importing" | "done";

export interface Identity {
  username: string;
  userId: string;
}

export interface ExportProgress {
  /** "resources" = the 13 account endpoints; "history" = per-show enumeration. */
  step: "resources" | "history";
  done: number;
  total: number;
  episodes: number;
  currentShow: string | null;
  /** Shows currently being retried — drives the calm one-liner, not an error. */
  retrying: number;
}

export interface ImportProgress {
  batch: number;
  batches: number;
  added: number;
  /** Trakt is throttling writes; the import auto-pauses (design §4.6). */
  throttled: boolean;
}

export type ErrorField = "email" | "password" | "token";

export interface StepError {
  phase: Phase;
  /** Human cause→impact→remedy copy; never a raw HTTP status (WCAG 3.3.1). */
  message: string;
  /** Copyable id so a failure can be reported in one click (Shneiderman #5). */
  correlationId: string;
  /** Set when the fault is a specific input, so it renders inline on that field. */
  field?: ErrorField;
  /** Whether re-running the same step is offered. */
  retryable: boolean;
}

export interface WizardState {
  phase: Phase;
  busy: boolean;
  identity: Identity | null;
  tvTimeToken: string | null;
  traktToken: string | null;
  exportProgress: ExportProgress | null;
  bundle: ExportBundle | null;
  deviceAuth: DeviceAuthorization | null;
  importProgress: ImportProgress | null;
  result: SyncHistoryResult | null;
  error: StepError | null;
}

export type WizardEvent =
  | { type: "CONNECT_START" }
  | { type: "CONNECTED"; identity: Identity; token: string }
  | { type: "EXPORT_PROGRESS"; progress: ExportProgress }
  | { type: "EXPORT_DONE"; bundle: ExportBundle }
  | { type: "TRAKT_CONNECT" }
  | { type: "TRAKT_DEVICE_PROMPT"; deviceAuth: DeviceAuthorization }
  | { type: "TRAKT_AUTHED"; token: string }
  | { type: "IMPORT_PROGRESS"; progress: ImportProgress }
  | { type: "IMPORT_DONE"; result: SyncHistoryResult }
  | { type: "ERROR"; error: StepError }
  | { type: "DISMISS_ERROR" }
  | { type: "RETRY" }
  | { type: "CANCEL" }
  | { type: "RESET" };

/** Phases that render working feedback (a bar or spinner) rather than a form. */
const WORKING: ReadonlySet<Phase> = new Set<Phase>(["exporting", "connectingTrakt", "importing"]);

function isWorkingPhase(phase: Phase): boolean {
  return WORKING.has(phase);
}

export function initialState(): WizardState {
  return {
    phase: "connect",
    busy: false,
    identity: null,
    tvTimeToken: null,
    traktToken: null,
    exportProgress: null,
    bundle: null,
    deviceAuth: null,
    importProgress: null,
    result: null,
    error: null,
  };
}

export function reducer(state: WizardState, event: WizardEvent): WizardState {
  switch (event.type) {
    case "CONNECT_START":
      return state.phase === "connect" ? { ...state, busy: true, error: null } : state;

    case "CONNECTED":
      return state.phase === "connect"
        ? {
            ...state,
            phase: "exporting",
            busy: false,
            error: null,
            identity: event.identity,
            tvTimeToken: event.token,
            exportProgress: null,
          }
        : state;

    case "EXPORT_PROGRESS":
      return state.phase === "exporting" ? { ...state, exportProgress: event.progress } : state;

    case "EXPORT_DONE":
      return state.phase === "exporting"
        ? {
            ...state,
            phase: "ready",
            busy: false,
            error: null,
            bundle: event.bundle,
            exportProgress: null,
          }
        : state;

    case "TRAKT_CONNECT":
      return state.phase === "ready"
        ? { ...state, phase: "connectingTrakt", busy: true, error: null, deviceAuth: null }
        : state;

    case "TRAKT_DEVICE_PROMPT":
      return state.phase === "connectingTrakt" ? { ...state, deviceAuth: event.deviceAuth } : state;

    case "TRAKT_AUTHED":
      return state.phase === "connectingTrakt"
        ? {
            ...state,
            phase: "importing",
            busy: false,
            error: null,
            traktToken: event.token,
            deviceAuth: null,
            importProgress: null,
          }
        : state;

    case "IMPORT_PROGRESS":
      return state.phase === "importing" ? { ...state, importProgress: event.progress } : state;

    case "IMPORT_DONE":
      return state.phase === "importing"
        ? {
            ...state,
            phase: "done",
            busy: false,
            error: null,
            result: event.result,
            importProgress: null,
          }
        : state;

    case "ERROR":
      return { ...state, busy: false, error: event.error };

    case "DISMISS_ERROR":
      return { ...state, error: null };

    case "RETRY":
      return { ...state, error: null, busy: isWorkingPhase(state.phase) };

    case "CANCEL":
      return cancel(state);

    case "RESET":
      return initialState();

    default:
      return state;
  }
}

/** Escape hatches (Nielsen #3): abandon the export, or stop before/after Trakt. */
function cancel(state: WizardState): WizardState {
  switch (state.phase) {
    case "exporting":
      return initialState();
    case "connectingTrakt":
      return { ...state, phase: "ready", busy: false, error: null, deviceAuth: null };
    case "importing":
      return { ...state, phase: "ready", busy: false, error: null, importProgress: null };
    default:
      return state;
  }
}
