import { describe, expect, it } from "vitest";
import { engineRestarted, readingHeader, voiceChange } from "./logbook";

const at = new Date(2026, 9, 23, 11, 5, 2);

describe("readingHeader", () => {
  it("marks a new reading with the time, where it came from, the voice, its length and how it starts", () => {
    const text = "The three steps of perception are\nsensation, organisation and interpretation, in that order.";
    expect(readingHeader(at, "Safari", "Heart", text)).toBe(
      "\n── 11:05:02 · New reading from Safari · Heart · 92 characters ──\n" +
        '   "The three steps of perception are sensation, organisation and interpre…"',
    );
  });

  it("names the clipboard and the screen as places, and counts with separators", () => {
    expect(readingHeader(at, "Clipboard", "Heart", "Hi.")).toContain("New reading from the clipboard ·");
    expect(readingHeader(at, "Screen", "Heart", "Hi.")).toContain("New reading from the screen ·");
    expect(readingHeader(at, "Safari", "Heart", "a".repeat(1240))).toContain("· 1,240 characters ──");
  });
});

describe("readingHeader without an app name", () => {
  it("says from an app when the helper saw no frontmost app", () => {
    expect(readingHeader(at, "", "Heart", "Hi.")).toContain("New reading from an app ·");
    expect(readingHeader(at, "  ", "Heart", "Hi.")).toContain("New reading from an app ·");
  });
});

describe("voiceChange", () => {
  it("says the same text goes on in another voice", () => {
    expect(voiceChange(at, "Bella")).toBe("── 11:05:02 · Same text, now in the voice Bella ──");
  });
});

describe("engineRestarted", () => {
  it("says the same text goes on from the same place after the engine restarted", () => {
    expect(engineRestarted(at)).toBe("── 11:05:02 · The speech engine restarted; same text, same place ──");
  });
});
