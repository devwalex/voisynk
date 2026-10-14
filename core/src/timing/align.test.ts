import { describe, expect, it } from "vitest";
import { mapWords, normalize } from "./align";
import type { TimedWord } from "../words";

/** Build timed words with dummy times; mapping ignores timing. */
const timed = (...texts: string[]): TimedWord[] =>
  texts.map((text, i) => ({ text, start: i, end: i + 0.5 }));

/** Pull just the [charStart, charEnd] pairs out of the result. */
const ranges = (source: string, texts: string[]) =>
  mapWords(source, timed(...texts)).map((w) => [w.charStart, w.charEnd]);

describe("mapWords", () => {
  it("maps identical words to their character ranges", () => {
    expect(ranges("Hello world", ["Hello", "world"])).toEqual([
      [0, 5],
      [6, 11],
    ]);
  });

  it("ignores case and excludes surrounding punctuation from the range", () => {
    expect(ranges("Hello, world.", ["hello", "world"])).toEqual([
      [0, 5],
      [7, 12],
    ]);
  });

  it("marks a normalized word as unmapped and recovers on the next word", () => {
    expect(ranges("Dr. Smith is here", ["Doctor", "Smith", "is", "here"])).toEqual([
      [-1, -1],
      [4, 9],
      [10, 12],
      [13, 17],
    ]);
  });

  it("maps repeated words to the correct occurrence", () => {
    expect(ranges("the cat and the dog", ["the", "cat", "and", "the", "dog"])).toEqual([
      [0, 3],
      [4, 7],
      [8, 11],
      [12, 15],
      [16, 19],
    ]);
  });

  it("maps tokenizer splits of one source word to adjacent ranges", () => {
    expect(ranges("I don't know", ["I", "do", "n't", "know"])).toEqual([
      [0, 1],
      [2, 4],
      [4, 7],
      [8, 12],
    ]);
  });

  it("does not jump to a match beyond the 3-word window", () => {
    expect(ranges("one two three four five six", ["six", "one"])).toEqual([
      [-1, -1],
      [0, 3],
    ]);
  });

  it("marks punctuation-only words as unmapped", () => {
    expect(ranges("Hi — there", ["Hi", "—", "there"])).toEqual([
      [0, 2],
      [-1, -1],
      [5, 10],
    ]);
  });

  it("keeps the original text and timing on each word", () => {
    const [word] = mapWords("Hello", [{ text: "Hello", start: 0.1, end: 0.4 }]);
    expect(word).toEqual({ text: "Hello", start: 0.1, end: 0.4, charStart: 0, charEnd: 5 });
  });

  it("allows a match ending in the 3rd word ahead but not the 4th", () => {
    expect(ranges("one two three four", ["three"])).toEqual([[8, 13]]);
    expect(ranges("one two three four", ["four"])).toEqual([[-1, -1]]);
  });

  it("does not move the cursor when a word is unmapped", () => {
    expect(ranges("x one two", ["zzz", "x"])).toEqual([
      [-1, -1],
      [0, 1],
    ]);
  });

  it("does not match a word inside another word", () => {
    expect(ranges("Tom & Sandy left", ["Tom", "and", "Sandy", "left"])).toEqual([
      [0, 3],
      [-1, -1],
      [6, 11],
      [12, 16],
    ]);
  });

  it("widens the window after a miss so a dropped word doesn't break the rest", () => {
    expect(
      ranges("The quick brown fox jumps over the lazy dog", ["The", "over", "the", "lazy", "dog"]),
    ).toEqual([
      [0, 3],
      [-1, -1],
      [31, 34],
      [35, 39],
      [40, 43],
    ]);
  });

  it("treats curly and straight apostrophes as the same", () => {
    expect(ranges("I don’t know", ["I", "do", "n't", "know"])).toEqual([
      [0, 1],
      [2, 4],
      [4, 7],
      [8, 12],
    ]);
  });
});

describe("normalize", () => {
  it("lowercases, folds curly apostrophes, and strips outer punctuation only", () => {
    expect(normalize("“Don’t,")).toBe("don't");
    expect(normalize("3.14")).toBe("3.14");
    expect(normalize("—")).toBe("");
  });
});
