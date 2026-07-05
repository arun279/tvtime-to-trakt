/** Public surface of the runtime-agnostic core (browser, Node, and Workers). */

export {
  type DeviceAuthorization,
  type SyncHistoryResult,
  TRAKT_API_BASE,
  TRAKT_USER_AGENT,
  TraktClient,
  TraktError,
} from "./trakt/client";
// Trakt
export { buildHistory, buildWatchlist, collisions, countEpisodes } from "./trakt/transform";

// TV Time
export { SignInError, signIn } from "./tvtime/auth";
export {
  decodeJwt,
  TVTIME_API_BASE,
  TVTIME_AUTH_BASE,
  TVTIME_DESKTOP_USER_AGENT,
  TVTIME_WEB_ORIGIN,
  TvTimeClient,
} from "./tvtime/client";
export { EXPORT_PLAN } from "./tvtime/endpoints";
export { computeCompleteness, type ExportProgress, runExport } from "./tvtime/export";
export { collectWatchHistory, type HistoryProgress, ShowFailure } from "./tvtime/history";
// Domain types + API-boundary schemas
export type {
  CompletenessReport,
  ExportBundle,
  TraktShow,
  TvTimeShow,
  WatchedEpisode,
  WatchlistSource,
} from "./types";
export { followedShowsSchema, forLaterSchema } from "./types";
