/**
 * Application shell: global chrome (deadline banner, header, footer, skip link),
 * the stepper, and the current screen selected by wizard phase. It owns the two
 * cross-screen accessibility jobs the design doc pins on the shell (§4.7): move
 * focus to the new <h1> on every step change (WCAG 2.4.3) and announce that
 * change through one polite live region.
 *
 * The per-phase bodies below are FOUNDATION SCAFFOLDS — presentational, wired to
 * the machine, but with no live API. They exist so the design system and the
 * state flow can be seen and reviewed; the screens layer replaces each body with
 * the full wireframe and real orchestration. `PreviewNav` (footer) stands in for
 * that orchestration by walking the machine's real transitions with sample data,
 * so every state is reachable today.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import type { ExportBundle, SyncHistoryResult } from "../core";
import { Button } from "./components/Button";
import { Callout } from "./components/Callout";
import { cx } from "./components/cx";
import { ErrorPanel } from "./components/ErrorPanel";
import { DownloadIcon, WarningIcon } from "./components/icons";
import { PasswordField } from "./components/PasswordField";
import { ProgressBar } from "./components/ProgressBar";
import { StepHeader } from "./components/StepHeader";
import { TextField } from "./components/TextField";
import { ThemeToggle } from "./components/ThemeToggle";
import type { Identity, Phase, StepError, WizardEvent } from "./state/machine";
import { newCorrelationId, useWizard, WizardProvider } from "./state/store";

const STEPS = ["TV Time", "Export", "Trakt", "Import"] as const;
const DEADLINE = Date.UTC(2026, 6, 15);
const MOCK_IDENTITY: Identity = { username: "you", userId: "0" };

const fmt = (value: number): string => value.toLocaleString("en-US");

function daysLeft(now = Date.now()): number {
  return Math.max(0, Math.ceil((DEADLINE - now) / 86_400_000));
}

function phaseMeta(phase: Phase): { step: number; title: string } {
  switch (phase) {
    case "connect":
      return { step: 0, title: "Move your TV Time history to Trakt" };
    case "exporting":
      return { step: 1, title: "Exporting your history…" };
    case "ready":
      return { step: 2, title: "Export complete" };
    case "connectingTrakt":
      return { step: 2, title: "Connecting to Trakt…" };
    case "importing":
      return { step: 3, title: "Importing into Trakt…" };
    case "done":
      return { step: 3, title: "Done" };
  }
}

function errorTitle(phase: Phase): string {
  switch (phase) {
    case "connect":
      return "We couldn't sign in";
    case "exporting":
      return "The export stopped";
    case "importing":
      return "The import stopped";
    default:
      return "Something interrupted the connection";
  }
}

function downloadBundle(bundle: ExportBundle, username: string): void {
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `tvtime-${username}-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

// --- Screens (foundation scaffolds) ----------------------------------------

function ConnectScreen() {
  const { state, dispatch } = useWizard();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState<string>();
  const fieldError = state.error?.field;

  const onSubmit = (event: Event) => {
    event.preventDefault();
    if (!email.includes("@")) {
      setEmailError("Enter the email you use for TV Time.");
      return;
    }
    setEmailError(undefined);
    dispatch({ type: "CONNECTED", identity: { ...MOCK_IDENTITY }, token: "" });
  };

  return (
    <form class="form" onSubmit={onSubmit} novalidate>
      <p class="screen__intro">
        Sign in, we export everything, you keep a copy, then we push it to Trakt. A few minutes for
        large accounts.
      </p>
      <TextField
        label="TV Time email"
        type="email"
        autocomplete="username"
        inputmode="email"
        required
        value={email}
        onInput={(event) => setEmail(event.currentTarget.value)}
        error={emailError ?? (fieldError === "email" ? state.error?.message : undefined)}
      />
      <PasswordField
        label="TV Time password"
        autocomplete="current-password"
        required
        value={password}
        onInput={(event) => setPassword(event.currentTarget.value)}
        error={fieldError === "password" ? state.error?.message : undefined}
      />
      <Button
        type="submit"
        variant="primary"
        fullWidth
        busy={state.busy}
        busyLabel="Signing in…"
        disabled={!email || !password}
      >
        Connect &amp; export my TV Time data
      </Button>
      <Callout tone="privacy">
        <strong>We store nothing.</strong> Your email and password go straight to TV Time through
        our proxy to fetch a read-only token, then stay in this tab. Nothing is written to any
        server.
      </Callout>
      <details class="disclosure">
        <summary>Signed up with Google, Apple or Facebook?</summary>
        <p class="disclosure__body">
          Those accounts have no password we can use. On a computer, paste your TV Time token
          instead.
        </p>
      </details>
    </form>
  );
}

function ExportingScreen() {
  const { state, dispatch } = useWizard();
  const progress = state.exportProgress;
  return (
    <div class="screen">
      {state.identity && <p class="receipt">Signed in as @{state.identity.username}</p>}
      {progress ? (
        <ProgressBar
          label="Export progress"
          value={progress.done}
          max={progress.total}
          valueText={`${progress.done} of ${progress.total} shows`}
          description={`${fmt(progress.episodes)} episodes collected${
            progress.currentShow ? ` · now reading “${progress.currentShow}”` : ""
          }`}
        />
      ) : (
        <ProgressBar label="Export progress" indeterminate description="Fetching your shows…" />
      )}
      {progress && progress.retrying > 0 && (
        <Callout tone="info" role="status">
          TV Time is a little flaky today — retrying {progress.retrying}{" "}
          {progress.retrying === 1 ? "show" : "shows"}…
        </Callout>
      )}
      <Callout tone="privacy">
        Keep this tab open and in front. Your data stays in this browser; nothing is saved to any
        server.
      </Callout>
      <div class="actions">
        <Button variant="secondary" onClick={() => dispatch({ type: "CANCEL" })}>
          Cancel export
        </Button>
      </div>
    </div>
  );
}

function ReadyScreen() {
  const { state, dispatch } = useWizard();
  const { bundle, identity } = state;
  const completeness = bundle?.completeness;
  const failed = completeness?.failed_shows.length ?? 0;
  return (
    <div class="screen">
      <p class="receipt">
        {completeness
          ? `${fmt(completeness.captured_episodes)} watched episodes captured`
          : "Your export is ready."}
      </p>
      <div class="actions">
        <Button
          variant="secondary"
          iconStart={<DownloadIcon />}
          disabled={!bundle || !identity}
          onClick={() => {
            if (bundle && identity) downloadBundle(bundle, identity.username);
          }}
        >
          Download my backup (.json)
        </Button>
      </div>
      <p class="screen__intro">A complete copy, yours to keep. Recommended before import.</p>
      <Callout tone="info">
        Next: sign in or create a free Trakt account and approve access — on Trakt's own site. We
        never see your Trakt password. Your export is sent to Trakt directly from this browser.
      </Callout>
      {failed > 0 && (
        <Callout tone="warning" title="Partial export">
          {failed} shows couldn't be read after several tries. Your backup still holds everything
          captured.
        </Callout>
      )}
      <div class="actions">
        <Button variant="primary" onClick={() => dispatch({ type: "TRAKT_CONNECT" })}>
          Connect Trakt &amp; import →
        </Button>
      </div>
    </div>
  );
}

function ConnectingTraktScreen() {
  const { state, dispatch } = useWizard();
  return (
    <div class="screen">
      <ProgressBar
        label="Connecting to Trakt"
        indeterminate
        description="Waiting for you to approve access on Trakt…"
      />
      {state.deviceAuth && (
        <Callout tone="info" title="Enter this code at trakt.tv/activate">
          {state.deviceAuth.userCode}
        </Callout>
      )}
      <div class="actions">
        <Button variant="secondary" onClick={() => dispatch({ type: "CANCEL" })}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function ImportingScreen() {
  const { state, dispatch } = useWizard();
  const progress = state.importProgress;
  return (
    <div class="screen">
      {progress ? (
        <ProgressBar
          label="Import progress"
          value={progress.batch}
          max={progress.batches}
          valueText={`batch ${progress.batch} of ${progress.batches}`}
          description={`${fmt(progress.added)} episodes added${
            progress.throttled ? " · Trakt is throttling — waiting…" : ""
          }`}
        />
      ) : (
        <ProgressBar
          label="Import progress"
          indeterminate
          description="Sending your history to Trakt…"
        />
      )}
      <Callout tone="info">
        Trakt limits writes to about one per second, so this is paced. Keep this tab open.
      </Callout>
      <div class="actions">
        <Button variant="secondary" onClick={() => dispatch({ type: "CANCEL" })}>
          Stop
        </Button>
      </div>
    </div>
  );
}

function DoneScreen() {
  const { state, dispatch } = useWizard();
  const { bundle, identity, result } = state;
  const unmatched = result?.not_found_shows.length ?? 0;
  return (
    <div class="screen">
      <Callout
        tone="success"
        title={
          result ? `${fmt(result.added_episodes)} episodes are now on Trakt` : "Import complete"
        }
      >
        This tab holds your data until you close it. Closing erases it. We stored nothing.
      </Callout>
      <div class="actions">
        <a
          class="btn btn--primary"
          href="https://trakt.tv/users/me/history"
          target="_blank"
          rel="noreferrer"
        >
          Open my Trakt history ↗
        </a>
      </div>
      {unmatched > 0 && (
        <Callout tone="warning" title="Some shows need manual matching">
          {unmatched} shows couldn't be matched to Trakt's database. Download the unmatched list to
          add them by hand.
        </Callout>
      )}
      {bundle && identity && (
        <div class="actions">
          <Button
            variant="secondary"
            iconStart={<DownloadIcon />}
            onClick={() => downloadBundle(bundle, identity.username)}
          >
            Download full backup (.json)
          </Button>
        </div>
      )}
      <div class="actions">
        <Button variant="ghost" onClick={() => dispatch({ type: "RESET" })}>
          Start over
        </Button>
      </div>
    </div>
  );
}

function CurrentScreen({ phase }: { phase: Phase }) {
  switch (phase) {
    case "connect":
      return <ConnectScreen />;
    case "exporting":
      return <ExportingScreen />;
    case "ready":
      return <ReadyScreen />;
    case "connectingTrakt":
      return <ConnectingTraktScreen />;
    case "importing":
      return <ImportingScreen />;
    case "done":
      return <DoneScreen />;
  }
}

// --- Foundation preview (stands in for orchestration) ----------------------

const PHASE_ORDER: readonly Phase[] = [
  "connect",
  "exporting",
  "ready",
  "connectingTrakt",
  "importing",
  "done",
];

function sampleBundle(): ExportBundle {
  return {
    resources: {},
    watchHistory: [],
    completeness: {
      ok: true,
      captured_episodes: 10_611,
      reconstructed_episodes: 120,
      expected_by_followed_shows: 10_611,
      expected_by_stats: 10_611,
      shortfall: 0,
      failed_shows: [],
    },
    trakt: { shows: [], watchlist: [], collisions: [] },
  };
}

function sampleResult(): SyncHistoryResult {
  return { added_episodes: 10_540, not_found_shows: [{}, {}, {}, {}, {}, {}, {}, {}, {}] };
}

function sampleError(): StepError {
  return {
    phase: "connectingTrakt",
    message:
      "We couldn't reach Trakt to finish signing in. Wait a moment and try again — your export is still here in this tab.",
    correlationId: newCorrelationId(),
    retryable: true,
  };
}

/** Walk the machine's real transitions to reach `target` with sample data. */
function walkTo(dispatch: (event: WizardEvent) => void, target: Phase): void {
  const index = PHASE_ORDER.indexOf(target);
  const sequence: WizardEvent[] = [{ type: "RESET" }];
  if (index >= 1)
    sequence.push({ type: "CONNECTED", identity: { ...MOCK_IDENTITY }, token: "demo" });
  if (index >= 2) sequence.push({ type: "EXPORT_DONE", bundle: sampleBundle() });
  if (index >= 3) sequence.push({ type: "TRAKT_CONNECT" });
  if (index >= 4) sequence.push({ type: "TRAKT_AUTHED", token: "demo" });
  if (index >= 5) sequence.push({ type: "IMPORT_DONE", result: sampleResult() });
  for (const event of sequence) dispatch(event);
}

