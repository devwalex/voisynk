import type { SpeakableText } from "./speakable/types";

/** A single spoken word with its position on the audio timeline (seconds). */
export interface TimedWord {
  text: string;
  start: number;
  end: number;
}

/** What a speech engine produces. Written by speech/generate.py as JSON. */
export interface SpeechResult {
  /** Exact source text that was synthesized. */
  text: string;
  /** Audio file name, relative to the JSON file. */
  audio: string;
  sampleRate: number;
  words: TimedWord[];
}

/** A timed word placed onto the source text. charStart/charEnd are -1 when unmapped. */
export interface MappedWord extends TimedWord {
  charStart: number;
  /** Exclusive. */
  charEnd: number;
}

/** What Core needs from any speech engine: the exact text it spoke and the timed words. */
export interface SpeechTiming {
  text: string;
  /** In speaking order, ascending by `start` (lookups binary-search on it). */
  words: readonly TimedWord[];
}

/** A range of characters. `end` is exclusive. */
export interface Range {
  start: number;
  end: number;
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

/** Everything needed to follow one piece of speech through its text. */
export interface Timeline {
  speakable: SpeakableText;
  /** Same order and length as the engine's words. */
  words: TimelineWord[];
  /** Indices into `words` where sentences start, ascending. */
  sentenceStarts: number[];
}
