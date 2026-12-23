// The app's side of the window ↔ app boundary: typed wrappers for the commands and events in src-tauri/src/lib.rs.
import { invoke } from "@tauri-apps/api/core";
import type { Log } from "./reading/plain";

/** Setup's steps: installing the engine's Python environment, then downloading its files. */
export type SetupStep = "environment" | "files";

/** What a reportable problem is (report.rs Kind): it groups reports. Only failures that shouldn't happen have one. */
export type ProblemKind =
  | "engine-stopped"
  | "engine-start"
  | "engine-setup"
  | "engine-remove-old"
  | "missing-part"
  | "engine-read"
  | "audio-play"
  | "cache-read"
  | "cache-clear"
  | "voices"
  | "voice-download"
  | "update-verify"
  | "update-get"
  | "helper-selection"
  | "helper-screen"
  | "helper-permissions"
  | "settings-load"
  | "voice-status"
  | "launch-at-login"
  | "crash";

/** A failure carries the problem it was logged as (`problem`), when it can be reported; null: no Report button. */
export type EngineStatus =
  /** Setting the engine up; for the files, `done` of `total` bytes. `update`: an earlier install existed. */
  | { state: "installing"; step: SetupStep; done: number; total: number; update: boolean }
  | { state: "installFailed"; error: string; problem?: number | null }
  /** Setup couldn't reach the internet: it runs again by itself once the Mac is online. */
  | { state: "waitingForInternet"; update: boolean }
  | { state: "starting" }
  | { state: "ready"; url: string; key: string }
  | { state: "stopped" }
  | { state: "failed"; error: string; problem?: number | null };

export interface Shortcuts {
  readSelection: string;
  pickFromScreen: string;
}

/** Where the panel goes: a corner of the screen. */
export type PanelPosition = "top-left" | "top-right" | "bottom-left" | "bottom-right";

/** How the spoken word is drawn on the app's text. */
export type HighlightStyle = "fill" | "underline" | "outline";

/** Highlighting the spoken word in place, on the text of the app a selection came from. */
export interface HighlightSettings {
  enabled: boolean;
  style: HighlightStyle;
  /** "#rrggbb". */
  color: string;
  /** A faint band over the current sentence. */
  sentenceBand: boolean;
}

export interface Settings {
  voice: string;
  speed: number;
  shortcuts: Shortcuts;
  /** The engine's --device. */
  device: "auto" | "cpu" | "mps";
  launchAtLogin: boolean;
  /** Start reading as soon as text is picked or opened. */
  autoplay: boolean;
  panelPosition: PanelPosition;
  highlight: HighlightSettings;
  /** Look for a new version at launch and every 6 hours. */
  checkForUpdates: boolean;
  /** The shortcuts that couldn't be registered, as another app has their keys: from Rust, never saved. */
  unavailable?: (keyof Shortcuts)[];
}

/** What Settings shows about updates (updates.rs UpdateState). */
export type UpdateState =
  | { state: "unknown" }
  | { state: "checking" }
  | { state: "upToDate" }
  | { state: "available"; version: string; notes: string }
  /** `percent` once the download's size is known. */
  | { state: "downloading"; version: string; percent: number | null }
  /** Downloaded: the new version's speech engine is being set up beside the one in use. */
  | { state: "preparing"; version: string }
  /** Installed: Voisynk restarts when no window is reading aloud. */
  | { state: "waitingForReading"; version: string }
  /** `version`: the update being installed when it failed; null for a failed check. `problem`: as for EngineStatus. */
  | { state: "failed"; error: string; version: string | null; problem?: number | null };

/** Core's Range in the copied text, as the highlight in the app takes it. */
export interface Span {
  start: number;
  end: number;
}

/** What the highlight in the app says. */
export type HighlightState =
  /** `selection`: how taking the app's selection away went ("removed with ←", "kept (why)"). `after`: placed after
   * the start, this many seconds in. */
  | { state: "placed"; way: string; words: number; unmatched: number; selection: string; after?: number }
  /** `retrying`: not placed at the start, and the helper keeps trying for 30 s (a late "placed" may follow). */
  | { state: "notPlaced"; reason: string; retrying?: boolean }
  | { state: "onScreen" }
  | { state: "offScreen" }
  | { state: "lost"; reason: string }
  /** The user ⌥-clicked this word of the text in the app: the panel reads from there. */
  | { state: "clicked"; word: Span }
  /** An ⌥-click the helper left to the app, and why. */
  | { state: "clickMissed"; reason: string };

/** A "highlight-state" event: what a highlight session says, and which session (the panel ignores another reading's). */
export type HighlightEvent = HighlightState & { session: number };

export interface Permissions {
  accessibility: boolean;
  screenRecording: boolean;
}

/** Why the macOS helper gave no result: a missing permission (code "accessibility" or "screen-recording"), or a failure,
 * with the problem it was logged as (`problem`, as for EngineStatus). */
export type HelperError = ({ kind: "permission"; code: string; error: string } | { kind: "failed"; error: string }) & {
  problem?: number | null;
};

/** Text for the panel to read ("read" event). */
export interface ReadPayload {
  text: string;
  format: "text" | "markdown";
  source: string;
  /** The highlight-in-the-app session this reading's words go to, if it has one. */
  highlight: number | null;
  /** When the shortcut was pressed or the box drawn, in ms since the epoch (for the timings in the log). */
  asked: number | null;
}

