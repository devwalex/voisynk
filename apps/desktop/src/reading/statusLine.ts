import type { ReaderState } from "@voisynk/core";
import type { Reading } from "./useReading";

/** What the app says when the engine reports ready but doesn't answer (instead of the experiment's "start it by hand"). */
export const UNREACHABLE = "The speech engine isn't answering. Restart it below.";

/** What the status line looks at. */
type Seen = Pick<Reading, "engine" | "error"> & { state: Pick<ReaderState, "error"> };

/** The status line: problems (the engine first, then the text, then the Reader), else a word on a slow wait. */
export function statusLine(reading: Seen, slow: boolean): string | null {
  const { engine, state, error } = reading;
  if (engine.state === "stopped") return "The speech engine is stopped.";
  if (engine.state === "failed") return engine.error;
  if (error) return error;
  if (state.error) return state.error;
  if (slow) return engine.state === "starting" ? "Getting the voice ready…" : "Almost ready…";
  return null;
}

/** Whether the status line offers "Restart engine": the engine is down, or up but not answering. */
export function offersRestart({ engine, error, state }: Seen): boolean {
  return engine.state === "stopped" || engine.state === "failed" || error === UNREACHABLE || state.error === UNREACHABLE;
}
