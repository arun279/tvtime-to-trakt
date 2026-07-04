/**
 * Application shell: global chrome (deadline banner, header, footer, skip link),
 * the stepper, and the current screen selected by wizard phase. Each phase's body
 * lives in ./screens and is wired to the live core through ./orchestrator; the
 * shell only chooses which one to render (CurrentScreen) and frames it with the
 * step header and any active error panel. It owns the two cross-screen
 * accessibility jobs the design doc pins on the shell (§4.7): move focus to the
 * new <h1> on every step change (WCAG 2.4.3) and announce that change through one
 * polite live region. The dev-only PreviewNav is imported behind
 * `import.meta.env.DEV`, so it walks the machine in development yet tree-shakes
 * out of production builds.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { Callout } from "./components/Callout";
import { cx } from "./components/cx";
import { ErrorPanel } from "./components/ErrorPanel";
import { WarningIcon } from "./components/icons";
import { StepHeader } from "./components/StepHeader";
import { ThemeToggle } from "./components/ThemeToggle";
import { PreviewNav } from "./dev/preview";
import { resumeTraktRedirect } from "./orchestrator";
import { ConnectingTraktScreen } from "./screens/ConnectingTraktScreen";
import { ConnectScreen } from "./screens/ConnectScreen";
import { DoneScreen } from "./screens/DoneScreen";
import { ExportingScreen } from "./screens/ExportingScreen";
import { ImportingScreen } from "./screens/ImportingScreen";
import { ReadyScreen } from "./screens/ReadyScreen";
import type { Phase } from "./state/machine";
import { useWizard, WizardProvider } from "./state/store";

const STEPS = ["TV Time", "Export", "Trakt", "Import"] as const;
const DEADLINE = Date.UTC(2026, 6, 15);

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

function Shell() {
  const { state, dispatch } = useWizard();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRun = useRef(true);
  const [live, setLive] = useState("");
  const meta = phaseMeta(state.phase);
  const days = daysLeft();

  useEffect(() => {
    void resumeTraktRedirect(dispatch);
  }, [dispatch]);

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
          touch your TV Time data? Use the backup-file option on the first screen — it imports a
          copy you already hold, with no TV Time call at all.
        </Callout>
        {import.meta.env.DEV && <PreviewNav />}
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
