/** The parts of a key press a shortcut recorder needs (a subset of KeyboardEvent). */
export interface KeyPress {
  key: string;
  code: string;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
}

/**
 * The global-shortcut accelerator for a key press, e.g. ⌥⇧Space → "Alt+Shift+Space", or null while only
 * modifiers are held or without any modifier (a bare key would take that key from every app).
 */
export function accelerator(press: KeyPress): string | null {
  if (["Alt", "Shift", "Meta", "Control"].includes(press.key)) return null;
  const modifiers = [press.ctrlKey && "Control", press.altKey && "Alt", press.shiftKey && "Shift", press.metaKey && "Command"]
    .filter((m): m is string => Boolean(m));
  if (modifiers.length === 0) return null;
  // The physical key, so ⌥ (which changes the character typed) doesn't matter: "KeyR" → "R", "Digit5" → "5".
  const key = press.code.replace(/^Key/, "").replace(/^Digit/, "");
  return [...modifiers, key].join("+");
}

/** "Alt+Shift+Space" → "⌥⇧Space", for showing a shortcut. */
export function shortcutLabel(accelerator: string): string {
  const symbols: Record<string, string> = { Control: "⌃", Alt: "⌥", Shift: "⇧", Command: "⌘", CommandOrControl: "⌘" };
  const parts = accelerator.split("+");
  const key = parts.pop() ?? "";
  return parts.map((part) => symbols[part] ?? part).join("") + key;
}
