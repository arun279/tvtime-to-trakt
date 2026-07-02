/**
 * Run the full account export and gate it on completeness.
 *
 * The completeness check is the point: it compares episodes captured against the
 * account's own seen counters (`Σ followed_shows.seen_episodes`) and fails
 * loudly on a shortfall, so a silent server-side cap can never masquerade as
 * "done". Threshold ported from `exporter.py`: `shortfall <= max(5, 0.5%)`.
 */

import {
  type CompletenessReport,
  type ExportResult,
  followedShowsSchema,
  statsSchema,
  type TvTimeResources,
  type TvTimeShow,
  type TvTimeStats,
  type WatchedEpisode,
} from "../types";
import type { TvTimeClient } from "./client";
import { EXPORT_PLAN } from "./endpoints";
import { collectWatchHistory, type ShowFailure } from "./history";

export type ExportProgress =
  | { phase: "resource"; name: string; index: number; total: number; ok: boolean; error?: string }
  | { phase: "history"; done: number; total: number; episodes: number };

export interface RunExportOptions {
  onProgress?: (event: ExportProgress) => void;
  concurrency?: number;
}

export async function runExport(
  client: TvTimeClient,
  options: RunExportOptions = {},
): Promise<ExportResult> {
  const { onProgress, concurrency } = options;
  const resources: TvTimeResources = {};
  const total = EXPORT_PLAN.length;

  let index = 0;
  for (const { name, path } of EXPORT_PLAN) {
    index += 1;
    try {
      resources[name] = await client.get(path.replace("{uid}", client.userId));
      onProgress?.({ phase: "resource", name, index, total, ok: true });
    } catch (err) {
      onProgress?.({ phase: "resource", name, index, total, ok: false, error: errorMessage(err) });
    }
  }

  const rawShows = resources["followed_shows"];
  const shows: TvTimeShow[] = rawShows == null ? [] : followedShowsSchema.parse(rawShows);
  const rawStats = resources["stats"];
  const stats: TvTimeStats | null = rawStats == null ? null : statsSchema.parse(rawStats);

  const { history, failures } = await collectWatchHistory(client, shows, {
    concurrency,
    onProgress: (p) => onProgress?.({ phase: "history", ...p }),
  });

  return {
    resources,
    watchHistory: history,
    completeness: computeCompleteness(history, shows, stats, failures),
  };
}

/** Pure completeness math — compares captured history against seen counters. */
export function computeCompleteness(
  history: readonly WatchedEpisode[],
  shows: readonly TvTimeShow[],
  stats: TvTimeStats | null,
  failures: readonly ShowFailure[],
): CompletenessReport {
  const captured = history.length;
  const reconstructed = history.filter((e) => e.reconstructed).length;
  const expectedByShows = shows.reduce((sum, s) => sum + (s.seen_episodes ?? 0), 0);
  const shortfall = Math.max(0, expectedByShows - captured);
  const tolerance = Math.max(5, Math.floor(expectedByShows * 0.005));
  const ok = failures.length === 0 && shortfall <= tolerance;
  return {
    ok,
    captured_episodes: captured,
    reconstructed_episodes: reconstructed,
    expected_by_followed_shows: expectedByShows,
    expected_by_stats: stats?.nb_episodes_seen ?? null,
    shortfall,
    failed_shows: failures.map((f) => ({ id: f.showId, name: f.name, error: f.message })),
  };
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
