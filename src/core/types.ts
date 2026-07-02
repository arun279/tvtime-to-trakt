/**
 * Domain types and API-boundary Zod schemas.
 *
 * The `*Schema` values validate JSON crossing a network boundary (TV Time or
 * Trakt). They intentionally `.passthrough()` unknown keys: the real payloads
 * carry dozens of fields we don't model, and dropping them would be a lie about
 * what the API returned. Plain `interface`s describe values we construct
 * ourselves (watch records, Trakt sync payloads, reports) — no validation needed.
 */

import { z } from "zod";

// --- TV Time: incoming payloads (validated at the boundary) -----------------

/** JWT access-token claims. Only `id` is required to drive the export. */
export const jwtClaimsSchema = z
  .object({
    id: z.union([z.number(), z.string()]).optional(),
    username: z.string().optional(),
  })
  .passthrough();
export type JwtClaims = z.infer<typeof jwtClaimsSchema>;

/** A show's last-watched anchor; used to reconstruct bulk-marked history. */
export const lastSeenSchema = z
  .object({
    id: z.number().optional(),
    season_number: z.number().nullable().optional(),
    number: z.number().nullable().optional(),
    seen_date: z.string().nullable().optional(),
  })
  .passthrough();
export type LastSeen = z.infer<typeof lastSeenSchema>;

/** One element of `user/{id}/followed_shows` (the subset the export reads). */
export const tvTimeShowSchema = z
  .object({
    id: z.number(),
    name: z.string().nullable().optional(),
    status: z.string().nullable().optional(),
    seen_episodes: z.number().nullable().optional(),
    aired_episodes: z.number().nullable().optional(),
    up_to_date: z.boolean().optional(),
    favorite: z.boolean().optional(),
    archived: z.boolean().optional(),
    last_seen: lastSeenSchema.nullable().optional(),
  })
  .passthrough();
export type TvTimeShow = z.infer<typeof tvTimeShowSchema>;

export const followedShowsSchema = z.array(tvTimeShowSchema);

/** Minimal show reference embedded in episode payloads. */
export const showRefSchema = z
  .object({ id: z.number(), name: z.string().nullable().optional() })
  .passthrough();
export type ShowRef = z.infer<typeof showRefSchema>;

/** An element of `show/{id}/seasons`. Season id scheme is `"{showId}_S{n}"`. */
export const seasonSchema = z
  .object({
    id: z.union([z.number(), z.string()]).optional(),
    number: z.number(),
  })
  .passthrough();
export type Season = z.infer<typeof seasonSchema>;

export const seasonsResponseSchema = z
  .object({ seasons: z.array(seasonSchema).default([]) })
  .passthrough();

/**
 * An episode. The per-season history endpoint returns only
 * `id,number,is_watched,watched_date,name`; richer contexts (`to_watch`,
 * `watched_episodes`) add `season_number`, `is_special`, and an embedded `show`.
 * Everything past `number` is therefore optional.
 */
export const episodeSchema = z
  .object({
    id: z.number().optional(),
    number: z.number().nullable().optional(),
    name: z.string().nullable().optional(),
    is_watched: z.boolean().optional(),
    watched_date: z.string().nullable().optional(),
    season_number: z.number().nullable().optional(),
    is_special: z.boolean().optional(),
    show: showRefSchema.optional(),
  })
  .passthrough();
export type Episode = z.infer<typeof episodeSchema>;

/** The per-season episodes endpoint returns a bare array (or null). */
export const episodesResponseSchema = z.array(episodeSchema);

/** An element of `user/{id}/for_later` — the watchlist source. */
export const watchlistSourceSchema = z
  .object({ id: z.number(), name: z.string().nullable().optional() })
  .passthrough();
export type WatchlistSource = z.infer<typeof watchlistSourceSchema>;

export const forLaterSchema = z.array(watchlistSourceSchema);

/** `user/{id}/stats` — only the seen-episode counter is consumed. */
export const statsSchema = z
  .object({ nb_episodes_seen: z.number().nullable().optional() })
  .passthrough();
export type TvTimeStats = z.infer<typeof statsSchema>;

// --- Watch history (values we build) ----------------------------------------

/** One watched episode in the canonical, complete history. */
export interface WatchedEpisode {
  show_id: number;
  show: string | null;
  season: number;
  number: number | null;
  episode_id: number | null;
  name: string | null;
  watched_date: string | null;
  /** True when filled in from a bulk-mark rather than a per-episode flag. */
  reconstructed: boolean;
}

/** The completeness gate: captured episodes vs the account's own counters. */
export interface CompletenessReport {
  ok: boolean;
  captured_episodes: number;
  reconstructed_episodes: number;
  expected_by_followed_shows: number;
  expected_by_stats: number | null;
  shortfall: number;
  failed_shows: { id: number; name: string | null; error: string }[];
}

/** Raw account resources, keyed by `EXPORT_PLAN` name, exactly as returned. */
export type TvTimeResources = Record<string, unknown>;

/** What {@link runExport} returns. */
export interface ExportResult {
  resources: TvTimeResources;
  watchHistory: WatchedEpisode[];
  completeness: CompletenessReport;
}

/** The downloadable, zero-storage bundle (export + ready Trakt projection). */
export interface ExportBundle extends ExportResult {
  trakt: {
    shows: TraktShow[];
    watchlist: TraktWatchlistShow[];
    collisions: Collision[];
  };
}

// --- Trakt: outgoing sync payloads (values we build) ------------------------

export interface TraktEpisode {
  number: number | null;
  watched_at?: string;
}

export interface TraktSeason {
  number: number;
  episodes: TraktEpisode[];
}

export interface TraktShow {
  title: string | null;
  ids: { tvdb: number };
  seasons: TraktSeason[];
}

export interface TraktWatchlistShow {
  title: string | null;
  ids: { tvdb: number };
}

/** Episodes that collapse into one `(show, season, number)` Trakt slot. */
export interface Collision {
  show: string | null;
  show_id: number;
  season: number;
  number: number | null;
  episodes: (string | null)[];
}
