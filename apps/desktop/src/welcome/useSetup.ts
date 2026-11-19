import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import type { Shown } from "../reading/statusLine";
import { commands, logProblem, message, type EngineStatus, type Settings } from "../tauri";

export interface SetupState {
  engine: EngineStatus;
  /** Null until loaded. */
  settings: Settings | null;
  setSettings: (settings: Settings) => void;
  /** The voice's status or the settings couldn't be had: what to say, and the problem it was logged as. */
  problem: Shown | null;
  /** How many readings started in the panel while this window was open (Try it shows its line on a new one). */
  readings: number;
}

/** What the setup window shows, kept up to date: the engine ("engine-status"), the settings ("settings-changed"), and
 * readings starting in the panel ("reading-started"). */
export function useSetup(): SetupState {
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [statusProblem, setStatusProblem] = useState<Shown | null>(null);
  const [settingsProblem, setSettingsProblem] = useState<Shown | null>(null);
  const [readings, setReadings] = useState(0);

  useEffect(() => {
    let live = true;
    // An event heard is at least as new as the first fetch's answer, which then mustn't overwrite it.
    let heard = false;
    const stops = [
      listen<EngineStatus>("engine-status", (event) => {
        heard = true;
        setEngine(event.payload);
        setStatusProblem(null);
      }),
      listen<Settings>("settings-changed", (event) => setSettings(event.payload)),
      // The panel says so itself (useReading emits it with its window's label to every window).
      listen<string>("reading-started", (event) => event.payload === "panel" && setReadings((count) => count + 1)),
    ];
    // Listen first, then ask: a change in between is then heard rather than lost.
    void Promise.all(stops)
      .then(() => commands.engineStatus())
      .then((status) => live && !heard && setEngine(status))
      .catch((err) => {
        const shown = "Couldn't get the voice's status. Try again.";
        if (live) setStatusProblem({ shown, problem: null });
        void logProblem("voice-status", shown, `Couldn't get the voice's status: ${message(err)}`).then(
          (problem) => live && setStatusProblem((now) => (now?.shown === shown ? { shown, problem } : now)),
        );
      });
    commands.getSettings().then(
      (saved) => live && setSettings(saved),
      (err) => {
        const shown = "Couldn't load the settings. Try again.";
        if (live) setSettingsProblem({ shown, problem: null });
        void logProblem("settings-load", shown, `Couldn't load the settings: ${message(err)}`).then(
          (problem) => live && setSettingsProblem({ shown, problem }),
        );
      },
    );
    return () => {
      live = false;
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  return { engine, settings, setSettings, problem: statusProblem ?? settingsProblem, readings };
}
