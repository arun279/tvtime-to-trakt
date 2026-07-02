/**
 * The icon set, one outline style for a consistent visual language (Rams #1).
 *
 * Icons are decorative (`aria-hidden`): every one is rendered next to a real
 * text label, so meaning survives with images off and in grayscale (WCAG
 * 1.4.1). Warning (triangle) and danger (octagon) are deliberately different
 * SHAPES, not just different colors, so status reads without hue.
 *
 * Each icon is one line built by `makeIcon`, which owns the shared <svg> frame;
 * the callback returns fresh path nodes per render (never a shared vnode).
 */

import type { ComponentChildren, JSX } from "preact";

export interface IconProps {
  class?: string;
}

function makeIcon(paths: () => ComponentChildren): (props: IconProps) => JSX.Element {
  return ({ class: cls }) => (
    <svg
      class={cls}
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths()}
    </svg>
  );
}

export const CheckIcon = makeIcon(() => <path d="M20 6 9 17l-5-5" />);

export const WarningIcon = makeIcon(() => (
  <>
    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
    <line x1="12" y1="9" x2="12" y2="13" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </>
));

export const InfoIcon = makeIcon(() => (
  <>
    <circle cx="12" cy="12" r="10" />
    <line x1="12" y1="16" x2="12" y2="12" />
    <line x1="12" y1="8" x2="12.01" y2="8" />
  </>
));

export const DangerIcon = makeIcon(() => (
  <>
    <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86" />
    <line x1="15" y1="9" x2="9" y2="15" />
    <line x1="9" y1="9" x2="15" y2="15" />
  </>
));

export const LockIcon = makeIcon(() => (
  <>
    <rect x="3" y="11" width="18" height="11" rx="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </>
));

export const DownloadIcon = makeIcon(() => (
  <>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </>
));

export const SunIcon = makeIcon(() => (
  <>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </>
));

export const MoonIcon = makeIcon(() => (
  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
));

export const MonitorIcon = makeIcon(() => (
  <>
    <rect x="2" y="3" width="20" height="14" rx="2" />
    <line x1="8" y1="21" x2="16" y2="21" />
    <line x1="12" y1="17" x2="12" y2="21" />
  </>
));

export const SpinnerIcon = makeIcon(() => (
  <>
    <circle cx="12" cy="12" r="9" stroke-opacity="0.25" />
    <path d="M21 12a9 9 0 0 0-9-9" />
  </>
));
