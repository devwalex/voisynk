import { useState } from "react";
import { Button } from "../ui/Button";
import { Row } from "../ui/Group";
import { commands } from "../tauri";

/** Where the row is: showing the offer, asking once, waiting for the uninstall to start, or having failed. */
export type UninstallState = "idle" | "asking" | "waiting" | "failed";

const FAILED = "Couldn't uninstall Voisynk. Try again.";

/** Starts the uninstall (the app quits when it works). A failure shows the sentence the command gave (it only ever
 * returns plain ones), or the fixed one when it gave anything else. */
export async function confirmUninstall(set: (state: UninstallState, message?: string) => void): Promise<void> {
  set("waiting");
  try {
    await commands.uninstall();
  } catch (err) {
    set("failed", typeof err === "string" && err.trim() !== "" ? err : FAILED);
  }
}

/** The row's look for a state; `onAsk`, `onCancel` and `onConfirm` are its buttons. */
export function UninstallView({ state, message, onAsk, onCancel, onConfirm }: { state: UninstallState; message?: string; onAsk: () => void; onCancel: () => void; onConfirm: () => void }) {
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
    <Row label="Uninstall Voisynk" detail={state === "failed" ? message || FAILED : "Removes Voisynk, its voice and everything it saved."}>
      <Button onClick={onAsk}>Uninstall…</Button>
    </Row>
  );
}

/** Settings → General's last row: removes Voisynk and everything it saved, after asking once. */
export function UninstallRow() {
  const [state, setState] = useState<UninstallState>("idle");
  const [message, setMessage] = useState<string | undefined>();
  const set = (next: UninstallState, text?: string) => {
    setState(next);
    setMessage(text);
  };
  return <UninstallView state={state} message={message} onAsk={() => setState("asking")} onCancel={() => setState("idle")} onConfirm={() => void confirmUninstall(set)} />;
}
