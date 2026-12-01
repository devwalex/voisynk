import type { EngineStatus } from "../tauri";

/** A click on Retry, Restart engine or Repair, until the engine shows how it went. */
export interface Pending {
  action: "retry" | "restart" | "repair";
  /** The engine's key at the click, if it was ready: a ready engine with another key is a new start. */
  key: string | null;
  /** The engine has left the state it was in at the click (stopped, starting or setting up). */
  left: boolean;
  /** When it was clicked (ms). */
  at: number;
}

/** After this long, the buttons work again even if the engine isn't there yet: it has no start time limit, so a stuck start must stay restartable. */
export const PENDING_LIMIT_MS = 30_000;

/** Stopped, starting or setting up: the engine is between outcomes. */
function underway(engine: EngineStatus): boolean {
  return engine.state === "stopped" || engine.state === "starting" || engine.state === "installing";
}

export function pendingFor(action: Pending["action"], engine: EngineStatus, now: number): Pending {
  return { action, key: engine.state === "ready" ? engine.key : null, left: underway(engine), at: now };
}

/** The click as of `engine`, or null once it's over: the engine reached an outcome after leaving the click's state,
 * or is ready with a new key, or the limit has passed (unless it's setting up: no buttons show then). */
export function advance(pending: Pending | null, engine: EngineStatus, now: number): Pending | null {
  if (!pending) return null;
  const left = pending.left || underway(engine);
  if (engine.state === "ready" && engine.key !== pending.key) return null;
  if (left && !underway(engine) && engine.state !== "ready") return null;
  if (now - pending.at >= PENDING_LIMIT_MS && engine.state !== "installing") return null;
  return left === pending.left ? pending : { ...pending, left };
}
