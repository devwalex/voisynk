import type { ReaderStatus, SpeechDocument } from "@voisynk/core";
import { describe, expect, it } from "vitest";
import { afterOldRunFailed, remakeNow } from "./restart";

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

describe("a failure from the engine run that ended", () => {
  const document = {} as SpeechDocument;

  it("is forgotten by a reading still held, which is made again when play is pressed", () => {
    expect(afterOldRunFailed(true, { document, error: "isn't answering" })).toBe("forget");
  });

  it("makes a reading it dropped (nothing left to play) again at once", () => {
    expect(afterOldRunFailed(true, { document: null, error: "isn't answering" })).toBe("remake");
  });

  it("leaves a reading made by the running engine as it is: its failure is true", () => {
    expect(afterOldRunFailed(false, { document, error: "isn't answering" })).toBeNull();
    expect(afterOldRunFailed(false, { document: null, error: "isn't answering" })).toBeNull();
  });

  it("does nothing without a failure", () => {
    expect(afterOldRunFailed(true, { document, error: null })).toBeNull();
    expect(afterOldRunFailed(true, { document: null, error: null })).toBeNull();
  });
});
