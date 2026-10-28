import type { CacheCleared, CacheStats } from "@voisynk/browser";
import { megabytes } from "../reading/setup";

/** The speech cache row's state: no engine to ask, asking, the answer, or a failure. */
export type CacheState =
  | { state: "unavailable" }
  | { state: "loading" }
  | { state: "shown"; stats: CacheStats }
  | { state: "failed"; error: string };

/** What the row says: its line, notes under it, a problem, and whether "Clear cache" can be pressed. */
export interface CacheSummary {
  line: string;
  notes: string[];
  problem: string | null;
  canClear: boolean;
}

/** Bytes as whole megabytes, or "less than 1 MB" for a little that would round to nothing. */
function size(bytes: number): string {
  return bytes > 0 && bytes < 500_000 ? "less than 1 MB" : megabytes(bytes);
}

export function cacheSummary(cache: CacheState, cleared: CacheCleared | null = null): CacheSummary {
  switch (cache.state) {
    case "unavailable":
      return { line: "Speech cache: available once the speech engine is running", notes: [], problem: null, canClear: false };
    case "loading":
      return { line: "Speech cache: checking…", notes: [], problem: null, canClear: false };
    case "failed":
      return { line: "Speech cache", notes: [], problem: cache.error, canClear: true };
    case "shown": {
      const { stats } = cache;
      const notes: string[] = [];
      if (cleared) {
        const kept = cleared.kept > 0 ? ` · ${size(cleared.kept)} from the last hour kept for readings in progress` : "";
        notes.push((cleared.cleared > 0 ? `Cleared ${size(cleared.cleared)}` : "Nothing to clear") + kept);
      }
      if (stats.lowDisk) notes.push("Your Mac has less than 5 GB free, so the speech cache keeps only the last hour's speech.");
      const line = stats.pieces === 0 ? "Speech cache: empty" : `Speech cache: ${size(stats.bytes)} of ${megabytes(stats.limit)}`;
      return { line, notes, problem: null, canClear: stats.pieces > 0 };
    }
  }
}
