import { describe, expect, it } from "vitest";
import { dragBox } from "./drag";

describe("dragBox", () => {
  it("makes a box from any two corners", () => {
    expect(dragBox({ x: 10, y: 20 }, { x: 110, y: 70 })).toEqual({ x: 10, y: 20, width: 100, height: 50 });
    expect(dragBox({ x: 110, y: 70 }, { x: 10, y: 20 })).toEqual({ x: 10, y: 20, width: 100, height: 50 });
  });

  it("ignores a click or a tiny drag", () => {
    expect(dragBox({ x: 10, y: 20 }, { x: 12, y: 80 })).toBeNull();
    expect(dragBox({ x: 10, y: 20 }, { x: 10, y: 20 })).toBeNull();
  });
});
