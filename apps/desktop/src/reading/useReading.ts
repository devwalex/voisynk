import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createHtmlAudio, createHttpEngine, voiceLabel } from "@voisynk/browser";
import {
  createReader,
  createSpeechDocument,
  spokenOffsetOf,
  type Reader,
  type ReaderState,
  type SourceFormat,
  type SpeechDocument,
  type SpeechEngine,
} from "@voisynk/core";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { commands, message, problemLog, type EngineStatus, type Settings } from "../tauri";
import { engineRestarted, readingHeader, voiceChange } from "./logbook";
import { plainAudio, plainEngine } from "./plain";
import { remakeNow } from "./restart";
import { UNREACHABLE, type Shown } from "./statusLine";

/** Text to read, how to read it, and where it came from (an app's name, "Clipboard", "Screen", …). */
interface Choice {
  text: string;
  format: SourceFormat;
  source: string;
}

/** What the Reader holds: the text, and the engine client that made its speech (each engine run has its own). */
interface Opened {
  choice: Choice;
  client: SpeechEngine;
}

/** Why a text is spoken: newly opened, again in another voice, or again because the engine restarted. */
type Why = "new" | "voice" | "restart";

export interface Reading {
  reader: Reader;
  state: ReaderState;
  engine: EngineStatus;
  settings: Settings | null;
  voices: string[];
  /** A problem with the text itself (e.g. "Nothing to read."), shown in the status line. */
  error: string | null;
  /** The last failure of the engine, its audio or its voices that was logged as a problem: Report is offered while the
   * status line shows it. */
  problem: Shown | null;
  /** Text opened while the engine starts: shown at once, read as soon as the engine is ready. */
  pending: string | null;
  /** Read `text` (from `source`, for the log) from the start: now if the engine is ready, else as soon as it is. */
  open(text: string, format: SourceFormat, source: string): void;
  setVoice(voice: string): void;
  setSpeed(speed: number): void;
  /** Play, or go on: a reading made by an engine that has since restarted is made again first. */
  play(): void;
  /** Read from `offset` of the text on show (its source), playing if it isn't: a word clicked in the panel or the app. */
  readFrom(offset: number): void;
}

/**
 * One window's reading: a Reader over the local speech engine, following the engine's status and the user's
 * settings. Starting to play here pauses every other window (one reading at a time).
 */
