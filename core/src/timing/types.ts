import type { SpeakableText } from "../text/speakable/types";
import type { Range, TimedWord } from "../words";

/** What Core needs from any speech engine: the exact text it spoke (placement tolerates surrounding whitespace) and the timed words. */
export interface SpeechTiming {
  text: string;
  /** In speaking order, ascending by `start` (lookups binary-search on it). */
  words: readonly TimedWord[];
}

/** One timed word, placed on both the speakable text and the source text. */
export interface TimelineWord {
  /** The word as the engine reported it. */
  text: string;
  /** Seconds on the audio timeline. */
  start: number;
  end: number;
  /** Where the word sits in the speakable text. null: alignment could not place it. */
  spoken: Range | null;
  /** Where the word sits in the source text. null: unplaced, or placed only on inserted text. */
  source: Range | null;
}

/** Everything needed to follow one whole-text speech through its text (buildTimeline). Speech documents use SpeechPiece instead. */
export interface Timeline {
  speakable: SpeakableText;
  /** Same order and length as the engine's words. */
  words: TimelineWord[];
  /** Indices into `words` where sentences start, ascending. */
  sentenceStarts: number[];
}
