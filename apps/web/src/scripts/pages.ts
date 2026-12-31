// The sub-pages' behaviour (Help, What's new, Privacy, Not found). Runs on import; each part
// runs only where its element exists. From mockups/pages.js.

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** How long the highlight stays on a word. */
const dur = (t: string) => 140 + 40 * t.length + (/[.,;:?]$/.test(t) ? 220 : 0);

/* Not found: the highlight reads the line and stops on the missing word */
async function lost() {
  const h = document.getElementById("lost-line");
  const gap = document.getElementById("gap");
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

export {}; // a module, so its names stay its own
