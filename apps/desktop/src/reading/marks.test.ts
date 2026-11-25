import { describe, expect, it } from "vitest";
import type { HighlightSettings } from "../tauri";
import { DEFAULT_HIGHLIGHT, inText, sentenceMark, trimmed, wordMark } from "./marks";

const box = { left: 10, top: 20, width: 40, height: 18 };
const blue = (style: HighlightSettings["style"], sentenceBand = true): HighlightSettings => ({ enabled: true, style, color: "#3366ff", sentenceBand });

describe("the panel's marks", () => {
  it("fills the word at 45 % of the colour, as the highlight in the app", () => {
    expect(wordMark(blue("fill"), box)).toEqual({ ...box, backgroundColor: "#3366ff73", borderRadius: 3 });
  });

  it("underlines the word with a 3 pt line just below it", () => {
    expect(wordMark(blue("underline"), box)).toEqual({ left: 10, top: 38, width: 40, height: 3, backgroundColor: "#3366ff", borderRadius: 1.5 });
  });

  it("outlines the word with a 2 pt line", () => {
    expect(wordMark(blue("outline"), box)).toMatchObject({ ...box, outline: "2px solid #3366ff", outlineOffset: 1 });
  });

  it("marks the word even when the highlight in the app is off", () => {
    expect(wordMark({ ...blue("fill"), enabled: false }, box)).toMatchObject({ backgroundColor: "#3366ff73" });
  });

  it("bands the sentence at 12 % of the colour, only with the band on", () => {
    expect(sentenceMark(blue("fill"), box)).toEqual({ ...box, backgroundColor: "#3366ff1f" });
    expect(sentenceMark(blue("fill", false), box)).toBeNull();
  });

  it("starts from the settings' default: a yellow fill with the band", () => {
    expect(wordMark(DEFAULT_HIGHLIGHT, box)).toMatchObject({ backgroundColor: "#ffe06673" });
    expect(sentenceMark(DEFAULT_HIGHLIGHT, box)).toMatchObject({ backgroundColor: "#ffe0661f" });
  });

  it("measures a word without the spaces around it, so one at a line's start isn't measured across two lines", () => {
    expect(trimmed("so the text should be sharp.", { start: 21, end: 27 })).toEqual({ start: 22, end: 27 });
    expect(trimmed("be\n\nsharp", { start: 2, end: 9 })).toEqual({ start: 4, end: 9 });
    expect(trimmed("word", { start: 0, end: 4 })).toEqual({ start: 0, end: 4 });
    expect(trimmed("   ", { start: 0, end: 3 })).toEqual({ start: 3, end: 3 });
  });

  it("places a box on screen in the text's coordinates, scroll included", () => {
    expect(inText({ left: 110, top: 300, width: 40, height: 18 }, { left: 100, top: 200 }, { left: 0, top: 50 })).toEqual({
      left: 10,
      top: 150,
      width: 40,
      height: 18,
    });
  });
});
