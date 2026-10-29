import type { AudioEvent, AudioPort } from "@voisynk/core";

/**
 * An AudioPort around an <audio> element. Ticks come from requestAnimationFrame while playing, so they
 * pause in hidden tabs; that only delays the highlight, which catches up on the next frame.
 */
export function createHtmlAudio(el: HTMLAudioElement): AudioPort {
  // load() waits for metadata, which preload="none" would never fetch.
  el.preload = "auto";
  const listeners = new Set<(event: AudioEvent) => void>();
  const emit = (event: AudioEvent) => {
    for (const listener of [...listeners]) listener(event);
  };
  let frame = 0;
  /** True once the current source has loaded, so a later element error is a playback failure. */
  let loaded = false;
  /** Settles the in-flight load, if any, when a newer load replaces it. */
  let cancelLoad: (() => void) | null = null;
  /** Fetches the audio a preload() named, so its load() comes from the browser cache (the engine's audio never changes). */
  let warm: HTMLAudioElement | null = null;

  const tick = () => {
    // Schedule first, so a listener that pauses or loads during this tick cancels the right frame.
    frame = requestAnimationFrame(tick);
    emit({ type: "tick" });
  };
  const stopTicking = () => cancelAnimationFrame(frame);
  /** The element's own description of its current error, if any. */
  const detail = () => (el.error?.message ? ` (${el.error.message})` : "");
  el.addEventListener("play", () => {
    stopTicking();
    frame = requestAnimationFrame(tick);
    emit({ type: "playing" });
  });
  el.addEventListener("pause", () => {
    stopTicking();
    emit({ type: "paused" });
  });
  el.addEventListener("ended", () => {
    stopTicking();
    emit({ type: "ended" });
  });
  el.addEventListener("error", () => {
    if (!loaded) return;
    // A playback error leaves the element unpaused; pause it so ticks stop and a later play() starts it again.
    stopTicking();
    el.pause();
    emit({ type: "error", message: `Could not play audio: ${el.src}${detail()}` });
  });

  return {
    load(source) {
      cancelLoad?.();
      loaded = false;
      // Stop ticking now: setting src drops the "pause" event that el.pause() queues.
      stopTicking();
      el.pause();
      return new Promise<void>((resolve, reject) => {
        const done = () => {
          el.removeEventListener("loadedmetadata", onReady);
          el.removeEventListener("error", onError);
          cancelLoad = null;
        };
        const onReady = () => {
          done();
          loaded = true;
          // Whatever was preloaded is in the cache, or not needed: let the hidden element go.
          warm?.removeAttribute("src");
          warm?.load();
          resolve();
        };
        const onError = () => {
          done();
          reject(new Error(`Could not load audio: ${source}${detail()}`));
        };
        cancelLoad = () => {
          done();
          reject(new DOMException("A newer load started.", "AbortError"));
        };
        el.addEventListener("loadedmetadata", onReady);
        el.addEventListener("error", onError);
        el.src = source;
      });
    },
    preload(source) {
      if (!warm) {
        warm = new Audio();
        warm.preload = "auto";
      }
      warm.src = source;
    },
    play() {
      return el.play().catch((err: unknown) => {
        // A pause or a new load before play() settles aborts it; that's expected, not a failure.
        if (err instanceof DOMException && err.name === "AbortError") return;
        throw err;
      });
    },
    pause() {
      stopTicking();
      el.pause();
    },
    seek(seconds) {
      // WebKit can play an element that has played to its end from the start after a seek, while its time stays at
      // the target (seen after it sat ended for a while). Loading the source again (from the cache) avoids it; the time
      // set right after is where it starts.
      if (el.ended) el.src = el.src;
      el.currentTime = seconds;
    },
    currentTime: () => el.currentTime,
    setRate(rate) {
      el.defaultPlaybackRate = rate;
      el.playbackRate = rate;
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
