import { Button } from "../components/Button";
import { Callout } from "../components/Callout";
import { ProgressBar } from "../components/ProgressBar";
import { fmt } from "../format";
import { useWizard } from "../state/store";

export function ImportingScreen() {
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
