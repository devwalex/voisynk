import { describe, expect, it } from "vitest";
import { wordAt } from "./lookup";
import type { TimedWord } from "../words";

const words: TimedWord[] = [
  { text: "Hello", start: 0.1, end: 0.4 },
  { text: "welcome", start: 0.5, end: 0.9 },
  { text: "to", start: 0.9, end: 1.0 },
  { text: "Voisynk", start: 1.2, end: 1.8 },
];

describe("wordAt", () => {
  it("returns -1 for an empty list", () => {
    expect(wordAt([], 1)).toBe(-1);
  });

  it("returns -1 before the first word starts", () => {
    expect(wordAt(words, 0)).toBe(-1);
    expect(wordAt(words, 0.09)).toBe(-1);
  });

  it("returns the word whose start is exactly the time", () => {
    expect(wordAt(words, 0.1)).toBe(0);
    expect(wordAt(words, 0.9)).toBe(2);
  });

  it("returns the word containing the time", () => {
    expect(wordAt(words, 0.7)).toBe(1);
    expect(wordAt(words, 1.5)).toBe(3);
  });

  it("returns the previous word in a gap between words", () => {
    expect(wordAt(words, 0.45)).toBe(0);
    expect(wordAt(words, 1.1)).toBe(2);
  });

  it("returns the last word after the last word ends", () => {
    expect(wordAt(words, 5)).toBe(3);
  });
});
