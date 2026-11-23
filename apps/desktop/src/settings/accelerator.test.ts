import { describe, expect, it } from "vitest";
import { DEFAULT_SHORTCUTS, keyName, recordKey, resetLabel, shortcutLabel, takenByTheOther, unavailableNotice } from "./accelerator";

const press = (code: string, key: string, mods: Partial<Record<"altKey" | "shiftKey" | "metaKey" | "ctrlKey", boolean>> = {}) => ({
  code,
  key,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  ...mods,
});

describe("recordKey", () => {
  it("saves a key with its modifiers", () => {
    expect(recordKey(press("Space", " ", { altKey: true }))).toEqual({ kind: "save", keys: "Alt+Space" });
    expect(recordKey(press("Space", " ", { altKey: true, shiftKey: true }))).toEqual({ kind: "save", keys: "Alt+Shift+Space" });
    expect(recordKey(press("KeyR", "®", { altKey: true, metaKey: true }))).toEqual({ kind: "save", keys: "Alt+Command+R" });
    expect(recordKey(press("Digit5", "5", { ctrlKey: true }))).toEqual({ kind: "save", keys: "Control+5" });
    expect(recordKey(press("ArrowUp", "ArrowUp", { ctrlKey: true }))).toEqual({ kind: "save", keys: "Control+ArrowUp" });
  });

  it("saves ⇧ alone only with a function key", () => {
    expect(recordKey(press("F5", "F5", { shiftKey: true }))).toEqual({ kind: "save", keys: "Shift+F5" });
    expect(recordKey(press("KeyR", "R", { shiftKey: true }))).toEqual({
      kind: "refused",
      reason: "⇧ alone would take R from every app. Add ⌃, ⌥ or ⌘.",
    });
  });

  it("refuses a key with no modifier", () => {
    // Refused rather than waited on: a whole key was pressed, and saying why beats a field that seems not to hear it.
    expect(recordKey(press("Space", " "))).toEqual({ kind: "refused", reason: "Space alone would take it from every app. Add ⌃, ⌥ or ⌘." });
    expect(recordKey(press("F5", "F5"))).toEqual({ kind: "refused", reason: "F5 alone would take it from every app. Add ⇧, ⌃, ⌥ or ⌘." });
  });

  it("refuses the ⌘ shortcuts apps already use", () => {
    expect(recordKey(press("KeyQ", "q", { metaKey: true }))).toEqual({ kind: "refused", reason: "⌘Q is already used by apps." });
    expect(recordKey(press("KeyZ", "z", { metaKey: true, shiftKey: true }))).toEqual({ kind: "refused", reason: "⇧⌘Z is already used by apps." });
    expect(recordKey(press("Space", " ", { metaKey: true })).kind).toBe("refused");
    expect(recordKey(press("Tab", "Tab", { metaKey: true })).kind).toBe("refused");
    expect(recordKey(press("KeyQ", "œ", { metaKey: true, altKey: true }))).toEqual({ kind: "save", keys: "Alt+Command+Q" });
  });

  it("refuses the shortcuts macOS uses", () => {
    expect(recordKey(press("Digit4", "$", { metaKey: true, shiftKey: true }))).toEqual({
      kind: "refused",
      reason: "⇧⌘4 is already used by macOS.",
    });
    expect(recordKey(press("KeyQ", "q", { metaKey: true, ctrlKey: true }))).toEqual({ kind: "refused", reason: "⌃⌘Q is already used by macOS." });
    expect(recordKey(press("Space", " ", { metaKey: true, ctrlKey: true })).kind).toBe("refused");
    expect(recordKey(press("KeyH", "h", { metaKey: true }))).toEqual({ kind: "refused", reason: "⌘H is already used by apps." });
    expect(recordKey(press("KeyM", "m", { metaKey: true })).kind).toBe("refused");
    expect(recordKey(press("Digit4", "4", { metaKey: true, altKey: true }))).toEqual({ kind: "save", keys: "Alt+Command+4" });
  });

  it("saves only keys the global shortcuts can use", () => {
    expect(recordKey(press("Semicolon", ";", { altKey: true }))).toEqual({ kind: "save", keys: "Alt+Semicolon" });
    expect(recordKey(press("Numpad7", "7", { ctrlKey: true }))).toEqual({ kind: "save", keys: "Control+Numpad7" });
    const unusable = { kind: "refused", reason: "That key can't be used for a shortcut." };
    expect(recordKey(press("IntlBackslash", "§", { altKey: true }))).toEqual(unusable);
    expect(recordKey(press("Lang1", "Lang1", { ctrlKey: true }))).toEqual(unusable);
    expect(recordKey(press("", "Unidentified", { altKey: true }))).toEqual(unusable);
    expect(recordKey(press("F21", "F21", { altKey: true }))).toEqual(unusable); // macOS registers F1–F20 only
  });

  it("cancels on Esc", () => {
    expect(recordKey(press("Escape", "Escape"))).toEqual({ kind: "cancel" });
  });

  it("waits while only modifiers, Caps Lock or fn are pressed", () => {
    expect(recordKey(press("AltLeft", "Alt", { altKey: true }))).toEqual({ kind: "wait" });
    expect(recordKey(press("MetaRight", "Meta", { metaKey: true, shiftKey: true }))).toEqual({ kind: "wait" });
    expect(recordKey(press("CapsLock", "CapsLock"))).toEqual({ kind: "wait" });
    expect(recordKey(press("Fn", "Fn"))).toEqual({ kind: "wait" });
  });
});

