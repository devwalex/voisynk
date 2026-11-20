import { describe, expect, it } from "vitest";
import { createFakeAudio } from "./fakeAudio";
import { createFakeDocument } from "./fakeDocument";
import { createReader } from "./reader";
import type { Reader, ReaderState } from "./types";

// Three pieces. Each word lasts 0.8 s, one per second from 0 in its piece's audio.
//   p0 [0, 16):  "One." "Two" "three."   sentences: One. | Two three.
//   p1 [16, 32): "Four." "Five" "six."   sentences: Four. | Five six.
//   p2 [32, 38): "Seven."
const TEXTS = ["One. Two three. ", "Four. Five six. ", "Seven."];
const at = (word: string) => TEXTS.join("").indexOf(word);

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const word = (reader: Reader) => reader.getState().currentWord?.text ?? null;
const status = (reader: Reader) => reader.getState().status;

function setup(name = "p") {
  const audio = createFakeAudio();
  const reader = createReader(audio);
  const document = createFakeDocument(TEXTS, name);
  const states: ReaderState[] = [];
  reader.subscribe((state) => states.push(state));
  /** The port calls made since the last time this was called. */
  const calls = () => audio.calls.splice(0);
  return { audio, reader, document, states, calls };
}

/** A Reader with the first piece made and loaded: "stopped" at the beginning. */
async function loaded(name = "p") {
  const t = setup(name);
  t.document.make(0);
  const done = t.reader.load(t.document);
  t.audio.resolveLoad(`${name}0.wav`);
  await done;
  t.calls();
  return t;
}

/** Like `loaded`, then playing. */
async function playing(name = "p") {
  const t = await loaded(name);
  t.reader.play();
  t.calls();
  return t;
}

describe("a new Reader", () => {
  it("starts empty", () => {
    const { reader } = setup();
    expect(reader.getState()).toEqual({
      status: "empty",
      document: null,
      currentWord: null,
      currentSentence: null,
      speed: 1,
      error: null,
    });
  });

  it("ignores playback commands while empty", () => {
    const { reader, calls } = setup();
    reader.play();
    reader.pause();
    reader.stop();
    reader.seekTo(0);
    reader.nextSentence();
    reader.previousSentence();
    expect(calls()).toEqual([]);
    expect(status(reader)).toBe("empty");
  });
});

