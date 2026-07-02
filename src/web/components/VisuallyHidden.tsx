import type { ComponentChildren } from "preact";

/** Text present for assistive tech but not shown visually (WCAG 1.3.1). */
export function VisuallyHidden({ children }: { children: ComponentChildren }) {
  return <span class="visually-hidden">{children}</span>;
}
