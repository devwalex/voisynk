import type { ReaderStatus } from "@voisynk/core";
import { describe, expect, it } from "vitest";
import { remakeNow } from "./restart";

describe("after the engine restarts", () => {
  it("makes the reading again at once in a window that plays it and shows", () => {
    expect(remakeNow("playing", true)).toBe(true);
    expect(remakeNow("buffering", true)).toBe(true);
  });

  it("makes it again when play is pressed in a hidden window", () => {
    expect(remakeNow("playing", false)).toBe(false);
    expect(remakeNow("buffering", false)).toBe(false);
  });

  it("makes it again when play is pressed in a window that isn't playing", () => {
    for (const status of ["paused", "stopped", "ended", "empty"] satisfies ReaderStatus[]) {
      expect(remakeNow(status, true)).toBe(false);
      expect(remakeNow(status, false)).toBe(false);
    }
  });

  it("makes a reading still on its way again at once where it shows, as it's about to play", () => {
    expect(remakeNow("loading", true)).toBe(true);
    expect(remakeNow("loading", false)).toBe(false);
  });
});
