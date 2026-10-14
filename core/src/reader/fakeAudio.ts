import type { AudioEvent, AudioPort, AudioSource } from "./types";

/** An in-memory AudioPort for tests. Time moves only on `advance`; loads settle only when the test says so. */
export interface FakeAudio extends AudioPort {
  /** Every call made to the port, in order, e.g. "load a.wav", "play", "seek 1.5", "rate 2". */
  readonly calls: string[];
  /** Whether audio is currently playing. */
  readonly playing: boolean;
  /** When set, the next play() rejects with this error (and is then cleared). */
  failNextPlay: Error | null;
  /** Move time forward; fires "tick" while playing. */
  advance(seconds: number): void;
  /** Resolve the pending load of `source`. */
  resolveLoad(source: AudioSource): void;
  /** Reject the pending load of `source` with an Error carrying `message`. */
  rejectLoad(source: AudioSource, message: string): void;
  /** Reach the end of the audio: stop playing and fire "ended". */
  end(): void;
  /** Fire any event, as the platform would (e.g. an OS media key pausing playback). */
  emit(event: AudioEvent): void;
}

export function createFakeAudio(): FakeAudio {
  const listeners = new Set<(event: AudioEvent) => void>();
  const pending = new Map<AudioSource, { resolve(): void; reject(err: Error): void }>();
  const calls: string[] = [];
  let playing = false;
  let time = 0;

  const emit = (event: AudioEvent) => {
    for (const listener of [...listeners]) listener(event);
  };
  const stopPlaying = () => {
    if (!playing) return;
    playing = false;
    emit({ type: "paused" });
  };
  const settle = (source: AudioSource) => {
    const load = pending.get(source);
    if (!load) throw new Error(`no pending load of ${source}`);
    pending.delete(source);
    return load;
  };

  return {
    calls,
    get playing() {
      return playing;
    },
    failNextPlay: null,
    load(source) {
      calls.push(`load ${source}`);
      stopPlaying();
      time = 0;
      return new Promise<void>((resolve, reject) => pending.set(source, { resolve, reject }));
    },
    play() {
      calls.push("play");
      const failure = this.failNextPlay;
      if (failure) {
        this.failNextPlay = null;
        return Promise.reject(failure);
      }
      if (!playing) {
        playing = true;
        emit({ type: "playing" });
      }
      return Promise.resolve();
    },
    pause() {
      calls.push("pause");
      stopPlaying();
    },
    seek(seconds) {
      calls.push(`seek ${seconds}`);
      time = seconds;
    },
    currentTime: () => time,
    setRate(rate) {
      calls.push(`rate ${rate}`);
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    advance(seconds) {
      time += seconds;
      if (playing) emit({ type: "tick" });
    },
    resolveLoad: (source) => settle(source).resolve(),
    rejectLoad: (source, message) => settle(source).reject(new Error(message)),
    end() {
      playing = false;
      emit({ type: "ended" });
    },
    emit,
  };
}
