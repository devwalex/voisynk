import { describe, expect, it } from "vitest";
import { createFakeAudio } from "./fakeAudio";
import type { AudioEvent } from "./types";

function recorded() {
  const audio = createFakeAudio();
  const events: AudioEvent["type"][] = [];
  audio.onEvent((event) => events.push(event.type));
  return { audio, events };
}

describe("createFakeAudio", () => {
  it("settles a load only when the test says so", async () => {
    const { audio } = recorded();
    let done = false;
    const loading = audio.load("a.wav").then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    audio.resolveLoad("a.wav");
    await loading;
    expect(done).toBe(true);
    expect(() => audio.resolveLoad("a.wav")).toThrow("no pending load of a.wav");
  });

  it("rejects a load with the given message", async () => {
    const { audio } = recorded();
    const loading = audio.load("a.wav");
    audio.rejectLoad("a.wav", "404");
    await expect(loading).rejects.toThrow("404");
  });

  it("keeps two pending loads of the same source apart, oldest first", async () => {
    const { audio } = recorded();
    const settled: string[] = [];
    const first = audio.load("a.wav").then(() => settled.push("first"));
    const second = audio.load("a.wav").then(() => settled.push("second"));
    audio.resolveLoad("a.wav");
    await first;
    expect(settled).toEqual(["first"]);
    audio.resolveLoad("a.wav");
    await second;
    expect(settled).toEqual(["first", "second"]);
  });

  it("plays, ticks only while playing, pauses, and ends like Chrome", async () => {
    const { audio, events } = recorded();
    audio.advance(1);
    await audio.play();
    audio.advance(0.5);
    expect(audio.currentTime()).toBe(1.5);
    audio.pause();
    audio.advance(1);
    await audio.play();
    audio.end();
    expect(events).toEqual(["playing", "tick", "paused", "playing", "paused", "ended"]);
    expect(audio.playing).toBe(false);
  });

  it("doesn't repeat playing or paused events", async () => {
    const { audio, events } = recorded();
    await audio.play();
    await audio.play();
    audio.pause();
    audio.pause();
    expect(events).toEqual(["playing", "paused"]);
  });

  it("seeks without ticking", async () => {
    const { audio, events } = recorded();
    await audio.play();
    audio.seek(2);
    expect(audio.currentTime()).toBe(2);
    expect(events).toEqual(["playing"]);
  });

  it("stops playing and rewinds when a new load starts", async () => {
    const { audio, events } = recorded();
    await audio.play();
    audio.seek(3);
    void audio.load("b.wav");
    expect(events).toEqual(["playing", "paused"]);
    expect(audio.currentTime()).toBe(0);
  });

  it("keeps its playing flag in step with emitted events", async () => {
    const { audio, events } = recorded();
    await audio.play();
    audio.emit({ type: "paused" }); // e.g. an OS media key
    audio.advance(1); // no tick: not playing any more
    await audio.play(); // plays again, so "playing" is reported again
    expect(events).toEqual(["playing", "paused", "playing"]);
  });

  it("fails the next play once when asked, however play is called", async () => {
    const { audio, events } = recorded();
    audio.failNextPlay = new Error("blocked");
    const { play } = audio;
    await expect(play()).rejects.toThrow("blocked");
    expect(audio.failNextPlay).toBeNull();
    await audio.play();
    expect(events).toEqual(["playing"]);
  });

  it("stops calling a listener once it unsubscribes", async () => {
    const audio = createFakeAudio();
    const events: string[] = [];
    const unsubscribe = audio.onEvent((event) => events.push(event.type));
    await audio.play();
    unsubscribe();
    audio.pause();
    expect(events).toEqual(["playing"]);
  });

  it("logs every call", async () => {
    const { audio } = recorded();
    void audio.load("a.wav");
    await audio.play();
    audio.seek(1.5);
    audio.setRate(2);
    audio.pause();
    expect(audio.calls).toEqual(["load a.wav", "play", "seek 1.5", "rate 2", "pause"]);
  });
});
