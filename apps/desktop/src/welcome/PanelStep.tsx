import type { Shown } from "../reading/statusLine";
import { ReportButton } from "../report/ReportButton";
import type { Settings } from "../tauri";
import { PanelPositionPicker } from "../ui/PanelPositionPicker";
import { shown, type Choice } from "../ui/positions";

/** Where the panel shows: a click shows the choice at once and saves it (useSetup keeps the queue: one save at a time,
 * the last click winning). If a save fails, the picture goes back to what's saved and the step says so. */
export function PanelStep({
  settings,
  save,
  problem,
}: {
  settings: Settings | null;
  save: (next: Choice) => void;
  problem: Shown | null;
}) {
  const heading = (
    <>
      <h2 id="step-title" tabIndex={-1} aria-describedby="step-count">
        Where should the panel show?
      </h2>
      <p className="soft">The panel shows the text and the controls while Voisynk reads.</p>
    </>
  );
  // Until the settings load (or if they can't: the strip says so).
  if (!settings) return heading;

  return (
    <>
      {heading}
      <PanelPositionPicker value={shown(settings.panelPosition)} onChange={(next) => next !== shown(settings.panelPosition) && save(next)} />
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
