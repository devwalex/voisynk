import type { AudioSource } from "../reader/types";
import type { SpeechTiming } from "../timing/types";

/** What to say and in which voice. `text` is speakable text (see toSpeakable), already trimmed. */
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
  /** Voice ids this engine can use, in display order. Ids are opaque and stable. Rejects when the engine can't be reached. */
  voices(): Promise<string[]>;
  /**
   * Speak `request.text` exactly as given (no trimming or other normalising), in `request.voice`.
   * Resolves with `timing.text` equal to `request.text`, and words in speaking order with ascending
   * `start`, in seconds from the start of `audio`. The audio stays loadable at least while a Reader
   * holds it. Rejects with an Error whose message a user can read: for a voice not in voices(), an
   * unreachable engine, or a failed synthesis.
   */
  synthesize(request: SpeechRequest): Promise<Speech>;
}
