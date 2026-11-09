import type { ReaderState } from "@voisynk/core";
import type { EngineStatus } from "../tauri";
import type { Reading } from "./useReading";

/** What the app says when the engine reports ready but doesn't answer (instead of the experiment's "start it by hand"). */
export const UNREACHABLE = "The speech engine isn't answering. Restart it below.";

/** What the app says while setup waits for the internet (`update`: an earlier install existed). */
export function waitingForInternet(update: boolean): string {
  return update
    ? "Voisynk needs the internet once to update the speech engine. It finishes by itself when you're online."
    : "Voisynk needs the internet to set up the speech engine. It finishes by itself when you're online.";
}

/** What can be done about the engine: retry its setup, restart it, repair it (install it again), or open its log. */
export type EngineAction = "retry" | "restart" | "repair" | "log";

/** What the status line looks at. */
type Seen = Pick<Reading, "engine" | "error"> & { state: Pick<ReaderState, "error"> };

/** The status line: setup and problems (the engine first, then the text, then the Reader), else a word on a slow wait. */
export function statusLine(reading: Seen, slow: boolean): string | null {
  const { engine, state, error } = reading;
  if (engine.state === "installing") {
    // No percentage: a screen reader reads the line out each time it changes, and progress changes four times a second.
    return engine.update ? "Updating the voice…" : "Voisynk is still setting up the voice…";
  }
  if (engine.state === "installFailed") return engine.error;
  if (engine.state === "waitingForInternet") return waitingForInternet(engine.update);
  if (engine.state === "stopped") return "The speech engine is stopped.";
  if (engine.state === "failed") return engine.error;
  if (error) return error;
  if (state.error) return state.error;
  if (slow) return engine.state === "starting" ? "Getting the voice ready…" : "Almost ready…";
  return null;
}

/** The buttons the status line offers (the panel's and Welcome's): for a failed setup or engine, a stopped engine, or one
 * that isn't answering. Never the log: its technical details are for Settings, which offers it. */
export function engineActions({ engine, error, state }: Seen): EngineAction[] {
  if (engine.state === "installFailed" || engine.state === "waitingForInternet") return ["retry"];
  if (engine.state === "failed") return ["restart", "repair"];
  if (engine.state === "stopped" || error === UNREACHABLE || state.error === UNREACHABLE) return ["restart"];
  return [];
}

/** The buttons Settings offers: a restart (Retry after a failed setup) and the log, only the log while setting up; Repair after a failure. */
export function settingsActions(engine: EngineStatus): EngineAction[] {
  if (engine.state === "installing") return ["log"]; // a restart would cancel the setup under way
  if (engine.state === "installFailed" || engine.state === "waitingForInternet") return ["retry", "log"];
  if (engine.state === "failed") return ["restart", "repair", "log"];
  return ["restart", "log"];
}
