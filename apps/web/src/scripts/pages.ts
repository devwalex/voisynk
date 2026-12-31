// The sub-pages' behaviour (Help, What's new, Privacy, Not found). Runs on import; each part
// runs only where its element exists. From mockups/pages.js.

import { reduce, wait, $ } from "./util";
import { setupAccordions } from "./accordion";
import { setupCopy } from "./copy";
import { setupReadingBar } from "./reading-bar";
import { setupSettingsWindows } from "./tabs";

/** How long the highlight stays on a word. */
const dur = (t: string) => 140 + 40 * t.length + (/[.,;:?]$/.test(t) ? 220 : 0);

/* Not found: the highlight reads the line and stops on the missing word */
async function lost() {
  const h = $("lost-line");
  const gap = $("gap");
  if (!h || !gap) return;
  const out: Element[] = [];
  [...h.childNodes].forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const f = document.createDocumentFragment();
      (n.textContent ?? "").split(/(\s+)/).forEach((t) => {
        if (!t) return;
        if (/^\s+$/.test(t)) { f.append(t); return; }
        const w = document.createElement("span");
        w.className = "rw"; w.textContent = t; f.append(w); out.push(w);
      });
      n.replaceWith(f);
    } else if (n instanceof Element) out.push(n);
  });
  if (reduce) { gap.classList.add("on"); return; }
  await document.fonts.ready;
  for (;;) {
    await wait(700);
    for (const w of out) {
      out.forEach((x) => x.classList.remove("on")); w.classList.add("on");
      if (w === gap) { await wait(1800); break; }
      await wait(dur(w.textContent || "word"));
    }
    out.forEach((x) => x.classList.remove("on"));
    await wait(1200);
  }
}
if (document.querySelector(".lost")) lost();

/* the page's title reads itself once, with Voisynk's highlight */
async function reads() {
  for (const h of document.querySelectorAll<HTMLElement>(".reads")) {
    const spans = [...h.querySelectorAll<HTMLElement>(".rw")];
    if (reduce || !spans.length) continue;
    await document.fonts.ready; await wait(500);
    for (const w of spans) {
      spans.forEach((x) => x.classList.remove("on")); w.classList.add("on");
      await wait(dur(w.textContent || "word"));
    }
    spans.forEach((x) => x.classList.remove("on"));
  }
}
reads();

/* contents: sections read, the one being read, and the ones still to come */
(() => {
  const pairs = [...document.querySelectorAll<HTMLAnchorElement>(".toc a[href^='#']")]
    .map((a) => [a, document.querySelector(a.getAttribute("href") ?? "")] as const)
    .filter((p): p is readonly [HTMLAnchorElement, Element] => !!p[1]);
  if (!pairs.length) return;
  const links = pairs.map((p) => p[0]);
  const secs = pairs.map((p) => p[1]);
  function update() {
    const line = innerHeight * 0.3; let cur = 0;
    secs.forEach((s, i) => { if (s.getBoundingClientRect().top < line) cur = i; });
    if (innerHeight + scrollY >= document.body.scrollHeight - 4) cur = secs.length - 1;
    links.forEach((a, i) => { a.classList.toggle("read", i < cur); a.classList.toggle("now", i === cur); if (i === cur) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current"); });
  }
  addEventListener("scroll", update, { passive: true }); addEventListener("resize", update, { passive: true }); update();
})();

/* the page's parts: each does nothing where its elements are missing */
setupAccordions(document);
setupReadingBar();
setupSettingsWindows(document);
setupCopy(document);
