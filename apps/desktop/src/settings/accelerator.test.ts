import { describe, expect, it } from "vitest";
import { accelerator, shortcutLabel } from "./accelerator";

const press = (code: string, key: string, mods: Partial<Record<"altKey" | "shiftKey" | "metaKey" | "ctrlKey", boolean>> = {}) => ({
  code,
  key,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  ...mods,
});

describe("accelerator", () => {
  it("names a key with its modifiers", () => {
    expect(accelerator(press("Space", " ", { altKey: true }))).toBe("Alt+Space");
    expect(accelerator(press("Space", " ", { altKey: true, shiftKey: true }))).toBe("Alt+Shift+Space");
    expect(accelerator(press("KeyR", "®", { altKey: true, metaKey: true }))).toBe("Alt+Command+R");
    expect(accelerator(press("Digit5", "5", { ctrlKey: true }))).toBe("Control+5");
  });

  it("waits while only modifiers are held, and refuses a key without one", () => {
    expect(accelerator(press("AltLeft", "Alt", { altKey: true }))).toBeNull();
    expect(accelerator(press("KeyR", "r"))).toBeNull();
  });
});

describe("shortcutLabel", () => {
  it("shows modifiers as symbols", () => {
    expect(shortcutLabel("Alt+Shift+Space")).toBe("⌥⇧Space");
    expect(shortcutLabel("Control+Command+R")).toBe("⌃⌘R");
  });
});
