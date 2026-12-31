// Questions that open and close (Help's problems, the home FAQ). From mockups/pages.js and index.html.
import { reduce } from "./util";

/** Opens a question, and says so to assistive technology. */
function open(q: Element) {
  q.classList.add("open");
  q.querySelector("button")?.setAttribute("aria-expanded", "true");
}

/** Wires every question under root: one button each, opened and closed with CSS. */
export function setupAccordions(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>(".faq2 .qa, .faq .qa").forEach((q) => {
    const b = q.querySelector("button");
    if (!b) return;
    b.addEventListener("click", () => {
      const on = !q.classList.contains("open");
      q.classList.toggle("open", on);
      b.setAttribute("aria-expanded", String(on));
    });
  });
  // arriving from a card opens its question
  root.querySelectorAll<HTMLAnchorElement>(".qcard[href^='#q-']").forEach((c) =>
    c.addEventListener("click", () => {
      const q = document.querySelector(`${c.getAttribute("href")} .qa`);
      if (q && !q.classList.contains("open")) q.querySelector("button")?.click();
    }),
  );
  // arriving by an address (#q-shortcut), now or later, opens its question
  const fromHash = () => {
    let id: string;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    if (!id) return;
    const el = document.getElementById(id);
    // only a question's own address (its wrapper, or its answer) opens it; a section just scrolls
    const q = el?.closest(".qa") ?? (el?.matches(".faq2 > div") ? el.querySelector(".qa") : null);
    if (!el || !q || !root.contains(q)) return;
    open(q);
    el.scrollIntoView({ behavior: reduce ? "instant" : "smooth", block: "start" });
  };
  fromHash();
  addEventListener("hashchange", fromHash);
}
