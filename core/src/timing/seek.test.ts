import { describe, expect, it } from "vitest";
import { nextSentence, previousSentence, RESTART_THRESHOLD } from "./seek";
import type { TimedWord } from "../words";

// Three sentences starting at words 0, 2 and 4, at 0.5 s, 3 s and 6 s.
const words: TimedWord[] = [
  { text: "One", start: 0.5, end: 1 },
  { text: "two.", start: 1, end: 2 },
  { text: "Three", start: 3, end: 3.5 },
  { text: "four.", start: 3.5, end: 5 },
  { text: "Five", start: 6, end: 6.5 },
  { text: "six.", start: 6.5, end: 7.5 },
];
const starts = [0, 2, 4];

describe("previousSentence", () => {
  it("uses a one-second restart threshold", () => {
    expect(RESTART_THRESHOLD).toBe(1);
  });

  it("restarts the current sentence when more than a second into it", () => {
    expect(previousSentence(starts, words, 4.5)).toBe(2);
  });

  it("goes back a sentence within the first second", () => {
    expect(previousSentence(starts, words, 3.5)).toBe(0);
    expect(previousSentence(starts, words, 3)).toBe(0); // right after jumping to it
  });

  it("stays on the first sentence", () => {
    expect(previousSentence(starts, words, 0.8)).toBe(0);
    expect(previousSentence(starts, words, 0)).toBe(0); // before the first word
  });

  it("returns 0 when there are no sentences", () => {
    expect(previousSentence([], [], 5)).toBe(0);
  });
});

describe("nextSentence", () => {
  it("jumps to the next sentence start", () => {
    expect(nextSentence(starts, words, 1)).toBe(2);
    expect(nextSentence(starts, words, 3)).toBe(4); // already at a start: go to the following one
  });

  it("goes to the first sentence before any word", () => {
    expect(nextSentence(starts, words, 0)).toBe(0);
  });

  it("returns null in the last sentence", () => {
    expect(nextSentence(starts, words, 6.2)).toBeNull();
    expect(nextSentence([], [], 0)).toBeNull();
  });
});
