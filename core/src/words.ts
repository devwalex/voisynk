// Word types shared by text/ and timing/. This module imports nothing, so dependencies stay one-way.

/** A single spoken word with its position on the audio timeline (seconds). */
export interface TimedWord {
  text: string;
  start: number;
  end: number;
}

/** A timed word placed onto the source text. charStart/charEnd are -1 when unmapped. */
export interface MappedWord extends TimedWord {
  charStart: number;
  /** Exclusive. */
  charEnd: number;
}

/** A range of characters. `end` is exclusive. */
export interface Range {
  start: number;
  end: number;
}
