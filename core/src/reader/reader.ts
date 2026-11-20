import type { SpeechDocument, SpeechPiece } from "../speech/types";
import { wordAt } from "../timing/lookup";
import { nextSentence as nextSentenceStart, previousSentence as previousSentenceStart, RESTART_THRESHOLD } from "../timing/seek";
import type { AudioEvent, AudioPort, Reader, ReaderState, SentenceRange } from "./types";

const INITIAL: ReaderState = Object.freeze({
  status: "empty",
  document: null,
  currentWord: null,
  currentSentence: null,
  speed: 1,
  error: null,
});

/**
 * Where the Reader is going: the start of new speech (after load or replace), or a place in another
 * piece (a seek, a skip, the end of a piece). It lasts until that piece is made and its audio loaded.
 */
interface Target {
  /** Speakable offset to land on. */
  offset: number;
  /** Play once there. */
  play: boolean;
  /** Land at the beginning, "stopped" (a load, or a stop). */
  stopped: boolean;
  /** Land on the start of the sentence holding `offset` (going back a sentence), not the word at or after it. */
  sentence: boolean;
  /** "load" and "replace" show "loading"; "move" shows "buffering" until the piece is made. */
  kind: "load" | "replace" | "move";
}

function message(err: unknown): string {
  return err instanceof Error ? err.message || err.name : String(err);
}

/** Index of the first word in `piece` placed at or after speakable offset `offset`, or -1. */
function firstWordFrom(piece: SpeechPiece, offset: number): number {
  return piece.words.findIndex((word) => word.spoken !== null && word.spoken.start >= offset);
}

/** Index into `piece.sentenceStarts` of the sentence holding word `index`. */
function sentenceOf(piece: SpeechPiece, index: number): number {
  let sentence = 0;
  while (sentence + 1 < piece.sentenceStarts.length && piece.sentenceStarts[sentence + 1] <= index) sentence++;
  return sentence;
}

/** Index of the word starting the sentence that holds speakable offset `offset` in `piece`. */
function sentenceStartAt(piece: SpeechPiece, offset: number): number {
  let last = 0;
  piece.words.forEach((word, i) => {
    if (word.spoken && word.spoken.start <= offset) last = i;
  });
  return piece.sentenceStarts[sentenceOf(piece, last)] ?? -1; // -1: a piece with no words
}

/** Sentence `sentence` of `piece`, from its first word to its last placed word; null if none is placed. */
function sentenceRange(piece: SpeechPiece, sentence: number): SentenceRange | null {
  const words = piece.words.slice(piece.sentenceStarts[sentence], piece.sentenceStarts[sentence + 1]);
  const spoken = words.flatMap((w) => (w.spoken ? [w.spoken] : []));
  const source = words.flatMap((w) => (w.source ? [w.source] : []));
  if (spoken.length === 0) return null;
  return {
    spoken: { start: spoken[0].start, end: spoken[spoken.length - 1].end },
    source: source.length === 0 ? null : { start: source[0].start, end: source[source.length - 1].end },
  };
}

