import type { ComponentChildren, JSX } from "preact";
import { useId } from "preact/hooks";
import { cx } from "./cx";
import { WarningIcon } from "./icons";

export type TextFieldProps = Omit<JSX.IntrinsicElements["input"], "class" | "id"> & {
  label: string;
  hint?: string;
  error?: string;
  /** Rendered inside the control box, e.g. the show/hide toggle (PasswordField). */
  adornment?: ComponentChildren;
  class?: string;
};

/**
 * Label is always a real, visible `<label>` bound by `for`/`id` — never a
 * placeholder (Nielsen #6, WCAG 3.3.2). Errors are announced (`role="alert"`)
 * and tied to the input via `aria-describedby` + `aria-invalid` (WCAG 3.3.1),
 * with input preserved so nothing is retyped after a failure (Nielsen #9).
 */
export function TextField({
  label,
  hint,
  error,
  adornment,
  class: cls,
  required,
  ...rest
}: TextFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = cx(hint && hintId, error && errorId) || undefined;

  return (
    <div class={cx("field", error && "field--invalid", cls)}>
      <label class="field__label" for={id}>
        {label}
        {required && (
          <span class="field__required" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <div class="field__control">
        <input
          id={id}
          class="field__input"
          required={required}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy}
          {...rest}
        />
        {adornment}
      </div>
      {hint && (
        <p id={hintId} class="field__hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} class="field__error" role="alert">
          <WarningIcon class="field__error-icon" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
