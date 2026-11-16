import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import { commands } from "../tauri";

/** The problems whose reports this window has seen sent ("report-sent"), kept for the window's life: a button that
 * shows again later (the status line's comes and goes) stays away. */
const sent = new Set<number>();
const watchers = new Set<() => void>();
let listening = false;

function watch(changed: () => void): () => void {
  if (!listening) {
    listening = true;
    void listen<number>("report-sent", (event) => {
      sent.add(event.payload);
      for (const watcher of watchers) watcher();
    });
  }
  watchers.add(changed);
  return () => void watchers.delete(changed);
}

/** Report, beside a failure that shouldn't happen: opens the report window for its problem. Not shown without a
 * problem (a build without the Sentry key, or a failure whose cause is known), nor once its report is sent. */
export function ReportButton({ problem }: { problem: number | null | undefined }) {
  const done = useSyncExternalStore(watch, () => problem != null && sent.has(problem));
  if (problem === null || problem === undefined || done) return null;
  return (
    <button type="button" onClick={() => void commands.openReport(problem)}>
      Report
    </button>
  );
}