describe("load", () => {
  it("waits for the first piece, then loads its audio and is stopped at the beginning", async () => {
    const { reader, document, audio, calls } = setup();
    const done = reader.load(document);
    expect(reader.getState()).toMatchObject({ status: "loading", document, currentWord: null });
    expect(document.needs).toEqual([0]);
    expect(calls()).not.toContain("play");
    document.make(0);
    expect(calls()).toEqual(["load p0.wav"]);
    audio.resolveLoad("p0.wav");
    await done;
    expect(calls()).toEqual(["rate 1"]);
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null, error: null });
  });

  it("starts at once when the first piece is already made", async () => {
    const { reader, document, audio, calls } = setup();
    document.make(0);
    const done = reader.load(document);
    expect(calls()).toEqual(["load p0.wav"]);
    audio.resolveLoad("p0.wav");
    await done;
    expect(status(reader)).toBe("stopped");
  });

  it("ignores commands while loading", async () => {
    const { reader, document, calls } = setup();
    void reader.load(document);
    calls();
    reader.play();
    reader.seekTo(at("Two"));
    reader.nextSentence();
    expect(calls()).toEqual([]);
    expect(status(reader)).toBe("loading");
  });

  it("preloads the next piece as soon as it's made", async () => {
    const { reader, document, calls } = await loaded();
    document.make(1);
    expect(calls()).toEqual(["preload p1.wav"]);
    document.make(2);
    expect(calls()).toEqual([]); // p2 comes after p1, not after the piece being read
    expect(status(reader)).toBe("stopped");
  });

  it("preloads the next piece again after moving away and back", async () => {
    const { reader, document, audio, calls } = await loaded();
    document.make(1);
    reader.seekTo(at("Five"));
    audio.resolveLoad("p1.wav");
    await flush();
    reader.seekTo(at("Two"));
    audio.resolveLoad("p0.wav");
    await flush();
    expect(calls().filter((c) => c === "preload p1.wav").length).toBe(2);
  });

  it("preloads at once when the next piece is made before the first one loads", async () => {
    const { reader, document, audio, calls } = setup();
    document.make(0);
    document.make(1);
    const done = reader.load(document);
    audio.resolveLoad("p0.wav");
    await done;
    expect(calls()).toEqual(["load p0.wav", "rate 1", "preload p1.wav"]);
  });

  it("makes the first piece again when its audio fails to load, and lands on it", async () => {
    const { reader, document, audio } = setup();
    document.make(0);
    const done = reader.load(document);
    audio.rejectLoad("p0.wav", "Not found");
    await flush();
    expect(document.remakes).toEqual([0]);
    expect(reader.getState()).toMatchObject({ status: "loading", error: null });
    document.make(0);
    audio.resolveLoad("p0.wav");
    await done;
    expect(reader.getState()).toMatchObject({ status: "stopped", document });
  });

  it("ends up empty with an error when the first piece's audio fails again after being made again", async () => {
    const { reader, document, audio } = setup();
    document.make(0);
    const done = reader.load(document);
    audio.rejectLoad("p0.wav", "Not found");
    await flush();
    document.make(0);
    audio.rejectLoad("p0.wav", "Bad audio");
    await done;
    expect(reader.getState()).toMatchObject({ status: "empty", document: null, error: "Bad audio" });
    expect(document.remakes).toEqual([0]);
    expect(document.status()).toBe("cancelled");
  });

  it("ends up empty with the document's error when it fails before the first piece", async () => {
    const { reader, document } = setup();
    const done = reader.load(document);
    document.fail("Speech engine not reachable");
    await done;
    expect(reader.getState()).toMatchObject({ status: "empty", document: null, error: "Speech engine not reachable" });
  });

  it("lets the newest load win, cancels the one it replaces, and settles the older promise", async () => {
    const a = setup("a");
    const b = createFakeDocument(TEXTS, "b");
    a.document.make(0);
    b.make(0);
    let firstDone = false;
    void a.reader.load(a.document).then(() => (firstDone = true));
    const second = a.reader.load(b);
    await flush();
    expect(firstDone).toBe(true);
    expect(a.document.status()).toBe("cancelled");
    a.audio.resolveLoad("a0.wav"); // stale
    await flush();
    expect(status(a.reader)).toBe("loading");
    a.audio.resolveLoad("b0.wav");
    await second;
    expect(a.reader.getState()).toMatchObject({ status: "stopped", document: b });
  });

  it("ignores a failure of an older load", async () => {
    const a = setup("a");
    const b = createFakeDocument(TEXTS, "b");
    a.document.make(0);
    b.make(0);
    void a.reader.load(a.document);
    void a.reader.load(b);
    a.audio.rejectLoad("a0.wav", "Old failure");
    await flush();
    expect(a.reader.getState()).toMatchObject({ status: "loading", error: null });
  });
});

