import {
  nextSentence as nextSentenceStart,
  previousSentence as previousSentenceStart,
  sentenceAt,
  wordAt,
  wordAtSpokenOffset,
} from "../timing/timeline";
import type { Timeline } from "../timing/types";
import type { AudioEvent, AudioPort, AudioSource, Reader, ReaderState } from "./types";

const INITIAL: ReaderState = Object.freeze({
  status: "empty",
  timeline: null,
  currentWord: -1,
  currentSentence: -1,
  speed: 1,
  error: null,
});

/** Where `replace` returns to once the new speech has loaded. */
interface ResumePoint {
  /** Speakable offset of the word to return to, or null to start from the beginning. */
  offset: number | null;
  playing: boolean;
}

type LoadResult = "loaded" | "failed" | "stale";

function message(err: unknown): string {
  return err instanceof Error ? err.message || err.name : String(err);
}

export function createReader(audio: AudioPort): Reader {
  let state = INITIAL;
  const listeners = new Set<(state: ReaderState) => void>();
  /** Bumped by every load, replace, unload and dispose; a load whose id is no longer current is stale. */
  let loadId = 0;
  /** Set while a `replace` is loading, so a second quick replace returns to the first one's place. */
  let pendingResume: ResumePoint | null = null;
  let disposed = false;

  function set(changes: Partial<ReaderState>): void {
    const next = { ...state, ...changes };
    const keys = Object.keys(next) as (keyof ReaderState)[];
    if (keys.every((key) => next[key] === state[key])) return;
    state = Object.freeze(next);
    // Pass the live `state`: if a listener changes the Reader, every listener's last call still sees the latest one.
    for (const listener of [...listeners]) {
      if (listeners.has(listener)) listener(state); // skip one unsubscribed (or disposed) during this notification
    }
  }

  /** The loaded timeline while its audio can be controlled; null when empty, loading or disposed. */
  function controllable(): Timeline | null {
    if (disposed || state.status === "empty" || state.status === "loading") return null;
    return state.timeline;
  }

  function moveTo(timeline: Timeline, word: number): void {
    set({ currentWord: word, currentSentence: sentenceAt(timeline, word) });
  }

  function onEvent(event: AudioEvent): void {
    switch (event.type) {
      case "playing":
        if (controllable()) set({ status: "playing" });
        break;
      case "paused":
        if (state.status === "playing") set({ status: "paused" });
        break;
      case "ended":
        if (controllable()) set({ status: "ended" });
        break;
      case "tick": {
        // Only while playing: an adapter may still tick briefly after a load or pause.
        const timeline = state.status === "playing" ? state.timeline : null;
        if (timeline) moveTo(timeline, wordAt(timeline, audio.currentTime()));
        break;
      }
      case "error":
        if (state.status === "empty") break; // nothing is loaded: the error belongs to audio that is gone
        set({ error: event.message, status: state.status === "playing" ? "paused" : state.status });
        break;
    }
  }
  const unsubscribe = audio.onEvent(onEvent);

  async function loadAudio(timeline: Timeline, source: AudioSource): Promise<LoadResult> {
    const id = ++loadId;
    set({ status: "loading", timeline, currentWord: -1, currentSentence: -1, error: null });
    if (id !== loadId) return "stale"; // a listener started something newer during that notification
    try {
      await audio.load(source);
    } catch (err) {
      if (id !== loadId) return "stale";
      set({ status: "empty", timeline: null, error: message(err) });
      return "failed";
    }
    if (id !== loadId) return "stale";
    audio.setRate(state.speed);
    set({ status: "stopped" });
    // A listener may have started a newer load during that notification.
    return id === loadId ? "loaded" : "stale";
  }

  /** The place to return to after `replace`: the last placed word at or before the playhead. */
  function resumePoint(timeline: Timeline): ResumePoint {
    const playing = state.status === "playing";
    for (let i = wordAt(timeline, audio.currentTime()); i >= 0; i--) {
      const { spoken } = timeline.words[i];
      if (spoken) return { offset: spoken.start, playing };
    }
    return { offset: null, playing };
  }

  async function load(timeline: Timeline, source: AudioSource): Promise<void> {
    if (disposed) return;
    pendingResume = null;
    await loadAudio(timeline, source);
  }

  async function replace(timeline: Timeline, source: AudioSource): Promise<void> {
    if (disposed) return;
    let resume = pendingResume;
    if (!resume) {
      const current = controllable();
      // Nothing playable yet (empty, or an ordinary load in progress): there is no place to keep.
      if (!current) return load(timeline, source);
      resume = resumePoint(current);
    }
    pendingResume = resume;
    const result = await loadAudio(timeline, source);
    if (result === "stale") return;
    pendingResume = null;
    if (result === "failed") return;
    if (resume.offset !== null) {
      const index = wordAtSpokenOffset(timeline, resume.offset);
      if (index >= 0) seekToWord(index);
    }
    if (resume.playing) play();
  }

  function play(): void {
    if (!controllable()) {
      // During a replace: play once the new speech is ready.
      if (pendingResume) pendingResume.playing = true;
      return;
    }
    if (state.status === "ended") {
      audio.seek(0);
      set({ currentWord: -1, currentSentence: -1, error: null });
    } else {
      set({ error: null });
    }
    const id = loadId;
    audio.play().catch((err: unknown) => {
      // A failure that arrives after a newer load (or dispose) belongs to audio that is gone.
      if (id === loadId) set({ error: message(err) });
    });
  }

  function pause(): void {
    if (controllable()) audio.pause();
    else if (pendingResume) pendingResume.playing = false; // during a replace: start the new speech paused
  }

  function stop(): void {
    if (!controllable()) {
      // During a replace: start the new speech stopped, at the beginning.
      if (pendingResume) {
        pendingResume.offset = null;
        pendingResume.playing = false;
      }
      return;
    }
    // Set "stopped" first so the "paused" event that follows doesn't overwrite it.
    set({ status: "stopped", currentWord: -1, currentSentence: -1 });
    audio.pause();
    audio.seek(0);
  }

  function seekToWord(index: number): void {
    const timeline = controllable();
    const word = timeline?.words[index];
    if (!timeline || !word) return;
    audio.seek(word.start);
    const at = wordAt(timeline, word.start);
    // Unless playing, the audio is now paused at the word: "stopped" means at the beginning, and leaving
    // "ended" here makes a later play() continue from the seek instead of starting over.
    set({
      status: state.status === "playing" ? "playing" : "paused",
      currentWord: at,
      currentSentence: sentenceAt(timeline, at),
    });
  }

  function previousSentence(): void {
    const timeline = controllable();
    if (timeline) seekToWord(previousSentenceStart(timeline, audio.currentTime()));
  }

  function nextSentence(): void {
    const timeline = controllable();
    if (!timeline) return;
    const next = nextSentenceStart(timeline, audio.currentTime());
    if (next !== null) seekToWord(next);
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
    loadId++; // a pending load or replace is now stale
    pendingResume = null;
    // Set "empty" first, so the "paused" event that follows changes nothing.
    set({ status: "empty", timeline: null, currentWord: -1, currentSentence: -1, error: null });
    if (!wasEmpty) audio.pause();
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    loadId++;
    pendingResume = null;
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
    currentTime: () => (state.status === "empty" ? 0 : audio.currentTime()),
    load,
    replace,
    play,
    pause,
    stop,
    seekToWord,
    previousSentence,
    nextSentence,
    setSpeed,
    unload,
    dispose,
  };
}
