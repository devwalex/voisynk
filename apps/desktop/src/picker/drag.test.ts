import { describe, expect, it } from "vitest";
import { clamp, dragBox } from "./drag";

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

describe("clamp", () => {
  const size = { width: 1440, height: 900 };

  it("leaves a point inside the window alone", () => {
    expect(clamp({ x: 10, y: 20 }, size)).toEqual({ x: 10, y: 20 });
    expect(clamp({ x: 1440, y: 900 }, size)).toEqual({ x: 1440, y: 900 });
  });

  it("pulls a point outside the window back to its edge", () => {
    expect(clamp({ x: -30, y: 950 }, size)).toEqual({ x: 0, y: 900 });
    expect(clamp({ x: 2000, y: -5 }, size)).toEqual({ x: 1440, y: 0 });
  });
});