describe("playing", () => {
  it("follows the audio's playing and paused events", async () => {
    const { reader, audio } = await loaded();
    reader.play();
    expect(status(reader)).toBe("playing");
    audio.emit({ type: "paused" }); // e.g. an OS media key
    expect(status(reader)).toBe("paused");
  });

  it("moves the current word and sentence on ticks, notifying only on change", async () => {
    const { reader, audio, states } = await playing();
    states.length = 0;
    audio.advance(0.5);
    expect(word(reader)).toBe("One.");
    expect(reader.getState().currentSentence).toEqual({ spoken: { start: 0, end: 4 }, source: { start: 0, end: 4 } });
    audio.advance(0.2);
    expect(states.length).toBe(1);
    audio.advance(0.5); // "Two": a new sentence
    const sentence = reader.getState().currentSentence;
    expect(sentence).toEqual({ spoken: { start: 5, end: 15 }, source: { start: 5, end: 15 } });
    audio.advance(1); // "three.": same sentence, same object
    expect(word(reader)).toBe("three.");
    expect(reader.getState().currentSentence).toBe(sentence);
  });

  it("ignores ticks unless playing", async () => {
    const { reader, audio } = await loaded();
    audio.advance(1);
    expect(word(reader)).toBeNull();
  });

  it("records a failed play as an error", async () => {
    const { reader, audio } = await loaded();
    audio.failNextPlay = new Error("Autoplay blocked");
    reader.play();
    await flush();
    expect(reader.getState()).toMatchObject({ error: "Autoplay blocked" });
  });

  it("makes the playing piece again on a playback error, and carries on from the same word", async () => {
    const { reader, document, audio, calls } = await playing();
    audio.advance(1.1);
    expect(word(reader)).toBe("Two");
    audio.emit({ type: "error", message: "Not found" });
    expect(document.remakes).toEqual([0]);
    expect(reader.getState()).toMatchObject({ status: "buffering", currentWord: null, error: null });
    calls();
    document.make(0);
    expect(calls()).toContain("load p0.wav");
    audio.resolveLoad("p0.wav");
    await flush();
    expect(calls()).toEqual(["rate 1", "seek 1", "play"]);
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: { text: "Two" } });
  });

  it("stays stopped when the stopped piece's audio has gone and is made again", async () => {
    const { reader, document, audio, calls } = await loaded();
    audio.emit({ type: "error", message: "Not found" });
    expect(document.remakes).toEqual([0]);
    expect(status(reader)).toBe("stopped");
    document.make(0);
    audio.resolveLoad("p0.wav");
    await flush();
    expect(calls()).not.toContain("play");
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("can make a piece again later once it has played through", async () => {
    const { reader, document, audio } = await playing();
    audio.emit({ type: "error", message: "Not found" });
    document.make(0);
    audio.resolveLoad("p0.wav");
    await flush();
    audio.end(); // p0 played through; p1 isn't made
    reader.seekTo(at("Two"));
    audio.resolveLoad("p0.wav");
    await flush();
    audio.emit({ type: "error", message: "Not found" }); // its audio has gone again, e.g. a second Clear
    expect(document.remakes).toEqual([0, 0]);
    expect(status(reader)).toBe("buffering");
  });

  it("records a playback error and pauses when the piece can't be made again", async () => {
    const { reader, document, audio } = await playing();
    document.fail("Speech engine not reachable"); // a failed document makes nothing again
    audio.emit({ type: "error", message: "Decode failed" });
    expect(reader.getState()).toMatchObject({ status: "paused", error: "Decode failed" });
    expect(document.remakes).toEqual([]);
  });

  it("plays on into the next piece when it's made, at the same speed", async () => {
    const { reader, document, audio, calls } = await playing();
    reader.setSpeed(1.5);
    document.make(1);
    calls();
    audio.end();
    expect(calls()).toEqual(["load p1.wav"]);
    audio.resolveLoad("p1.wav");
    await flush();
    expect(calls()).toEqual(["rate 1.5", "seek 0", "play"]);
    expect(status(reader)).toBe("playing");
    audio.advance(0.1);
    expect(word(reader)).toBe("Four.");
  });

  it("makes the next piece again when its audio fails to load, buffering meanwhile, then plays on", async () => {
    const { reader, document, audio, calls } = await playing();
    document.make(1);
    audio.end();
    audio.rejectLoad("p1.wav", "Not found");
    await flush();
    expect(document.remakes).toEqual([16]);
    expect(document.needs).toContain(16);
    expect(reader.getState()).toMatchObject({ status: "buffering", error: null });
    calls();
    document.make(1);
    expect(calls()).toContain("load p1.wav");
    audio.resolveLoad("p1.wav");
    await flush();
    expect(status(reader)).toBe("playing");
    audio.advance(0.1);
    expect(word(reader)).toBe("Four.");
  });

  it("buffers at a piece's end when the next isn't made, then plays on when it is", async () => {
    const { reader, document, audio, calls } = await playing();
    audio.advance(2.5);
    audio.end();
    expect(reader.getState()).toMatchObject({ status: "buffering", currentWord: null });
    expect(document.needs).toContain(16);
    document.make(1);
    expect(calls()).toContain("load p1.wav");
    audio.resolveLoad("p1.wav");
    await flush();
    expect(status(reader)).toBe("playing");
  });

  it("ends after the last piece", async () => {
    const { reader, document, audio } = await playing();
    document.make(1);
    document.make(2);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    audio.end();
    audio.resolveLoad("p2.wav");
    await flush();
    audio.advance(0.5);
    audio.end();
    expect(reader.getState()).toMatchObject({ status: "ended", currentWord: expect.objectContaining({ text: "Seven." }) });
  });
});

