// The public API of @voisynk/core. Anything not exported here is internal and may change.

// Text: rewrite source text into what a speech engine should say, with a map back.
export type { Segment, SpeakableText } from "./text/speakable/types";
export type { SourceFormat } from "./text/speakable/build";
export { identitySpeakable, toSpeakable } from "./text/speakable/build";
export { findViolation } from "./text/speakable/invariants";

// Timing: follow timed speech through the speakable and source texts.
export type { Range, TimedWord } from "./words";
export type { SpeechTiming, Timeline, TimelineWord } from "./timing/types";
export {
  buildTimeline,
  nextSentence,
  previousSentence,
  RESTART_THRESHOLD,
  wordAt,
  wordAtSpokenOffset,
} from "./timing/timeline";

// Reader: play one timeline's audio through an AudioPort and track the reading position.
export type { AudioEvent, AudioPort, AudioSource, Reader, ReaderState, ReaderStatus } from "./reader/types";
export { createReader } from "./reader/reader";
