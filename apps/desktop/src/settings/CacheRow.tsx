import { createHttpCache, type CacheCleared } from "@voisynk/browser";
import { useEffect, useMemo, useRef, useState } from "react";
import { message, type EngineStatus } from "../tauri";
import { cacheSummary, type CacheState } from "./cache";

// Not the reading windows' UNREACHABLE: there, Restart is below the message; in Settings it is above this row.
const CACHE_UNREACHABLE = "The speech engine isn't answering. Restart it above.";

/** Settings' speech cache row: its size, refreshed whenever Settings comes to the front, and "Clear cache". */
export function CacheRow({ engine }: { engine: EngineStatus }) {
  const url = engine.state === "ready" ? engine.url : null;
  const cache = useMemo(() => (url ? createHttpCache(`${url}/api`, { unreachable: CACHE_UNREACHABLE }) : null), [url]);
  const [state, setState] = useState<CacheState>({ state: "unavailable" });
  const [cleared, setCleared] = useState<CacheCleared | null>(null);
  const [clearing, setClearing] = useState(false);
  // The engine answers on threads, so answers can arrive out of order: only the newest request may write.
  const seq = useRef(0);
  const currentCache = useRef(cache);
  currentCache.current = cache;

  useEffect(() => {
    setCleared(null);
    setClearing(false);
    if (!cache) {
      setState({ state: "unavailable" });
      return;
    }
    let live = true;
    // The window is hidden, not closed, so it refreshes on focus (when it is shown again) as well as now.
    const refresh = () => {
      const n = ++seq.current;
      return cache.stats().then(
        (stats) => live && n === seq.current && setState({ state: "shown", stats, cleared: null }),
        (err) => live && n === seq.current && setState({ state: "failed", error: message(err) }),
      );
    };
    setState({ state: "loading" });
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      seq.current++;
      window.removeEventListener("focus", refresh);
    };
  }, [cache]);

  const summary = cacheSummary(state.state === "shown" ? { ...state, cleared } : state);

  async function clear() {
    if (!cache || clearing || !summary.canClear) return;
    const n = ++seq.current;
    setClearing(true);
    try {
      const result = await cache.clear();
      const stats = await cache.stats();
      if (n !== seq.current) return;
      setCleared(result);
      setState({ state: "shown", stats, cleared: null });
    } catch (err) {
      if (n === seq.current) setState({ state: "failed", error: message(err) });
    } finally {
      // A newer refresh mustn't leave the button stuck; only an engine change (which already reset it) skips this.
      if (currentCache.current === cache) setClearing(false);
    }
  }

  return (
    <>
      <div className="settings-row">
        <span>{summary.line}</span>
        <button type="button" aria-disabled={!summary.canClear || clearing} onClick={() => void clear()}>
          {clearing ? "Clearing…" : "Clear cache"}
        </button>
      </div>
      <div role="status">
        {summary.notes.map((note) => (
          <p key={note} className="settings-hint">
            {note}
          </p>
        ))}
      </div>
      {summary.problem && (
        <p className="settings-problem settings-refusal" role="alert">
          {summary.problem}
        </p>
      )}
    </>
  );
}
