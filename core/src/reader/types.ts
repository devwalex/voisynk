import type { SpeechDocument } from "../speech/types";
import type { TimelineWord } from "../timing/types";
import type { Range } from "../words";

/** Something the audio adapter can load: a URL today. */
export type AudioSource = string;

/** What the audio adapter reports. */
export type AudioEvent =
  | { type: "playing" }
  | { type: "paused" }
  | { type: "ended" }
  /** Fired only while playing, at the adapter's frame rate. */
  | { type: "tick" }
  /** A failure during playback (not during load or play, which reject instead). */
  | { type: "error"; message: string };

/**
 * The audio a Reader drives. Implemented per platform, e.g. around an HTMLAudioElement.
 * Events may arrive during a call (e.g. "playing" inside play()) or later; the Reader handles both.
 */
export interface AudioPort {
  /**
   * Stops any current audio and its ticks, resets the position to 0, and loads `source`.
   * Resolves once it can play; rejects with an Error on failure. May or may not emit "paused".
   * If a newer load starts first, this one must still settle, usually by rejecting (e.g. with an AbortError).
   */
  load(source: AudioSource): Promise<void>;
  /** A hint that `source` is probably the next load(): start fetching it. The port may ignore it. */
  preload(source: AudioSource): void;
  /** A no-op when already playing. Rejects only on real failures; interruptions (a pause or load before play settles) resolve quietly. */
  play(): Promise<void>;
  /** A no-op, with no event, when already paused. */
  pause(): void;
  /** Moves to `seconds` of media time. Does not fire "tick". */
  seek(seconds: number): void;
  /** Media time in seconds, unaffected by the rate. Must answer synchronously. */
  currentTime(): number;
  setRate(rate: number): void;
  /** Returns an unsubscribe function. */
  onEvent(listener: (event: AudioEvent) => void): () => void;
}

/**
 * - "empty": nothing loaded. "loading": waiting for new speech to start (after load or replace).
 * - "buffering": playback or a seek wants text that isn't made yet; it continues when it is.
 * - "stopped": loaded and not playing, at the beginning with no current word.
 * - "playing".
 * - "paused": not playing, somewhere after the beginning (after a pause or a seek).
 * - "ended": the speech played to its end; play() starts again from the beginning.
 */
export type ReaderStatus = "empty" | "loading" | "buffering" | "stopped" | "playing" | "paused" | "ended";

/** A sentence's place: from its first word to its last placed word. */
export interface SentenceRange {
  spoken: Range;
  /** null when none of its words is placed on the source text. */
  source: Range | null;
}

/** An immutable snapshot of a Reader. A new snapshot is made only when a field changes. */
export interface ReaderState {
  readonly status: ReaderStatus;
  /** The speech being read (or about to be); null when empty. */
  readonly document: SpeechDocument | null;
  /** The word being read, or last read; null at the beginning and while loading or buffering. */
  readonly currentWord: TimelineWord | null;
  /** The sentence holding currentWord, or null. */
  readonly currentSentence: SentenceRange | null;
  /** Playback rate. Kept across load and replace. Starts at 1. */
  readonly speed: number;
  /** Message of the most recent failure, or null. */
  readonly error: string | null;
}

/**
 * Plays a speech document piece by piece and tracks the reading position. See the Reader and fast first
 * audio specs for exact behavior. seekTo does nothing while "empty" or "loading", and the sentence skips
 * also do nothing while buffering. During a replace, play, pause and stop decide how the new speech
 * starts; otherwise they too do nothing while loading. setSpeed always applies, and the speed is kept
 * across loads.
 */
export interface Reader {
  getState(): ReaderState;
  /**
   * Calls `listener` with each new snapshot (not with the current one). Returns an unsubscribe function.
   * Listeners must not throw: an exception propagates to whatever caused the change.
   */
  subscribe(listener: (state: ReaderState) => void): () => void;

  /**
   * Read `document` from the beginning, stopped, once its first piece is made. The Reader owns it from
   * now on, and cancels it when another document replaces it, or on unload and dispose. Never rejects:
   * failures land in `error`. Resolves once reading can start, or has failed, or a newer load superseded it.
   */
  load(document: SpeechDocument): Promise<void>;
  /** Read new speech for the same text (e.g. another voice), keeping the place and play/pause. Never rejects; resolves like `load`. */
  replace(document: SpeechDocument): Promise<void>;
  /** Play or resume; from "ended", start again from the beginning. A failure lands in `error`. */
  play(): void;
  /** Pause; the status becomes "paused" when the audio reports it. */
  pause(): void;
  /** Pause and rewind to the beginning. */
  stop(): void;
  /**
   * Jump to the first word at or after speakable offset `spokenOffset`; unless playing, the status becomes
   * "paused". Text not made yet is made next, while buffering. Does nothing for an offset outside the text.
   */
  seekTo(spokenOffset: number): void;
  /** Go back a sentence, or restart the current one when more than RESTART_THRESHOLD seconds into it. */
  previousSentence(): void;
  /** Skip to the next sentence; does nothing in the last one. */
  nextSentence(): void;
  /** Throws RangeError unless `rate` is a finite number above 0. */
  setSpeed(rate: number): void;
  /** Forget the loaded speech: back to "empty" (keeping the speed), cancelling any pending load or replace. */
  unload(): void;
  /** Forget the last failure (e.g. the engine it came from has since come back), changing nothing else. */
  clearError(): void;
  /** Release the audio. Later commands do nothing, and getState() keeps the last snapshot (possibly "loading"). */
  dispose(): void;
}
