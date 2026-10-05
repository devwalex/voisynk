import { mapWords } from "./align";
import { wordAt } from "./lookup";
import type { MappedWord, SpeechResult } from "./types";

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const sampleSelect = el<HTMLSelectElement>("sample");
const playButton = el<HTMLButtonElement>("play");
const stopButton = el<HTMLButtonElement>("stop");
const speedSelect = el<HTMLSelectElement>("speed");
const errorBox = el<HTMLParagraphElement>("error");
const textBox = el<HTMLParagraphElement>("text");
const unmappedList = el<HTMLUListElement>("unmapped");
const audio = el<HTMLAudioElement>("audio");

let words: MappedWord[] = [];
let spans = new Map<number, HTMLSpanElement>();
let current = -1;
let frame = 0;
let loadId = 0;

function showError(message: string): void {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

/** Render the source text with one span per mapped word, and list unmapped words. */
function render(text: string): void {
  textBox.replaceChildren();
  unmappedList.replaceChildren();
  spans = new Map();
  current = -1;

  let pos = 0;
  words.forEach((word, i) => {
    if (word.charStart < 0) return;
    textBox.append(text.slice(pos, word.charStart));
    const span = document.createElement("span");
    span.textContent = text.slice(word.charStart, word.charEnd);
    textBox.append(span);
    spans.set(i, span);
    pos = word.charEnd;
  });
  textBox.append(text.slice(pos));

  const unmapped = words.filter((w) => w.charStart < 0);
  for (const w of unmapped) {
    const item = document.createElement("li");
    item.textContent = `"${w.text}" @ ${w.start.toFixed(2)}–${w.end.toFixed(2)}s`;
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

async function load(name: string): Promise<void> {
  const id = ++loadId;
  stop();
  // Drop the previous sample's audio so Play can't play it while this one loads.
  audio.removeAttribute("src");
  audio.load();
  errorBox.hidden = true;
  words = [];
  render("");
  try {
    const response = await fetch(`/${name}.json`);
    if (!response.ok) {
      throw new Error(`/${name}.json not found (HTTP ${response.status}). Run speech/generate.py first.`);
    }
    const result = (await response.json()) as SpeechResult;
    if (id !== loadId) return; // a newer load started; let it win
    words = mapWords(result.text, result.words);
    render(result.text);
    audio.src = `/${result.audio}`;
    applySpeed();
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

playButton.addEventListener("click", () => {
  if (audio.paused) {
    audio.play().catch((err: unknown) => showError(`Playback failed: ${String(err)}`));
  } else {
    audio.pause();
  }
});
stopButton.addEventListener("click", stop);
speedSelect.addEventListener("change", applySpeed);
sampleSelect.addEventListener("change", () => void load(sampleSelect.value));

void load(sampleSelect.value);
