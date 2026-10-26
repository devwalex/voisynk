// The app's side of the window ↔ app boundary: typed wrappers for the commands and events in src-tauri/src/lib.rs.
import { invoke } from "@tauri-apps/api/core";

/** Setup's steps: installing the engine's Python environment, then downloading its files. */
export type SetupStep = "environment" | "files";

export type EngineStatus =
  /** Setting the engine up; for the files, `done` of `total` bytes. `update`: an earlier install existed. */
  | { state: "installing"; step: SetupStep; done: number; total: number; update: boolean }
  | { state: "installFailed"; error: string }
  | { state: "starting" }
  | { state: "ready"; url: string }
  | { state: "stopped" }
  | { state: "failed"; error: string };

export interface Shortcuts {
  readSelection: string;
  pickFromScreen: string;
}

/** Where the panel goes: next to the picked text, next to the pointer, or a corner of the screen. */
export type PanelPosition = "text" | "pointer" | "top-left" | "top-right" | "bottom-left" | "bottom-right";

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
}

export interface Permissions {
  accessibility: boolean;
  screenRecording: boolean;
}

/** Why the macOS helper gave no result: a missing permission (code "accessibility" or "screen-recording"), or a failure. */
export type HelperError = { kind: "permission"; code: string; error: string } | { kind: "failed"; error: string };

/** Text for the panel to read ("read" event). */
export interface ReadPayload {
  text: string;
  format: "text" | "markdown";
  source: string;
}

/** The file picked in the reader's Open… dialog. */
export interface OpenedFile {
  name: string;
  text: string;
  format: "text" | "markdown";
}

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
  /** Opens the engine log in Console. */
  showLog: () => invoke<void>("show_log"),
  logNote: (text: string) => invoke<void>("log_note", { text }),
  getSettings: () => invoke<Settings>("get_settings"),
  /** Rejects with a message when a change couldn't be applied; "settings-changed" then carries what was saved. */
  updateSettings: (next: Settings) => invoke<Settings>("update_settings", { next }),
  permissions: () => invoke<Permissions>("permissions"),
  openPermissionSettings: (code: string) => invoke<void>("open_permission_settings", { code }),
  pickerDone: (rect: Rect | null) => invoke<void>("picker_done", { rect }),
  /** Shows the Open… dialog; null when cancelled. */
  openTextFile: () => invoke<OpenedFile | null>("open_text_file"),
};

/** A readable message for anything thrown, including the helper's and commands' error objects. */
export function message(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && "error" in err && typeof err.error === "string") return err.error;
  return String(err);
}