describe("seekTo", () => {
  it("jumps to the first word at or after an offset in the piece being read, paused unless playing", async () => {
    const { reader, calls } = await loaded();
    reader.seekTo(at("three"));
    expect(calls()).toEqual(["seek 2"]);
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: expect.objectContaining({ text: "three." }) });
    reader.seekTo(at("One") + 2); // inside "One.": the next word
    expect(word(reader)).toBe("Two");
  });

  it("keeps playing when seeking while playing", async () => {
    const { reader } = await playing();
    reader.seekTo(at("Two"));
    expect(status(reader)).toBe("playing");
  });

  it("moves to another made piece and lands on the word", async () => {
    const { reader, document, audio, calls } = await loaded();
    document.make(1);
    calls();
    reader.seekTo(at("six"));
    expect(calls()).toEqual(["load p1.wav"]);
    audio.resolveLoad("p1.wav");
    await flush();
    expect(calls()).toEqual(["rate 1", "seek 2"]);
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: expect.objectContaining({ text: "six." }) });
  });

  it("buffers on text that isn't made, asks for it, then lands on the exact word and plays", async () => {
    const { reader, document, audio, calls } = await playing();
    reader.seekTo(at("Five"));
    expect(reader.getState()).toMatchObject({ status: "buffering", currentWord: null, currentSentence: null });
    expect(document.needs).toContain(at("Five"));
    expect(calls()).toEqual(["pause"]);
    document.make(1);
    audio.resolveLoad("p1.wav");
    await flush();
    expect(calls()).toEqual(["load p1.wav", "rate 1", "seek 1", "play"]);
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: expect.objectContaining({ text: "Five" }) });
  });

  it("is paused, not buffering, when seeking into unmade text while not playing", async () => {
    const { reader, document, audio } = await loaded();
    reader.seekTo(at("Five"));
    expect(status(reader)).toBe("paused");
    document.make(1);
    audio.resolveLoad("p1.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: expect.objectContaining({ text: "Five" }) });
  });

  it("pauses while a made piece's audio loads during play", async () => {
    const { reader, document, audio, calls } = await playing();
    document.make(1);
    reader.seekTo(at("six"));
    expect(status(reader)).toBe("playing");
    reader.pause();
    expect(status(reader)).toBe("paused");
    audio.resolveLoad("p1.wav");
    await flush();
    expect(calls()).not.toContain("play");
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: expect.objectContaining({ text: "six." }) });
  });

  it("lands without a word on a piece that has none", async () => {
    const t = setup();
    const document = createFakeDocument(["One. ", "   ", "Two. Three."]);
    document.make(0);
    document.make(1);
    document.make(2);
    const done = t.reader.load(document);
    t.audio.resolveLoad("p0.wav");
    await done;
    t.reader.seekTo(8); // "Two."
    t.audio.resolveLoad("p2.wav");
    await flush();
    t.reader.previousSentence(); // back into the empty piece
    t.audio.resolveLoad("p1.wav");
    await flush();
    expect(t.reader.getState()).toMatchObject({ status: "paused", currentWord: null });
  });

  it("pauses while buffering: lands paused when the piece comes, and play then plays", async () => {
    const { reader, document, audio, calls } = await playing();
    reader.seekTo(at("Five"));
    reader.pause();
    expect(status(reader)).toBe("paused");
    reader.play();
    expect(status(reader)).toBe("buffering");
    reader.pause();
    document.make(1);
    audio.resolveLoad("p1.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: expect.objectContaining({ text: "Five" }) });
    calls();
    reader.play();
    expect(calls()).toEqual(["play"]);
    expect(status(reader)).toBe("playing");
  });

  it("goes to the next piece's first word from after a piece's last word", async () => {
    const { reader, document } = await loaded();
    reader.seekTo(at("three.") + 6); // the space after "three."
    expect(document.needs).toContain(16);
  });

  it("ignores an offset outside the text", async () => {
    const { reader, calls } = await loaded();
    reader.seekTo(-1);
    reader.seekTo(38);
    expect(calls()).toEqual([]);
  });
});

