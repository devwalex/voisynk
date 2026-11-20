// src/settings/voice.ts — what the Voice tab says about the engine.
import { engineSummary } from "../reading/setup";
import type { EngineStatus } from "../tauri";
import type { Tone } from "../ui/Status";

/** The engine's state as a headline, in the panel's words: "Ready", "Setting up the voice, 12 of 330 MB". */
export function engineHeadline(engine: EngineStatus): string {
  const summary = engineSummary(engine);
  return summary.charAt(0).toUpperCase() + summary.slice(1);
}

/** Its colour and icon, as the menu bar's dot: green when ready, blue on its way, orange while it waits for the
 * internet, red when it stopped or failed. */
export function engineTone(engine: EngineStatus): Tone {
  switch (engine.state) {
    case "ready":
      return "ok";
    case "installing":
    case "starting":
      return "busy";
    case "waitingForInternet":
      return "warn";
    default:
      return "problem";
  }
}
