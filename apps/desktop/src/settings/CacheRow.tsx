import { createHttpCache } from "@voisynk/browser";
import { useEffect, useMemo, useState } from "react";
import { UNREACHABLE } from "../reading/statusLine";
import { message, type EngineStatus } from "../tauri";
import { cacheSummary, type CacheState } from "./cache";

/** Settings' speech cache row: its size, refreshed whenever Settings comes to the front, and "Clear cache". */
export function CacheRow({ engine }: { engine: EngineStatus }) {
  const url = engine.state === "ready" ? engine.url : null;
  const cache = useMemo(() => (url ? createHttpCache(`${url}/api`, { unreachable: UNREACHABLE }) : null), [url]);
  const [state, setState] = useState<CacheState>({ state: "unavailable" });
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    if (!cache) {
      setState({ state: "unavailable" });
      return;
    }
    let live = true;
    // The window is hidden, not closed, so it refreshes on focus (when it is shown again) as well as now.
    const refresh = () =>
      cache.stats().then(
        (stats) => live && setState((now) => ({ state: "shown", stats, cleared: now.state === "shown" ? now.cleared : null })),
        (err) => live && setState({ state: "failed", error: message(err) }),
      );
    setState({ state: "loading" });
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      window.removeEventListener("focus", refresh);
    };
  }, [cache]);

  async function clear() {
    if (!cache) return;
    setClearing(true);
    try {
      const cleared = await cache.clear();
      setState({ state: "shown", stats: await cache.stats(), cleared });
    } catch (err) {
      setState({ state: "failed", error: message(err) });
    } finally {
      setClearing(false);
    }
  }

  const summary = cacheSummary(state);
  return (
    <>
      <div className="settings-row">
        <span>{summary.line}</span>
        <button type="button" disabled={!summary.canClear || clearing} onClick={() => void clear()}>
          {clearing ? "Clearing…" : "Clear cache"}
        </button>
      </div>
      {summary.notes.map((note) => (
        <p key={note} className="settings-hint" role="status">
          {note}
        </p>
      ))}
      {summary.problem && (
        <p className="settings-problem settings-refusal" role="alert">
          {summary.problem}
        </p>
      )}
    </>
  );
}
