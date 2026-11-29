// Setup's Try it sentence, and the marks it lays on it for a reading of Voisynk's own window (spec:
// docs/superpowers/specs/2026-11-29-try-it-highlight-design.md). Rust sends the reading ("try-reading"), setup answers
// whether the text is in its sentence, then Rust sends each spoken word ("try-word") until the end ("try-end"). Pure:
// useTryIt.ts listens and answers, TryStep.tsx draws.
import type { Span } from "../tauri";

/** The sentence Try it asks to select and read. */
export const SAMPLE = "Voisynk reads any text you select, in any app, and highlights each word as it speaks.";

/** "try-reading": a reading of Voisynk's own window, and its highlight session. */
export interface TryReading {
  session: number;
  text: string;
}

/** "try-word": the spoken word and its sentence, as spans in the copied text; null hides that part. */
export interface TryWord {
  session: number;
  word: Span | null;
  sentence: Span | null;
}

/** "try-end": the reading's highlight ended. */
export interface TryEnd {
  session: number;
}

/** What setup marks: the reading it follows (null: none), where the copied text's offset 0 falls in the sentence, and
 * the word and its sentence as spans in the sentence. */
export interface TryMarks {
  session: number | null;
  offset: number;
  word: Span | null;
  sentence: Span | null;
}

export const NO_MARKS: TryMarks = { session: null, offset: 0, word: null, sentence: null };

/** Where the copied text's offset 0 falls in `sample`: `text` without the spaces and line breaks at its ends is looked
 * for (its first place), and the spaces before it count back. Null when it isn't there, or `text` is only spaces. */
export function locate(sample: string, text: string): number | null {
  const core = text.trim();
  if (!core) return null;
  const at = sample.indexOf(core);
  return at < 0 ? null : at - (text.length - text.trimStart().length);
}

/** `span` of the copied text as a span of the sentence (`length` long): moved by `offset`, kept inside it; null when
 * nothing of it is left. */
export function shift(span: Span | null, offset: number, length: number = SAMPLE.length): Span | null {
  if (!span) return null;
  const start = Math.max(0, span.start + offset);
  const end = Math.min(length, span.end + offset);
  return start < end ? { start, end } : null;
}

/** A new reading of Voisynk's own window: followed when the Try it step shows (`active`) and its text is in the
 * sentence. Setup answers "found" when the result follows it (`session` isn't null). */
export function onReading(reading: TryReading, active: boolean): TryMarks {
  const offset = active ? locate(SAMPLE, reading.text) : null;
  return offset === null ? NO_MARKS : { session: reading.session, offset, word: null, sentence: null };
}

/** A spoken word: the followed reading's moves the marks; another reading's is ignored. */
export function onWord(marks: TryMarks, word: TryWord): TryMarks {
  if (marks.session !== word.session) return marks;
  return { ...marks, word: shift(word.word, marks.offset), sentence: shift(word.sentence, marks.offset) };
}

/** A reading's end: the followed reading's clears the marks. */
export function onEnd(marks: TryMarks, end: TryEnd): TryMarks {
  return marks.session === end.session ? NO_MARKS : marks;
}
