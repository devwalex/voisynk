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
