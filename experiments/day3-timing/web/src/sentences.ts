import type { MappedWord } from "./types";

/** Abbreviations after which the sentence splitter's boundary is wrong ("Dr. Smith"). */
const ABBREVIATION = /[\s(](?:Dr|Mr|Mrs|Ms|St|Prof|Inc|Ltd|vs|etc|e\.g|i\.e|a\.m|p\.m|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.$/i;

/** A list number alone at the start of a line ("1. Run it"): not a sentence end. */
const LIST_NUMBER = /\n[ \t]*\d{1,9}[.)]$/;
/** How much text before a boundary the guards look at. */
const WINDOW = 40;

const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });

/**
 * Offsets in `text` where a sentence starts: the splitter's boundaries (except after an
 * abbreviation or a line-leading list number) and every line start.
 */
function boundaries(text: string): number[] {
  const starts = new Set<number>();
  for (const { index } of segmenter.segment(text)) {
    // A short window before the boundary (a line break stands in for the start of the text).
    const before = (index <= WINDOW ? "\n" : "") + text.slice(Math.max(0, index - WINDOW), index).trimEnd();
    if (index > 0 && (ABBREVIATION.test(before) || LIST_NUMBER.test(before))) continue;
    starts.add(index);
  }
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) starts.add(i + 1);
  return [...starts].sort((a, b) => a - b);
}

/**
 * Index of the first timed word of each sentence, ascending.
 * `words` are positioned in the speakable text (as `mapWords` returns them); unmapped words are
 * never chosen as a sentence's first word.
 */
export function sentenceStarts(speakable: string, words: readonly MappedWord[]): number[] {
  const starts: number[] = [];
  let w = 0;
  for (const boundary of boundaries(speakable)) {
    while (w < words.length && (words[w].charStart < 0 || words[w].charStart < boundary)) w++;
    if (w === words.length) break;
    if (starts[starts.length - 1] !== w) starts.push(w);
  }
  if (words.length > 0 && starts[0] !== 0) starts.unshift(0);
  return starts;
}
