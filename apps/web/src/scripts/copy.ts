// Copy buttons. "Copied" only when the browser really copied; otherwise the text is selected so
// ⌘C works. The live region next to the button says what happened.
export function setupCopy(root: ParentNode = document) {
  root.querySelectorAll<HTMLButtonElement>(".copy").forEach((b) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  b.addEventListener("click", async () => {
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
    clearTimeout(timer);
    timer = setTimeout(() => { b.textContent = "Copy"; b.classList.remove("done"); if (say) say.textContent = ""; }, ok ? 1500 : 2500);
  });
  });
}
