import { Button } from "../components/Button";
import { Callout } from "../components/Callout";
import { ProgressBar } from "../components/ProgressBar";
import { fmt } from "../format";
import { useWizard } from "../state/store";

export function ExportingScreen() {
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
