import { Button } from "../components/Button";
import { Callout } from "../components/Callout";
import { DownloadIcon } from "../components/icons";
import { downloadBundle } from "../download";
import { fmt } from "../format";
import { startTraktImport, traktClientId } from "../orchestrator";
import { useWizard } from "../state/store";

export function ReadyScreen() {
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
      {traktClientId() ? (
        <div class="actions">
          <Button
            variant="primary"
            disabled={!bundle || !identity}
            onClick={() => {
              if (bundle && identity) startTraktImport(dispatch, { identity, bundle });
            }}
          >
            Connect Trakt &amp; import →
          </Button>
        </div>
      ) : (
        <Callout tone="warning" title="Trakt sign-in isn't set up">
          This site is missing its Trakt app id (<code>VITE_TRAKT_CLIENT_ID</code>), so the import
          can't start here. Your export is safe — download your backup above and import it once
          setup is complete.
        </Callout>
      )}
    </div>
  );
}
