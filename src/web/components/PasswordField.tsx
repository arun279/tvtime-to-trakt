import { useState } from "preact/hooks";
import { TextField, type TextFieldProps } from "./TextField";
import { VisuallyHidden } from "./VisuallyHidden";

type PasswordFieldProps = Omit<TextFieldProps, "type" | "adornment">;

/**
 * A password input with a keyboard-operable show/hide toggle (WCAG 2.1.1). It
 * reuses TextField wholesale (one field implementation, no duplication); the
 * toggle is passed in as the field's adornment. `aria-pressed` exposes state.
 */
export function PasswordField(props: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const toggle = (
    <button
      type="button"
      class="field__toggle"
      aria-pressed={visible}
      onClick={() => setVisible((v) => !v)}
    >
      {visible ? "Hide" : "Show"}
      <VisuallyHidden> password</VisuallyHidden>
    </button>
  );
  return <TextField {...props} type={visible ? "text" : "password"} adornment={toggle} />;
}
