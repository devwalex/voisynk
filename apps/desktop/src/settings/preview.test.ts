import { describe, expect, it } from "vitest";
import { bandStyle, wordStyle } from "./preview";

const on = { enabled: true, style: "fill", color: "#ffe066", sentenceBand: true } as const;

describe("the Highlight preview, drawn as the helper draws (Layer.swift)", () => {
  it("fills the word at 45 %, underlines it 3 pt, or outlines it 2 pt, in the colour", () => {
    expect(wordStyle(on)).toEqual({ backgroundColor: "#ffe06673", borderRadius: 3 });
    expect(wordStyle({ ...on, style: "underline" })).toEqual({
      textDecorationLine: "underline",
      textDecorationColor: "#ffe066",
      textDecorationThickness: 3,
      textUnderlineOffset: 3,
    });
    expect(wordStyle({ ...on, style: "outline", color: "#ff0000" })).toEqual({ outline: "2px solid #ff0000", outlineOffset: 1, borderRadius: 4 });
  });

  it("bands the sentence at 12 % when the band is on", () => {
    expect(bandStyle(on)).toEqual({ backgroundColor: "#ffe0661f" });
    expect(bandStyle({ ...on, sentenceBand: false })).toBeNull();
  });

  it("draws nothing when the highlight is off", () => {
    expect(wordStyle({ ...on, enabled: false })).toBeNull();
    expect(bandStyle({ ...on, enabled: false })).toBeNull();
  });
});
