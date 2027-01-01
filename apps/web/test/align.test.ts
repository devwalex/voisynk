import { describe, expect, it } from "vitest";
import { alignWords, wordAt } from "../src/lib/align";

const s = (text: string, start: number, end: number) => ({ text, start, end });

describe("alignWords", () => {
  it("matches word for word, ignoring case and punctuation", () => {
    expect(alignWords(["Your", "eyes", "line."], [s("your", 0, 0.2), s("eyes", 0.2, 0.5), s("line", 0.5, 0.9)])).toEqual([
      { index: 0, start: 0, end: 0.2 },
      { index: 1, start: 0.2, end: 0.5 },
      { index: 2, start: 0.5, end: 0.9 },
    ]);
  });

  it("joins spoken pieces that make one page word", () => {
    expect(alignWords(["it’s", "spoken,"], [s("it", 1, 1.1), s("'s", 1.1, 1.2), s("spoken", 1.2, 1.6)])).toEqual([
      { index: 0, start: 1, end: 1.2 },
      { index: 1, start: 1.2, end: 1.6 },
    ]);
  });

  it("skips a page word the voice didn't say, and finds its place again", () => {
    expect(alignWords(["a", "—", "b", "c"], [s("a", 0, 1), s("b", 1, 2), s("c", 2, 3)])).toEqual([
      { index: 0, start: 0, end: 1 },
      { index: 2, start: 1, end: 2 },
      { index: 3, start: 2, end: 3 },
    ]);
    expect(alignWords(["one", "two", "three"], [s("one", 0, 1), s("too", 1, 2), s("three", 2, 3)])).toEqual([
      { index: 0, start: 0, end: 1 },
      { index: 2, start: 2, end: 3 },
    ]);
  });

  it("does not grab a later copy of a common word when the next page word is here", () => {
    const out = alignWords(["and", "the", "cat", "sat"], [s("the", 0, 1), s("cat", 1, 2), s("and", 2, 3), s("sat", 3, 4)]);
    expect(out).toEqual([
      { index: 1, start: 0, end: 1 },
      { index: 2, start: 1, end: 2 },
      { index: 3, start: 3, end: 4 },
    ]);
  });

  it("ignores spoken pieces with no letters", () => {
    expect(alignWords(["line.", "The"], [s("line", 0, 1), s(".", 1, 1.5), s("The", 2, 3)])).toEqual([
      { index: 0, start: 0, end: 1 },
      { index: 1, start: 2, end: 3 },
    ]);
  });
});

describe("wordAt", () => {
  const timed = [{ index: 0, start: 0, end: 0.5 }, { index: 2, start: 0.6, end: 1 }];
  it("holds a word through the gap until the next starts, and is -1 before and after", () => {
    expect(wordAt(timed, 0.1)).toBe(0);
    expect(wordAt(timed, 0.55)).toBe(0);
    expect(wordAt(timed, 0.7)).toBe(2);
    expect(wordAt(timed, 1.0)).toBe(-1);
    expect(wordAt(timed, 1.5)).toBe(-1);
    expect(wordAt(timed, -0.1)).toBe(-1);
  });
});
