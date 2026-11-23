import { ReportButton } from "../report/ReportButton";
import { commands, type HelperError } from "../tauri";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";

/** A short notice in the panel ("Nothing selected"), with an icon. */
export function PanelNotice({ text }: { text: string }) {
  return (
    <p className="panel-notice">
      <Icon name="info" />
      {text}
    </p>
  );
}

/** Why the macOS helper gave no text: a warning icon, the words, Open Settings for a missing permission, and Report. */
export function PanelProblem({ problem }: { problem: HelperError }) {
  return (
    <div className="panel-problem">
      <Icon name="warning" />
      <div>
        <p>{problem.error}</p>
        <div className="panel-problem-actions">
          {problem.kind === "permission" && (
            <Button onClick={() => void commands.openPermissionSettings(problem.code)}>Open Settings</Button>
          )}
          <ReportButton problem={problem.problem} variant="link" />
        </div>
      </div>
    </div>
  );
}
