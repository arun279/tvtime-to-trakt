import type { ComponentChildren, JSX } from "preact";
import { cx } from "./cx";
import { SpinnerIcon } from "./icons";

type ButtonVariant = "primary" | "secondary" | "ghost";

type ButtonProps = Omit<JSX.IntrinsicElements["button"], "class"> & {
  variant?: ButtonVariant;
  /** In-flight action: disables, shows a spinner AND text so motion isn't the
      only signal (WCAG 1.4.1, respects prefers-reduced-motion). */
  busy?: boolean;
  busyLabel?: string;
  fullWidth?: boolean;
  iconStart?: ComponentChildren;
  class?: string;
};

/**
 * The single primary action per screen is the strongest control (Rams #3,
 * Nielsen #8); secondary and ghost recede. Min height 44px for touch (WCAG).
 */
export function Button({
  variant = "secondary",
  busy = false,
  busyLabel,
  fullWidth = false,
  iconStart,
  class: cls,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      class={cx("btn", `btn--${variant}`, fullWidth && "btn--full", cls)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? <SpinnerIcon class="btn__spinner" /> : iconStart}
      <span class="btn__label">{busy && busyLabel ? busyLabel : children}</span>
    </button>
  );
}
