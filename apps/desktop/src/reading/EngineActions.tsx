import { useEffect, useState } from "react";
import { ReportButton } from "../report/ReportButton";
import { commands, type EngineStatus } from "../tauri";
import { Button } from "../ui/Button";
import { advance, pendingFor, PENDING_LIMIT_MS, type Pending } from "./pending";
import type { EngineAction } from "./statusLine";

const BUTTONS: Record<Exclude<EngineAction, "report">, { label: string; busy: string; run: () => Promise<void> }> = {
  retry: { label: "Retry", busy: "Retrying…", run: commands.restartEngine },
  restart: { label: "Restart engine", busy: "Restarting…", run: commands.restartEngine },
  repair: { label: "Repair", busy: "Repairing…", run: commands.repairEngine },
};

/**
 * A button for each thing that can be done about the engine; Report opens the report window for `problem`.
 * After a click the buttons wait until the engine shows how it went: each click used to queue another restart.
 */
export function EngineActions({ actions, engine, problem = null }: { actions: EngineAction[]; engine: EngineStatus; problem?: number | null }) {
  const [pending, setPending] = useState<Pending | null>(null);

  useEffect(() => {
    setPending((p) => advance(p, engine, Date.now()));
  }, [engine]);

  // The engine may never answer, so the click ends by itself.
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPending((p) => advance(p, engine, Date.now())), Math.max(0, pending.at + PENDING_LIMIT_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [pending, engine]);

  function click(action: Exclude<EngineAction, "report">) {
    if (pending) return;
    setPending(pendingFor(action, engine, Date.now()));
    void BUTTONS[action].run();
  }

  return (
    <>
      {actions.map((action) =>
        action === "report" ? (
          <ReportButton key={action} problem={problem} />
        ) : (
          <Button key={action} aria-disabled={pending ? true : undefined} onClick={() => click(action)}>
            {pending?.action === action ? BUTTONS[action].busy : BUTTONS[action].label}
          </Button>
        ),
      )}
    </>
  );
}
