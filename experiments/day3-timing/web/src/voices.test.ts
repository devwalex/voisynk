import { describe, expect, it } from "vitest";
import type { MappedWord } from "./types";
import { voiceLabel, wordAtSpoken } from "./voices";

describe("voiceLabel", () => {
  it("names US and UK, female and male voices", () => {
    expect(voiceLabel("af_heart")).toBe("Heart (US, female)");
    expect(voiceLabel("am_michael")).toBe("Michael (US, male)");
    expect(voiceLabel("bf_emma")).toBe("Emma (UK, female)");
    expect(voiceLabel("bm_george")).toBe("George (UK, male)");
  });

  it("returns other ids unchanged", () => {
    expect(voiceLabel("zf_xiaobei")).toBe("zf_xiaobei");
    expect(voiceLabel("custom")).toBe("custom");
  });
});

describe("wordAtSpoken", () => {
  const word = (text: string, charStart: number): MappedWord => ({
    text,
    start: 0,
    end: 0,
    charStart,
    charEnd: charStart < 0 ? -1 : charStart + text.length,
  });
  // "Hello there big world": Hello@0, there@6, (unmapped "big"), world@16
  const words = [word("Hello", 0), word("there", 6), word("big", -1), word("world", 16)];

  it("finds the word at an exact offset", () => {
    expect(wordAtSpoken(words, 6)).toBe(1);
  });

  it("finds the next word when the offset falls between words", () => {
    expect(wordAtSpoken(words, 3)).toBe(1);
  });

  it("skips unmapped words", () => {
    expect(wordAtSpoken(words, 7)).toBe(3);
  });

  it("returns -1 past the end or for no words", () => {
    expect(wordAtSpoken(words, 17)).toBe(-1);
    expect(wordAtSpoken([], 0)).toBe(-1);
  });
});
