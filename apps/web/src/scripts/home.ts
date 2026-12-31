// The home page's behaviour, from mockups/index.html's script. Runs on import, after site.ts (which runs the
// appearance switch and the theme button's turn).
// Part 1 (the hero): the dust, the drawn MacBook (its scaling, Voisynk's highlight, the three scenes, the menu-bar
// glyph, the scene tabs), the headline that reads itself once, the Dock's magnification and the compact top bar.
// Part 2 (below the hero): see its own heading further down.
import { reduce, wait, $ } from "./util";
import { setupAccordions } from "./accordion";

/** An element the home page always has (Hero.astro, MacBook.astro, TopBar.astro). */
const el = (id: string) => $(id) as HTMLElement;

/* ---------- dust ---------- */
function dust(c: HTMLCanvasElement, density: number, top: number) {
  let frame = 0, on = true;
  const x = c.getContext("2d")!;
  let W = 0, H = 0;
  let dots: { x: number; y: number; r: number; s: number; t: number }[] = [];
  function size() {
    const r = devicePixelRatio || 1; W = c.offsetWidth; H = c.offsetHeight; c.width = W * r; c.height = H * r; x.setTransform(r, 0, 0, r, 0, 0);
    dots = Array.from({ length: Math.round((W * H) / density) }, () => ({ x: Math.random() * W, y: Math.random() * H * top, r: Math.random() * 1.2 + 0.3, s: Math.random() * 0.15 + 0.03, t: Math.random() * 6.28 }));
  }
  function draw() {
    frame = 0;
    const rgb = getComputedStyle(c).getPropertyValue("--dust").trim() || "190, 220, 255";
    x.clearRect(0, 0, W, H);
    for (const d of dots) {
      d.t += 0.012; d.y -= d.s; if (d.y < -4) { d.y = H * top; d.x = Math.random() * W; }
      const o = (0.25 + 0.55 * (Math.sin(d.t) * 0.5 + 0.5)) * (1 - d.y / (H * 1.05));
      x.fillStyle = `rgba(${rgb},${o.toFixed(3)})`; x.beginPath(); x.arc(d.x, d.y, d.r, 0, 6.28); x.fill();
    }
    if (!reduce && on) frame = requestAnimationFrame(draw);
  }
  size(); draw();
  // a resize clears the canvas: paint it again if nothing else will (reduced motion, or paused)
  let later = 0;
  addEventListener("resize", () => { clearTimeout(later); later = window.setTimeout(() => { size(); if (!frame) draw(); }, 150); });
  /** Moves the dust, or holds it still. */
  return (yes: boolean) => {
    on = yes;
    if (yes && !frame) draw();
    if (!yes && frame) { cancelAnimationFrame(frame); frame = 0; }
  };
}
const dustMoves = dust(el("dust") as HTMLCanvasElement, 9000, 0.8);

/* ---------- scale the 1120×700 screen into the lid ---------- */
const screen = el("screen"), vp = el("viewport");
const k = () => vp.clientWidth / 1120;
// Fitted once now as well: a module runs after the fonts may already be ready, so the first scene can be
// measured before the observer's first call.
const fit = () => { screen.style.transform = `scale(${k()})`; };
fit(); new ResizeObserver(fit).observe(vp);

