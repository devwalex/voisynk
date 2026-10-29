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
  /** Whether the word was last said to be on screen; null until it's said. */
  onScreen: boolean | null;
  /** The user opened the full panel: it stays full until they shrink it back to the bar. */
  pinned: boolean;
  /**
   * Full until the reading ends: its words don't go to the app, couldn't be placed or were lost, or the panel closed
   * or shows a notice.
   */
  settled: boolean;
}

/**
 * A reading whose words go to the app starts as the bar, which waits there (loading on play) while they're placed, so
 * the full panel doesn't show only to shrink away; any other reading is full throughout.
 */
export function start(inApp: boolean): Highlight {
  return { mode: inApp ? "bar" : "full", pending: null, live: false, onScreen: null, pinned: false, settled: !inApp };
}

/** The highlight after `state` arrived at `now` (milliseconds). */
export function onState(highlight: Highlight, state: HighlightState, now: number): Highlight {
  if (highlight.settled) return highlight;
  switch (state.state) {
    case "placed":
      return { ...highlight, live: true };
    case "notPlaced":
    case "lost":
      return settle(highlight);
    case "clicked":
    case "clickMissed":
      return highlight;
    case "onScreen":
    case "offScreen": {
      if (!highlight.live) return highlight;
      const onScreen = state.state === "onScreen";
      if (highlight.pinned) return { ...highlight, onScreen };
      const mode = onScreen ? "bar" : "full";
      if (mode === highlight.mode) return { ...highlight, onScreen, pending: null };
      return { ...highlight, onScreen, pending: { mode, at: now + HOLD_MS } };
    }
  }
}

/** The highlight at `now`: a pending change whose hold is over takes effect. */
export function onTick(highlight: Highlight, now: number): Highlight {
  if (!highlight.pending || now < highlight.pending.at) return highlight;
  return { ...highlight, mode: highlight.pending.mode, pending: null };
}

/** The user opened the full panel: it stays until they shrink it back. */
export function openFull(highlight: Highlight): Highlight {
  return { ...highlight, mode: "full", pending: null, pinned: true };
}

/** Whether the user can shrink the full panel they opened back to the bar: the words are placed, or being placed. */
export function canShrink(highlight: Highlight): boolean {
  return highlight.pinned && !highlight.settled;
}

/** The user shrank the panel back: the bar unless the word is off screen, and the panel follows it again. */
export function shrink(highlight: Highlight): Highlight {
  if (!canShrink(highlight)) return highlight;
  return { ...highlight, mode: highlight.onScreen === false ? "full" : "bar", pending: null, pinned: false };
}

/** Full until the reading ends: the words couldn't be placed or were lost, or the panel closed or shows a notice. */
export function settle(highlight: Highlight): Highlight {
  return { ...highlight, mode: "full", pending: null, live: false, settled: true };
}
