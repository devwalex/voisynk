import type { MappedWord } from "../words";

/**
 * Abbreviations after which the sentence splitter's boundary is wrong ("Dr. Smith").
 * Case-sensitive, so ordinary words like "ms." or "st." still end sentences; any non-letter
 * may precede them (space, quote, bracket).
 */
const ABBREVIATION =
  /[^\p{L}\p{N}](?:Dr|Mr|Mrs|Ms|St|Prof|Inc|Ltd|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|vs|Vs|etc|Etc|e\.g|E\.g|i\.e|I\.e|a\.m|A\.M|p\.m|P\.M)\.$/u;

/** A list number alone at the start of a line ("1. Run it"): not a sentence end. */
const LIST_NUMBER = /\n[ \t]*\d{1,9}[.)]$/;
/** How much text before a boundary the guards look at. */
const WINDOW = 40;

const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });

/**
 * Whether the text before `index` (trailing whitespace ignored) ends with an abbreviation or a
 * line-leading list number. Only a short window is examined, so this stays linear; a line break
 * stands in for the start of the text.
 */
function endsWithGuard(text: string, index: number): boolean {
  let end = index;
  while (end > 0 && /\s/.test(text[end - 1])) end--;
  const from = Math.max(0, end - WINDOW);
  const before = (from === 0 ? "\n" : "") + text.slice(from, end);
  return ABBREVIATION.test(before) || LIST_NUMBER.test(before);
}

/**
 * Offsets in `text` where a sentence starts, ascending: the splitter's boundaries (except after an
 * abbreviation or a line-leading list number) and every line start. Includes 0.
 */
export function sentenceBoundaries(text: string): number[] {
  const starts = new Set<number>();
  for (const { index } of segmenter.segment(text)) {
    if (index > 0 && endsWithGuard(text, index)) continue;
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
  return sentenceStartsAt(sentenceBoundaries(speakable), words);
}

/**
 * Like `sentenceStarts`, with the boundaries already found (by `sentenceBoundaries`). Only the
 * boundaries matter that fall among the words, so a piece of a longer text can pass just its own.
 * The first word always starts a sentence.
 */
export function sentenceStartsAt(boundaries: readonly number[], words: readonly MappedWord[]): number[] {
  const starts: number[] = [];
  let w = 0;
  for (const boundary of boundaries) {
    while (w < words.length && (words[w].charStart < 0 || words[w].charStart < boundary)) w++;
    if (w === words.length) break;
    if (starts[starts.length - 1] !== w) starts.push(w);
  }
  if (words.length > 0 && starts[0] !== 0) starts.unshift(0);
  return starts;
}
