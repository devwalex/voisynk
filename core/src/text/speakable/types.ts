/** One contiguous mapping between a range of source text and a range of spoken text. */
export interface Segment {
  /** "verbatim": prose copied 1:1. "piece": a technical piece with its own spoken text. */
  kind: "verbatim" | "piece";
  sourceStart: number;
  /** Exclusive. */
  sourceEnd: number;
  spokenStart: number;
  /** Exclusive. */
  spokenEnd: number;
}

/** Source text rewritten for a speech engine, with a map back to the source. */
export interface SpeakableText {
  /** Original text: what the user sees. */
  source: string;
  /** What the speech engine is given. */
  speakable: string;
  /** Ordered in both strings; never overlapping. */
  segments: Segment[];
}

/** One spoken unit produced by a detector. */
export interface Piece {
  /** Absolute offset in the source text. */
  sourceStart: number;
  /** Exclusive. */
  sourceEnd: number;
  /** Non-empty. */
  spoken: string;
}
