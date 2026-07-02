import type { JSX } from "preact";
import { useState } from "preact/hooks";
import {
  nextThemeChoice,
  readThemeChoice,
  setThemeChoice,
  type ThemeChoice,
  themeChoiceLabel,
} from "../theme";
import { type IconProps, MonitorIcon, MoonIcon, SunIcon } from "./icons";
import { VisuallyHidden } from "./VisuallyHidden";

const ICONS: Record<ThemeChoice, (props: IconProps) => JSX.Element> = {
  system: MonitorIcon,
  light: SunIcon,
  dark: MoonIcon,
};

/**
 * Cycles System → Light → Dark so the user keeps control, including the way
 * back to "follow my OS" (Shneiderman #7). The visible label names the current
 * mode; the hidden text names what activating will switch to, so the button's
 * accessible name is self-explanatory (WCAG 2.4.6).
 */
export function ThemeToggle() {
  const [choice, setChoice] = useState<ThemeChoice>(readThemeChoice);
  const Icon = ICONS[choice];
  const next = nextThemeChoice(choice);
  const onClick = () => {
    setThemeChoice(next);
    setChoice(next);
  };
  return (
    <button type="button" class="theme-toggle" onClick={onClick}>
      <Icon class="theme-toggle__icon" />
      <span class="theme-toggle__label">{themeChoiceLabel(choice)}</span>
      <VisuallyHidden> theme — activate to switch to {themeChoiceLabel(next)}</VisuallyHidden>
    </button>
  );
}
