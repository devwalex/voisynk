// The home page's behaviour, from mockups/index.html's script. Part 1: the hero's dust, the drawn MacBook
// (its scaling, Voisynk's highlight, the three scenes, the menu-bar glyph, the scene tabs), the headline that
// reads itself once, the Dock's magnification and the compact top bar. Runs on import, after site.ts (which runs
// the appearance switch and the theme button's turn).

import { reduce, wait, $ } from "./util";

/** An element the home page always has (Hero.astro, MacBook.astro, TopBar.astro). */
const el = (id: string) => $(id) as HTMLElement;

/* ---------- dust ---------- */
function dust(c: HTMLCanvasElement, density: number, top: number) {
  const x = c.getContext("2d")!;
  let W = 0, H = 0;
  let dots: { x: number; y: number; r: number; s: number; t: number }[] = [];
  function size() {
    const r = devicePixelRatio || 1; W = c.offsetWidth; H = c.offsetHeight; c.width = W * r; c.height = H * r; x.setTransform(r, 0, 0, r, 0, 0);
    dots = Array.from({ length: Math.round((W * H) / density) }, () => ({ x: Math.random() * W, y: Math.random() * H * top, r: Math.random() * 1.2 + 0.3, s: Math.random() * 0.15 + 0.03, t: Math.random() * 6.28 }));
  }
  function draw() {
    const rgb = getComputedStyle(c).getPropertyValue("--dust").trim() || "190, 220, 255";
    x.clearRect(0, 0, W, H);
    for (const d of dots) {
      d.t += 0.012; d.y -= d.s; if (d.y < -4) { d.y = H * top; d.x = Math.random() * W; }
      const o = (0.25 + 0.55 * (Math.sin(d.t) * 0.5 + 0.5)) * (1 - d.y / (H * 1.05));
      x.fillStyle = `rgba(${rgb},${o.toFixed(3)})`; x.beginPath(); x.arc(d.x, d.y, d.r, 0, 6.28); x.fill();
    }
    if (!reduce) requestAnimationFrame(draw);
  }
  size(); draw(); addEventListener("resize", size);
}
dust(el("dust") as HTMLCanvasElement, 9000, 0.8);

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
let run = 0;
function inScreen(el: Element) { const a = el.getBoundingClientRect(), b = screen.getBoundingClientRect(), s = k(); return { x: (a.left - b.left) / s, y: (a.top - b.top) / s, w: a.width / s, h: a.height / s }; }
async function moveTo(x: number, y: number, ms = 850) { cursor.style.transitionDuration = ms + "ms"; cursor.style.left = x + "px"; cursor.style.top = y + "px"; await wait(ms + 40); }
function showHint(html: string) { hint.innerHTML = html; hint.classList.add("show"); }
async function pressKeys() { hint.querySelectorAll(".key").forEach((e) => e.classList.add("down")); await wait(240); hint.querySelectorAll(".key").forEach((e) => e.classList.remove("down")); }
function selectWords(r: Host, from: number, to: number) {
  r.host.querySelectorAll(".sel-box").forEach((b) => b.remove());
  lineBoxes(r, r.words.slice(from, to)).forEach((l) => { const d = document.createElement("div"); d.className = "sel-box"; Object.assign(d.style, { left: l.l - 1 + "px", top: l.t + "px", width: l.w + 6 + "px", height: l.h + "px" }); r.host.append(d); });
}
const clearSel = (r: Host) => r.host.querySelectorAll(".sel-box").forEach((b) => b.remove());
async function useMenu(item: "read" | "pick", id: number) {
  const t = inScreen(tray);
  await moveTo(t.x + t.w / 2, t.y + t.h / 2); if (id !== run) return false;
  tray.classList.add("press");
  Object.assign(menu.style, { left: t.x + t.w - 250 + 8 + "px" }); menu.classList.add("show");
  await wait(350);
  const it = menu.querySelector(`[data-item="${item}"]`)!, p = inScreen(it);
  await moveTo(p.x + 70, p.y + p.h / 2, 500); if (id !== run) return false;
  it.classList.add("hl");
  showHint(item === "read" ? `<span>or press</span>${KEY.option}<span class="plus">+</span>${KEY.space}` : `<span>or press</span>${KEY.option}<span class="plus">+</span>${KEY.shift}<span class="plus">+</span>${KEY.space}`);
  await wait(1100); if (id !== run) return false;
  it.classList.remove("hl"); menu.classList.remove("show"); tray.classList.remove("press");
  await wait(150);
  return true;
}
async function read(r: Host, from: number, id: number, prog: (f: number) => void, jump?: () => number | null) {
  rbar.classList.add("show"); trayReading(true);
  const total = r.words.slice(from).reduce((a, w) => a + dur(w.textContent), 0); let done = 0, used = false;
  for (let i = from; i < r.words.length; i++) {
    if (id !== run) return false;
    const j = jump && !used ? jump() : null;
    if (j !== null && j !== undefined && j > i) { used = true; i = j; }
    mark(r, i); const d = dur(r.words[i].textContent); await wait(d); done += d; prog(Math.min(0.97, 0.35 + (0.6 * done) / total));
  }
  return true;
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
  await wait(600); if (id !== run) return;
  if (n === 0) {
    const first = inScreen(notes.words[0]);
    await moveTo(first.x - 2, first.y + 6, 700); if (id !== run) return;
    const N = notes.words.length;
    for (let i = 1; i <= N; i++) {
      if (id !== run) return;
      selectWords(notes, 0, i);
      const w = inScreen(notes.words[i - 1]); cursor.style.transitionDuration = "40ms"; cursor.style.left = w.x + w.w + "px"; cursor.style.top = w.y + 6 + "px";
      await wait(28);
    }
    prog(0.12); await wait(300);
    if (!(await useMenu("read", id))) return;
    prog(0.3); clearSel(notes); hint.classList.remove("show");
    await moveTo(700, 600, 600);
    if (!(await read(notes, 0, id, prog))) return;
  } else if (n === 1) {
    if (!(await useMenu("pick", id))) return;
    prog(0.15); hint.classList.remove("show");
    const p = inScreen(el("photo")), L = p.x - 14, T = p.y - 14, W = p.w + 28, H = p.h + 28;
    await moveTo(L, T, 700); if (id !== run) return;
    crop.classList.add("show");
    for (let f = 0; f <= 1.0001; f += 0.04) { if (id !== run) return; Object.assign(crop.style, { left: L + "px", top: T + "px", width: W * f + "px", height: H * f + "px" }); cursor.style.transitionDuration = "30ms"; cursor.style.left = L + W * f + "px"; cursor.style.top = T + H * f + "px"; await wait(26); }
    prog(0.3); await wait(250); crop.classList.remove("show");
    await moveTo(760, 620, 600);
    if (!(await read(photo, 0, id, prog))) return;
  } else {
    // already reading from the top…
    const start = notes.words.findIndex((w) => w.textContent === "With"), w = inScreen(notes.words[start]);
    cursor.style.left = "700px"; cursor.style.top = "610px";
    let jumped = false;
    const reading = read(notes, 0, id, prog, () => (jumped ? start : null));
    await wait(2600); if (id !== run) return;
    // …then Option-click a word further on, and it reads from there
    await moveTo(w.x + 12, w.y + 9, 900); if (id !== run) return;
    showHint(`<span>hold</span>${KEY.option}<span class="plus">+</span><span>click a word</span>`);
    await wait(500); await pressKeys(); jumped = true;
    cursor.classList.add("click"); await wait(180); cursor.classList.remove("click");
    await wait(700); hint.classList.remove("show");
    await moveTo(760, 610, 700);
    if (!(await reading)) return;
  }
  prog(1); await wait(1200);
  if (id !== run) return;
  unmark(n === 1 ? photo : notes); rbar.classList.remove("show"); trayReading(false);
  await wait(500);
  if (id === run) go((n + 1) % 3);
}
const tabs = [...document.querySelectorAll<HTMLElement>(".tabs button")];
function go(n: number) {
  const id = ++run;
  tabs.forEach((t, i) => { t.setAttribute("aria-selected", String(i === n)); t.querySelector<HTMLElement>(".prog")!.style.transform = "scaleX(0)"; });
  el("caption").textContent = captions[n];
  const bar = tabs[n].querySelector<HTMLElement>(".prog")!;
  if (reduce) { resetAll(); el("notes").classList.toggle("hide", n === 1); el("preview").classList.toggle("hide", n !== 1); rbar.classList.add("show"); mark(n === 1 ? photo : notes, n === 2 ? 30 : 6); return; }
  scene(n, id, (f) => { if (id === run) bar.style.transform = `scaleX(${f})`; });
}
tabs.forEach((t, i) => t.addEventListener("click", () => go(i)));
document.fonts.ready.then(() => go(0));

/* ---------- headline reads itself ---------- */
// Hero.astro renders the headline's words as .w spans; "Hear it" reads them again.
const hw = [...document.querySelectorAll<HTMLElement>("#headline .w")];
if (!reduce) document.fonts.ready.then(() => setTimeout(readHeadline, 900));
let hrun = 0;
async function readHeadline() {
  const id = ++hrun; el("hear-label").textContent = "Reading…"; el("hear").classList.add("hearing");
  for (const w of hw) { if (id !== hrun) return; hw.forEach((x) => x.classList.remove("on")); w.classList.add("on"); await wait(dur(w.textContent) + 80); }
  hw.forEach((x) => x.classList.remove("on")); el("hear-label").textContent = "Hear it"; el("hear").classList.remove("hearing");
}
el("hear").addEventListener("click", readHeadline);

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
