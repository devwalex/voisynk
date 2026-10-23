import { describe, expect, it } from "vitest";
import { caretAt, clickedOffset, wordAround } from "./text";

describe("wordAround", () => {
  it("finds the word around an offset", () => {
    expect(wordAround("Hello big world", 7)).toEqual({ start: 6, end: 9 });
    expect(wordAround("Hello big world", 0)).toEqual({ start: 0, end: 5 });
  });

  it("finds nothing on a space or past the end", () => {
    expect(wordAround("Hello world", 5)).toBeNull();
    expect(wordAround("Hello", 9)).toBeNull();
  });
});

describe("clickedOffset", () => {
  it("steps back from the space after a word onto the word", () => {
    expect(clickedOffset("Hello world", 5)).toBe(4);
    expect(clickedOffset("Hello", 5)).toBe(4);
  });

  it("keeps an offset inside a word, and at the very start", () => {
    expect(clickedOffset("Hello world", 7)).toBe(7);
    expect(clickedOffset(" Hello", 0)).toBe(0);
  });
});

describe("caretAt", () => {
  const node = {} as Node;

  it("uses caretPositionFromPoint where there is one", () => {
    const page = {
      caretPositionFromPoint: (x: number, y: number) => (x === 3 && y === 4 ? { offsetNode: node, offset: 7 } : null),
      caretRangeFromPoint: () => {
        throw new Error("not this one");
      },
    };
    expect(caretAt(page, 3, 4)).toEqual({ node, offset: 7 });
  });

  it("falls back to caretRangeFromPoint without it", () => {
    const page = { caretRangeFromPoint: (x: number, y: number) => (x === 3 && y === 4 ? { startContainer: node, startOffset: 7 } : null) };
    expect(caretAt(page, 3, 4)).toEqual({ node, offset: 7 });
  });

  it("finds nothing off the text, or with neither", () => {
    expect(caretAt({ caretPositionFromPoint: () => null }, 3, 4)).toBeNull();
    expect(caretAt({ caretRangeFromPoint: () => null }, 3, 4)).toBeNull();
    expect(caretAt({}, 3, 4)).toBeNull();
  });
});
