import { describe, expect, it } from "vitest";
import { createHtmlAudio } from "./htmlAudio";

/** The parts of an <audio> element the port uses: it records each `src` and `currentTime` set, in order. */
function standIn(ended: boolean) {
  const sets: string[] = [];
  let src = "http://engine/a.wav";
  let time = 0;
  const el = {
    preload: "",
    ended,
    get src() {
      return src;
    },
    set src(value: string) {
      sets.push(`src ${value}`);
      src = value;
    },
    get currentTime() {
      return time;
    },
    set currentTime(value: number) {
      sets.push(`currentTime ${value}`);
      time = value;
    },
    addEventListener() {},
    pause() {},
  };
  return { el: el as unknown as HTMLAudioElement, sets };
}

describe("seek", () => {
  it("sets the time", () => {
    const { el, sets } = standIn(false);
    const audio = createHtmlAudio(el);
    audio.seek(3);
    expect(sets).toEqual(["currentTime 3"]);
    expect(audio.currentTime()).toBe(3);
  });

  it("loads the source again first when the audio has played to its end", () => {
    // WebKit can play an ended element from the start after a seek while its time stays at the target.
    const { el, sets } = standIn(true);
    const audio = createHtmlAudio(el);
    audio.seek(3);
    expect(sets).toEqual(["src http://engine/a.wav", "currentTime 3"]);
    expect(audio.currentTime()).toBe(3);
  });
});
