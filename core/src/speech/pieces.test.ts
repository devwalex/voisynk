import { describe, expect, it } from "vitest";
import { sentenceBoundaries } from "../text/sentences";
import { cutPiece, FIRST_PIECE, MAX_PIECE, nextSize } from "./pieces";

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
  it("start at 100 and allow twice the previous piece, between 100 and 400", () => {
    expect([FIRST_PIECE, MAX_PIECE]).toEqual([100, 400]);
    expect([4, 60, 150, 300].map(nextSize)).toEqual([100, 120, 300, 400]);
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

  it("grows from the piece before: after a short heading, a long sentence is cut within 100, then within twice that", () => {
    const pieces = cutAll(`Hi.\n${"word ".repeat(80)}end.`);
    expect(pieces.map((p) => p.length)).toEqual([4, 99, 195, 110]); // 195: the last space within 2 × 99
  });

  it("cuts a long sentence after its last clause that fits", () => {
    const text = "This first part is long, and this second part is long too; then it ends. Next.";
    // A cut at the last space that fits would come later, after "then".
    expect(cutAll(text, () => 66)).toEqual([
      "This first part is long, and this second part is long too;",
      " then it ends. Next.",
    ]);
  });

  it("cuts a long sentence with no clause at the last space that fits", () => {
    expect(cutAll("aaa bbb ccc ddd eee.", () => 10)).toEqual(["aaa bbb", " ccc ddd", " eee."]);
  });

  it("cuts after a dash, but never inside a number or at a no-break space", () => {
    const dash = "one part — and another part going on. End.";
    expect(dash.slice(0, cutPiece(dash, sentenceBoundaries(dash), 0, dash.length, 12))).toBe("one part —");
    expect(cutAll("Pay 3,000 now.", () => 8)).toEqual(["Pay", " 3,000", " now."]);
    expect(cutAll("aaaa 10\u00A0km bbbb.", () => 9)).toEqual(["aaaa", " 10\u00A0km", " bbbb."]);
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
    const huge = `${"x".repeat(20)}. Next.`;
    expect(cutPiece(huge, sentenceBoundaries(huge), 0, 10, 5)).toBe(10);
  });

  it("starts anywhere, e.g. after a made piece", () => {
    const text = "One. Two. Three. Four.";
    const end = cutPiece(text, sentenceBoundaries(text), 5, text.length, 12);
    expect(text.slice(5, end)).toBe("Two. Three. ");
  });
});
