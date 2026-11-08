import type { UpdateState } from "../tauri";

/** What the Updates section says: its line, the release notes, and its button (null for none). */
export interface UpdateSummary {
  line: string;
  notes: string | null;
  problem: string | null;
  action: { label: string; run: "check" | "install" } | null;
}

export function updateSummary(update: UpdateState): UpdateSummary {
  const check = { label: "Check now", run: "check" } as const;
  switch (update.state) {
    case "unknown":
      return { line: "Not checked yet", notes: null, problem: null, action: check };
    case "checking":
      return { line: "Checking…", notes: null, problem: null, action: null };
    case "upToDate":
      return { line: "Voisynk is up to date", notes: null, problem: null, action: check };
    case "available":
      return {
        line: `Version ${update.version} is available`,
        notes: update.notes.trim() || null,
        problem: null,
        action: { label: "Update and restart", run: "install" },
      };
    case "downloading":
      return {
        line: update.percent === null ? `Downloading ${update.version}…` : `Downloading ${update.version}… ${update.percent}%`,
        notes: null,
        problem: null,
        action: null,
      };
    case "preparing":
      return { line: `Preparing the speech engine for ${update.version}…`, notes: null, problem: null, action: null };
    case "waitingForReading":
      return { line: `${update.version} is installed: Voisynk restarts when the reading stops`, notes: null, problem: null, action: null };
    case "failed":
      return update.version === null
        ? { line: "Couldn't check for updates", notes: null, problem: update.error, action: { label: "Retry", run: "check" } }
        : { line: `Couldn't update to ${update.version}`, notes: null, problem: update.error, action: { label: "Retry", run: "install" } };
  }
}
