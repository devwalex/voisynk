import { createReader, prepareSpeech, type SourceFormat, type TimelineWord } from "@voisynk/core";
import { createHtmlAudio } from "./htmlAudio";
import { createHttpEngine } from "./httpEngine";
import { voiceLabel } from "./voices";

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const sampleSelect = el<HTMLSelectElement>("sample");
const voiceSelect = el<HTMLSelectElement>("voice");
const playButton = el<HTMLButtonElement>("play");
const prevButton = el<HTMLButtonElement>("prev");
const nextButton = el<HTMLButtonElement>("next");
const stopButton = el<HTMLButtonElement>("stop");
const speedSelect = el<HTMLSelectElement>("speed");
const showSpoken = el<HTMLInputElement>("show-spoken");
const errorBox = el<HTMLParagraphElement>("error");
const textBox = el<HTMLParagraphElement>("text");
const spokenBox = el<HTMLPreElement>("spoken");
const unmappedList = el<HTMLUListElement>("unmapped");
const audio = el<HTMLAudioElement>("audio");
const yourText = el<HTMLTextAreaElement>("your-text");
const formatSelect = el<HTMLSelectElement>("format");
const readButton = el<HTMLButtonElement>("read");
const statusLine = el<HTMLParagraphElement>("status");

/** Speaks text through the local engine (adapters/speech/kokoro/server.py, via Vite's /api proxy). */
const engine = createHttpEngine();
/** Plays the audio and tracks the reading position; the page only prepares speech, renders and forwards input. */
const reader = createReader(createHtmlAudio(audio));
/** Voice to select first, when the engine has it. */
const DEFAULT_VOICE = "af_heart";
let spans = new Map<number, HTMLSpanElement>();
let current = -1;
/** Bumped by every new choice of text or voice, so slow speech can't load over a newer choice. */
let requestId = 0;

/** Something to read: its source text and how to read it. */
interface Choice {
  source: string;
  format: SourceFormat;
}

/** The sample texts, bundled at build time: "hello" → its text and format (Markdown for .md). */
const SAMPLES: Record<string, Choice> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../../inputs/*", { query: "?raw", import: "default", eager: true }),
  ).map(([path, source]) => {
    const file = path.slice(path.lastIndexOf("/") + 1);
    const name = file.slice(0, file.lastIndexOf("."));
    return [name, { source: source.trim(), format: file.endsWith(".md") ? "markdown" : "text" }];
  }),
);

/** The text last chosen (a sample or your text); a voice change speaks it again. */
let chosen: Choice | null = null;
/** The text the Reader holds, so a voice change keeps the place only within the same text. */
let opened: Choice | null = null;

