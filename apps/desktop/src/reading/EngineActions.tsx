import { ReportButton } from "../report/ReportButton";
import { commands } from "../tauri";
import { Button } from "../ui/Button";
import type { EngineAction } from "./statusLine";

const BUTTONS: Record<Exclude<EngineAction, "report">, { label: string; run: () => Promise<void> }> = {
  retry: { label: "Retry", run: commands.restartEngine },
  restart: { label: "Restart engine", run: commands.restartEngine },
  repair: { label: "Repair", run: commands.repairEngine },
  log: { label: "Show log", run: commands.showLog },
};

/** A button for each thing that can be done about the engine; Report opens the report window for `problem`. */
export function EngineActions({ actions, problem = null }: { actions: EngineAction[]; problem?: number | null }) {
  return (
    <>
      {actions.map((action) =>
        action === "report" ? (
          <ReportButton key={action} problem={problem} />
        ) : (
          <Button key={action} onClick={() => void BUTTONS[action].run()}>
            {BUTTONS[action].label}
          </Button>
        ),
      )}
    </>
  );
}
