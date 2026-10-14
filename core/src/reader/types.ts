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

/** The audio a Reader drives. Implemented per platform, e.g. around an HTMLAudioElement. */
export interface AudioPort {
  /** Stops any current audio and loads `source`. Resolves once it can play; rejects with an Error on failure. */
  load(source: AudioSource): Promise<void>;
  /** Rejects only on real failures. Interruptions (a pause or load before play settles) resolve quietly. */
  play(): Promise<void>;
  pause(): void;
  seek(seconds: number): void;
  currentTime(): number;
  setRate(rate: number): void;
  /** Returns an unsubscribe function. */
  onEvent(listener: (event: AudioEvent) => void): () => void;
}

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

/** Plays one timeline's audio and tracks the reading position. See the Reader spec for exact behavior. */
export interface Reader {
  getState(): ReaderState;
  /** Calls `listener` with each new snapshot (not with the current one). Returns an unsubscribe function. */
  subscribe(listener: (state: ReaderState) => void): () => void;
  /** Current audio time in seconds (0 when empty). Not part of the state, so ticks don't spam listeners. */
  currentTime(): number;

  /** Load from the beginning, stopped. Never rejects: failures land in `error`. */
  load(timeline: Timeline, source: AudioSource): Promise<void>;
  /** Load new speech for the same text, keeping the place and play/pause. Never rejects. */
  replace(timeline: Timeline, source: AudioSource): Promise<void>;
  /** Play or resume; from "ended", start again from the beginning. */
  play(): void;
  pause(): void;
  /** Pause and rewind to the beginning. */
  stop(): void;
  /** Jump to word `index` and highlight it, even while paused. */
  seekToWord(index: number): void;
  previousSentence(): void;
  nextSentence(): void;
  /** Throws RangeError unless `rate` is a finite number above 0. */
  setSpeed(rate: number): void;
  /** Release the audio. Later commands do nothing. */
  dispose(): void;
}
