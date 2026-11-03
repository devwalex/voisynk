import { identitySpeakable } from "../text/speakable/build";
import type { SpeechDocument, SpeechDocumentStatus, SpeechPiece } from "../speech/types";

/** A SpeechDocument for tests: its pieces are planned up front, and each appears only when the test makes it. */
export interface FakeDocument extends SpeechDocument {
  /** Every need() offset, in order. */
  readonly needs: number[];
  /** Every remake() offset that remade, in order. */
  readonly remakes: number[];
  /** Every planned piece, made or not, in order. */
  readonly plan: readonly SpeechPiece[];
  /** Make planned piece `index` (0-based). */
  make(index: number): void;
  /** Fail with `message`, as when the engine stops answering. */
  fail(message: string): void;
}

/**
 * A document reading `pieceTexts` joined together (include each piece's trailing space). Every
 * space-separated token is a word lasting 0.8 s, one per second from 0 in its piece's audio; a word ending
 * in . ! or ? ends a sentence. Piece `i`'s audio is `${name}${i}.wav`.
 */
export function createFakeDocument(pieceTexts: string[], name = "p"): FakeDocument {
  const text = pieceTexts.join("");
  const plan: SpeechPiece[] = [];
  let start = 0;
  pieceTexts.forEach((pieceText, i) => {
    const words: SpeechPiece["words"] = [];
    const sentenceStarts: number[] = [];
    let sentenceEnded = true;
    for (const match of pieceText.matchAll(/\S+/g)) {
      const at = start + (match.index ?? 0);
      const range = { start: at, end: at + match[0].length };
      if (sentenceEnded) sentenceStarts.push(words.length);
      sentenceEnded = /[.!?]$/.test(match[0]);
      words.push({ text: match[0], start: words.length, end: words.length + 0.8, spoken: range, source: range });
    }
    plan.push({ start, end: start + pieceText.length, audio: `${name}${i}.wav`, words, sentenceStarts });
    start += pieceText.length;
  });
  const textEnd = text.trimEnd().length;
  plan[plan.length - 1].end = textEnd;
  const listeners = new Set<() => void>();
  const needs: number[] = [];
  const remakes: number[] = [];
  let made: SpeechPiece[] = [];
  let status: SpeechDocumentStatus = "making";
  let error: string | null = null;
  const changed = () => {
    for (const listener of [...listeners]) listener();
  };

  return {
    speakable: identitySpeakable(text),
    voice: name,
    textStart: 0,
    textEnd,
    needs,
    remakes,
    plan,
    status: () => status,
    error: () => error,
    pieces: () => made,
    pieceAt: (offset) => made.find((p) => p.start <= offset && offset < p.end) ?? null,
    need: (offset) => {
      needs.push(offset);
    },
    remake(offset) {
      const piece = made.find((p) => p.start <= offset && offset < p.end);
      if (!piece || (status !== "making" && status !== "done")) return false;
      remakes.push(offset);
      made = made.filter((p) => p.start < piece.start);
      status = "making";
      changed();
      return true;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    cancel() {
      if (status !== "making") return;
      status = "cancelled";
      changed();
    },
    make(index) {
      made = [...made, plan[index]].sort((a, b) => a.start - b.start);
      if (made.length === plan.length) status = "done";
      changed();
    },
    fail(message) {
      status = "failed";
      error = message;
      changed();
    },
  };
}