export function useReading(): Reading {
  const [problem, setProblem] = useState<Shown | null>(null);
  // Each failure is logged as a problem; the status line offers Report while it shows that failure.
  const log = useMemo(() => problemLog((shown, id) => setProblem({ shown, problem: id })), []);
  const reader = useMemo(() => createReader(plainAudio(createHtmlAudio(new Audio()), log)), [log]);
  const [state, setState] = useState(reader.getState());
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [voices, setVoices] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  /** What the Reader holds (a voice change or an engine restart speaks it again), and what waits for the engine. */
  const opened = useRef<Opened | null>(null);
  const waiting = useRef<Choice | null>(null);
  /** Another window started reading since the last open here: autoplay mustn't then play over it. */
  const startedElsewhere = useRef(false);
  /** A new reading's first load hasn't landed yet: when it does, autoplay decides whether to play. */
  const firstLoad = useRef(false);
  const label = getCurrentWindow().label;
  const autoplay = useRef(true);
  autoplay.current = settings?.autoplay ?? true;

  // A client per engine run: the engine picks a new port each time it starts, so a restart means a new URL.
  const url = engine.state === "ready" ? engine.url : null;
  const client: SpeechEngine | null = useMemo(
    () => (url ? plainEngine(createHttpEngine(`${url}/api`, { unreachable: UNREACHABLE }), log, [UNREACHABLE]) : null),
    [url, log],
  );

  // Announce the reading when it starts to play (not when it loads), so the other windows pause; and tell the app
  // when it starts and stops, so an installed update restarts only when nothing is read aloud.
  useEffect(() => {
    let active = false;
    return reader.subscribe((next) => {
      setState(next);
      const now = next.status === "playing" || next.status === "buffering";
      if (now && !active) void emit("reading-started", label);
      if (now !== active) void commands.setPlaying(now).catch(() => {});
      active = now;
    });
  }, [reader, label]);

  useEffect(() => {
    let live = true;
    // An event heard is at least as new as the first fetch's answer, which then mustn't overwrite it.
    const heard = { engine: false, settings: false };
    const stops = [
      listen<EngineStatus>("engine-status", (event) => {
        heard.engine = true;
        setEngine(event.payload);
      }),
      listen<Settings>("settings-changed", (event) => {
        heard.settings = true;
        setSettings(event.payload);
      }),
      listen<string>("reading-started", (event) => {
        if (event.payload === label) return;
        startedElsewhere.current = true;
        reader.pause();
      }),
    ];
    const failed = (err: unknown) => live && setError(message(err));
    // Listen first, then ask: a change in between is then heard rather than lost.
    const listening = Promise.all(stops);
    void listening
      .then(() => commands.engineStatus())
      .then((status) => live && !heard.engine && setEngine(status), failed);
    void listening
      .then(() => commands.getSettings())
      .then((saved) => live && !heard.settings && setSettings(saved), failed);
    return () => {
      live = false;
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, [reader, label]);

  useEffect(() => {
    if (settings) reader.setSpeed(settings.speed);
  }, [reader, settings?.speed]);

  /**
   * After a new reading's first load lands (or a replace that took it over), play `speech`: unless autoplay is
   * off, something newer took over, the user already pressed play, or another window started reading meanwhile.
   */
  const autoplayOnce = useCallback(
    (speech: SpeechDocument) => {
      const now = reader.getState();
      if (!firstLoad.current || now.document !== speech || now.status === "loading") return; // not this one, or not yet
      firstLoad.current = false;
      if (autoplay.current && !startedElsewhere.current && now.status === "stopped") reader.play();
    },
    [reader],
  );

  const speak = useCallback(
    (choice: Choice, voice: string, why: Why) => {
      if (!client) return;
      setError(null);
      setPending(null);
      let speech: SpeechDocument;
      try {
        speech = createSpeechDocument(client, choice.text, { voice, format: choice.format });
      } catch (err) {
        setError(message(err)); // "Nothing to read."
        return;
      }
      opened.current = { choice, client };
      // Mark the engine log, so this reading's lines are easy to find.
      const now = new Date();
      const note =
        why === "new"
          ? readingHeader(now, choice.source, voiceLabel(voice), choice.text)
          : why === "voice"
            ? voiceChange(now, voiceLabel(voice))
            : engineRestarted(now);
      void commands.logNote(note).catch(() => {});
      if (why === "new") {
        firstLoad.current = true;
        void reader.load(speech).then(() => autoplayOnce(speech));
      } else {
        // Same place, same play/pause. A replace during the first load becomes that load: autoplay as it would have.
        void reader.replace(speech).then(() => autoplayOnce(speech));
      }
    },
    [client, reader, autoplayOnce],
  );

  // Once the engine is back on a new run, "isn't answering" from the old run is no longer true, so it goes; the reading
  // itself is made again when play is pressed (see catchUp). A reading the failure dropped keeps it: with no text left
  // the line is all the panel shows.
  useEffect(() => {
    if (!client) return;
    setError((shown) => (shown === UNREACHABLE ? null : shown));
    const now = reader.getState();
    if (now.error === UNREACHABLE && now.document !== null) reader.clearError();
  }, [client, reader]);

  useEffect(() => {
    if (!client) return;
    let live = true;
    void client.voices().then(
      (list) => live && setVoices(list),
      (err) => live && setError(message(err)),
    );
    return () => {
      live = false;
    };
  }, [client]);

  /** The reading on show was made by an engine run that has ended: its audio URLs point at a port nothing answers on. */
  const stale = () => client !== null && opened.current !== null && opened.current.client !== client;

  /** Make a stale reading again on the new engine, from the same word, keeping play or pause. */
  function remake() {
    if (stale() && opened.current && settings) speak(opened.current.choice, settings.voice, "restart");
  }
  // The same, once the window has said whether it shows: with what's current then.
  const remakeOnceShown = useEffectEvent(() => remake());

  // Once there are both a client and settings: read what waited for the engine, or, after a restart, make the
  // current reading again if it's the one being listened to (playing in a window that shows); any other is made
  // again when play is pressed, so the engine serves the one being listened to first.
  const catchUp = useEffectEvent(() => {
    if (!client || !settings) return;
    const choice = waiting.current;
    if (choice) {
      waiting.current = null;
      speak(choice, settings.voice, "new");
    } else if (stale() && remakeNow(reader.getState().status, true)) {
      void getCurrentWindow()
        .isVisible()
        .catch(() => true)
        .then((showing) => remakeNow(reader.getState().status, showing) && remakeOnceShown());
    }
  });
  const hasSettings = settings !== null;
  useEffect(() => {
    if (client && hasSettings) catchUp();
  }, [client, hasSettings]);

  const save = useCallback(
    (changes: Partial<Settings>) => {
      if (settings) void commands.updateSettings({ ...settings, ...changes }).catch(() => {});
    },
    [settings],
  );

  return {
    reader,
    state,
    engine,
    settings,
    voices,
    error,
    problem,
    pending,
    open(text, format, source) {
      const choice = { text, format, source };
      startedElsewhere.current = false;
      if (client && settings) speak(choice, settings.voice, "new");
      else {
        // Shown at once, with the ring on play; read as soon as the engine is ready.
        reader.unload();
        waiting.current = choice;
        opened.current = null;
        setError(null);
        setPending(text);
      }
    },
    setVoice(voice) {
      save({ voice });
      if (opened.current) speak(opened.current.choice, voice, "voice");
    },
    setSpeed(speed) {
      reader.setSpeed(speed);
      save({ speed });
    },
    play() {
      // During the replace, play decides how the new speech starts.
      remake();
      reader.play();
    },
    readFrom(offset) {
      const document = reader.getState().document;
      if (!document || reader.getState().status === "loading") return;
      // seekTo lands on the first word at or after the offset.
      reader.seekTo(spokenOffsetOf(document.speakable, offset));
      const status = reader.getState().status;
      if (stale()) {
        // Made by an engine that has since restarted: made again from the clicked word (a replace keeps the place the
        // Reader is on its way to), and played.
        remake();
        reader.play();
      } else if (status !== "playing" && status !== "buffering") reader.play(); // clicking a word means "read from here"
    },
  };
}
