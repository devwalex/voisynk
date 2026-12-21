import { useEffect, useRef, useState } from "react";
import { ReportButton } from "../report/ReportButton";
import { commands, message, problemOf, type Permissions } from "../tauri";
import { Button } from "../ui/Button";
import { Group, Row } from "../ui/Group";
import { Status } from "../ui/Status";

const PERMISSIONS: { code: string; label: string; detail: string; granted: (p: Permissions) => boolean }[] = [
  { code: "accessibility", label: "Accessibility", detail: "Allows Voisynk to read text you select in other apps.", granted: (p) => p.accessibility },
  { code: "screen-recording", label: "Screen Recording", detail: "Allows Voisynk to read text displayed anywhere on your screen.", granted: (p) => p.screenRecording },
];

/** The two permissions as rows: "Allowed", or Open Settings (System Settings at its pane). Checked again whenever the
 * window gets focus, so coming back from System Settings shows the change. Setup and Settings' Permissions tab use it. */
export function PermissionRows() {
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [problemId, setProblemId] = useState<number | null>(null);

  const latest = useRef(0);

  useEffect(() => {
    let live = true;
    function refresh() {
      const ask = ++latest.current;
      commands.permissions().then(
        (next) => {
          if (!live || ask !== latest.current) return; // an older answer arriving late
          setPermissions(next);
          setProblem(null);
        },
        (err) => {
          if (!live || ask !== latest.current) return;
          setProblem(message(err));
          setProblemId(problemOf(err));
        },
      );
    }
    refresh();
    window.addEventListener("focus", refresh); // after allowing one in System Settings
    return () => {
      live = false;
      window.removeEventListener("focus", refresh);
    };
  }, []);

  return (
    <>
      <Group>
        {PERMISSIONS.map(({ code, label, detail, granted }) => {
          const allowed = permissions ? granted(permissions) : undefined;
          return (
            <Row key={code} label={label} detail={detail}>
              {allowed === undefined && !problem ? (
                <span className="soft">Checking…</span>
              ) : allowed === true ? (
                <Status tone="ok">Allowed</Status>
              ) : (
                <Button onClick={() => void commands.openPermissionSettings(code)}>Open Settings</Button>
              )}
            </Row>
          );
        })}
      </Group>
      {problem && (
        <p className="problem-line" role="alert">
          {problem} <ReportButton problem={problemId} />
        </p>
      )}
    </>
  );
}
