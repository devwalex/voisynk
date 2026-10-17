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
  /** Resolve the oldest pending load of `source`. */
  resolveLoad(source: AudioSource): void;
  /** Reject the oldest pending load of `source` with an Error carrying `message`. */
  rejectLoad(source: AudioSource, message: string): void;
  /** Reach the end of the audio the way Chrome does: "paused" (if playing), then "ended". */
  end(): void;
  /** Fire any event, as the platform would (e.g. an OS media key pausing playback). Keeps `playing` in step. */
  emit(event: AudioEvent): void;
}

export function createFakeAudio(): FakeAudio {
  const listeners = new Set<(event: AudioEvent) => void>();
  /** Loads not yet settled, oldest first. A source may appear more than once. */
  const pending: { source: AudioSource; resolve(): void; reject(err: Error): void }[] = [];
  const calls: string[] = [];
  let playing = false;
  let time = 0;
  let failNextPlay: Error | null = null;

  const emit = (event: AudioEvent) => {
    for (const listener of [...listeners]) listener(event);
  };
  const stopPlaying = () => {
    if (!playing) return;
    playing = false;
    emit({ type: "paused" });
  };
  const settle = (source: AudioSource) => {
    const index = pending.findIndex((load) => load.source === source);
    if (index < 0) throw new Error(`no pending load of ${source}`);
    return pending.splice(index, 1)[0];
  };

  return {
    calls,
    get playing() {
      return playing;
    },
    get failNextPlay() {
      return failNextPlay;
    },
    set failNextPlay(error) {
      failNextPlay = error;
    },
    load(source) {
      calls.push(`load ${source}`);
      stopPlaying();
      time = 0;
      return new Promise<void>((resolve, reject) => pending.push({ source, resolve, reject }));
    },
    preload(source) {
      calls.push(`preload ${source}`);
    },
    play() {
      calls.push("play");
      const failure = failNextPlay;
      if (failure) {
        failNextPlay = null;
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
      stopPlaying();
      emit({ type: "ended" });
    },
    emit(event) {
      if (event.type === "playing") playing = true;
      else if (event.type === "paused" || event.type === "ended") playing = false;
      emit(event);
    },
  };
}
