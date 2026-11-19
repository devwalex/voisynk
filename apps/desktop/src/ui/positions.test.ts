import { describe, expect, it } from "vitest";
import { moved, POSITIONS, shown } from "./positions";

describe("the panel positions", () => {
  it("are next to the text, then the four corners", () => {
    expect(POSITIONS.map((p) => p.label)).toEqual(["Next to the text", "Top left", "Top right", "Bottom left", "Bottom right"]);
    expect(POSITIONS[0].detail).toBe("Just below what you selected");
  });

  it("show next to the pointer as next to the text", () => {
    expect(shown("pointer")).toBe("text");
    expect(shown("top-right")).toBe("top-right");
  });

  it("move with the arrow keys, round from the last to the first", () => {
    expect(moved("text", "ArrowRight")).toBe("top-left");
    expect(moved("text", "ArrowDown")).toBe("top-left");
    expect(moved("top-left", "ArrowLeft")).toBe("text");
    expect(moved("text", "ArrowUp")).toBe("bottom-right");
    expect(moved("bottom-right", "ArrowRight")).toBe("text");
  });

  it("leave other keys alone", () => {
    expect(moved("text", "Enter")).toBeNull();
    expect(moved("text", " ")).toBeNull();
  });
});