/* ---------- Voisynk's highlight ---------- */
type Host = { host: HTMLElement; words: HTMLElement[]; marks: HTMLElement; word: HTMLElement };
function prepare(host: HTMLElement): Host {
  const txt = host.querySelector(".txt")!, words: HTMLElement[] = []; let s = 0;
  const walk = (node: Node) => [...node.childNodes].forEach((n) => {
    if (n.nodeType === 3) {
      const f = document.createDocumentFragment();
      (n.textContent ?? "").split(/(\s+)/).forEach((t) => {
        if (!t) return; if (/^\s+$/.test(t)) { f.append(t); return; }
        const w = document.createElement("span"); w.textContent = t; w.dataset.s = String(s); f.append(w); words.push(w);
        if (/[.!?]$/.test(t)) s++;
      });
      (n as ChildNode).replaceWith(f);
    } else if (n.nodeType === 1) { walk(n); s++; }
  });
  walk(txt);
  const marks = document.createElement("div"); marks.className = "marks off"; host.prepend(marks);
  const word = document.createElement("div"); word.className = "word"; marks.append(word);
  return { host, words, marks, word };
}
function rel(el: Element, host: Element) { const a = el.getBoundingClientRect(), b = host.getBoundingClientRect(), s = k(); return { l: (a.left - b.left) / s, t: (a.top - b.top) / s, w: a.width / s, h: a.height / s }; }
function lineBoxes(r: Host, list: HTMLElement[]) {
  const lines = new Map<number, { l: number; t: number; w: number; h: number }>();
  list.forEach((x) => { const b = rel(x, r.host), key = Math.round(b.t), l = lines.get(key); if (!l) lines.set(key, { ...b }); else { const right = Math.max(l.l + l.w, b.l + b.w); l.l = Math.min(l.l, b.l); l.w = right - l.l; } });
  return [...lines.values()];
}
function mark(r: Host, i: number) {
  const w = r.words[i];
  r.marks.querySelectorAll(".band").forEach((b) => b.remove());
  lineBoxes(r, r.words.filter((x) => x.dataset.s === w.dataset.s)).forEach((l) => { const d = document.createElement("div"); d.className = "band"; Object.assign(d.style, { left: l.l + "px", top: l.t + "px", width: l.w + "px", height: l.h + "px" }); r.marks.prepend(d); });
  const b = rel(w, r.host);
  Object.assign(r.word.style, { left: b.l - 2 + "px", top: b.t + "px", width: b.w + 4 + "px", height: b.h + "px" });
  r.marks.classList.remove("off");
}
const unmark = (r: Host) => r.marks.classList.add("off");
const dur = (t: string) => 130 + 38 * t.length + (/[.,;:]$/.test(t) ? 260 : 0);

