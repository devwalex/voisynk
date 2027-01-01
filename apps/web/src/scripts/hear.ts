// "Hear it": plays the hero in Voisynk's own voice, highlighting each word as it's said (spec §5.3).
// The highlight is drawn only: screen readers hear the voice itself, and already have the words.
// The voice keeps playing when the tab is hidden or the hero scrolls away; the highlight is read from the
// audio's own clock each frame, so it can't fall out of step, and catches up the moment it's seen again.
import voice from "../data/hero-words.json";
import { alignWords, wordAt } from "../lib/align";

const button = document.getElementById("hear") as HTMLButtonElement;
const label = document.getElementById("hear-label") as HTMLElement;
const status = document.getElementById("hear-status") as HTMLElement; // tells screen readers only when the voice fails
const words = [...document.querySelectorAll<HTMLElement>("#headline .w, .hero-copy .sub .w")];
const timed = alignWords(words.map((w) => w.textContent ?? ""), voice.words);

let audio: HTMLAudioElement | null = null;
let frame = 0;
// Whether the voice is on. Not the button's .hearing class: the headline's own reading sets that too.
let playing = false;
let press = 0; // counts presses and stops, so a play that settles late can tell it was overtaken
let notice = 0;

function show(index: number) {
  words.forEach((w, i) => w.classList.toggle("on", i === index));
}

function stop() {
  press++;
  playing = false;
  cancelAnimationFrame(frame);
  audio?.pause();
  if (audio) audio.currentTime = 0;
  show(-1);
  label.textContent = "Hear it";
  button.classList.remove("hearing");
}

function follow() {
  cancelAnimationFrame(frame);
  if (!playing || !audio) return;
  show(wordAt(timed, audio.currentTime));
  if (!audio.paused) frame = requestAnimationFrame(follow);
}

/** The voice couldn't load or play: say so for a few seconds, and start afresh on the next press. */
function failed() {
  stop();
  audio = null;
  label.textContent = status.textContent = "Couldn't play the voice";
  clearTimeout(notice);
  notice = window.setTimeout(() => { status.textContent = ""; if (!playing) label.textContent = "Hear it"; }, 3000);
}

function load() {
  const a = new Audio("/hero/hero.m4a"); // fetched only now
  a.addEventListener("ended", () => { if (a === audio) stop(); });
  a.addEventListener("playing", () => { if (a === audio) follow(); }); // again after a stall, or the media keys
  a.addEventListener("error", () => { if (a === audio && playing) failed(); });
  return a;
}

button.addEventListener("click", async () => {
  if (playing) return stop();
  document.dispatchEvent(new CustomEvent("hero:voice")); // stops the headline's own reading, if it's running
  clearTimeout(notice);
  status.textContent = "";
  audio ??= load();
  const id = ++press;
  playing = true;
  label.textContent = "Stop";
  button.classList.add("hearing");
  try {
    await audio.play();
  } catch {
    if (id === press) failed(); // otherwise it was stopped while loading, which isn't a failure
    return;
  }
  if (id === press) follow();
});
