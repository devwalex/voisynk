import type { AudioEvent, AudioPort, SpeechEngine } from "@voisynk/core";
import { describe, expect, it } from "vitest";
import {
  CACHE_CLEAR_FAILED,
  CACHE_READ_FAILED,
  PLAY_FAILED,
  plainAudio,
  plainCache,
  plainEngine,
  SPEECH_FAILED,
  VOICES_FAILED,
} from "./plain";
import type { ProblemKind } from "../tauri";
import { UNREACHABLE } from "./statusLine";

/** A log that keeps what it's given: each failure's kind (which a report groups it by), what was shown, and its detail. */
function log() {
  const lines: [ProblemKind, string, string][] = [];
  return { lines, note: (kind: ProblemKind, shown: string, detail: string) => void lines.push([kind, shown, detail]) };
}

const failing = (text: string) => () => Promise.reject(new Error(text));

describe("plainEngine", () => {
  it("says a failed request in plain words and logs the engine's own, as a problem that may be reported", async () => {
    const { lines, note } = log();
    const engine = plainEngine(
      {
        voices: failing("The speech engine at http://127.0.0.1:61234/api gave an unexpected answer to /voices."),
        synthesize: failing("Speech engine error: RuntimeError: MPS backend out of memory"),
      },
      note,
    );
    await expect(engine.voices()).rejects.toThrow(VOICES_FAILED);
    await expect(engine.synthesize({ text: "Hi", voice: "af_heart" })).rejects.toThrow(SPEECH_FAILED);
    expect(lines).toEqual([
      ["voices", VOICES_FAILED, "Couldn't get the voices: The speech engine at http://127.0.0.1:61234/api gave an unexpected answer to /voices."],
      [
        "engine-read",
        SPEECH_FAILED,
        "The speech engine couldn't read a piece of text: Speech engine error: RuntimeError: MPS backend out of memory",
      ],
    ]);
  });

  it("keeps the words for an engine that isn't answering, which offer a restart", async () => {
    const { lines, note } = log();
    const engine = plainEngine({ voices: failing(UNREACHABLE), synthesize: failing(UNREACHABLE) }, note, [UNREACHABLE]);
    await expect(engine.voices()).rejects.toThrow(UNREACHABLE);
    await expect(engine.synthesize({ text: "Hi", voice: "af_heart" })).rejects.toThrow(UNREACHABLE);
    expect(lines).toEqual([]);
  });

  it("passes an answer through", async () => {
    const speech = { timing: { text: "Hi", words: [] }, audio: "/api/audio/x.wav" };
    const engine: SpeechEngine = plainEngine({ voices: async () => ["af_heart"], synthesize: async () => speech }, log().note);
    expect(await engine.voices()).toEqual(["af_heart"]);
    expect(await engine.synthesize({ text: "Hi", voice: "af_heart" })).toBe(speech);
  });
});

/** An AudioPort whose load and play fail with `failure`, and whose listeners `emit` reaches. */
function brokenAudio(failure: unknown) {
  const listeners: ((event: AudioEvent) => void)[] = [];
  const audio: AudioPort = {
    load: () => Promise.reject(failure),
    preload: () => {},
    play: () => Promise.reject(failure),
    pause: () => {},
    seek: () => {},
    currentTime: () => 4.5,
    setRate: () => {},
    onEvent: (listener) => {
      listeners.push(listener);
      return () => {};
    },
  };
  return { audio, emit: (event: AudioEvent) => listeners.forEach((listener) => listener(event)) };
}

describe("plainAudio", () => {
  it("says audio that couldn't load, play or go on playing in plain words, and logs the element's own", async () => {
    const { lines, note } = log();
    const { audio, emit } = brokenAudio(new Error("Could not load audio: http://127.0.0.1:61234/api/audio/x.wav (MEDIA_ERR_SRC_NOT_SUPPORTED)"));
    const plain = plainAudio(audio, note);
    await expect(plain.load("x")).rejects.toThrow(PLAY_FAILED);
    await expect(plain.play()).rejects.toThrow(PLAY_FAILED);
    const heard: AudioEvent[] = [];
    plain.onEvent((event) => heard.push(event));
    emit({ type: "error", message: "Could not play audio: http://127.0.0.1:61234/api/audio/x.wav (MEDIA_ERR_DECODE)" });
    emit({ type: "playing" });
    expect(heard).toEqual([{ type: "error", message: PLAY_FAILED }, { type: "playing" }]);
    expect(lines).toEqual([
      ["audio-play", PLAY_FAILED, "Couldn't load the speech: Could not load audio: http://127.0.0.1:61234/api/audio/x.wav (MEDIA_ERR_SRC_NOT_SUPPORTED)"],
      ["audio-play", PLAY_FAILED, "Couldn't play the speech: Could not load audio: http://127.0.0.1:61234/api/audio/x.wav (MEDIA_ERR_SRC_NOT_SUPPORTED)"],
      ["audio-play", PLAY_FAILED, "Couldn't play the speech: Could not play audio: http://127.0.0.1:61234/api/audio/x.wav (MEDIA_ERR_DECODE)"],
    ]);
    expect(plain.currentTime()).toBe(4.5);
  });

  it("leaves a load that a newer one replaced as it is: the Reader expects that", async () => {
    const { lines, note } = log();
    const replaced = new DOMException("A newer load started.", "AbortError");
    await expect(plainAudio(brokenAudio(replaced).audio, note).load("x")).rejects.toBe(replaced);
    expect(lines).toEqual([]);
  });
});

describe("plainCache", () => {
  it("says a cache that couldn't be read or cleared in plain words, and logs the engine's own", async () => {
    const { lines, note } = log();
    const cache = plainCache({ stats: failing("Couldn't read the speech cache: [Errno 13] Permission denied"), clear: failing("HTTP 500") }, note, [
      "The speech engine isn't answering. Restart it above.",
    ]);
    await expect(cache.stats()).rejects.toThrow(CACHE_READ_FAILED);
    await expect(cache.clear()).rejects.toThrow(CACHE_CLEAR_FAILED);
    expect(lines).toEqual([
      ["cache-read", CACHE_READ_FAILED, "Couldn't read the speech cache: Couldn't read the speech cache: [Errno 13] Permission denied"],
      ["cache-clear", CACHE_CLEAR_FAILED, "Couldn't clear the speech cache: HTTP 500"],
    ]);
    const down = plainCache({ stats: failing("The speech engine isn't answering. Restart it above."), clear: failing("x") }, note, [
      "The speech engine isn't answering. Restart it above.",
    ]);
    await expect(down.stats()).rejects.toThrow("The speech engine isn't answering. Restart it above.");
  });
});
