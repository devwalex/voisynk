import type { Shown } from "../reading/statusLine";
import { ReportButton } from "../report/ReportButton";
import { ShortcutFields } from "../settings/ShortcutFields";
import type { Settings, Shortcuts } from "../tauri";

/** The two shortcuts, each changed by clicking it and pressing new keys (the recorder Settings uses too). When another
 * app has one's keys, it says so under them. */
export function ShortcutsStep({
  settings,
  save,
  problem,
}: {
  settings: Settings | null;
  save: (next: Shortcuts) => void;
  problem: Shown | null;
}) {
  const heading = (
    <>
      <h2 id="step-title" tabIndex={-1} aria-describedby="step-count">
        Your shortcuts
      </h2>
      <p className="soft">Press these in any app. Click a shortcut to change it.</p>
    </>
  );
  if (!settings) return heading;
  return (
    <>
      {heading}
      <ShortcutFields shortcuts={settings.shortcuts} unavailable={settings.unavailable} onChange={save} />
      {problem && (
        <p className="setup-problem" role="alert">
          {problem.shown} <ReportButton problem={problem.problem} />
        </p>
      )}
    </>
  );
}
