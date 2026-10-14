import type { TimedWord } from "@voisynk/core";

/** What a speech engine produces. Written by speech/generate.py as JSON. */
export interface SpeechResult {
  /** Exact source text that was synthesized. */
  text: string;
  /** Audio file name, relative to the JSON file. */
  audio: string;
  sampleRate: number;
  words: TimedWord[];
}
