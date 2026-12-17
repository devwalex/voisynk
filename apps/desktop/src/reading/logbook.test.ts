import { describe, expect, it } from "vitest";
import { engineRestarted, highlightNote, readingHeader, voiceChange } from "./logbook";

const at = new Date(2026, 9, 23, 11, 5, 2);

describe("readingHeader", () => {
  it("marks a new reading with the time, where it came from, the voice, its length and how it starts", () => {
    const text = "The three steps of perception are\nsensation, organisation and interpretation, in that order.";
    expect(readingHeader(at, "Safari", "Heart", text)).toBe(
      "\n── 11:05:02 · New reading from Safari · Heart · 92 characters ──\n" +
        "   «The three steps of perception are sensation, organisation and interpre…»\n" +
        "   about: 92 characters · Latin · line breaks · longest word 14 letters",
    );
  });

  it("marks the quote, so a report leaves it out, and the text can't end the mark early", () => {
    expect(readingHeader(at, "Safari", "Heart", "He said «stop» twice.").split("\n")[2]).toBe("   «He said ‹stop› twice.»");
    expect(readingHeader(at, "Safari", "Heart", "a\u001b[31mb\u0085c").split("\n")[2]).toBe("   «a [31mb c»");
  });

  it("cuts the quote between code points, never through an emoji's half, and counts an emoji as one character", () => {
    const header = readingHeader(at, "Safari", "Heart", "😀".repeat(80));
    expect(header).toContain("· 80 characters ──");
    expect(header.split("\n")[2]).toBe(`   «${"😀".repeat(70)}…»`);
  });

  it("marks a file's name, which can say what was read, so a report leaves it out", () => {
    expect(readingHeader(at, "the file Letter «to» my lawyer.txt", "Heart", "Hi.")).toContain(
      "New reading from the file «Letter ‹to› my lawyer.txt» · Heart",
    );
    // On one line: a name with a line break can't put its second half outside the mark.
    expect(readingHeader(at, "the file Letter\nto me.txt", "Heart", "Hi.").split("\n")[1]).toContain("from the file «Letter to me.txt» ·");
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

describe("highlightNote", () => {
  it("says how the words were placed in the app, or why not", () => {
    expect(highlightNote(at, { state: "placed", way: "static text", words: 212, unmatched: 3, selection: "removed with a click" })).toBe(
      "── 11:05:02 · Highlight in the app: placed with static text (212 words, 3 unmatched; selection removed with a click) ──",
    );
    // A screen pick has no selection to take away.
    expect(highlightNote(at, { state: "placed", way: "text recognition", words: 40, unmatched: 0, selection: "" })).toBe(
      "── 11:05:02 · Highlight in the app: placed with text recognition (40 words, 0 unmatched) ──",
    );
    expect(highlightNote(at, { state: "clickMissed", reason: "no word of the text there" })).toBe(
      "── 11:05:02 · Highlight in the app: ⌥-click left to the app (no word of the text there) ──",
    );
    expect(highlightNote(at, { state: "notPlaced", reason: "every rectangle is 0×0" })).toBe(
      "── 11:05:02 · Highlight in the app: not placed (every rectangle is 0×0) ──",
    );
    expect(highlightNote(at, { state: "lost", reason: "the app quit" })).toBe(
      "── 11:05:02 · Highlight in the app: lost (the app quit) ──",
    );
  });

  it("says when the words were placed late, and when the helper keeps trying", () => {
    expect(
      highlightNote(at, { state: "placed", way: "static text", words: 5, unmatched: 0, selection: "kept", after: 4.25 }),
    ).toBe("── 11:05:02 · Highlight in the app: placed late, after 4.3 s, with static text (5 words, 0 unmatched; selection kept) ──");
    expect(highlightNote(at, { state: "notPlaced", reason: "x", retrying: true })).toBe(
      "── 11:05:02 · Highlight in the app: not placed yet (x); trying again for 15 s ──",
    );
  });

  it("leaves on and off screen out of the log", () => {
    expect(highlightNote(at, { state: "onScreen" })).toBeNull();
    expect(highlightNote(at, { state: "offScreen" })).toBeNull();
    expect(highlightNote(at, { state: "clicked", word: { start: 0, end: 3 } })).toBeNull();
  });
});
