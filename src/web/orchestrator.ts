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

import {
  buildHistory,
  buildWatchlist,
  collisions,
  type ExportBundle,
  forLaterSchema,
  runExport,
  SignInError,
  signIn,
  TraktClient,
  TvTimeClient,
} from "../core";
import type { Identity, StepError, WizardEvent } from "./state/machine";
import { newCorrelationId } from "./state/store";

type Dispatch = (event: WizardEvent) => void;
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Same-origin proxy base for TV Time (the `/tv/*` Pages Function). */
const TV_BASE = "/tv";
/** The secret-injecting Trakt token exchange (the `/trakt/token` Function). */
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
      baseUrl: TV_BASE,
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

/** Fold the raw export result into the downloadable bundle + Trakt projection. */
function toBundle(result: Awaited<ReturnType<typeof runExport>>): ExportBundle {
  return {
    ...result,
    trakt: {
      shows: buildHistory(result.watchHistory),
      watchlist: watchlistFrom(result.resources["for_later"]),
      collisions: collisions(result.watchHistory),
    },
  };
}

function watchlistFrom(raw: unknown) {
  if (raw == null) return buildWatchlist([]);
  const parsed = forLaterSchema.safeParse(raw);
  return buildWatchlist(parsed.success ? parsed.data : []);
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
  const message =
    err instanceof SignInError
      ? err.message
      : "We couldn't reach TV Time to sign you in. Check your connection and try again.";
  return makeError("connect", message, { retryable: true });
}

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
  "Your browser wouldn't hold the export across the Trakt sign-in. Download your backup, then import that file after you sign in to Trakt.";
const securityMessage =
  "The sign-in reply didn't match this tab, so we stopped for safety. Start the Trakt step again.";
const lostRunMessage =
  "We came back from Trakt, but the export was no longer in this tab. Please run the export again.";
const traktAuthMessage =
  "We couldn't finish signing in to Trakt. Wait a moment and start the Trakt step again — your export is still here.";
const importMessage =
  "The import to Trakt stopped partway. Some episodes may already be added — you can safely retry the import.";
