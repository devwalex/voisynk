import { commands } from "../tauri";
import type { EngineAction } from "./statusLine";

const BUTTONS: Record<EngineAction, { label: string; run: () => Promise<void> }> = {
  retry: { label: "Retry", run: commands.restartEngine },
  restart: { label: "Restart engine", run: commands.restartEngine },
  repair: { label: "Repair", run: commands.repairEngine },
  log: { label: "Show log", run: commands.showLog },
};

/** A button for each thing that can be done about the engine. */
export function EngineActions({ actions }: { actions: EngineAction[] }) {
  return (
    <>
      {actions.map((action) => (
        <button key={action} type="button" onClick={() => void BUTTONS[action].run()}>
          {BUTTONS[action].label}
        </button>
      ))}
    </>
  );
}