describe("sentence skips", () => {
  it("skips to the next sentence in the piece, then to the next piece", async () => {
    const { reader, document, calls } = await loaded();
    reader.nextSentence();
    expect(word(reader)).toBe("Two");
    expect(calls()).toEqual(["seek 1"]);
    reader.nextSentence(); // last sentence of p0: on to p1, not made yet
    expect(document.needs).toContain(16);
    expect(status(reader)).toBe("paused");
  });

  it("does nothing in the text's last sentence", async () => {
    const { reader, document, audio } = await loaded();
    document.make(2);
    reader.seekTo(at("Seven"));
    audio.resolveLoad("p2.wav");
    await flush();
    const before = reader.getState();
    reader.nextSentence();
    expect(reader.getState()).toBe(before);
  });

  it("goes back a sentence near a sentence start, and restarts the sentence later on", async () => {
    const { reader, audio } = await playing();
    audio.advance(1.2); // "Two", 0.2 s into its sentence
    reader.previousSentence();
    expect(word(reader)).toBe("One.");
    audio.advance(1.5); // into "Two", 0.5 s in
    audio.advance(1.0); // "three.", 1.5 s into the sentence
    reader.previousSentence();
    expect(word(reader)).toBe("Two");
  });

  it("goes back from a piece's first sentence to the last sentence of the piece before", async () => {
    const { reader, document, audio, calls } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    audio.advance(0.3); // "Four."
    calls();
    reader.previousSentence();
    expect(calls()).toEqual(["load p0.wav"]);
    audio.resolveLoad("p0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: expect.objectContaining({ text: "Two" }) });
  });

  it("goes back into a piece that isn't made: buffers, then lands on that sentence's start", async () => {
    const { reader, document, audio } = await loaded();
    document.make(1);
    reader.seekTo(at("Four"));
    audio.resolveLoad("p1.wav");
    await flush();
    const fresh = createFakeDocument(TEXTS, "q");
    fresh.make(1);
    void reader.replace(fresh);
    audio.resolveLoad("q1.wav");
    await flush();
    expect(word(reader)).toBe("Four.");
    reader.play();
    reader.previousSentence();
    expect(status(reader)).toBe("buffering");
    expect(fresh.needs).toContain(15);
    fresh.make(0);
    audio.resolveLoad("q0.wav");
    await flush();
    expect(word(reader)).toBe("Two");
  });

  it("ignores skips while buffering", async () => {
    const { reader, calls } = await playing();
    reader.seekTo(at("Five"));
    calls();
    reader.nextSentence();
    reader.previousSentence();
    expect(calls()).toEqual([]);
    expect(status(reader)).toBe("buffering");
  });
});

describe("stop and end", () => {
  it("stops in the first piece: rewinds and stays stopped after the paused event", async () => {
    const { reader, audio, calls } = await playing();
    audio.advance(1.5);
    reader.stop();
    expect(calls()).toEqual(["pause", "seek 0"]);
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null, currentSentence: null });
  });

  it("stops in a later piece: goes back to the first piece, stopped", async () => {
    const { reader, document, audio, calls } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    calls();
    reader.stop();
    expect(status(reader)).toBe("stopped");
    expect(calls()).toEqual(["pause", "load p0.wav"]);
    audio.resolveLoad("p0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("stops while buffering", async () => {
    const { reader, audio } = await playing();
    reader.seekTo(at("Five"));
    reader.stop();
    audio.resolveLoad("p0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("publishes one snapshot when play after the end also clears an error", async () => {
    const t = setup();
    const document = createFakeDocument(["One. Two."]);
    document.make(0);
    const done = t.reader.load(document);
    t.audio.resolveLoad("p0.wav");
    await done;
    t.reader.play();
    t.audio.advance(1.5);
    document.fail("Speech engine not reachable"); // so the error stays: a failed document makes nothing again
    t.audio.emit({ type: "error", message: "glitch" });
    t.audio.end();
    t.states.length = 0;
    t.reader.play();
    expect(t.states[0]).toMatchObject({ status: "ended", currentWord: null, error: null });
  });

  it("starts over on play after the end", async () => {
    const t = setup();
    const document = createFakeDocument(["One. Two."]);
    document.make(0);
    const done = t.reader.load(document);
    t.audio.resolveLoad("p0.wav");
    await done;
    t.reader.play();
    t.audio.advance(1.5);
    t.audio.end();
    expect(status(t.reader)).toBe("ended");
    t.calls();
    t.reader.play();
    expect(t.calls()).toEqual(["seek 0", "play"]);
    expect(t.reader.getState()).toMatchObject({ status: "playing", currentWord: null });
  });

  it("starts over from the first piece when the end was in a later one", async () => {
    const { reader, document, audio, calls } = await playing();
    document.make(1);
    document.make(2);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    audio.end();
    audio.resolveLoad("p2.wav");
    await flush();
    audio.end();
    calls();
    reader.play();
    expect(calls()).toEqual(["load p0.wav"]);
    audio.resolveLoad("p0.wav");
    await flush();
    expect(status(reader)).toBe("playing");
  });

  it("keeps a seek made after the end: play continues from there", async () => {
    const t = setup();
    const document = createFakeDocument(["One. Two."]);
    document.make(0);
    const done = t.reader.load(document);
    t.audio.resolveLoad("p0.wav");
    await done;
    t.reader.play();
    t.audio.end();
    t.reader.seekTo(0);
    expect(status(t.reader)).toBe("paused");
    t.calls();
    t.reader.play();
    expect(t.calls()).toEqual(["play"]);
  });
});

describe("a failed document", () => {
  it("pauses with the error when playback needs text that will never be made", async () => {
    const { reader, document, audio } = await playing();
    audio.end();
    document.fail("Speech engine not reachable");
    expect(reader.getState()).toMatchObject({ status: "paused", error: "Speech engine not reachable" });
  });

  it("still seeks within made pieces, without reloading the one it was on", async () => {
    const { reader, document, calls } = await loaded();
    reader.seekTo(at("Five"));
    document.fail("Speech engine not reachable");
    calls();
    reader.seekTo(at("Two"));
    expect(calls()).toEqual(["seek 1"]);
    expect(word(reader)).toBe("Two");
  });

  it("doesn't fall back on a piece the port no longer holds", async () => {
    const { reader, document, audio, calls } = await playing();
    document.make(1);
    reader.seekTo(at("six")); // p1's audio starts loading
    reader.seekTo(at("Seven")); // unmade
    document.fail("Speech engine not reachable");
    audio.resolveLoad("p1.wav"); // stale: the port holds p1 now, not p0
    await flush();
    calls();
    reader.play();
    reader.nextSentence();
    expect(calls()).toEqual([]);
    expect(reader.getState()).toMatchObject({ status: "empty", document: null, error: "Speech engine not reachable" });
  });

  it("ends up empty with the error when it fails while a piece whose audio had gone is made again", async () => {
    const { reader, document, audio } = await playing();
    document.make(1);
    audio.end();
    audio.rejectLoad("p1.wav", "Not found");
    await flush();
    document.fail("Speech engine not reachable");
    expect(reader.getState()).toMatchObject({ status: "empty", document: null, error: "Speech engine not reachable" });
  });

  it("still plays and skips back over made pieces after stopping at a piece's end", async () => {
    const { reader, document, audio, calls } = await playing();
    audio.advance(2.5);
    audio.end();
    document.fail("Speech engine not reachable");
    calls();
    reader.previousSentence();
    expect(word(reader)).toBe("Two");
    reader.play();
    expect(calls()).toEqual(["seek 1", "play"]);
    expect(status(reader)).toBe("playing");
  });
});

describe("listeners acting while a piece lands", () => {
  it("settle load() when they only move on", async () => {
    const { reader, document, audio } = setup();
    document.make(0);
    let moved = false;
    reader.subscribe((state) => {
      if (!moved && state.status === "stopped") {
        moved = true;
        reader.seekTo(at("Seven")); // unmade
      }
    });
    let settled = false;
    void reader.load(document).then(() => (settled = true));
    audio.resolveLoad("p0.wav");
    await flush();
    expect(settled).toBe(true);
    expect(status(reader)).toBe("paused");
  });

  it("settle replace() when they only move on", async () => {
    const { reader, audio } = await loaded();
    reader.seekTo(at("three"));
    const next = createFakeDocument(TEXTS, "v");
    next.make(0);
    let moved = false;
    reader.subscribe((state) => {
      if (!moved && state.document === next && state.status === "paused") {
        moved = true;
        reader.seekTo(at("Seven")); // unmade
      }
    });
    let settled = false;
    void reader.replace(next).then(() => (settled = true));
    audio.resolveLoad("v0.wav");
    await flush();
    expect(settled).toBe(true);
  });

  it("keep a load they start on an empty-with-error snapshot pending", async () => {
    const { reader, document, audio } = setup();
    document.make(0);
    const fallback = createFakeDocument(TEXTS, "f");
    let settled = false;
    reader.subscribe((state) => {
      if (state.status === "empty" && state.error && !reader.getState().document) {
        void reader.load(fallback).then(() => (settled = true));
      }
    });
    void reader.load(document);
    document.fail("Speech engine not reachable"); // so the failed load empties the Reader: nothing is made again
    audio.rejectLoad("p0.wav", "Bad audio");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "loading", document: fallback });
    expect(settled).toBe(false);
  });
});