/* ---------- the scenes ---------- */
const notes = prepare(el("p1")), photo = prepare(el("photo"));
const hint = el("hint"), rbar = el("rbar"), cursor = el("cursor"), crop = el("crop"), menu = el("menu"), tray = el("tray");
const KEY = { option: '<span class="key"><span class="s">⌥</span><span class="n">option</span></span>', shift: '<span class="key"><span class="s">⇧</span><span class="n">shift</span></span>', space: '<span class="key wide"><span class="n">space</span></span>' };
const captions = [
  "Select text, then choose Read selection from Voisynk in the menu bar, or press Option ⌥ + Space.",
  "Choose Pick from screen in the menu bar, or press Option ⌥ + Shift ⇧ + Space, then draw a box around any text, even in a picture.",
  "While Voisynk is reading, hold Option ⌥ and click any word in the text to jump there. In the panel, just click it.",
];
// Each scene runs under an id; a newer scene (a tab, the loop, a pause) makes it stale. Every wait goes
// through step(), which stops a stale scene there, so nothing of an old scene reaches the new one.
let run = 0;
const stale = Symbol("stale");
async function step(id: number, ms: number) { await wait(ms); if (id !== run) throw stale; }
function inScreen(el: Element) { const a = el.getBoundingClientRect(), b = screen.getBoundingClientRect(), s = k(); return { x: (a.left - b.left) / s, y: (a.top - b.top) / s, w: a.width / s, h: a.height / s }; }
async function moveTo(id: number, x: number, y: number, ms = 850) { cursor.style.transitionDuration = ms + "ms"; cursor.style.left = x + "px"; cursor.style.top = y + "px"; await step(id, ms + 40); }
function showHint(html: string) { hint.innerHTML = html; hint.classList.add("show"); }
async function pressKeys(id: number) { hint.querySelectorAll(".key").forEach((e) => e.classList.add("down")); await step(id, 240); hint.querySelectorAll(".key").forEach((e) => e.classList.remove("down")); }
function selectWords(r: Host, from: number, to: number) {
  r.host.querySelectorAll(".sel-box").forEach((b) => b.remove());
  lineBoxes(r, r.words.slice(from, to)).forEach((l) => { const d = document.createElement("div"); d.className = "sel-box"; Object.assign(d.style, { left: l.l - 1 + "px", top: l.t + "px", width: l.w + 6 + "px", height: l.h + "px" }); r.host.append(d); });
}
const clearSel = (r: Host) => r.host.querySelectorAll(".sel-box").forEach((b) => b.remove());
async function useMenu(item: "read" | "pick", id: number) {
  const t = inScreen(tray);
  await moveTo(id, t.x + t.w / 2, t.y + t.h / 2);
  tray.classList.add("press");
  Object.assign(menu.style, { left: t.x + t.w - 250 + 8 + "px" }); menu.classList.add("show");
  await step(id, 350);
  const it = menu.querySelector(`[data-item="${item}"]`)!, p = inScreen(it);
  await moveTo(id, p.x + 70, p.y + p.h / 2, 500);
  it.classList.add("hl");
  showHint(item === "read" ? `<span>or press</span>${KEY.option}<span class="plus">+</span>${KEY.space}` : `<span>or press</span>${KEY.option}<span class="plus">+</span>${KEY.shift}<span class="plus">+</span>${KEY.space}`);
  await step(id, 1100);
  it.classList.remove("hl"); menu.classList.remove("show"); tray.classList.remove("press");
  await step(id, 150);
}
async function read(r: Host, from: number, id: number, prog: (f: number) => void, jump?: () => number | null) {
  if (id !== run) throw stale;
  rbar.classList.add("show"); trayReading(true);
  const total = r.words.slice(from).reduce((a, w) => a + dur(w.textContent), 0); let done = 0, used = false;
  for (let i = from; i < r.words.length; i++) {
    const j = jump && !used ? jump() : null;
    if (j !== null && j !== undefined && j > i) { used = true; i = j; }
    mark(r, i); const d = dur(r.words[i].textContent); await step(id, d); done += d; prog(Math.min(0.97, 0.35 + (0.6 * done) / total));
  }
}
/* the menu-bar glyph: idle, or cycling reading-1/2/3 about every 180 ms */
const trayBars = [...document.querySelectorAll<SVGRectElement>("#tray rect")]; let trayTimer = 0;
function trayReading(on: boolean) {
  clearInterval(trayTimer); trayBars.forEach((b) => (b.style.opacity = "1"));
  if (!on || reduce) return;
  let f = 0; trayTimer = window.setInterval(() => { trayBars.forEach((b, i) => (b.style.opacity = i === f % 3 ? "1" : ".55")); f++; }, 180);
}
function resetAll() {
  [notes, photo].forEach((r) => { unmark(r); clearSel(r); });
  hint.classList.remove("show"); rbar.classList.remove("show"); crop.classList.remove("show"); trayReading(false); menu.classList.remove("show"); tray.classList.remove("press");
  menu.querySelectorAll(".hl").forEach((e) => e.classList.remove("hl"));
}
async function scene(n: number, id: number, prog: (f: number) => void) {
  resetAll();
  el("notes").classList.toggle("hide", n === 1); el("preview").classList.toggle("hide", n !== 1);
  el("appname").textContent = n === 1 ? "Preview" : "Notes";
  el("dock-preview").classList.toggle("on", n === 1);
  if (n === 1 && !reduce) { const d = el("dock-preview"); d.classList.remove("bounce"); void d.offsetWidth; d.classList.add("bounce"); }
  cursor.classList.add("show");
  await step(id, 600);
  if (n === 0) {
    const first = inScreen(notes.words[0]);
    await moveTo(id, first.x - 2, first.y + 6, 700);
    const N = notes.words.length;
    for (let i = 1; i <= N; i++) {
      selectWords(notes, 0, i);
      const w = inScreen(notes.words[i - 1]); cursor.style.transitionDuration = "40ms"; cursor.style.left = w.x + w.w + "px"; cursor.style.top = w.y + 6 + "px";
      await step(id, 28);
    }
    prog(0.12); await step(id, 300);
    await useMenu("read", id);
    prog(0.3); clearSel(notes); hint.classList.remove("show");
    await moveTo(id, 700, 600, 600);
    await read(notes, 0, id, prog);
  } else if (n === 1) {
    await useMenu("pick", id);
    prog(0.15); hint.classList.remove("show");
    const p = inScreen(el("photo")), L = p.x - 14, T = p.y - 14, W = p.w + 28, H = p.h + 28;
    await moveTo(id, L, T, 700);
    crop.classList.add("show");
    for (let f = 0; f <= 1.0001; f += 0.04) { Object.assign(crop.style, { left: L + "px", top: T + "px", width: W * f + "px", height: H * f + "px" }); cursor.style.transitionDuration = "30ms"; cursor.style.left = L + W * f + "px"; cursor.style.top = T + H * f + "px"; await step(id, 26); }
    prog(0.3); await step(id, 250); crop.classList.remove("show");
    await moveTo(id, 760, 620, 600);
    await read(photo, 0, id, prog);
  } else {
    // already reading from the top…
    const start = notes.words.findIndex((w) => w.textContent === "With"), w = inScreen(notes.words[start]);
    cursor.style.left = "700px"; cursor.style.top = "610px";
    let jumped = false;
    const reading = read(notes, 0, id, prog, () => (jumped ? start : null));
    reading.catch(() => {}); // a stale read is awaited below, or dropped with the scene
    await step(id, 2600);
    // …then Option-click a word further on, and it reads from there
    await moveTo(id, w.x + 12, w.y + 9, 900);
    showHint(`<span>hold</span>${KEY.option}<span class="plus">+</span><span>click a word</span>`);
    await step(id, 500); await pressKeys(id); jumped = true;
    cursor.classList.add("click"); await step(id, 180); cursor.classList.remove("click");
    await step(id, 700); hint.classList.remove("show");
    await moveTo(id, 760, 610, 700);
    await reading;
  }
  prog(1); await step(id, 1200);
  unmark(n === 1 ? photo : notes); rbar.classList.remove("show"); trayReading(false);
  await step(id, 500);
  go((n + 1) % 3);
}

