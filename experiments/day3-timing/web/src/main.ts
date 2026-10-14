import {
  buildTimeline,
  createReader,
  identitySpeakable,
  type SpeakableText,
  type TimelineWord,
} from "@voisynk/core";
import { createHtmlAudio } from "./htmlAudio";
import type { SpeechResult } from "./types";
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

/** Plays the audio and tracks the reading position; the page only fetches, renders and forwards input. */
const reader = createReader(createHtmlAudio(audio));
/** Generated voices per sample, from out/voices.json. */
let manifest: Record<string, string[]> = {};
/** Voice to open a sample with when the current one isn't available there. */
const DEFAULT_VOICE = "af_heart";
let spans = new Map<number, HTMLSpanElement>();
let current = -1;
/** Bumped by every sample or voice change, so a slow fetch can't load over a newer choice. */
let fetchId = 0;

function showError(message: string): void {
  errorBox.textContent = message;
  errorBox.hidden = false;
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

async function fetchSpeech(name: string, voice: string): Promise<SpeechResult> {
  const response = await fetch(`/${name}.${voice}.json`);
  if (!response.ok) {
    throw new Error(`/${name}.${voice}.json not found (HTTP ${response.status}). Run generate-all.sh first.`);
  }
  return (await response.json()) as SpeechResult;
}

/**
 * out/voices.json, or null if it is missing, unreadable or malformed
 * (Vite answers missing files with index.html).
 */
async function fetchManifest(): Promise<Record<string, string[]> | null> {
  try {
    const response = await fetch("/voices.json");
    const isJson = response.headers.get("content-type")?.includes("json") ?? false;
    if (!response.ok || !isJson) return null;
    const data: unknown = await response.json();
    if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
    const valid = Object.values(data).every((v) => Array.isArray(v) && v.every((x) => typeof x === "string"));
    return valid ? (data as Record<string, string[]>) : null;
  } catch {
    return null;
  }
}

/** Fill the voice dropdown for `sample`, keeping the current voice if it exists there; returns the chosen voice. */
function fillVoices(sample: string): string | null {
  const voices = manifest[sample] ?? [];
  const fallback = voices.includes(DEFAULT_VOICE) ? DEFAULT_VOICE : voices[0];
  const keep = voices.includes(voiceSelect.value) ? voiceSelect.value : fallback;
  voiceSelect.replaceChildren(
    ...voices.map((voice) => new Option(voiceLabel(voice), voice, false, voice === keep)),
  );
  return keep ?? null;
}

/** The sample's speakable text, or null if it has none. Vite answers missing files with index.html. */
async function fetchSpeakable(name: string): Promise<SpeakableText | null> {
  const response = await fetch(`/${name}.speakable.json`);
  const isJson = response.headers.get("content-type")?.includes("json") ?? false;
  return response.ok && isJson ? ((await response.json()) as SpeakableText) : null;
}

/** The sample the Reader was last handed, so a voice change keeps the place only within one sample. */
let openedSample: string | null = null;

/** Silence the Reader and clear the text when a sample can't be shown. */
function clearSample(message: string): void {
  reader.stop();
  openedSample = null;
  render([], "");
  spokenBox.textContent = "";
  showError(message);
}

/**
 * Fetch a sample in a voice and hand it to the Reader: `load` for a new sample,
 * `replace` for a new voice of the same sample (which keeps the place).
 */
async function open(name: string, voice: string | null, keepPlace: boolean): Promise<void> {
  const id = ++fetchId;
  errorBox.hidden = true;
  if (!keepPlace) reader.stop(); // a new sample: silence the old one while this one loads
  if (!voice) {
    clearSample(`No audio for ${name}. Run experiments/day3-timing/generate-all.sh.`);
    return;
  }
  try {
    const [result, fetched] = await Promise.all([fetchSpeech(name, voice), fetchSpeakable(name)]);
    if (id !== fetchId) return; // a newer choice was made; let it win
    const st = fetched ?? identitySpeakable(result.text);
    let timeline;
    try {
      timeline = buildTimeline(st, result);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`${name}.${voice}.json: ${reason} Run experiments/day3-timing/generate-all.sh.`);
    }
    render(timeline.words, st.source);
    spokenBox.textContent = st.speakable;
    const source = `/${result.audio}`;
    // Keep the place only within the sample the Reader already holds (not after a failed or pending sample change).
    const sameSample = keepPlace && name === openedSample;
    openedSample = name;
    await (sameSample ? reader.replace(timeline, source) : reader.load(timeline, source));
  } catch (err) {
    if (id === fetchId) clearSample(err instanceof Error ? err.message : String(err));
  }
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
sampleSelect.addEventListener("change", () => void open(sampleSelect.value, fillVoices(sampleSelect.value), false));
voiceSelect.addEventListener("change", () => void open(sampleSelect.value, voiceSelect.value, true));
const applyShowSpoken = () => {
  spokenBox.hidden = !showSpoken.checked;
};
showSpoken.addEventListener("change", applyShowSpoken);

applyShowSpoken();
applySpeed();
void (async () => {
  const found = await fetchManifest();
  if (!found) {
    showError("No voices found. Run experiments/day3-timing/generate-all.sh first.");
    return;
  }
  manifest = found;
  await open(sampleSelect.value, fillVoices(sampleSelect.value), false);
})();
