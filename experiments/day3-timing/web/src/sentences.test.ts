import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sentenceStarts } from "./sentences";
import { toSpeakable } from "./speakable/build";
import type { MappedWord } from "./types";

/** Stand-in timed words: one per whitespace-separated token, positioned in `text`. */
function wordsOf(text: string): MappedWord[] {
  return [...text.matchAll(/\S+/g)].map((m, i) => ({
    text: m[0],
    start: i,
    end: i + 0.5,
    charStart: m.index,
    charEnd: m.index + m[0].length,
  }));
}

/** The first word of each sentence, for readable assertions. */
function firstWords(text: string, words = wordsOf(text)): string[] {
  return sentenceStarts(text, words).map((i) => words[i].text);
}

describe("sentenceStarts", () => {
  it("splits sentences on one line", () => {
    expect(firstWords("It works. Really? Yes!")).toEqual(["It", "Really?", "Yes!"]);
  });

  it("treats every line start as a boundary", () => {
    expect(firstWords("Heading: Install\n1. Run it\nN P M run dev\nEnd of code.")).toEqual([
      "Heading:",
      "1.",
      "N",
      "End",
    ]);
  });

  it("does not split after common abbreviations", () => {
    expect(firstWords("Dr. Smith arrived. Mr. and Mrs. Jones left.")).toEqual(["Dr.", "Mr."]);
    expect(firstWords("Use e.g. this one at 10:30 a.m. on Jan. 5th. Done.")).toEqual(["Use", "Done."]);
  });

  it("keeps a code block summary as its own sentence", () => {
    expect(firstWords("Intro text.\nPython code block, 12 lines, skipped.\nOutro.")).toEqual([
      "Intro",
      "Python",
      "Outro.",
    ]);
  });

  it("never starts a sentence on an unmapped word", () => {
    const words = wordsOf("One. Two three.");
    words[1] = { ...words[1], charStart: -1, charEnd: -1 }; // "Two" didn't map
    expect(sentenceStarts("One. Two three.", words).map((i) => words[i].text)).toEqual(["One.", "three."]);
  });

  it("returns no starts for no words", () => {
    expect(sentenceStarts("", [])).toEqual([]);
    expect(sentenceStarts("Text but no words.", [])).toEqual([]);
  });

  it("finds one start per sentence in the long sample", () => {
    const source = readFileSync(new URL("../../inputs/long.txt", import.meta.url), "utf8").trim();
    const { speakable } = toSpeakable(source);
    expect(sentenceStarts(speakable, wordsOf(speakable))).toHaveLength(12);
  });
});
