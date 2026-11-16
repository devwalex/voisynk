import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { EngineActions } from "../reading/EngineActions";
import { setupCount, welcomeLine } from "../reading/setup";
import { engineActions, reportFor } from "../reading/statusLine";
import { ReportButton } from "../report/ReportButton";
import { shortcutLabel } from "../settings/accelerator";
import { PermissionList } from "../settings/PermissionList";
import { commands, logProblem, message, type EngineStatus, type Settings } from "../tauri";

/** The first launch: the voice being set up, and the two permissions to grant meanwhile. */
export function Welcome() {
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [statusProblem, setStatusProblem] = useState<string | null>(null);
  const [settingsProblem, setSettingsProblem] = useState<string | null>(null);
  /** The problems behind those two, when they can be reported. */
  const [statusProblemId, setStatusProblemId] = useState<number | null>(null);
  const [settingsProblemId, setSettingsProblemId] = useState<number | null>(null);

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
    ];
    // Listen first, then ask: a change in between is then heard rather than lost.
    void Promise.all(stops)
      .then(() => commands.engineStatus())
      .then((status) => live && !heard && setEngine(status))
      .catch((err) => {
        const shown = "Couldn't get the voice's status. Try again.";
        void logProblem("voice-status", shown, `Couldn't get the voice's status: ${message(err)}`).then((id) => live && setStatusProblemId(id));
        if (live) setStatusProblem(shown);
      });
    commands.getSettings().then(
      (saved) => live && setSettings(saved),
      (err) => {
        const shown = "Couldn't load the settings. Try again.";
        void logProblem("settings-load", shown, `Couldn't load the settings: ${message(err)}`).then((id) => live && setSettingsProblemId(id));
        if (live) setSettingsProblem(shown);
      },
    );
    return () => {
      live = false;
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  const keys = settings && {
    read: shortcutLabel(settings.shortcuts.readSelection),
    pick: shortcutLabel(settings.shortcuts.pickFromScreen),
  };
  const count = engine.state === "installing" ? setupCount(engine) : null;
  const busy = engine.state === "installing" || engine.state === "starting";
  const problem = engine.state === "installFailed" || engine.state === "failed" || engine.state === "stopped";
  return (
    <div className="settings-page welcome-page">
      <h1>Welcome to Voisynk</h1>
      <p>Voisynk reads text from anywhere aloud, highlighting each word as it's spoken.</p>

      <h2>Setting up the voice</h2>
      {/* Always there, so a screen reader announces each step. */}
      <div role="status">
        <p className={problem ? "settings-problem" : undefined}>{welcomeLine(engine, keys)}</p>
      </div>
      {(statusProblem ?? settingsProblem) && (
        <p className="settings-problem" role="alert">
          {statusProblem ?? settingsProblem} <ReportButton problem={statusProblem ? statusProblemId : settingsProblemId} />
        </p>
      )}
      {/* The count is outside the live region: it changes up to four times a second. */}
      {count !== null && <p className="settings-soft">{count}</p>}
      {busy &&
        (engine.state === "installing" && engine.step === "files" ? (
          <progress value={engine.done} max={engine.total} aria-label="Download" aria-valuetext={count ?? undefined} />
        ) : (
          <progress aria-label="Setting up" />
        ))}
      {busy && <p className="settings-soft">This happens once. You can close this window: setup carries on.</p>}
      <div className="engine-actions">
        <EngineActions
          actions={engineActions({ engine, error: null, state: { error: null } })}
          problem={reportFor({ engine, error: null, state: { error: null } })}
        />
      </div>

      <h2>Permissions</h2>
      <p className="settings-soft">Voisynk needs these to read the text you select, and the text you pick on the screen.</p>
      <PermissionList />

      <div className="welcome-done">
        <button type="button" onClick={() => void getCurrentWindow().hide()}>
          {engine.state === "ready" ? "Done" : "Close"}
        </button>
      </div>
    </div>
  );
}
