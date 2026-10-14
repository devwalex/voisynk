import type { MappedWord, TimedWord } from "../words";

/** How many source words ahead of the cursor a match may end in. Grows after each miss. */
const WINDOW_WORDS = 3;

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * Lowercase and turn curly apostrophes into straight ones.
 * Known limitation: a few characters (e.g. "İ") change length when lowercased,
 * which would shift ranges. Acceptable for this experiment; revisit in Core.
 */
function fold(text: string): string {
  return text.toLowerCase().replace(/[‘’]/g, "'");
}

/** Fold, then strip leading/trailing characters that aren't letters or digits. */
export function normalize(text: string): string {
  return fold(text).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

/** Character offset where the `count`-th whitespace-separated word after `from` ends. */
function windowEnd(source: string, from: number, count: number): number {
  const word = /\S+/g;
  word.lastIndex = from;
  let end = from;
  for (let i = 0; i < count; i++) {
    const match = word.exec(source);
    if (!match) break;
    end = match.index + match[0].length;
  }
  return end;
}

/**
 * First occurrence of `needle` at or after `cursor` that ends by `limit` and starts either
 * exactly at the cursor (continuing a split word like "do" + "n't") or at a word start.
 * Stops short words like "and" from matching inside "Sandy".
 */
function findMatch(haystack: string, needle: string, cursor: number, limit: number): number {
  let idx = haystack.indexOf(needle, cursor);
  while (idx !== -1 && idx + needle.length <= limit) {
    if (idx === cursor || !LETTER_OR_DIGIT.test(haystack[idx - 1] ?? "")) return idx;
    idx = haystack.indexOf(needle, idx + 1);
  }
  return -1;
}

function unmapped(word: TimedWord): MappedWord {
  return { ...word, charStart: -1, charEnd: -1 };
}

/**
 * Place timed words (as reported by a speech engine) onto the source text.
 * Words that can't be found near the current position get charStart/charEnd = -1.
 */
export function mapWords(sourceText: string, words: readonly TimedWord[]): MappedWord[] {
  const haystack = fold(sourceText);
  let cursor = 0;
  let misses = 0;

  return words.map((word) => {
    const needle = normalize(word.text);
    if (!needle) return unmapped(word);

    // Widen the window after consecutive misses so one dropped run of words
    // doesn't leave every later word unmapped.
    const limit = windowEnd(haystack, cursor, WINDOW_WORDS * (misses + 1));
    const idx = findMatch(haystack, needle, cursor, limit);
    if (idx === -1) {
      misses++;
      return unmapped(word);
    }
    misses = 0;
    cursor = idx + needle.length;
    return { ...word, charStart: idx, charEnd: cursor };
  });
}
