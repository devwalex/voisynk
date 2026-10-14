import type { TimedWord } from "../words";

/**
 * Index of the word being spoken at `time` (seconds), or -1 before the first word.
 * Gaps between words resolve to the previous word so the highlight doesn't flicker.
 * `words` must be ordered by `start`.
 */
export function wordAt(words: readonly TimedWord[], time: number): number {
  let lo = 0;
  let hi = words.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].start <= time) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}
