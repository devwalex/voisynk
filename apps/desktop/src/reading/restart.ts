import type { ReaderStatus } from "@voisynk/core";

/**
 * After the engine restarted (a new address): whether this window makes its reading again at once, or when play is
 * pressed here. Only the reading being listened to (playing, or about to, in a window that shows) is made at once,
 * so the engine serves it first; a hidden panel or a paused reader waits.
 */
export function remakeNow(status: ReaderStatus, showing: boolean): boolean {
  return showing && (status === "playing" || status === "buffering" || status === "loading");
}
