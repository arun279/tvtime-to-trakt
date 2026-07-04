import { describe, expect, it } from "vitest";
import { BACKUP_FILE_MESSAGE, loadBundleFromFile } from "../../src/web/orchestrator";
import { watched } from "./_support";

/** A minimal `File` stand-in: only `text()` is read by `loadBundleFromFile`. */
const fileOf = (text: string): File => ({ text: async () => text }) as unknown as File;

describe("loadBundleFromFile (File mode)", () => {
  it("accepts this page's full backup shape and keeps its Trakt projection", async () => {
    // Start from a synthesized bundle, then plant a distinct projection so we can
    // prove a present `trakt` is preserved verbatim rather than rebuilt.
    const base = await loadBundleFromFile(fileOf(JSON.stringify(watched(2))));
    const shows = [{ title: "Kept", ids: { tvdb: 999 }, seasons: [] }];
    const full = { ...base, trakt: { ...base.trakt, shows } };

    const loaded = await loadBundleFromFile(fileOf(JSON.stringify(full)));

    expect(loaded.watchHistory).toHaveLength(2);
    expect(loaded.trakt.shows).toEqual(shows);
    expect(loaded.completeness.captured_episodes).toBe(2);
  });

  it("accepts a bare watch-history array and rebuilds the projection", async () => {
    const loaded = await loadBundleFromFile(fileOf(JSON.stringify(watched(3))));

    expect(loaded.resources).toEqual({});
    expect(loaded.trakt.shows).toHaveLength(1);
    expect(loaded.trakt.shows[0]?.seasons[0]?.episodes).toHaveLength(3);
    expect(loaded.completeness).toMatchObject({
      ok: true,
      captured_episodes: 3,
      shortfall: 0,
      expected_by_stats: null,
    });
  });

  it("rejects an empty or blank file", async () => {
    await expect(loadBundleFromFile(fileOf(""))).rejects.toThrow(BACKUP_FILE_MESSAGE);
    await expect(loadBundleFromFile(fileOf("   \n"))).rejects.toThrow(BACKUP_FILE_MESSAGE);
  });

  it("rejects a file that isn't JSON", async () => {
    await expect(loadBundleFromFile(fileOf("not json {"))).rejects.toThrow(BACKUP_FILE_MESSAGE);
  });

  it("rejects an over-sized file without reading it into memory", async () => {
    // 1 GiB is far past any real backup (~45 MB for a 100k-episode account); the
    // guard must trip on `size` before `text()` materializes the whole string.
    const huge = {
      size: 1024 * 1024 * 1024,
      text: async () => {
        throw new Error("must not read an over-sized file");
      },
    } as unknown as File;
    await expect(loadBundleFromFile(huge)).rejects.toThrow(BACKUP_FILE_MESSAGE);
  });

  it("rejects JSON that isn't a recognizable backup", async () => {
    await expect(loadBundleFromFile(fileOf("42"))).rejects.toThrow(BACKUP_FILE_MESSAGE);
    await expect(loadBundleFromFile(fileOf(JSON.stringify({ foo: "bar" })))).rejects.toThrow(
      BACKUP_FILE_MESSAGE,
    );
  });
});