/* the scene buttons: plain toggles, one pressed */
const tabs = [...document.querySelectorAll<HTMLElement>(".tabs button")];
let current = 0, started = false;
/** Why the loop is held still: the hero is off screen, the page is hidden, or keyboard focus is on the buttons. */
const holds = new Set<"away" | "hidden" | "keys">();
/** The scene drawn still, as reduced motion shows it. */
function still(n: number) { resetAll(); cursor.classList.remove("show"); el("notes").classList.toggle("hide", n === 1); el("preview").classList.toggle("hide", n !== 1); rbar.classList.add("show"); mark(n === 1 ? photo : notes, n === 2 ? 30 : 6); }
function go(n: number) {
  const id = ++run; current = n; started = true;
  tabs.forEach((t, i) => { t.setAttribute("aria-pressed", String(i === n)); t.querySelector<HTMLElement>(".prog")!.style.transform = "scaleX(0)"; });
  el("caption").textContent = captions[n];
  const bar = tabs[n].querySelector<HTMLElement>(".prog")!;
  if (reduce || holds.has("keys")) { still(n); return; }
  if (holds.size) return; // off screen: it plays when it's back
  scene(n, id, (f) => { if (id === run) bar.style.transform = `scaleX(${f})`; }).catch((e) => { if (e !== stale) throw e; });
}
function hold(why: "away" | "hidden" | "keys") {
  if (holds.has(why)) return;
  holds.add(why);
  if (why !== "keys") dustMoves(false);
  if (reduce) return;
  run++; trayReading(false); // the scene stops where it is
  // keyboard focus gets a clean frame: the current scene drawn still, not a half-open menu or a part-filled bar
  if (why === "keys" && started) { tabs.forEach((t) => (t.querySelector<HTMLElement>(".prog")!.style.transform = "scaleX(0)")); still(current); }
}
function release(why: "away" | "hidden" | "keys") {
  if (!holds.delete(why)) return;
  if (!holds.has("away") && !holds.has("hidden")) dustMoves(true);
  if (!reduce && !holds.size && started) go(current); // the scene starts again
}
// A press plays its scene, by mouse or by keyboard (Enter or Space): it ends the keyboard hold without
// restarting the old scene first. The hold then covers only tabbing across the buttons.
tabs.forEach((t, i) => t.addEventListener("click", () => { holds.delete("keys"); go(i); }));
document.fonts.ready.then(() => { if (!started) go(0); });
// held while the hero is off screen or the page is hidden, and while keyboard focus is on the buttons
new IntersectionObserver(([e]) => (e.isIntersecting ? release("away") : hold("away"))).observe(document.querySelector(".hero")!);
document.addEventListener("visibilitychange", () => (document.hidden ? hold("hidden") : release("hidden")));
const tabGroup = document.querySelector<HTMLElement>(".tabs")!;
tabGroup.addEventListener("focusin", (e) => { if ((e.target as HTMLElement).matches(":focus-visible")) hold("keys"); });
tabGroup.addEventListener("focusout", (e) => { if (!tabGroup.contains(e.relatedTarget as Node | null)) release("keys"); });