function PreviewNav() {
  const { dispatch } = useWizard();
  return (
    <details class="disclosure">
      <summary>Preview screens (foundation scaffold)</summary>
      <div class="disclosure__body">
        <p>These jumps stand in for the export/import orchestration the screens layer will add.</p>
        <div class="preview-nav">
          {PHASE_ORDER.map((phase) => (
            <button
              key={phase}
              type="button"
              class="preview-nav__btn"
              onClick={() => walkTo(dispatch, phase)}
            >
              {phase}
            </button>
          ))}
          <button
            type="button"
            class="preview-nav__btn"
            onClick={() => dispatch({ type: "ERROR", error: sampleError() })}
          >
            error
          </button>
        </div>
      </div>
    </details>
  );
}

// --- Shell ------------------------------------------------------------------

function Shell() {
  const { state, dispatch } = useWizard();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRun = useRef(true);
  const [live, setLive] = useState("");
  const meta = phaseMeta(state.phase);
  const days = daysLeft();

  useEffect(() => {
    document.title = `${meta.title} · TV Time → Trakt`;
    setLive(`${meta.title}. Step ${meta.step + 1} of ${STEPS.length}.`);
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [meta.title, meta.step]);

  const panelError = state.error && !state.error.field ? state.error : null;

  return (
    <div class="app">
      <a class="skip-link" href="#main">
        Skip to main content
      </a>
      <p class={cx("deadline-banner", days <= 2 && "deadline-banner--urgent")} role="status">
        <WarningIcon class="deadline-banner__icon" />
        <span>
          TV Time shuts down 15 Jul 2026 — {days} {days === 1 ? "day" : "days"} left. Export now.
        </span>
      </p>
      <header class="app__header">
        <a class="brand" href="/">
          <span class="brand__mark" aria-hidden="true" />
          TV Time → Trakt
        </a>
        <ThemeToggle />
      </header>
      <main id="main" class="app__main" tabindex={-1}>
        <StepHeader
          steps={STEPS}
          current={meta.step}
          title={meta.title}
          allComplete={state.phase === "done"}
          headingRef={headingRef}
          headingId="step-title"
        />
        {panelError && (
          <ErrorPanel
            title={errorTitle(panelError.phase)}
            message={panelError.message}
            correlationId={panelError.correlationId}
            onRetry={panelError.retryable ? () => dispatch({ type: "RETRY" }) : undefined}
            onDismiss={() => dispatch({ type: "DISMISS_ERROR" })}
          />
        )}
        <CurrentScreen phase={state.phase} />
      </main>
      <footer class="app__footer">
        <Callout tone="privacy" title="How your data is handled">
          We store nothing — no database, no logs of your data. In this live mode your TV Time login
          and history pass through our Cloudflare proxy in transit only, because TV Time blocks
          direct browser access. Trakt is contacted straight from your browser. Want us to never
          touch your TV Time data? Use File mode.
        </Callout>
        <PreviewNav />
      </footer>
      <div class="visually-hidden" role="status" aria-live="polite">
        {live}
      </div>
    </div>
  );
}

export function App() {
  return (
    <WizardProvider>
      <Shell />
    </WizardProvider>
  );
}
