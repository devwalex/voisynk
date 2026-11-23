import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { highlightNote } from "../reading/logbook";
import { ReadingView } from "../reading/ReadingView";
import { useReading } from "../reading/useReading";
import { ReportButton } from "../report/ReportButton";
import { commands, type HelperError, type HighlightEvent, type ReadPayload } from "../tauri";
import { closeAfterEnd, finish, onState, onTick, openFull, settle, shrink, start, type Highlight } from "./mode";

const MAX_HEIGHT = 480;

/** Two arrows: pointing in (back to the bar) or out (the full panel). */
function Arrows({ inward }: { inward: boolean }) {
  const path = inward
    ? "M20 4 14 10M14 5v5h5M4 20l6-6M5 14h5v5"
    : "M14 10l6-6M15 4h5v5M10 14l-6 6M4 15v5h5";
  return (
    <svg className="arrows" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

/**
 * The floating panel: reads what was picked in another app, next to it. While the spoken word is highlighted in that
 * app, the panel is a small bar of controls (mode.ts).
 */
export function Panel() {
  const reading = useReading();
  const [source, setSource] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<HelperError | null>(null);
  const [highlight, setHighlight] = useState<Highlight>(() => start(false));
  /** The panel was pointed at, clicked or typed in since the reading ended: it doesn't close on its own. */
  const [touched, setTouched] = useState(false);
  /** The highlight session of the reading on show: its words go to it, and another session's states are ignored. */
  const session = useRef<number | null>(null);
  const bar = highlight.mode === "bar" && !notice && !problem;
  const box = useRef<HTMLDivElement>(null);
  const panel = getCurrentWindow();

  function close() {
    reading.reader.pause();
    setHighlight(settle);
    void commands.highlightEnd().catch(() => {});
    void panel.hide();
  }

  const onRead = useEffectEvent((payload: ReadPayload) => {
    setNotice(null);
    setProblem(null);
    session.current = payload.highlight;
    setHighlight(start(payload.highlight !== null));
    setSource(payload.source);
    reading.open(payload.text, payload.format, payload.source);
  });

  const onHighlight = useEffectEvent((event: HighlightEvent) => {
    if (event.session !== session.current) return;
    if (event.state === "clicked") return reading.readFrom(event.word.start);
    const note = highlightNote(new Date(), event);
    if (note) void commands.logNote(note).catch(() => {});
    const now = Date.now();
    setHighlight((current) => onState(current, event, now));
  });

  // Subscribed once: re-subscribing (each a round trip) on every render could lose an event in the gap. A notice or a
  // helper error comes with a new reading's highlight already ended, so the panel stays full until the next one.
  useEffect(() => {
    const stops = [
      listen<ReadPayload>("read", (event) => onRead(event.payload)),
      listen<HighlightEvent>("highlight-state", (event) => onHighlight(event.payload)),
      listen<string>("notice", (event) => {
        setProblem(null);
        setNotice(event.payload);
        setHighlight(settle);
      }),
      listen<HelperError>("helper-error", (event) => {
        setNotice(null);
        setProblem(event.payload);
        setHighlight(settle);
      }),
      // The screen picker opened, and the panel is put away until the pick is read (or cancelled): pause, as closing.
      listen("picking", () => {
        reading.reader.pause();
        setHighlight(settle);
        setTouched(true); // a finished reading's panel doesn't close while it's away: a cancelled pick brings it back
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

  // A change waiting for the word to stay on (or off) screen takes effect when the hold is over: at its own time, so
  // a timer firing a little early (or a clock change) can't leave it waiting for good.
  useEffect(() => {
    const pending = highlight.pending;
    if (!pending) return;
    const timer = setTimeout(
      () => setHighlight((current) => (current.pending === pending ? onTick(current, pending.at) : current)),
      Math.max(0, pending.at - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [highlight.pending]);

  // The spoken word and its sentence go to the highlight in the app. Nothing is sent while Core has no word (starting,
  // buffering), so the last one stays; a word Core couldn't place on the text, and a stopped or finished reading,
  // hide it (null).
  const { state } = reading;
  const hide = state.status === "empty" || state.status === "loading" || state.status === "stopped" || state.status === "ended";
  const word = hide ? null : state.currentWord?.source;
  const sentence = hide ? null : (state.currentSentence?.source ?? null);
  // A finished reading shrinks to the bar, which closes on its own after a while unless the panel is touched.
  const ended = state.status === "ended";
  useEffect(() => {
    if (ended) setHighlight(finish);
    else setTouched(false);
  }, [ended]);
  const closeOnItsOwn = useEffectEvent(() => close());
  const closeIn = closeAfterEnd(ended, touched);
  useEffect(() => {
    if (closeIn === null) return;
    const timer = setTimeout(closeOnItsOwn, closeIn);
    return () => clearTimeout(timer);
  }, [closeIn]);
  const touch = () => ended && setTouched(true);

  useEffect(() => {
    if (word === undefined || session.current === null) return;
    void commands.highlightWord(session.current, word, sentence).catch(() => {});
    // Keyed on the spans' ends and on whether the word is hidden, not on the objects (Core makes new ones each
    // state), so each change sends one line and nothing else does.
  }, [word?.start, word?.end, word === null, sentence?.start, sentence?.end]);

  // The window follows the panel's height (up to MAX_HEIGHT; the text scrolls inside), kept on its screen. The bar's
  // height is remembered, so the next reading in the app shows as the bar from the start.
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => {
      // Exactly the box: the window is blurred edge to edge, so any extra would show as a strip without the tint.
      const height = Math.min(Math.ceil(entry.borderBoxSize[0].blockSize), MAX_HEIGHT);
      void commands.fitPanel(height, entry.target.classList.contains("bar")).catch(() => {});
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  // One tree for the bar and the full panel, with the reading view in the same place in both, so switching keeps its
  // state (an open menu, the focus). The bar can be dragged from anywhere but its controls.
  return (
    <div
      className={`panel-box${bar ? " bar" : ""}`}
      ref={box}
      data-tauri-drag-region={bar ? "deep" : undefined}
      onPointerEnter={touch}
      onPointerMove={touch} // a pointer already resting on it when the reading ends
      onPointerDown={touch}
      onKeyDown={touch}
    >
      <div className="panel-header" data-tauri-drag-region hidden={bar}>
        <span data-tauri-drag-region>{source ? `From ${source}` : "Voisynk"}</span>
        {!notice && !problem && (
          <button type="button" title="Shrink to the bar" aria-label="Shrink to the bar" onClick={() => setHighlight(shrink)}>
            <Arrows inward />
          </button>
        )}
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
          <ReportButton problem={problem.problem} />
        </p>
      )}
      {!notice && !problem && <ReadingView reading={reading} compact={bar} maxTextHeight={MAX_HEIGHT - 140} />}
      {bar && (
        <>
          <button
            type="button"
            className="bar-button"
            title="Show the text"
            aria-label="Show the text"
            onClick={() => setHighlight(openFull)}
          >
            <Arrows inward={false} />
          </button>
          <button type="button" className="bar-button" title="Close (Esc)" aria-label="Close" onClick={close}>
            ✕
          </button>
        </>
      )}
    </div>
  );
}
