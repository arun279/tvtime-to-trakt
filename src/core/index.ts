/** Public surface of the runtime-agnostic core (browser, Node, and Workers). */

export {
  type DeviceAuthorization,
  type SyncHistoryResult,
  TRAKT_API_BASE,
  TraktClient,
  type TraktClientOptions,
  TraktError,
} from "./trakt/client";
// Trakt
export { buildHistory, buildWatchlist, collisions, countEpisodes } from "./trakt/transform";

// TV Time
export {
  decodeJwt,
  TVTIME_API_BASE,
  TvTimeClient,
  type TvTimeClientOptions,
  TvTimeError,
} from "./tvtime/client";
export { type AccountEndpoint, EXPORT_PLAN } from "./tvtime/endpoints";
export {
  computeCompleteness,
  type ExportProgress,
  type RunExportOptions,
  runExport,
} from "./tvtime/export";
export {
  type CollectOptions,
  type CollectResult,
  collectWatchHistory,
  type HistoryProgress,
  ShowFailure,
} from "./tvtime/history";
// Domain types + API-boundary schemas
export type {
  Collision,
  CompletenessReport,
  Episode,
  ExportBundle,
  ExportResult,
  JwtClaims,
  LastSeen,
  Season,
  ShowRef,
  TraktEpisode,
  TraktSeason,
  TraktShow,
  TraktWatchlistShow,
  TvTimeResources,
  TvTimeShow,
  TvTimeStats,
  WatchedEpisode,
  WatchlistSource,
} from "./types";
export {
  episodeSchema,
  followedShowsSchema,
  forLaterSchema,
  jwtClaimsSchema,
  seasonsResponseSchema,
  statsSchema,
  tvTimeShowSchema,
  watchlistSourceSchema,
} from "./types";
