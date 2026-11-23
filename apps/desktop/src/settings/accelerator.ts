import type { Settings, Shortcuts } from "../tauri";

/** The shortcuts a new install has (Rust's Settings::default): ↺ puts one back. */
export const DEFAULT_SHORTCUTS: Shortcuts = { readSelection: "Alt+Space", pickFromScreen: "Alt+Shift+Space" };

/** What ↺ beside `key`'s shortcut says ("Back to ⌥Space"), or null when it is the default already. */
export function resetLabel(shortcuts: Shortcuts, key: keyof Shortcuts): string | null {
  return shortcuts[key] === DEFAULT_SHORTCUTS[key] ? null : `Back to ${shortcutLabel(DEFAULT_SHORTCUTS[key])}`;
}

/** The parts of a key press a shortcut recorder needs (a subset of KeyboardEvent). */
export interface KeyPress {
  key: string;
  code: string;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
}

/** What the recorder does with a key press: stop, keep waiting, save the global-shortcut accelerator, or say no. */
export type Recorded = { kind: "cancel" } | { kind: "wait" } | { kind: "save"; keys: string } | { kind: "refused"; reason: string };

/** Keys that are held with another, never pressed for themselves; Caps Lock and fn count, as they can't be part of a shortcut. */
const LONE = ["Alt", "Shift", "Meta", "Control", "CapsLock", "Fn", "FnLock"];

/** With ⌘ (with or without ⇧) these belong to every app: quit, close, copy, paste, cut, undo and select all; and hide, minimize. */
const APPS = [...["Q", "W", "C", "V", "X", "Z", "A"].flatMap((key) => [`Command+${key}`, `Shift+Command+${key}`]), "Command+H", "Command+M"];

/** And these to macOS: switch app, Spotlight, the screenshots, lock screen and the emoji picker. */
const MACOS = [
  ...["Tab", "Space"].flatMap((key) => [`Command+${key}`, `Shift+Command+${key}`]),
  "Shift+Command+3",
  "Shift+Command+4",
  "Shift+Command+5",
  "Control+Command+Q",
  "Control+Command+Space",
];

/** The keys a global shortcut can be on: those global-hotkey 0.8 both parses and registers on macOS (F1–F20, not F21–F24). */
const USABLE = new Set([
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
  ...["Space", "Enter", "Tab", "Backspace", "Delete", "Home", "End", "PageUp", "PageDown", "Insert"],
  ...["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
  ...Array.from({ length: 20 }, (_, i) => `F${i + 1}`),
  ...Array.from({ length: 10 }, (_, i) => `Numpad${i}`),
  ...["NumpadAdd", "NumpadSubtract", "NumpadMultiply", "NumpadDivide", "NumpadDecimal", "NumpadEnter", "NumpadEqual", "NumLock"],
  ...["Minus", "Equal", "BracketLeft", "BracketRight", "Backslash", "Semicolon", "Quote", "Comma", "Period", "Slash", "Backquote"],
]);

/**
 * The recorder's answer to a key press, e.g. ⌥⇧Space → save "Alt+Shift+Space". A shortcut takes its keys from every
 * app, so it needs ⌃, ⌥ or ⌘ (⇧ alone will do for a function key), and can't be one that apps or macOS already use.
 */
export function recordKey(press: KeyPress): Recorded {
  if (press.key === "Escape") return { kind: "cancel" };
  if (LONE.includes(press.key) || LONE.includes(press.code)) return { kind: "wait" };
  // The physical key, so ⌥ (which changes the character typed) doesn't matter: "KeyR" → "R", "Digit5" → "5".
  const key = press.code.replace(/^Key/, "").replace(/^Digit/, "");
  // The global shortcut would be refused: § (IntlBackslash) on UK and EU keyboards, the input-source keys, and so on.
  if (!USABLE.has(key)) return { kind: "refused", reason: "That key can't be used for a shortcut." };
  const modifiers = [press.ctrlKey && "Control", press.altKey && "Alt", press.shiftKey && "Shift", press.metaKey && "Command"]
    .filter((m): m is string => Boolean(m));
  const keys = [...modifiers, key].join("+");
  const functionKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
  if (!press.ctrlKey && !press.altKey && !press.metaKey) {
    if (!press.shiftKey) {
      return { kind: "refused", reason: `${keyName(key)} alone would take it from every app. Add ${functionKey ? "⇧, " : ""}⌃, ⌥ or ⌘.` };
    }
    if (!functionKey) return { kind: "refused", reason: `⇧ alone would take ${keyName(key)} from every app. Add ⌃, ⌥ or ⌘.` };
  }
  if (APPS.includes(keys)) return { kind: "refused", reason: `${shortcutLabel(keys)} is already used by apps.` };
  if (MACOS.includes(keys)) return { kind: "refused", reason: `${shortcutLabel(keys)} is already used by macOS.` };
  return { kind: "save", keys };
}

/** What's said under the shortcuts when one couldn't be registered, as another app has its keys; else null. */
export function unavailableNotice(settings: Pick<Settings, "shortcuts" | "unavailable">, key: keyof Shortcuts): string | null {
  if (!settings.unavailable?.includes(key)) return null;
  return `${shortcutLabel(settings.shortcuts[key])} is used by another app. Click it and choose another shortcut.`;
}

/** What each shortcut is called on screen. */
const NAMES: Record<keyof Shortcuts, string> = { readSelection: "Read selection", pickFromScreen: "Pick from screen" };

/** Why `keys` can't be the shortcut for `action`: the other shortcut has them (both would answer one press). While
 * recording, both shortcuts are paused, so macOS can't refuse the second one as it did before. */
export function takenByTheOther(shortcuts: Shortcuts, action: keyof Shortcuts, keys: string): string | null {
  const other = action === "readSelection" ? "pickFromScreen" : "readSelection";
  return shortcuts[other] === keys ? `${shortcutLabel(keys)} is already the shortcut for ${NAMES[other]}.` : null;
}

const KEY_NAMES: Record<string, string> = {
  Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'",
  Comma: ",", Period: ".", Slash: "/", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Enter: "↩", Tab: "⇥",
  Backspace: "⌫", Delete: "⌦", Home: "↖", End: "↘", PageUp: "⇞", PageDown: "⇟",
  ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`Numpad${i}`, `Keypad ${i}`])),
  NumpadAdd: "Keypad +", NumpadSubtract: "Keypad -", NumpadMultiply: "Keypad *", NumpadDivide: "Keypad /", NumpadDecimal: "Keypad .",
  NumpadEnter: "Keypad ↩", NumpadEqual: "Keypad =", NumLock: "Clear",
};

/** A key as shown on screen: "BracketLeft" → "[", "ArrowUp" → "↑", "Numpad5" → "Keypad 5"; letters, digits, Space and F-keys as they are.
 * (shortcuts.rs has the same names.) */
export function keyName(key: string): string {
  return KEY_NAMES[key] ?? key;
}

/** "Alt+Shift+Space" → "⌥⇧Space", for showing a shortcut. */
export function shortcutLabel(accelerator: string): string {
  const symbols: Record<string, string> = { Control: "⌃", Alt: "⌥", Shift: "⇧", Command: "⌘", CommandOrControl: "⌘" };
  const parts = accelerator.split("+");
  const key = parts.pop() ?? "";
  return parts.map((part) => symbols[part] ?? part).join("") + keyName(key);
}
