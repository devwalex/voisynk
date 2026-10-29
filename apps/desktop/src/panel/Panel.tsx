import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { highlightNote } from "../reading/logbook";
import { ReadingView } from "../reading/ReadingView";
import { useReading } from "../reading/useReading";
import { commands, type HelperError, type HighlightState, type ReadPayload } from "../tauri";
import { onState, onTick, openFull, START, type Highlight } from "./mode";

const WIDTH = 420;
const MAX_HEIGHT = 480;

/**
 * The floating panel: reads what was picked in another app, next to it. While the spoken word is highlighted in that
 * app, the panel is a small bar of controls (mode.ts).
 */
export function Panel() {
  const reading = useReading();
  const [source, setSource] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<HelperError | null>(null);
  const [highlight, setHighlight] = useState<Highlight>(START);
  const bar = highlight.mode === "bar" && !notice && !problem;
  const box = useRef<HTMLDivElement>(null);
  const panel = getCurrentWindow();

  function close() {
    reading.reader.pause();
    void commands.highlightEnd();
    void panel.hide();
  }

  const onRead = useEffectEvent((payload: ReadPayload) => {
    setNotice(null);
    setProblem(null);
    setHighlight(START);
    setSource(payload.source);
    reading.open(payload.text, payload.format, payload.source);
  });

  const onHighlight = useEffectEvent((state: HighlightState) => {
    const note = highlightNote(new Date(), state);
    if (note) void commands.logNote(note);
    setHighlight((current) => onState(current, state, Date.now()));
  });

  // Subscribed once: re-subscribing (each a round trip) on every render could lose an event in the gap.
  useEffect(() => {
    const stops = [
      listen<ReadPayload>("read", (event) => onRead(event.payload)),
      listen<HighlightState>("highlight-state", (event) => onHighlight(event.payload)),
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

  // A change waiting for the word to stay on (or off) screen takes effect when the hold is over.
  useEffect(() => {
    if (!highlight.pending) return;
    const timer = setTimeout(() => setHighlight((current) => onTick(current, Date.now())), highlight.pending.at - Date.now());
    return () => clearTimeout(timer);
  }, [highlight.pending]);

  // The spoken word and its sentence go to the highlight in the app. Nothing is sent while Core has no word (starting,
  // buffering), so the last one stays; a word Core couldn't place on the text, and a stopped or finished reading,
  // hide it.
  const { state } = reading;
  const hide = state.status === "empty" || state.status === "loading" || state.status === "stopped" || state.status === "ended";
  const word = hide ? null : state.currentWord?.source;
  const sentence = hide ? null : (state.currentSentence?.source ?? null);
  useEffect(() => {
    if (word === undefined) return;
    void commands.highlightWord(word, sentence).catch(() => {});
  }, [word?.start, word?.end, word === null, sentence?.start, sentence?.end]);

  // The window follows the panel's height (up to MAX_HEIGHT; the text scrolls inside). The bar and the full panel are
  // different boxes, so each is observed in turn.
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => {
      void panel.setSize(new LogicalSize(WIDTH, Math.min(Math.ceil(entry.borderBoxSize[0].blockSize) + 2, MAX_HEIGHT)));
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [bar]);

  if (bar) {
    return (
      <div className="panel-box bar" ref={box}>
        <div className="panel-bar" data-tauri-drag-region>
          <ReadingView reading={reading} compact />
          <button type="button" title="Show the text" aria-label="Show the text" onClick={() => setHighlight(openFull)}>
            ▤
          </button>
          <button type="button" title="Close (Esc)" aria-label="Close" onClick={close}>
            ✕
          </button>
        </div>
      </div>
    );
  }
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
