// Where the panel shows, as setup's Panel step and Settings' General tab offer it: next to the text, or a corner.
import type { PanelPosition } from "../tauri";

export type Choice = PanelPosition;

export const POSITIONS: { value: Choice; label: string; detail?: string }[] = [
  { value: "text", label: "Next to the text", detail: "Just below what you selected" },
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];

/** The choice an arrow key moves to, as in any radio group (round from the last to the first); null for other keys. */
export function moved(current: Choice, key: string): Choice | null {
  const step = key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  if (step === 0) return null;
  const at = POSITIONS.findIndex((position) => position.value === current);
  return POSITIONS[(at + step + POSITIONS.length) % POSITIONS.length].value;
}
