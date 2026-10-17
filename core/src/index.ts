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

// Speech: turn source text into timed speech through a SpeechEngine, ready for a Reader.
export type {
  Speech,
  SpeechDocument,
  SpeechDocumentStatus,
  SpeechEngine,
  SpeechPiece,
  SpeechRequest,
} from "./speech/types";
export type { DocumentOptions } from "./speech/document";
export { createSpeechDocument } from "./speech/document";
export { spokenOffsetOf } from "./text/speakable/map";
export type { PrepareOptions, PreparedSpeech } from "./speech/prepare";
export { prepareSpeech } from "./speech/prepare";
