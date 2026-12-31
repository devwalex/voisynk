// A shortcut (an accelerator such as "Alt+Shift+Space", as facts.shortcuts and the app keep them) written out the
// ways the pages show it.

const keys = (accelerator: string) => accelerator.split("+");
const symbol: Record<string, string> = { Control: "⌃", Alt: "⌥", Shift: "⇧", Command: "⌘" };
const name: Record<string, string> = { Control: "Control", Alt: "Option", Shift: "Shift", Command: "Command" };

/** "⌥⇧Space", as the app's menu shows it (its shortcutLabel). */
export const menuLabel = (a: string) => keys(a).map((k) => symbol[k] ?? k).join("");
/** "⌥ ⇧ Space", as a shortcut field in Settings shows it. */
export const fieldLabel = (a: string) => keys(a).map((k) => symbol[k] ?? k).join(" ");
/** "Option ⌥ + Shift ⇧ + Space" in a sentence; with plus false, "Option ⌥ Shift ⇧ Space". */
export const spoken = (a: string, plus = true) => keys(a).map((k) => (symbol[k] ? `${name[k]} ${symbol[k]}` : k)).join(plus ? " + " : " ");
