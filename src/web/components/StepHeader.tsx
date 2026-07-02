import type { Ref } from "preact";
import { cx } from "./cx";
import { CheckIcon } from "./icons";

type StepHeaderProps = {
  steps: readonly string[];
  /** 0-based index of the active step. */
  current: number;
  /** The screen's <h1> text. Focus lands here on every step change. */
  title: string;
  /** Done screen: every step ticked. */
  allComplete?: boolean;
  headingRef?: Ref<HTMLHeadingElement>;
  headingId?: string;
};

/**
 * The stepper (recognition over recall — Shneiderman #8, Nielsen #6) plus the
 * focusable screen title. Done steps carry a ✓ glyph AND a hidden "(done)" word
 * so state survives grayscale (WCAG 1.4.1). On narrow screens the full list is
 * kept for assistive tech while sighted users get the compact "Step N of M"
 * line (design §4.2). The <h1> is `tabindex=-1` so the shell can move focus to
 * it on each transition (WCAG 2.4.3).
 */
export function StepHeader({
  steps,
  current,
  title,
  allComplete = false,
  headingRef,
  headingId,
}: StepHeaderProps) {
  const total = steps.length;
  const currentLabel = steps[current] ?? "";
  return (
    <div class="step-header">
      <nav class="stepper" aria-label="Progress">
        <ol class="stepper__list">
          {steps.map((label, i) => {
            const done = allComplete || i < current;
            const isCurrent = !allComplete && i === current;
            const state = done ? "done" : isCurrent ? "current" : "todo";
            return (
              <li
                key={label}
                class={cx("step", `step--${state}`)}
                aria-current={isCurrent ? "step" : undefined}
              >
                <span class="step__marker" aria-hidden="true">
                  {done ? <CheckIcon /> : <span class="step__dot" />}
                </span>
                <span class="step__label">{label}</span>
                {done && <span class="visually-hidden"> (done)</span>}
              </li>
            );
          })}
        </ol>
        <p class="stepper__compact" aria-hidden="true">
          Step {Math.min(current + 1, total)} of {total} · {currentLabel}
        </p>
      </nav>
      <h1 class="step-header__title" id={headingId} ref={headingRef} tabindex={-1}>
        {title}
      </h1>
    </div>
  );
}
