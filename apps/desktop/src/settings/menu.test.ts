import { describe, expect, it } from "vitest";
import { menuKey } from "./menu";

const closed = { open: false, active: 0 };
const open = (active: number) => ({ open: true, active });

describe("the model menu's keys", () => {
  it("open it on ↓, ↑, Return or Space, at the model in use", () => {
    for (const key of ["ArrowDown", "ArrowUp", "Enter", " "]) {
      expect(menuKey(closed, key, 3, 1)).toEqual({ state: open(1), chosen: null });
    }
    expect(menuKey(closed, "a", 3, 1)).toBeNull();
  });

  it("move with ↓ and ↑ (stopping at the ends), Home and End", () => {
    expect(menuKey(open(0), "ArrowDown", 3, 0)).toEqual({ state: open(1), chosen: null });
    expect(menuKey(open(2), "ArrowDown", 3, 0)).toEqual({ state: open(2), chosen: null });
    expect(menuKey(open(0), "ArrowUp", 3, 0)).toEqual({ state: open(0), chosen: null });
    expect(menuKey(open(1), "End", 3, 0)).toEqual({ state: open(2), chosen: null });
    expect(menuKey(open(2), "Home", 3, 0)).toEqual({ state: open(0), chosen: null });
  });

  it("choose with Return or Space, and close without choosing on Esc", () => {
    expect(menuKey(open(2), "Enter", 3, 0)).toEqual({ state: { open: false, active: 2 }, chosen: 2 });
    expect(menuKey(open(2), " ", 3, 0)).toEqual({ state: { open: false, active: 2 }, chosen: 2 });
    expect(menuKey(open(2), "Escape", 3, 0)).toEqual({ state: { open: false, active: 0 }, chosen: null });
  });
});