/* ---------- headline reads itself ---------- */
// Hero.astro renders the headline's words as .w spans. Once after load they light with simulated timing;
// "Hear it" plays the real voice (hear.ts), which stops this reading, or keeps it from starting.
const hw = [...document.querySelectorAll<HTMLElement>("#headline .w")];
let hrun = 0, voiced = false;
if (!reduce) document.fonts.ready.then(() => setTimeout(() => { if (!voiced) readHeadline(); }, 900));
async function readHeadline() {
  const id = ++hrun; el("hear-label").textContent = "Reading…"; el("hear").classList.add("hearing");
  for (const w of hw) { if (id !== hrun) return; hw.forEach((x) => x.classList.remove("on")); w.classList.add("on"); await wait(dur(w.textContent) + 80); }
  hw.forEach((x) => x.classList.remove("on")); el("hear-label").textContent = "Hear it"; el("hear").classList.remove("hearing");
}
document.addEventListener("hero:voice", () => { voiced = true; hrun++; hw.forEach((x) => x.classList.remove("on")); });

/* ---------- small things that respond ---------- */
// the Dock magnifies under the pointer, as on a Mac
(() => {
  const dock = el("dock"), apps = [...dock.querySelectorAll<HTMLElement>(".app")];
  if (reduce) return;
  dock.addEventListener("mousemove", (e) => {
    const s = k();
    apps.forEach((a) => { const r = a.getBoundingClientRect(), c = r.left + r.width / 2, d = Math.abs(e.clientX - c) / s; const f = Math.max(0, 1 - d / 150); a.style.width = a.style.height = 54 + 26 * f * f + "px"; });
  });
  dock.addEventListener("mouseleave", () => apps.forEach((a) => (a.style.width = a.style.height = "")));
})();
// a second, compact bar slides in once the hero is gone
new IntersectionObserver(([e]) => el("topbar").classList.toggle("show", !e.isIntersecting), { rootMargin: "-80px 0px 0px 0px" }).observe(document.querySelector(".hero-copy")!);

/* ======================================================================================================
   Part 2: everything below the hero (BigRead, Film, Features, Steps, Faq): the paragraph that reads itself
   as you scroll, the sections rising in, the live feature cards, the film and the FAQ.
   ====================================================================================================== */

/** Watches an element while it's on screen: on(true) as it arrives, on(false) as it goes. */
const onScreen = (target: Element, on: (yes: boolean) => void, threshold = 0) =>
  new IntersectionObserver(([e]) => on(e.isIntersecting), { threshold }).observe(target);

/* ---------- the paragraph reads itself as you scroll ---------- */
(() => {
  const p = el("bigread"), ws: HTMLElement[] = [];
  [...p.childNodes].forEach((n) => {
    if (n.nodeType === 3) {
      const f = document.createDocumentFragment();
      (n.textContent ?? "").split(/(\s+)/).forEach((t) => {
        if (!t) return;
        if (/^\s+$/.test(t)) { f.append(t); return; }
        const w = document.createElement("span"); w.className = "w"; w.textContent = t; f.append(w); ws.push(w);
      });
      n.replaceWith(f);
    } else if (n instanceof HTMLElement) { n.classList.add("w"); ws.push(n); } // a keycap is one word
  });
  function update() {
    const r = p.getBoundingClientRect(), vh = innerHeight;
    const f = reduce ? 1 : Math.min(1, Math.max(0, (vh * 0.78 - r.top) / (r.height + vh * 0.3)));
    const n = Math.round(f * ws.length);
    ws.forEach((w, i) => { w.classList.toggle("lit", i < n); w.classList.toggle("now", i === n - 1 && n < ws.length); });
  }
  // it follows the scroll only while it's on screen; once more as it goes, so it rests fully lit or unlit
  update();
  onScreen(p, (yes) => {
    update();
    if (yes) { addEventListener("scroll", update, { passive: true }); addEventListener("resize", update); }
    else { removeEventListener("scroll", update); removeEventListener("resize", update); }
  });
})();

/* ---------- sections rise in as they arrive ---------- */
// base.css hides .reveal only under .js (set in <head>), and shows it at once with reduced motion
const ro = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("shown"); ro.unobserve(e.target); } }), { threshold: 0.12 });
document.querySelectorAll(".reveal").forEach((s) => ro.observe(s));

