import { describe, expect, it } from "vitest";
import { sentenceBoundaries } from "../text/sentences";
import { toSpeakable } from "../text/speakable/build";
import { buildTimeline } from "../timing/timeline";
import type { SpeechTiming } from "../timing/types";
import { cutPiece } from "./pieces";
import { placeWords } from "./place";

/** What a fake engine reports for `text`: each space-separated token as a word, half a second apart. */
function timingOf(text: string): SpeechTiming {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  return { text: text.trim(), words: tokens.map((token, i) => ({ text: token, start: i / 2, end: i / 2 + 0.4 })) };
}

const SOURCE = "Run npm install first. Then open users.json, and check the `port` value!\n\nIt works? Yes. Done.";

describe("placeWords", () => {
  const st = toSpeakable(SOURCE, { format: "markdown" });
  const text = st.speakable;
  const boundaries = sentenceBoundaries(text);
  const whole = buildTimeline(st, timingOf(text));

  /** Every piece of the text, cut at `size` characters, placed on its own. */
  function placeAll(size: number) {
    const placed = [];
    for (let from = 0; from < text.length; ) {
      const end = cutPiece(text, boundaries, from, text.length, size);
      placed.push(placeWords(st, boundaries, from, end, timingOf(text.slice(from, end))));
      from = end;
    }
    return placed;
  }

  it("places every piece's words exactly where buildTimeline places them in the whole text", () => {
    const pieces = placeAll(30);
    expect(pieces.length).toBeGreaterThan(3);
    const ranges = (words: { text: string; spoken: unknown; source: unknown }[]) =>
      words.map(({ text, spoken, source }) => ({ text, spoken, source }));
    expect(ranges(pieces.flatMap((p) => p.words))).toEqual(ranges(whole.words));
  });

  it("starts a sentence at every piece's first word, and wherever the whole text does", () => {
    const pieces = placeAll(30);
    const starts: number[] = [];
    let first = 0;
    for (const piece of pieces) {
      expect(piece.sentenceStarts[0]).toBe(0);
      starts.push(...piece.sentenceStarts.map((s) => s + first));
      first += piece.words.length;
    }
    const pieceFirsts = pieces.map((_, i) => pieces.slice(0, i).reduce((n, p) => n + p.words.length, 0));
    expect(starts).toEqual([...new Set([...whole.sentenceStarts, ...pieceFirsts])].sort((a, b) => a - b));
  });

  it("keeps each piece's word times relative to its own audio", () => {
    const [first, second] = placeAll(30);
    expect(first.words[0].start).toBe(0);
    expect(second.words[0].start).toBe(0);
  });

  it("consults only the segments that overlap the piece", () => {
    const big = toSpeakable("See users.json now. ".repeat(500));
    const bigBoundaries = sentenceBoundaries(big.speakable);
    let reads = 0;
    const segments = new Proxy(big.segments, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads++;
        return Reflect.get(target, key, receiver);
      },
    });
    const [start, end] = [bigBoundaries[250], bigBoundaries[252]];
    const placed = placeWords({ ...big, segments }, bigBoundaries, start, end, timingOf(big.speakable.slice(start, end)));
    expect(placed.words.map((w) => w.source !== null)).toEqual(placed.words.map(() => true));
    expect(reads).toBeLessThan(100); // of about 1,500 segments
  });

  it("throws when the speech was made from different text", () => {
    expect(() => placeWords(st, boundaries, 0, 10, timingOf("Something else entirely."))).toThrow(
      "Speech timing was generated from different text than this speakable text.",
    );
  });
});
