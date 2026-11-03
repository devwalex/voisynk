import { describe, expect, it } from "vitest";
import { sentenceBoundaries } from "../text/sentences";
import { cutPiece, FIRST_PIECE, LONG_SENTENCE, MAX_PIECE, nextSize } from "./pieces";

/** A run's size rule: FIRST_PIECE, then nextSize of the piece before. */
const runSize = (previous: string | null) => (previous === null ? FIRST_PIECE : nextSize(previous.length));

/** The pieces a whole text is cut into, run from the start, as strings. */
function cutAll(text: string, size: (previous: string | null) => number = runSize): string[] {
  const boundaries = sentenceBoundaries(text);
  const pieces: string[] = [];
  for (let from = 0; from < text.length; ) {
    const end = cutPiece(text, boundaries, from, text.length, size(pieces.at(-1) ?? null));
    pieces.push(text.slice(from, end));
    from = end;
  }
  return pieces;
}

/** `n` sentences of exactly `length` characters each, including the space after them. */
function sentences(n: number, length: number): string {
  const one = "W".repeat(length - 2) + ". ";
  return one.repeat(n);
}

describe("piece sizes", () => {
  it("start at 100 and allow twice the previous piece, between 100 and 250; a sentence may run to 400", () => {
    expect([FIRST_PIECE, MAX_PIECE, LONG_SENTENCE]).toEqual([100, 250, 400]);
    expect([4, 60, 120, 300].map(nextSize)).toEqual([100, 120, 240, 250]);
  });
});

describe("cutPiece", () => {
  it("takes as many whole sentences as fit", () => {
    expect(cutAll("One two. Three four. Five six.", () => 21)).toEqual(["One two. Three four. ", "Five six."]);
  });

  it("grows the pieces of a run: 100, 200, then 250 characters", () => {
    const pieces = cutAll(sentences(40, 50));
    expect(pieces.map((p) => p.length)).toEqual([100, 200, 250, 250, 250, 250, 250, 250, 200]);
  });

  it("takes everything left when it fits", () => {
    expect(cutAll("Short. And done.", () => 100)).toEqual(["Short. And done."]);
  });

  it("grows from the piece before: after a short heading, a long sentence is cut within 100, then within twice that", () => {
    const pieces = cutAll(`Hi.\n${"word word, ".repeat(40)}end.`);
    expect(pieces.map((p) => p.length)).toEqual([4, 98, 187, 159]); // each cut after the last clause that fits
  });

  it("cuts a long sentence after its last clause that fits", () => {
    const text = "This first part is long, and this second part is long too; then it ends. Next.";
    // A cut at the last space that fits would come later, after "then".
    expect(cutAll(text, () => 66)).toEqual([
      "This first part is long, and this second part is long too;",
      " then it ends. Next.",
    ]);
  });

  it("cuts a long sentence after its first clause past the size when none fits", () => {
    expect(cutAll("aaa bbb ccc ddd, eee fff.", () => 10)).toEqual(["aaa bbb ccc ddd,", " eee fff."]);
    // A clause ending past 400 characters doesn't count: the sentence is cut at its last space within 400.
    expect(cutAll(`${"a".repeat(395)} aaaa, bbb.`, () => 100).map((p) => p.length)).toEqual([395, 11]);
  });

  it("keeps a long sentence with no clause whole, never cutting it at a plain space", () => {
    expect(cutAll("aaa bbb ccc ddd eee. Next.", () => 10)).toEqual(["aaa bbb ccc ddd eee. ", "Next."]);
  });

  it("cuts a sentence over 400 characters with no clause at its last space within 400", () => {
    const pieces = cutAll(`${"word ".repeat(100)}end.`, () => 100);
    expect(pieces.map((p) => p.length)).toEqual([399, 105]);
  });

  it("cuts after a dash, but never inside a number or at a no-break space", () => {
    const dash = "one part — and another part going on. End.";
    expect(dash.slice(0, cutPiece(dash, sentenceBoundaries(dash), 0, dash.length, 12))).toBe("one part —");
    expect(cutAll("Pay 3,000 now and more, then.", () => 8)).toEqual(["Pay 3,000 now and more,", " then."]);
    const km = `${"w".repeat(396)} 10\u00A0km bbbb.`;
    expect(cutAll(km, () => 100).map((p) => p.length)).toEqual([396, 12]);
  });

  it("takes a whole sentence that has no clause or space", () => {
    expect(cutAll(`${"x".repeat(30)}. Next one.`, () => 10)).toEqual([`${"x".repeat(30)}. `, "Next one."]);
    expect(cutAll(`${"x".repeat(600)}. Next.`, () => 100).map((p) => p.length)).toEqual([602, 5]); // even past 400
  });

  it("joins text with nothing to say to the piece after it", () => {
    expect(cutAll("— — —. Then words. More.", () => 12)).toEqual(["— — —. Then words. ", "More."]);
  });

  it("joins trailing text with nothing to say to the last piece", () => {
    expect(cutAll("Words here. ...", () => 12)).toEqual(["Words here. ..."]);
  });

  it("never goes past `to`", () => {
    const text = "One. Two. Three. Four.";
    const end = cutPiece(text, sentenceBoundaries(text), 0, 9, 400);
    expect(text.slice(0, end)).toBe("One. Two.");
    const huge = `${"x".repeat(20)}. Next.`;
    expect(cutPiece(huge, sentenceBoundaries(huge), 0, 10, 5)).toBe(10);
  });

  it("starts anywhere, e.g. after a made piece", () => {
    const text = "One. Two. Three. Four.";
    const end = cutPiece(text, sentenceBoundaries(text), 5, text.length, 12);
    expect(text.slice(5, end)).toBe("Two. Three. ");
  });
});
