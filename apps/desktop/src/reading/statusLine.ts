import type { ReaderState } from "@voisynk/core";
import type { Reading } from "./useReading";

/** The status line: problems (the engine first, then the text, then the Reader), else a word on a slow wait. */
export function statusLine(
  reading: Pick<Reading, "engine" | "error"> & { state: Pick<ReaderState, "error"> },
  slow: boolean,
): string | null {
  const { engine, state, error } = reading;
  if (engine.state === "stopped") return "The speech engine is stopped.";
  if (engine.state === "failed") return engine.error;
  if (error) return error;
  if (state.error) return state.error;
  if (slow) return engine.state === "starting" ? "Getting the voice ready…" : "Almost ready…";
  return null;
}
