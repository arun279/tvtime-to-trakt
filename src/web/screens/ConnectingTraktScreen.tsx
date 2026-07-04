import { Button } from "../components/Button";
import { Callout } from "../components/Callout";
import { ProgressBar } from "../components/ProgressBar";
import { useWizard } from "../state/store";

export function ConnectingTraktScreen() {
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
