import { describe, expect, it } from "vitest";
import { locate, NO_MARKS, onEnd, onReading, onWord, SAMPLE, shift } from "./tryIt";

describe("finding the read text in the Try it sentence", () => {
  it("finds the whole sentence at its start", () => {
    expect(locate(SAMPLE, SAMPLE)).toBe(0);
  });

  it("finds part of it", () => {
    expect(locate(SAMPLE, "any text you select")).toBe(SAMPLE.indexOf("any text you select"));
  });

  it("counts spaces and line breaks at the ends, as the spans do", () => {
    // The copied text's offset 0 is the space before "reads", so the spans shift by one less.
    expect(locate(SAMPLE, " reads any\n")).toBe(SAMPLE.indexOf("reads") - 1);
  });

  it("isn't found when the text isn't in the sentence, or is only spaces", () => {
    expect(locate(SAMPLE, "Try it")).toBeNull();
    expect(locate(SAMPLE, "  \n")).toBeNull();
  });
});

describe("shifting a span into the sentence", () => {
  it("adds the offset", () => {
    expect(shift({ start: 0, end: 5 }, 8, 85)).toEqual({ start: 8, end: 13 });
  });

  it("keeps it inside the sentence, and drops what's left empty", () => {
    expect(shift({ start: 0, end: 3 }, -1, 85)).toEqual({ start: 0, end: 2 });
    expect(shift({ start: 84, end: 90 }, 0, 85)).toEqual({ start: 84, end: 85 });
    expect(shift({ start: 0, end: 1 }, -1, 85)).toBeNull();
    expect(shift(null, 4, 85)).toBeNull();
  });
});

describe("the marks' state", () => {
  const reading = { session: 7, text: "any text you select" };
  const at = SAMPLE.indexOf("any text you select");

  it("follows a reading of the sentence while the step shows", () => {
    const marks = onReading(reading, true);
    expect(marks).toEqual({ session: 7, offset: at, word: null, sentence: null });
    expect(onWord(marks, { session: 7, word: { start: 4, end: 8 }, sentence: { start: 0, end: 19 } })).toEqual({
      session: 7,
      offset: at,
      word: { start: at + 4, end: at + 8 },
      sentence: { start: at, end: at + 19 },
    });
  });

  it("follows nothing when the text isn't the sentence, or the step isn't showing", () => {
    expect(onReading({ session: 7, text: "Try it" }, true)).toEqual(NO_MARKS);
    expect(onReading(reading, false)).toEqual(NO_MARKS);
  });

  it("ignores another reading's words and end", () => {
    const marks = onReading(reading, true);
    expect(onWord(marks, { session: 8, word: { start: 0, end: 3 }, sentence: null })).toBe(marks);
    expect(onEnd(marks, { session: 8 })).toBe(marks);
  });

  it("hides a part sent as null, and clears at its end", () => {
    const marks = onWord(onReading(reading, true), { session: 7, word: { start: 4, end: 8 }, sentence: { start: 0, end: 19 } });
    expect(onWord(marks, { session: 7, word: null, sentence: null })).toMatchObject({ word: null, sentence: null });
    expect(onEnd(marks, { session: 7 })).toEqual(NO_MARKS);
  });
});
