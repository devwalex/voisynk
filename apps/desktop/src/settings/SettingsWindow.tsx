import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { EngineActions } from "../reading/EngineActions";
import { engineSummary } from "../reading/setup";
import { ReportButton } from "../report/ReportButton";
import { settingsActions, waitingForInternet } from "../reading/statusLine";
import {
  commands,
  logProblem,
  message,
  problemOf,
  type EngineStatus,
  type HighlightSettings,
  type HighlightStyle,
  type PanelPosition,
  type Settings,
  type Shortcuts,
} from "../tauri";
import { recordKey, shortcutLabel, takenByTheOther, unavailableNotice } from "./accelerator";
import { CacheRow } from "./CacheRow";
import { PermissionList } from "./PermissionList";
import { oneAtATime } from "./saves";
import { UpdatesSection } from "./UpdatesSection";

const POSITIONS: { value: PanelPosition; label: string }[] = [
  { value: "text", label: "Next to the text" },
  { value: "pointer", label: "Next to the pointer" },
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];

const STYLES: { value: HighlightStyle; label: string }[] = [
  { value: "fill", label: "Fill" },
  { value: "underline", label: "Underline" },
  { value: "outline", label: "Outline" },
];

const SHORTCUTS: { key: keyof Shortcuts; label: string }[] = [
  { key: "readSelection", label: "Read selection" },
  { key: "pickFromScreen", label: "Pick from screen" },
];

/**
 * Settings: the two shortcuts, reading, the highlight in the app, where the engine runs, its speech cache, launch at
 * login, updates, and the permissions.
 */
export function SettingsWindow() {
  const [settings, setSettings] = useState<Settings | null>(null);
  // What's on screen, at once: two quick changes each build on the one before, not on the last render.
  const latest = useRef<Settings | null>(null);
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [recording, setRecording] = useState<keyof Shortcuts | null>(null);
  const recordingButton = useRef<HTMLButtonElement | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The problem behind `problem`, when it can be reported. */
  const [problemId, setProblemId] = useState<number | null>(null);

  function show(next: Settings) {
    latest.current = next;
    setSettings(next);
  }

  // One save at a time: a change made while one is on its way is sent after it, on what Rust kept.
  const saves = useRef(
    oneAtATime(
      (next) => commands.updateSettings(next),
      show,
      (err) => {
        setProblem(message(err));
        setProblemId(problemOf(err));
      },
    ),
  ).current;

  useEffect(() => {
    let live = true;
    // An event heard is at least as new as the first fetch's answer, which then mustn't overwrite it.
    let heard = false;
    commands.getSettings().then(show, (err) => {
      const shown = "Couldn't load the settings. Try again.";
      void logProblem("settings-load", shown, `Couldn't load the settings: ${message(err)}`).then(setProblemId);
      setProblem(shown);
    });
    const stops = [
      listen<Settings>("settings-changed", (event) => show({ ...event.payload, ...saves.waiting() })),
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
    const current = latest.current;
    show({ ...current, ...changes });
    setProblem(null);
    setProblemId(null);
    saves.save(current, changes);
  }

  function saveHighlight(changes: Partial<HighlightSettings>) {
    if (latest.current) save({ highlight: { ...latest.current.highlight, ...changes } });
  }

  // The colour picker reports every step of a drag: the colour is saved (and sent to a reading under way) once it
  // rests for 150 ms.
  const [color, setColor] = useState<string | null>(null);
  useEffect(() => {
    if (color === null) return;
    const timer = setTimeout(() => {
      saveHighlight({ color });
      setColor(null);
    }, 150);
    return () => clearTimeout(timer);
  }, [color]);

  useEffect(() => {
    if (!recording) return;
    // While recording, the shortcuts are paused: pressing one records it rather than reading.
    void commands.pauseShortcuts().catch(() => {});
    const stop = () => setRecording(null);
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      const recorded = recordKey(event);
      if (recorded.kind === "cancel") return stop();
      if (recorded.kind === "refused") return setRefusal(recorded.reason);
      if (recorded.kind === "wait" || !latest.current) return;
      const taken = takenByTheOther(latest.current.shortcuts, recording, recorded.keys);
      if (taken) return setRefusal(taken);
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
      void commands.resumeShortcuts().catch(() => {});
    };
  }, [recording]);

  if (!settings) {
    return problem ? (
      <div className="settings-page">
        <p className="settings-problem" role="alert">
          {problem} <ReportButton problem={problemId} />
        </p>
      </div>
    ) : null;
  }
  const settingUp = engine.state === "installing";
  return (
    <div className="settings-page">
      <h2>Shortcuts</h2>
      {SHORTCUTS.map(({ key, label }) => {
        const notice = recording === key ? null : unavailableNotice(settings, key);
        return (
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
            {notice && (
              <p className="settings-problem settings-refusal" role="alert">
                {notice}
              </p>
            )}
          </div>
        );
      })}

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

      <h2>Highlight in the app</h2>
      <div className="settings-row">
        <label>
          <input
            type="checkbox"
            checked={settings.highlight.enabled}
            onChange={(e) => saveHighlight({ enabled: e.target.checked })}
          />{" "}
          Highlight the spoken word in the app the text came from
        </label>
      </div>
      <div className="settings-row">
        <label htmlFor="highlight-style">Style</label>
        <select
          id="highlight-style"
          value={settings.highlight.style}
          disabled={!settings.highlight.enabled}
          onChange={(e) => saveHighlight({ style: e.target.value as HighlightStyle })}
        >
          {STYLES.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="settings-row">
        <label htmlFor="highlight-color">Colour</label>
        <input
          id="highlight-color"
          type="color"
          value={color ?? settings.highlight.color}
          disabled={!settings.highlight.enabled}
          onChange={(e) => setColor(e.target.value)}
        />
      </div>
      <div className="settings-row">
        <label>
          <input
            type="checkbox"
            checked={settings.highlight.sentenceBand}
            disabled={!settings.highlight.enabled}
            onChange={(e) => saveHighlight({ sentenceBand: e.target.checked })}
          />{" "}
          Show a band over the sentence being read
        </label>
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
          {engine.state === "waitingForInternet" && <span className="settings-soft"> · {waitingForInternet(engine.update)}</span>}
        </span>
        <span className="engine-actions">
          <EngineActions
            actions={settingsActions(engine)}
            problem={engine.state === "failed" || engine.state === "installFailed" ? engine.problem : null}
          />
        </span>
      </div>
      <CacheRow engine={engine} />
      <div className="settings-row">
        <label>
          <input type="checkbox" checked={settings.launchAtLogin} onChange={(e) => save({ launchAtLogin: e.target.checked })} />{" "}
          Launch at login
        </label>
      </div>

      <UpdatesSection automatic={settings.checkForUpdates} onAutomatic={(on) => save({ checkForUpdates: on })} />

      <h2>Permissions</h2>
      <PermissionList />
      {problem && (
        <p className="settings-problem" role="alert">
          {problem} <ReportButton problem={problemId} />
        </p>
      )}
    </div>
  );
}
