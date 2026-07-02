import { describe, expect, it } from "vitest";
import { computeCompleteness, ShowFailure, type TvTimeShow } from "../../src/core";
import { watched } from "./_support";

function show(seenEpisodes: number): TvTimeShow {
  return { id: 1, name: "Show", seen_episodes: seenEpisodes };
}

describe("computeCompleteness", () => {
  it("passes when captured meets the followed-shows sum exactly", () => {
    const report = computeCompleteness(watched(1000), [show(1000)], null, []);
    expect(report.ok).toBe(true);
    expect(report.shortfall).toBe(0);
    expect(report.expected_by_followed_shows).toBe(1000);
  });

  it("tolerates a shortfall within max(5, 0.5%)", () => {
    // expected 1000 → tolerance max(5, 5) = 5; captured 996 → shortfall 4.
    expect(computeCompleteness(watched(996), [show(1000)], null, []).ok).toBe(true);
  });

  it("fails when the shortfall exceeds the tolerance", () => {
    const report = computeCompleteness(watched(990), [show(1000)], null, []);
    expect(report.ok).toBe(false);
    expect(report.shortfall).toBe(10);
  });

  it("uses the 0.5% branch above 1000 expected episodes", () => {
    // expected 2000 → tolerance max(5, 10) = 10.
    expect(computeCompleteness(watched(1991), [show(2000)], null, []).ok).toBe(true);
    expect(computeCompleteness(watched(1988), [show(2000)], null, []).ok).toBe(false);
  });

  it("fails on any per-show failure even with no shortfall", () => {
    const failure = new ShowFailure(42, "Broken", new Error("boom"));
    const report = computeCompleteness(watched(1000), [show(1000)], null, [failure]);
    expect(report.ok).toBe(false);
    expect(report.failed_shows).toEqual([{ id: 42, name: "Broken", error: "Broken (42): boom" }]);
  });

  it("counts reconstructed episodes and passes stats through", () => {
    const history = [...watched(5, false), ...watched(3, true)];
    const report = computeCompleteness(history, [show(8)], { nb_episodes_seen: 8 }, []);
    expect(report.reconstructed_episodes).toBe(3);
    expect(report.captured_episodes).toBe(8);
    expect(report.expected_by_stats).toBe(8);
  });
});