describe("shortcutLabel", () => {
  it("shows modifiers as symbols", () => {
    expect(shortcutLabel("Alt+Shift+Space")).toBe("⌥⇧Space");
    expect(shortcutLabel("Control+Command+R")).toBe("⌃⌘R");
  });

  it("shows keys as symbols, never their code names", () => {
    expect(shortcutLabel("Alt+BracketLeft")).toBe("⌥[");
    expect(shortcutLabel("Control+Alt+ArrowUp")).toBe("⌃⌥↑");
    expect(shortcutLabel("Alt+Numpad5")).toBe("⌥Keypad 5");
    expect(shortcutLabel("Alt+NumpadEnter")).toBe("⌥Keypad ↩");
    expect(shortcutLabel("Alt+NumLock")).toBe("⌥Clear");
  });
});

describe("keyName", () => {
  it("maps punctuation, arrows, editing and keypad keys, and leaves the rest", () => {
    const names: Record<string, string> = {
      Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'",
      Comma: ",", Period: ".", Slash: "/", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Enter: "↩", Tab: "⇥",
      Backspace: "⌫", Delete: "⌦", Home: "↖", End: "↘", PageUp: "⇞", PageDown: "⇟", Numpad0: "Keypad 0", Numpad9: "Keypad 9",
      NumpadAdd: "Keypad +", NumpadSubtract: "Keypad -", NumpadMultiply: "Keypad *", NumpadDivide: "Keypad /",
      NumpadDecimal: "Keypad .", NumpadEnter: "Keypad ↩", NumpadEqual: "Keypad =", NumLock: "Clear",
    };
    for (const [code, name] of Object.entries(names)) expect(keyName(code)).toBe(name);
    for (const same of ["R", "5", "Space", "F12", "Insert"]) expect(keyName(same)).toBe(same);
  });

  it("is used in the recorder's refusals", () => {
    expect(recordKey(press("BracketLeft", "["))).toEqual({
      kind: "refused",
      reason: "[ alone would take it from every app. Add ⌃, ⌥ or ⌘.",
    });
    expect(recordKey(press("ArrowUp", "ArrowUp", { shiftKey: true }))).toEqual({
      kind: "refused",
      reason: "⇧ alone would take ↑ from every app. Add ⌃, ⌥ or ⌘.",
    });
  });
});

describe("unavailableNotice", () => {
  const shortcuts = { readSelection: "Alt+Space", pickFromScreen: "Control+Alt+P" };

  it("says under a shortcut's row that another app uses its keys", () => {
    const settings = { shortcuts, unavailable: ["readSelection" as const] };
    expect(unavailableNotice(settings, "readSelection")).toBe("⌥Space is used by another app. Click it and choose another shortcut.");
    expect(unavailableNotice(settings, "pickFromScreen")).toBeNull();
    expect(unavailableNotice({ shortcuts, unavailable: ["pickFromScreen"] }, "pickFromScreen")).toBe(
      "⌃⌥P is used by another app. Click it and choose another shortcut.",
    );
  });

  it("says nothing when every shortcut is registered", () => {
    expect(unavailableNotice({ shortcuts, unavailable: [] }, "readSelection")).toBeNull();
    expect(unavailableNotice({ shortcuts }, "pickFromScreen")).toBeNull();
  });
});

describe("takenByTheOther", () => {
  const shortcuts = { readSelection: "Alt+Space", pickFromScreen: "Alt+Shift+Space" };

  it("refuses the other shortcut's keys, saying which one has them", () => {
    expect(takenByTheOther(shortcuts, "readSelection", "Alt+Shift+Space")).toBe("⌥⇧Space is already the shortcut for Pick from screen.");
    expect(takenByTheOther(shortcuts, "pickFromScreen", "Alt+Space")).toBe("⌥Space is already the shortcut for Read selection.");
  });

  it("takes its own keys again, and any others", () => {
    expect(takenByTheOther(shortcuts, "readSelection", "Alt+Space")).toBeNull();
    expect(takenByTheOther(shortcuts, "readSelection", "Control+Alt+R")).toBeNull();
  });
});

describe("the defaults and ↺", () => {
  it("are ⌥Space and ⌥⇧Space, as Rust's Settings::default", () => {
    expect(DEFAULT_SHORTCUTS).toEqual({ readSelection: "Alt+Space", pickFromScreen: "Alt+Shift+Space" });
  });

  it("offer ↺ only for a shortcut that isn't its default, saying what it goes back to", () => {
    const shortcuts = { readSelection: "Control+Alt+R", pickFromScreen: "Alt+Shift+Space" };
    expect(resetLabel(shortcuts, "readSelection")).toBe("Back to ⌥Space");
    expect(resetLabel(shortcuts, "pickFromScreen")).toBeNull();
  });
});
