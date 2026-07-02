import { cx } from "./cx";

type ProgressBarProps = {
  /** Accessible name for the bar (WCAG 4.1.2). */
  label: string;
  value?: number;
  max?: number;
  /** Spoken value, e.g. "312 of 429 shows"; overrides the raw percentage. */
  valueText?: string;
  /** Visible caption under the bar; `aria-live="polite"`, throttle updates. */
  description?: string;
  /** Before the total is known (Screen B "Fetching your shows…"). */
  indeterminate?: boolean;
};

/**
 * Determinate by default (Nielsen #1, Shneiderman #3): a real bar beats a
 * spinner once the total is known. The caption is a polite live region; the
 * caller updates it in coarse steps (~10%, design §4.7) so screen readers
 * aren't flooded per episode.
 */
export function ProgressBar({
  label,
  value = 0,
  max = 100,
  valueText,
  description,
  indeterminate = false,
}: ProgressBarProps) {
  const pct = indeterminate || max <= 0 ? 0 : Math.min(100, Math.round((value / max) * 100));
  return (
    <div class="progress">
      <div
        class={cx("progress__track", indeterminate && "progress__track--indeterminate")}
        role="progressbar"
        aria-label={label}
        aria-valuemin={indeterminate ? undefined : 0}
        aria-valuemax={indeterminate ? undefined : max}
        aria-valuenow={indeterminate ? undefined : value}
        aria-valuetext={valueText}
      >
        <div class="progress__fill" style={indeterminate ? undefined : `width:${pct}%`} />
      </div>
      {description && (
        <p class="progress__caption" aria-live="polite">
          {description}
        </p>
      )}
    </div>
  );
}
