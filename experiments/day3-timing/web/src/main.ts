import { mapWords } from "./align";
import { wordAt } from "./lookup";
import { nextSentence, previousSentence } from "./seek";
import { sentenceStarts } from "./sentences";
import { identitySpeakable } from "./speakable/build";
import { toSourceWords } from "./speakable/map";
import type { SpeakableText } from "./speakable/types";
import type { MappedWord, SpeechResult } from "./types";
import { voiceLabel, wordAtSpoken } from "./voices";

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

/** Timed words with charStart/charEnd in *source* coordinates. */
let words: MappedWord[] = [];
/** Indices of words that matched the speakable text but have no source characters. */
let noSource = new Set<number>();
/** Index of the first word of each sentence (see sentences.ts). */
let starts: number[] = [];
/** The same words positioned in the speakable text (identical across voices); used to keep the place on voice switch. */
let spokenWords: MappedWord[] = [];
/** Generated voices per sample, from out/voices.json. */
let manifest: Record<string, string[]> = {};
/** A voice switch's resume point until that load uses it, so a quick second switch keeps the place too. */
let pendingResume: Resume | null = null;
/** Voice to open a sample with when the current one isn't available there. */
const DEFAULT_VOICE = "af_heart";
let spans = new Map<number, HTMLSpanElement>();
let current = -1;
let frame = 0;
let loadId = 0;

