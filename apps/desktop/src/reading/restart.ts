import type { ReaderState, ReaderStatus } from "@voisynk/core";

/**
 * After the engine restarted (a new address): whether this window makes its reading again at once, or when play is
 * pressed here. Only the reading being listened to (playing, or about to, in a window that shows) is made at once,
 * so the engine serves it first; a hidden panel or a paused reader waits.
 */
export function remakeNow(status: ReaderStatus, showing: boolean): boolean {
  return showing && (status === "playing" || status === "buffering" || status === "loading");
}

/**
 * The engine is back on a new run, and the reading on show (`stale`: made by the run that ended) holds a failure from
 * that run, such as "isn't answering": no longer true. A reading still held forgets it, and is made again when play is
 * pressed; one the failure dropped (nothing left to play, only the failure on show) is made again at once, where it was.
 * Null: nothing to do (no failure, or one from the running engine, which is true).
 */
export function afterOldRunFailed(stale: boolean, state: Pick<ReaderState, "document" | "error">): "forget" | "remake" | null {
  if (!stale || state.error === null) return null;
  return state.document === null ? "remake" : "forget";
}
