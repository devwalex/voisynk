import { describe, expect, it } from "vitest";
import { ReadingTimings } from "./timings";

describe("a reading's timings", () => {
  it("says each step's time from the press, once the audio and the highlight are known", () => {
    const t = new ReadingTimings(1000, true);
    t.mark("text", 1150);
    expect(t.line(new Date(0))).toBeNull(); // not yet: audio and highlight unknown
    t.mark("audio", 2020);
    t.mark("placed", 3100);
    expect(t.line(new Date(0))).toMatch(/Reading started: text 0\.15 s · audio 1\.02 s · placed 2\.10 s \(1\.08 s after the audio\)/);
    expect(t.line(new Date(0))).toBeNull(); // said once
  });

  it("needs only the audio when the words don't go to the app", () => {
    const t = new ReadingTimings(0, false);
    t.mark("text", 100);
    t.mark("audio", 900);
    expect(t.line(new Date(0))).toMatch(/text 0\.10 s · audio 0\.90 s ──$/);
  });

  it("says the highlight went to the panel", () => {
    const t = new ReadingTimings(0, true);
    t.mark("audio", 800);
    t.mark("panel", 3000);
    expect(t.line(new Date(0))).toMatch(/audio 0\.80 s · panel 3\.00 s/);
  });

  it("says nothing more when a word is placed late, after the panel was used", () => {
    const t = new ReadingTimings(0, true);
    t.mark("audio", 800);
    t.mark("panel", 1000);
    expect(t.line(new Date(0))).toMatch(/panel 1\.00 s/);
    t.mark("placed", 30000);
    expect(t.line(new Date(0))).toBeNull();
  });
});
