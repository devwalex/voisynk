const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = ms => new Promise(r => setTimeout(r, ms));
const $ = id => document.getElementById(id);
const all = s => [...document.querySelectorAll(s)];

/* appearance: system by default, light or dark by choice (shared with the home page) */
const order = ["system", "light", "dark"];
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  t === "system" ? localStorage.removeItem("theme") : localStorage.setItem("theme", t);
  all(".seg button").forEach(b => b.setAttribute("aria-pressed", b.dataset.set === t));
  $("theme-cycle").setAttribute("aria-label", "Appearance: " + ({ system: "match the system", light: "light", dark: "dark" })[t]);
}
all(".seg button").forEach(b => b.addEventListener("click", () => setTheme(b.dataset.set)));
$("theme-cycle").addEventListener("click", e => { e.currentTarget.classList.toggle("spin"); setTheme(order[(order.indexOf(document.documentElement.dataset.theme) + 1) % 3]); });
setTheme(document.documentElement.dataset.theme);

/* the bar gets its line once the page moves */
addEventListener("scroll", () => $("nav").classList.toggle("scrolled", scrollY > 8), { passive: true });

/* dust in the footer, as on the home page */
(() => {
  const c = $("dust2"); if (!c) return;
  const x = c.getContext("2d"); let W, H, dots = [];
  function size() { const r = devicePixelRatio || 1; W = c.offsetWidth; H = c.offsetHeight; c.width = W * r; c.height = H * r; x.setTransform(r, 0, 0, r, 0, 0); dots = Array.from({ length: Math.round(W * H / 12000) }, () => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.2 + .3, s: Math.random() * .15 + .03, t: Math.random() * 6.28 })); }
  function draw() { x.clearRect(0, 0, W, H); for (const d of dots) { d.t += .012; d.y -= d.s; if (d.y < -4) { d.y = H; d.x = Math.random() * W; } const o = (.25 + .55 * (Math.sin(d.t) * .5 + .5)) * (1 - d.y / (H * 1.05)); x.fillStyle = `rgba(190,220,255,${o.toFixed(3)})`; x.beginPath(); x.arc(d.x, d.y, d.r, 0, 6.28); x.fill(); } if (!reduce) requestAnimationFrame(draw); }
  size(); draw(); addEventListener("resize", size);
})();

/* the page's title reads itself once, with Voisynk's highlight */
const dur = t => 140 + 40 * t.length + (/[.,;:?]$/.test(t) ? 220 : 0);
all(".reads").forEach(async h => {
  const words = h.textContent.split(" "); h.textContent = "";
  const spans = words.map((t, i) => { const w = document.createElement("span"); w.className = "rw"; w.textContent = t; h.append(w); if (i < words.length - 1) h.append(" "); return w; });
  if (reduce) return;
  await document.fonts.ready; await wait(500);
  for (const w of spans) { spans.forEach(x => x.classList.remove("on")); w.classList.add("on"); await wait(dur(w.textContent)); }
  spans.forEach(x => x.classList.remove("on"));
});

/* contents: sections read, the one being read, and the ones still to come */
(() => {
  const links = all(".toc a[href^='#']"); if (!links.length) return;
  const secs = links.map(a => document.querySelector(a.getAttribute("href")));
  function update() {
    const line = innerHeight * .3; let cur = 0;
    secs.forEach((s, i) => { if (s.getBoundingClientRect().top < line) cur = i; });
    if (innerHeight + scrollY >= document.body.scrollHeight - 4) cur = secs.length - 1;
    links.forEach((a, i) => { a.classList.toggle("read", i < cur); a.classList.toggle("now", i === cur); a.toggleAttribute("aria-current", i === cur); });
  }
  addEventListener("scroll", update, { passive: true }); update();
})();

/* questions open and close */
all(".faq2 .qa").forEach(q => { const b = q.querySelector("button"); b.addEventListener("click", () => { const o = !q.classList.contains("open"); q.classList.toggle("open", o); b.setAttribute("aria-expanded", o); }); });
// arriving from a card opens its question
all(".qcard[href^='#q-']").forEach(c => c.addEventListener("click", () => { const q = document.querySelector(c.getAttribute("href") + " .qa"); if (q && !q.classList.contains("open")) q.querySelector("button").click(); }));

/* the reading bar and its labels light each other */
(() => {
  const rb = $("rb"), lg = $("legend"); if (!rb) return;
  const parts = [...rb.querySelectorAll("[data-n]"), ...lg.querySelectorAll("[data-n]")];
  const lite = n => parts.forEach(p => p.classList.toggle("lit", p.dataset.n === n));
  parts.forEach(p => { p.addEventListener("mouseenter", () => lite(p.dataset.n)); p.addEventListener("mouseleave", () => lite(null)); });
})();

/* the settings window's sections */
all(".setwin .tabs2").forEach(tabs => {
  const win = tabs.closest(".setwin"), bs = [...tabs.querySelectorAll("button")];
  bs.forEach(b => b.addEventListener("click", () => {
    bs.forEach(x => x.setAttribute("aria-selected", x === b));
    win.querySelectorAll(".pane").forEach(p => p.classList.toggle("on", p.dataset.p === b.dataset.p));
  }));
  tabs.addEventListener("keydown", e => { const i = bs.findIndex(b => b.getAttribute("aria-selected") === "true"); const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { const n = bs[(i + d + bs.length) % bs.length]; n.click(); n.focus(); } });
});
all(".sw").forEach(s => s.addEventListener("click", () => s.classList.toggle("on")));

/* copy a folder path */
all(".copy").forEach(b => b.addEventListener("click", async () => { try { await navigator.clipboard.writeText(b.dataset.copy); } catch {} b.textContent = "Copied"; b.classList.add("done"); await wait(1400); b.textContent = "Copy"; b.classList.remove("done"); }));

/* Not found: the highlight reads the line and stops on the missing word */
(async () => {
  const h = $("lost-line"); if (!h) return;
  const gap = $("gap"), out = [];
  [...h.childNodes].forEach(n => {
    if (n.nodeType === 3) { const f = document.createDocumentFragment(); n.textContent.split(/(\s+)/).forEach(t => { if (!t) return; if (/^\s+$/.test(t)) { f.append(t); return; } const w = document.createElement("span"); w.className = "rw"; w.textContent = t; f.append(w); out.push(w); }); n.replaceWith(f); }
    else out.push(n);
  });
  if (reduce) { gap.classList.add("on"); return; }
  await document.fonts.ready;
  for (;;) {
    await wait(700);
    for (const w of out) {
      out.forEach(x => x.classList.remove("on")); w.classList.add("on");
      if (w === gap) { await wait(1800); break; }
      await wait(dur(w.textContent || "word"));
    }
    out.forEach(x => x.classList.remove("on"));
    await wait(1200);
  }
})();
