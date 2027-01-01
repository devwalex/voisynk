// The reading bar and its legend light each other, by pointer or by keyboard focus.
import { $ } from "./util";

export function setupReadingBar() {
  const rb = $("rb"), lg = $("legend");
  if (!rb || !lg) return;
  const parts = [...rb.querySelectorAll<HTMLElement>("[data-n]"), ...lg.querySelectorAll<HTMLElement>("[data-n]")];
  const lite = (n?: string) => parts.forEach((p) => p.classList.toggle("lit", p.dataset.n === n));
  parts.forEach((p) => {
    for (const on of ["mouseenter", "focusin"]) p.addEventListener(on, () => lite(p.dataset.n));
    for (const off of ["mouseleave", "focusout"]) p.addEventListener(off, () => lite());
  });
}
