import { mapWords } from "./align";
import { wordAt as wordAtTime } from "./lookup";
import { nextSentence as nextStart, previousSentence as previousStart } from "./seek";
import { sentenceStarts } from "../text/sentences";
import { toSourceWords } from "../text/speakable/map";
import type { SpeakableText } from "../text/speakable/types";
import type { MappedWord, Range } from "../words";
import type { SpeechTiming, Timeline } from "./types";

export { RESTART_THRESHOLD } from "./seek";

function range(word: MappedWord): Range | null {
  return word.charStart < 0 ? null : { start: word.charStart, end: word.charEnd };
}

/**
 * Place a speech engine's timed words on the speakable text and the source text,
 * and find where sentences start. Throws if the speech was made from different text.
 */
export function buildTimeline(speakable: SpeakableText, timing: SpeechTiming): Timeline {
  // Engines may trim their input; trimming doesn't move word offsets.
  if (timing.text.trim() !== speakable.speakable.trim()) {
    throw new Error("Speech timing was generated from different text than this speakable text.");
  }
  const spoken = mapWords(speakable.speakable, timing.words);
  const placed = toSourceWords(speakable, spoken).words;
  return {
    speakable,
    words: timing.words.map((word, i) => ({
      text: word.text,
      start: word.start,
      end: word.end,
      spoken: range(spoken[i]),
      source: range(placed[i]),
    })),
    sentenceStarts: sentenceStarts(speakable.speakable, spoken),
  };
}

/** Index of the word being spoken at `time` (seconds), or -1 before the first word. */
export function wordAt(timeline: Timeline, time: number): number {
  return wordAtTime(timeline.words, time);
}

/** Word to jump to for "previous sentence" at `time`: restarts the sentence after RESTART_THRESHOLD seconds. 0 when there are no words. */
export function previousSentence(timeline: Timeline, time: number): number {
  return previousStart(timeline.sentenceStarts, timeline.words, time);
}

/** Word to jump to for "next sentence" at `time`, or null when already in the last sentence. */
export function nextSentence(timeline: Timeline, time: number): number | null {
  return nextStart(timeline.sentenceStarts, timeline.words, time);
}

/**
 * Index of the first placed word at or after speakable offset `offset`, or -1 if there is none.
 * `offset` is normally a word's `spoken.start`; an offset inside a word moves on to the next word.
 * Keeps the reading position across voices, since every voice speaks the same speakable text.
 */
export function wordAtSpokenOffset(timeline: Timeline, offset: number): number {
  return timeline.words.findIndex((word) => word.spoken !== null && word.spoken.start >= offset);
}

/** Index into `sentenceStarts` of the sentence holding word `wordIndex`, or -1 for no word or no sentences. */
export function sentenceAt(timeline: Timeline, wordIndex: number): number {
  const starts = timeline.sentenceStarts;
  let lo = 0;
  let hi = starts.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= wordIndex) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}
