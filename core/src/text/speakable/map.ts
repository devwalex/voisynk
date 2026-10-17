import { firstNot } from "../../search";
import type { MappedWord } from "../../words";
import type { SpeakableText } from "./types";

/**
 * Translate a range of spoken text back to the source.
 * Verbatim segments translate exactly; a piece maps to its whole source range.
 * Returns null when the range touches no segment (e.g. only an inserted space).
 */
export function toSourceRange(
  st: SpeakableText,
  spokenStart: number,
  spokenEnd: number,
): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of st.segments) {
    if (s.spokenEnd <= spokenStart || s.spokenStart >= spokenEnd) continue;
    if (s.kind === "piece") {
      lo = Math.min(lo, s.sourceStart);
      hi = Math.max(hi, s.sourceEnd);
    } else {
      const from = Math.max(spokenStart, s.spokenStart);
      const to = Math.min(spokenEnd, s.spokenEnd);
      lo = Math.min(lo, s.sourceStart + (from - s.spokenStart));
      hi = Math.max(hi, s.sourceStart + (to - s.spokenStart));
    }
  }
  return lo === Infinity ? null : [lo, hi];
}

/**
 * Move words placed on the speakable text (by `mapWords`) over to the source text.
 * Words whose spoken range has no source (only inserted spaces) become unmapped and
 * their indices are returned in `noSource`.
 */
export function toSourceWords(
  st: SpeakableText,
  words: readonly MappedWord[],
): { words: MappedWord[]; noSource: number[] } {
  const noSource: number[] = [];
  const placed = words.map((word, i) => {
    if (word.charStart < 0) return word;
    const range = toSourceRange(st, word.charStart, word.charEnd);
    if (!range) {
      noSource.push(i);
      return { ...word, charStart: -1, charEnd: -1 };
    }
    return { ...word, charStart: range[0], charEnd: range[1] };
  });
  return { words: placed, noSource };
}

/**
 * Speakable offset for a source-text offset (e.g. a click). Inside a verbatim segment, the matching
 * offset; inside a piece, the piece's spoken start; between segments, the next segment's spoken start;
 * after the last segment, the speakable text's length.
 */
export function spokenOffsetOf(st: SpeakableText, sourceOffset: number): number {
  const segment = st.segments[firstNot(st.segments, (s) => s.sourceEnd <= sourceOffset)];
  if (!segment) return st.speakable.length;
  if (sourceOffset <= segment.sourceStart || segment.kind === "piece") return segment.spokenStart;
  return segment.spokenStart + (sourceOffset - segment.sourceStart);
}
