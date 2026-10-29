// Whether the panel shows in full or as the small bar, from what the highlight in the app says (spec:
// docs/superpowers/specs/2026-10-29-in-place-highlight-design.md, "Bar or panel").
import type { HighlightState } from "../tauri";

/** How long the word must stay on (or off) screen before the panel changes, so a quick scroll doesn't flicker it. */
export const HOLD_MS = 500;

export type PanelMode = "full" | "bar";

export interface Highlight {
  mode: PanelMode;
  /** A change waiting for its state to hold: the mode it leads to, and from when. */
  pending: { mode: PanelMode; at: number } | null;
  /** The words are placed in the app. */
  live: boolean;
  /** The words couldn't be placed, were lost, or the user opened the full panel: full until the reading ends. */
  settled: boolean;
}

/** Each reading starts with the full panel. */
export const START: Highlight = { mode: "full", pending: null, live: false, settled: false };

/** The highlight after `state` arrived at `now` (milliseconds). */
export function onState(highlight: Highlight, state: HighlightState, now: number): Highlight {
  if (highlight.settled) return highlight;
  switch (state.state) {
    case "placed":
      return { ...highlight, live: true };
    case "notPlaced":
    case "lost":
      return { mode: "full", pending: null, live: false, settled: true };
    case "onScreen":
    case "offScreen": {
      if (!highlight.live) return highlight;
      const mode = state.state === "onScreen" ? "bar" : "full";
      if (mode === highlight.mode) return { ...highlight, pending: null };
      return { ...highlight, pending: { mode, at: now + HOLD_MS } };
    }
  }
}

/** The highlight at `now`: a pending change whose hold is over takes effect. */
export function onTick(highlight: Highlight, now: number): Highlight {
  if (!highlight.pending || now < highlight.pending.at) return highlight;
  return { ...highlight, mode: highlight.pending.mode, pending: null };
}

/** The user opened the full panel: it stays for the rest of the reading. */
export function openFull(highlight: Highlight): Highlight {
  return { ...highlight, mode: "full", pending: null, settled: true };
}
