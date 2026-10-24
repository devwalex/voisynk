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

/** ⌘ with these (with or without ⇧) belongs to every app: quit, close, copy, paste, cut, undo, select all, Spotlight, switch app. */
const TAKEN = ["Q", "W", "C", "V", "X", "Z", "A", "Tab", "Space"];

/**
 * The recorder's answer to a key press, e.g. ⌥⇧Space → save "Alt+Shift+Space". A shortcut takes its keys from every
 * app, so it needs ⌃, ⌥ or ⌘ (⇧ alone will do for F1–F24), and can't be one of the ⌘ shortcuts apps already use.
 */
export function recordKey(press: KeyPress): Recorded {
  if (press.key === "Escape") return { kind: "cancel" };
  if (LONE.includes(press.key) || LONE.includes(press.code)) return { kind: "wait" };
  // The physical key, so ⌥ (which changes the character typed) doesn't matter: "KeyR" → "R", "Digit5" → "5".
  const key = press.code.replace(/^Key/, "").replace(/^Digit/, "");
  const modifiers = [press.ctrlKey && "Control", press.altKey && "Alt", press.shiftKey && "Shift", press.metaKey && "Command"]
    .filter((m): m is string => Boolean(m));
  const keys = [...modifiers, key].join("+");
  const functionKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
  if (!press.ctrlKey && !press.altKey && !press.metaKey) {
    if (!press.shiftKey) {
      return { kind: "refused", reason: `${key} alone would take it from every app. Add ${functionKey ? "⇧, " : ""}⌃, ⌥ or ⌘.` };
    }
    if (!functionKey) return { kind: "refused", reason: `⇧ alone would take ${key} from every app. Add ⌃, ⌥ or ⌘.` };
  }
  if (press.metaKey && !press.ctrlKey && !press.altKey && TAKEN.includes(key)) {
    return { kind: "refused", reason: `${shortcutLabel(keys)} is already used by apps.` };
  }
  return { kind: "save", keys };
}

/** "Alt+Shift+Space" → "⌥⇧Space", for showing a shortcut. */
export function shortcutLabel(accelerator: string): string {
  const symbols: Record<string, string> = { Control: "⌃", Alt: "⌥", Shift: "⇧", Command: "⌘", CommandOrControl: "⌘" };
  const parts = accelerator.split("+");
  const key = parts.pop() ?? "";
  return parts.map((part) => symbols[part] ?? part).join("") + key;
}
