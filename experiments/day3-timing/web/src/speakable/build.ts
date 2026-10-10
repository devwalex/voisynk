import { splitBlocks } from "./blocks";
import { SpeakableBuilder } from "./builder";
import { speakCodeBlock } from "./code";
import { scanProse } from "./scan";
import type { Segment, SpeakableText } from "./types";

/** Rewrite `source` into speakable text (technical words, code blocks), keeping a map back to it. */
export function toSpeakable(source: string): SpeakableText {
  const builder = new SpeakableBuilder(source);
  for (const region of splitBlocks(source)) {
    if (region.kind === "prose") scanProse(builder, source, region.start, region.end);
    else speakCodeBlock(builder, source, region);
  }
  return builder.result();
}

/** A SpeakableText that speaks `text` exactly as written (no speakable step). */
export function identitySpeakable(text: string): SpeakableText {
  const segments: Segment[] = text
    ? [{ kind: "verbatim", sourceStart: 0, sourceEnd: text.length, spokenStart: 0, spokenEnd: text.length }]
    : [];
  return { source: text, speakable: text, segments };
}
