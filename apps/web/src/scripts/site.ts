// What every page shares: the appearance switch, the nav's line, the footer's dust. Runs on import.
// From mockups/pages.js (the same as mockups/index.html's appearance code).

import { reduce, $ } from "./util";

const all = <T extends Element = HTMLElement>(s: string) => [...document.querySelectorAll<T>(s)];

/* appearance: system by default, light or dark by choice */
type Theme = "system" | "light" | "dark";
const order: Theme[] = ["system", "light", "dark"];
const names: Record<Theme, string> = { system: "match the system", light: "light", dark: "dark" };
const cycle = $("theme-cycle");

function setTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  if (t === "system") localStorage.removeItem("theme");
  else localStorage.setItem("theme", t);
  all(".seg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.set === t)));
  cycle?.setAttribute("aria-label", "Appearance: " + names[t]);
}
all(".seg button").forEach((b) => b.addEventListener("click", () => setTheme(b.dataset.set as Theme)));
cycle?.addEventListener("click", () => {
  cycle.classList.toggle("spin");
  const now = order.indexOf(document.documentElement.dataset.theme as Theme);
  setTheme(order[(now + 1) % order.length]);
});
const saved = document.documentElement.dataset.theme as Theme;
setTheme(order.includes(saved) ? saved : "system");

/* the bar gets its line once the page moves */
const nav = document.querySelector(".site-nav");
if (nav) addEventListener("scroll", () => nav.classList.toggle("scrolled", scrollY > 8), { passive: true });

/* dust in the footer */
(() => {
  const c = $("dust2") as HTMLCanvasElement | null;
  const x = c?.getContext("2d");
  if (!c || !x) return;
  let W = 0, H = 0;
  let dots: { x: number; y: number; r: number; s: number; t: number }[] = [];
  function size() {
    const r = devicePixelRatio || 1;
    W = c!.offsetWidth; H = c!.offsetHeight; c!.width = W * r; c!.height = H * r; x!.setTransform(r, 0, 0, r, 0, 0);
    dots = Array.from({ length: Math.round((W * H) / 12000) }, () => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.2 + 0.3, s: Math.random() * 0.15 + 0.03, t: Math.random() * 6.28 }));
  }
  let frame = 0, seen = false;
  function draw() {
    x!.clearRect(0, 0, W, H);
    for (const d of dots) {
      d.t += 0.012; d.y -= d.s;
      if (d.y < -4) { d.y = H; d.x = Math.random() * W; }
      const o = (0.25 + 0.55 * (Math.sin(d.t) * 0.5 + 0.5)) * (1 - d.y / (H * 1.05));
      x!.fillStyle = `rgba(190,220,255,${o.toFixed(3)})`;
      x!.beginPath(); x!.arc(d.x, d.y, d.r, 0, 6.28); x!.fill();
    }
    frame = !reduce && seen && !document.hidden ? requestAnimationFrame(draw) : 0;
  }
  // it moves only while the footer is on screen and the page is showing
  const go = () => { if (!frame) draw(); };
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) go(); }).observe(c);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && seen) go(); });
  let t: ReturnType<typeof setTimeout> | undefined;
  addEventListener("resize", () => { clearTimeout(t); t = setTimeout(() => { size(); if (!frame) draw(); }, 150); });
  size(); draw();
})();
