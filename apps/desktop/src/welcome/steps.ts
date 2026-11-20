// Setup's decisions, apart from React: its steps, the footer's buttons, and what the voice strip says.
import { setupCount, welcomeLine } from "../reading/setup";
import type { EngineStatus } from "../tauri";

/** Phase 2 adds "shortcuts" before "try". */
export const STEPS = ["welcome", "permissions", "panel", "try"] as const;
export type StepId = (typeof STEPS)[number];

/** "Step 2 of 4", for step `index` (from 0). */
export function stepCount(index: number): string {
  return `Step ${index + 1} of ${STEPS.length}`;
}

/** The footer's buttons on step `index`: Back after the first; Continue until the last, which has Finish while the
 * voice isn't ready and Done once it is. Both finish setup. */
export function footer(index: number, engine: EngineStatus): { back: boolean; forward: "Continue" | "Finish" | "Done" } {
  const last = index === STEPS.length - 1;
  return { back: index > 0, forward: !last ? "Continue" : engine.state === "ready" ? "Done" : "Finish" };
}

/** The voice strip under every step: busy (with a count and a bar while downloading), ready, or a warning or problem
 * in the engine's own words (with the status line's actions, drawn by the strip). */
export type Strip =
  | { kind: "busy"; line: string; count: string | null; done: number | null; total: number | null }
  | { kind: "ready"; line: "Voice ready" }
  | { kind: "warn" | "problem"; line: string };

export function voiceStrip(engine: EngineStatus): Strip {
  switch (engine.state) {
    case "installing":
      return engine.step === "files"
        ? { kind: "busy", line: "Downloading the voice", count: setupCount(engine), done: engine.done, total: engine.total }
        : { kind: "busy", line: welcomeLine(engine, null), count: null, done: null, total: null };
    case "starting":
      return { kind: "busy", line: welcomeLine(engine, null), count: null, done: null, total: null };
    case "ready":
      return { kind: "ready", line: "Voice ready" };
    case "waitingForInternet":
      return { kind: "warn", line: welcomeLine(engine, null) };
    case "stopped":
    case "installFailed":
    case "failed":
      return { kind: "problem", line: welcomeLine(engine, null) };
  }
}
