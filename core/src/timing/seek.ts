import type { TimedWord } from "../words";

/** Seconds into a sentence after which "previous" restarts it instead of going back one. */
export const RESTART_THRESHOLD = 1;

/** Position in `starts` of the sentence playing at `time` (the first sentence before any word). */
function currentSentence(starts: readonly number[], words: readonly TimedWord[], time: number): number {
  let current = 0;
  for (let s = 0; s < starts.length; s++) {
    if (words[starts[s]].start <= time) current = s;
    else break;
  }
  return current;
}

/** Word to jump to for "previous sentence" at playback time `time`. */
export function previousSentence(starts: readonly number[], words: readonly TimedWord[], time: number): number {
  if (starts.length === 0) return 0;
  const current = currentSentence(starts, words, time);
  if (time - words[starts[current]].start > RESTART_THRESHOLD) return starts[current];
  return starts[Math.max(0, current - 1)];
}

/** Word to jump to for "next sentence", or null when already in the last sentence. */
export function nextSentence(starts: readonly number[], words: readonly TimedWord[], time: number): number | null {
  for (const start of starts) {
    if (words[start].start > time) return start;
  }
  return null;
}
