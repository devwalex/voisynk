import { describe, expect, it } from "vitest";
import { moved, POSITIONS } from "./positions";

describe("the panel positions", () => {
  it("are the four corners", () => {
    expect(POSITIONS.map((p) => p.label)).toEqual(["Top left", "Top right", "Bottom left", "Bottom right"]);
  });

  it("move with the arrow keys, round from the last to the first", () => {
    expect(moved("top-left", "ArrowRight")).toBe("top-right");
    expect(moved("top-left", "ArrowDown")).toBe("top-right");
    expect(moved("top-right", "ArrowLeft")).toBe("top-left");
    expect(moved("top-left", "ArrowUp")).toBe("bottom-right");
    expect(moved("bottom-right", "ArrowRight")).toBe("top-left");
  });

  it("leave other keys alone", () => {
    expect(moved("top-left", "Enter")).toBeNull();
    expect(moved("top-left", " ")).toBeNull();
  });
});
