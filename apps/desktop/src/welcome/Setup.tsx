import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { DEFAULT_HIGHLIGHT } from "../reading/marks";
import { commands, logDetail, message } from "../tauri";
import { Button } from "../ui/Button";
import { PanelStep } from "./PanelStep";
import { PermissionsStep } from "./PermissionsStep";
import { footer, STEPS, stepCount } from "./steps";
import { ShortcutsStep } from "./ShortcutsStep";
import { TryStep } from "./TryStep";
import { useSetup } from "./useSetup";
import { useTryIt } from "./useTryIt";
import { VoiceStrip } from "./VoiceStrip";
import { WelcomeStep } from "./WelcomeStep";

/** Setup, one step at a time: Welcome, Permissions, Panel, Shortcuts, Try it; the voice strip, the dots and the buttons under
 * every step. Finish or Done marks it finished (it won't show at the next launch) and hides the window; the close
 * button only hides it, so it shows again, from Welcome, at the next launch. */
export function Setup() {
  const { engine, settings, save, clearSaveProblem, saveProblem, problem, readings } = useSetup();
  const [index, setIndex] = useState(0);
  const { back, forward } = footer(index, engine);
  const step = STEPS[index];
  // A reading of the Try it sentence is marked on it; asked while another step shows, it's not found.
  const tryMarks = useTryIt(step === "try");

  // A new step's heading takes the focus, so a screen reader starts there (not at the first launch's Welcome).
  const first = useRef(true);
  useEffect(() => {
    clearSaveProblem(); // a failed save belongs to the step it was made on
    if (first.current) {
      first.current = false;
      return;
    }
    document.getElementById("step-title")?.focus();
  }, [index]);

  const finish = () => {
    void commands
      .finishSetup()
      .catch((err) => logDetail(`Couldn't mark setup finished: ${message(err)}`)) // setup may then show again at the next launch
      .finally(() => void getCurrentWindow().hide());
  };

  return (
    <div className="setup-page">
      <main className="setup-step">
        {index > 0 && <p className="step-count" id="step-count">{stepCount(index)}</p>}
        {step === "welcome" && <WelcomeStep />}
        {step === "permissions" && <PermissionsStep />}
        {step === "panel" && <PanelStep settings={settings} save={(next) => save("panel", { panelPosition: next })} problem={saveProblem} />}
        {step === "shortcuts" && <ShortcutsStep settings={settings} save={(next) => save("shortcuts", { shortcuts: next })} problem={saveProblem} />}
        {step === "try" && (
          <TryStep
            engine={engine}
            shortcut={settings?.shortcuts.readSelection ?? null}
            taken={settings?.unavailable?.includes("readSelection") ?? false}
            readings={readings}
            highlight={settings?.highlight ?? DEFAULT_HIGHLIGHT}
            marks={tryMarks}
          />
        )}
      </main>
      <footer className="setup-footer">
        <VoiceStrip engine={engine} problem={problem} />
        <div className="dots" aria-hidden="true">
          {STEPS.map((id, i) => (
            <i key={id} className={i === index ? "on" : undefined} />
          ))}
        </div>
        {back && <Button onClick={() => setIndex(index - 1)}>Back</Button>}
        <Button variant="primary" onClick={forward === "Continue" ? () => setIndex(index + 1) : finish}>
          {forward}
        </Button>
      </footer>
    </div>
  );
}
