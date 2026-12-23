import { useState } from "react";
import { Button } from "../ui/Button";
import { Row } from "../ui/Group";
import { commands } from "../tauri";

/** Where the row is: showing the offer, asking once, waiting for the uninstall to start, or having failed. */
export type UninstallState = "idle" | "asking" | "waiting" | "failed";

const FAILED = "Couldn't uninstall Voisynk. Try again.";

/** Starts the uninstall (the app quits when it works). The failure shown is always the same plain sentence. */
export async function confirmUninstall(set: (state: UninstallState) => void): Promise<void> {
  set("waiting");
  try {
    await commands.uninstall();
  } catch {
    set("failed");
  }
}

/** The row's look for a state; `onAsk`, `onCancel` and `onConfirm` are its buttons. */
export function UninstallView({ state, onAsk, onCancel, onConfirm }: { state: UninstallState; onAsk: () => void; onCancel: () => void; onConfirm: () => void }) {
  if (state === "asking" || state === "waiting") {
    const waiting = state === "waiting";
    return (
      <Row label="Uninstall Voisynk? This can't be undone.">
        <Button onClick={onCancel} disabled={waiting}>
          Cancel
        </Button>
        <Button variant="danger" onClick={onConfirm} disabled={waiting}>
          Uninstall
        </Button>
      </Row>
    );
  }
  return (
    <Row label="Uninstall Voisynk" detail={state === "failed" ? FAILED : "Removes Voisynk, its voice and everything it saved."}>
      <Button onClick={onAsk}>Uninstall…</Button>
    </Row>
  );
}

/** Settings → General's last row: removes Voisynk and everything it saved, after asking once. */
export function UninstallRow() {
  const [state, setState] = useState<UninstallState>("idle");
  return <UninstallView state={state} onAsk={() => setState("asking")} onCancel={() => setState("idle")} onConfirm={() => void confirmUninstall(setState)} />;
}
