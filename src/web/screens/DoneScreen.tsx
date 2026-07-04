import { Button } from "../components/Button";
import { Callout } from "../components/Callout";
import { DownloadIcon } from "../components/icons";
import { downloadBundle } from "../download";
import { fmt } from "../format";
import { useWizard } from "../state/store";

export function DoneScreen() {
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
