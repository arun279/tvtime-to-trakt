import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { Button } from "./Button";
import { DangerIcon } from "./icons";

type ErrorPanelProps = {
  title: string;
  /** cause → impact → remedy, in plain language (Shneiderman #5, WCAG 3.3.3). */
  message: string;
  correlationId: string;
  onRetry?: () => void;
  onDismiss?: () => void;
  /** Extra recovery actions, e.g. "Import your backup". */
  children?: ComponentChildren;
};

/**
 * A panel-level failure: announced (`role="alert"`), with recovery actions and
 * a one-tap-copyable reference id so a user can report it without transcribing
 * (Nielsen #9). Never renders a raw HTTP status.
 */
export function ErrorPanel({
  title,
  message,
  correlationId,
  onRetry,
  onDismiss,
  children,
}: ErrorPanelProps) {
  const [copied, setCopied] = useState(false);

  async function copyReference(): Promise<void> {
    const clip = navigator.clipboard;
    if (!clip) return;
    try {
      await clip.writeText(correlationId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div class="error-panel" role="alert">
      <DangerIcon class="error-panel__icon" />
      <div class="error-panel__body">
        <h2 class="error-panel__title">{title}</h2>
        <p class="error-panel__message">{message}</p>
        <p class="error-panel__ref">
          <span>Reference</span>
          <code class="error-panel__code">{correlationId}</code>
          <button
            type="button"
            class="error-panel__copy"
            onClick={() => {
              void copyReference();
            }}
          >
            {copied ? "Copied" : "Copy"}
            <span class="visually-hidden"> reference {correlationId}</span>
          </button>
        </p>
        <div class="error-panel__actions">
          {onRetry && (
            <Button variant="primary" onClick={onRetry}>
              Try again
            </Button>
          )}
          {children}
          {onDismiss && (
            <Button variant="ghost" onClick={onDismiss}>
              Dismiss
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
