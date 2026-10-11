import type { Segment, SpeakableText } from "./types";

/** Verbatim text ending with one of these gets a space before a following piece ("x) foo"). */
const SPACE_BEFORE_PIECE = /[A-Za-z0-9)\]}]/;
/** Verbatim text starting like this gets a space after a preceding piece ("discount (total"). */
const SPACE_AFTER_PIECE = /^[A-Za-z0-9(\[{]/;
const WHITESPACE = /\s/;

/** Assembles speakable text and its segments, in source order. */
export class SpeakableBuilder {
  private readonly source: string;
  private readonly segments: Segment[] = [];
  private speakable = "";
  /** Last character appended; checked instead of the whole (growing) speakable string. */
  private lastChar = "";
  private lastKind: Segment["kind"] | null = null;
  private forceSpace = false;

  constructor(source: string) {
    this.source = source;
  }

  /** Copy source[start, end) into the speakable text unchanged. Empty ranges are ignored. */
  addVerbatim(start: number, end: number): void {
    if (end > start) this.append("verbatim", this.source.slice(start, end), start, end);
  }

  /**
   * Speak `spoken` in place of source[start, end). `separate` forces a space before the piece
   * even after punctuation (used for "comment" after code like `foo();`).
   */
  addPiece(spoken: string, start: number, end: number, separate = false): void {
    this.append("piece", spoken, start, end, separate);
  }

  /** Make sure the next segment starts a new word, e.g. after silent `<br>` or between links. */
  separateNext(): void {
    this.forceSpace = true;
  }

  result(): SpeakableText {
    return { source: this.source, speakable: this.speakable, segments: this.segments };
  }

  private append(kind: Segment["kind"], text: string, sourceStart: number, sourceEnd: number, separate = false): void {
    // Separate pieces from each other, and from glued words or brackets, so each piece is its own
    // spoken word. Other punctuation stays attached ("json.", "`npm", "<my", "id>") so a spaced
    // "<" or ">" is never read aloud as "less than" / "greater than".
    const boundaryIsSpace = WHITESPACE.test(this.lastChar) || WHITESPACE.test(text[0]);
    const needsSpace =
      this.lastKind !== null &&
      !boundaryIsSpace &&
      (this.forceSpace ||
        (kind === "piece"
          ? separate || this.lastKind === "piece" || SPACE_BEFORE_PIECE.test(this.lastChar)
          : this.lastKind === "piece" && SPACE_AFTER_PIECE.test(text)));
    if (needsSpace) this.speakable += " ";
    this.segments.push({
      kind,
      sourceStart,
      sourceEnd,
      spokenStart: this.speakable.length,
      spokenEnd: this.speakable.length + text.length,
    });
    this.speakable += text;
    this.lastChar = text[text.length - 1];
    this.lastKind = kind;
    this.forceSpace = false;
  }
}
