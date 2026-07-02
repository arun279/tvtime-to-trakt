/**
 * Theme choice: follow the OS, or force light/dark.
 *
 * The tokens use `light-dark()` keyed on `color-scheme`, so applying a theme is
 * just setting (or clearing) `color-scheme` on <html>: "system" clears the
 * `[data-theme]` attribute and lets `color-scheme: light dark` track the OS; an
 * explicit choice pins it. The choice is the ONLY thing we persist — it is a UI
 * preference, not account data (design §3.3), so it does not touch the
 * zero-storage promise. localStorage access is guarded: a private-mode throw
 * must never break theming.
 */

export type ThemeChoice = "system" | "light" | "dark";

const THEME_STORAGE_KEY = "tvt2trakt:theme";
const CYCLE: readonly ThemeChoice[] = ["system", "light", "dark"];

const LABELS: Record<ThemeChoice, string> = {
  system: "System",
  light: "Light",
  dark: "Dark",
};

export function themeChoiceLabel(choice: ThemeChoice): string {
  return LABELS[choice];
}

/** Next choice in the System → Light → Dark → System cycle. */
export function nextThemeChoice(choice: ThemeChoice): ThemeChoice {
  const index = CYCLE.indexOf(choice);
  return CYCLE[(index + 1) % CYCLE.length] ?? "system";
}

function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === "system" || value === "light" || value === "dark";
}

export function readThemeChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeChoice(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

function applyToDocument(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === "system") {
    root.removeAttribute("data-theme");
  } else {
    root.setAttribute("data-theme", choice);
  }
}

/** Persist the choice and reflect it on <html> immediately. */
export function setThemeChoice(choice: ThemeChoice): void {
  try {
    if (choice === "system") {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, choice);
    }
  } catch {
    // Storage unavailable (private mode): still apply for this session.
  }
  applyToDocument(choice);
}

/** Reflect the stored choice on load, without re-persisting the default. */
export function initTheme(): ThemeChoice {
  const choice = readThemeChoice();
  applyToDocument(choice);
  return choice;
}
