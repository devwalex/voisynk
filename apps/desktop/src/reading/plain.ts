// The speech engine, its audio and its cache as the windows use them: a failure says what happened in plain words,
// and its own words (the engine's, the audio element's: addresses, error codes, Python's exceptions) go to the log.
import type { CacheCleared, CacheStats } from "@voisynk/browser";
import type { AudioPort, SpeechEngine } from "@voisynk/core";

export const SPEECH_FAILED = "The speech engine couldn't read this. Try again.";
export const VOICES_FAILED = "Couldn't get the voices. Try again.";
export const PLAY_FAILED = "Couldn't play the speech. Try again.";
export const CACHE_READ_FAILED = "Couldn't read the speech cache. Try again.";
export const CACHE_CLEAR_FAILED = "Couldn't clear the speech cache. Try again.";

/** Where a failure's own words go: the engine log. */
export type Log = (detail: string) => void;

/** An error's own words. */
function said(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * `work`, failing with `shown` in place of its own words, which go to `log` after `what`. A load a newer one
 * replaced (an AbortError) and the messages in `keep` (plain already, like an engine that isn't answering) pass
 * through as they are.
 */
async function plainly<T>(work: () => Promise<T>, shown: string, what: string, log: Log, keep: string[]): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    if (keep.includes(said(err))) throw err;
    log(`${what}: ${said(err)}`);
    throw new Error(shown, { cause: err });
  }
}

/** `engine`, its failures in plain words. `keep`: messages already plain, passed through. */
export function plainEngine(engine: SpeechEngine, log: Log, keep: string[] = []): SpeechEngine {
  return {
    voices: () => plainly(() => engine.voices(), VOICES_FAILED, "Couldn't get the voices", log, keep),
    synthesize: (request) =>
      plainly(() => engine.synthesize(request), SPEECH_FAILED, "The speech engine couldn't read a piece of text", log, keep),
  };
}

/** `audio`, its failures in plain words. */
export function plainAudio(audio: AudioPort, log: Log): AudioPort {
  return {
    load: (source) => plainly(() => audio.load(source), PLAY_FAILED, "Couldn't load the speech", log, []),
    preload: (source) => audio.preload(source),
    play: () => plainly(() => audio.play(), PLAY_FAILED, "Couldn't play the speech", log, []),
    pause: () => audio.pause(),
    seek: (seconds) => audio.seek(seconds),
    currentTime: () => audio.currentTime(),
    setRate: (rate) => audio.setRate(rate),
    onEvent: (listener) =>
      audio.onEvent((event) => {
        if (event.type !== "error") return listener(event);
        log(`Couldn't play the speech: ${event.message}`);
        listener({ type: "error", message: PLAY_FAILED });
      }),
  };
}

/** What Settings asks of the speech cache (createHttpCache's). */
interface Cache {
  stats(): Promise<CacheStats>;
  clear(): Promise<CacheCleared>;
}

/** `cache`, its failures in plain words. `keep`: messages already plain, passed through. */
export function plainCache(cache: Cache, log: Log, keep: string[] = []): Cache {
  return {
    stats: () => plainly(() => cache.stats(), CACHE_READ_FAILED, "Couldn't read the speech cache", log, keep),
    clear: () => plainly(() => cache.clear(), CACHE_CLEAR_FAILED, "Couldn't clear the speech cache", log, keep),
  };
}
