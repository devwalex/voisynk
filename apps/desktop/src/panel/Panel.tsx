import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { highlightNote } from "../reading/logbook";
import { ReadingView } from "../reading/ReadingView";
import { ReadingTimings } from "../reading/timings";
import { useReading } from "../reading/useReading";
import { commands, type HelperError, type HighlightEvent, type ReadPayload } from "../tauri";
import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { PanelNotice, PanelProblem } from "./PanelMessage";
import { closeAfterEnd, finish, onState, onTick, openFull, settle, shrink, start, type Highlight } from "./mode";
import { notice as aNotice, noticeLasts, waiting, type Notice } from "./notice";

/** The full panel's tallest (app.css .panel-box max-height); its text scrolls inside. */
const MAX_HEIGHT = 360;

/**
 * The floating panel: reads what was picked in another app, in a corner of the screen. While the spoken word is highlighted in that
 * app, the panel is a small bar of controls (mode.ts).
 */
export function Panel() {
  const reading = useReading();
  const [source, setSource] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [problem, setProblem] = useState<HelperError | null>(null);
  const [highlight, setHighlight] = useState<Highlight>(() => start(false));
  /** The panel was pointed at, clicked or typed in since the reading ended: it doesn't close on its own. */
  const [touched, setTouched] = useState(false);
  /** The highlight session of the reading on show: its words go to it, and another session's states are ignored. */
  const session = useRef<number | null>(null);
  const bar = highlight.mode === "bar" && !notice && !problem;
  /** The timings of the reading on show, for the log (none when the app didn't say when it was asked). */
  const timings = useRef<ReadingTimings | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const panel = getCurrentWindow();

  function close() {
    reading.reader.pause();
    setHighlight(settle);
    void commands.highlightEnd().catch(() => {});
    void panel.hide();
  }

  /** Mark a step of the reading's start, and say the timings once they're all known. */
  function mark(step: "text" | "audio" | "placed" | "panel") {
    timings.current?.mark(step, Date.now());
    const note = timings.current?.line(new Date());
    if (note) void commands.logNote(note).catch(() => {});
  }

  const onRead = useEffectEvent((payload: ReadPayload) => {
    timings.current = payload.asked === null ? null : new ReadingTimings(payload.asked, payload.highlight !== null);
    mark("text");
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
    // The first notPlaced (retrying or not) is when the panel takes over, so the "Reading started" line says when it
    // was used. A late "placed" is logged by its own note; after the line is said, marks change nothing.
    if (event.state === "placed") mark("placed");
    else if (event.state === "notPlaced") mark("panel");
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
        setNotice(aNotice(event.payload));
        setHighlight(settle);
      }),
      // A pick waits for the text recognition to get ready (the first time on a Mac): this stays until the reading, a
      // notice or an error arrives.
      listen<string>("waiting", (event) => {
        setProblem(null);
        setNotice(waiting(event.payload));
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

  // A notice ("Nothing selected") shows for 2 s, then the panel goes away unless something is being read. A wait stays.
  useEffect(() => {
    const lasts = noticeLasts(notice);
    if (lasts === null) return;
    const timer = setTimeout(() => {
      setNotice(null);
      if (!reading.reader.getState().document) void panel.hide();
    }, lasts);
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
  // The first time the reading's audio plays is a step of its start (marked once: later marks are ignored).
  const playing = state.status === "playing";
  useEffect(() => {
    if (playing) mark("audio");
  }, [playing]);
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

  // The window follows the panel's size (up to MAX_HEIGHT tall; the text scrolls inside), kept on its screen. The bar's
  // size is remembered, so the next reading in the app shows as the bar from the start.
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => {
      // Exactly the box, to the screen's pixel, so no strip of window shows beside it. The bar is as wide as its
      // controls; the full panel has its own width.
      const scale = window.devicePixelRatio || 1;
      const fit = (size: number) => Math.ceil(size * scale) / scale;
      const { inlineSize, blockSize } = entry.borderBoxSize[0];
      void commands.fitPanel(fit(inlineSize), Math.min(fit(blockSize), MAX_HEIGHT), entry.target.classList.contains("bar")).catch(() => {});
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
        <span className="panel-source" data-tauri-drag-region>
          <Icon name="app" />
          {source ? `From ${source}` : "Voisynk"}
        </span>
        {!notice && !problem && <IconButton icon="shrink" label="Shrink to the bar" onClick={() => setHighlight(shrink)} />}
        <IconButton icon="close" label="Close" shortcut="Esc" onClick={close} />
      </div>
      {notice && <PanelNotice text={notice.text} />}
      {problem && <PanelProblem problem={problem} />}
      {!notice && !problem && <ReadingView reading={reading} compact={bar} maxTextHeight={MAX_HEIGHT - 140} />}
      {bar && (
        <>
          <IconButton icon="expand" label="Show the text" className="soft-button" onClick={() => setHighlight(openFull)} />
          <IconButton icon="close" label="Close" shortcut="Esc" className="soft-button" onClick={close} />
        </>
      )}
    </div>
  );
}
