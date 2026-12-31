// Copy buttons. "Copied" only when the browser really copied; otherwise the text is selected so
// ⌘C works. The live region next to the button says what happened.
import { wait } from "./util";

export function setupCopy(root: ParentNode = document) {
  root.querySelectorAll<HTMLButtonElement>(".copy").forEach((b) => b.addEventListener("click", async () => {
    const field = b.parentElement;
    const say = field?.querySelector(".visually-hidden");
    let ok = false;
    try { await navigator.clipboard.writeText(b.dataset.copy ?? ""); ok = true; } catch { /* selected below instead */ }
    if (!ok) {
      const text = field?.querySelector("span:not(.visually-hidden)");
      if (text) { const r = document.createRange(); r.selectNodeContents(text); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r); }
    }
    b.textContent = ok ? "Copied" : "Press ⌘C"; b.classList.toggle("done", ok);
    if (say) say.textContent = ok ? "Copied" : "Press Command C to copy";
    await wait(ok ? 1500 : 2500);
    b.textContent = "Copy"; b.classList.remove("done"); if (say) say.textContent = "";
  }));
}