function showError(message: string): void {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

function showStatus(message: string | null): void {
  statusLine.textContent = message ?? "";
  statusLine.hidden = message === null;
}

/** Render the source text with one span per distinct source range, and list unmapped words. */
function render(words: readonly TimelineWord[], text: string): void {
  textBox.replaceChildren();
  unmappedList.replaceChildren();
  spans = new Map();
  current = -1;

  let pos = 0;
  let last: { end: number; span: HTMLSpanElement } | null = null;
  words.forEach(({ source }, i) => {
    if (!source) return;
    if (last && source.start < last.end) {
      // Same source range as the previous word, e.g. spoken "N", "P", "M" all → "npm".
      if (source.end > last.end) {
        last.span.textContent += text.slice(last.end, source.end);
        last.end = source.end;
        pos = source.end;
      }
      spans.set(i, last.span);
      return;
    }
    textBox.append(text.slice(pos, source.start));
    const span = document.createElement("span");
    span.textContent = text.slice(source.start, source.end);
    span.dataset.word = String(i); // first word of this span, for click-to-seek
    textBox.append(span);
    spans.set(i, span);
    last = { end: source.end, span };
    pos = source.end;
  });
  textBox.append(text.slice(pos));

  // A word with a spoken range but no source range was placed only on inserted text.
  const unmapped = words.flatMap((w) => (w.source ? [] : [{ ...w, noSource: w.spoken !== null }]));
  for (const w of unmapped) {
    const item = document.createElement("li");
    const reason = w.noSource ? " (no source)" : "";
    item.textContent = `"${w.text}" @ ${w.start.toFixed(2)}–${w.end.toFixed(2)}s${reason}`;
    unmappedList.append(item);
  }
  if (unmapped.length === 0) {
    const item = document.createElement("li");
    item.textContent = "none";
    unmappedList.append(item);
  }
  console.log(`${words.length} timed words, ${unmapped.length} unmapped`);
  if (unmapped.length) console.table(unmapped);
}

function highlight(index: number): void {
  if (index === current) return;
  spans.get(current)?.classList.remove("active");
  spans.get(index)?.classList.add("active");
  current = index;
}

function togglePlay(): void {
  if (reader.getState().status === "playing") reader.pause();
  else reader.play();
}

/** A readable message for anything thrown. */
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Milliseconds as "1.2s", for the console timing line. */
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** Unload the Reader and clear the text: nothing old stays playable or on screen. */
function clearText(): void {
  reader.unload();
  opened = null;
  render([], "");
  spokenBox.textContent = "";
}

/** Clear everything after something can't be read, and say why. */
function fail(error: string): void {
  clearText();
  showStatus(null);
  showError(error);
}

/** The voices request in flight, shared by every choice made while it runs. */
let voicesLoading: Promise<void> | null = null;

/** Fill the voice dropdown from the engine, once; rejects if the engine can't be reached. */
function loadVoices(): Promise<void> {
  if (voiceSelect.options.length > 0) return Promise.resolve();
  voicesLoading ??= engine
    .voices()
    .then((voices) => {
      if (voices.length === 0) throw new Error("The speech engine has no voices.");
      const first = voices.includes(DEFAULT_VOICE) ? DEFAULT_VOICE : voices[0];
      voiceSelect.replaceChildren(...voices.map((voice) => new Option(voiceLabel(voice), voice, false, voice === first)));
    })
    .finally(() => {
      voicesLoading = null;
    });
  return voicesLoading;
}

/**
 * Speak `choice` in `voice` and hand it to the Reader: `replace` (keeping the place) when the
 * Reader already holds this same text and `keepPlace` is set, otherwise `load` from the start.
 */
async function open(choice: Choice, voice: string, keepPlace: boolean): Promise<void> {
  const id = ++requestId;
  errorBox.hidden = true;
  const sameText = keepPlace && opened?.source === choice.source && opened.format === choice.format;
  if (!sameText) clearText(); // new text: nothing old stays playable while this one is generated
  showStatus("Generating speech…");
  const started = performance.now();
  try {
    const { timeline, audio: source } = await prepareSpeech(engine, choice.source, { voice, format: choice.format });
    if (id !== requestId) return; // a newer choice was made; let it win
    const ready = performance.now();
    render(timeline.words, timeline.speakable.source);
    spokenBox.textContent = timeline.speakable.speakable;
    opened = choice;
    showStatus("Loading audio…");
    await (sameText ? reader.replace(timeline, source) : reader.load(timeline, source));
    if (id !== requestId) return; // a newer choice took over while the audio loaded
    showStatus(null);
    console.log(`speech ready in ${seconds(ready - started)} · audio loaded in ${seconds(performance.now() - ready)} (${voice})`);
  } catch (err) {
    if (id === requestId) fail(message(err));
  }
}

/** Read a new text from the start, in the selected voice (once the engine's voices are known). */
async function choose(choice: Choice): Promise<void> {
  chosen = choice;
  const id = ++requestId;
  errorBox.hidden = true;
  clearText();
  if (voiceSelect.options.length === 0) showStatus("Connecting to the speech engine…");
  try {
    await loadVoices();
  } catch (err) {
    if (id === requestId) fail(message(err));
    return;
  }
  if (id === requestId) await open(choice, voiceSelect.value, false);
}

/** The Reader error on screen, if any, so it can be hidden again once the Reader clears it. */
let shownError: string | null = null;
reader.subscribe((state) => {
  highlight(state.currentWord);
  playButton.textContent = state.status === "playing" ? "Pause" : "Play";
  if (state.error !== shownError) {
    if (state.error) showError(state.error);
    else if (errorBox.textContent === shownError) errorBox.hidden = true; // unless a page error replaced it
    shownError = state.error;
  }
});

playButton.addEventListener("click", togglePlay);
prevButton.addEventListener("click", () => reader.previousSentence());
nextButton.addEventListener("click", () => reader.nextSentence());
textBox.addEventListener("click", (event) => {
  const span = (event.target as HTMLElement).closest<HTMLSpanElement>("span[data-word]");
  if (!span) return;
  if (window.getSelection()?.isCollapsed === false) return; // finishing a text selection, not a click
  reader.seekToWord(Number(span.dataset.word));
  if (reader.getState().status !== "playing") reader.play(); // clicking a word means "read from here"
});
document.addEventListener("keydown", (event) => {
  const target = event.target as HTMLElement;
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return; // no auto-repeat when held
  if (target.closest("select, input, textarea")) return;
  if (event.key === " ") {
    if (target.closest("button")) return; // a focused button handles Space itself
    event.preventDefault();
    togglePlay();
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    reader.previousSentence();
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    reader.nextSentence();
  }
});
stopButton.addEventListener("click", () => reader.stop());
const applySpeed = () => reader.setSpeed(Number(speedSelect.value));
speedSelect.addEventListener("change", applySpeed);
sampleSelect.addEventListener("change", () => void choose(SAMPLES[sampleSelect.value]));
readButton.addEventListener("click", () => {
  if (!yourText.value.trim()) {
    showError("Type or paste some text to read first.");
    return;
  }
  sampleSelect.selectedIndex = -1; // so picking any sample afterwards reads it, even the one shown before
  void choose({ source: yourText.value, format: formatSelect.value as SourceFormat });
});
voiceSelect.addEventListener("change", () => {
  if (chosen) void open(chosen, voiceSelect.value, true);
});
const applyShowSpoken = () => {
  spokenBox.hidden = !showSpoken.checked;
};
showSpoken.addEventListener("change", applyShowSpoken);

applyShowSpoken();
applySpeed();
void choose(SAMPLES[sampleSelect.value]);
