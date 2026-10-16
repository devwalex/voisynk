import type { AudioSource } from "../reader/types";
import { type SourceFormat, toSpeakable } from "../text/speakable/build";
import { buildTimeline } from "../timing/timeline";
import type { Timeline } from "../timing/types";
import type { SpeechEngine } from "./types";

export interface PrepareOptions {
  voice: string;
  /** How to read the source. Default "text". */
  format?: SourceFormat;
}

export interface PreparedSpeech {
  timeline: Timeline;
  audio: AudioSource;
}

/** Speakable text worth sending to an engine: it has at least one letter or digit. */
const SAYABLE = /[\p{L}\p{N}]/u;

/**
 * Rewrite `source` into speakable text, synthesize it, and place the timings: ready for
 * reader.load or reader.replace. Rejects with "Nothing to read." when the speakable text has no
 * letter or digit, and passes engine errors and timing mismatches through unchanged.
 */
export async function prepareSpeech(
  engine: SpeechEngine,
  source: string,
  options: PrepareOptions,
): Promise<PreparedSpeech> {
  const speakable = toSpeakable(source, { format: options.format });
  if (!SAYABLE.test(speakable.speakable)) throw new Error("Nothing to read.");
  // Trim here, so engines in any language never have to agree with JavaScript on what whitespace is.
  const speech = await engine.synthesize({ text: speakable.speakable.trim(), voice: options.voice });
  return { timeline: buildTimeline(speakable, speech.timing), audio: speech.audio };
}
