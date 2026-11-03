import type { AudioSource } from "../reader/types";
import type { SpeakableText } from "../text/speakable/types";
import type { SpeechTiming, TimelineWord } from "../timing/types";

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

/** One made piece of a speech document. */
export interface SpeechPiece {
  /** Speakable-text offsets of the text this piece speaks, [start, end). */
  start: number;
  end: number;
  audio: AudioSource;
  /** Placed on the whole speakable and source text; times in seconds from the start of this piece's audio. */
  words: TimelineWord[];
  /** Indices into `words` where sentences start, ascending; [0] is 0 when there are words. */
  sentenceStarts: number[];
}

/** "making" until every piece is made ("done"), the engine fails ("failed") or `cancel()` is called ("cancelled"). */
export type SpeechDocumentStatus = "making" | "done" | "failed" | "cancelled";

/** Speech for one text in one voice, made piece by piece in the background. */
export interface SpeechDocument {
  readonly speakable: SpeakableText;
  readonly voice: string;
  /** Offsets of the text to read: the speakable text without leading and trailing whitespace. */
  readonly textStart: number;
  readonly textEnd: number;
  status(): SpeechDocumentStatus;
  /** The first failure's message, or null. */
  error(): string | null;
  /** Made pieces ordered by start, never overlapping. A new array after each change. */
  pieces(): readonly SpeechPiece[];
  /** The made piece covering speakable offset `offset`, or null. */
  pieceAt(offset: number): SpeechPiece | null;
  /** Make the text at `offset` next. Does nothing if it's made, once the document has stopped making, or for an offset outside the text. */
  need(offset: number): void;
  /**
   * Make the text from the made piece covering `offset` on again, as when its audio has gone (e.g. the engine's
   * cache was cleared): that piece and every one after it are dropped, and a new short run starts at its start.
   * Returns whether it did: not for an offset no made piece covers, nor once the document has failed or been
   * cancelled. A "done" document starts making again.
   */
  remake(offset: number): boolean;
  /**
   * Called after each change: a piece made, or the status changed. Returns an unsubscribe function.
   * A listener that throws doesn't stop the document; the error is reported as an unhandled rejection.
   */
  onChange(listener: () => void): () => void;
  /** Stop making pieces. A request in flight is left to finish; its answer is ignored. */
  cancel(): void;
}
