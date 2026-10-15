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

/**
 * Rewrite `source` into speakable text, synthesize it, and place the timings: ready for
 * reader.load or reader.replace. Rejects with "Nothing to read." for blank text, and passes
 * engine errors and timing mismatches through.
 */
export async function prepareSpeech(
  engine: SpeechEngine,
  source: string,
  options: PrepareOptions,
): Promise<PreparedSpeech> {
  const speakable = toSpeakable(source, { format: options.format });
  if (!speakable.speakable.trim()) throw new Error("Nothing to read.");
  const speech = await engine.synthesize({ text: speakable.speakable, voice: options.voice });
  return { timeline: buildTimeline(speakable, speech.timing), audio: speech.audio };
}
