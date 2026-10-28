import { describe, expect, it } from "vitest";
import { cacheSummary } from "./cache";

const stats = { bytes: 205_922_812, pieces: 473, limit: 500_000_000, lowDisk: false };

describe("cacheSummary", () => {
  it("shows the size against the limit, as Finder counts megabytes", () => {
    expect(cacheSummary({ state: "shown", stats, cleared: null })).toEqual({
      line: "Speech cache: 206 MB of 500 MB",
      notes: [],
      problem: null,
      canClear: true,
    });
  });

  it("says when the cache is empty or holds less than a megabyte", () => {
    const empty = cacheSummary({ state: "shown", stats: { ...stats, bytes: 0, pieces: 0 }, cleared: null });
    expect([empty.line, empty.canClear]).toEqual(["Speech cache: empty", false]);
    const little = cacheSummary({ state: "shown", stats: { ...stats, bytes: 120_000, pieces: 1 }, cleared: null });
    expect(little.line).toBe("Speech cache: less than 1 MB of 500 MB");
  });

  it("says what a clear deleted, and what it kept for the reading in progress", () => {
    const after = { ...stats, bytes: 2_000_000, pieces: 3 };
    expect(cacheSummary({ state: "shown", stats: after, cleared: { cleared: 203_000_000, kept: 2_000_000 } }).notes).toEqual([
      "Cleared 203 MB · 2 MB kept for the reading in progress",
    ]);
    const all = { ...stats, bytes: 0, pieces: 0 };
    expect(cacheSummary({ state: "shown", stats: all, cleared: { cleared: 205_922_812, kept: 0 } }).notes).toEqual([
      "Cleared 206 MB",
    ]);
    expect(cacheSummary({ state: "shown", stats: after, cleared: { cleared: 0, kept: 2_000_000 } }).notes).toEqual([
      "Nothing to clear · 2 MB kept for the reading in progress",
    ]);
  });

  it("says when the disk is low", () => {
    expect(cacheSummary({ state: "shown", stats: { ...stats, lowDisk: true }, cleared: null }).notes).toEqual([
      "Your Mac has less than 5 GB free, so new speech isn't being kept.",
    ]);
  });

  it("waits for the engine, then for its answer", () => {
    expect(cacheSummary({ state: "unavailable" })).toEqual({
      line: "Speech cache: available once the speech engine is running",
      notes: [],
      problem: null,
      canClear: false,
    });
    expect(cacheSummary({ state: "loading" })).toMatchObject({ line: "Speech cache: checking…", canClear: false });
  });

  it("shows a failure, and still lets the user try clearing", () => {
    expect(cacheSummary({ state: "failed", error: "The speech engine isn't answering." })).toEqual({
      line: "Speech cache",
      notes: [],
      problem: "The speech engine isn't answering.",
      canClear: true,
    });
  });

  it("says less than 1 MB inside the cleared and kept notes", () => {
    const after = { ...stats, bytes: 120_000, pieces: 1 };
    expect(cacheSummary({ state: "shown", stats: after, cleared: { cleared: 100_000, kept: 120_000 } }).notes).toEqual([
      "Cleared less than 1 MB · less than 1 MB kept for the reading in progress",
    ]);
  });

  it("puts the clear's note before the low-disk note", () => {
    const low = { ...stats, lowDisk: true };
    expect(cacheSummary({ state: "shown", stats: low, cleared: { cleared: 203_000_000, kept: 0 } }).notes).toEqual([
      "Cleared 203 MB",
      "Your Mac has less than 5 GB free, so new speech isn't being kept.",
    ]);
  });

  it("rounds 500,000 bytes up to 1 MB, the edge of 'less than 1 MB'", () => {
    const edge = { ...stats, bytes: 500_000, pieces: 1 };
    expect(cacheSummary({ state: "shown", stats: edge, cleared: null }).line).toBe("Speech cache: 1 MB of 500 MB");
  });
});
