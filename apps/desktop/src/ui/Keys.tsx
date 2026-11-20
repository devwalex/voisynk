import { shortcutLabel } from "../settings/accelerator";

const MODIFIERS = "⌃⌥⇧⌘";

/** The key caps of a shortcut's label from shortcutLabel: each modifier symbol, then the key ("⌥⇧Space" → ⌥ ⇧ Space). */
export function keyCaps(label: string): string[] {
  const chars = [...label];
  let i = 0;
  while (i < chars.length && MODIFIERS.includes(chars[i])) i++;
  const key = chars.slice(i).join("");
  return [...chars.slice(0, i), ...(key ? [key] : [])];
}

/** A shortcut (an accelerator such as "Alt+Space") as key caps. */
export function Keys({ accelerator }: { accelerator: string }) {
  return (
    <span className="keys">
      {keyCaps(shortcutLabel(accelerator)).map((cap, i) => (
        <kbd key={i}>{cap}</kbd>
      ))}
    </span>
  );
}
