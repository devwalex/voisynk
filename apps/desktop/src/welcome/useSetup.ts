import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import type { Shown } from "../reading/statusLine";
import { oneAtATime } from "../settings/saves";
import { commands, logDetail, logProblem, message, problemOf, type EngineStatus, type Settings } from "../tauri";
import type { Choice } from "../ui/positions";

export interface SetupState {
  engine: EngineStatus;
  /** Null until loaded. */
  settings: Settings | null;
  /** Save where the panel shows: shown at once, sent one at a time (the last choice winning). */
  savePanelPosition: (next: Choice) => void;
  /** The last panel position save failed: what to say, and the problem it was logged as. */
  saveProblem: Shown | null;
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
  const [saveProblem, setSaveProblem] = useState<Shown | null>(null);
  const [readings, setReadings] = useState(0);
  const latest = useRef<Settings | null>(null);
  const show = (next: Settings) => {
    latest.current = next;
    setSettings(next);
    setSettingsProblem(null);
  };
  // One queue for the window's life: a choice waiting to be sent stays on screen over what an event brings meanwhile.
  const [saves] = useState(() =>
    oneAtATime(commands.updateSettings, show, (err) => {
      logDetail(message(err));
      setSaveProblem({ shown: "Couldn't save where the panel shows. Try again.", problem: problemOf(err) });
    }),
  );

  useEffect(() => {
    let live = true;
    // An event heard is at least as new as the first fetch's answer, which then mustn't overwrite it.
    let heard = false;
    let heardSettings = false;
    const stops = [
      listen<EngineStatus>("engine-status", (event) => {
        heard = true;
        setEngine(event.payload);
        setStatusProblem(null);
      }),
      listen<Settings>("settings-changed", (event) => {
        heardSettings = true;
        show({ ...event.payload, ...saves.waiting() });
      }),
      // The panel says so itself (useReading emits it with its window's label to every window).
      listen<string>("reading-started", (event) => event.payload === "panel" && setReadings((count) => count + 1)),
    ];
    // Listen first, then ask: a change in between is then heard rather than lost.
    const listening = Promise.all(stops);
    void listening
      .then(() => commands.engineStatus())
      .then((status) => live && !heard && setEngine(status))
      .catch((err) => {
        const shown = "Couldn't get the voice's status. Try again.";
        if (live) setStatusProblem({ shown, problem: null });
        void logProblem("voice-status", shown, `Couldn't get the voice's status: ${message(err)}`).then(
          (problem) => live && setStatusProblem((now) => (now?.shown === shown ? { shown, problem } : now)),
        );
      });
    void listening
      .then(() => commands.getSettings())
      .then(
        (saved) => live && !heardSettings && show({ ...saved, ...saves.waiting() }),
        (err) => {
          const shown = "Couldn't load the settings. Try again.";
          if (live) setSettingsProblem({ shown, problem: null });
          void logProblem("settings-load", shown, `Couldn't load the settings: ${message(err)}`).then(
            (problem) => live && setSettingsProblem((now) => (now?.shown === shown ? { shown, problem } : now)),
          );
        },
      );
    return () => {
      live = false;
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  const savePanelPosition = (next: Choice) => {
    if (!latest.current) return;
    setSaveProblem(null);
    show({ ...latest.current, panelPosition: next }); // shown at once; a refusal puts back what Rust kept
    saves.save(latest.current, { panelPosition: next });
  };

  return { engine, settings, savePanelPosition, saveProblem, problem: statusProblem ?? settingsProblem, readings };
}
