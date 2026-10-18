import {
  createReader,
  createSpeechDocument,
  type Range as TextRange,
  type SourceFormat,
  type SpeechDocument,
  spokenOffsetOf,
} from "@voisynk/core";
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
/** Plays the speech and tracks the reading position; the page only starts speech, renders and forwards input. */
const reader = createReader(createHtmlAudio(audio));
/** Voice to select first, when the engine has it. */
const DEFAULT_VOICE = "af_heart";
/** Bumped by every new choice of text, so a slow voices request can't open an older choice. */
let requestId = 0;
/**
 * The current word and sentence, drawn over the text node without changing it. The CSS Custom Highlight API
 * (and caretPositionFromPoint, for clicks) need Chrome 128+, Firefox 140+ or Safari 18.2+.
 */
const wordMark = new Highlight();
const sentenceMark = new Highlight();
wordMark.priority = 1; // painted over the sentence: overlapping highlights otherwise stack in registration order
CSS.highlights.set("word", wordMark);
CSS.highlights.set("sentence", sentenceMark);
/** The word last clicked, highlighted while the Reader buffers toward it. */
let clicked: TextRange | null = null;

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

/** Show `text` as one plain text node: highlights and clicks address it by offset, so it never re-renders. */
function renderText(text: string): void {
  textBox.textContent = text;
  clicked = null;
  mark(wordMark, null);
  mark(sentenceMark, null);
}

/** Highlight source range `range` of the text (or nothing). */
function mark(highlight: Highlight, range: TextRange | null): void {
  highlight.clear();
  const node = textBox.firstChild;
  // Guarded, since this runs in a Reader listener, which must not throw: a range past the text is skipped.
  if (!range || !(node instanceof Text) || range.end > node.length) return;
  const dom = new Range();
  dom.setStart(node, range.start);
  dom.setEnd(node, range.end);
  highlight.add(dom);
}

/** The word (a run of non-spaces) around source offset `offset`, or null on a space. */
function wordAround(text: string, offset: number): TextRange | null {
  if (!/\S/.test(text[offset] ?? "")) return null;
  let start = offset;
  let end = offset;
  while (start > 0 && /\S/.test(text[start - 1])) start--;
  while (end < text.length && /\S/.test(text[end])) end++;
  return { start, end };
}

/** List the words placed so far that have no source range, and return how many there are. */
function listUnmapped(speech: SpeechDocument): number {
  const unmapped = speech.pieces().flatMap((piece) => piece.words.filter((w) => !w.source));
  // Placed in the speakable text only (e.g. a spoken symbol name), or not placed at all.
  const lines = unmapped.map((w) => `"${w.text}" (${w.spoken ? "inserted text" : "not placed"})`);
  const items = (lines.length > 0 ? lines : ["none"]).map((text) => {
    const item = document.createElement("li");
    item.textContent = text;
    return item;
  });
  unmappedList.replaceChildren(...items);
  return unmapped.length;
}

function togglePlay(): void {
  const { status } = reader.getState();
  if (status === "playing" || status === "buffering") reader.pause();
  else reader.play();
}

/** A readable message for anything thrown. */
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Milliseconds as "1.2s", for the console timing line. */
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** Clear the text from the screen. */
function clearView(): void {
  opened = null;
  renderText("");
  spokenBox.textContent = "";
  unmappedList.replaceChildren();
}

/** Unload the Reader and clear the text: nothing old stays playable or on screen. */
function clearText(): void {
  reader.unload();
  clearView();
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

/** Log when `speech` first plays and when all of it is made (from `started`), and keep the unmapped list up to date. */
function watch(speech: SpeechDocument, voice: string, started: number): void {
  const stopReader = reader.subscribe((state) => {
    if (state.document === speech && state.status === "loading") return;
    if (state.document === speech) console.log(`first audio in ${seconds(performance.now() - started)} (${voice})`);
    stopReader();
  });
  const stopSpeech = speech.onChange(() => {
    // Cancelled (the Reader let go of it) or no longer the Reader's: stop following it.
    if (speech.status() === "cancelled" || reader.getState().document !== speech) return stopSpeech();
    const unmapped = listUnmapped(speech);
    if (speech.status() === "making") return;
    if (speech.status() === "done") {
      const words = speech.pieces().reduce((n, piece) => n + piece.words.length, 0);
      console.log(`all speech in ${seconds(performance.now() - started)} (${speech.pieces().length} pieces)`);
      console.log(`${words} timed words, ${unmapped} unmapped`);
    }
    stopSpeech();
  });
}

/**
 * Start speaking `choice` in `voice` and hand it to the Reader: `replace` (keeping the place) when the
 * Reader already holds this same text and `keepPlace` is set, otherwise `load` from the start.
 */
function open(choice: Choice, voice: string, keepPlace: boolean): void {
  errorBox.hidden = true;
  const sameText = keepPlace && opened?.source === choice.source && opened.format === choice.format;
  const started = performance.now(); // the document asks for its first piece as soon as it's made
  let speech: SpeechDocument;
  try {
    speech = createSpeechDocument(engine, choice.source, { voice, format: choice.format });
  } catch (err) {
    fail(message(err)); // "Nothing to read."
    return;
  }
  if (!sameText) {
    clearText();
    renderText(speech.speakable.source);
    spokenBox.textContent = speech.speakable.speakable;
    opened = choice;
  }
  void (sameText ? reader.replace(speech) : reader.load(speech));
  watch(speech, voice, started);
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
  if (id === requestId) open(choice, voiceSelect.value, false);
}

/** The Reader error on screen, if any, so it can be hidden again once the Reader clears it. */
let shownError: string | null = null;
reader.subscribe((state) => {
  if (state.currentWord) clicked = null;
  mark(wordMark, state.currentWord?.source ?? (state.status === "buffering" ? clicked : null));
  mark(sentenceMark, state.currentSentence?.source ?? null);
  playButton.textContent = state.status === "playing" || state.status === "buffering" ? "Pause" : "Play";
  if (state.status === "loading") showStatus("Generating speech…");
  else if (state.status === "buffering") showStatus("Buffering…");
  // "empty" without an error is the unload that starts a choice: keep "Connecting to the speech engine…" up.
  else if (state.status !== "empty" || state.error) showStatus(null);
  if (state.status === "empty" && state.error) clearView(); // the speech failed: nothing to read on screen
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
  if (window.getSelection()?.isCollapsed === false) return; // finishing a text selection, not a click
  const { document: speech, status: before } = reader.getState();
  if (!speech || before === "loading") return; // nothing to seek in yet
  const caret = document.caretPositionFromPoint(event.clientX, event.clientY);
  if (!caret || caret.offsetNode !== textBox.firstChild) return;
  const text = speech.speakable.source;
  // A click on a letter's right half puts the caret after it, so step back off a space onto the word.
  const at = caret.offset > 0 && !/\S/.test(text[caret.offset] ?? "") ? caret.offset - 1 : caret.offset;
  clicked = wordAround(text, at);
  // From the clicked word's start: seekTo lands on the first word at or after the offset.
  reader.seekTo(spokenOffsetOf(speech.speakable, clicked?.start ?? at));
  const { status } = reader.getState();
  if (status !== "playing" && status !== "buffering") reader.play(); // clicking a word means "read from here"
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
  if (chosen) open(chosen, voiceSelect.value, true);
});
const applyShowSpoken = () => {
  spokenBox.hidden = !showSpoken.checked;
};
showSpoken.addEventListener("change", applyShowSpoken);

applyShowSpoken();
applySpeed();
void choose(SAMPLES[sampleSelect.value]);
