import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { EngineActions } from "../reading/EngineActions";
import { engineSummary } from "../reading/setup";
import { settingsActions } from "../reading/statusLine";
import { commands, message, type EngineStatus, type PanelPosition, type Settings, type Shortcuts } from "../tauri";
import { recordKey, shortcutLabel } from "./accelerator";
import { CacheRow } from "./CacheRow";
import { PermissionList } from "./PermissionList";

const POSITIONS: { value: PanelPosition; label: string }[] = [
  { value: "text", label: "Next to the text" },
  { value: "pointer", label: "Next to the pointer" },
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];

const SHORTCUTS: { key: keyof Shortcuts; label: string }[] = [
  { key: "readSelection", label: "Read selection" },
  { key: "pickFromScreen", label: "Pick from screen" },
];

/** Settings: the two shortcuts, where the engine runs, its speech cache, launch at login, and the permissions. */
export function SettingsWindow() {
  const [settings, setSettings] = useState<Settings | null>(null);
  // What's on screen, at once: two quick changes each build on the one before, not on the last render.
  const latest = useRef<Settings | null>(null);
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [recording, setRecording] = useState<keyof Shortcuts | null>(null);
  const recordingButton = useRef<HTMLButtonElement | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  function show(next: Settings) {
    latest.current = next;
    setSettings(next);
  }

  useEffect(() => {
    let live = true;
    // An event heard is at least as new as the first fetch's answer, which then mustn't overwrite it.
    let heard = false;
    commands.getSettings().then(show, (err) => setProblem(`Couldn't load the settings: ${message(err)}`));
    const stops = [
      listen<Settings>("settings-changed", (event) => show(event.payload)),
      listen<EngineStatus>("engine-status", (event) => {
        heard = true;
        setEngine(event.payload);
      }),
    ];
    // Listen first, then ask: a change in between is then heard rather than lost.
    void Promise.all(stops)
      .then(() => commands.engineStatus())
      .then((status) => live && !heard && setEngine(status))
      .catch(() => {}); // the status line stays at "starting" until an event arrives
    return () => {
      live = false;
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  function save(changes: Partial<Settings>) {
    if (!latest.current) return;
    const next = { ...latest.current, ...changes };
    show(next);
    setProblem(null);
    // On a rejection, "settings-changed" brings back what was saved.
    commands.updateSettings(next).then(show, (err) => setProblem(message(err)));
  }

  useEffect(() => {
    if (!recording) return;
    const stop = () => setRecording(null);
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      const recorded = recordKey(event);
      if (recorded.kind === "cancel") return stop();
      if (recorded.kind === "refused") return setRefusal(recorded.reason);
      if (recorded.kind === "wait" || !latest.current) return;
      stop();
      save({ shortcuts: { ...latest.current.shortcuts, [recording]: recorded.keys } });
    };
    // WebKit doesn't focus a button on a click, so the button's onBlur rarely fires: a click anywhere else ends it too.
    const onPointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node && recordingButton.current?.contains(event.target))) stop();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("blur", stop);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("blur", stop);
    };
  }, [recording]);

  if (!settings) {
    return problem ? (
      <div className="settings-page">
        <p className="settings-problem" role="alert">
          {problem}
        </p>
      </div>
    ) : null;
  }
  const settingUp = engine.state === "installing";
  return (
    <div className="settings-page">
      <h2>Shortcuts</h2>
      {SHORTCUTS.map(({ key, label }) => (
        <div key={key}>
          <div className="settings-row">
            <span>{label}</span>
            <button
              type="button"
              ref={recording === key ? recordingButton : undefined}
              aria-pressed={recording === key}
              aria-label={
                recording === key
                  ? `${label} shortcut: press the keys, or Esc to cancel`
                  : `${label} shortcut, ${shortcutLabel(settings.shortcuts[key])}. Press to change`
              }
              onClick={() => {
                setRefusal(null);
                setRecording(key);
              }}
              onBlur={() => setRecording(null)}
            >
              {recording === key ? "Press the keys… (Esc cancels)" : shortcutLabel(settings.shortcuts[key])}
            </button>
          </div>
          {recording === key && refusal && (
            <p className="settings-problem settings-refusal" role="alert">
              {refusal}
            </p>
          )}
        </div>
      ))}

      <h2>Reading</h2>
      <div className="settings-row">
        <label>
          <input type="checkbox" checked={settings.autoplay} onChange={(e) => save({ autoplay: e.target.checked })} /> Start
          reading as soon as text is picked
        </label>
      </div>
      <div className="settings-row">
        <label htmlFor="panel-position">Show the panel</label>
        <select
          id="panel-position"
          value={settings.panelPosition}
          onChange={(e) => save({ panelPosition: e.target.value as PanelPosition })}
        >
          {POSITIONS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <h2>Speech engine</h2>
      <div className="settings-row">
        <label htmlFor="device">Runs on</label>
        {/* Changing it restarts the engine, which would cancel and restart the setup: it waits until the voice is set up. */}
        <select
          id="device"
          value={settings.device}
          disabled={settingUp}
          aria-describedby={settingUp ? "device-hint" : undefined}
          onChange={(e) => save({ device: e.target.value as Settings["device"] })}
        >
          <option value="auto">Auto</option>
          <option value="cpu">CPU</option>
          <option value="mps">Apple GPU</option>
        </select>
      </div>
      {settingUp && (
        <p id="device-hint" className="settings-hint">
          This can be changed once the voice is set up.
        </p>
      )}
      <div className="settings-row">
        <span>
          Status: {engineSummary(engine)}
          {(engine.state === "failed" || engine.state === "installFailed") && <span className="settings-problem"> · {engine.error}</span>}
        </span>
        <span className="engine-actions">
          <EngineActions actions={settingsActions(engine)} />
        </span>
      </div>
      <CacheRow engine={engine} />
      <div className="settings-row">
        <label>
          <input type="checkbox" checked={settings.launchAtLogin} onChange={(e) => save({ launchAtLogin: e.target.checked })} />{" "}
          Launch at login
        </label>
      </div>

      <h2>Permissions</h2>
      <PermissionList />
      {problem && (
        <p className="settings-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
