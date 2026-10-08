import { DETECTORS } from "./detectors";
import type { Piece, Segment, SpeakableText } from "./types";

const WORD_CHAR = /[A-Za-z0-9_]/;
/** Verbatim text ending like this gets a space before a following piece ("x) foo"). */
const SPACE_BEFORE_PIECE = /[A-Za-z0-9)\]}]$/;
/** Verbatim text starting like this gets a space after a preceding piece ("discount (total"). */
const SPACE_AFTER_PIECE = /^[A-Za-z0-9(\[{]/;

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

/** Rewrite technical words in `source` into speakable text, keeping a map back to the source. */
export function toSpeakable(source: string): SpeakableText {
  const segments: Segment[] = [];
  let speakable = "";
  let lastKind: Segment["kind"] | null = null;

  const append = (kind: Segment["kind"], text: string, sourceStart: number, sourceEnd: number) => {
    // Separate pieces from each other, and from glued words or brackets, so each piece is its own
    // spoken word. Other punctuation stays attached ("json.", "`npm", "<my", "id>") so a spaced
    // "<" or ">" is never read aloud as "less than" / "greater than".
    const needsSpace =
      lastKind !== null &&
      !/\s$/.test(speakable) &&
      !/^\s/.test(text) &&
      (kind === "piece"
        ? lastKind === "piece" || SPACE_BEFORE_PIECE.test(speakable)
        : SPACE_AFTER_PIECE.test(text));
    if (needsSpace) speakable += " ";
    segments.push({ kind, sourceStart, sourceEnd, spokenStart: speakable.length, spokenEnd: speakable.length + text.length });
    speakable += text;
    lastKind = kind;
  };

  let verbatimStart = 0;
  const flushVerbatim = (end: number) => {
    if (end > verbatimStart) append("verbatim", source.slice(verbatimStart, end), verbatimStart, end);
  };

  let i = 0;
  while (i < source.length) {
    const found = isWordStart(source, i) ? detect(source, i) : null;
    if (!found) {
      i++;
      continue;
    }
    flushVerbatim(i);
    for (const piece of found.pieces) append("piece", piece.spoken, piece.sourceStart, piece.sourceEnd);
    i = found.end;
    verbatimStart = i;
  }
  flushVerbatim(source.length);

  return { source, speakable, segments };
}

/** A SpeakableText that speaks `text` exactly as written (no speakable step). */
export function identitySpeakable(text: string): SpeakableText {
  const segments: Segment[] = text
    ? [{ kind: "verbatim", sourceStart: 0, sourceEnd: text.length, spokenStart: 0, spokenEnd: text.length }]
    : [];
  return { source: text, speakable: text, segments };
}
