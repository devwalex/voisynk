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
