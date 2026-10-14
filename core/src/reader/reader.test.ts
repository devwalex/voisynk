import { describe, expect, it } from "vitest";
import { identitySpeakable } from "../text/speakable/build";
import { buildTimeline } from "../timing/timeline";
import type { Timeline } from "../timing/types";
import { createFakeAudio } from "./fakeAudio";
import { createReader } from "./reader";
import type { ReaderState } from "./types";

/** Prose read as written; word i plays from i to i + 0.5 seconds. */
function timelineOf(text: string, ...words: string[]): Timeline {
  return buildTimeline(identitySpeakable(text), {
    text,
    words: words.map((word, i) => ({ text: word, start: i, end: i + 0.5 })),
  });
}

// Sentences start at words 0, 1 and 3.
const STORY = timelineOf("One. Two three. Four.", "One.", "Two", "three.", "Four.");

/** A Reader with STORY loaded (stopped), plus every snapshot it publishes from then on. */
async function loadedReader(timeline: Timeline = STORY) {
  const audio = createFakeAudio();
  const reader = createReader(audio);
  const loading = reader.load(timeline, "a.wav");
  audio.resolveLoad("a.wav");
  await loading;
  const seen: ReaderState[] = [];
  reader.subscribe((state) => seen.push(state));
  return { audio, reader, seen };
}

