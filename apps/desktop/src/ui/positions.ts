// Where the panel shows, as setup's Panel step and (in phase 2) Settings offer it: next to the text, or a corner.
import type { PanelPosition } from "../tauri";

/** A position that's offered: "pointer" is going (phase 2) and isn't. */
export type Choice = Exclude<PanelPosition, "pointer">;

export const POSITIONS: { value: Choice; label: string; detail?: string }[] = [
  { value: "text", label: "Next to the text", detail: "Just below what you selected" },
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];

/** The picture selected for a saved position: next to the pointer shows as next to the text, where it's going. */
export function shown(position: PanelPosition): Choice {
  return position === "pointer" ? "text" : position;
}

/** The choice an arrow key moves to, as in any radio group (round from the last to the first); null for other keys. */
export function moved(current: Choice, key: string): Choice | null {
  const step = key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  if (step === 0) return null;
  const at = POSITIONS.findIndex((position) => position.value === current);
  return POSITIONS[(at + step + POSITIONS.length) % POSITIONS.length].value;
}
