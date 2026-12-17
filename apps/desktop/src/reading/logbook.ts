// Lines the app adds to the engine log (~/Library/Logs/Voisynk/engine.log, or "Voisynk Dev" under tauri dev), so each
// reading is easy to find among the engine's own lines: a header where a reading starts, a note when the voice changes
// or the engine restarts, and how the highlight in the app went.
import type { HighlightState } from "../tauri";
import { describe } from "./describe";

/** How much of a reading its header quotes. */
const QUOTE_LENGTH = 70;

export function clock(now: Date): string {
  return [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}

/** `text` on one line: control characters become spaces (as the engine's quote has them), and runs of spaces one. */
function flat(text: string): string {
  return text.replace(/\p{Cc}/gu, " ").split(/\s+/).filter(Boolean).join(" ");
}

/** `text` as it goes between « and »: its own « and » become ‹ and ›, so it can't end the mark early. */
function marked(text: string): string {
  return text.replaceAll("«", "‹").replaceAll("»", "›");
}

/** "from Safari", or "from the clipboard" / "from the screen" for the panel's two non-app sources. */
function from(source: string): string {
  if (source === "Clipboard") return "from the clipboard";
  if (source === "Screen") return "from the screen";
  if (!source.trim()) return "from an app";
  // A file's name can say what was read: marked, as the text is, so a report leaves it out.
  if (source.startsWith("the file ")) return `from the file «${marked(flat(source.slice("the file ".length)))}»`;
  return `from ${source}`;
}

/** The header of a new reading: a blank line, then when, from where, in which voice and how long; how it starts,
 * between « and » (a report leaves out what's between them, and this whole line); and what kind of text it is, which
 * a report keeps. Inside the quote, « and » become ‹ and ›, so the text can't end the mark early. */
export function readingHeader(now: Date, source: string, voice: string, text: string): string {
  // Control characters become spaces, as the engine's quote has them.
  const quoted = marked(flat(text));
  // By code points, as the engine counts: a cut through an emoji would leave half of it in the log.
  const points = [...quoted];
  const start = points.length > QUOTE_LENGTH ? `${points.slice(0, QUOTE_LENGTH).join("")}…` : quoted;
  const length = [...text].length.toLocaleString("en-US");
  return `\n── ${clock(now)} · New reading ${from(source)} · ${voice} · ${length} characters ──\n   «${start}»\n   ${describe(text)}`;
}

/** The note when the voice changes: the same text is read again, from the same place. */
export function voiceChange(now: Date, voice: string): string {
  return `── ${clock(now)} · Same text, now in the voice ${voice} ──`;
}

/** The note saying how the highlight in the app went: placed (which way, how taking the app's selection away went,
 * when there was one: a screen pick has none, and how long after the start, when placed late), not placed (why, and
 * whether the helper keeps trying) or lost (why), or an ⌥-click left to the app (why). Null for on and off screen,
 * which change too often to log, and for a word clicked. */
export function highlightNote(now: Date, state: HighlightState): string | null {
  const said =
    state.state === "placed"
      ? `placed ${state.after === undefined ? "" : `late, after ${state.after.toFixed(1)} s, `}with ${state.way} (${state.words} words, ${state.unmatched} unmatched${state.selection ? `; selection ${state.selection}` : ""})`
      : state.state === "notPlaced"
        ? state.retrying
          ? `not placed yet (${state.reason}); trying again for 30 s`
          : `not placed (${state.reason})`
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