function showError(message: string): void {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

/** Render the source text with one span per distinct source range, and list unmapped words. */
function render(text: string): void {
  textBox.replaceChildren();
  unmappedList.replaceChildren();
  spans = new Map();
  current = -1;

  let pos = 0;
  let last: { end: number; span: HTMLSpanElement } | null = null;
  words.forEach((word, i) => {
    if (word.charStart < 0) return;
    if (last && word.charStart < last.end) {
      // Same source range as the previous word, e.g. spoken "N", "P", "M" all → "npm".
      if (word.charEnd > last.end) {
        last.span.textContent += text.slice(last.end, word.charEnd);
        last.end = word.charEnd;
        pos = word.charEnd;
      }
      spans.set(i, last.span);
      return;
    }
    textBox.append(text.slice(pos, word.charStart));
    const span = document.createElement("span");
    span.textContent = text.slice(word.charStart, word.charEnd);
    span.dataset.word = String(i); // first word of this span, for click-to-seek
    textBox.append(span);
    spans.set(i, span);
    last = { end: word.charEnd, span };
    pos = word.charEnd;
  });
  textBox.append(text.slice(pos));

  const unmapped = words.flatMap((w, i) => (w.charStart < 0 ? [{ ...w, noSource: noSource.has(i) }] : []));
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

function tick(): void {
  highlight(wordAt(words, audio.currentTime));
  frame = requestAnimationFrame(tick);
}

function play(): void {
  audio.play().catch((err: unknown) => {
    // A pause or reload before play() resolves aborts it; that's expected, not a failure.
    if (!(err instanceof DOMException && err.name === "AbortError")) showError(`Playback failed: ${String(err)}`);
  });
}

function togglePlay(): void {
  if (audio.paused) play();
  else audio.pause();
}

/** Jump playback to the start of word `index` and move the highlight there, even while paused. */
function seekTo(index: number): void {
  if (words.length === 0 || !words[index]) return;
  audio.currentTime = words[index].start;
  highlight(wordAt(words, audio.currentTime));
}

function seekPrevious(): void {
  seekTo(previousSentence(starts, words, audio.currentTime));
}

function seekNext(): void {
  const next = nextSentence(starts, words, audio.currentTime);
  if (next !== null) seekTo(next);
}

function stop(): void {
  audio.pause();
  audio.currentTime = 0;
  cancelAnimationFrame(frame);
  highlight(-1);
}

function applySpeed(): void {
  const rate = Number(speedSelect.value);
  audio.defaultPlaybackRate = rate;
  audio.playbackRate = rate;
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

/** Where to continue after a reload: a speakable offset, and whether audio was playing. */
interface Resume {
  offset: number;
  playing: boolean;
}

/** The current reading position as a speakable offset (the word at the playhead, or the last mapped one before it). */
function currentResume(): Resume | null {
  for (let i = wordAt(words, audio.currentTime); i >= 0; i--) {
    const offset = spokenWords[i]?.charStart ?? -1;
    if (offset >= 0) return { offset, playing: !audio.paused };
  }
  return null;
}

/** The sample's speakable text, or null if it has none. Vite answers missing files with index.html. */
async function fetchSpeakable(name: string): Promise<SpeakableText | null> {
  const response = await fetch(`/${name}.speakable.json`);
  const isJson = response.headers.get("content-type")?.includes("json") ?? false;
  return response.ok && isJson ? ((await response.json()) as SpeakableText) : null;
}

async function load(name: string, voice: string | null, resume: Resume | null = null): Promise<void> {
  const id = ++loadId;
  pendingResume = resume;
  stop();
  // Drop the previous sample's audio so Play can't play it while this one loads.
  audio.removeAttribute("src");
  audio.load();
  errorBox.hidden = true;
  words = [];
  noSource = new Set();
  starts = [];
  spokenWords = [];
  spokenBox.textContent = "";
  render("");
  if (!voice) {
    showError(`No audio for ${name}. Run experiments/day3-timing/generate-all.sh.`);
    return;
  }
  try {
    const [result, fetched] = await Promise.all([fetchSpeech(name, voice), fetchSpeakable(name)]);
    if (id !== loadId) return; // a newer load started; let it win
    const st = fetched ?? identitySpeakable(result.text);
    // generate.py trims its input, so compare trimmed text; word offsets are unaffected.
    if (st.speakable.trim() !== result.text.trim()) {
      throw new Error(
        `${name}.${voice}.json was not generated from ${name}.speakable.json. ` +
          `Run experiments/day3-timing/generate-all.sh.`,
      );
    }
    spokenWords = mapWords(st.speakable, result.words);
    const placed = toSourceWords(st, spokenWords);
    words = placed.words;
    starts = sentenceStarts(st.speakable, spokenWords); // after words, so a seek never sees starts alone
    noSource = new Set(placed.noSource);
    render(st.source);
    spokenBox.textContent = st.speakable;
    audio.src = `/${result.audio}`;
    applySpeed();
    if (resume) {
      // Same word in the new voice: every voice speaks the same speakable text.
      const index = wordAtSpoken(spokenWords, resume.offset);
      if (index >= 0) {
        seekTo(index);
        if (resume.playing) play();
      }
      pendingResume = null;
    }
  } catch (err) {
    if (id === loadId) showError(err instanceof Error ? err.message : String(err));
  }
}

audio.addEventListener("play", () => {
  playButton.textContent = "Pause";
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(tick);
});
function onStopped(): void {
  playButton.textContent = "Play";
  cancelAnimationFrame(frame);
}
audio.addEventListener("pause", onStopped);
audio.addEventListener("ended", onStopped);
audio.addEventListener("error", () => showError(`Could not load audio: ${audio.src}`));

playButton.addEventListener("click", togglePlay);
prevButton.addEventListener("click", seekPrevious);
nextButton.addEventListener("click", seekNext);
textBox.addEventListener("click", (event) => {
  const span = (event.target as HTMLElement).closest<HTMLSpanElement>("span[data-word]");
  if (!span) return;
  if (window.getSelection()?.isCollapsed === false) return; // finishing a text selection, not a click
  seekTo(Number(span.dataset.word));
  if (audio.paused) play(); // clicking a word means "read from here"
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
    seekPrevious();
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    seekNext();
  }
});
stopButton.addEventListener("click", stop);
speedSelect.addEventListener("change", applySpeed);
sampleSelect.addEventListener("change", () => void load(sampleSelect.value, fillVoices(sampleSelect.value)));
voiceSelect.addEventListener(
  "change",
  () => void load(sampleSelect.value, voiceSelect.value, currentResume() ?? pendingResume),
);
const applyShowSpoken = () => {
  spokenBox.hidden = !showSpoken.checked;
};
showSpoken.addEventListener("change", applyShowSpoken);

applyShowSpoken();
void (async () => {
  const found = await fetchManifest();
  if (!found) {
    showError("No voices found. Run experiments/day3-timing/generate-all.sh first.");
    return;
  }
  manifest = found;
  await load(sampleSelect.value, fillVoices(sampleSelect.value));
})();
