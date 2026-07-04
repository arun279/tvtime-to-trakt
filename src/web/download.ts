import type { ExportBundle } from "../core";

/** Serialize the finished export to a JSON file the user downloads and keeps. */
export function downloadBundle(bundle: ExportBundle, username: string): void {
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `tvtime-${username}-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}
