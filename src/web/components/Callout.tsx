import type { ComponentChildren, JSX } from "preact";
import { cx } from "./cx";
import { CheckIcon, DangerIcon, type IconProps, InfoIcon, LockIcon, WarningIcon } from "./icons";

type CalloutTone = "info" | "success" | "warning" | "danger" | "privacy";

const ICONS: Record<CalloutTone, (props: IconProps) => JSX.Element> = {
  info: InfoIcon,
  success: CheckIcon,
  warning: WarningIcon,
  danger: DangerIcon,
  privacy: LockIcon,
};

const TONE_WORD: Record<CalloutTone, string> = {
  info: "Note",
  success: "Success",
  warning: "Warning",
  danger: "Error",
  privacy: "Privacy",
};

type CalloutProps = {
  tone?: CalloutTone;
  title?: string;
  children: ComponentChildren;
  /** Set for dynamically-inserted notices so they're announced. */
  role?: "status" | "alert";
  class?: string;
};

/**
 * A boxed notice carrying the honest data-handling copy and partial-state notes.
 * Tone is conveyed by a distinctly-shaped icon plus a hidden tone word, so the
 * meaning never depends on color alone (WCAG 1.4.1, Rams #6 honest).
 */
export function Callout({ tone = "info", title, children, role, class: cls }: CalloutProps) {
  const Icon = ICONS[tone];
  return (
    <div class={cx("callout", `callout--${tone}`, cls)} role={role}>
      <span class="visually-hidden">{TONE_WORD[tone]}: </span>
      <Icon class="callout__icon" />
      <div class="callout__body">
        {title && <p class="callout__title">{title}</p>}
        <div class="callout__content">{children}</div>
      </div>
    </div>
  );
}
