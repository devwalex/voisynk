import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import { commands } from "../tauri";
import { Button } from "../ui/Button";

/** The problems whose reports this window has seen sent ("report-sent"), kept for the window's life: a button that
 * shows again later (the status line's comes and goes) stays away. */
const sent = new Set<number>();
const watchers = new Set<() => void>();

// From the window's start, not its first button's: a report sent before a button shows still takes it away.
void listen<number>("report-sent", (event) => {
  sent.add(event.payload);
  for (const watcher of watchers) watcher();
}).catch(() => {});

function watch(changed: () => void): () => void {
  watchers.add(changed);
  return () => void watchers.delete(changed);
}

/** Report, beside a failure that shouldn't happen: opens the report window for its problem. Not shown without a
 * problem (a build without the Sentry key, or a failure whose cause is known), nor once its report is sent. A plain
 * button, or a link (the panel's problem). */
export function ReportButton({ problem, variant = "plain" }: { problem: number | null | undefined; variant?: "plain" | "link" }) {
  const sentYet = () => problem != null && sent.has(problem);
  // The same answer when there's no window (the tests' server rendering): nothing has been sent there.
  const done = useSyncExternalStore(watch, sentYet, sentYet);
  if (problem === null || problem === undefined || done) return null;
  return (
    <Button variant={variant} onClick={() => void commands.openReport(problem)}>
      Report
    </Button>
  );
}
