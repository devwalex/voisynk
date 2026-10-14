import type { SpeakableBuilder } from "./builder";
import { DETECTORS } from "./detectors";
import type { Piece } from "./types";

const WORD_CHAR = /[A-Za-z0-9_]/;

/** Detectors only start where the previous character is not part of a word. */
function isWordStart(source: string, i: number): boolean {
  return i === 0 || !WORD_CHAR.test(source[i - 1]);
}

/** First detector that matches at `i` and returns pieces. */
function detect(source: string, i: number): { end: number; pieces: Piece[] } | null {
  for (const detector of DETECTORS) {
    detector.pattern.lastIndex = i;
    const match = detector.pattern.exec(source);
    if (!match) continue;
    const pieces = detector.split(match[0], i);
    if (pieces.length > 0) return { end: i + match[0].length, pieces };
  }
  return null;
}

/**
 * Speak source[from, to) as prose: technical words become pieces, everything else is copied
 * verbatim. Detectors see `to` as the end of the text, so a match is clipped there rather than
 * rejected (a URL right before a comment marker stays whole); lookbehinds still see earlier text.
 */
export function scanProse(builder: SpeakableBuilder, source: string, from: number, to: number): void {
  const text = to === source.length ? source : source.slice(0, to);
  let verbatimStart = from;
  let i = from;
  while (i < to) {
    const found = isWordStart(text, i) ? detect(text, i) : null;
    if (!found) {
      i++;
      continue;
    }
    builder.addVerbatim(verbatimStart, i);
    for (const piece of found.pieces) builder.addPiece(piece.spoken, piece.sourceStart, piece.sourceEnd);
    i = found.end;
    verbatimStart = i;
  }
  builder.addVerbatim(verbatimStart, to);
}
