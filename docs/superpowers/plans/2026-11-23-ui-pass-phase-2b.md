# UI pass, phase 2b: the frosted panel, the picker's hint, and the last of the old style — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The floating panel gets the Native Mac look (frosted, line icons, a round blue play button, pills for speed and voice, icons on its notice and problem), the screen picker's hint gets the two-line look, and the old colour names and unstyled buttons go.

**Architecture:** The panel window becomes transparent with macOS's behind-window blur (Tauri's window effects), and its box is a translucent tint over it. Two new shared parts in `src/ui/` (`IconButton`, `Pill`) carry the panel's controls; the panel's notice and problem, and the picker's hint, become small components so they can be tested with `renderToStaticMarkup`. The last unstyled buttons (`ReportButton`, `EngineActions`) use the shared `Button`, after which `--bg-soft`, `--border` and the stopgap CSS go.

**Tech Stack:** Tauri 2.12 (Rust), React 19 + TypeScript, Vitest with `react-dom/server`, `lucide-react` 1.76.

**Spec:** `docs/superpowers/specs/2026-11-17-ui-pass-design.md` §7 (the panel), §9 (the picker), §12 (the last of the old style); mockups `2026-11-17-ui-pass/6-panel.html` and `10-picker.html` (option A).

**Worktree:** `/Users/usmansalami/projects/voisynk/.worktrees/ui-pass-2b`, branch `feature/ui-pass-phase-2b` (made from main 998df29; the helper is built and the engine's `.venv` linked).

**House rules for every task:**
- Code is hand-formatted at about 140 columns. **Never run Prettier** (the repo has no config; it reformats at 80).
- Comments say what and why in plain sentences, as the files around them do.
- Stage files by name, never `git add -A`. Never stage `adapters/speech/kokoro/.venv`.
- Commit messages end with no `Co-Authored-By` line or any other attribution.
- React 19: a ref callback must not return a value (`(el) => { ref.current = el; }`).

---

## Changes from the spec

1. **The panel window is made transparent.** The spec says it "already" is, but only its page is: the window builder has no `.transparent(true)`, which the blur needs.
2. **The blur's material is `Popover`**, which follows light and dark, kept **active while another app is active**. The panel never takes focus, and by default the blur greys out in an inactive window. If the Mac check finds it too grey or tinted, `UnderWindowBackground` is the fallback (one word in `panel_effects`). **Built:** the user looked at Popover on the Mac and chose to try another; the panel uses `UnderWindowBackground` (cdecbe3).
3. **The panel window is sized to its box exactly.** Today it's 2 px taller (`+ 2` in `Panel.tsx`), which would show as an untinted strip of blur under the box. The page doesn't scroll (`overflow: hidden`), so the 2 px aren't needed.
4. **The reading text stays at 17 px.** The mockup's 15 px was drawn small to fit the preview.
5. **The panel's Report is a link, still saying "Report",** as everywhere else (the mockup said "Report this problem").
6. **The panel's red status line** (for example "The speech engine isn't answering") **also gets the warning icon**, so colour is never the only sign. The spec names the icon only for the helper's problem.
7. **Report and the engine buttons** (Retry, Restart engine, Repair, Show log) become the shared plain `Button` everywhere: in Settings, setup's strip and the panel. Beside small red text they're drawn at 12 px.
8. **Smaller, from the user's look on the Mac** (2026-11-24, the user's choice of options): the bar is as wide as its controls (about 240 pt; the voice is chosen in the full panel only), and the full panel is 360 wide, at most 360 tall, with 15 pt text (the mockup's size). The window changes width with it, keeping its right edge in a right corner (`placement::grows_left`) and its left edge elsewhere.
9. **Solid, not frosted, from the user's look on the Mac** (2026-11-24, the user's choice): see-through, the panel's text was soft (macOS can't smooth text it draws over what it can't see). The page is solid again, and macOS rounds the window's corners (`round_corners`: the content view's layer clipped to 12 pt, the window clear around it); the blur and `panel_effects` are gone.
10. **The voice is an icon, back in the bar** (the user's request): a voice icon whose select lies over it unseen, with the voice's name in the tooltip, so a new user still sees the voice can be changed.
11. **The panel marks the word as the highlight in the app does** (the user's request): the Highlight settings' style (fill, underline, outline) and colour at Layer.swift's sizes, and the band only when it's on (`reading/marks.ts`, marks laid behind the text). The panel marks the word even with the highlight in the app off. The CSS highlights and the fixed yellow and blue go.

---

## File structure

| File | What changes |
| --- | --- |
| `apps/desktop/src-tauri/src/lib.rs` | `panel_effects()`; the panel builder gets `.transparent(true)` and `.effects(panel_effects())`; one test |
| `apps/desktop/src/ui/Icon.tsx` | Eleven icons: previous, play, pause, next, stop, shrink, expand, close, info, still, app |
| `apps/desktop/src/ui/IconButton.tsx` (new) | A button that is only an icon, named by `label` |
| `apps/desktop/src/ui/Pill.tsx` (new) | A `<select>` drawn as a rounded pill with a chevron |
| `apps/desktop/src/ui/ui.test.tsx` | Tests for both |
| `apps/desktop/src/reading/ReadingView.tsx` | The controls with icons, play round and blue, pills; the warning icon on a problem |
| `apps/desktop/src/panel/Panel.tsx` | The header and bar with `IconButton`; `Arrows` goes; the notice and problem from `PanelMessage`; `+ 2` goes |
| `apps/desktop/src/panel/PanelMessage.tsx` (new) | `PanelNotice` and `PanelProblem` |
| `apps/desktop/src/panel/PanelMessage.test.tsx` (new) | Their tests |
| `apps/desktop/src/picker/PickerHint.tsx` (new) | The two-line hint |
| `apps/desktop/src/picker/PickerHint.test.tsx` (new) | Its test |
| `apps/desktop/src/picker/Picker.tsx` | Uses `PickerHint` |
| `apps/desktop/src/report/ReportButton.tsx` | Uses `Button`; a `variant` prop; renders on the server (tests) |
| `apps/desktop/src/reading/EngineActions.tsx` | Uses `Button` |
| `apps/desktop/src/report/ReportButton.test.tsx` (new) | Report and the engine buttons are shared buttons |
| `apps/desktop/src/app.css` | The panel, the controls, the picker; the old names and stopgaps go |

---

### Task 0: The baseline

- [x] **Step 1: Every suite, before any change.** (Done when the plan was written: core 359, desktop 187, tsc ok, browser 19, Rust 208.)

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass-2b
(cd core && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
(cd interfaces/browser && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result")
```

Expected: core 359, desktop 187 and `tsc ok`, browser 19, Rust 208. No commit.

---

### Task 1: The frosted panel

**Files:** Modify `apps/desktop/src-tauri/src/lib.rs`, `apps/desktop/src/panel/Panel.tsx`, `apps/desktop/src/app.css`.

- [ ] **Step 1: The failing Rust test.** In `lib.rs`'s `mod tests` (at the end of the file), add:

```rust
    #[test]
    fn the_panel_is_frosted_and_rounded_even_while_another_app_is_active() {
        let effects = panel_effects();
        assert_eq!(effects.effects, vec![Effect::Popover]);
        assert_eq!(effects.state, Some(EffectState::Active));
        assert_eq!(effects.radius, Some(12.0));
    }
```

- [ ] **Step 2: Run it and see it fail.**

Run: `cd apps/desktop/src-tauri && cargo test --lib the_panel_is_frosted 2>&1 | tail -5`
Expected: a compile error, `cannot find function panel_effects`.

- [ ] **Step 3: `panel_effects`, and the panel builder.**

Add to the `use tauri::…` line's neighbours (after line 32):

```rust
use tauri::utils::config::WindowEffectsConfig;
use tauri::window::{Effect, EffectState, EffectsBuilder};
```

Above `fn create_windows`, add:

```rust
/// The panel's frosted background (spec §7): macOS's blur of what's behind the window, with the panel box's 12 pt
/// corner. Kept on while another app is active: the panel never takes focus, and the blur would otherwise turn grey.
fn panel_effects() -> WindowEffectsConfig {
    EffectsBuilder::new().effect(Effect::Popover).state(EffectState::Active).radius(12.0).build()
}
```

In `create_windows`, the panel builder becomes (two lines added after `.decorations(false)`):

```rust
    let panel = WebviewWindowBuilder::new(app, "panel", WebviewUrl::App("panel.html".into()))
        .title("Voisynk")
        .inner_size(420.0, 220.0)
        .accept_first_mouse(true)
        .decorations(false)
        .transparent(true)
        .effects(panel_effects())
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .build()?;
```

- [ ] **Step 4: Run the test and clippy.**

Run: `cd apps/desktop/src-tauri && cargo test --lib the_panel_is_frosted 2>&1 | grep "test result"; cargo clippy --all-targets 2>&1 | grep -c "^warning"`
Expected: `1 passed`, and `0`.

- [ ] **Step 5: The window fits the box exactly.** In `Panel.tsx`, the ResizeObserver's line

```ts
      const height = Math.min(Math.ceil(entry.borderBoxSize[0].blockSize) + 2, MAX_HEIGHT);
```

becomes

```ts
      // Exactly the box: the window is blurred edge to edge, so any extra would show as a strip without the tint.
      const height = Math.min(Math.ceil(entry.borderBoxSize[0].blockSize), MAX_HEIGHT);
```

- [ ] **Step 6: The tint.** In `app.css`, replace

```css
body.panel { background: transparent; }
.panel-box { background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 10px 12px 12px; margin: 0; }
```

with

```css
/* The window is blurred by macOS (lib.rs panel_effects); the box tints it, and the page never scrolls (the text does). */
body.panel { background: transparent; overflow: hidden; }
.panel-box { background: color-mix(in srgb, var(--bg) 78%, transparent); border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px 12px; margin: 0; }
@media (prefers-color-scheme: dark) {
  .panel-box { background: color-mix(in srgb, var(--bg) 72%, transparent); }
}
```

- [ ] **Step 7: Desktop tests and types.**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: 187 passed, `tsc ok`.

- [ ] **Step 8: Commit.**

```bash
git add apps/desktop/src-tauri/src/lib.rs apps/desktop/src/panel/Panel.tsx apps/desktop/src/app.css
git commit -m "feat(desktop): the panel is frosted: macOS's blur behind a tinted, rounded box"
```

- [ ] **Step 9: The blur, checked on the Mac before going on** (the spec asks for this first). The controller asks the user to run `npx tauri dev` from `apps/desktop` in this worktree, read some text over a light app and over a dark one, and look at:
  1. the app behind shows through, blurred, in the full panel and in the bar;
  2. the corners are round, with no square blurred corner behind them;
  3. no strip without the tint under the box, and nothing cut off at the bottom, as the panel grows and shrinks (a long text; the bar and back);
  4. the blur stays while you click in the other app.

If (2) or (3) fails, stop and report: the fix is a design question, not a guess. If the blur looks too grey, change `Effect::Popover` to `Effect::UnderWindowBackground` (and the test), check again, and commit with "fix(desktop): the panel's blur uses the under-window material".

---

### Task 2: Icons, `IconButton` and `Pill`

**Files:** Modify `apps/desktop/src/ui/Icon.tsx`, `apps/desktop/src/ui/ui.test.tsx`, `apps/desktop/src/app.css`. Create `apps/desktop/src/ui/IconButton.tsx`, `apps/desktop/src/ui/Pill.tsx`.

- [ ] **Step 1: The failing tests.** In `ui.test.tsx`, add the imports

```ts
import { IconButton } from "./IconButton";
import { Pill } from "./Pill";
```

and, inside `describe("the shared parts", …)`:

```tsx
  it("names a button that is only an icon, and says its key in the tooltip", () => {
    const html = renderToStaticMarkup(<IconButton icon="close" label="Close" shortcut="Esc" />);
    expect(html).toMatch(/^<button type="button" class="icon-button" aria-label="Close" title="Close \(Esc\)">/);
    expect(html).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(<IconButton icon="stop" label="Stop" />)).toContain('title="Stop"');
  });

  it("keeps a caller's class and never lets an icon button submit", () => {
    const html = renderToStaticMarkup(<IconButton icon="play" label="Play" className="play waiting" type="submit" />);
    expect(html).toContain('class="icon-button play waiting"');
    expect(html).not.toContain('type="submit"');
  });

  it("draws a select as a pill, still a real select", () => {
    const html = renderToStaticMarkup(
      <Pill aria-label="Speed" value={1} onChange={() => {}}>
        <option value={1}>1×</option>
      </Pill>,
    );
    expect(html).toMatch(/^<span class="pill"><select aria-label="Speed">/);
    expect(html).toContain("<option value=\"1\" selected=\"\">1×</option>");
    expect(html).toContain('aria-hidden="true"'); // the chevron
  });
```

- [ ] **Step 2: Run them and see them fail.**

Run: `cd apps/desktop && npx vitest run src/ui/ui.test.tsx 2>&1 | tail -5`
Expected: FAIL, `Failed to resolve import "./IconButton"`.

- [ ] **Step 3: The icons.** In `Icon.tsx`, the import list becomes (alphabetical, as today):

```ts
import {
  AppWindow,
  AudioLines,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Hand,
  Highlighter,
  Info,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  ScanText,
  Settings,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Square,
  TextCursorInput,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
```

and `ICONS` becomes:

```ts
const ICONS = {
  alert: CircleAlert,
  app: AppWindow,
  check: Check,
  chevron: ChevronRight,
  chevronDown: ChevronDown,
  close: X,
  expand: Maximize2,
  highlight: Highlighter,
  info: Info,
  lock: Lock,
  next: SkipForward,
  ok: CircleCheck,
  pause: Pause,
  pencil: Pencil,
  pick: ScanText,
  play: Play,
  previous: SkipBack,
  private: ShieldCheck,
  reset: RotateCcw,
  select: TextCursorInput,
  settings: Settings,
  shrink: Minimize2,
  still: Hand,
  stop: Square,
  updates: RefreshCw,
  voice: AudioLines,
  warning: TriangleAlert,
} satisfies Record<string, LucideIcon>;
```

- [ ] **Step 4: `IconButton`.** Create `apps/desktop/src/ui/IconButton.tsx`:

```tsx
import type { ButtonHTMLAttributes } from "react";
import { Icon, type IconName } from "./Icon";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "title" | "aria-label"> & {
  icon: IconName;
  /** What it does, for screen readers and the tooltip. */
  label: string;
  /** Its key, shown in the tooltip after the label ("Close (Esc)"). */
  shortcut?: string;
};

/** A button that is only an icon: named by `label`, never a submit button. */
export function IconButton({ icon, label, shortcut, className, ...rest }: Props) {
  return (
    <button
      {...rest}
      type="button"
      className={className ? `icon-button ${className}` : "icon-button"}
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
    >
      <Icon name={icon} />
    </button>
  );
}
```

- [ ] **Step 5: `Pill`.** Create `apps/desktop/src/ui/Pill.tsx`:

```tsx
import type { SelectHTMLAttributes } from "react";
import { Icon } from "./Icon";

/** A <select> drawn as a rounded pill with a chevron. Still a real select, so its menu and keys are macOS's own. */
export function Pill({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={className ? `pill ${className}` : "pill"}>
      <select {...rest}>{children}</select>
      <Icon name="chevronDown" />
    </span>
  );
}
```

- [ ] **Step 6: Their style.** In `app.css`, after the `.tab:focus-visible` line, add:

```css
.icon-button { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: none; border-radius: 6px; background: none; color: var(--text); }
.icon-button .icon { width: 16px; height: 16px; }
.icon-button:hover { background: color-mix(in srgb, var(--text) 7%, transparent); }
.icon-button:focus-visible { outline: 3px solid color-mix(in srgb, var(--accent) 45%, transparent); outline-offset: 1px; }
.pill { position: relative; display: inline-flex; align-items: center; border-radius: 999px; background: color-mix(in srgb, var(--text) 7%, transparent); }
.pill select { appearance: none; border: none; border-radius: 999px; background: none; padding: 3px 22px 3px 10px; font-size: 12px; cursor: pointer; }
.pill .icon { position: absolute; right: 8px; width: 11px; height: 11px; color: var(--text-soft); pointer-events: none; }
.pill:focus-within { outline: 3px solid color-mix(in srgb, var(--accent) 45%, transparent); outline-offset: 1px; }
```

- [ ] **Step 7: Run the tests.**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: 190 passed, `tsc ok`.

- [ ] **Step 8: Commit.**

```bash
git add apps/desktop/src/ui/Icon.tsx apps/desktop/src/ui/IconButton.tsx apps/desktop/src/ui/Pill.tsx apps/desktop/src/ui/ui.test.tsx apps/desktop/src/app.css
git commit -m "feat(desktop): shared icon buttons and pills, and the panel's icons"
```

---

### Task 3: The panel's controls, header and bar

**Files:** Modify `apps/desktop/src/reading/ReadingView.tsx`, `apps/desktop/src/panel/Panel.tsx`, `apps/desktop/src/app.css`.

`ReadingView` can't be rendered in Vitest (it makes CSS `Highlight`s when the module loads), so this task is checked by types, the suites, and the Mac check.

- [ ] **Step 1: The controls.** In `ReadingView.tsx`, add the imports

```ts
import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { Pill } from "../ui/Pill";
```

The status paragraph gets the warning icon on a problem:

```tsx
          <p className={`reading-status${problem ? " problem" : ""}`}>
            {problem && <Icon name="warning" />}
            {status}
            <EngineActions actions={engineActions(reading)} problem={reportFor(reading)} />
          </p>
```

and the whole `<div className="reading-controls">…</div>` becomes:

```tsx
      <div className="reading-controls">
        <IconButton icon="previous" label="Previous sentence" shortcut="←" onClick={() => reader.previousSentence()} />
        <IconButton
          icon={playing ? "pause" : "play"}
          label={playing ? "Pause" : "Play"}
          shortcut="Space"
          aria-busy={waiting}
          className={`play${waiting ? " waiting" : ""}`}
          onClick={togglePlay}
        />
        <IconButton icon="next" label="Next sentence" shortcut="→" onClick={() => reader.nextSentence()} />
        <IconButton icon="stop" label="Stop" hidden={compact} onClick={() => reader.stop()} />
        <Pill aria-label="Speed" className="speed" value={state.speed} onChange={(e) => reading.setSpeed(Number(e.target.value))}>
          {SPEEDS.map((speed) => (
            <option key={speed} value={speed}>
              {speed}×
            </option>
          ))}
        </Pill>
        <Pill aria-label="Voice" value={settings?.voice ?? ""} onChange={(e) => reading.setVoice(e.target.value)}>
          {voices.map((voice) => (
            <option key={voice} value={voice}>
              {voiceLabel(voice)}
            </option>
          ))}
        </Pill>
      </div>
```

- [ ] **Step 2: The header and the bar.** In `Panel.tsx`, delete the `Arrows` component and its comment (lines 13–23), add the imports

```ts
import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
```

The header becomes:

```tsx
      <div className="panel-header" data-tauri-drag-region hidden={bar}>
        <span className="panel-source" data-tauri-drag-region>
          <Icon name="app" />
          {source ? `From ${source}` : "Voisynk"}
        </span>
        {!notice && !problem && <IconButton icon="shrink" label="Shrink to the bar" onClick={() => setHighlight(shrink)} />}
        <IconButton icon="close" label="Close" shortcut="Esc" onClick={close} />
      </div>
```

and the bar's two buttons become:

```tsx
      {bar && (
        <>
          <IconButton icon="expand" label="Show the text" className="soft-button" onClick={() => setHighlight(openFull)} />
          <IconButton icon="close" label="Close" shortcut="Esc" className="soft-button" onClick={close} />
        </>
      )}
```

- [ ] **Step 3: Their style.** In `app.css`'s "The reading view" block, replace

```css
.reading-status button { white-space: nowrap; }
.reading-status.problem { color: var(--problem); }
.reading-controls { display: flex; gap: 6px; align-items: center; margin-top: 10px; flex-wrap: wrap; }
/* Play is round, so a turning ring can sit around it while speech is on its way. */
.reading-controls .play { position: relative; width: 32px; height: 32px; padding: 0; border-radius: 50%; }
```

with

```css
.reading-status.problem { color: var(--problem); }
.reading-status .icon { flex: none; }
.reading-controls { display: flex; gap: 4px; align-items: center; margin-top: 10px; flex-wrap: wrap; }
.reading-controls .icon-button { width: 30px; height: 30px; }
/* Play is the round blue button, so a turning ring can sit around it while speech is on its way. */
.reading-controls .play { position: relative; width: 34px; height: 34px; margin: 0 2px; border-radius: 50%; background: var(--accent); color: #fff; }
.reading-controls .play:hover { background: color-mix(in srgb, var(--accent) 88%, #000); }
.reading-controls .play .icon { fill: currentColor; }
/* Speed and voice sit at the right. */
.reading-controls .speed { margin-left: auto; }
```

In "The floating panel" block, replace

```css
.panel-header { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: var(--text-soft); margin-bottom: 6px; cursor: grab; }
.panel-header span { flex: 1; }
.panel-header button { border: none; background: none; padding: 0 2px; font-size: 14px; }
.panel-notice { font-size: 14px; }
/* The panel as a bar: while the spoken word is highlighted in the app */
.panel-box.bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; cursor: grab; }
.panel-box .bar-button { border: none; background: none; padding: 0 2px; font-size: 14px; }
.panel-box .arrows { display: block; fill: none; stroke: currentColor; stroke-width: 2.5; stroke-linecap: square; }
.reading.compact { flex: 1; min-width: 0; }
.reading.compact .reading-controls { margin-top: 0; flex-wrap: nowrap; }
```

with

```css
.panel-header { display: flex; align-items: center; gap: 2px; font-size: 12px; color: var(--text-soft); margin-bottom: 6px; cursor: grab; }
/* The icon isn't a drag region of its own, so a drag that starts on it moves the panel too. */
.panel-source { flex: 1; display: flex; align-items: center; gap: 5px; min-width: 0; }
.panel-source .icon { width: 12px; height: 12px; pointer-events: none; }
.panel-header .icon-button, .panel-box .soft-button { width: 24px; height: 24px; color: var(--text-soft); }
.panel-header .icon-button .icon, .panel-box .soft-button .icon { width: 13px; height: 13px; }
/* The panel as a bar: while the spoken word is highlighted in the app */
.panel-box.bar { display: flex; align-items: center; gap: 4px; padding: 6px 8px; cursor: grab; }
.reading.compact { flex: 1; min-width: 0; }
.reading.compact .reading-controls { margin-top: 0; flex-wrap: nowrap; }
.reading.compact .reading-controls .play { width: 30px; height: 30px; }
```

(`.panel-notice` is replaced in Task 4.)

- [ ] **Step 4: Nothing else used what went.**

Run: `cd apps/desktop && grep -rn "Arrows\|bar-button\|\.arrows" src`
Expected: nothing.

- [ ] **Step 5: Tests and types.**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: 190 passed, `tsc ok`.

- [ ] **Step 6: Commit.**

```bash
git add apps/desktop/src/reading/ReadingView.tsx apps/desktop/src/panel/Panel.tsx apps/desktop/src/app.css
git commit -m "feat(desktop): the panel's controls are icons, play is the round blue button, and speed and voice are pills"
```

---

### Task 4: The panel's notice and problem

**Files:** Create `apps/desktop/src/panel/PanelMessage.tsx`, `apps/desktop/src/panel/PanelMessage.test.tsx`. Modify `apps/desktop/src/panel/Panel.tsx`, `apps/desktop/src/report/ReportButton.tsx`, `apps/desktop/src/app.css`.

- [ ] **Step 1: The failing tests.** Create `apps/desktop/src/panel/PanelMessage.test.tsx`:

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PanelNotice, PanelProblem } from "./PanelMessage";

describe("the panel's messages", () => {
  it("shows a notice with an icon", () => {
    const html = renderToStaticMarkup(<PanelNotice text="Nothing selected" />);
    expect(html).toContain('class="panel-notice"');
    expect(html).toContain("Nothing selected");
    expect(html).toContain('aria-hidden="true"');
  });

  it("shows a missing permission with a warning icon, Open Settings and the Report link", () => {
    const html = renderToStaticMarkup(
      <PanelProblem problem={{ kind: "permission", code: "accessibility", error: "Voisynk needs Accessibility.", problem: 4 }} />,
    );
    expect(html).toContain('class="panel-problem"');
    expect(html).toContain("Voisynk needs Accessibility.");
    expect(html).toContain('<button type="button" class="button plain">Open Settings</button>');
    expect(html).toContain('<button type="button" class="button link">Report</button>');
  });

  it("offers no Open Settings for a failure, and no Report without a problem to report", () => {
    const html = renderToStaticMarkup(<PanelProblem problem={{ kind: "failed", error: "Couldn't read the screen.", problem: null }} />);
    expect(html).toContain("Couldn&#x27;t read the screen.");
    expect(html).not.toContain("Open Settings");
    expect(html).not.toContain("Report");
  });
});
```

- [ ] **Step 2: Run them and see them fail.**

Run: `cd apps/desktop && npx vitest run src/panel/PanelMessage.test.tsx 2>&1 | tail -5`
Expected: FAIL, `Failed to resolve import "./PanelMessage"`.

- [ ] **Step 3: `ReportButton` takes a variant, and renders outside a window.** Replace `ReportButton.tsx`'s component (from its doc comment to the end) with:

```tsx
/** Report, beside a failure that shouldn't happen: opens the report window for its problem. Not shown without a
 * problem (a build without the Sentry key, or a failure whose cause is known), nor once its report is sent. A plain
 * button, or a link (the panel's problem). */
export function ReportButton({ problem, variant = "plain" }: { problem: number | null | undefined; variant?: "plain" | "link" }) {
  const sentYet = () => problem != null && sent.has(problem);
  // The same answer when there's no window (the tests' server rendering): nothing has been sent there.
  const done = useSyncExternalStore(watch, sentYet, sentYet);
  if (problem === null || problem === undefined || done) return null;
  return (
    <Button variant={variant} onClick={() => void commands.openReport(problem)}>
      Report
    </Button>
  );
}
```

and add the import `import { Button } from "../ui/Button";`.

- [ ] **Step 4: `PanelMessage`.** Create `apps/desktop/src/panel/PanelMessage.tsx`:

```tsx
import { ReportButton } from "../report/ReportButton";
import { commands, type HelperError } from "../tauri";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";

/** A short notice in the panel ("Nothing selected"), with an icon. */
export function PanelNotice({ text }: { text: string }) {
  return (
    <p className="panel-notice">
      <Icon name="info" />
      {text}
    </p>
  );
}

/** Why the macOS helper gave no text: a warning icon, the words, Open Settings for a missing permission, and Report. */
export function PanelProblem({ problem }: { problem: HelperError }) {
  return (
    <div className="panel-problem">
      <Icon name="warning" />
      <div>
        <p>{problem.error}</p>
        <div className="panel-problem-actions">
          {problem.kind === "permission" && (
            <Button onClick={() => void commands.openPermissionSettings(problem.code)}>Open Settings</Button>
          )}
          <ReportButton problem={problem.problem} variant="link" />
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: The panel uses them.** In `Panel.tsx`, add `import { PanelNotice, PanelProblem } from "./PanelMessage";`, remove the now unused `ReportButton` import, and replace

```tsx
      {notice && <p className="panel-notice">{notice}</p>}
      {problem && (
        <p className="panel-notice reading-status problem">
          {problem.error}
          {problem.kind === "permission" && (
            <button type="button" onClick={() => void commands.openPermissionSettings(problem.code)}>
              Open Settings
            </button>
          )}
          <ReportButton problem={problem.problem} />
        </p>
      )}
```

with

```tsx
      {notice && <PanelNotice text={notice} />}
      {problem && <PanelProblem problem={problem} />}
```

`commands` is still used by `Panel.tsx` (highlightEnd, logNote, highlightWord, fitPanel); keep its import.

- [ ] **Step 6: Their style.** In `app.css`'s "The floating panel" block, after the `.panel-header .icon-button .icon…` line, add:

```css
.panel-notice { display: flex; align-items: center; gap: 8px; margin: 0; padding: 4px 2px; font-size: 14px; }
.panel-notice .icon { color: var(--text-soft); }
.panel-problem { display: flex; align-items: flex-start; gap: 8px; padding: 2px 2px 0; font-size: 13px; }
.panel-problem > .icon { color: var(--problem); margin-top: 2px; }
.panel-problem p { margin: 0; line-height: 1.4; }
.panel-problem-actions { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
.panel-problem-actions:empty { display: none; }
```

- [ ] **Step 7: Tests and types.**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: 193 passed, `tsc ok`.

- [ ] **Step 8: Commit.**

```bash
git add apps/desktop/src/panel/PanelMessage.tsx apps/desktop/src/panel/PanelMessage.test.tsx apps/desktop/src/panel/Panel.tsx apps/desktop/src/report/ReportButton.tsx apps/desktop/src/app.css
git commit -m "feat(desktop): the panel's notice and problem have icons, and its Report is a link"
```

---

### Task 5: The picker's hint

**Files:** Create `apps/desktop/src/picker/PickerHint.tsx`, `apps/desktop/src/picker/PickerHint.test.tsx`. Modify `apps/desktop/src/picker/Picker.tsx`, `apps/desktop/src/app.css`.

- [ ] **Step 1: The failing test.** Create `apps/desktop/src/picker/PickerHint.test.tsx`:

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PickerHint } from "./PickerHint";

describe("the picker's hint", () => {
  it("says what to do with Esc as a key, and to keep the page still on a softer second line", () => {
    const html = renderToStaticMarkup(<PickerHint />);
    expect(html).toContain("Drag a box around the text to read");
    expect(html).toContain("<kbd>Esc</kbd> to cancel");
    expect(html).toMatch(/class="picker-hint-note">.*Keep the page still while it&#x27;s read: the highlight stops if it scrolls or moves/);
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(2); // one icon a line
  });
});
```

- [ ] **Step 2: Run it and see it fail.**

Run: `cd apps/desktop && npx vitest run src/picker/PickerHint.test.tsx 2>&1 | tail -5`
Expected: FAIL, `Failed to resolve import "./PickerHint"`.

- [ ] **Step 3: `PickerHint`.** Create `apps/desktop/src/picker/PickerHint.tsx`:

```tsx
import { Icon } from "../ui/Icon";

/** The picker's hint, below the menu bar: what to do, and (softer) that the highlight needs the page to stay still. */
export function PickerHint() {
  return (
    <div className="picker-hint">
      <p className="picker-hint-main">
        <Icon name="pick" />
        Drag a box around the text to read
        <span className="picker-hint-key">
          <kbd>Esc</kbd> to cancel
        </span>
      </p>
      <p className="picker-hint-note">
        <Icon name="still" />
        Keep the page still while it's read: the highlight stops if it scrolls or moves
      </p>
    </div>
  );
}
```

- [ ] **Step 4: The picker uses it.** In `Picker.tsx`, add `import { PickerHint } from "./PickerHint";` and replace

```tsx
      <div className="picker-hint">
        Drag a box around the text to read · Esc to cancel
        <br />
        Keep the page still while it's read: the highlight stops if it scrolls or moves
      </div>
```

with

```tsx
      <PickerHint />
```

- [ ] **Step 5: Its style.** In `app.css`, the picker block becomes:

```css
/* The picker overlay */
body.picker { background: transparent; }
.picker-surface { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.25); cursor: crosshair; }
/* Below the menu bar: the picker covers the whole screen, and on a Mac with a notch the menu bar's middle is the notch.
   Dark in light and dark mode alike: it sits over whatever is on the screen. */
.picker-hint { position: fixed; top: 64px; left: 50%; transform: translateX(-50%); background: rgba(30, 30, 32, 0.84); color: #fff; padding: 7px 14px; border-radius: 12px; white-space: nowrap; pointer-events: none; }
.picker-hint p { display: flex; align-items: center; gap: 7px; margin: 0; }
.picker-hint-main { font-size: 13px; }
.picker-hint-key { margin-left: 6px; }
.picker-hint kbd { font: inherit; font-size: 11px; background: rgba(255, 255, 255, 0.18); border-radius: 4px; padding: 0 5px; }
.picker-hint .picker-hint-note { font-size: 11.5px; color: rgba(255, 255, 255, 0.72); margin-top: 4px; padding-top: 4px; border-top: 1px solid rgba(255, 255, 255, 0.14); }
.picker-hint-note .icon { width: 11px; height: 11px; }
.picker-box { position: fixed; border: 2px solid #007aff; border-radius: 4px; background: rgba(0, 122, 255, 0.08); pointer-events: none; }
```

- [ ] **Step 6: Tests and types.**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: 194 passed, `tsc ok`.

- [ ] **Step 7: Commit.**

```bash
git add apps/desktop/src/picker/PickerHint.tsx apps/desktop/src/picker/PickerHint.test.tsx apps/desktop/src/picker/Picker.tsx apps/desktop/src/app.css
git commit -m "feat(desktop): the picker's hint in two lines with icons and an Esc key, and a system-blue box"
```

---

### Task 6: The last of the old style

**Files:** Modify `apps/desktop/src/reading/EngineActions.tsx`, `apps/desktop/src/app.css`. Create `apps/desktop/src/report/ReportButton.test.tsx`.

- [ ] **Step 1: The failing test.** Create `apps/desktop/src/report/ReportButton.test.tsx`:

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EngineActions } from "../reading/EngineActions";
import { ReportButton } from "./ReportButton";

describe("Report and the engine's buttons", () => {
  it("are the shared plain buttons", () => {
    expect(renderToStaticMarkup(<ReportButton problem={2} />)).toBe('<button type="button" class="button plain">Report</button>');
    const html = renderToStaticMarkup(<EngineActions actions={["restart", "log", "report"]} problem={2} />);
    expect(html).toBe(
      '<button type="button" class="button plain">Restart engine</button>' +
        '<button type="button" class="button plain">Show log</button>' +
        '<button type="button" class="button plain">Report</button>',
    );
  });

  it("shows no Report without a problem", () => {
    expect(renderToStaticMarkup(<ReportButton problem={null} />)).toBe("");
  });
});
```

- [ ] **Step 2: Run it and see it fail.**

Run: `cd apps/desktop && npx vitest run src/report/ReportButton.test.tsx 2>&1 | tail -8`
Expected: FAIL in the first test: the engine buttons render as `<button type="button">Restart engine</button>`.

- [ ] **Step 3: `EngineActions` uses `Button`.** In `EngineActions.tsx`, add `import { Button } from "../ui/Button";` and replace

```tsx
          <button key={action} type="button" onClick={() => void BUTTONS[action].run()}>
            {BUTTONS[action].label}
          </button>
```

with

```tsx
          <Button key={action} onClick={() => void BUTTONS[action].run()}>
            {BUTTONS[action].label}
          </Button>
```

- [ ] **Step 4: Run it.**

Run: `cd apps/desktop && npx vitest run src/report/ReportButton.test.tsx 2>&1 | grep "Tests "`
Expected: 2 passed.

- [ ] **Step 5: The old names and stopgaps go.** In `app.css`:

  1. Delete the alias lines

```css
  /* Today's names, until phase 2 moves every window over: the old windows get the new colours, not the new layout. */
  --bg-soft: var(--group);
  --border: var(--button-line);
```

  2. Replace

```css
button { background: var(--bg-soft); border: 1px solid var(--border); border-radius: 6px; padding: 3px 9px; cursor: pointer; }
select { background: var(--bg-soft); border: 1px solid var(--border); border-radius: 6px; padding: 2px 6px; }
```

  with

```css
/* Every button is one of the shared parts (.button, .icon-button) or has its own class: none is left to the browser. */
button { cursor: pointer; }
select { background: var(--button); border: 1px solid var(--button-line); border-radius: 6px; padding: 2px 6px; }
/* A button beside small red text, or in setup's voice strip, is small too. */
.problem-line .button, .problem-text .button, .setup-problem .button, .reading-status .button, .voice-strip .button { font-size: 12px; padding: 1px 8px; }
```

  3. Delete the stopgap

```css
/* The reading windows' buttons (engine actions, Report) inside Settings' rows, as the shared plain button until phase 2b moves them over. */
.tab-panel .row-control button:not([class]), .tab-panel .row-label button:not([class]) { background: var(--button); border: 1px solid var(--button-line); border-radius: 6px; padding: 3px 12px; font-size: 13px; }
```

  4. Delete

```css
.voice-strip button { font-size: 12px; padding: 1px 8px; background: var(--button); border: 1px solid var(--button-line); }
```

- [ ] **Step 6: Nothing old is left.**

```bash
cd apps/desktop
grep -rn "bg-soft\|var(--border)\|settings-row\|settings-soft" src
grep -rn "<button" src --include="*.tsx" | grep -v "className=" | grep -v "\.test\."
```

Expected: the first prints nothing. The second prints only buttons whose `className` is on a following line: `ui/IconButton.tsx`, `ui/TabBar.tsx`, `ui/PanelPositionPicker.tsx`, `settings/ModelMenu.tsx` and `settings/ShortcutFields.tsx`. Open each line it prints and check the `className` is there. Any other file is a button left to the browser's look: give it `Button` or `IconButton`.

- [ ] **Step 7: Every suite.**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: 196 passed, `tsc ok`.

- [ ] **Step 8: Commit.**

```bash
git add apps/desktop/src/reading/EngineActions.tsx apps/desktop/src/report/ReportButton.test.tsx apps/desktop/src/app.css
git commit -m "refactor(desktop): the last of the old style goes: Report and the engine's buttons are shared buttons"
```

---

### Task 7: Every suite, the check on the user's Mac, and the decision log

**Files:** Modify `TECHNICAL_DECISION.md`, `docs/superpowers/specs/2026-11-17-ui-pass-design.md` (status line).

- [ ] **Step 1: Every suite.**

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass-2b
(cd core && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
(cd interfaces/browser && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result")
(cd apps/desktop/src-tauri && cargo clippy --all-targets 2>&1 | grep -c "^warning"; cargo build 2>&1 | grep -c "^warning")
(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)
```

Expected: core 359, desktop 196 and `tsc ok`, browser 19, Rust 209, clippy and build `0` and `0`, Swift 145.

- [ ] **Step 2: The user's check on the Mac.** Quit any installed Voisynk and any other `tauri dev` (port 1420), then `cd apps/desktop && npx tauri dev` from this worktree.

1. **The blur:** read some text over a light app, then over a dark one. The app behind shows through, blurred; the corners are round; there's no untinted strip under the box as it grows and shrinks; the blur stays while you click in the other app.
2. **The controls:** previous, play, next and stop are line icons; play is the round blue button, with the turning ring while speech is on its way. Hover shows a soft square behind each. The tooltips say "Previous sentence (←)", "Play (Space)", and so on.
3. **The pills:** speed and voice are rounded, on the right; each opens the Mac's own menu, and changing them works.
4. **The header:** an icon before "From …", shrink and close as icons; dragging by the header (and by its icon) moves the panel.
5. **The bar** (a reading in an app that takes the highlight, like Safari): previous, play, next, the pills, then expand and close, all as icons; it drags from anywhere but its controls.
6. **The notice:** press ⌥Space with nothing selected: "Nothing selected" with an info icon, gone after 2 s.
7. **A problem:** turn Accessibility off for the app running `tauri dev`, press ⌥Space on text: a warning icon, the words, Open Settings as a button and Report as a link (Report shows only in a build that can report). Turn it back on.
8. **The picker:** ⌃⌥P (or Pick from screen in the menu): the screen dims a little; the hint is one dark rounded box with an icon on each line, Esc as a key cap, and the second line smaller and softer; the box you drag is system blue with round corners.
9. **The other windows:** Settings' Voice tab (Restart engine, Show log), setup's voice strip and Report in a problem line look the same as before, as plain buttons.
10. **Light and dark:** the panel and the picker in both.

Then say what each step showed.

- [ ] **Step 3: The decision log** (append to `TECHNICAL_DECISION.md`, after §35). Fill in **Checked on the user's Mac** and **Found while checking** from Step 2.

```markdown

# 36. The UI pass, phase 2b: the frosted panel, the picker's hint, and the last of the old style (2026-11-23)

Spec: `docs/superpowers/specs/2026-11-17-ui-pass-design.md` §7, §9, §12; plan: `docs/superpowers/plans/2026-11-23-ui-pass-phase-2b.md`. This finishes the UI pass.

- **The panel is solid, with rounded corners:** the frosted look was built and tried (the Popover, then the under-window blur), and taken out after the user's look on the Mac: its text was soft. macOS rounds the window's corners (`round_corners`) and the page stays solid. The window is exactly the box's size (it was 2 px taller).
- **The panel marks the word as the highlight in the app does** (`reading/marks.ts`): the Highlight settings' style and colour, and the band only when it's on.
- **The voice is an icon** whose menu is the voice select, in the bar too.
- **Smaller** (the user's choice after seeing it): the bar is as wide as its controls and speed (about 240 pt; the voice is chosen in the full panel), the full panel 360 × at most 360 with 15 pt text; the window changes width too, keeping its right edge in a right corner.
- **The panel's controls are icons** (shared `IconButton`, named by its label, with its key in the tooltip); play is the round blue button with the turning ring; speed and voice are pills (shared `Pill`, still native selects). The header has an icon before "From …"; the notice an info icon; a problem a warning icon, Open Settings, and Report as a link. A red status line has the warning icon too.
- **The picker's hint** is one dark box with an icon on each line, Esc as a key cap, and the "keep the page still" note smaller and softer; the screen dims a little more and the box is system blue with round corners.
- **The last of the old style goes:** Report and the engine buttons are the shared `Button` everywhere, so `--bg-soft`, `--border`, the browser's default button look and the Settings stopgap are gone.
- **Checked on the user's Mac** through `tauri dev`: (from the plan's Task 7 Step 2)
- **Found while checking:** (from Task 7 Step 2)

**Still open:**
- The Voice tab's "Clear cache" and "Runs on: CPU / Apple GPU" are technical words on screen: to word plainly, or keep.
- Rough edges, next batch: "Next to the text" covering the text.
- The new logo, and the icon moving while reading.
- From earlier sections: text in two columns; the installed engine's slower first piece on the Apple GPU; `npm run release` doesn't check for the Sentry key; native crash stacks; the Developer ID and notarization; the clean-Mac test; Intel, Windows and Linux; the GitHub token before the first real release.
```

- [ ] **Step 4: The spec's status.** In `docs/superpowers/specs/2026-11-17-ui-pass-design.md`, line 3 becomes:

```markdown
> Status: Built. Phase 1 (decision log §34), phase 2a (plan `docs/superpowers/plans/2026-11-20-ui-pass-phase-2a.md`, §35) and phase 2b (plan `docs/superpowers/plans/2026-11-23-ui-pass-phase-2b.md`, §36).
```

- [ ] **Step 5: Commit.**

```bash
git add TECHNICAL_DECISION.md docs/superpowers/specs/2026-11-17-ui-pass-design.md
git commit -m "docs: decision log §36, the UI pass's phase 2b, with what the Mac check found"
```
