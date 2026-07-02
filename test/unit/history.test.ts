import { describe, expect, it } from "vitest";
import { collectWatchHistory, type HistoryProgress, type TvTimeShow } from "../../src/core";
import { fakeClient } from "./_support";

const shows: TvTimeShow[] = [
  {
    id: 1,
    name: "Reconciled",
    seen_episodes: 3,
    last_seen: { season_number: 2, number: 1, seen_date: "2020-02-02 00:00:00" },
  },
  { id: 2, name: "Granular", seen_episodes: 1 },
  { id: 3, name: "Broken" },
  { id: 4, name: "NoAnchor", seen_episodes: 5, last_seen: null },
];

const routes = {
  "show/1/seasons": { seasons: [{ number: 1 }, { number: 2 }] },
  "show/1/season/1/episodes": [
    { id: 11, number: 1, is_watched: true, watched_date: "2020-01-01 00:00:00", name: "a" },
    { id: 12, number: 2, is_watched: false, name: "b" },
  ],
  "show/1/season/2/episodes": [{ id: 21, number: 1, is_watched: false, name: "c" }],
  "show/2/seasons": { seasons: [{ number: 1 }] },
  "show/2/season/1/episodes": [
    { id: 31, number: 1, is_watched: true, watched_date: "2021-01-01 00:00:00", name: "x" },
  ],
  "show/3/seasons": () => {
    throw new Error("boom");
  },
  "show/4/seasons": { seasons: [{ number: 1 }] },
  "show/4/season/1/episodes": [{ id: 41, number: 1, is_watched: false, name: "y" }],
};

describe("collectWatchHistory", () => {
  it("reconciles bulk-marked shows, records failures, and leaves anchorless shows alone", async () => {
    const result = await collectWatchHistory(fakeClient(routes), shows, { concurrency: 2 });

    expect(result.failures.map((f) => f.showId)).toEqual([3]);
    expect(result.history).toHaveLength(4);

    const reconciled = result.history.filter((e) => e.show_id === 1);
    expect(reconciled).toHaveLength(3);

    const granular = reconciled.find((e) => e.episode_id === 11);
    expect(granular?.reconstructed).toBe(false);
    expect(granular?.watched_date).toBe("2020-01-01 00:00:00");

    const reconstructed = reconciled.filter((e) => e.reconstructed);
    expect(reconstructed.map((e) => e.episode_id).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([
      12, 21,
    ]);
    expect(reconstructed.every((e) => e.watched_date === "2020-02-02 00:00:00")).toBe(true);

    // A show already consistent with its seen count is not reconstructed.
    const granularOnly = result.history.filter((e) => e.show_id === 2);
    expect(granularOnly).toHaveLength(1);
    expect(granularOnly[0]?.reconstructed).toBe(false);

    // No last_seen anchor → nothing to reconstruct despite the shortfall.
    expect(result.history.filter((e) => e.show_id === 4)).toHaveLength(0);
  });

  it("reports progress once per show, including failures", async () => {
    const events: HistoryProgress[] = [];
    await collectWatchHistory(fakeClient(routes), shows, {
      concurrency: 2,
      onProgress: (p) => events.push(p),
    });
    expect(events).toHaveLength(4);
    expect(events.at(-1)).toMatchObject({ done: 4, total: 4 });
  });

  it("handles an empty show list", async () => {
    const result = await collectWatchHistory(fakeClient(routes), []);
    expect(result).toEqual({ history: [], failures: [] });
  });
});
