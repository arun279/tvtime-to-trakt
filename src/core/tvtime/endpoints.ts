/**
 * The account export plan: every user-scoped endpoint that returns the
 * account's own data. `{uid}` is filled from the token.
 *
 * The complete per-episode history is deliberately absent:
 * `user/{uid}/watched_episodes` caps at ~4k rows server-side and drops whole
 * bulk-marked shows. `collectWatchHistory` enumerates it faithfully per show.
 */

export interface AccountEndpoint {
  readonly name: string;
  readonly path: string;
}

export const EXPORT_PLAN: readonly AccountEndpoint[] = [
  // identity & settings
  { name: "profile", path: "user/{uid}" },
  { name: "parameters", path: "user/{uid}/parameters" },
  { name: "stats", path: "user/{uid}/stats" },
  // library & tracking
  { name: "followed_shows", path: "user/{uid}/followed_shows" },
  { name: "to_watch", path: "user/{uid}/to_watch" },
  { name: "for_later", path: "user/{uid}/for_later" },
  // collections & achievements
  { name: "lists", path: "user/{uid}/lists" },
  { name: "badges", path: "user/{uid}/badges" },
  // social graph
  { name: "friends", path: "user/{uid}/friends" },
  { name: "followers", path: "user/{uid}/followers" },
  { name: "following", path: "user/{uid}/following" },
  // activity
  { name: "comments", path: "user/{uid}/comments" },
  { name: "notifications", path: "user/{uid}/notifications" },
];
