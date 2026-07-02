/**
 * Complete watch-history collection.
 *
 * The obvious endpoint, `user/{id}/watched_episodes`, is capped at ~4,000 rows
 * server-side and omits whole shows marked seen in bulk — so it silently loses
 * more than half of a long-lived account. The only faithful source is per show:
 * enumerate every season and read each episode's `is_watched` / `watched_date`.
 *
 * TV Time's own data can be internally inconsistent — a show bulk-marked watched
 * (`seen_episodes`/`last_seen` set) whose per-episode flags were never written.
 * We reconcile those: when the show-level count exceeds the flagged episodes, we
 * fill episodes up to `last_seen` (dated with the bulk-mark date) and tag them
 * `reconstructed: true` so provenance stays explicit.
 */

import {
  type Episode,
  episodesResponseSchema,
  seasonsResponseSchema,
  type TvTimeShow,
  type WatchedEpisode,
} from "../types";
import type { TvTimeClient } from "./client";

const EPISODE_FIELDS = "id,number,is_watched,watched_date,name";
const DEFAULT_CONCURRENCY = 6;

/** A show whose seasons/episodes could not be read. Recorded, never fatal. */
export class ShowFailure {
  constructor(
    readonly showId: number,
    readonly name: string | null,
    readonly cause: unknown,
  ) {}

  get message(): string {
    const reason = this.cause instanceof Error ? this.cause.message : String(this.cause);
    return `${this.name ?? "?"} (${this.showId}): ${reason}`;
  }
}

export interface HistoryProgress {
  done: number;
  total: number;
  episodes: number;
}

export interface CollectOptions {
  concurrency?: number;
  onProgress?: (progress: HistoryProgress) => void;
}

export interface CollectResult {
  history: WatchedEpisode[];
  failures: ShowFailure[];
}

type OrderedEpisode = { season: number; episode: Episode };

function record(
  show: TvTimeShow,
  season: number,
  episode: Episode,
  watchedDate: string | null,
  reconstructed: boolean,
): WatchedEpisode {
  return {
    show_id: show.id,
    show: show.name ?? null,
    season,
    number: episode.number ?? null,
    episode_id: episode.id ?? null,
    name: episode.name ?? null,
    watched_date: watchedDate,
    reconstructed,
  };
}

async function collectShow(client: TvTimeClient, show: TvTimeShow): Promise<WatchedEpisode[]> {
  const { seasons } = seasonsResponseSchema.parse(await client.get(`show/${show.id}/seasons`));

  const ordered: OrderedEpisode[] = [];
  for (const season of [...seasons].sort((a, b) => a.number - b.number)) {
    const raw = await client.get(`show/${show.id}/season/${season.number}/episodes`, {
      fields: EPISODE_FIELDS,
    });
    const episodes = raw == null ? [] : episodesResponseSchema.parse(raw);
    for (const episode of episodes) ordered.push({ season: season.number, episode });
  }

  let seen = ordered
    .filter(({ episode }) => episode.is_watched)
    .map(({ season, episode }) =>
      record(show, season, episode, episode.watched_date ?? null, false),
    );

  if (seen.length < (show.seen_episodes ?? 0)) {
    seen = reconcile(show, ordered, seen);
  }
  return seen;
}

/** Fill episodes up to `last_seen` that the show total implies but flags miss. */
function reconcile(
  show: TvTimeShow,
  ordered: OrderedEpisode[],
  granular: WatchedEpisode[],
): WatchedEpisode[] {
  const last = show.last_seen ?? {};
  const lastSeason = last.season_number ?? null;
  if (lastSeason == null) return granular; // nothing to anchor reconstruction to
  const lastNumber = last.number ?? 0;
  const date = last.seen_date ?? null;
  const flagged = new Set(granular.map((r) => r.episode_id));

  const records = [...granular];
  for (const { season, episode } of ordered) {
    if (episode.id != null && flagged.has(episode.id)) continue;
    if (isAtOrBefore(season, episode.number ?? 0, lastSeason, lastNumber)) {
      records.push(record(show, season, episode, date, true));
    }
  }
  return records;
}

/** Air-order tuple compare: `(season, number) <= (lastSeason, lastNumber)`. */
function isAtOrBefore(
  season: number,
  number: number,
  lastSeason: number,
  lastNumber: number,
): boolean {
  return season < lastSeason || (season === lastSeason && number <= lastNumber);
}

/**
 * Every seen episode across `shows`, plus any shows that errored. Shows are
 * collected through a bounded promise pool; a failure is recorded, not fatal.
 */
export async function collectWatchHistory(
  client: TvTimeClient,
  shows: readonly TvTimeShow[],
  options: CollectOptions = {},
): Promise<CollectResult> {
  const concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;
  const onProgress = options.onProgress;
  const total = shows.length;

  const history: WatchedEpisode[] = [];
  const failures: ShowFailure[] = [];
  let done = 0;
  let index = 0;

  async function worker(): Promise<void> {
    while (index < total) {
      const current = index++;
      const show = shows[current];
      if (show === undefined) continue;
      try {
        history.push(...(await collectShow(client, show)));
      } catch (err) {
        failures.push(new ShowFailure(show.id, show.name ?? null, err));
      }
      done++;
      onProgress?.({ done, total, episodes: history.length });
    }
  }

  const runners = Array.from({ length: Math.min(concurrency, total) }, () => worker());
  await Promise.all(runners);

  history.sort(
    (a, b) =>
      (a.watched_date ?? "").localeCompare(b.watched_date ?? "") ||
      a.show_id - b.show_id ||
      a.season - b.season ||
      (a.number ?? 0) - (b.number ?? 0),
  );
  return { history, failures };
}
