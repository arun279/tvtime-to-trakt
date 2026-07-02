import { describe, expect, it } from "vitest";
import { buildHistory, collisions, type WatchedEpisode } from "../../src/core";

/** Seinfeld's two-part finale: two episodes share season 9 number 23. */
const finale: WatchedEpisode[] = [
  {
    show_id: 79169,
    show: "Seinfeld",
    season: 9,
    number: 22,
    episode_id: 1,
    name: "The Chronicle",
    watched_date: "2010-01-01 00:00:00",
    reconstructed: false,
  },
  {
    show_id: 79169,
    show: "Seinfeld",
    season: 9,
    number: 23,
    episode_id: 2,
    name: "The Finale, Part 1",
    watched_date: "2010-01-02 00:00:00",
    reconstructed: false,
  },
  {
    show_id: 79169,
    show: "Seinfeld",
    season: 9,
    number: 23,
    episode_id: 3,
    name: "The Finale, Part 2",
    watched_date: "2010-01-02 00:00:00",
    reconstructed: false,
  },
];

describe("collisions", () => {
  it("surfaces episodes sharing one (show, season, number) slot", () => {
    const found = collisions(finale);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      show: "Seinfeld",
      show_id: 79169,
      season: 9,
      number: 23,
    });
    expect(found[0]?.episodes).toEqual(["The Finale, Part 1", "The Finale, Part 2"]);
  });

  it("reports nothing when every episode has a distinct slot", () => {
    expect(collisions([finale[0] as WatchedEpisode])).toEqual([]);
  });

  it("the Trakt projection collapses collided episodes into one slot", () => {
    const [show] = buildHistory(finale);
    const season9 = show?.seasons.find((s) => s.number === 9);
    expect(season9?.episodes.filter((e) => e.number === 23)).toHaveLength(1);
  });
});
