import { describe, expect, it } from "vitest";
import { canShrink, HOLD_MS, onState, onTick, openFull, settle, shrink, start } from "./mode";

const placed = { state: "placed", way: "static text", words: 12, unmatched: 0, selection: "removed" } as const;
const on = { state: "onScreen" } as const;
const off = { state: "offScreen" } as const;

/** The highlight after `states`, each arriving at its time, then ticked at `now`. */
function after(states: [number, Parameters<typeof onState>[1]][], now: number) {
  let highlight = start(true);
  for (const [at, state] of states) highlight = onTick(onState(onTick(highlight, at), state, at), at);
  return onTick(highlight, now);
}

describe("the panel's mode", () => {
  it("starts as the bar while the words are being placed in the app, and full otherwise", () => {
    expect(start(true).mode).toBe("bar");
    expect(after([[0, placed]], 5000).mode).toBe("bar");
    expect(start(false).mode).toBe("full");
    expect(onTick(onState(onState(start(false), placed, 0), on, 0), 5000).mode).toBe("full");
  });

  it("opens in full once the words couldn't be placed", () => {
    expect(after([[0, { state: "notPlaced", reason: "none" }]], 0).mode).toBe("full");
  });

  it("opens in full once the placed word has been off screen for the hold", () => {
    expect(after([[0, placed], [10, off]], 10 + HOLD_MS - 1).mode).toBe("bar");
    expect(after([[0, placed], [10, off]], 10 + HOLD_MS).mode).toBe("full");
  });

  it("opens in full while the word is off screen, and shrinks again when it's back", () => {
    const states: [number, typeof placed | typeof on | typeof off][] = [[0, placed], [0, on], [1000, off]];
    expect(after(states, 1000 + HOLD_MS - 1).mode).toBe("bar");
    expect(after(states, 1000 + HOLD_MS).mode).toBe("full");
    expect(after([...states, [2000, on]], 2000 + HOLD_MS).mode).toBe("bar");
  });

  it("doesn't flicker when the word is off screen for less than the hold", () => {
    expect(after([[0, placed], [0, on], [1000, off], [1200, on]], 3000).mode).toBe("bar");
  });

  it("doesn't change for a word clicked in the app", () => {
    const bar = after([[0, placed], [0, on]], HOLD_MS);
    expect(onState(bar, { state: "clicked", word: { start: 4, end: 9 } }, HOLD_MS + 10)).toEqual(bar);
  });

  it("ignores on and off screen before the words are placed", () => {
    expect(after([[0, off]], 5000).mode).toBe("bar");
  });

  it("stays full for the rest of the reading once the words couldn't be placed or were lost", () => {
    expect(after([[0, { state: "notPlaced", reason: "none" }], [10, on]], 5000).mode).toBe("full");
    expect(after([[0, placed], [0, on], [1000, { state: "lost", reason: "gone" }], [1100, on]], 5000).mode).toBe("full");
  });

  it("stays full once the user opened the full panel, until they shrink it back", () => {
    const bar = after([[0, placed], [0, on]], HOLD_MS);
    expect(bar.mode).toBe("bar");
    const opened = openFull(bar);
    expect(opened.mode).toBe("full");
    const held = onTick(onState(opened, on, 1000), 5000);
    expect(held.mode).toBe("full");
    expect(canShrink(held)).toBe(true);
    expect(shrink(held).mode).toBe("bar");
  });

  it("stays full when shrunk back while the word is off screen, and becomes the bar once it's back", () => {
    const opened = openFull(after([[0, placed], [0, on]], HOLD_MS));
    const away = onState(opened, off, 1000);
    const shrunk = shrink(away);
    expect(shrunk.mode).toBe("full");
    expect(shrunk.pinned).toBe(false);
    expect(onTick(onState(shrunk, on, 2000), 2000 + HOLD_MS).mode).toBe("bar");
  });

  it("can shrink back while the words are being placed", () => {
    const opened = openFull(start(true));
    expect(canShrink(opened)).toBe(true);
    expect(shrink(opened).mode).toBe("bar");
  });

  it("can't shrink once the words were lost, or when they don't go to the app", () => {
    const opened = openFull(after([[0, placed], [0, on]], HOLD_MS));
    const lost = onState(opened, { state: "lost", reason: "gone" }, 1000);
    expect(canShrink(lost)).toBe(false);
    expect(shrink(lost).mode).toBe("full");
    expect(canShrink(openFull(start(false)))).toBe(false);
  });

  it("stays full once settled, whatever comes next", () => {
    const settled = settle(after([[0, placed], [0, on]], HOLD_MS));
    expect(settled.mode).toBe("full");
    expect(onTick(onState(settled, on, 1000), 5000).mode).toBe("full");
    expect(canShrink(openFull(settled))).toBe(false);
  });
});
