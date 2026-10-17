import { firstNot } from "../search";

/**
 * Most characters in each piece of a run, then the last size for every later piece. The first piece
 * is short so reading starts fast (about 7 s of audio: 1–1.5 s of CPU); each later one is at most
 * twice the previous, so making the next piece stays ahead of playing this one. The cap bounds how
 * long a new text or voice can wait behind a piece the engine has already started.
 */
export const PIECE_SIZES: readonly number[] = [100, 200, 400];

/** The size limit for piece number `step` (0-based) of a run. */
export function pieceSize(step: number): number {
  return PIECE_SIZES[Math.min(step, PIECE_SIZES.length - 1)];
}

/** Text worth sending to an engine has a letter or digit. */
export const SAYABLE = /[\p{L}\p{N}]/u;

const CLAUSE_END = new Set([",", ";", ":", "—"]);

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
  // One sentence longer than the limit: cut after a clause, else at a space, else take the whole sentence.
  for (let i = limit - 1; i > from; i--) {
    if (CLAUSE_END.has(text[i]) && /\s/.test(text[i + 1] ?? "")) return i + 1;
  }
  for (let i = limit; i > from; i--) {
    if (/\s/.test(text[i])) return i;
  }
  return Math.min(boundaries[after] ?? to, to);
}

/**
 * Where a piece starting at `from` ends, never past `to`: as many whole sentences as fit in `size`
 * characters (at least one); inside a sentence longer than that, after the last clause (, ; : —) or at
 * the last space that fits. A piece always has something to say, and when what would be left before
 * `to` has nothing to say, the piece takes it too. `boundaries` come from `sentenceBoundaries(text)`.
 */
export function cutPiece(text: string, boundaries: readonly number[], from: number, to: number, size: number): number {
  let end = cutOnce(text, boundaries, from, to, size);
  while (end < to && !SAYABLE.test(text.slice(from, end))) end = cutOnce(text, boundaries, end, to, size);
  if (!SAYABLE.test(text.slice(end, to))) end = to;
  return end;
}
