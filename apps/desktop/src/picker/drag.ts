import type { Rect } from "../tauri";

/** The box between two corners of a drag, whichever way it went; null when it's too small to be a choice. */
export function dragBox(from: { x: number; y: number }, to: { x: number; y: number }, minimum = 4): Rect | null {
  const width = Math.abs(to.x - from.x);
  const height = Math.abs(to.y - from.y);
  if (width < minimum || height < minimum) return null;
  return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width, height };
}
