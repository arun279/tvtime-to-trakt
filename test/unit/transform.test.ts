import { describe, expect, it } from "vitest";
import {
  buildHistory,
  buildWatchlist,
  countEpisodes,
  type WatchedEpisode,
  type WatchlistSource,
} from "../../src/core";

function row(overrides: Partial<WatchedEpisode>): WatchedEpisode {
  return {
    show_id: 383203,
    show: "Ted Lasso",
    season: 1,
    number: 1,
    episode_id: 1,
    name: "Pilot",
    watched_date: null,
    reconstructed: false,
    ...overrides,
  };
}

describe("buildHistory", () => {
  it("groups by show and keys shows by their TheTVDB id", () => {
    const shows = buildHistory([
      row({ show_id: 383203, show: "Ted Lasso", season: 1, number: 1 }),
      row({ show_id: 330500, show: "Absentia", season: 1, number: 1 }),
    ]);
    expect(shows).toHaveLength(2);
    expect(shows.map((s) => s.ids.tvdb).sort((a, b) => a - b)).toEqual([330500, 383203]);
    expect(shows.find((s) => s.ids.tvdb === 383203)?.title).toBe("Ted Lasso");
  });

  it("sorts seasons ascending and nests episodes", () => {
    const [show] = buildHistory([
      row({ season: 2, number: 1 }),
      row({ season: 1, number: 3 }),
      row({ season: 1, number: 1 }),
    ]);
    expect(show?.seasons.map((s) => s.number)).toEqual([1, 2]);
    expect(show?.seasons[0]?.episodes.map((e) => e.number)).toEqual([3, 1]);
  });

  it("converts watched_date to ISO-8601 UTC and omits watched_at when absent", () => {
    const [show] = buildHistory([
      row({ season: 1, number: 1, watched_date: "2020-07-27 01:36:11" }),
      row({ season: 1, number: 2, watched_date: null }),
    ]);
    const [first, second] = show?.seasons[0]?.episodes ?? [];
    expect(first?.watched_at).toBe("2020-07-27T01:36:11.000Z");
    expect(second && "watched_at" in second).toBe(false);
  });
});

describe("countEpisodes", () => {
  it("totals episodes across all shows and seasons", () => {
    const shows = buildHistory([
      row({ show_id: 1, season: 1, number: 1 }),
      row({ show_id: 1, season: 2, number: 1 }),
      row({ show_id: 2, season: 1, number: 1 }),
    ]);
    expect(countEpisodes(shows)).toBe(3);
  });
});

describe("buildWatchlist", () => {
  it("maps for_later shows to Trakt watchlist entries", () => {
    const forLater: WatchlistSource[] = [
      { id: 319895, name: "Little Things" },
      { id: 12345, name: null },
    ];
    expect(buildWatchlist(forLater)).toEqual([
      { title: "Little Things", ids: { tvdb: 319895 } },
      { title: null, ids: { tvdb: 12345 } },
    ]);
  });
});
