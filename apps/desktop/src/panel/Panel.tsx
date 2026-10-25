import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ReadingView } from "../reading/ReadingView";
import { useReading } from "../reading/useReading";
import { commands, type HelperError, type ReadPayload } from "../tauri";

const WIDTH = 420;
const MAX_HEIGHT = 480;

/** The floating panel: reads what was picked in another app, next to it. */
export function Panel() {
  const reading = useReading();
  const [source, setSource] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<HelperError | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const panel = getCurrentWindow();

  function close() {
    reading.reader.pause();
    void panel.hide();
  }

  const onRead = useEffectEvent((payload: ReadPayload) => {
    setNotice(null);
    setProblem(null);
    setSource(payload.source);
    reading.open(payload.text, payload.format, payload.source);
  });

  // Subscribed once: re-subscribing (each a round trip) on every render could lose an event in the gap.
  useEffect(() => {
    const stops = [
      listen<ReadPayload>("read", (event) => onRead(event.payload)),
      listen<string>("notice", (event) => {
        setProblem(null);
        setNotice(event.payload);
      }),
      listen<HelperError>("helper-error", (event) => {
        setNotice(null);
        setProblem(event.payload);
      }),
    ];
    return () => {
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  // A notice ("Nothing selected") shows for 2 s, then the panel goes away unless something is being read.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => {
      setNotice(null);
      if (!reading.reader.getState().document) void panel.hide();
    }, 2000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  // The window follows the panel's height (up to MAX_HEIGHT; the text scrolls inside).
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => {
      void panel.setSize(new LogicalSize(WIDTH, Math.min(Math.ceil(entry.contentRect.height) + 26, MAX_HEIGHT)));
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="panel-box" ref={box}>
      <div className="panel-header" data-tauri-drag-region>
        <span data-tauri-drag-region>{source ? `From ${source}` : "Voisynk"}</span>
        <button type="button" title="Close (Esc)" aria-label="Close" onClick={close}>
          ✕
        </button>
      </div>
      {notice && <p className="panel-notice">{notice}</p>}
      {problem && (
        <p className="panel-notice reading-status problem">
          {problem.error}
          {problem.kind === "permission" && (
            <button type="button" onClick={() => void commands.openPermissionSettings(problem.code)}>
              Open Settings
            </button>
          )}
        </p>
      )}
      {!notice && !problem && <ReadingView reading={reading} maxTextHeight={MAX_HEIGHT - 140} />}
    </div>
  );
}
