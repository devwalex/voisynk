import { describe, expect, it } from "vitest";
import { cutPiece } from "../speech/pieces";
import { sentenceBoundaries } from "../text/sentences";
import { toSpeakable } from "../text/speakable/build";
import type { TimedWord } from "../words";
import { placeWords } from "./place";
import { buildTimeline } from "./timeline";
import type { SpeechTiming } from "./types";

/** What a fake engine reports for `text`: each space-separated token as a word, half a second apart. */
function timingOf(text: string): SpeechTiming {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  return { text: text.trim(), words: tokens.map((token, i) => ({ text: token, start: i / 2, end: i / 2 + 0.4 })) };
}

/** Like `timingOf`, with a word the text doesn't have ("um") first, so the first word can't be placed. */
function hesitantTimingOf(text: string): SpeechTiming {
  const timing = timingOf(text);
  return { ...timing, words: [{ text: "um", start: 0, end: 0.1 }, ...timing.words] };
}

const SOURCE = "Run npm install first. Then open users.json, and check the `port` value!\n\nIt works? Yes. Done.";

describe("placeWords", () => {
  const st = toSpeakable(SOURCE, { format: "markdown" });
  const text = st.speakable;
  const boundaries = sentenceBoundaries(text);

  /**
   * Every piece of the text, cut at `size` characters and placed on its own, next to the whole text placed
   * by buildTimeline from the same words.
   */
  function placeAll(size: number, engine: (text: string) => SpeechTiming) {
    const pieces = [];
    const words: TimedWord[] = [];
    for (let from = 0; from < text.length; ) {
      const end = cutPiece(text, boundaries, from, text.length, size);
      const timing = engine(text.slice(from, end));
      pieces.push(placeWords(st, boundaries, from, end, timing));
      words.push(...timing.words);
      from = end;
    }
    return { pieces, whole: buildTimeline(st, { text: text.trim(), words }) };
  }

  const ranges = (words: { text: string; spoken: unknown; source: unknown }[]) =>
    words.map(({ text, spoken, source }) => ({ text, spoken, source }));

  for (const [name, engine] of [
    ["every word placed", timingOf],
    ["each piece's first word unplaced", hesitantTimingOf],
  ] as const) {
    for (const size of [7, 13, 30, 100]) {
      it(`places words exactly as buildTimeline does on the whole text (${name}, pieces of ${size})`, () => {
        const { pieces, whole } = placeAll(size, engine);
        expect(ranges(pieces.flatMap((p) => p.words))).toEqual(ranges(whole.words));
      });

      it(`starts a sentence at each piece's first word, and wherever the whole text does (${name}, pieces of ${size})`, () => {
        const { pieces, whole } = placeAll(size, engine);
        const starts: number[] = [];
        const firsts: number[] = [];
        let first = 0;
        for (const piece of pieces) {
          expect(piece.sentenceStarts[0]).toBe(0);
          starts.push(...piece.sentenceStarts.map((s) => s + first));
          firsts.push(first);
          first += piece.words.length;
        }
        expect(starts).toEqual([...new Set([...whole.sentenceStarts, ...firsts])].sort((a, b) => a - b));
      });
    }
  }

  it("keeps each piece's word times relative to its own audio", () => {
    const { pieces } = placeAll(30, timingOf);
    expect(pieces[0].words[0].start).toBe(0);
    expect(pieces[1].words[0].start).toBe(0);
  });

  it("consults only the segments and sentence boundaries around the piece", () => {
    const big = toSpeakable("See users.json now. ".repeat(500));
    let reads = 0;
    const counted = <T extends object>(items: T): T =>
      new Proxy(items, {
        get(target, key, receiver) {
          if (typeof key === "string" && /^\d+$/.test(key)) reads++;
          return Reflect.get(target, key, receiver);
        },
      });
    const bigBoundaries = sentenceBoundaries(big.speakable);
    const [start, end] = [bigBoundaries[250], bigBoundaries[252]];
    const timing = timingOf(big.speakable.slice(start, end));
    const placed = placeWords({ ...big, segments: counted(big.segments) }, counted(bigBoundaries), start, end, timing);
    expect(placed.words.every((w) => w.source !== null)).toBe(true);
    // A handful of binary-search steps and the few items in the piece, of thousands.
    expect(big.segments.length + bigBoundaries.length).toBeGreaterThan(1_500);
    expect(reads).toBeLessThan(100);
  });

  it("throws when the speech was made from different text", () => {
    expect(() => placeWords(st, boundaries, 0, 10, timingOf("Something else entirely."))).toThrow(
      "Speech timing was generated from different text than this speakable text.",
    );
  });
});
