import { firstNot } from "../search";
import { sentenceBoundaries } from "../text/sentences";
import { type SourceFormat, toSpeakable } from "../text/speakable/build";
import { placeWords } from "../timing/place";
import { cutPiece, FIRST_PIECE, MAX_PIECE, nextSize, SAYABLE } from "./pieces";
import type { SpeechDocument, SpeechDocumentStatus, SpeechEngine, SpeechPiece } from "./types";

/** How to make a speech document: the voice to read in, and how to read the source. */
export interface SpeechDocumentOptions {
  /** A voice name the engine knows. */
  voice: string;
  /** How to read the source. Default "text". */
  format?: SourceFormat;
}

/** A run of pieces: where its next piece starts, and that piece's size limit. */
interface Run {
  from: number;
  size: number;
  /** Filling in gaps after the text's end was reached: every piece may be full size. */
  fill: boolean;
}

function message(err: unknown): string {
  return err instanceof Error ? err.message || err.name : String(err);
}

/**
 * Rewrite `source` into speakable text and start making its speech, piece by piece, one request at a
 * time, as soon as the current task is done. Throws Error("Nothing to read.") when the speakable text has no letter or digit,
 * without calling the engine.
 *
 * A run starts with a short piece, and each next one may be twice as long (see nextSize). A run skips over
 * pieces already made and goes on after them; at the end of the text, making goes back to the earliest
 * unmade text. `need()` starts a new run at the sentence holding an offset; `remake()` drops the pieces from
 * one on and starts a new run there.
 */
export function createSpeechDocument(engine: SpeechEngine, source: string, options: SpeechDocumentOptions): SpeechDocument {
  const speakable = toSpeakable(source, { format: options.format });
  const text = speakable.speakable;
  if (!SAYABLE.test(text)) throw new Error("Nothing to read.");
  const textStart = text.length - text.trimStart().length;
  const textEnd = text.trimEnd().length;
  const boundaries = sentenceBoundaries(text);
  const listeners = new Set<() => void>();
  let pieces: readonly SpeechPiece[] = [];
  let status: SpeechDocumentStatus = "making";
  let error: string | null = null;
  let run: Run = { from: textStart, size: FIRST_PIECE, fill: false };
  /** The piece being requested, if any. */
  let inFlight: { start: number; end: number } | null = null;

  function changed(): void {
    for (const listener of [...listeners]) {
      if (!listeners.has(listener)) continue;
      try {
        listener();
      } catch (err) {
        void Promise.reject(err); // report it, without stopping the document or the other listeners
      }
    }
  }

  /** Index of the first piece starting after `offset`. */
  const piecesUpTo = (offset: number) => firstNot(pieces, (p) => p.start <= offset);

  function pieceAt(offset: number): SpeechPiece | null {
    const piece = pieces[piecesUpTo(offset) - 1];
    return piece && offset < piece.end ? piece : null;
  }

  /** The first offset from `offset` on that no made piece covers. */
  function skipMade(offset: number): number {
    for (let piece = pieceAt(offset); piece; piece = pieceAt(offset)) offset = piece.end;
    return offset;
  }

  async function make(start: number, end: number): Promise<void> {
    let piece: SpeechPiece;
    try {
      const speech = await engine.synthesize({ text: text.slice(start, end).trim(), voice: options.voice });
      if (status !== "making") return; // cancelled while it was in flight
      piece = { start, end, audio: speech.audio, ...placeWords(speakable, boundaries, start, end, speech.timing) };
    } catch (err) {
      if (status !== "making") return;
      status = "failed";
      error = message(err);
      changed();
      return;
    }
    const at = piecesUpTo(start);
    pieces = [...pieces.slice(0, at), piece, ...pieces.slice(at)];
    changed();
  }

  /** Request the next piece, unless one is in flight or making has stopped. */
  function pump(): void {
    if (inFlight || status !== "making") return;
    run.from = skipMade(run.from);
    if (run.from >= textEnd) {
      const gap = skipMade(textStart);
      if (gap >= textEnd) {
        status = "done";
        changed();
        return;
      }
      run = { from: gap, size: MAX_PIECE, fill: true };
    }
    const current = run;
    const start = current.from;
    const end = cutPiece(text, boundaries, start, pieces[piecesUpTo(start)]?.start ?? textEnd, current.size);
    inFlight = { start, end };
    void make(start, end).then(() => {
      inFlight = null;
      if (run === current) {
        current.from = end;
        if (!current.fill) current.size = nextSize(end - start);
      }
      pump();
    });
  }

  function need(offset: number): void {
    if (status !== "making" || offset < textStart || offset >= textEnd || pieceAt(offset)) return;
    if (inFlight && inFlight.start <= offset && offset < inFlight.end) return; // already on its way
    // The unmade stretch holding `offset` starts where the last piece before it ends, made or in flight.
    const madeEnd = pieces[piecesUpTo(offset) - 1]?.end ?? textStart;
    const gapStart = inFlight && inFlight.end <= offset ? Math.max(madeEnd, inFlight.end) : madeEnd;
    let start = Math.max(gapStart, boundaries[firstNot(boundaries, (b) => b <= offset) - 1] ?? textStart);
    // The run's own stretch ends at the next piece after `offset`, made or in flight.
    const nextMade = pieces[piecesUpTo(offset)]?.start ?? textEnd;
    const stretchEnd = inFlight && inFlight.start > offset ? Math.min(nextMade, inFlight.start) : nextMade;
    // Never leave text with nothing to say on either side of the run's start: it couldn't be made on its own.
    if (!SAYABLE.test(text.slice(gapStart, start)) || !SAYABLE.test(text.slice(start, stretchEnd))) start = gapStart;
    if (run.from === start) return;
    run = { from: start, size: FIRST_PIECE, fill: false };
    pump();
  }

  function remake(offset: number): boolean {
    const piece = pieceAt(offset);
    if (!piece || (status !== "making" && status !== "done")) return false;
    pieces = pieces.slice(0, piecesUpTo(piece.start) - 1);
    status = "making";
    run = { from: piece.start, size: FIRST_PIECE, fill: false };
    changed();
    pump();
    return true;
  }

  // Start right after this task, so a need() made straight away (e.g. by reader.replace) decides where.
  void Promise.resolve().then(pump);
  return {
    speakable,
    voice: options.voice,
    textStart,
    textEnd,
    status: () => status,
    error: () => error,
    pieces: () => pieces,
    pieceAt,
    need,
    remake,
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
  };
}