/** What the report window shows (report_preview): the report as it will be sent, without the note; that the problem is
 * too old to report; or nothing asked for yet. `crash`: it's about the last run quitting unexpectedly. */
export type Preview =
  | { state: "shown"; problem: number; message: string; text: string; crash: boolean }
  | { state: "tooOld"; message: string }
  | { state: "nothing" };

/** A box in points. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const commands = {
  engineStatus: () => invoke<EngineStatus>("engine_status"),
  /** Restarts the engine, or retries a setup that failed. */
  restartEngine: () => invoke<void>("restart_engine"),
  /** Installs the engine's environment again, then starts it. */
  repairEngine: () => invoke<void>("repair_engine"),
  /** Removes Voisynk and everything it saved, then quits; rejects if it couldn't start (the app stays open). */
  uninstall: () => invoke<void>("uninstall"),
  logNote: (text: string) => invoke<void>("log_note", { text }),
  /** Logs a failure that shouldn't happen: its id, or null in a build that can't report. */
  logProblem: (kind: ProblemKind, shown: string, detail: string) => invoke<number | null>("log_problem", { kind, shown, detail }),
  /** Opens the report window for problem `problem`. */
  openReport: (problem: number) => invoke<void>("open_report", { problem }),
  /** The report for `problem` (null: the one the window was opened for), as it will be sent. */
  reportPreview: (problem: number | null) => invoke<Preview>("report_preview", { problem }),
  /** Stores the report with the note for sending, and returns at once; rejects with what to say if it couldn't. */
  sendReport: (problem: number, note: string) => invoke<void>("send_report", { problem, note }),
  getSettings: () => invoke<Settings>("get_settings"),
  /** Rejects with { error, problem, settings } when a change couldn't be applied: `settings` is what was saved. */
  updateSettings: (next: Settings) => invoke<Settings>("update_settings", { next }),
  /** While Settings or setup records a shortcut: both are unregistered, so pressing one is recorded rather than run. */
  pauseShortcuts: () => invoke<void>("pause_shortcuts"),
  /** Registers them again when recording stops (Rust also does it when Settings or setup closes). */
  resumeShortcuts: () => invoke<void>("resume_shortcuts"),
  permissions: () => invoke<Permissions>("permissions"),
  openPermissionSettings: (code: string) => invoke<void>("open_permission_settings", { code }),
  pickerDone: (rect: Rect | null) => invoke<void>("picker_done", { rect }),
  /** The spoken word and its sentence, for highlight session `session`; null hides that part. */
  highlightWord: (session: number, word: Span | null, sentence: Span | null) =>
    invoke<void>("highlight_word", { session, word, sentence }),
  /** Ends the highlight in the app (the panel closed). */
  highlightEnd: () => invoke<void>("highlight_end"),
  /** Setup's answer for a reading of Voisynk's own window ("try-reading" `session`): whether the text is its Try it sentence. */
  tryItAnswer: (session: number, found: boolean) => invoke<void>("try_it_answer", { session, found }),
  /** Resizes the panel to `width` × `height` points, keeping it on its screen; `bar`: it shows the bar. */
  fitPanel: (width: number, height: number, bar: boolean) => invoke<void>("fit_panel", { width, height, bar }),
  updateState: () => invoke<UpdateState>("update_state"),
  /** "Check now": the answer comes as "update-state" events. */
  checkForUpdates: () => invoke<void>("check_for_updates"),
  /** Downloads and installs the update found, then restarts once no window is reading aloud. */
  installUpdate: () => invoke<void>("install_update"),
  /** This window started or stopped reading aloud. */
  setPlaying: (playing: boolean) => invoke<void>("set_playing", { playing }),
  /** Setup was finished (Finish or Done): it doesn't show at the next launch. */
  finishSetup: () => invoke<void>("finish_setup"),
};

/** A failure's own words (the engine's, the audio's), for the engine log: the windows say it plainly. */
export function logDetail(detail: string): void {
  void commands.logNote(`── ${detail} ──`).catch(() => {});
}

/** A failure that shouldn't happen, shown as `shown`: its own words go to the engine log, as logDetail's do, and it's
 * kept as a problem of `kind` that may be reported. Resolves to its id, or null (a build that can't report). */
export function logProblem(kind: ProblemKind, shown: string, detail: string): Promise<number | null> {
  return commands.logProblem(kind, shown, detail).catch(() => null);
}

/** The Log plain.ts's wrappers take, for a window: each failure is logged as a problem (logProblem), and `onProblem` is
 * given what was shown with the problem's id once it's known. */
export function problemLog(onProblem: (shown: string, problem: number | null) => void = () => {}): Log {
  return (kind, shown, detail) => void logProblem(kind, shown, detail).then((problem) => onProblem(shown, problem));
}

/** The problem a rejected command's error carries (a helper failure, a refused setting), or null. */
export function problemOf(err: unknown): number | null {
  if (err && typeof err === "object" && "problem" in err && typeof err.problem === "number") return err.problem;
  return null;
}

/** A readable message for anything thrown, including the helper's and commands' error objects. */
export function message(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && "error" in err && typeof err.error === "string") return err.error;
  return String(err);
}
