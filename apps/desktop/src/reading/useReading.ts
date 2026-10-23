import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createHtmlAudio, createHttpEngine, voiceLabel } from "@voisynk/browser";
import {
  createReader,
  createSpeechDocument,
  type Reader,
  type ReaderState,
  type SourceFormat,
  type SpeechEngine,
} from "@voisynk/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { commands, message, type EngineStatus, type Settings } from "../tauri";
import { readingHeader, voiceChange } from "./logbook";

/** Text to read, how to read it, and where it came from (an app's name, "Clipboard", "Screen", …). */
interface Choice {
  text: string;
  format: SourceFormat;
  source: string;
}

export interface Reading {
  reader: Reader;
  state: ReaderState;
  engine: EngineStatus;
  settings: Settings | null;
  voices: string[];
  /** A problem with the text itself (e.g. "Nothing to read."), shown in the status line. */
  error: string | null;
  /** Text opened while the engine starts: shown at once, read as soon as the engine is ready. */
  pending: string | null;
  /** Read `text` (from `source`, for the log) from the start: now if the engine is ready, else as soon as it is. */
  open(text: string, format: SourceFormat, source: string): void;
  setVoice(voice: string): void;
  setSpeed(speed: number): void;
}

/**
 * One window's reading: a Reader over the local speech engine, following the engine's status and the user's
 * settings. Starting to read here pauses every other window (one reading at a time).
 */
export function useReading(): Reading {
  const reader = useMemo(() => createReader(createHtmlAudio(new Audio())), []);
  const [state, setState] = useState(reader.getState());
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [voices, setVoices] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  /** What the Reader holds (a voice change speaks it again), and what waits for the engine. */
  const opened = useRef<Choice | null>(null);
  const waiting = useRef<Choice | null>(null);
  const label = getCurrentWindow().label;
  const autoplay = useRef(true);
  autoplay.current = settings?.autoplay ?? true;

  const client: SpeechEngine | null = useMemo(
    () => (engine.state === "ready" ? createHttpEngine(`${engine.url}/api`) : null),
    [engine],
  );

  useEffect(() => reader.subscribe(setState), [reader]);

  useEffect(() => {
    let live = true;
    void commands.engineStatus().then((status) => live && setEngine(status));
    void commands.getSettings().then((saved) => live && setSettings(saved));
    const stops = [
      listen<EngineStatus>("engine-status", (event) => setEngine(event.payload)),
      listen<Settings>("settings-changed", (event) => setSettings(event.payload)),
      listen<string>("reading-started", (event) => {
        if (event.payload !== label) reader.pause();
      }),
    ];
    return () => {
      live = false;
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, [reader, label]);

  useEffect(() => {
    if (settings) reader.setSpeed(settings.speed);
  }, [reader, settings?.speed]);

  const speak = useCallback(
    (choice: Choice, voice: string, keepPlace: boolean) => {
      if (!client) return;
      setError(null);
      setPending(null);
      let speech;
      try {
        speech = createSpeechDocument(client, choice.text, { voice, format: choice.format });
      } catch (err) {
        setError(message(err)); // "Nothing to read."
        return;
      }
      opened.current = choice;
      // Mark the engine log, so this reading's lines are easy to find.
      const note = keepPlace ? voiceChange(new Date(), voiceLabel(voice)) : readingHeader(new Date(), choice.source, voiceLabel(voice), choice.text);
      void commands.logNote(note).catch(() => {});
      if (keepPlace) {
        void reader.replace(speech);
      } else {
        void reader.load(speech).then(() => {
          // Autoplay, unless something newer took over or the user already pressed play.
          const now = reader.getState();
          if (autoplay.current && now.document === speech && now.status === "stopped") reader.play();
        });
      }
      void emit("reading-started", label);
    },
    [client, reader, label],
  );

  useEffect(() => {
    if (!client) return;
    void client.voices().then(setVoices, (err) => setError(message(err)));
    const pending = waiting.current;
    if (pending && settings) {
      waiting.current = null;
      speak(pending, settings.voice, false);
    }
  }, [client, settings, speak]);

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
    pending,
    open(text, format, source) {
      const choice = { text, format, source };
      if (client && settings) speak(choice, settings.voice, false);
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
      if (opened.current) speak(opened.current, voice, true);
    },
    setSpeed(speed) {
      reader.setSpeed(speed);
      save({ speed });
    },
  };
}