describe("audio events while moving", () => {
  it("ignores an error from audio being replaced", async () => {
    const { reader, audio } = await playing();
    reader.seekTo(at("Five"));
    audio.emit({ type: "error", message: "old audio" });
    expect(reader.getState()).toMatchObject({ status: "buffering", error: null });
  });

  it("pauses audio that starts playing while buffering, e.g. from a media key", async () => {
    const { reader, audio, calls } = await playing();
    reader.seekTo(at("Five"));
    calls();
    audio.emit({ type: "playing" });
    expect(calls()).toEqual(["pause"]);
    expect(status(reader)).toBe("buffering");
  });

  it("is paused, not buffering, when the document fails inside need()", async () => {
    const { reader, document } = await playing();
    document.need = () => document.fail("boom");
    reader.seekTo(at("Five"));
    expect(reader.getState()).toMatchObject({ status: "paused", error: "boom" });
  });
});

describe("speed", () => {
  it("sets the audio rate and keeps it across loads", async () => {
    const { reader, audio, calls } = await loaded();
    reader.setSpeed(2);
    expect(calls()).toEqual(["rate 2"]);
    const next = createFakeDocument(TEXTS, "n");
    next.make(0);
    void reader.load(next);
    audio.resolveLoad("n0.wav");
    await flush();
    expect(calls()).toContain("rate 2");
    expect(reader.getState().speed).toBe(2);
  });

  it("rejects a speed that isn't a number above 0", async () => {
    const { reader } = await loaded();
    expect(() => reader.setSpeed(0)).toThrow(RangeError);
    expect(() => reader.setSpeed(Number.NaN)).toThrow(RangeError);
  });
});

