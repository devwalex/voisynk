import { createHttpCache, type CacheCleared } from "@voisynk/browser";
import { useEffect, useMemo, useRef, useState } from "react";
import { plainCache } from "../reading/plain";
import type { Shown } from "../reading/statusLine";
import { ReportButton } from "../report/ReportButton";
import { message, problemLog, type EngineStatus } from "../tauri";
import { Button } from "../ui/Button";
import { Group, Row } from "../ui/Group";
import { cacheSummary, type CacheState } from "./cache";

// Not the reading windows' UNREACHABLE: there, Restart is below the message; in Settings it is above this row.
const CACHE_UNREACHABLE = "The speech engine isn't answering. Restart it above.";

/** Settings' speech cache row: its size, refreshed whenever Settings comes to the front, and "Clear cache". */
export function CacheRow({ engine }: { engine: EngineStatus }) {
  const url = engine.state === "ready" ? engine.url : null;
  const key = engine.state === "ready" ? engine.key : undefined;
  /** The last failure logged as a problem: Report is offered while it's the one shown. */
  const [logged, setLogged] = useState<Shown | null>(null);
  const cache = useMemo(() => {
    const log = problemLog((shown, problem) => setLogged({ shown, problem }));
    return url ? plainCache(createHttpCache(`${url}/api`, { unreachable: CACHE_UNREACHABLE, key }), log, [CACHE_UNREACHABLE]) : null;
  }, [url, key]);
  const [state, setState] = useState<CacheState>({ state: "unavailable" });
  const [cleared, setCleared] = useState<CacheCleared | null>(null);
  const [clearing, setClearing] = useState(false);
  // The engine answers on threads, so answers can arrive out of order: only the newest request may write.
  const seq = useRef(0);
  const clearingNow = useRef(false); // a clear is under way: refreshes wait for its answer, which is the newest

  useEffect(() => {
    clearingNow.current = false;
    setCleared(null);
    setClearing(false);
    if (!cache) {
      setState({ state: "unavailable" });
      return;
    }
    let live = true;
    // The window is hidden, not closed, so it refreshes on focus (when it is shown again) as well as now.
    const refresh = () => {
      if (clearingNow.current) return; // the clear asks for the size itself, after deleting
      const n = ++seq.current;
      void cache.stats().then(
        (stats) => live && n === seq.current && setState({ state: "shown", stats }),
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

  const summary = cacheSummary(state, cleared);

  async function clear() {
    if (!cache || clearingNow.current || !summary.canClear) return;
    const n = ++seq.current; // also drops a refresh already in flight
    clearingNow.current = true;
    setClearing(true);
    setCleared(null); // a failed clear mustn't leave the previous clear's note looking like its result
    try {
      const result = await cache.clear();
      const stats = await cache.stats();
      if (n !== seq.current) return;
      setCleared(result);
      setState({ state: "shown", stats });
    } catch (err) {
      if (n === seq.current) setState({ state: "failed", error: message(err) });
    } finally {
      // Only an engine change moves seq during a clear, and the effect has already reset both then.
      if (n === seq.current) {
        clearingNow.current = false;
        setClearing(false);
      }
    }
  }

  return (
    <>
      <Group>
        <Row label={summary.line}>
          <Button aria-disabled={!summary.canClear || clearing} onClick={() => void clear()}>
            {clearing ? "Clearing…" : "Clear cache"}
          </Button>
        </Row>
      </Group>
      <div role="status">
        {summary.notes.map((note) => (
          <p key={note} className="group-note">
            {note}
          </p>
        ))}
      </div>
      {summary.problem && (
        <p className="problem-line" role="alert">
          {summary.problem} <ReportButton problem={logged?.shown === summary.problem ? logged.problem : null} />
        </p>
      )}
    </>
  );
}
