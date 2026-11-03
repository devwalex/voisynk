// Lines the app adds to the engine log (~/Library/Logs/Voisynk/engine.log, or "Voisynk Dev" under tauri dev), so each
// reading is easy to find among the engine's own lines: a header where a reading starts, a note when the voice changes
// or the engine restarts, and how the highlight in the app went.
import type { HighlightState } from "../tauri";

/** How much of a reading its header quotes. */
const QUOTE_LENGTH = 70;

function clock(now: Date): string {
  return [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}

/** "from Safari", or "from the clipboard" / "from the screen" for the panel's two non-app sources. */
function from(source: string): string {
  if (source === "Clipboard") return "from the clipboard";
  if (source === "Screen") return "from the screen";
  if (!source.trim()) return "from an app";
  return `from ${source}`;
}

/** The header of a new reading: a blank line, then when, from where, in which voice, how long and how it starts. */
export function readingHeader(now: Date, source: string, voice: string, text: string): string {
  const flat = text.split(/\s+/).filter(Boolean).join(" ");
  const start = flat.length > QUOTE_LENGTH ? `${flat.slice(0, QUOTE_LENGTH)}…` : flat;
  const length = text.length.toLocaleString("en-US");
  return `\n── ${clock(now)} · New reading ${from(source)} · ${voice} · ${length} characters ──\n   "${start}"`;
}

/** The note when the voice changes: the same text is read again, from the same place. */
export function voiceChange(now: Date, voice: string): string {
  return `── ${clock(now)} · Same text, now in the voice ${voice} ──`;
}

/** The note saying how the highlight in the app went: placed (which way, and how taking the app's selection away
 * went, when there was one: a screen pick has none), not placed or lost (why), or an ⌥-click left to the app (why).
 * Null for on and off screen, which change too often to log, and for a word clicked. */
export function highlightNote(now: Date, state: HighlightState): string | null {
  const said =
    state.state === "placed"
      ? `placed with ${state.way} (${state.words} words, ${state.unmatched} unmatched${state.selection ? `; selection ${state.selection}` : ""})`
      : state.state === "notPlaced"
        ? `not placed (${state.reason})`
        : state.state === "lost"
          ? `lost (${state.reason})`
          : state.state === "clickMissed"
            ? `⌥-click left to the app (${state.reason})`
            : null;
  return said && `── ${clock(now)} · Highlight in the app: ${said} ──`;
}

/** The note when the engine restarted under a reading: the same text is made again, read from the same place. */
export function engineRestarted(now: Date): string {
  return `── ${clock(now)} · The speech engine restarted; same text, same place ──`;
}
