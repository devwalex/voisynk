import type { AudioSource } from "../reader/types";
import type { SpeechTiming } from "../timing/types";

/** What to say and in which voice. `text` is speakable text (see toSpeakable). */
export interface SpeechRequest {
  text: string;
  voice: string;
}

/** A speech engine's result: timings for the text it spoke, and audio a Reader can load. */
export interface Speech {
  timing: SpeechTiming;
  /** Owned by the engine (e.g. a URL to a cached file); callers never free it. */
  audio: AudioSource;
}

/** Turns speakable text into timed speech. Implemented per engine, e.g. over HTTP for Kokoro. */
export interface SpeechEngine {
  /** Voice ids this engine can use, in display order. */
  voices(): Promise<string[]>;
  /** Rejects with an Error carrying a readable message. */
  synthesize(request: SpeechRequest): Promise<Speech>;
}
