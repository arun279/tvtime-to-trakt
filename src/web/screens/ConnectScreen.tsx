import { useEffect, useRef, useState } from "preact/hooks";
import { Button } from "../components/Button";
import { Callout } from "../components/Callout";
import { PasswordField } from "../components/PasswordField";
import { TextField } from "../components/TextField";
import {
  BACKUP_FILE_MESSAGE,
  connectAndExport,
  connectWithToken,
  loadBundleFromFile,
} from "../orchestrator";
import { useWizard } from "../state/store";

const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

function emailError(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return "Enter the email you use for TV Time.";
  if (!EMAIL_PATTERN.test(trimmed)) return "That doesn't look like an email address.";
  return undefined;
}

function passwordError(value: string): string | undefined {
  return value.trim() ? undefined : "Enter your TV Time password.";
}

export function ConnectScreen() {
  const { state, dispatch } = useWizard();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [emailMsg, setEmailMsg] = useState<string>();
  const [passwordMsg, setPasswordMsg] = useState<string>();
  const [tokenMsg, setTokenMsg] = useState<string>();
  const [fileMsg, setFileMsg] = useState<string>();
  const serverField = state.error?.field;
  const backupRef = useRef<HTMLDetailsElement>(null);

  // A failed sign-in is the exact scenario File mode exists for, so reveal the
  // otherwise-collapsed backup import instead of leaving the user to find it.
  const signInFailed = state.error?.phase === "connect" && !state.error.field;
  useEffect(() => {
    if (signInFailed && backupRef.current) backupRef.current.open = true;
  }, [signInFailed]);

  const importBackup = async (file: File): Promise<void> => {
    setFileMsg(undefined);
    try {
      const bundle = await loadBundleFromFile(file);
      dispatch({ type: "CONNECTED", identity: { username: "backup", userId: "" }, token: "" });
      dispatch({ type: "EXPORT_DONE", bundle });
    } catch (err) {
      setFileMsg(err instanceof Error ? err.message : BACKUP_FILE_MESSAGE);
    }
  };

  const onSubmit = (event: Event) => {
    event.preventDefault();
    const nextEmail = emailError(email);
    const nextPassword = passwordError(password);
    setEmailMsg(nextEmail);
    setPasswordMsg(nextPassword);
    if (nextEmail || nextPassword) return;
    void connectAndExport(dispatch, { email: email.trim(), password });
  };

  const onTokenSubmit = (event: Event) => {
    event.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) {
      setTokenMsg("Paste the flutter.jwtToken value from TV Time.");
      return;
    }
    setTokenMsg(undefined);
    void connectWithToken(dispatch, trimmed);
  };

  return (
    <div class="form">
      <p class="screen__intro">
        Sign in, we export everything, you keep a copy, then we push it to Trakt. A few minutes for
        large accounts.
      </p>
      <form class="form" onSubmit={onSubmit} novalidate>
        <TextField
          label="TV Time email"
          type="email"
          autocomplete="username"
          inputmode="email"
          required
          value={email}
          onInput={(event) => setEmail(event.currentTarget.value)}
          onBlur={() => setEmailMsg(emailError(email))}
          error={emailMsg ?? (serverField === "email" ? state.error?.message : undefined)}
        />
        <PasswordField
          label="TV Time password"
          autocomplete="current-password"
          required
          value={password}
          onInput={(event) => setPassword(event.currentTarget.value)}
          onBlur={() => setPasswordMsg(passwordError(password))}
          error={passwordMsg ?? (serverField === "password" ? state.error?.message : undefined)}
        />
        <Button type="submit" variant="primary" fullWidth busy={state.busy} busyLabel="Signing in…">
          Connect &amp; export my TV Time data
        </Button>
      </form>
      <Callout tone="privacy">
        <strong>We store nothing.</strong> Your email and password go straight to TV Time through
        our proxy to fetch a read-only token, then stay in this tab. Nothing is written to any
        server.
      </Callout>
      <details class="disclosure">
        <summary>Signed up with Google, Apple or Facebook?</summary>
        <form class="disclosure__body form" onSubmit={onTokenSubmit} novalidate>
          <p>
            Those accounts have no password we can use. On a computer, sign in at{" "}
            <a href="https://app.tvtime.com" target="_blank" rel="noreferrer">
              app.tvtime.com
            </a>
            , copy the <code>flutter.jwtToken</code> value from the browser's local storage, then
            paste it here.
          </p>
          <TextField
            label="TV Time token"
            autocomplete="off"
            spellcheck={false}
            value={token}
            onInput={(event) => setToken(event.currentTarget.value)}
            error={tokenMsg ?? (serverField === "token" ? state.error?.message : undefined)}
          />
          <Button type="submit" variant="secondary" busy={state.busy} busyLabel="Signing in…">
            Use this token &amp; export
          </Button>
        </form>
      </details>
      <details class="disclosure" ref={backupRef}>
        <summary>Already have a backup file? Import it straight to Trakt</summary>
        <div class="disclosure__body form">
          <p>
            Accepts a backup you saved with this page's “Download my backup” button or the CLI. The
            file never touches our proxy — it's read here in your browser. This is the private,
            post-shutdown path when TV Time can't sign you in.
          </p>
          <TextField
            label="Backup file (.json)"
            type="file"
            accept="application/json,.json"
            onChange={(event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              // Clear the value so re-selecting the same file fires change again.
              input.value = "";
              if (file) void importBackup(file);
            }}
            error={fileMsg}
          />
        </div>
      </details>
    </div>
  );
}
