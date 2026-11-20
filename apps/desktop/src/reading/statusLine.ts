import type { ReaderState } from "@voisynk/core";
import type { EngineStatus } from "../tauri";
import type { Reading } from "./useReading";

/** What the app says when the engine reports ready but doesn't answer (instead of the experiment's "start it by hand"). */
export const UNREACHABLE = "The speech engine isn't answering. Restart it below.";

/** What the app says while the voice starts again after it stopped: by itself, or Restart pressed. */
export const STARTING_AGAIN = "Starting the voice again…";

/** What the app says while setup waits for the internet (`update`: an earlier install existed). */
export function waitingForInternet(update: boolean): string {
  return update
    ? "Voisynk needs the internet once to update the speech engine. It finishes by itself when you're online."
    : "Voisynk needs the internet to set up the speech engine. It finishes by itself when you're online.";
}

/** What can be done about the engine: retry its setup, restart it, repair it (install it again), open its log, or
 * report its problem. */
export type EngineAction = "retry" | "restart" | "repair" | "log" | "report";

/** A failure the window showed, in plain words, and the problem it was logged as (null: it can't be reported). */
export interface Shown {
  shown: string;
  problem: number | null;
}

/** What the status line looks at: the engine, the reading's problems, and the reading's last failure that was logged as
 * a problem (`problem`). */
type Seen = Pick<Reading, "engine" | "error"> & { state: Pick<ReaderState, "error">; problem?: Shown | null };

/**
 * Whether the voice is starting again after the run that ended failed the reading: the Reader's failure (each of its
 * failures comes from the engine or its audio) or the voices' "isn't answering", which the new run makes untrue. Not a
 * problem with the text (e.g. "Nothing to read."), which a restart doesn't change.
 */
export function startingAgain({ engine, error, state }: Seen): boolean {
  return engine.state === "starting" && (error === null ? state.error !== null : error === UNREACHABLE);
}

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
  if (startingAgain(reading)) return STARTING_AGAIN;
  if (error) return error;
  if (state.error) return state.error;
  if (slow) return engine.state === "starting" ? "Getting the voice ready…" : "Almost ready…";
  return null;
}

/** The problem behind the status line, which Report sends: the engine's failure's, else the reading's last failure
 * while the line shows it. Null when what's shown can't be reported. */
export function reportFor(seen: Seen): number | null {
  const { engine, error, state, problem } = seen;
  if (engine.state === "installFailed" || engine.state === "failed") return engine.problem ?? null;
  if (engine.state === "installing" || engine.state === "waitingForInternet" || engine.state === "stopped") return null;
  if (startingAgain(seen)) return null; // the line says the voice is starting again, not the failure
  const line = error ?? state.error;
  return line !== null && problem?.shown === line ? problem.problem : null;
}

/** The buttons the status line offers (the panel's and Welcome's): for a failed setup or engine, a stopped engine, or one
 * that isn't answering; Report for a failure that shouldn't happen. Never the log: its technical details are for
 * Settings, which offers it. */
export function engineActions(seen: Seen): EngineAction[] {
  const { engine, error, state } = seen;
  if (startingAgain(seen)) return []; // already on its way back
  const report: EngineAction[] = reportFor(seen) === null ? [] : ["report"];
  if (engine.state === "installFailed" || engine.state === "waitingForInternet") return ["retry", ...report];
  if (engine.state === "failed") return ["restart", "repair", ...report];
  if (engine.state === "stopped" || error === UNREACHABLE || state.error === UNREACHABLE) return ["restart"];
  return report;
}

/** The buttons Settings offers: a restart (Retry after a failed setup) and the log, only the log while setting up; Repair
 * after a failure, and Report when it can be reported. */
export function settingsActions(engine: EngineStatus): EngineAction[] {
  if (engine.state === "installing") return ["log"]; // a restart would cancel the setup under way
  const report: EngineAction[] = (engine.state === "installFailed" || engine.state === "failed") && engine.problem != null ? ["report"] : [];
  if (engine.state === "installFailed" || engine.state === "waitingForInternet") return ["retry", "log", ...report];
  if (engine.state === "failed") return ["restart", "repair", "log", ...report];
  return ["restart", "log"];
}