describe("replace", () => {
  /** A second document for the same text, in another voice. */
  const other = (name = "v") => createFakeDocument(TEXTS, name);

  it("keeps the place while paused: asks the new document for it, and lands there", async () => {
    const { reader, audio, document } = await loaded();
    reader.seekTo(at("three"));
    const next = other();
    const done = reader.replace(next);
    expect(reader.getState()).toMatchObject({ status: "loading", document: next });
    expect(next.needs).toEqual([at("three")]);
    expect(document.status()).toBe("cancelled");
    next.make(0);
    audio.resolveLoad("v0.wav");
    await done;
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: expect.objectContaining({ text: "three." }) });
  });

  it("keeps the place and keeps playing", async () => {
    const { reader, audio } = await playing();
    audio.advance(1.2);
    const next = other();
    next.make(0);
    void reader.replace(next);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: expect.objectContaining({ text: "Two" }) });
  });

  it("stays stopped at the beginning when nothing was read yet", async () => {
    const { reader, audio } = await loaded();
    const next = other();
    next.make(0);
    void reader.replace(next);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("keeps a place that was still buffering", async () => {
    const { reader, audio } = await playing();
    reader.seekTo(at("Five"));
    const next = other();
    void reader.replace(next);
    expect(next.needs).toEqual([at("Five")]);
    next.make(1);
    audio.resolveLoad("v1.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: expect.objectContaining({ text: "Five" }) });
  });

  it("keeps the place of the last placed word when the current word has no place", async () => {
    const { reader, document, audio } = await playing();
    document.plan[1].words[2].spoken = null; // "six." can't be placed
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    audio.advance(2.2); // on "six."
    expect(word(reader)).toBe("six.");
    const next = other();
    void reader.replace(next);
    expect(next.needs).toEqual([at("Five")]);
  });

  it("stays stopped when a replace follows a stop that is still going back to the first piece", async () => {
    const { reader, document, audio } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    reader.stop(); // loading p0 again
    const next = other();
    next.make(0);
    void reader.replace(next);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("lets a listener's newer load win while a piece lands: no old audio plays", async () => {
    const { reader, audio, calls } = await playing();
    audio.advance(1.2);
    const next = other();
    next.make(0);
    const newer = other("b");
    let started = false;
    reader.subscribe((state) => {
      if (!started && state.document === next && state.status === "paused") {
        started = true;
        void reader.load(newer);
      }
    });
    void reader.replace(next);
    calls();
    audio.resolveLoad("v0.wav");
    await flush();
    expect(calls()).not.toContain("play");
    expect(reader.getState()).toMatchObject({ status: "loading", document: newer });
  });

  it("lets a newer load started on the word notification win too", async () => {
    const { reader, audio } = await playing();
    audio.advance(1.2);
    const next = other();
    next.make(0);
    const newer = other("b");
    let started = false;
    reader.subscribe((state) => {
      if (!started && state.document === next && state.currentWord) {
        started = true;
        void reader.load(newer);
      }
    });
    void reader.replace(next);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "loading", document: newer });
  });

  it("goes back to the new speech's beginning on a stop during a replace from a later piece", async () => {
    const { reader, document, audio } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    const next = other();
    void reader.replace(next);
    reader.stop();
    expect(next.needs).toContain(0);
    expect(status(reader)).toBe("loading");
    next.make(1);
    expect(status(reader)).toBe("loading");
    next.make(0);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("drops the old place's landing on a stop during a replace", async () => {
    const { reader, document, audio } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    const next = other();
    next.make(1);
    void reader.replace(next); // v1's audio starts loading
    reader.stop();
    next.make(0);
    audio.resolveLoad("v1.wav"); // stale
    audio.resolveLoad("v0.wav");
    await flush();
    expect(status(reader)).toBe("stopped");
    reader.play();
    audio.advance(0.3);
    expect(word(reader)).toBe("One.");
  });

  it("shows stopped while a stop waits for the new speech's first piece", async () => {
    const { reader, document, audio } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    const next = other();
    next.make(1);
    void reader.replace(next);
    audio.resolveLoad("v1.wav");
    await flush();
    reader.stop();
    expect(next.needs).toContain(0);
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("buffers when play is pressed while a stop waits for the new speech's first piece", async () => {
    const { reader, document, audio } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    const next = other();
    next.make(1);
    void reader.replace(next);
    audio.resolveLoad("v1.wav");
    await flush();
    reader.stop();
    reader.play();
    expect(status(reader)).toBe("buffering");
    next.make(0);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(status(reader)).toBe("playing");
  });

  it("returns to the original place after two quick replaces", async () => {
    const { reader, audio } = await loaded();
    reader.seekTo(at("three"));
    void reader.replace(other("v"));
    const last = other("w");
    void reader.replace(last);
    expect(last.needs).toEqual([at("three")]);
    last.make(0);
    audio.resolveLoad("w0.wav");
    await flush();
    expect(word(reader)).toBe("three.");
  });

  it("follows play, pause and stop pressed during a replace", async () => {
    const { reader, audio } = await loaded();
    reader.seekTo(at("three"));
    const next = other();
    void reader.replace(next);
    reader.play();
    next.make(0);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(status(reader)).toBe("playing");

    const again = other("w");
    void reader.replace(again);
    reader.stop();
    again.make(0);
    audio.resolveLoad("w0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("acts like load when nothing is loaded, or while an ordinary load is in progress", async () => {
    const { reader, document, audio } = setup();
    void reader.load(document);
    const next = other();
    void reader.replace(next);
    expect(next.needs).toEqual([0]);
    next.make(0);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(status(reader)).toBe("stopped");
  });

  it("is overridden by a later ordinary load", async () => {
    const { reader, audio } = await loaded();
    reader.seekTo(at("three"));
    void reader.replace(other("v"));
    const fresh = other("w");
    fresh.make(0);
    void reader.load(fresh);
    audio.resolveLoad("w0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });
});

describe("unload", () => {
  it("returns to empty, cancels the document, pauses the audio and keeps the speed", async () => {
    const { reader, document, calls } = await playing();
    reader.setSpeed(1.5);
    calls();
    reader.unload();
    expect(reader.getState()).toEqual({
      status: "empty",
      document: null,
      currentWord: null,
      currentSentence: null,
      speed: 1.5,
      error: null,
    });
    expect(document.status()).toBe("cancelled");
    expect(calls()).toEqual(["pause"]);
  });

  it("makes a pending load stale and settles its promise", async () => {
    const { reader, document, audio } = setup();
    document.make(0);
    const done = reader.load(document);
    reader.unload();
    await done;
    audio.resolveLoad("p0.wav");
    await flush();
    expect(status(reader)).toBe("empty");
  });

  it("ignores the document's later changes and audio errors", async () => {
    const { reader, document, audio, states } = await loaded();
    reader.unload();
    states.length = 0;
    document.make(1);
    audio.emit({ type: "error", message: "late" });
    expect(states).toEqual([]);
  });

  it("doesn't touch the audio when already empty", () => {
    const { reader, calls } = setup();
    reader.unload();
    expect(calls()).toEqual([]);
  });
});

describe("clearError", () => {
  it("forgets the last failure and keeps everything else", async () => {
    const { reader, audio, calls } = await loaded();
    audio.failNextPlay = new Error("gone");
    reader.play();
    await flush();
    calls();
    const before = reader.getState();
    expect(before.error).toBe("gone");
    reader.clearError();
    expect(reader.getState()).toEqual({ ...before, error: null });
    expect(calls()).toEqual([]);
  });

  it("makes no new snapshot when there's no failure", async () => {
    const { reader, states } = await loaded();
    states.length = 0;
    reader.clearError();
    expect(states).toEqual([]);
  });
});

describe("subscribe and dispose", () => {
  it("doesn't call a new listener until something changes, and unsubscribes", async () => {
    const { reader } = await loaded();
    const seen: ReaderState[] = [];
    const unsubscribe = reader.subscribe((state) => seen.push(state));
    expect(seen).toEqual([]);
    reader.setSpeed(2);
    unsubscribe();
    reader.setSpeed(3);
    expect(seen.map((s) => s.speed)).toEqual([2]);
  });

  it("publishes frozen snapshots", async () => {
    const { reader } = await loaded();
    expect(Object.isFrozen(reader.getState())).toBe(true);
  });

  it("cancels the document, and ignores pending loads, events and commands after dispose", async () => {
    const { reader, document, audio, states, calls } = await loaded();
    document.make(1);
    reader.seekTo(at("Four"));
    reader.dispose();
    expect(document.status()).toBe("cancelled");
    calls();
    states.length = 0;
    audio.resolveLoad("p1.wav");
    await flush();
    reader.play();
    reader.seekTo(0);
    reader.setSpeed(2);
    audio.emit({ type: "playing" });
    expect(states).toEqual([]);
    expect(calls()).toEqual([]);
  });
});