export function createReader(audio: AudioPort): Reader {
  let state = INITIAL;
  const listeners = new Set<(state: ReaderState) => void>();
  let document: SpeechDocument | null = null;
  let stopWatching = () => {};
  // Where the Reader is: `piece` while playable; else heading for `target`, waiting for its piece to be made or
  // (`landing`) for its audio to load. `held` is the piece the port still holds while waiting: it stays playable if
  // the target never comes. So: target ⇒ !piece, landing ⇒ target, held ⇒ target && !landing.
  /** The piece whose audio the port holds, ready to play; null while empty or moving. */
  let piece: SpeechPiece | null = null;
  /** Where the Reader is going, while it waits for that piece or loads its audio. */
  let target: Target | null = null;
  /** Whether the target's audio is loading. */
  let landing = false;
  let held: SpeechPiece | null = null;
  /** The piece last handed to `audio.preload`. */
  let preloaded: SpeechPiece | null = null;
  /**
   * Starts of the pieces made again because their audio had gone: each is made again once, until it plays through
   * (so a piece whose new audio fails too ends the reading instead of being made again and again).
   */
  const remade = new Set<number>();
  /** The piece and sentence index behind state.currentSentence, so ticks reuse the same object. */
  let shown: { piece: SpeechPiece; sentence: number } | null = null;
  /** Bumped by every move (moveTo), audio load, unload and dispose; an audio load whose id is no longer current is stale. */
  let loadId = 0;
  /** Resolves the promise of the pending load or replace. */
  let finishLoad: (() => void) | null = null;
  let disposed = false;

  function set(changes: Partial<ReaderState>): void {
    if (disposed) return; // getState() keeps the last snapshot
    const next = { ...state, ...changes };
    const keys = Object.keys(next) as (keyof ReaderState)[];
    if (keys.every((key) => next[key] === state[key])) return;
    state = Object.freeze(next);
    // Pass the live `state`: if a listener changes the Reader, every listener's last call still sees the latest one.
    for (const listener of [...listeners]) {
      if (listeners.has(listener)) listener(state); // skip one unsubscribed (or disposed) during this notification
    }
  }

  function finish(): void {
    const resolve = finishLoad;
    finishLoad = null;
    resolve?.();
  }

  /** Show word `index` of `at` (none for -1), with any other `changes`, in one snapshot. */
  function showWord(at: SpeechPiece, index: number, changes: Partial<ReaderState> = {}): void {
    if (index < 0) {
      shown = null;
      set({ ...changes, currentWord: null, currentSentence: null });
      return;
    }
    const sentence = sentenceOf(at, index);
    const same = shown?.piece === at && shown.sentence === sentence;
    shown = { piece: at, sentence };
    set({ ...changes, currentWord: at.words[index], currentSentence: same ? state.currentSentence : sentenceRange(at, sentence) });
  }

  /** Let go of the document: stop listening to it and cancel it (unless it's `keep`), and forget where we were. */
  function release(keep: SpeechDocument | null = null): void {
    stopWatching();
    stopWatching = () => {};
    if (document !== keep) document?.cancel();
    document = null;
    piece = null;
    target = null;
    landing = false;
    held = null;
    preloaded = null;
    shown = null;
    remade.clear();
  }

  /**
   * `gone`'s audio failed (e.g. the engine's cache was cleared): have the document make its text again, once per
   * piece. Returns whether it will; the Reader then waits for it as for any unmade text.
   */
  function remake(gone: SpeechPiece): boolean {
    if (!document || remade.has(gone.start) || !document.remake(gone.start)) return false;
    remade.add(gone.start);
    return true;
  }

  function failToEmpty(error: string): void {
    release();
    finish(); // first: a listener may start a new load on the snapshot below, and that one isn't settled yet
    set({ status: "empty", document: null, currentWord: null, currentSentence: null, error });
  }

  function preloadNext(): void {
    const next = piece && document?.pieceAt(piece.end);
    if (next && next !== preloaded) {
      preloaded = next;
      audio.preload(next.audio);
    }
  }

  /** Play from where the port is; a failure that arrives after a newer load belongs to audio that is gone. */
  function startPlaying(): void {
    const id = loadId;
    audio.play().catch((err: unknown) => {
      if (id === loadId) set({ error: message(err) });
    });
  }

  /** Load `next`'s audio and land on the target there. */
  async function land(next: SpeechPiece): Promise<void> {
    const id = ++loadId;
    const pending = finishLoad;
    landing = true;
    piece = null;
    held = null; // loading drops whatever the port held
    preloaded = null; // and a port may let its preload go once a load is ready
    try {
      await audio.load(next.audio);
    } catch (err) {
      if (id !== loadId) return;
      const to = target;
      landing = false;
      if (to && remake(next)) {
        moveTo(to); // head for it again: it's no longer made
      } else {
        failToEmpty(message(err));
      }
      return;
    }
    if (id !== loadId || !target) return;
    /** Whether a listener moved the Reader on during the last notification; a mere move still lets this load or replace settle. */
    const movedOn = () => {
      if (id === loadId) return false;
      if (finishLoad === pending) finish();
      return true;
    };
    const to = target;
    target = null;
    landing = false;
    piece = next;
    audio.setRate(state.speed);
    if (to.stopped) {
      shown = null;
      set({ status: "stopped", currentWord: null, currentSentence: null });
    } else {
      const index = to.sentence ? sentenceStartAt(next, to.offset) : firstWordFrom(next, to.offset);
      if (index >= 0) audio.seek(next.words[index].start);
      showWord(next, index, { status: to.play && state.status === "playing" ? "playing" : "paused" });
    }
    if (movedOn()) return;
    if (to.play && !to.stopped) startPlaying();
    finish();
    preloadNext();
  }

  /** Land on the target if its piece is made; fail if it never will be. */
  function settle(): void {
    if (!target || landing || !document) return;
    const found = document.pieceAt(target.offset);
    if (found) {
      void land(found);
      return;
    }
    if (document.status() === "making") return;
    const error = document.error() ?? "The speech was cancelled.";
    if (target.kind === "move" && held) {
      target = null;
      piece = held; // still in the port: it plays and skips as before
      held = null;
      set({ status: "paused", error });
    } else {
      // Nothing to fall back on (e.g. the piece's audio had gone and the engine then failed making it again).
      failToEmpty(error);
    }
  }

  function onDocumentChange(): void {
    if (target) settle();
    else preloadNext();
  }

  /** Head for `to`: land at once if its piece is made, else ask for it and wait. */
  function moveTo(to: Target): void {
    if (!document) return;
    target = to;
    landing = false;
    loadId++; // an audio load in progress is now stale
    held = piece ?? held;
    piece = null;
    if (!document.pieceAt(to.offset)) {
      audio.pause(); // the "paused" event this may fire changes nothing: there's a target
      document.need(to.offset);
      if (target !== to) return; // the document changed, and was settled, during need()
      if (to.kind === "move") {
        shown = null;
        set({
          status: to.stopped ? "stopped" : to.play ? "buffering" : "paused",
          currentWord: null,
          currentSentence: null,
        });
      }
    }
    settle();
  }

  function onEvent(event: AudioEvent): void {
    switch (event.type) {
      case "playing":
        if (target) audio.pause(); // e.g. a media key while waiting: nothing should play behind "buffering"
        else if (piece) set({ status: "playing" });
        break;
      case "paused":
        if (state.status === "playing" && piece && !target) set({ status: "paused" });
        break;
      case "ended":
        if (!piece || target || !document) break;
        remade.delete(piece.start); // it played through: its audio may be made again if it goes again
        if (piece.end >= document.textEnd) set({ status: "ended" });
        else moveTo({ offset: piece.end, play: true, stopped: false, sentence: false, kind: "move" });
        break;
      case "tick": {
        // Only while playing: an adapter may still tick briefly after a load or pause.
        if (state.status !== "playing" || !piece || target) break;
        const index = wordAt(piece.words, audio.currentTime());
        if (index >= 0) showWord(piece, index);
        break;
      }
      case "error": {
        // Nothing loaded, or moving on: the error belongs to audio that is gone or being replaced.
        if (state.status === "empty" || target) break;
        // The piece's audio has gone: carry on from the same word once it's made again.
        const offset = placeOfCurrentWord() ?? piece?.start;
        if (piece && offset !== undefined && remake(piece)) {
          const [play, stopped] = [state.status === "playing", state.status === "stopped"];
          moveTo({ offset, play, stopped, sentence: false, kind: "move" });
          break;
        }
        set({ error: event.message, status: state.status === "playing" ? "paused" : state.status });
        break;
      }
    }
  }
  const unsubscribe = audio.onEvent(onEvent);

  /** Take `next` as the document and head for `to` in it. */
  function begin(next: SpeechDocument, to: Target): Promise<void> {
    finish(); // the previous load or replace is superseded
    let mine = () => {};
    const done = new Promise<void>((resolve) => {
      mine = resolve;
      finishLoad = resolve;
    });
    release(next);
    document = next;
    stopWatching = next.onChange(onDocumentChange);
    shown = null;
    set({ status: "loading", document: next, currentWord: null, currentSentence: null, error: null });
    // A listener may have started something newer during that notification.
    if (finishLoad === mine) moveTo(to);
    return done;
  }

  function load(next: SpeechDocument): Promise<void> {
    if (disposed) return Promise.resolve();
    return begin(next, { offset: next.textStart, play: false, stopped: true, sentence: false, kind: "load" });
  }

  function replace(next: SpeechDocument): Promise<void> {
    if (disposed) return Promise.resolve();
    // A second replace before the first one landed returns to the first one's place.
    if (target?.kind === "replace") return begin(next, { ...target });
    // Nothing playable yet (empty, or an ordinary load in progress): there is no place to keep.
    if (state.status === "empty" || state.status === "loading") return load(next);
    const offset = target ? target.offset : placeOfCurrentWord();
    const play = target ? target.play : state.status === "playing";
    return begin(next, {
      offset: offset ?? next.textStart,
      play,
      stopped: target ? target.stopped : offset === null && !play,
      sentence: target?.sentence ?? false,
      kind: "replace",
    });
  }

  /** Speakable offset of the last placed word at or before the current one (its piece's start if none), or null. */
  function placeOfCurrentWord(): number | null {
    const word = state.currentWord;
    if (!piece || !word) return null;
    for (let i = piece.words.indexOf(word); i >= 0; i--) {
      const spoken = piece.words[i].spoken;
      if (spoken) return spoken.start;
    }
    return piece.start;
  }

  function play(): void {
    if (disposed || !document) return;
    if (target) {
      if (target.kind === "load") return;
      target.play = true;
      target.stopped = false;
      const waiting = state.status === "paused" || state.status === "stopped";
      if (waiting && target.kind === "move" && !document.pieceAt(target.offset)) {
        set({ status: "buffering" });
      }
      return;
    }
    if (!piece) return;
    if (state.status === "ended" && piece.start === document.textStart) {
      audio.seek(0);
      shown = null;
      set({ error: null, currentWord: null, currentSentence: null });
      startPlaying();
      return;
    }
    set({ error: null });
    if (state.status === "ended") {
      moveTo({ offset: document.textStart, play: true, stopped: false, sentence: false, kind: "move" });
      return;
    }
    startPlaying();
  }

  function pause(): void {
    if (disposed) return;
    if (target) {
      if (target.kind === "load") return;
      target.play = false;
      if (target.kind === "move" && (state.status === "buffering" || state.status === "playing")) {
        set({ status: "paused" });
      }
      return;
    }
    if (piece) audio.pause();
  }

  function stop(): void {
    if (disposed || !document) return;
    if (target && target.kind !== "move") {
      // During a replace: start the new speech stopped, at the beginning (still "loading" until it lands).
      if (target.kind === "replace") {
        moveTo({ ...target, offset: document.textStart, play: false, stopped: true, sentence: false });
      }
      return;
    }
    // Set "stopped" first so the "paused" event that follows doesn't overwrite it.
    shown = null;
    set({ status: "stopped", currentWord: null, currentSentence: null });
    if (piece && piece.start === document.textStart) {
      audio.pause();
      audio.seek(0);
      return;
    }
    audio.pause();
    moveTo({ offset: document.textStart, play: false, stopped: true, sentence: false, kind: "move" });
  }

  /** Jump to word `index` of the current piece; unless playing, the status becomes "paused". */
  function seekWithin(at: SpeechPiece, index: number): void {
    audio.seek(at.words[index].start);
    // "stopped" means at the beginning, and leaving "ended" here makes a later play() continue from the seek.
    showWord(at, index, { status: state.status === "playing" ? "playing" : "paused" });
  }

  function seekTo(offset: number): void {
    if (disposed || !document || state.status === "empty" || state.status === "loading") return;
    if (offset < document.textStart || offset >= document.textEnd) return;
    const playing = target ? target.play : state.status === "playing";
    if (piece && !target && offset >= piece.start && offset < piece.end) {
      const index = firstWordFrom(piece, offset);
      if (index >= 0) return seekWithin(piece, index);
      if (piece.end >= document.textEnd) return; // after the last word: nothing to land on
      offset = piece.end;
    }
    if (document.pieceAt(offset)) set({ status: playing ? "playing" : "paused" });
    moveTo({ offset, play: playing, stopped: false, sentence: false, kind: "move" });
  }

  function previousSentence(): void {
    if (disposed || !piece || target || !document) return;
    const time = audio.currentTime();
    const { words, sentenceStarts } = piece;
    const inFirst = sentenceStarts.length < 2 || words[sentenceStarts[1]].start > time;
    const nearStart = words.length === 0 || time - words[0].start <= RESTART_THRESHOLD;
    if (inFirst && nearStart && piece.start > document.textStart) {
      // Back to the last sentence of the piece before.
      moveTo({ offset: piece.start - 1, play: state.status === "playing", stopped: false, sentence: true, kind: "move" });
      return;
    }
    if (words.length > 0) seekWithin(piece, previousSentenceStart(sentenceStarts, words, time));
  }

  function nextSentence(): void {
    if (disposed || !piece || target || !document) return;
    const next = nextSentenceStart(piece.sentenceStarts, piece.words, audio.currentTime());
    if (next !== null) seekWithin(piece, next);
    else if (piece.end < document.textEnd) seekTo(piece.end);
  }

  function setSpeed(rate: number): void {
    if (!Number.isFinite(rate) || rate <= 0) throw new RangeError(`Speed must be a number above 0, got ${rate}.`);
    if (disposed) return;
    audio.setRate(rate);
    set({ speed: rate });
  }

  function unload(): void {
    if (disposed) return;
    const wasEmpty = state.status === "empty";
    loadId++; // a pending audio load is now stale
    release();
    finish(); // first: a listener may start a new load on the snapshot below
    if (!wasEmpty) audio.pause(); // with no piece, the "paused" event this fires changes nothing
    set({ status: "empty", document: null, currentWord: null, currentSentence: null, error: null });
  }

  function clearError(): void {
    if (!disposed && state.error !== null) set({ error: null });
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    loadId++;
    release();
    finish();
    unsubscribe();
    audio.pause();
    listeners.clear();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load,
    replace,
    play,
    pause,
    stop,
    seekTo,
    previousSentence,
    nextSentence,
    setSpeed,
    unload,
    clearError,
    dispose,
  };
}
