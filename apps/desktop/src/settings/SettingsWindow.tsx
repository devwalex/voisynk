import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { commands, message, type EngineStatus, type PanelPosition, type Permissions, type Settings, type Shortcuts } from "../tauri";
import { accelerator, shortcutLabel } from "./accelerator";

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

/** Settings: the two shortcuts, where the engine runs, launch at login, and the permissions. */
export function SettingsWindow() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [recording, setRecording] = useState<keyof Shortcuts | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  function refreshPermissions() {
    commands.permissions().then(setPermissions, (err) => setProblem(message(err)));
  }

  useEffect(() => {
    void commands.getSettings().then(setSettings);
    void commands.engineStatus().then(setEngine);
    refreshPermissions();
    window.addEventListener("focus", refreshPermissions); // after granting one in System Settings
    const stops = [
      listen<Settings>("settings-changed", (event) => setSettings(event.payload)),
      listen<EngineStatus>("engine-status", (event) => setEngine(event.payload)),
    ];
    return () => {
      window.removeEventListener("focus", refreshPermissions);
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  function save(changes: Partial<Settings>) {
    if (!settings) return;
    setProblem(null);
    commands.updateSettings({ ...settings, ...changes }).then(setSettings, (err) => setProblem(message(err)));
  }

  useEffect(() => {
    if (!recording || !settings) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      if (event.key === "Escape") return setRecording(null);
      const keys = accelerator(event);
      if (!keys) return;
      setRecording(null);
      save({ shortcuts: { ...settings.shortcuts, [recording]: keys } });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [recording, settings]);

  if (!settings) return null;
  return (
    <div className="settings-page">
      <h2>Shortcuts</h2>
      {SHORTCUTS.map(({ key, label }) => (
        <div className="settings-row" key={key}>
          <span>{label}</span>
          <button type="button" onClick={() => setRecording(key)}>
            {recording === key ? "Press the keys… (Esc cancels)" : shortcutLabel(settings.shortcuts[key])}
          </button>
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
        <span>Show the panel</span>
        <select value={settings.panelPosition} onChange={(e) => save({ panelPosition: e.target.value as PanelPosition })}>
          {POSITIONS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <h2>Speech engine</h2>
      <div className="settings-row">
        <span>Runs on</span>
        <select value={settings.device} onChange={(e) => save({ device: e.target.value as Settings["device"] })}>
          <option value="auto">Auto</option>
          <option value="cpu">CPU</option>
          <option value="mps">Apple GPU</option>
        </select>
      </div>
      <div className="settings-row">
        <span>
          Status: {engine.state}
          {engine.state === "failed" && <span className="settings-problem"> · {engine.error}</span>}
        </span>
        <button type="button" onClick={() => void commands.restartEngine()}>
          Restart engine
        </button>
      </div>
      <div className="settings-row">
        <label>
          <input type="checkbox" checked={settings.launchAtLogin} onChange={(e) => save({ launchAtLogin: e.target.checked })} />{" "}
          Launch at login
        </label>
      </div>

      <h2>Permissions</h2>
      {[
        { code: "accessibility", label: "Accessibility (read selected text)", granted: permissions?.accessibility },
        { code: "screen-recording", label: "Screen Recording (pick from screen)", granted: permissions?.screenRecording },
      ].map(({ code, label, granted }) => (
        <div className="settings-row" key={code}>
          <span>
            {granted ? "✓" : "✗"} {label}
          </span>
          {!granted && (
            <button type="button" onClick={() => void commands.openPermissionSettings(code)}>
              Open Settings
            </button>
          )}
        </div>
      ))}
      {problem && <p className="settings-problem">{problem}</p>}
    </div>
  );
}
