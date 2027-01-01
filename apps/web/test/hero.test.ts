import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { alignWords } from "../src/lib/align";
import { hero, heroSpoken } from "../src/data/hero";
import voice from "../src/data/hero-words.json";

const pageWords = `${hero.line1} ${hero.line2} ${hero.sub}`.split(" ");

describe("the hero voice", () => {
  it("was made from today's hero words", () => {
    expect(voice.text).toBe(heroSpoken.replaceAll("’", "'"));
  });

  it("times nearly every word on the page", () => {
    const timed = alignWords(pageWords, voice.words);
    expect(timed.length).toBeGreaterThanOrEqual(pageWords.length - 2);
  });

  it("is a small AAC file", () => {
    const file = new URL("../public/hero/hero.m4a", import.meta.url);
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).size).toBeLessThan(300_000);
    expect(readFileSync(file).subarray(4, 8).toString("latin1")).toBe("ftyp");
  });
});
