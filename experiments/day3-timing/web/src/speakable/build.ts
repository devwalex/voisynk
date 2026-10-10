import { SpeakableBuilder } from "./builder";
import { scanProse } from "./scan";
import type { Segment, SpeakableText } from "./types";

/** Rewrite technical words in `source` into speakable text, keeping a map back to the source. */
export function toSpeakable(source: string): SpeakableText {
  const builder = new SpeakableBuilder(source);
  scanProse(builder, source, 0, source.length);
  return builder.result();
}

/** A SpeakableText that speaks `text` exactly as written (no speakable step). */
export function identitySpeakable(text: string): SpeakableText {
  const segments: Segment[] = text
    ? [{ kind: "verbatim", sourceStart: 0, sourceEnd: text.length, spokenStart: 0, spokenEnd: text.length }]
    : [];
  return { source: text, speakable: text, segments };
}
