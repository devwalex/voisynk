import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { ReportButton } from "../report/ReportButton";
import { commands, message, type UpdateState } from "../tauri";
import { updateSummary } from "./updates";

/**
 * Settings' Updates section: the version, "Check for updates automatically", and what the app knows about a newer
 * version, with Check now, Update and restart, or Retry. The menu's "Update to …" item scrolls it into view.
 */
export function UpdatesSection({ automatic, onAutomatic }: { automatic: boolean; onAutomatic: (on: boolean) => void }) {
  const [version, setVersion] = useState<string | null>(null);
  const [update, setUpdate] = useState<UpdateState>({ state: "unknown" });
  const [problem, setProblem] = useState<string | null>(null);
  const section = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    let heard = false; // an event is at least as new as the first fetch's answer
    void getVersion().then((v) => live && setVersion(v), () => {});
    const stops = [
      listen<UpdateState>("update-state", (event) => {
        heard = true;
        setUpdate(event.payload);
      }),
      listen("show-updates", () => section.current?.scrollIntoView({ block: "start" })),
    ];
    void Promise.all(stops)
      .then(() => commands.updateState())
      .then((state) => live && !heard && setUpdate(state))
      .catch(() => {});
    return () => {
      live = false;
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  const summary = updateSummary(update);
  const run = (action: "check" | "install") => {
    setProblem(null);
    (action === "check" ? commands.checkForUpdates() : commands.installUpdate()).catch((err) => setProblem(message(err)));
  };

  return (
    <>
      <h2 ref={section}>Updates</h2>
      <div className="settings-row">
        <span>Voisynk {version ?? ""}</span>
      </div>
      <div className="settings-row">
        <label>
          <input type="checkbox" checked={automatic} onChange={(e) => onAutomatic(e.target.checked)} /> Check for updates
          automatically
        </label>
      </div>
      <div className="settings-row" aria-live="polite">
        <span>
          {summary.line}
          {summary.problem && <span className="settings-problem"> · {summary.problem}</span>}
          {update.state === "failed" && <ReportButton problem={update.problem} />}
        </span>
        {summary.action && (
          <button type="button" onClick={() => run(summary.action!.run)}>
            {summary.action.label}
          </button>
        )}
      </div>
      {summary.notes && <p className="settings-notes">{summary.notes}</p>}
      {problem && (
        <p className="settings-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
