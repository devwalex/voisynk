import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { ReportButton } from "../report/ReportButton";
import { commands, message, type UpdateState } from "../tauri";
import { Button } from "../ui/Button";
import { Group, Row } from "../ui/Group";
import { Switch } from "../ui/Switch";
import { updateSummary } from "./updates";

/**
 * Settings' Updates tab: the version, "Check for updates automatically", and what the app knows about a newer version,
 * with Check now, Update and restart (the main button), or Retry. The menu's update item opens Settings here.
 */
export function UpdatesTab({ automatic, onAutomatic }: { automatic: boolean; onAutomatic: (on: boolean) => void }) {
  const [version, setVersion] = useState<string | null>(null);
  const [update, setUpdate] = useState<UpdateState>({ state: "unknown" });
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    let heard = false; // an event is at least as new as the first fetch's answer
    void getVersion().then((v) => live && setVersion(v), () => {});
    const stop = listen<UpdateState>("update-state", (event) => {
      heard = true;
      setUpdate(event.payload);
    });
    void stop
      .then(() => commands.updateState())
      .then((state) => live && !heard && setUpdate(state))
      .catch(() => {});
    return () => {
      live = false;
      void stop.then((unlisten) => unlisten());
    };
  }, []);

  const summary = updateSummary(update);
  const run = (action: "check" | "install") => {
    setProblem(null);
    (action === "check" ? commands.checkForUpdates() : commands.installUpdate()).catch((err) => setProblem(message(err)));
  };

  return (
    <>
      <Group>
        <Row label={`Voisynk ${version ?? ""}`} />
        <Row label="Check for updates automatically">
          <Switch label="Check for updates automatically" checked={automatic} onChange={onAutomatic} />
        </Row>
        <Row
          label={<span aria-live="polite">{summary.line}</span>}
          detail={
            // Always there (empty when all is well), so a screen reader says the reason when it appears; Report shows
            // for any failed update, whatever its words.
            <span className="problem-text" role="status">
              {summary.problem} {update.state === "failed" && <ReportButton problem={update.problem} />}
            </span>
          }
        >
          {summary.action && (
            <Button variant={summary.action.run === "install" ? "primary" : "plain"} onClick={() => run(summary.action!.run)}>
              {summary.action.label}
            </Button>
          )}
        </Row>
      </Group>
      {summary.notes && <p className="update-notes">{summary.notes}</p>}
      {problem && (
        <p className="problem-line" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
