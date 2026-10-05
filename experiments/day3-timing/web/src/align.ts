import type { MappedWord, TimedWord } from "./types";

/** How many source words ahead of the cursor a match may end in. */
const WINDOW_WORDS = 3;

/** Lowercase and strip leading/trailing characters that aren't letters or digits. */
export function normalize(text: string): string {
  return text.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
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
 * Place timed words (as reported by a speech engine) onto the source text.
 * Words that can't be found near the current position get charStart/charEnd = -1.
 */
export function mapWords(sourceText: string, words: readonly TimedWord[]): MappedWord[] {
  const haystack = sourceText.toLowerCase();
  let cursor = 0;

  return words.map((word) => {
    const needle = normalize(word.text);
    if (needle) {
      const idx = haystack.indexOf(needle, cursor);
      const limit = windowEnd(sourceText, cursor, WINDOW_WORDS);
      if (idx !== -1 && idx + needle.length <= limit) {
        cursor = idx + needle.length;
        return { ...word, charStart: idx, charEnd: cursor };
      }
    }
    return { ...word, charStart: -1, charEnd: -1 };
  });
}
