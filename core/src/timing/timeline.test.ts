import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mapWords } from "./align";
import { sentenceBoundaries, sentenceStartsAt } from "../text/sentences";
import { identitySpeakable, toSpeakable } from "../text/speakable/build";
import { toSourceWords } from "../text/speakable/map";
import type { SpeakableText } from "../text/speakable/types";
import { buildTimeline } from "./timeline";
import type { TimedWord } from "../words";

/** Timed words one second apart: word i plays from i to i + 0.5. */
const timed = (...texts: string[]): TimedWord[] => texts.map((text, i) => ({ text, start: i, end: i + 0.5 }));

/** A timeline for prose read exactly as written. */
const prose = (text: string, ...words: string[]) =>
  buildTimeline(identitySpeakable(text), { text, words: timed(...words) });

describe("buildTimeline", () => {
  it("places prose words in both texts", () => {
    const timeline = prose("Hello there world.", "Hello", "there", "world.");
    expect(timeline.words[1]).toEqual({
      text: "there",
      start: 1,
      end: 1.5,
      spoken: { start: 6, end: 11 },
      source: { start: 6, end: 11 },
    });
  });

  it("maps every word of a technical piece to the whole piece in the source", () => {
    const st = toSpeakable("Run npm install first.");
    expect(st.speakable).toBe("Run N P M install first.");
    const timeline = buildTimeline(st, { text: st.speakable, words: timed("Run", "N", "P", "M", "install", "first.") });
    expect(timeline.words.slice(1, 4).map((w) => [w.spoken, w.source])).toEqual([
      [{ start: 4, end: 5 }, { start: 4, end: 7 }],
      [{ start: 6, end: 7 }, { start: 4, end: 7 }],
      [{ start: 8, end: 9 }, { start: 4, end: 7 }],
    ]);
    expect(timeline.words[4].source).toEqual({ start: 8, end: 15 });
  });

  it("gives a word it cannot place no ranges", () => {
    const timeline = prose("Hello world.", "Hello", "banana", "world.");
    expect(timeline.words[1]).toMatchObject({ text: "banana", spoken: null, source: null });
    expect(timeline.words[2].source).toEqual({ start: 6, end: 11 }); // trailing "." is not part of the match
  });

  it("keeps a spoken range but no source range for a word on inserted text", () => {
    // "x" exists only in the speakable text: no segment covers spoken offset 2.
    const st: SpeakableText = {
      source: "a b",
      speakable: "a x b",
      segments: [
        { kind: "verbatim", sourceStart: 0, sourceEnd: 1, spokenStart: 0, spokenEnd: 1 },
        { kind: "verbatim", sourceStart: 2, sourceEnd: 3, spokenStart: 4, spokenEnd: 5 },
      ],
    };
    const timeline = buildTimeline(st, { text: st.speakable, words: timed("a", "x", "b") });
    expect(timeline.words[1]).toMatchObject({ spoken: { start: 2, end: 3 }, source: null });
    expect(timeline.words[2].source).toEqual({ start: 2, end: 3 });
  });

  it("finds where sentences start", () => {
    const timeline = prose("One. Two three. Four.", "One.", "Two", "three.", "Four.");
    expect(timeline.sentenceStarts).toEqual([0, 1, 3]);
  });

  it("starts a sentence at the first placed word when the first word can't be placed", () => {
    expect(prose("One. Two.", "um", "One.", "Two.").sentenceStarts).toEqual([0, 1, 2]);
  });

  it("keeps the speakable text it was built from", () => {
    const st = identitySpeakable("Hi.");
    expect(buildTimeline(st, { text: "Hi.", words: timed("Hi.") }).speakable).toBe(st);
  });

  it("throws when the speech was made from different text", () => {
    expect(() => buildTimeline(identitySpeakable("Hello world."), { text: "Goodbye.", words: [] })).toThrow(
      "Speech timing was generated from different text than this speakable text.",
    );
  });

  it("accepts text that differs only by surrounding whitespace", () => {
    const st = identitySpeakable("Hi there.\n");
    expect(() => buildTimeline(st, { text: "  Hi there.", words: timed("Hi", "there.") })).not.toThrow();
    expect(buildTimeline(st, { text: "  Hi there.", words: timed("Hi", "there.") }).words[1].spoken).toEqual({ start: 3, end: 8 });
  });

  it("handles no text and no words", () => {
    expect(buildTimeline(identitySpeakable(""), { text: "", words: [] })).toEqual({
      speakable: identitySpeakable(""),
      words: [],
      sentenceStarts: [],
    });
  });
});

describe("buildTimeline on the sample inputs", () => {
  const INPUTS = new URL("../../fixtures/inputs/", import.meta.url);
  const samples = ["blocks.txt", "code.txt", "complex.txt", "hello.txt", "long.txt", "messy.txt", "readme.md"];

  it.each(samples)("matches the hand-wired pipeline for %s", (name) => {
    const source = readFileSync(new URL(name, INPUTS), "utf8").trim();
    const st = toSpeakable(source, { format: name.endsWith(".md") ? "markdown" : "text" });
    // One timed word per whitespace-separated token, like an engine that splits on spaces.
    const words = timed(...st.speakable.split(/\s+/).filter(Boolean));

    const spoken = mapWords(st.speakable, words);
    const placed = toSourceWords(st, spoken).words;
    const range = (w: { charStart: number; charEnd: number }) =>
      w.charStart < 0 ? null : { start: w.charStart, end: w.charEnd };

    const timeline = buildTimeline(st, { text: st.speakable, words });
    expect(timeline.words.length).toBeGreaterThan(0);
    expect(timeline.words.map((w) => w.spoken)).toEqual(spoken.map(range));
    expect(timeline.words.map((w) => w.source)).toEqual(placed.map(range));
    expect(timeline.sentenceStarts).toEqual(sentenceStartsAt(sentenceBoundaries(st.speakable), spoken));
  });
});
