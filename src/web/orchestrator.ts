/**
 * Web orchestration: the async flows the wizard screens call. Each one gathers
 * no UI of its own — it drives the shared core (sign-in, export, Trakt import)
 * and reports progress by dispatching the pure machine's events (store.tsx owns
 * the reducer). Screens stay presentational: they collect input and invoke one
 * of these.
 *
 * The Trakt step is the authorization-code redirect (design §3.8): a full-page
 * navigation to Trakt's own OAuth page, which destroys everything in tab memory
 * — including the export we just built. The wizard is export-first (it follows
 * the §4.3 wireframes / the locked machine), so the finished export has to
 * survive that one round-trip. Per design §3.3, "zero storage" means no user
 * data on *our* servers; the user's own browser may hold their own data. So we
 * stash the finished run in this tab's `sessionStorage` across the redirect and
 * clear it the instant the import starts. That plus the CSRF `state` nonce are
 * the only things that cross the redirect; nothing ever reaches a server.
 */

import { z } from "zod";
import {
  buildHistory,
  buildWatchlist,
  type CompletenessReport,
  collisions,
  type ExportBundle,
  forLaterSchema,
  runExport,
  SignInError,
  signIn,
  TraktClient,
  TvTimeClient,
  type WatchedEpisode,
} from "../core";
import type { Identity, StepError, WizardEvent } from "./state/machine";
import { newCorrelationId } from "./state/store";

type Dispatch = (event: WizardEvent) => void;
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Same-origin proxy base for the TV Time API (the `/tv/*` Worker route). */
const TV_BASE = "/tv";
/** Same-origin proxy base for the TV Time auth host (the `/auth/*` Worker route). */
const AUTH_BASE = "/auth";
/** The secret-injecting Trakt token exchange (the `/trakt/token` Worker route). */
const TRAKT_TOKEN_ENDPOINT = "/trakt/token";
/** Trakt's hosted OAuth page (web origin, not the API host). */
const TRAKT_AUTHORIZE_URL = "https://trakt.tv/oauth/authorize";

const OAUTH_STATE_KEY = "tvt2trakt:oauth-state";
const RUN_KEY = "tvt2trakt:run";

interface OrchestratorDeps {
  /** Injectable for tests; the core clients default to global `fetch`. */
  fetch?: FetchLike;
  /** Injectable for tests; the core clients default to a real timer. */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable for tests; defaults to a top-level `window.location` redirect. */
  navigate?: (url: string) => void;
}

interface PersistedRun {
  identity: Identity;
  bundle: ExportBundle;
}

// --- Connect + export -------------------------------------------------------

/** Sign in with credentials, then run the full export (Screen A default path). */
export async function connectAndExport(
  dispatch: Dispatch,
  credentials: { email: string; password: string },
  deps: OrchestratorDeps = {},
): Promise<void> {
  dispatch({ type: "CONNECT_START" });
  let token: string;
  try {
    ({ token } = await signIn({
      email: credentials.email,
      password: credentials.password,
      tvBaseUrl: TV_BASE,
      authBaseUrl: AUTH_BASE,
      fetch: deps.fetch,
    }));
  } catch (err) {
    dispatch({ type: "ERROR", error: signInError(err) });
    return;
  }
  let client: TvTimeClient;
  try {
    client = new TvTimeClient({ baseUrl: TV_BASE, token, fetch: deps.fetch, sleep: deps.sleep });
  } catch {
    dispatch({
      type: "ERROR",
      error: makeError("connect", credentialTokenMessage, { retryable: true }),
    });
    return;
  }
  await exportWith(dispatch, client, token);
}

/** Same export, driven by a pasted `flutter.jwtToken` (social-login accounts). */
export async function connectWithToken(
  dispatch: Dispatch,
  pastedToken: string,
  deps: OrchestratorDeps = {},
): Promise<void> {
  dispatch({ type: "CONNECT_START" });
  const token = pastedToken.trim();
  let client: TvTimeClient;
  try {
    client = new TvTimeClient({ baseUrl: TV_BASE, token, fetch: deps.fetch, sleep: deps.sleep });
  } catch {
    dispatch({
      type: "ERROR",
      error: makeError("connect", pastedTokenMessage, { field: "token" }),
    });
    return;
  }
  await exportWith(dispatch, client, token);
}

