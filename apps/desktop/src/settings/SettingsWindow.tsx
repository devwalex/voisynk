import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { ReportButton } from "../report/ReportButton";
import { commands, logProblem, message, problemOf, type EngineStatus, type HighlightSettings, type Settings } from "../tauri";
import { TabBar } from "../ui/TabBar";
import { GeneralTab } from "./GeneralTab";
import { HighlightTab } from "./HighlightTab";
import { PermissionsTab } from "./PermissionsTab";
import { oneAtATime } from "./saves";
import { asTab, TABS, tabTitle, type TabId } from "./tabs";
import { UpdatesTab } from "./UpdatesTab";
import { VoiceTab } from "./VoiceTab";

/**
 * Settings, in five tabs: General, Highlight, Voice, Permissions and Updates. Opened for a reason (the menu's top line,
 * an update), it shows that reason's tab ("show-tab"); otherwise the one it was on. The window's title follows the tab.
 */
export function SettingsWindow() {
  const [settings, setSettings] = useState<Settings | null>(null);
  // What's on screen, at once: two quick changes each build on the one before, not on the last render.
  const latest = useRef<Settings | null>(null);
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [tab, setTab] = useState<TabId>("general");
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
      listen<string>("show-tab", (event) => {
        const next = asTab(event.payload);
        if (next) setTab(next);
      }),
    ];
    // Listen first, then ask: a change in between is then heard rather than lost.
    void Promise.all(stops)
      .then(() => commands.engineStatus())
      .then((status) => live && !heard && setEngine(status))
      .catch(() => {}); // the status stays at "starting" until an event arrives
    return () => {
      live = false;
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  useEffect(() => {
    setProblem(null); // a failed save belongs to the tab it was made on
    setProblemId(null);
    void getCurrentWindow()
      .setTitle(tabTitle(tab))
      .catch(() => {});
  }, [tab]);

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
  // rests for 150 ms. Kept here, so switching tabs mid-drag doesn't lose it.
  const [color, setColor] = useState<string | null>(null);
  useEffect(() => {
    if (color === null) return;
    const timer = setTimeout(() => {
      saveHighlight({ color });
      setColor(null);
    }, 150);
    return () => clearTimeout(timer);
  }, [color]);

  const problemLine = problem && (
    <p className="problem-line" role="alert">
      {problem} <ReportButton problem={problemId} />
    </p>
  );
  if (!settings) return problemLine ? <div className="tab-panel">{problemLine}</div> : null;
  return (
    <div className="settings-window">
      <TabBar label="Settings" tabs={TABS} value={tab} onChange={setTab} panelId="tab-panel" />
      <div className="tab-panel" id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "general" && <GeneralTab settings={settings} save={save} />}
        {tab === "highlight" && <HighlightTab settings={settings} save={save} saveHighlight={saveHighlight} color={color} setColor={setColor} />}
        {tab === "voice" && <VoiceTab settings={settings} save={save} engine={engine} />}
        {tab === "permissions" && <PermissionsTab />}
        {tab === "updates" && <UpdatesTab automatic={settings.checkForUpdates} onAutomatic={(on) => save({ checkForUpdates: on })} />}
        {problemLine}
      </div>
    </div>
  );
}
