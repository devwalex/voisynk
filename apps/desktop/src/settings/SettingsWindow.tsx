import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { commands, message, type EngineStatus, type PanelPosition, type Permissions, type Settings, type Shortcuts } from "../tauri";
import { recordKey, shortcutLabel } from "./accelerator";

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
  // What's on screen, at once: two quick changes each build on the one before, not on the last render.
  const latest = useRef<Settings | null>(null);
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [permissionProblem, setPermissionProblem] = useState<string | null>(null);
  const [recording, setRecording] = useState<keyof Shortcuts | null>(null);
  const recordingButton = useRef<HTMLButtonElement | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  function show(next: Settings) {
    latest.current = next;
    setSettings(next);
  }

  function refreshPermissions() {
    commands.permissions().then(
      (next) => {
        setPermissions(next);
        setPermissionProblem(null);
      },
      (err) => setPermissionProblem(message(err)),
    );
  }

  useEffect(() => {
    commands.getSettings().then(show, (err) => setProblem(`Couldn't load the settings: ${message(err)}`));
    void commands.engineStatus().then(setEngine);
    refreshPermissions();
    window.addEventListener("focus", refreshPermissions); // after granting one in System Settings
    const stops = [
      listen<Settings>("settings-changed", (event) => show(event.payload)),
      listen<EngineStatus>("engine-status", (event) => setEngine(event.payload)),
    ];
    return () => {
      window.removeEventListener("focus", refreshPermissions);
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
        <select id="device" value={settings.device} onChange={(e) => save({ device: e.target.value as Settings["device"] })}>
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
            {granted === undefined ? (
              <span className="settings-soft">Checking…</span>
            ) : (
              <span role="img" aria-label={granted ? "Granted" : "Not granted"}>
                {granted ? "✓" : "✗"}
              </span>
            )}{" "}
            {label}
          </span>
          {granted === false && (
            <button type="button" onClick={() => void commands.openPermissionSettings(code)}>
              Open Settings
            </button>
          )}
        </div>
      ))}
      {permissionProblem && (
        <p className="settings-problem" role="alert">
          {permissionProblem}
        </p>
      )}
      {problem && (
        <p className="settings-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