/** Announce identity (from the token's own claims), then run + bundle the export. */
async function exportWith(dispatch: Dispatch, client: TvTimeClient, token: string): Promise<void> {
  dispatch({
    type: "CONNECTED",
    identity: { username: client.username, userId: client.userId },
    token,
  });
  try {
    const result = await runExport(client, {
      onProgress: (event) => {
        if (event.phase === "history") {
          dispatch({
            type: "EXPORT_PROGRESS",
            progress: {
              step: "history",
              done: event.done,
              total: event.total,
              episodes: event.episodes,
              currentShow: null,
              retrying: 0,
            },
          });
        }
      },
    });
    dispatch({ type: "EXPORT_DONE", bundle: toBundle(result) });
  } catch {
    dispatch({ type: "ERROR", error: makeError("exporting", exportMessage) });
  }
}

/** The export + completeness, before the Trakt projection is folded in. */
type ExportCore = Omit<ExportBundle, "trakt">;

/** Fold the raw export result into the downloadable bundle + Trakt projection. */
function toBundle(result: Awaited<ReturnType<typeof runExport>>): ExportBundle {
  return { ...result, trakt: traktProjection(result) };
}

/** Derive the ready-to-import Trakt payload from a captured export (pure). */
function traktProjection(core: ExportCore): ExportBundle["trakt"] {
  return {
    shows: buildHistory(core.watchHistory),
    watchlist: watchlistFrom(core.resources["for_later"]),
    collisions: collisions(core.watchHistory),
  };
}

function watchlistFrom(raw: unknown) {
  if (raw == null) return buildWatchlist([]);
  const parsed = forLaterSchema.safeParse(raw);
  return buildWatchlist(parsed.success ? parsed.data : []);
}

// --- File mode: import a downloaded backup, zero live TV Time calls ----------

/** Shown for any unreadable file; short and honest (WCAG 3.3.3, no jargon). */
export const BACKUP_FILE_MESSAGE =
  "That file doesn't look like a TV Time backup. Use a file you downloaded here or from the CLI.";

/**
 * Reject a file before reading it into memory. Measured footprint is ~440 bytes
 * per episode pretty-printed, so even a 100k-episode account (~10x the largest
 * sample export) is ~45 MB; 256 MiB leaves wide headroom for multi-byte titles
 * and verbose resources while bounding an adversarial multi-GB file that would
 * otherwise be fully materialized as a string before any shape check.
 */
const MAX_BACKUP_BYTES = 256 * 1024 * 1024;

const watchedEpisodeSchema = z.object({
  show_id: z.number(),
  show: z.string().nullable().default(null),
  season: z.number(),
  number: z.number().nullable().default(null),
  episode_id: z.number().nullable().default(null),
  name: z.string().nullable().default(null),
  watched_date: z.string().nullable().default(null),
  reconstructed: z.boolean().default(false),
});

const watchHistorySchema = z.array(watchedEpisodeSchema);

const idsSchema = z.object({ tvdb: z.number() });

/** The projection we'd otherwise rebuild; trusted from a file only if it validates. */
const traktProjectionSchema = z.object({
  shows: z.array(
    z.object({
      title: z.string().nullable(),
      ids: idsSchema,
      seasons: z.array(
        z.object({
          number: z.number(),
          episodes: z.array(
            z.object({ number: z.number().nullable(), watched_at: z.string().optional() }),
          ),
        }),
      ),
    }),
  ),
  watchlist: z.array(z.object({ title: z.string().nullable(), ids: idsSchema })),
  collisions: z.array(
    z.object({
      show: z.string().nullable(),
      show_id: z.number(),
      season: z.number(),
      number: z.number().nullable(),
      episodes: z.array(z.string().nullable()),
    }),
  ),
});

const completenessSchema = z.object({
  ok: z.boolean(),
  captured_episodes: z.number(),
  reconstructed_episodes: z.number(),
  expected_by_followed_shows: z.number(),
  expected_by_stats: z.number().nullable(),
  shortfall: z.number(),
  failed_shows: z.array(
    z.object({ id: z.number(), name: z.string().nullable(), error: z.string() }),
  ),
});

/**
 * Coerce a user-supplied JSON file into a valid {@link ExportBundle} — the
 * post-shutdown, social-login path that never touches TV Time. Accepts this
 * page's own "Download my backup" shape (a full bundle) or a bare watch-history
 * array, rebuilding any missing projection so a minimal backup still imports.
 * Runtime-safe: a hostile, huge, empty, or malformed file rejects with a short
 * message instead of crashing the tab.
 */