/* ---------- the feature cards ---------- */
// they light where the pointer is
document.querySelectorAll<HTMLElement>(".feat").forEach((c) => c.addEventListener("pointermove", (e) => {
  const r = c.getBoundingClientRect(); c.style.setProperty("--mx", e.clientX - r.left + "px"); c.style.setProperty("--my", e.clientY - r.top + "px");
}));
// highlight style and colour, live
const hwEl = el("hw"), segs = [...el("hlsegs").querySelectorAll<HTMLElement>("button")], dots = [...el("hldots").querySelectorAll<HTMLElement>("button")];
segs.forEach((b) => b.addEventListener("click", () => { segs.forEach((x) => x.classList.toggle("on", x === b)); hwEl.className = "hw " + (b.dataset.s === "fill" ? "" : b.dataset.s); }));
dots.forEach((b) => b.addEventListener("click", () => { dots.forEach((x) => x.classList.toggle("on", x === b)); hwEl.style.setProperty("--c", b.style.getPropertyValue("--c")); }));
// voices: the chosen one carries the waveform
const voices = el("voices"), wave = voices.querySelector(".wave")!;
voices.querySelectorAll("li").forEach((li) => li.addEventListener("click", () => { voices.querySelectorAll("li").forEach((x) => x.classList.toggle("on", x === li)); li.append(wave); }));
// speed: the thumb slides; it also drifts through the speeds on its own, and the shortcut field records a new
// shortcut over and over; both only while the cards are on screen and the page is seen
(() => {
  const bs = [...el("speeds").querySelectorAll<HTMLElement>("button")], th = el("thumb"), krec = el("krec"), feats = document.querySelector(".feats")!;
  let cur = Number(el("speeds").dataset.start ?? 1), user = false, seen = false, timers: number[] = [];
  const set = (i: number) => { cur = i; bs.forEach((b, j) => b.classList.toggle("on", j === i)); th.style.transform = `translateX(${i * 54}px)`; };
  bs.forEach((b, i) => b.addEventListener("click", () => { user = true; set(i); }));
  set(cur);
  if (reduce) return;
  const move = (yes: boolean) => {
    feats.classList.toggle("in-view", yes);
    timers.forEach(clearInterval); timers = [];
    if (!yes) return;
    timers.push(window.setInterval(() => { if (!user) set((cur + 1) % bs.length); }, 1800));
    timers.push(window.setInterval(() => krec.classList.toggle("typing"), 1600));
  };
  onScreen(feats, (yes) => { seen = yes; move(yes && !document.hidden); });
  document.addEventListener("visibilitychange", () => move(seen && !document.hidden));
})();

// the little windows are pictures (aria-hidden): a click on their buttons works, but doesn't take focus
document.querySelectorAll(".fart button").forEach((b) => b.addEventListener("mousedown", (e) => e.preventDefault()));

/* ---------- the FAQ ---------- */
// A question's address (/#q-free) shows its section at once, without the rise, so the accordion scrolls to where
// the question will stay. Registered before setupAccordions, so it runs first on hashchange too.
const showTarget = () => {
  let id: string;
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
  const s = id ? document.getElementById(id)?.closest<HTMLElement>(".faq")?.closest<HTMLElement>(".reveal") : null;
  if (!s || s.classList.contains("shown")) return;
  s.style.transition = "none"; s.classList.add("shown"); ro.unobserve(s);
  void s.offsetHeight; s.style.transition = "";
};
showTarget(); addEventListener("hashchange", showTarget);
setupAccordions(document.getElementById("faq") ?? document);

/* ---------- the demo film loads from YouTube only when asked ---------- */
// its Play button's ring pulses only while the film is on screen
if (!reduce) onScreen(el("film-box"), (yes) => el("film-box").classList.toggle("in-view", yes));
el("film-play").addEventListener("click", () => {
  const box = el("film-box"), f = document.createElement("iframe");
  f.src = `https://www.youtube-nocookie.com/embed/${box.dataset.film}?autoplay=1`;
  f.title = "Voisynk demo"; f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  box.replaceChildren(f);
  f.focus(); // the button is gone: keyboard focus moves to the player
});

/* ---------- the setup windows move only when on screen ---------- */
onScreen(el("steps"), (yes) => el("steps").classList.toggle("in-view", yes), 0.3);
