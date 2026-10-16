import type { Timeline } from "../timing/types";

/** Something the audio adapter can load: a URL today. Sub-project 3 may widen this. */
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
 * - "empty": nothing loaded. "loading": audio on its way.
 * - "stopped": loaded and not playing, at the beginning with no current word.
 * - "playing".
 * - "paused": loaded and not playing, somewhere after the beginning (after a pause or a seek).
 * - "ended": the audio played to its end; play() starts again from the beginning.
 */
export type ReaderStatus = "empty" | "loading" | "stopped" | "playing" | "paused" | "ended";

/** An immutable snapshot of a Reader. A new snapshot is made only when a field changes. */
export interface ReaderState {
  readonly status: ReaderStatus;
  /** The loaded (or loading) timeline; null when empty. */
  readonly timeline: Timeline | null;
  /** Index into timeline.words, or -1. */
  readonly currentWord: number;
  /** Index into timeline.sentenceStarts of the sentence holding currentWord, or -1. */
  readonly currentSentence: number;
  /** Playback rate. Kept across load and replace. Starts at 1. */
  readonly speed: number;
  /** Message of the most recent failure, or null. */
  readonly error: string | null;
}

/**
 * Plays one timeline's audio and tracks the reading position. See the Reader spec for exact behavior.
 * seekToWord and the sentence skips do nothing while the status is "empty" or "loading". During a replace,
 * play, pause and stop decide how the new speech starts; otherwise they too do nothing while loading.
 * setSpeed always applies, and the speed is kept across loads.
 */
export interface Reader {
  getState(): ReaderState;
  /**
   * Calls `listener` with each new snapshot (not with the current one). Returns an unsubscribe function.
   * Listeners must not throw: an exception propagates to whatever caused the change.
   */
  subscribe(listener: (state: ReaderState) => void): () => void;
  /** Current audio time in seconds (0 when empty). Not part of the state, so ticks don't spam listeners. */
  currentTime(): number;

  /** Load from the beginning, stopped. Never rejects: failures land in `error`. Resolves once the audio load settles, even if a newer load superseded it. */
  load(timeline: Timeline, source: AudioSource): Promise<void>;
  /** Load new speech for the same text, keeping the place and play/pause. Never rejects; resolves like `load`. */
  replace(timeline: Timeline, source: AudioSource): Promise<void>;
  /** Play or resume; from "ended", start again from the beginning. A failure lands in `error`. */
  play(): void;
  /** Pause; the status becomes "paused" when the audio reports it. */
  pause(): void;
  /** Pause and rewind to the beginning. */
  stop(): void;
  /** Jump to word `index` and highlight it; unless playing, the status becomes "paused". Does nothing for an index out of range. */
  seekToWord(index: number): void;
  /** Go back a sentence, or restart the current one when more than RESTART_THRESHOLD seconds into it. */
  previousSentence(): void;
  /** Skip to the next sentence; does nothing in the last one. */
  nextSentence(): void;
  /** Throws RangeError unless `rate` is a finite number above 0. */
  setSpeed(rate: number): void;
  /** Forget the loaded speech: back to "empty" (keeping the speed), cancelling any pending load or replace. */
  unload(): void;
  /** Release the audio. Later commands do nothing, and getState() keeps the last snapshot (possibly "loading"). */
  dispose(): void;
}