export async function loadBundleFromFile(file: File): Promise<ExportBundle> {
  const raw = await readJson(file);
  const historySource = Array.isArray(raw) ? raw : isRecord(raw) ? raw["watchHistory"] : undefined;
  const history = watchHistorySchema.safeParse(historySource);
  if (!history.success) throw new Error(BACKUP_FILE_MESSAGE);

  const record = isRecord(raw) ? raw : {};
  const core: ExportCore = {
    resources: isRecord(record["resources"]) ? record["resources"] : {},
    watchHistory: history.data,
    completeness: coerceCompleteness(record["completeness"], history.data),
  };
  const trakt = traktProjectionSchema.safeParse(record["trakt"]);
  return { ...core, trakt: trakt.success ? trakt.data : traktProjection(core) };
}

async function readJson(file: File): Promise<unknown> {
  if (file.size > MAX_BACKUP_BYTES) throw new Error(BACKUP_FILE_MESSAGE);
  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new Error(BACKUP_FILE_MESSAGE);
  }
  if (!text.trim()) throw new Error(BACKUP_FILE_MESSAGE);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(BACKUP_FILE_MESSAGE);
  }
}

/** Keep a valid report; otherwise synthesize a truthful one from the history. */
function coerceCompleteness(
  value: unknown,
  history: readonly WatchedEpisode[],
): CompletenessReport {
  const parsed = completenessSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const captured = history.length;
  return {
    ok: true,
    captured_episodes: captured,
    reconstructed_episodes: history.filter((e) => e.reconstructed).length,
    expected_by_followed_shows: captured,
    expected_by_stats: null,
    shortfall: 0,
    failed_shows: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// --- Trakt import (authorization-code redirect, design §3.8) ----------------

/** The public Trakt app id, injected at build time; `undefined` when unset. */
export function traktClientId(): string | undefined {
  const id = import.meta.env.VITE_TRAKT_CLIENT_ID;
  return id && id.length > 0 ? id : undefined;
}

function buildAuthorizeUrl(clientId: string, state: string): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: window.location.origin,
    state,
  });
  return `${TRAKT_AUTHORIZE_URL}?${params.toString()}`;
}

/**
 * Stash the finished run for the round-trip, then hand off to Trakt's OAuth
 * page. The `state` nonce (CSRF guard) and the run both live only in this tab's
 * `sessionStorage`.
 */
export function startTraktImport(
  dispatch: Dispatch,
  run: PersistedRun,
  deps: OrchestratorDeps = {},
): void {
  const clientId = traktClientId();
  if (!clientId) {
    dispatch({ type: "ERROR", error: makeError("connectingTrakt", setupMessage) });
    return;
  }
  const state = randomNonce();
  try {
    sessionStorage.setItem(OAUTH_STATE_KEY, state);
    sessionStorage.setItem(RUN_KEY, JSON.stringify(run));
  } catch {
    dispatch({ type: "ERROR", error: makeError("ready", persistMessage) });
    return;
  }
  dispatch({ type: "TRAKT_CONNECT" });
  const navigate = deps.navigate ?? ((url: string) => window.location.assign(url));
  navigate(buildAuthorizeUrl(clientId, state));
}

/**
 * On app load: if we returned from Trakt with `?code&state`, validate the
 * nonce, restore the run, exchange the code for a token (through the secret-
 * injecting Function), then run the import. A no-op on any normal load.
 */
