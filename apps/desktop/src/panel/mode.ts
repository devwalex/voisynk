// Whether the panel shows in full or as the small bar, from what the highlight in the app says (spec:
// docs/superpowers/specs/2026-10-29-in-place-highlight-design.md, "Bar or panel").
import type { HighlightState } from "../tauri";

/** How long the word must stay on (or off) screen before the panel changes, so a quick scroll doesn't flicker it. */
export const HOLD_MS = 500;

/** How long the panel stays as the bar after a reading ends, before it closes on its own (unless it's touched). */
export const CLOSE_AFTER_END_MS = 5000;

export type PanelMode = "full" | "bar";

export interface Highlight {
  mode: PanelMode;
  /** A change waiting for its state to hold: the mode it leads to, and from when. */
  pending: { mode: PanelMode; at: number } | null;
  /** The words are placed in the app. */
  live: boolean;
  /** Whether the word was last said to be on screen; null until it's said. */
  onScreen: boolean | null;
  /** The user opened the full panel: it stays full until they shrink it to the bar. */
  pinned: boolean;
  /**
   * The word no longer moves the panel (full unless the user shrinks it): the reading's words don't go to the app,
   * couldn't be placed or were lost, or the panel closed or shows a notice.
   */
  settled: boolean;
  /** Its words weren't placed at the start and the helper is still trying: a late "placed" brings them back. */
  late: boolean;
}

/**
 * A reading whose words go to the app starts as the bar, which waits there (loading on play) while they're placed, so
 * the full panel doesn't show only to shrink away; any other reading is full throughout.
 */
export function start(inApp: boolean): Highlight {
  return { mode: inApp ? "bar" : "full", pending: null, live: false, onScreen: null, pinned: false, settled: !inApp, late: false };
}

/** The highlight after `state` arrived at `now` (milliseconds). */
export function onState(highlight: Highlight, state: HighlightState, now: number): Highlight {
  if (highlight.late && state.state === "placed") return { ...highlight, settled: false, late: false, live: true };
  // The helper gave up trying.
  if (highlight.late && state.state === "notPlaced") return { ...highlight, late: state.retrying === true };
  if (highlight.settled) return highlight;
  switch (state.state) {
    case "placed":
      return { ...highlight, live: true };
    case "notPlaced":
      return { ...settle(highlight), late: state.retrying === true };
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

/**
 * The user shrank the panel to the bar, which they can do in any reading: a reading in the app follows its word on
 * and off screen again, and any other stays the bar until they open it.
 */
export function shrink(highlight: Highlight): Highlight {
  return { ...highlight, mode: "bar", pending: null, pinned: false };
}

/** The reading ended: the bar, which the word no longer moves (the user can still open it), until it closes. */
export function finish(highlight: Highlight): Highlight {
  return { ...highlight, mode: "bar", pending: null, pinned: false, settled: true, late: false };
}

/** After a reading ends (`ended`), in how many milliseconds the panel closes; null when it doesn't (`touched`). */
export function closeAfterEnd(ended: boolean, touched: boolean): number | null {
  return ended && !touched ? CLOSE_AFTER_END_MS : null;
}

/**
 * Full, and the word no longer moves it: the words couldn't be placed or were lost, or the panel closed or shows a
 * notice.
 */
export function settle(highlight: Highlight): Highlight {
  return { ...highlight, mode: "full", pending: null, live: false, settled: true, late: false };
}
