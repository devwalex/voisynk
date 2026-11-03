import type { SpeakableBuilder } from "./builder";
import { DETECTORS } from "./detectors";
import type { Piece } from "./types";

const WORD_CHAR = /[A-Za-z0-9_]/;
/** A list marker at the start of a line (before a space): not spoken; the line start already ends a sentence. */
const LINE_MARKER = /[•◦▪‣●○■□▸►–*-]/;
/**
 * A bullet, square or middle dot in the middle of a line, between spaces (list items joined onto one line, or
 * "Home · About"): spoken as a full stop.
 */
const INLINE_BULLET = /[•◦‣●○▸►▪■□·]/;
/** Where an image or icon sat in text copied from Chrome (U+FFFC): never spoken. */
const OBJECT_MARK = "\uFFFC";
/** Spaces, tabs and non-breaking spaces (copied web text often has them around separators). */
const BLANK = /[ \t\u00a0]/;
/** What may follow a bullet: a blank, a line break, or the end of the text. */
const AFTER_MARKER = /[ \t\u00a0\n\r]/;

/** Whether only blanks (spaces, tabs or non-breaking spaces) come between the real start of the line and `i`. */
function atLineStart(source: string, i: number): boolean {
  let j = i - 1;
  while (j >= 0 && BLANK.test(source[j])) j--;
  return j < 0 || source[j] === "\n";
}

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
export function scanProse(
  builder: SpeakableBuilder,
  source: string,
  from: number,
  to: number,
  { bullets = true }: { bullets?: boolean } = {},
): void {
  const text = to === source.length ? source : source.slice(0, to);
  let verbatimStart = from;
  let i = from;
  while (i < to) {
    if (text[i] === OBJECT_MARK) {
      builder.addVerbatim(verbatimStart, i);
      verbatimStart = ++i;
      continue;
    }
    // Bullets: Kokoro loses word timings after a spoken "•", and they aren't words anyway.
    if (
      bullets &&
      // `source`, not `text`: `text` stops at the range's end, which must not count as the end of the source.
      (i + 1 >= source.length || AFTER_MARKER.test(source[i + 1])) &&
      (LINE_MARKER.test(text[i]) || INLINE_BULLET.test(text[i]))
    ) {
      const lineStart = atLineStart(text, i);
      if (lineStart && LINE_MARKER.test(text[i])) {
        builder.addVerbatim(verbatimStart, i);
        verbatimStart = ++i;
        continue;
      }
      if (!lineStart && INLINE_BULLET.test(text[i]) && BLANK.test(text[i - 1] ?? "")) {
        builder.addVerbatim(verbatimStart, i);
        builder.addPiece(".", i, i + 1);
        verbatimStart = ++i;
        continue;
      }
    }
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