export async function resumeTraktRedirect(
  dispatch: Dispatch,
  deps: OrchestratorDeps = {},
): Promise<void> {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return;

  const expectedState = sessionStorage.getItem(OAUTH_STATE_KEY);
  const runJson = sessionStorage.getItem(RUN_KEY);
  sessionStorage.removeItem(OAUTH_STATE_KEY);
  // Drop the code from the address bar so a refresh can't replay the exchange.
  window.history.replaceState(null, "", `${url.origin}${url.pathname}`);

  if (!expectedState || state !== expectedState) {
    sessionStorage.removeItem(RUN_KEY);
    dispatch({ type: "ERROR", error: makeError("connectingTrakt", securityMessage) });
    return;
  }
  const run = parseRun(runJson);
  if (!run) {
    dispatch({ type: "ERROR", error: makeError("connectingTrakt", lostRunMessage) });
    return;
  }
  const clientId = traktClientId();
  if (!clientId) {
    sessionStorage.removeItem(RUN_KEY);
    dispatch({ type: "ERROR", error: makeError("connectingTrakt", setupMessage) });
    return;
  }

  // Rebuild the wizard state the redirect erased, up to "connecting to Trakt".
  dispatch({ type: "CONNECTED", identity: run.identity, token: "" });
  dispatch({ type: "EXPORT_DONE", bundle: run.bundle });
  dispatch({ type: "TRAKT_CONNECT" });

  const client = new TraktClient({
    clientId,
    tokenEndpoint: TRAKT_TOKEN_ENDPOINT,
    fetch: deps.fetch,
    sleep: deps.sleep,
  });
  try {
    await client.exchangeCode(code, window.location.origin);
  } catch {
    dispatch({ type: "ERROR", error: makeError("connectingTrakt", traktAuthMessage) });
    return;
  } finally {
    sessionStorage.removeItem(RUN_KEY);
  }
  dispatch({ type: "TRAKT_AUTHED", token: client.accessToken ?? "" });
  await runImport(dispatch, client, run.bundle);
}

async function runImport(
  dispatch: Dispatch,
  client: TraktClient,
  bundle: ExportBundle,
): Promise<void> {
  try {
    let added = 0;
    const result = await client.syncHistory(bundle.trakt.shows, (batch) => {
      added += batch.added;
      dispatch({
        type: "IMPORT_PROGRESS",
        progress: { batch: batch.index, batches: batch.total, added, throttled: false },
      });
    });
    if (bundle.trakt.watchlist.length > 0) {
      await client.syncWatchlist(bundle.trakt.watchlist);
    }
    dispatch({ type: "IMPORT_DONE", result });
  } catch {
    dispatch({ type: "ERROR", error: makeError("importing", importMessage) });
  }
}

// --- helpers ----------------------------------------------------------------

function parseRun(json: string | null): PersistedRun | null {
  if (!json) return null;
  try {
    const value = JSON.parse(json) as PersistedRun;
    return value?.identity && value.bundle ? value : null;
  } catch {
    return null;
  }
}

function randomNonce(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return uuid.replace(/-/g, "");
  const bytes = new Uint8Array(16);
  globalThis.crypto?.getRandomValues?.(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function signInError(err: unknown): StepError {
  const base =
    err instanceof SignInError
      ? err.message
      : "We couldn't reach TV Time to sign you in. Check your connection and try again.";
  return makeError("connect", `${base} ${signInBackupHint}`, { retryable: true });
}

/** Points a stuck sign-in at the file-mode fallback (the reason File mode exists). */
const signInBackupHint =
  "If TV Time can't sign you in and you already saved a backup, import it with the backup-file option below.";

function makeError(
  phase: StepError["phase"],
  message: string,
  options: { retryable?: boolean; field?: StepError["field"] } = {},
): StepError {
  return {
    phase,
    message,
    correlationId: newCorrelationId(),
    retryable: options.retryable ?? false,
    ...(options.field ? { field: options.field } : {}),
  };
}

const credentialTokenMessage =
  "TV Time signed you in but returned a token we couldn't read. Try again, or paste your token instead.";
const pastedTokenMessage =
  "That doesn't look like a TV Time token. Copy the whole flutter.jwtToken value and paste it again.";
const exportMessage =
  "Something went wrong while reading your history from TV Time. Cancel and start again — nothing was saved anywhere.";
const setupMessage =
  "This site isn't configured to sign in to Trakt yet (missing VITE_TRAKT_CLIENT_ID). Your export is safe — download your backup and import it once setup is complete.";
const persistMessage =
  "This browser blocked the site storage we use to carry your export across the Trakt sign-in redirect, so the import can't finish here. Your export is safe — download your backup, then open this page in a different browser (or one where site storage isn't blocked or full) and use the backup-file option on the first screen to resume the import without signing in to TV Time again.";
const securityMessage =
  "The sign-in reply didn't match this tab, so we stopped for safety. Start the Trakt step again.";
const lostRunMessage =
  "We came back from Trakt, but the export was no longer in this tab. Please run the export again.";
const traktAuthMessage =
  "We couldn't finish signing in to Trakt. Wait a moment and start the Trakt step again — your export is still here.";
const importMessage =
  "The import to Trakt stopped partway. Some episodes may already be added — you can safely retry the import.";
