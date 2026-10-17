import { describe, expect, it } from "vitest";
import { sentenceBoundaries } from "../text/sentences";
import { cutPiece, PIECE_SIZES, pieceSize } from "./pieces";

/** The pieces a whole text is cut into, run from the start, as strings. */
function cutAll(text: string, sizes: (step: number) => number = pieceSize): string[] {
  const boundaries = sentenceBoundaries(text);
  const pieces: string[] = [];
  for (let from = 0, step = 0; from < text.length; step++) {
    const end = cutPiece(text, boundaries, from, text.length, sizes(step));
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

describe("pieceSize", () => {
  it("is 100, then 200, then 400 for every later piece", () => {
    expect(PIECE_SIZES).toEqual([100, 200, 400]);
    expect([0, 1, 2, 3, 10].map(pieceSize)).toEqual([100, 200, 400, 400, 400]);
  });
});

describe("cutPiece", () => {
  it("takes as many whole sentences as fit", () => {
    expect(cutAll("One two. Three four. Five six.", () => 21)).toEqual(["One two. Three four. ", "Five six."]);
  });

  it("grows the pieces of a run: 100, 200, then 400 characters", () => {
    const pieces = cutAll(sentences(40, 50));
    expect(pieces.map((p) => p.length)).toEqual([100, 200, 400, 400, 400, 400, 100]);
  });

  it("takes everything left when it fits", () => {
    expect(cutAll("Short. And done.", () => 100)).toEqual(["Short. And done."]);
  });

  it("cuts a long sentence after its last clause that fits", () => {
    const text = "This first part is long, and this second part is long too; then it ends. Next.";
    expect(cutAll(text, () => 62)).toEqual([
      "This first part is long, and this second part is long too;",
      " then it ends. Next.",
    ]);
  });

  it("cuts a long sentence with no clause at the last space that fits", () => {
    expect(cutAll("aaa bbb ccc ddd eee.", () => 10)).toEqual(["aaa bbb", " ccc ddd", " eee."]);
  });

  it("takes a whole sentence that has no clause or space", () => {
    expect(cutAll(`${"x".repeat(30)}. Next one.`, () => 10)).toEqual([`${"x".repeat(30)}. `, "Next one."]);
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
  });

  it("starts anywhere, e.g. after a made piece", () => {
    const text = "One. Two. Three. Four.";
    const end = cutPiece(text, sentenceBoundaries(text), 5, text.length, 12);
    expect(text.slice(5, end)).toBe("Two. Three. ");
  });
});
