// Questions that open and close (Help's problems, the home FAQ). From mockups/pages.js and index.html.

/** Wires every question under root: one button each, opened and closed with CSS. */
export function setupAccordions(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>(".faq2 .qa, .faq .qa").forEach((q) => {
    const b = q.querySelector("button");
    if (!b) return;
    b.addEventListener("click", () => {
      const open = !q.classList.contains("open");
      q.classList.toggle("open", open);
      b.setAttribute("aria-expanded", String(open));
    });
  });
  // arriving from a card opens its question
  root.querySelectorAll<HTMLAnchorElement>(".qcard[href^='#q-']").forEach((c) =>
    c.addEventListener("click", () => {
      const q = document.querySelector(`${c.getAttribute("href")} .qa`);
      if (q && !q.classList.contains("open")) q.querySelector("button")?.click();
    }),
  );
}
