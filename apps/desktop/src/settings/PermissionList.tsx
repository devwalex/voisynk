import { useEffect, useState } from "react";
import { ReportButton } from "../report/ReportButton";
import { commands, message, problemOf, type Permissions } from "../tauri";

const PERMISSIONS: { code: string; label: string; granted: (p: Permissions) => boolean }[] = [
  { code: "accessibility", label: "Accessibility (read selected text)", granted: (p) => p.accessibility },
  { code: "screen-recording", label: "Screen Recording (pick from screen)", granted: (p) => p.screenRecording },
];

/** The two permissions, each with whether it's granted and a way into System Settings; checked again on focus. */
export function PermissionList() {
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [problemId, setProblemId] = useState<number | null>(null);

  useEffect(() => {
    function refresh() {
      commands.permissions().then(
        (next) => {
          setPermissions(next);
          setProblem(null);
        },
        (err) => {
          setProblem(message(err));
          setProblemId(problemOf(err));
        },
      );
    }
    refresh();
    window.addEventListener("focus", refresh); // after granting one in System Settings
    return () => window.removeEventListener("focus", refresh);
  }, []);

  return (
    <>
      {PERMISSIONS.map(({ code, label, granted }) => {
        const yes = permissions ? granted(permissions) : undefined;
        return (
          <div className="settings-row" key={code}>
            <span>
              {yes === undefined ? (
                <span className="settings-soft">Checking…</span>
              ) : (
                <span role="img" aria-label={yes ? "Granted" : "Not granted"}>
                  {yes ? "✓" : "✗"}
                </span>
              )}{" "}
              {label}
            </span>
            {yes === false && (
              <button type="button" onClick={() => void commands.openPermissionSettings(code)}>
                Open Settings
              </button>
            )}
          </div>
        );
      })}
      {problem && (
        <p className="settings-problem" role="alert">
          {problem} <ReportButton problem={problemId} />
        </p>
      )}
    </>
  );
}