/** Let promise callbacks (such as a rejected play) run. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("a new Reader", () => {
  it("starts empty", () => {
    const reader = createReader(createFakeAudio());
    expect(reader.getState()).toEqual({
      status: "empty",
      timeline: null,
      currentWord: -1,
      currentSentence: -1,
      speed: 1,
      error: null,
    });
    expect(Object.isFrozen(reader.getState())).toBe(true);
    expect(reader.currentTime()).toBe(0);
  });

  it("ignores playback commands while empty", () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    reader.play();
    reader.pause();
    reader.stop();
    reader.seekToWord(0);
    reader.previousSentence();
    reader.nextSentence();
    expect(audio.calls).toEqual([]);
    expect(reader.getState().status).toBe("empty");
  });
});

describe("load", () => {
  it("goes from loading to stopped and applies the speed", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const seen: ReaderState[] = [];
    reader.subscribe((state) => seen.push(state));
    const loading = reader.load(STORY, "a.wav");
    expect(reader.getState()).toMatchObject({ status: "loading", timeline: STORY });
    audio.resolveLoad("a.wav");
    await loading;
    expect(seen.map((s) => s.status)).toEqual(["loading", "stopped"]);
    expect(audio.calls).toEqual(["load a.wav", "rate 1"]);
  });

  it("ignores commands while loading", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    void reader.load(STORY, "a.wav");
    reader.play();
    reader.seekToWord(1);
    expect(audio.calls).toEqual(["load a.wav"]);
  });

  it("ends up empty with an error when the audio fails to load", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const loading = reader.load(STORY, "a.wav");
    audio.rejectLoad("a.wav", "Could not load audio: a.wav");
    await loading;
    expect(reader.getState()).toMatchObject({
      status: "empty",
      timeline: null,
      error: "Could not load audio: a.wav",
    });
  });

  it("lets the newest load win when an older one finishes last", async () => {
    const other = timelineOf("Other.", "Other.");
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const first = reader.load(STORY, "a.wav");
    const second = reader.load(other, "b.wav");
    audio.resolveLoad("b.wav");
    await second;
    audio.resolveLoad("a.wav");
    await first;
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: other });
  });

  it("stays loading when an older load finishes first", async () => {
    const other = timelineOf("Other.", "Other.");
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const first = reader.load(STORY, "a.wav");
    void reader.load(other, "b.wav");
    audio.resolveLoad("a.wav");
    await first;
    expect(reader.getState()).toMatchObject({ status: "loading", timeline: other });
  });

  it("ignores a failure of an older load", async () => {
    const other = timelineOf("Other.", "Other.");
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const first = reader.load(STORY, "a.wav");
    const second = reader.load(other, "b.wav");
    audio.rejectLoad("a.wav", "gone");
    audio.resolveLoad("b.wav");
    await Promise.all([first, second]);
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: other, error: null });
  });
});

describe("playing", () => {
  it("follows the audio's playing and paused events", async () => {
    const { reader, seen } = await loadedReader();
    reader.play();
    reader.pause();
    expect(seen.map((s) => s.status)).toEqual(["playing", "paused"]);
  });

  it("moves the current word and sentence on ticks, notifying only on change", async () => {
    const { audio, reader, seen } = await loadedReader();
    reader.play();
    audio.advance(0.2); // word 0
    audio.advance(0.2); // still word 0: no new snapshot
    audio.advance(0.7); // t = 1.1: word 1, sentence 1
    expect(seen.map((s) => [s.status, s.currentWord, s.currentSentence])).toEqual([
      ["playing", -1, -1],
      ["playing", 0, 0],
      ["playing", 1, 1],
    ]);
    expect(reader.currentTime()).toBeCloseTo(1.1);
  });

  it("ignores ticks unless playing", async () => {
    const { audio, reader } = await loadedReader();
    audio.seek(2.2); // the audio moved, but the Reader isn't playing (e.g. an adapter still ticking after a load)
    audio.emit({ type: "tick" });
    expect(reader.getState().currentWord).toBe(-1);
  });

  it("records a failed play as an error and keeps the status", async () => {
    const { audio, reader } = await loadedReader();
    audio.failNextPlay = new Error("NotAllowedError: autoplay blocked");
    reader.play();
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", error: "NotAllowedError: autoplay blocked" });
    reader.play();
    expect(reader.getState()).toMatchObject({ status: "playing", error: null });
  });

  it("follows a pause that came from outside, such as an OS media key", async () => {
    const { audio, reader } = await loadedReader();
    reader.play();
    audio.emit({ type: "paused" });
    expect(reader.getState().status).toBe("paused");
  });

  it("records a playback error and pauses", async () => {
    const { audio, reader } = await loadedReader();
    reader.play();
    audio.emit({ type: "error", message: "decode failed" });
    expect(reader.getState()).toMatchObject({ status: "paused", error: "decode failed" });
  });
});

describe("stop and end", () => {
  it("stops: rewinds, clears the word and stays stopped after the paused event", async () => {
    const { audio, reader, seen } = await loadedReader();
    reader.play();
    audio.advance(1.2);
    reader.stop();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: -1, currentSentence: -1 });
    expect(seen.map((s) => s.status)).toEqual(["playing", "playing", "stopped"]);
    expect(audio.calls.slice(-2)).toEqual(["pause", "seek 0"]);
  });

  it("keeps the last word when the audio ends, and starts over on play", async () => {
    const { audio, reader } = await loadedReader();
    reader.play();
    audio.advance(3.2);
    audio.end();
    expect(reader.getState()).toMatchObject({ status: "ended", currentWord: 3, currentSentence: 2 });
    reader.play();
    expect(audio.calls.slice(-2)).toEqual(["seek 0", "play"]);
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: -1, currentSentence: -1 });
  });
});

describe("seeking", () => {
  it("jumps to a word and highlights it while paused", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(2);
    expect(audio.calls.at(-1)).toBe("seek 2");
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: 2, currentSentence: 1 });
  });

  it("ignores a word that doesn't exist", async () => {
    const { audio, reader } = await loadedReader();
    const before = audio.calls.length;
    reader.seekToWord(4);
    reader.seekToWord(-1);
    expect(audio.calls.length).toBe(before);
  });

  it("skips to the next sentence, and not past the last one", async () => {
    const { audio, reader } = await loadedReader();
    reader.nextSentence(); // t = 0 → word 1
    expect(reader.getState().currentWord).toBe(1);
    reader.nextSentence(); // t = 1 → word 3
    expect(reader.getState().currentWord).toBe(3);
    const before = audio.calls.length;
    reader.nextSentence(); // last sentence: nothing
    expect(audio.calls.length).toBe(before);
  });

  it("goes back a sentence near a sentence start, and restarts the sentence later on", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(3); // t = 3: the start of the last sentence
    reader.previousSentence();
    expect(reader.getState().currentWord).toBe(1);
    reader.play();
    audio.advance(1.5); // t = 2.5: 1.5s into the sentence that starts at word 1
    reader.previousSentence();
    expect(reader.getState().currentWord).toBe(1);
    expect(audio.currentTime()).toBe(1);
  });
});

describe("speed", () => {
  it("sets the audio rate and keeps it across loads", async () => {
    const { audio, reader } = await loadedReader();
    reader.setSpeed(1.5);
    expect(reader.getState().speed).toBe(1.5);
    const loading = reader.load(STORY, "b.wav");
    audio.resolveLoad("b.wav");
    await loading;
    expect(audio.calls.slice(-3)).toEqual(["rate 1.5", "load b.wav", "rate 1.5"]);
    expect(reader.getState().speed).toBe(1.5);
  });

  it("rejects a speed that isn't a number above 0", async () => {
    const { reader } = await loadedReader();
    for (const rate of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => reader.setSpeed(rate)).toThrow(RangeError);
    }
    expect(reader.getState().speed).toBe(1);
  });
});

describe("replace", () => {
  // The same text as STORY, but every word is 0.5s later (a slower voice).
  const SLOWER = buildTimeline(identitySpeakable("One. Two three. Four."), {
    text: "One. Two three. Four.",
    words: ["One.", "Two", "three.", "Four."].map((text, i) => ({ text, start: i + 0.5, end: i + 1 })),
  });

  async function replaced(reader: ReturnType<typeof createReader>, audio: ReturnType<typeof createFakeAudio>) {
    const replacing = reader.replace(SLOWER, "b.wav");
    audio.resolveLoad("b.wav");
    await replacing;
  }

  it("keeps the place while paused", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(2);
    await replaced(reader, audio);
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: SLOWER, currentWord: 2 });
    expect(audio.currentTime()).toBe(2.5);
  });

  it("keeps the place and keeps playing", async () => {
    const { audio, reader } = await loadedReader();
    reader.play();
    audio.advance(1.2); // word 1
    await replaced(reader, audio);
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: 1 });
    expect(audio.currentTime()).toBe(1.5);
  });

  it("starts from the beginning, still playing, when no word was reached yet", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const late = buildTimeline(identitySpeakable("Hi there."), {
      text: "Hi there.",
      words: [
        { text: "Hi", start: 1, end: 1.5 },
        { text: "there.", start: 2, end: 2.5 },
      ],
    });
    const loading = reader.load(late, "a.wav");
    audio.resolveLoad("a.wav");
    await loading;
    reader.play();
    audio.advance(0.5); // before the first word
    const replacing = reader.replace(late, "b.wav");
    audio.resolveLoad("b.wav");
    await replacing;
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: -1 });
    expect(audio.currentTime()).toBe(0);
  });

  it("returns to the original place after two quick replaces", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(2);
    const first = reader.replace(STORY, "b.wav");
    const second = reader.replace(SLOWER, "c.wav");
    audio.resolveLoad("b.wav");
    audio.resolveLoad("c.wav");
    await Promise.all([first, second]);
    expect(reader.getState()).toMatchObject({ timeline: SLOWER, currentWord: 2 });
    expect(audio.currentTime()).toBe(2.5);
  });

  it("acts like load when nothing is loaded", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const replacing = reader.replace(STORY, "a.wav");
    audio.resolveLoad("a.wav");
    await replacing;
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: STORY, currentWord: -1 });
  });

  it("acts like load while an ordinary load is still in progress", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    void reader.load(STORY, "a.wav");
    const replacing = reader.replace(SLOWER, "b.wav");
    audio.resolveLoad("b.wav");
    await replacing;
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: SLOWER, currentWord: -1 });
  });

  it("stays at the beginning when the new timeline can't place the old word", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(3);
    const short = timelineOf("One.", "One."); // offset 16 is past its last word
    const replacing = reader.replace(short, "b.wav");
    audio.resolveLoad("b.wav");
    await replacing;
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: short, currentWord: -1 });
  });

  it("ends up empty with an error when the new audio fails, and forgets the old place", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(2);
    const failing = reader.replace(SLOWER, "b.wav");
    audio.rejectLoad("b.wav", "Could not load audio: b.wav");
    await failing;
    expect(reader.getState()).toMatchObject({ status: "empty", error: "Could not load audio: b.wav" });
    const replacing = reader.replace(STORY, "c.wav"); // nothing loaded now: acts like load
    audio.resolveLoad("c.wav");
    await replacing;
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: -1 });
  });

  it("is overridden by a later ordinary load", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(2);
    const replacing = reader.replace(SLOWER, "b.wav");
    const loading = reader.load(STORY, "c.wav");
    audio.resolveLoad("b.wav");
    audio.resolveLoad("c.wav");
    await Promise.all([replacing, loading]);
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: STORY, currentWord: -1 });
  });
});

describe("subscribe and dispose", () => {
  it("doesn't call a new listener until something changes, and unsubscribes", async () => {
    const { reader } = await loadedReader();
    const calls: ReaderState[] = [];
    const unsubscribe = reader.subscribe((state) => calls.push(state));
    expect(calls).toEqual([]);
    reader.seekToWord(1);
    unsubscribe();
    reader.seekToWord(2);
    expect(calls.map((s) => s.currentWord)).toEqual([1]);
  });

  it("publishes frozen snapshots", async () => {
    const { reader, seen } = await loadedReader();
    reader.seekToWord(1);
    expect(Object.isFrozen(seen[0])).toBe(true);
  });

  it("ignores pending loads, events and commands after dispose", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const seen: ReaderState[] = [];
    reader.subscribe((state) => seen.push(state));
    const loading = reader.load(STORY, "a.wav");
    reader.dispose();
    audio.resolveLoad("a.wav");
    await loading;
    audio.emit({ type: "playing" });
    reader.play();
    reader.setSpeed(2);
    expect(reader.getState().status).toBe("loading");
    expect(seen.map((s) => s.status)).toEqual(["loading"]);
    expect(audio.calls).toEqual(["load a.wav", "pause"]);
  });
});
