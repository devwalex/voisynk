import { describe, expect, it } from "vitest";
import { toSpeakable } from "./build";
import { spokenOffsetOf, toSourceRange, toSourceWords } from "./map";

// source:    "see users.json now"
// speakable: "see users dot json now"
const st = toSpeakable("see users.json now");
const spokenRange = (word: string): [number, number] => {
  const at = st.speakable.indexOf(word);
  return [at, at + word.length];
};

describe("toSourceRange", () => {
  it("translates a range inside a verbatim segment exactly", () => {
    expect(toSourceRange(st, ...spokenRange("see"))).toEqual([0, 3]);
    expect(toSourceRange(st, ...spokenRange("now"))).toEqual([15, 18]);
  });

  it("maps a spoken piece to its whole source range", () => {
    expect(toSourceRange(st, ...spokenRange("dot"))).toEqual([9, 10]);
    expect(toSourceRange(st, ...spokenRange("json"))).toEqual([10, 14]);
    expect(toSourceRange(st, 11, 12)).toEqual([9, 10]); // inside "dot"
  });

  it("unions a range spanning several segments", () => {
    expect(toSourceRange(st, ...spokenRange("users dot json"))).toEqual([4, 14]);
  });

  it("returns null for a range covering only an inserted space", () => {
    const space = st.speakable.indexOf(" dot");
    expect(toSourceRange(st, space, space + 1)).toBeNull();
  });
});

describe("toSourceWords", () => {
  const word = (text: string, charStart: number, charEnd: number) => ({ text, start: 0, end: 0, charStart, charEnd });

  it("moves mapped words onto source ranges and keeps unmapped words", () => {
    const result = toSourceWords(st, [
      word("see", ...spokenRange("see")),
      word("dot", ...spokenRange("dot")),
      word("Doctor", -1, -1),
    ]);
    expect(result.words.map((w) => [w.charStart, w.charEnd])).toEqual([
      [0, 3],
      [9, 10],
      [-1, -1],
    ]);
    expect(result.noSource).toEqual([]);
  });

  it("reports words that land only on inserted spaces", () => {
    const space = st.speakable.indexOf(" dot");
    const result = toSourceWords(st, [word(" ", space, space + 1)]);
    expect(result.words[0].charStart).toBe(-1);
    expect(result.noSource).toEqual([0]);
  });
});

describe("spokenOffsetOf", () => {
  it("matches an offset inside a verbatim segment exactly", () => {
    expect(spokenOffsetOf(st, 15)).toBe(st.speakable.indexOf("now"));
    expect(spokenOffsetOf(st, 16)).toBe(st.speakable.indexOf("now") + 1);
  });

  it("moves an offset inside a piece to the piece's spoken start", () => {
    const piece = st.segments.find((s) => s.kind === "piece" && s.sourceEnd - s.sourceStart > 1);
    expect(piece).toBeDefined();
    if (!piece) return;
    expect(spokenOffsetOf(st, piece.sourceStart + 1)).toBe(piece.spokenStart);
  });

  it("moves an offset at the edge of two segments to the second one, past any inserted space", () => {
    // "users" ends where "." starts in the source, but the speakable text has a space between them.
    const i = st.segments.findIndex((s, k) => s.spokenEnd !== st.segments[k + 1]?.spokenStart);
    const [first, second] = [st.segments[i], st.segments[i + 1]];
    expect(first.sourceEnd).toBe(second.sourceStart);
    expect(spokenOffsetOf(st, first.sourceEnd)).toBe(second.spokenStart);
  });

  it("moves an offset between segments to the next segment", () => {
    const md = toSpeakable("**bold** word", { format: "markdown" });
    expect(spokenOffsetOf(md, 0)).toBe(md.speakable.indexOf("bold"));
  });

  it("gives the speakable length after the last segment", () => {
    expect(spokenOffsetOf(st, 100)).toBe(st.speakable.length);
  });
});
