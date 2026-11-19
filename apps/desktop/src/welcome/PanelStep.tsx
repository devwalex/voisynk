import { useState } from "react";
import type { Shown } from "../reading/statusLine";
import { ReportButton } from "../report/ReportButton";
import { oneAtATime } from "../settings/saves";
import { commands, message, problemOf, type Settings } from "../tauri";
import { PanelPositionPicker } from "../ui/PanelPositionPicker";
import { shown, type Choice } from "../ui/positions";

/** Where the panel shows: a click saves at once, one save at a time, the last click winning (Settings' saves). A save
 * that fails puts the picture back to what's saved and says why. */
export function PanelStep({ settings, onSaved }: { settings: Settings | null; onSaved: (settings: Settings) => void }) {
  const [problem, setProblem] = useState<Shown | null>(null);
  const [saves] = useState(() => oneAtATime(commands.updateSettings, onSaved, (err) => setProblem({ shown: message(err), problem: problemOf(err) })));

  const heading = (
    <>
      <h2 id="step-title" tabIndex={-1}>
        Where should the panel show?
      </h2>
      <p className="soft">The panel shows the text and the controls while Voisynk reads.</p>
    </>
  );
  // Until the settings load (or if they can't: the strip says so).
  if (!settings) return heading;

  const choose = (next: Choice) => {
    if (next === shown(settings.panelPosition)) return;
    setProblem(null);
    onSaved({ ...settings, panelPosition: next }); // shown at once; a refusal puts back what Rust kept
    saves.save(settings, { panelPosition: next });
  };
  return (
    <>
      {heading}
      <PanelPositionPicker value={shown(settings.panelPosition)} onChange={choose} />
      {problem ? (
        <p className="setup-problem" role="alert">
          {problem.shown} <ReportButton problem={problem.problem} />
        </p>
      ) : (
        <p className="setup-note">You can change this later in Settings.</p>
      )}
    </>
  );
}
