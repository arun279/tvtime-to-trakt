/**
 * Dev-only preview: walks the wizard machine's real transitions with sample
 * data so every screen state is reachable during development without live TV
 * Time / Trakt calls. `PreviewNav` is imported by the shell only behind
 * `import.meta.env.DEV`, so this whole module tree-shakes out of production.
 */

import type { ExportBundle, SyncHistoryResult } from "../../core";
import type { Identity, Phase, StepError, WizardEvent } from "../state/machine";
import { newCorrelationId, useWizard } from "../state/store";

/** Sample identity for the dev-only preview scaffold; never used in real sign-in. */
const DEMO_IDENTITY: Identity = { username: "you", userId: "0" };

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
    sequence.push({ type: "CONNECTED", identity: { ...DEMO_IDENTITY }, token: "demo" });
  if (index >= 2) sequence.push({ type: "EXPORT_DONE", bundle: sampleBundle() });
  if (index >= 3) sequence.push({ type: "TRAKT_CONNECT" });
  if (index >= 4) sequence.push({ type: "TRAKT_AUTHED", token: "demo" });
  if (index >= 5) sequence.push({ type: "IMPORT_DONE", result: sampleResult() });
  for (const event of sequence) dispatch(event);
}

export function PreviewNav() {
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
