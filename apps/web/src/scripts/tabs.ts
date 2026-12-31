// The drawn Settings window: ARIA tabs (click, Left/Right/Home/End, roving tabindex) and its switches.

export function setupSettingsWindows(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>(".setwin .tabs2").forEach((tabs) => {
    const win = tabs.closest(".setwin");
    const bs = [...tabs.querySelectorAll<HTMLButtonElement>("[role=tab]")];
    const pick = (b: HTMLButtonElement, focus = false) => {
      bs.forEach((x) => { const on = x === b; x.setAttribute("aria-selected", String(on)); x.tabIndex = on ? 0 : -1; });
      win?.querySelectorAll<HTMLElement>(".pane").forEach((p) => p.classList.toggle("on", p.dataset.p === b.dataset.p));
      if (focus) b.focus();
    };
    bs.forEach((b) => b.addEventListener("click", () => pick(b)));
    tabs.addEventListener("keydown", (e) => {
      const i = bs.findIndex((b) => b.getAttribute("aria-selected") === "true");
      const to = e.key === "ArrowRight" ? (i + 1) % bs.length : e.key === "ArrowLeft" ? (i - 1 + bs.length) % bs.length : e.key === "Home" ? 0 : e.key === "End" ? bs.length - 1 : -1;
      if (to < 0) return;
      e.preventDefault(); pick(bs[to], true);
    });
  });
  root.querySelectorAll<HTMLElement>(".setwin [role=switch]").forEach((s) => s.addEventListener("click", () => {
    const on = s.classList.toggle("on");
    s.setAttribute("aria-checked", String(on));
  }));
}
