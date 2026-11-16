// What the report window shows and does, apart from React: the report as it will be sent (with the person's note at
// its end, as they type it), Cancel or Not now, and Send, which stores the report for the sender and says it's sent.
import type { Preview } from "../tauri";

/** The most of a note a report takes, in characters (report.rs NOTE_LIMIT). */
export const NOTE_LIMIT = 1000;
/** What the window says once Send has stored the report, online or not; it then closes after CLOSE_AFTER ms. */
export const SENT = "Report sent. Thank you.";
export const CLOSE_AFTER = 2000;
/** What Send says when the problem is no longer among the last 20 (report.rs TOO_OLD). */
export const TOO_OLD = "This problem is too old to report. If it happens again, report it then.";

export type ReportView =
  /** Nothing asked for yet. */
  | { state: "loading" }
  /** A report to send: `crash` asks about the last run, with Not now. `error`: Send couldn't store it. */
  | { state: "open"; problem: number; message: string; text: string; crash: boolean; note: string; error: string | null; sending: boolean }
  | { state: "sent" }
  | { state: "tooOld"; message: string };

/** Spaces as Rust's trim takes them (Unicode's White_Space), not JavaScript's: report.rs trims the note it stores. */
const SPACES = "[\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
const LEADING = new RegExp(`^${SPACES}+`, "u");
const TRAILING = new RegExp(`${SPACES}+$`, "u");

/** The note as a report takes it: without the spaces around it, its first 1,000 characters. */
function kept(note: string): string {
  return [...note.replace(LEADING, "").replace(TRAILING, "")].slice(0, NOTE_LIMIT).join("").replace(TRAILING, "");
}

/** The report exactly as it will be sent: the preview, then the note once there is one (report.rs Report::text). */
export function reportText(text: string, note: string): string {
  const said = kept(note);
  return said ? `${text}\n\n── Your note ──\n${said}` : text;
}

/** The window for what report_preview gave. */
export function opened(preview: Preview): ReportView {
  switch (preview.state) {
    case "shown":
      return { state: "open", problem: preview.problem, message: preview.message, text: preview.text, crash: preview.crash, note: "", error: null, sending: false };
    case "tooOld":
      return { state: "tooOld", message: preview.message };
    case "nothing":
      return { state: "loading" };
  }
}

/** The note as typed, up to 1,000 characters. */
export function typed(view: ReportView, note: string): ReportView {
  return view.state === "open" ? { ...view, note: [...note].slice(0, NOTE_LIMIT).join("") } : view;
}

/** Send: `sendReport` stores the report for the sender and returns at once, whether or not the Mac is online. Sent,
 * or the window again with what went wrong. */
export async function send(view: ReportView, sendReport: (problem: number, note: string) => Promise<void>): Promise<ReportView> {
  if (view.state !== "open") return view;
  try {
    await sendReport(view.problem, view.note);
    return { state: "sent" };
  } catch (err) {
    // Gone from the last 20 since it was shown: nothing left to send (report.rs TOO_OLD).
    if (err === TOO_OLD) return { state: "tooOld", message: TOO_OLD };
    return { ...view, error: typeof err === "string" ? err : "Couldn't send the report. Try again.", sending: false };
  }
}

/** The window's buttons: Cancel (Not now after a crash), and whether Send is there. */
export function buttons(view: ReportView): { dismiss: "Cancel" | "Not now"; send: boolean } {
  return { dismiss: view.state === "open" && view.crash ? "Not now" : "Cancel", send: view.state === "open" };
}
