import { firstNot } from "../search";

/**
 * Piece sizes, in characters of speakable text. A run starts with a piece of at most FIRST_PIECE (about
 * 7 s of audio: 1–1.5 s of CPU), so reading starts fast, unless a long sentence runs on (LONG_SENTENCE).
 * MAX_PIECE bounds how long a new text or voice, or a click ahead, waits behind a piece the engine has
 * already started (about 1 s on an Apple GPU).
 */
export const FIRST_PIECE = 100;
export const MAX_PIECE = 250;
/**
 * A sentence longer than its piece is cut only after a clause (, ; : —), or kept whole, within this many
 * characters: a cut at a plain space breaks the sentence where a speaker wouldn't pause.
 */
export const LONG_SENTENCE = 400;

/**
 * The size limit for the piece after one of `length` characters: twice as long at most, so making it
 * stays ahead of playing that one; at least FIRST_PIECE, so a short heading isn't followed by tiny pieces.
 */
export function nextSize(length: number): number {
  return Math.min(MAX_PIECE, Math.max(FIRST_PIECE, 2 * length));
}

/** Text worth sending to an engine has a letter or digit. */
export const SAYABLE = /[\p{L}\p{N}]/u;

const CLAUSE_END = new Set([",", ";", ":", "—"]);
/** Whitespace a piece may be cut at: not a no-break space, which keeps "10 km" together. */
const BREAK = /[^\S\u00A0\u202F]/;

/** Index of the first boundary greater than `offset` (boundaries.length if none). */
function firstAfter(boundaries: readonly number[], offset: number): number {
  return firstNot(boundaries, (b) => b <= offset);
}

/** One cut by the size rules, ignoring whether the piece has anything to say. */
function cutOnce(text: string, boundaries: readonly number[], from: number, to: number, size: number): number {
  const limit = Math.min(from + size, to);
  if (limit === to) {
    // Everything left fits.
    return to;
  }
  // As many whole sentences as fit.
  const after = firstAfter(boundaries, from);
  const fits = firstAfter(boundaries, limit) - 1;
  if (fits >= after) return boundaries[fits];
  // One sentence longer than the limit: cut after its last clause within the limit, else after its first clause
  // past it, else take it whole, all within LONG_SENTENCE; only a longer one with no clause end within that is cut
  // at a space, and one with no space either is taken whole.
  const sentenceEnd = Math.min(boundaries[after] ?? to, to);
  const longest = Math.min(from + LONG_SENTENCE, to);
  const isClauseEnd = (i: number) => CLAUSE_END.has(text[i]) && BREAK.test(text[i + 1]);
  for (let i = limit - 1; i > from; i--) {
    if (isClauseEnd(i)) return i + 1;
  }
  for (let i = limit; i < Math.min(sentenceEnd, longest); i++) {
    if (isClauseEnd(i)) return i + 1;
  }
  if (sentenceEnd <= longest) return sentenceEnd;
  for (let i = longest; i > from; i--) {
    if (BREAK.test(text[i])) return i;
  }
  return sentenceEnd;
}

/**
 * Where a piece starting at `from` ends, never past `to`: as many whole sentences as fit in `size`
 * characters (at least one). A sentence longer than that is cut after its last clause (, ; : —) that
 * fits, else after its first clause past `size`, else kept whole, within LONG_SENTENCE characters; only
 * a longer sentence with no clause end within LONG_SENTENCE is cut, at its last space within it. A piece
 * always has something to say, and when what would be left before `to` has nothing to say, the piece takes
 * it too. `boundaries` come from `sentenceBoundaries(text)`.
 */
export function cutPiece(text: string, boundaries: readonly number[], from: number, to: number, size: number): number {
  let end = cutOnce(text, boundaries, from, to, size);
  // Only the newest stretch can hold the first thing to say: the text before it had none.
  for (let checked = from; end < to && !SAYABLE.test(text.slice(checked, end)); ) {
    checked = end;
    end = cutOnce(text, boundaries, end, to, size);
  }
  if (!SAYABLE.test(text.slice(end, to))) end = to;
  return end;
}
