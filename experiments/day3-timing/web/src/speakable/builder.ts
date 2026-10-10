import type { Segment, SpeakableText } from "./types";

/** Verbatim text ending like this gets a space before a following piece ("x) foo"). */
const SPACE_BEFORE_PIECE = /[A-Za-z0-9)\]}]$/;
/** Verbatim text starting like this gets a space after a preceding piece ("discount (total"). */
const SPACE_AFTER_PIECE = /^[A-Za-z0-9(\[{]/;

/** Assembles speakable text and its segments, in source order. */
export class SpeakableBuilder {
  private readonly source: string;
  private readonly segments: Segment[] = [];
  private speakable = "";
  private lastKind: Segment["kind"] | null = null;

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

  result(): SpeakableText {
    return { source: this.source, speakable: this.speakable, segments: this.segments };
  }

  private append(kind: Segment["kind"], text: string, sourceStart: number, sourceEnd: number, separate = false): void {
    // Separate pieces from each other, and from glued words or brackets, so each piece is its own
    // spoken word. Other punctuation stays attached ("json.", "`npm", "<my", "id>") so a spaced
    // "<" or ">" is never read aloud as "less than" / "greater than".
    const needsSpace =
      this.lastKind !== null &&
      !/\s$/.test(this.speakable) &&
      !/^\s/.test(text) &&
      (kind === "piece"
        ? separate || this.lastKind === "piece" || SPACE_BEFORE_PIECE.test(this.speakable)
        : this.lastKind === "piece" && SPACE_AFTER_PIECE.test(text));
    if (needsSpace) this.speakable += " ";
    this.segments.push({
      kind,
      sourceStart,
      sourceEnd,
      spokenStart: this.speakable.length,
      spokenEnd: this.speakable.length + text.length,
    });
    this.speakable += text;
    this.lastKind = kind;
  }
}
