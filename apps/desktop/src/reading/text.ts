import type { Range as TextRange } from "@voisynk/core";

/** The word (a run of non-spaces) around `offset` in `text`, or null on a space. */
export function wordAround(text: string, offset: number): TextRange | null {
  if (!/\S/.test(text[offset] ?? "")) return null;
  let start = offset;
  let end = offset;
  while (start > 0 && /\S/.test(text[start - 1])) start--;
  while (end < text.length && /\S/.test(text[end])) end++;
  return { start, end };
}

/** Where a click lands: a caret just after a word (a click on its last letter's right half) steps back onto it. */
export function clickedOffset(text: string, caret: number): number {
  return caret > 0 && !/\S/.test(text[caret] ?? "") ? caret - 1 : caret;
}

/** The two ways a page finds the caret under a point: the standard one, and the older WebKit one. */
interface CaretLookup {
  caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?(x: number, y: number): { startContainer: Node; startOffset: number } | null;
}

/** The text node and offset under a point, or null: by caretPositionFromPoint, or caretRangeFromPoint without it. */
export function caretAt(page: CaretLookup, x: number, y: number): { node: Node; offset: number } | null {
  if (page.caretPositionFromPoint) {
    const caret = page.caretPositionFromPoint(x, y);
    return caret && { node: caret.offsetNode, offset: caret.offset };
  }
  const range = page.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}
