# The UI Pass, Phase 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One Native Mac look (named colours and a few shared React parts), the Welcome window turned into a four-step guided setup that shows until it's finished, a coloured dot on the menu bar icon with a line at the top of its menu, and the Report window in the new look.

**Architecture:** New colour names in `app.css` and small presentational parts in `src/ui/` (Lucide icons through one `Icon`). Setup's decisions (which buttons, what the voice strip says, which picture an arrow key moves to) are pure functions in `welcome/steps.ts` and `ui/positions.ts`, tested with Vitest; the step components only draw them. Rust gets a `setup` key beside `settings` in the settings file (`settings::setup_at_launch`, pure and tested), a `finish_setup` command (setup hears a reading start from the panel's existing `reading-started` event), a pure `tray_status.rs` (engine + update + Accessibility → dot and top line, tested), and a macOS-only `menu_dot.rs` that draws the dot as a Core Animation layer on the status item's button.

**Tech Stack:** React 19 + TypeScript (Vitest, `react-dom/server` for markup tests), `lucide-react` (ISC), Rust (Tauri 2.12, tray-icon 0.25; `objc2` 0.6 and its AppKit, Foundation, QuartzCore and CoreFoundation crates at 0.3, which the app already builds through Tauri).

**Spec:** `docs/superpowers/specs/2026-11-17-ui-pass-design.md` (phase 1: sections 1–4). Mockups beside it in `2026-11-17-ui-pass/`.

**Commits:** no Co-Authored-By or any other attribution line. Stage files by name, never `git add -A` or `git add .` (the worktree's `adapters/speech/kokoro/.venv` is a link that must not be committed).

**Working directory:** `/Users/usmansalami/projects/voisynk/.worktrees/ui-pass` (branch `feature/ui-pass`). Paths below are relative to it.

---

## Changes from the spec

Each is the smallest change that keeps the spec's intent, found while planning.

1. **Rough-edges merged before this plan was written** (PR #21). `feature/ui-pass` is rebased on `main` (`0ffbed9`). Phase 1 still uses nothing from it; phase 2 gets its own plan once phase 1 merges.
2. **"Waiting for the internet…" can't be clicked**, like the setting-up lines, because there's nothing to do: setup carries on by itself. When Accessibility isn't allowed *and* the Mac is offline (both orange), the Accessibility line shows, because only that one needs the person.
3. **A failed engine shares the stopped engine's line**, "The voice stopped. Restart" (clicking restarts it), since a restart is what both need first. A failed *setup* keeps "Setup failed. Open Settings…".
4. **The old colour names are aliases with the new values**, so the panel and Settings get the new colours (not the new layout) in phase 1. `--border` aliases `--button-line` (0.14), not `--line` (0.08), so the old buttons keep a visible edge on the grey background.
5. **`PanelPositionPicker` lives in `src/ui/`** with its pure helpers (`ui/positions.ts`): Settings uses it in phase 2, and phase 1 doesn't touch `settings/`.
6. **Markup tests use `react-dom/server`'s `renderToStaticMarkup`.** No DOM testing library is added. Behaviour lives in pure functions that are tested directly.
7. **A successful read of a selection marks Accessibility as allowed,** so an orange dot from a missing permission goes away as soon as the shortcut works, without opening a window.
8. **`finish_setup` has no unit test:** it only writes the store. Mac checks 4 and 6 cover it.
9. **No new `reading-started` event from Rust** (found in review of Task 2): the panel already emits `reading-started` with its label to every window (`useReading.ts`), and a Rust event of that name with no payload reached the panel's own listener, which paused the reading. Setup listens for the existing one, with payload `"panel"`. Task 2's `set_playing` change was reverted.
10. **Darker green and orange in light mode** (found in review of Task 1): `--ok` `#1e7b34` and `--warn` `#c93400`, so "Allowed" and "Voice ready" reach at least 4.5:1 on white and on `--bg` (about 5.3 and 4.9). The spec's `#28a745` and `#c77700` were about 3:1.
11. **Accessibility counts for the dot only once setup is finished** (the user's choice, from the final review): otherwise a first launch, where it isn't allowed yet, showed orange for the whole download instead of the blue progress. `tray_status` takes `setup_finished`; `TrayInputs` holds it (set at launch from the setup key, and by `finish_setup`). Also from the final review: the blue dot no longer restarts its breathing at each progress change; Try it says so when the voice isn't working.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `apps/desktop/package.json`, `package-lock.json` | Adds `lucide-react`. |
| `apps/desktop/src/app.css` | New colour names (light and dark), the old names as aliases; styles for the shared parts, setup, the position pictures and the Report window. |
| `apps/desktop/src/ui/Icon.tsx` | The only import of Lucide: a named set of icons, hidden from screen readers. |
| `apps/desktop/src/ui/Group.tsx` | `Group` (the rounded box) and `Row` (label, optional second line, control). |
| `apps/desktop/src/ui/Button.tsx` | A real `<button type="button">`, `variant` primary, plain or link. |
| `apps/desktop/src/ui/Status.tsx` | An icon with words (`ok`, `warn`, `problem`). |
| `apps/desktop/src/ui/Keys.tsx` | A shortcut as key caps, and `keyCaps` (pure). |
| `apps/desktop/src/ui/Progress.tsx` | A thin bar, with a value or turning. |
| `apps/desktop/src/ui/positions.ts` | The five panel positions, `shown` (pointer → text) and `moved` (arrow keys). Pure. |
| `apps/desktop/src/ui/PanelPositionPicker.tsx` | The five pictures as a radio group. |
| `apps/desktop/src/ui/ui.test.tsx`, `positions.test.ts` | Tests for the above. |
| `apps/desktop/src/permissions/PermissionRows.tsx` | Accessibility and Screen Recording as rows, rechecked when the window gets focus. |
| `apps/desktop/src/welcome/steps.ts`, `steps.test.ts` | The steps, the footer's buttons, "Step 2 of 4", and what the voice strip says. Pure. |
| `apps/desktop/src/welcome/useSetup.ts` | The setup window's live state: engine status, settings, problems, readings started. |
| `apps/desktop/src/welcome/VoiceStrip.tsx` | The voice strip in the footer. |
| `apps/desktop/src/welcome/WelcomeStep.tsx`, `PermissionsStep.tsx`, `PanelStep.tsx`, `TryStep.tsx` | One component per step. |
| `apps/desktop/src/welcome/Setup.tsx` | Which step shows, the footer, Finish/Done. Replaces `Welcome.tsx`, which is deleted. |
| `apps/desktop/src/welcome/main.tsx`, `apps/desktop/welcome.html` | Render `Setup`; the body's class. |
| `apps/desktop/src/tauri.ts` | `commands.finishSetup`. |
| `apps/desktop/src/report/ReportWindow.tsx` | The new look; same behaviour. |
| `apps/desktop/src-tauri/src/settings.rs` | `SETUP_KEY`, `setup_at_launch` (pure) and its tests. |
| `apps/desktop/src-tauri/src/tray_status.rs` | Engine + update + Accessibility → dot and top line. Pure and tested. |
| `apps/desktop/src-tauri/src/menu_dot.rs` | Draws the dot on the status item's button (macOS), and breathes it unless Reduce Motion is on. |
| `apps/desktop/src-tauri/src/lib.rs` | `setup_shows` at launch, `finish_setup`, the menu's top line, tooltip and dot, and permissions feeding the dot. |
| `apps/desktop/src-tauri/src/engine.rs` | `menu_label` and its test removed (replaced by `tray_status`). |
| `apps/desktop/src-tauri/build.rs`, `capabilities/welcome.json` | `finish_setup` declared; the welcome window may call `finish_setup` and `update_settings`. |
| `apps/desktop/src-tauri/Cargo.toml` | `objc2`, `objc2-foundation`, `objc2-quartz-core`, `objc2-core-foundation` for the dot (macOS only). |
| `TECHNICAL_DECISION.md`, the spec | The decision log §34; the spec's status. |

---

### Task 0: The worktree

- [ ] **Step 1: Check the worktree and build the helper** (rough-edges changed the Swift helper, so it must be rebuilt after the rebase)

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
git status                                         # On branch feature/ui-pass … nothing to commit, working tree clean
git log --oneline -2                               # the spec commit on top of 0ffbed9 (Merge pull request #21 …)
ls -l adapters/speech/kokoro/.venv                 # -> /Users/usmansalami/projects/voisynk/adapters/speech/kokoro/.venv
(cd adapters/macos && swift build -c release 2>&1 | tail -1)
ls node_modules > /dev/null 2>&1 || npm install
```

- [ ] **Step 2: Record the starting counts** (later tasks compare against them)

```bash
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result")
```

Write the two numbers down: *desktop D₀* and *Rust R₀*. The first `cargo test` in this worktree compiles everything, which takes a few minutes.

---

### Task 1: The shared style and parts

**Files:**
- Modify: `apps/desktop/package.json` (via npm), `package-lock.json`, `apps/desktop/src/app.css:1-31`
- Create: `apps/desktop/src/ui/Icon.tsx`, `Group.tsx`, `Button.tsx`, `Status.tsx`, `Keys.tsx`, `Progress.tsx`
- Test: `apps/desktop/src/ui/ui.test.tsx`

- [ ] **Step 1: Add Lucide**

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
npm install lucide-react@1.76.0 -w @voisynk/desktop
grep lucide apps/desktop/package.json            # "lucide-react": "^1.76.0"
```

- [ ] **Step 2: Write the failing tests**

Create `apps/desktop/src/ui/ui.test.tsx`:

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button } from "./Button";
import { Group, Row } from "./Group";
import { Icon } from "./Icon";
import { keyCaps, Keys } from "./Keys";
import { Progress } from "./Progress";
import { Status } from "./Status";

describe("the shared parts", () => {
  it("hides icons from screen readers", () => {
    const html = renderToStaticMarkup(<Icon name="ok" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('class="icon');
  });

  it("says a status in words, never by colour alone", () => {
    const html = renderToStaticMarkup(<Status tone="ok">Allowed</Status>);
    expect(html).toContain("Allowed");
    expect(html).toContain('class="status ok"');
    expect(html).toContain('aria-hidden="true"');
  });

  it("makes real buttons that don't submit", () => {
    expect(renderToStaticMarkup(<Button variant="primary">Continue</Button>)).toBe(
      '<button type="button" class="button primary">Continue</button>',
    );
    expect(renderToStaticMarkup(<Button>Back</Button>)).toContain('class="button plain"');
  });

  it("puts a row's second line under its label", () => {
    const html = renderToStaticMarkup(
      <Group>
        <Row label="Accessibility" detail="To read the text you select">
          <span>x</span>
        </Row>
      </Group>,
    );
    expect(html).toContain('<div class="group">');
    expect(html).toContain("<small>To read the text you select</small>");
    expect(html).toContain('<div class="row-control"><span>x</span></div>');
  });

  it("splits a shortcut into its key caps", () => {
    expect(keyCaps("⌥⇧Space")).toEqual(["⌥", "⇧", "Space"]);
    expect(keyCaps("⌃⌥R")).toEqual(["⌃", "⌥", "R"]);
    expect(keyCaps("F5")).toEqual(["F5"]);
    expect(renderToStaticMarkup(<Keys accelerator="Alt+Space" />)).toBe('<span class="keys"><kbd>⌥</kbd><kbd>Space</kbd></span>');
  });

  it("shows progress with a value, or turning without one", () => {
    const known = renderToStaticMarkup(<Progress label="Download" value={50} max={200} valueText="50 of 200 MB" />);
    expect(known).toContain('role="progressbar"');
    expect(known).toContain('aria-valuenow="50"');
    expect(known).toContain('aria-valuetext="50 of 200 MB"');
    expect(known).toContain("width:25%");
    const turning = renderToStaticMarkup(<Progress label="Setting up" />);
    expect(turning).toContain('class="progress turning"');
    expect(turning).not.toContain("aria-valuenow");
  });
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `cd apps/desktop && npx vitest run src/ui 2>&1 | tail -5`
Expected: FAIL, because `./Button` (and the others) can't be resolved.

- [ ] **Step 4: Write the parts**

`apps/desktop/src/ui/Icon.tsx`:

```tsx
// The only place Lucide's icons are imported: each by name, so only these are bundled.
import {
  AudioLines,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Lock,
  ScanText,
  ShieldCheck,
  TextCursorInput,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";

const ICONS = {
  alert: CircleAlert,
  chevron: ChevronRight,
  lock: Lock,
  ok: CircleCheck,
  pick: ScanText,
  private: ShieldCheck,
  select: TextCursorInput,
  voice: AudioLines,
  warning: TriangleAlert,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

/** An icon, sized by the text around it (1em) and coloured by CSS; screen readers skip it, so it's never the only sign. */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  const Shape = ICONS[name];
  return <Shape className={className ? `icon ${className}` : "icon"} aria-hidden="true" focusable="false" />;
}
```

If `npx tsc --noEmit -p .` later says one of these names isn't exported by this Lucide version, pick the nearest icon of that name on lucide.dev and keep the key (`ok`, `alert`, …) the same.

`apps/desktop/src/ui/Group.tsx`:

```tsx
import type { ReactNode } from "react";

/** The rounded white box that holds rows, as in System Settings. */
export function Group({ children }: { children: ReactNode }) {
  return <div className="group">{children}</div>;
}

/** A row in a Group: the label on the left (with an optional second line under it), a control on the right. */
export function Row({ label, detail, children }: { label: ReactNode; detail?: ReactNode; children?: ReactNode }) {
  return (
    <div className="row">
      <div className="row-label">
        <span>{label}</span>
        {detail && <small>{detail}</small>}
      </div>
      {children && <div className="row-control">{children}</div>}
    </div>
  );
}
```

`apps/desktop/src/ui/Button.tsx`:

```tsx
import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "plain" | "link";

/** A button: the blue main one, a plain one, or one that looks like a link. Never a submit button. */
export function Button({ variant = "plain", className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" {...rest} className={className ? `button ${variant} ${className}` : `button ${variant}`} />;
}
```

`apps/desktop/src/ui/Status.tsx`:

```tsx
import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export type Tone = "ok" | "warn" | "problem";

const ICON: Record<Tone, IconName> = { ok: "ok", warn: "alert", problem: "alert" };

/** An icon and words together ("Allowed", "Voice ready"), so colour is never the only sign. */
export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`status ${tone}`}>
      <Icon name={ICON[tone]} />
      {children}
    </span>
  );
}
```

`apps/desktop/src/ui/Keys.tsx`:

```tsx
import { shortcutLabel } from "../settings/accelerator";

const MODIFIERS = "⌃⌥⇧⌘";

/** The key caps of a shortcut's label from shortcutLabel: each modifier symbol, then the key ("⌥⇧Space" → ⌥ ⇧ Space). */
export function keyCaps(label: string): string[] {
  const chars = [...label];
  let i = 0;
  while (i < chars.length && MODIFIERS.includes(chars[i])) i++;
  const key = chars.slice(i).join("");
  return [...chars.slice(0, i), ...(key ? [key] : [])];
}

/** A shortcut (an accelerator such as "Alt+Space") as key caps. */
export function Keys({ accelerator }: { accelerator: string }) {
  return (
    <span className="keys">
      {keyCaps(shortcutLabel(accelerator)).map((cap, i) => (
        <kbd key={i}>{cap}</kbd>
      ))}
    </span>
  );
}
```

`apps/desktop/src/ui/Progress.tsx`:

```tsx
/** A thin bar: `value` of `max` when they're known, else turning. `valueText` is what a screen reader says for it. */
export function Progress({ label, value, max, valueText }: { label: string; value?: number; max?: number; valueText?: string }) {
  const known = value !== undefined && max !== undefined && max > 0;
  return (
    <div
      className={known ? "progress" : "progress turning"}
      role="progressbar"
      aria-label={label}
      aria-valuemin={known ? 0 : undefined}
      aria-valuemax={known ? max : undefined}
      aria-valuenow={known ? value : undefined}
      aria-valuetext={valueText}
    >
      <span style={known ? { width: `${Math.min(100, (value / max) * 100)}%` } : undefined} />
    </div>
  );
}
```

- [ ] **Step 5: Run the tests to see them pass**

Run: `cd apps/desktop && npx vitest run src/ui 2>&1 | grep -E "Tests |FAIL"`
Expected: `Tests  6 passed (6)`.

- [ ] **Step 6: The colour names and the parts' styles**

In `apps/desktop/src/app.css`, replace lines 1–26 (the `:root` block and its dark `@media` block) with:

```css
/* The look (spec §1): named values, light and dark. The spoken word stays yellow in both: it matches the highlight
   drawn over the word in other apps. */
:root {
  --bg: #f5f5f7;
  --group: #ffffff;
  --line: rgba(0, 0, 0, 0.08);
  --text: #1d1d1f;
  --text-soft: #6e6e73;
  --accent: #007aff;
  --ok: #28a745;
  --warn: #c77700;
  --problem: #d70015;
  --button: #ffffff;
  --button-line: rgba(0, 0, 0, 0.14);
  --word: #ffe066;
  --word-text: #1d1d1f;
  --sentence: rgba(0, 122, 255, 0.08);
  /* Today's names, until phase 2 moves every window over: the old windows get the new colours, not the new layout. */
  --bg-soft: var(--group);
  --border: var(--button-line);
  color-scheme: light dark;
  font-family: -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #1e1e20;
    --group: #2a2a2d;
    --line: rgba(255, 255, 255, 0.08);
    --text: #f5f5f7;
    --text-soft: #98989d;
    --accent: #0a84ff;
    --ok: #32d74b;
    --warn: #ffb340;
    --problem: #ff6961;
    --button: #3a3a3d;
    --button-line: rgba(255, 255, 255, 0.1);
    --sentence: rgba(10, 132, 255, 0.14);
  }
}
```

Then, directly after the line `select { background: var(--bg-soft); … }` (the old line 31), add:

```css

/* The shared parts (src/ui) */
.icon { width: 1em; height: 1em; flex: none; vertical-align: -0.125em; }
.soft { color: var(--text-soft); }
.group { background: var(--group); border: 1px solid var(--line); border-radius: 9px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 12px; min-height: 42px; }
.row + .row { border-top: 1px solid var(--line); }
.row-label { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.row-label small { color: var(--text-soft); font-size: 12px; }
.row-control { display: flex; align-items: center; gap: 8px; flex: none; }
.button { border-radius: 6px; padding: 3px 12px; font-size: 13px; white-space: nowrap; }
.button.plain { background: var(--button); border: 1px solid var(--button-line); }
.button.primary { background: var(--accent); border: 1px solid transparent; color: #fff; }
.button.link { background: none; border: none; padding: 0; color: var(--accent); }
.button:focus-visible { outline: 3px solid color-mix(in srgb, var(--accent) 45%, transparent); outline-offset: 1px; }
.status { display: inline-flex; align-items: center; gap: 5px; }
.status.ok { color: var(--ok); }
.status.warn { color: var(--warn); }
.status.problem { color: var(--problem); }
.keys { display: inline-flex; gap: 3px; vertical-align: 1px; }
.keys kbd { font: inherit; font-size: 12px; background: var(--button); border: 1px solid var(--button-line); border-bottom-width: 2px; border-radius: 4px; padding: 0 6px; }
.progress { height: 4px; background: var(--line); border-radius: 2px; overflow: hidden; }
.progress span { display: block; height: 100%; background: var(--accent); border-radius: 2px; }
.progress.turning span { width: 30%; animation: slide 1.4s ease-in-out infinite; }
@keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
@media (prefers-reduced-motion: reduce) {
  .progress.turning span { animation: none; width: 100%; opacity: 0.4; }
}
```

- [ ] **Step 7: Typecheck, every desktop test, commit**

```bash
cd apps/desktop && npx tsc --noEmit -p . && echo tsc ok && npx vitest run 2>&1 | grep "Tests "
```

Expected: `tsc ok`, and Tests D₀ + 6 passed.

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
git add package-lock.json apps/desktop/package.json apps/desktop/src/app.css apps/desktop/src/ui/Icon.tsx apps/desktop/src/ui/Group.tsx apps/desktop/src/ui/Button.tsx apps/desktop/src/ui/Status.tsx apps/desktop/src/ui/Keys.tsx apps/desktop/src/ui/Progress.tsx apps/desktop/src/ui/ui.test.tsx
git commit -m "feat(desktop): one Mac look: named colours for light and dark, and small shared parts with Lucide icons"
```

---

### Task 2: Setup's key at launch, `finish_setup`, and `reading-started`

**Files:**
- Modify: `apps/desktop/src-tauri/src/settings.rs` (after `from_stored`, line ~143; tests at the end)
- Modify: `apps/desktop/src-tauri/src/lib.rs` (`set_playing` ~1143, after `save_settings` ~1158, `generate_handler!` ~1244, the launch ~1333, tests ~1449 and ~1524)
- Modify: `apps/desktop/src-tauri/build.rs`, `apps/desktop/src-tauri/capabilities/welcome.json`, `apps/desktop/src/tauri.ts`

- [ ] **Step 1: Write the failing test** (append inside `mod tests` in `settings.rs`)

```rust
    #[test]
    fn setup_shows_until_it_is_finished() {
        let started = serde_json::json!("started");
        let finished = serde_json::json!("finished");
        // A first launch: setup starts, and shows.
        assert_eq!(setup_at_launch(None, true), (true, Some("started")));
        // Someone who used Voisynk before setup existed: it counts as finished.
        assert_eq!(setup_at_launch(None, false), (false, Some("finished")));
        // Started and not finished: it shows again, whatever the voice is doing.
        assert_eq!(setup_at_launch(Some(&started), false), (true, None));
        assert_eq!(setup_at_launch(Some(&started), true), (true, None));
        // Finished: never again.
        assert_eq!(setup_at_launch(Some(&finished), true), (false, None));
        assert_eq!(setup_at_launch(Some(&finished), false), (false, None));
        // Not a word: as if it were missing.
        assert_eq!(setup_at_launch(Some(&serde_json::json!(3)), false), (false, Some("finished")));
    }
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd apps/desktop/src-tauri && cargo test --lib setup_shows 2>&1 | grep -E "^error" | head -3`
Expected: `error[E0425]: cannot find function \`setup_at_launch\``.

- [ ] **Step 3: Write `setup_at_launch`** (in `settings.rs`, right after `from_stored`)

```rust
/// Setup's key in the settings file, beside KEY: "started" from the first launch until Finish or Done, then "finished".
pub const SETUP_KEY: &str = "setup";

/// Whether setup shows at this launch, from the stored setup key and whether the voice was never installed
/// (`first_run`), and what to write to the key first (None: nothing). A missing key is written once: "started" on a
/// first launch; "finished" for someone who used Voisynk before setup existed.
pub fn setup_at_launch(stored: Option<&serde_json::Value>, first_run: bool) -> (bool, Option<&'static str>) {
    match stored.and_then(|value| value.as_str()) {
        Some("finished") => (false, None),
        Some(_) => (true, None),
        None if first_run => (true, Some("started")),
        None => (false, Some("finished")),
    }
}
```

Run: `cd apps/desktop/src-tauri && cargo test --lib setup_shows 2>&1 | grep "test result"`
Expected: `test result: ok. 1 passed`.

- [ ] **Step 4: Update the capability tests first** (in `lib.rs`'s `mod tests`)

In `each_window_may_call_only_the_commands_it_uses`, replace the `allowed(welcome)` expectation with:

```rust
        assert_eq!(
            allowed(welcome),
            [
                "engine_status",
                "finish_setup",
                "get_settings",
                "log_note",
                "log_problem",
                "open_permission_settings",
                "open_report",
                "permissions",
                "repair_engine",
                "restart_engine",
                "show_log",
                "update_settings"
            ]
        );
```

In `every_command_is_declared_in_build_rs`, change `assert_eq!(commands.len(), 24, …)` to `assert_eq!(commands.len(), 25, "found: {commands:?}");`.

Run: `cd apps/desktop/src-tauri && cargo test --lib each_window every_command 2>&1 | grep -E "panicked|test result"`
Expected: both fail (the welcome list differs; 24 commands found).

- [ ] **Step 5: The command, the launch and the event** (`lib.rs`)

After `save_settings` add:

```rust
/// Whether setup (the welcome window) shows at this launch: settings::setup_at_launch, writing the setup key the first
/// time. A settings file that can't be opened counts as no key, so a first launch still shows setup.
fn setup_shows(app: &AppHandle, first_run: bool) -> bool {
    let store = app.store(settings::FILE).ok();
    let stored = store.as_ref().and_then(|store| store.get(settings::SETUP_KEY));
    let (shows, write) = settings::setup_at_launch(stored.as_ref(), first_run);
    if let (Some(store), Some(value)) = (store, write) {
        store.set(settings::SETUP_KEY, value);
        let _ = store.save();
    }
    shows
}

/// Finish or Done in setup: it doesn't show at the next launch. If that can't be saved, it's logged, and setup shows
/// again next time.
#[tauri::command]
fn finish_setup(app: AppHandle) {
    match app.store(settings::FILE) {
        Ok(store) => {
            store.set(settings::SETUP_KEY, "finished");
            if let Err(err) = store.save() {
                log_detail(&app, &format!("Couldn't save that setup is finished: {err}"));
            }
        }
        Err(err) => log_detail(&app, &format!("Couldn't open the settings file to save that setup is finished: {err}")),
    }
}
```

Replace `set_playing` with:

```rust
/// The panel or the reader started or stopped reading aloud (an installed update waits for both to stop). The panel
/// starting tells setup's Try it step that a reading started.
#[tauri::command]
fn set_playing(app: AppHandle, window: WebviewWindow, playing: bool) {
    if playing && window.label() == "panel" {
        let _ = app.emit_to("welcome", "reading-started", ());
    }
    updates::set_playing(&app, window.label(), playing);
}
```

In `generate_handler![…]`, add `finish_setup,` after `set_playing,`.

In `run()`'s setup, replace:

```rust
            // The first launch: setup starts with the engine, and the Welcome window shows it and the permissions.
            if engine.first_run() {
                show_and_focus(&handle, "welcome");
            } else {
```

with:

```rust
            // Setup (the welcome window) shows at each launch until it's finished; the voice's setup starts with the
            // engine either way.
            if setup_shows(&handle, engine.first_run()) {
                show_and_focus(&handle, "welcome");
            } else {
```

- [ ] **Step 6: Declare it, allow it**

`build.rs`: add `"finish_setup",` after `"set_playing",` in `COMMANDS`.

`capabilities/welcome.json`: set `"description"` to `"The setup window: the voice's progress and controls, the permissions, where the panel shows, and finishing setup."`, and add `"allow-finish-setup"` and `"allow-update-settings"` to `"permissions"` (after `"allow-open-permission-settings"`).

`apps/desktop/src/tauri.ts`: in `commands`, after `setPlaying`, add:

```ts
  /** Setup was finished (Finish or Done): it doesn't show at the next launch. */
  finishSetup: () => invoke<void>("finish_setup"),
```

- [ ] **Step 7: Run every Rust test**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result"`
Expected: `ok`, R₀ + 1 passed.

- [ ] **Step 8: Commit**

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
git add apps/desktop/src-tauri/src/settings.rs apps/desktop/src-tauri/src/lib.rs apps/desktop/src-tauri/build.rs apps/desktop/src-tauri/capabilities/welcome.json apps/desktop/src/tauri.ts
git commit -m "feat(desktop): setup shows at each launch until it's finished, and hears when a reading starts"
```

---

### Task 3: Setup's decisions, and the panel positions

**Files:**
- Create: `apps/desktop/src/welcome/steps.ts`, `apps/desktop/src/welcome/steps.test.ts`, `apps/desktop/src/ui/positions.ts`, `apps/desktop/src/ui/positions.test.ts`

- [ ] **Step 1: Write the failing tests**

`apps/desktop/src/welcome/steps.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { footer, STEPS, stepCount, voiceStrip } from "./steps";

const environment = { state: "installing", step: "environment", done: 0, total: 0, update: false } as const;
const files = { state: "installing", step: "files", done: 312_400_000, total: 330_355_142, update: false } as const;
const ready = { state: "ready", url: "http://127.0.0.1:1" } as const;

describe("the steps", () => {
  it("are Welcome, Permissions, Panel and Try it", () => {
    expect(STEPS).toEqual(["welcome", "permissions", "panel", "try"]);
    expect(stepCount(1)).toBe("Step 2 of 4");
  });

  it("offer Back after the first, and Continue until the last", () => {
    expect(footer(0, { state: "starting" })).toEqual({ back: false, forward: "Continue" });
    expect(footer(1, { state: "starting" })).toEqual({ back: true, forward: "Continue" });
    expect(footer(2, ready)).toEqual({ back: true, forward: "Continue" });
  });

  it("end with Finish while the voice isn't ready, and Done once it is", () => {
    expect(footer(3, files)).toEqual({ back: true, forward: "Finish" });
    expect(footer(3, { state: "failed", error: "x" })).toEqual({ back: true, forward: "Finish" });
    expect(footer(3, ready)).toEqual({ back: true, forward: "Done" });
  });
});

describe("voiceStrip", () => {
  it("counts the download, with its bar", () => {
    expect(voiceStrip(files)).toEqual({ kind: "busy", line: "Downloading the voice", count: "312 of 330 MB", done: 312_400_000, total: 330_355_142 });
  });

  it("turns while there's nothing to count", () => {
    expect(voiceStrip(environment)).toEqual({ kind: "busy", line: "Installing the speech engine…", count: null, done: null, total: null });
    expect(voiceStrip({ state: "starting" })).toEqual({
      kind: "busy",
      line: "Starting the voice. The first time takes about a minute…",
      count: null,
      done: null,
      total: null,
    });
  });

  it("says the voice is ready", () => {
    expect(voiceStrip(ready)).toEqual({ kind: "ready", line: "Voice ready" });
  });

  it("warns while it waits for the internet, and says a problem as it is", () => {
    expect(voiceStrip({ state: "waitingForInternet", update: false })).toEqual({
      kind: "warn",
      line: "Voisynk needs the internet to set up the speech engine. It finishes by itself when you're online.",
    });
    expect(voiceStrip({ state: "installFailed", error: "Couldn't download the voice." })).toEqual({ kind: "problem", line: "Couldn't download the voice." });
    expect(voiceStrip({ state: "failed", error: "The engine quit." })).toEqual({ kind: "problem", line: "The engine quit." });
    expect(voiceStrip({ state: "stopped" })).toEqual({ kind: "problem", line: "The speech engine is stopped." });
  });
});
```

`apps/desktop/src/ui/positions.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { moved, POSITIONS, shown } from "./positions";

describe("the panel positions", () => {
  it("are next to the text, then the four corners", () => {
    expect(POSITIONS.map((p) => p.label)).toEqual(["Next to the text", "Top left", "Top right", "Bottom left", "Bottom right"]);
    expect(POSITIONS[0].detail).toBe("Just below what you selected");
  });

  it("show next to the pointer as next to the text", () => {
    expect(shown("pointer")).toBe("text");
    expect(shown("top-right")).toBe("top-right");
  });

  it("move with the arrow keys, round from the last to the first", () => {
    expect(moved("text", "ArrowRight")).toBe("top-left");
    expect(moved("text", "ArrowDown")).toBe("top-left");
    expect(moved("top-left", "ArrowLeft")).toBe("text");
    expect(moved("text", "ArrowUp")).toBe("bottom-right");
    expect(moved("bottom-right", "ArrowRight")).toBe("text");
  });

  it("leave other keys alone", () => {
    expect(moved("text", "Enter")).toBeNull();
    expect(moved("text", " ")).toBeNull();
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd apps/desktop && npx vitest run src/welcome src/ui/positions 2>&1 | tail -4`
Expected: FAIL, because `./steps` and `./positions` can't be resolved.

- [ ] **Step 3: Write them**

`apps/desktop/src/welcome/steps.ts`:

```ts
// Setup's decisions, apart from React: its steps, the footer's buttons, and what the voice strip says.
import { setupCount, welcomeLine } from "../reading/setup";
import type { EngineStatus } from "../tauri";

/** Phase 2 adds "shortcuts" before "try". */
export const STEPS = ["welcome", "permissions", "panel", "try"] as const;
export type StepId = (typeof STEPS)[number];

/** "Step 2 of 4", for step `index` (from 0). */
export function stepCount(index: number): string {
  return `Step ${index + 1} of ${STEPS.length}`;
}

/** The footer's buttons on step `index`: Back after the first; Continue until the last, which has Finish while the
 * voice isn't ready and Done once it is. Both finish setup. */
export function footer(index: number, engine: EngineStatus): { back: boolean; forward: "Continue" | "Finish" | "Done" } {
  const last = index === STEPS.length - 1;
  return { back: index > 0, forward: !last ? "Continue" : engine.state === "ready" ? "Done" : "Finish" };
}

/** The voice strip under every step: busy (with a count and a bar while downloading), ready, or a warning or problem
 * in the engine's own words (with the status line's actions, drawn by the strip). */
export type Strip =
  | { kind: "busy"; line: string; count: string | null; done: number | null; total: number | null }
  | { kind: "ready"; line: "Voice ready" }
  | { kind: "warn" | "problem"; line: string };

export function voiceStrip(engine: EngineStatus): Strip {
  switch (engine.state) {
    case "installing":
      return engine.step === "files"
        ? { kind: "busy", line: "Downloading the voice", count: setupCount(engine), done: engine.done, total: engine.total }
        : { kind: "busy", line: welcomeLine(engine, null), count: null, done: null, total: null };
    case "starting":
      return { kind: "busy", line: welcomeLine(engine, null), count: null, done: null, total: null };
    case "ready":
      return { kind: "ready", line: "Voice ready" };
    case "waitingForInternet":
      return { kind: "warn", line: welcomeLine(engine, null) };
    case "stopped":
    case "installFailed":
    case "failed":
      return { kind: "problem", line: welcomeLine(engine, null) };
  }
}
```

`apps/desktop/src/ui/positions.ts`:

```ts
// Where the panel shows, as setup's Panel step and (in phase 2) Settings offer it: next to the text, or a corner.
import type { PanelPosition } from "../tauri";

/** A position that's offered: "pointer" is going (phase 2) and isn't. */
export type Choice = Exclude<PanelPosition, "pointer">;

export const POSITIONS: { value: Choice; label: string; detail?: string }[] = [
  { value: "text", label: "Next to the text", detail: "Just below what you selected" },
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];

/** The picture selected for a saved position: next to the pointer shows as next to the text, where it's going. */
export function shown(position: PanelPosition): Choice {
  return position === "pointer" ? "text" : position;
}

/** The choice an arrow key moves to, as in any radio group (round from the last to the first); null for other keys. */
export function moved(current: Choice, key: string): Choice | null {
  const step = key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  if (step === 0) return null;
  const at = POSITIONS.findIndex((position) => position.value === current);
  return POSITIONS[(at + step + POSITIONS.length) % POSITIONS.length].value;
}
```

- [ ] **Step 4: Run them to see them pass, then commit**

Run: `cd apps/desktop && npx vitest run src/welcome src/ui/positions 2>&1 | grep "Tests "`
Expected: `Tests  11 passed (11)`.

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
git add apps/desktop/src/welcome/steps.ts apps/desktop/src/welcome/steps.test.ts apps/desktop/src/ui/positions.ts apps/desktop/src/ui/positions.test.ts
git commit -m "feat(desktop): setup's steps, buttons and voice strip, and the panel positions with arrow keys, as tested functions"
```

---

### Task 4: The position pictures and the permission rows

**Files:**
- Create: `apps/desktop/src/ui/PanelPositionPicker.tsx`, `apps/desktop/src/permissions/PermissionRows.tsx`
- Modify: `apps/desktop/src/ui/ui.test.tsx` (one test), `apps/desktop/src/app.css` (append)

- [ ] **Step 1: Write the failing test** (append to `ui.test.tsx`, with `import { PanelPositionPicker } from "./PanelPositionPicker";` at the top)

```tsx
describe("PanelPositionPicker", () => {
  it("is a radio group of five pictures, the chosen one checked and the only one in the tab order", () => {
    const html = renderToStaticMarkup(<PanelPositionPicker value="top-right" onChange={() => {}} />);
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/role="radio"/g)).toHaveLength(5);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-checked="true" tabindex="0" class="position on"[^>]*><span class="screen at-top-right"/);
    expect(html.match(/tabindex="-1"/g)).toHaveLength(4);
    expect(html).toContain("Just below what you selected");
  });
});
```

Run: `cd apps/desktop && npx vitest run src/ui/ui.test.tsx 2>&1 | tail -3`
Expected: FAIL, because `./PanelPositionPicker` can't be resolved.

- [ ] **Step 2: Write the picker**

`apps/desktop/src/ui/PanelPositionPicker.tsx`:

```tsx
import { useRef } from "react";
import { moved, POSITIONS, type Choice } from "./positions";

/** The five places the panel can show, each a tiny screen with the panel drawn where it would be. A radio group:
 * click one, or move with the arrow keys (which choose as they move, as radio buttons do). */
export function PanelPositionPicker({ value, onChange }: { value: Choice; onChange: (next: Choice) => void }) {
  const buttons = useRef(new Map<Choice, HTMLButtonElement>());
  return (
    <div className="positions" role="radiogroup" aria-label="Where the panel shows">
      {POSITIONS.map((position) => {
        const on = position.value === value;
        return (
          <button
            key={position.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            className={on ? "position on" : "position"}
            ref={(button) => {
              if (button) buttons.current.set(position.value, button);
              else buttons.current.delete(position.value);
            }}
            onClick={() => onChange(position.value)}
            onKeyDown={(event) => {
              const next = moved(position.value, event.key);
              if (!next) return;
              event.preventDefault();
              onChange(next);
              buttons.current.get(next)?.focus();
            }}
          >
            <span className={`screen at-${position.value}`} aria-hidden="true">
              <span className="menubar" />
              {position.value === "text" && (
                <>
                  <span className="text-line one" />
                  <span className="text-line two" />
                  <span className="text-line three" />
                </>
              )}
              <span className="mini-panel" />
            </span>
            <span className="position-name">{position.label}</span>
            {position.detail && <span className="position-detail">{position.detail}</span>}
          </button>
        );
      })}
    </div>
  );
}
```

Run: `cd apps/desktop && npx vitest run src/ui/ui.test.tsx 2>&1 | grep "Tests "`
Expected: `Tests  7 passed (7)`. If the `toMatch` fails only because React orders the attributes differently, print `html`, check that the checked button is the `top-right` one with `tabindex="0"` and `class="position on"`, and adjust that one regular expression to React's order.

- [ ] **Step 3: Write the permission rows**

`apps/desktop/src/permissions/PermissionRows.tsx`:

```tsx
import { useEffect, useState } from "react";
import { ReportButton } from "../report/ReportButton";
import { commands, message, problemOf, type Permissions } from "../tauri";
import { Button } from "../ui/Button";
import { Group, Row } from "../ui/Group";
import { Status } from "../ui/Status";

const PERMISSIONS: { code: string; label: string; detail: string; granted: (p: Permissions) => boolean }[] = [
  { code: "accessibility", label: "Accessibility", detail: "To read the text you select", granted: (p) => p.accessibility },
  { code: "screen-recording", label: "Screen Recording", detail: "To read text you pick on the screen", granted: (p) => p.screenRecording },
];

/** The two permissions as rows: "Allowed", or Open Settings (System Settings at its pane). Checked again whenever the
 * window gets focus, so coming back from System Settings shows the change. Setup uses it now, Settings in phase 2. */
export function PermissionRows() {
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [problemId, setProblemId] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    function refresh() {
      commands.permissions().then(
        (next) => {
          if (!live) return;
          setPermissions(next);
          setProblem(null);
        },
        (err) => {
          if (!live) return;
          setProblem(message(err));
          setProblemId(problemOf(err));
        },
      );
    }
    refresh();
    window.addEventListener("focus", refresh); // after allowing one in System Settings
    return () => {
      live = false;
      window.removeEventListener("focus", refresh);
    };
  }, []);

  return (
    <>
      <Group>
        {PERMISSIONS.map(({ code, label, detail, granted }) => {
          const allowed = permissions ? granted(permissions) : undefined;
          return (
            <Row key={code} label={label} detail={detail}>
              {allowed === undefined ? (
                <span className="soft">Checking…</span>
              ) : allowed ? (
                <Status tone="ok">Allowed</Status>
              ) : (
                <Button onClick={() => void commands.openPermissionSettings(code)}>Open Settings</Button>
              )}
            </Row>
          );
        })}
      </Group>
      {problem && (
        <p className="setup-problem" role="alert">
          {problem} <ReportButton problem={problemId} />
        </p>
      )}
    </>
  );
}
```

- [ ] **Step 4: The pictures' styles** (append to `app.css`)

```css

/* The panel positions (src/ui/PanelPositionPicker): a tiny screen each, the panel drawn where it would show */
.positions { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 14px 0 8px; }
.position { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 8px; background: var(--group); border: 1px solid var(--line); border-radius: 9px; text-align: left; font-size: 12px; }
.position.on { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.position:focus-visible { outline: 3px solid color-mix(in srgb, var(--accent) 45%, transparent); outline-offset: 1px; }
.position-name { font-weight: 600; }
.position-detail { color: var(--text-soft); font-size: 11px; }
.screen { position: relative; display: block; width: 100%; aspect-ratio: 16 / 10; border-radius: 4px; overflow: hidden; margin-bottom: 5px; background: linear-gradient(135deg, #d6e0ec, #eef0f3); }
.screen .menubar { position: absolute; top: 0; left: 0; right: 0; height: 7%; background: rgba(255, 255, 255, 0.75); }
.screen .mini-panel { position: absolute; width: 40%; height: 20%; border-radius: 2px; background: #ffffff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3); }
.screen.at-top-left .mini-panel { left: 5%; top: 13%; }
.screen.at-top-right .mini-panel { right: 5%; top: 13%; }
.screen.at-bottom-left .mini-panel { left: 5%; bottom: 6%; }
.screen.at-bottom-right .mini-panel { right: 5%; bottom: 6%; }
.screen.at-text .mini-panel { left: 14%; top: 58%; }
.screen .text-line { position: absolute; left: 14%; height: 5%; width: 62%; border-radius: 1px; background: rgba(0, 0, 0, 0.2); }
.screen .text-line.one { top: 22%; }
.screen .text-line.two { top: 33%; background: color-mix(in srgb, var(--accent) 55%, transparent); }
.screen .text-line.three { top: 44%; width: 40%; }
@media (prefers-color-scheme: dark) {
  .screen { background: linear-gradient(135deg, #3a4150, #2a2d33); }
  .screen .menubar { background: rgba(0, 0, 0, 0.35); }
  .screen .mini-panel { background: #4a4a4e; }
  .screen .text-line { background: rgba(255, 255, 255, 0.25); }
}
```

- [ ] **Step 5: Typecheck, test, commit**

```bash
cd apps/desktop && npx tsc --noEmit -p . && echo tsc ok && npx vitest run 2>&1 | grep "Tests "
```

Expected: `tsc ok`, and Tests D₀ + 18 passed.

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
git add apps/desktop/src/ui/PanelPositionPicker.tsx apps/desktop/src/ui/ui.test.tsx apps/desktop/src/permissions/PermissionRows.tsx apps/desktop/src/app.css
git commit -m "feat(desktop): the panel positions as pictures in a radio group, and the permissions as rows in the new look"
```

---

### Task 5: The setup window

**Files:**
- Create: `apps/desktop/src/welcome/useSetup.ts`, `VoiceStrip.tsx`, `WelcomeStep.tsx`, `PermissionsStep.tsx`, `PanelStep.tsx`, `TryStep.tsx`, `Setup.tsx`
- Modify: `apps/desktop/src/welcome/main.tsx`, `apps/desktop/welcome.html`, `apps/desktop/src/app.css` (replace the `/* Welcome */` block)
- Delete: `apps/desktop/src/welcome/Welcome.tsx`

The components only draw what `steps.ts`, `positions.ts` and the parts decide (all tested). This task is checked by `tsc`, the suite, and the Mac checks (Task 9).

- [ ] **Step 1: The live state** (`apps/desktop/src/welcome/useSetup.ts`; the engine and settings part is today's `Welcome.tsx`, moved)

```ts
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import type { Shown } from "../reading/statusLine";
import { commands, logProblem, message, type EngineStatus, type Settings } from "../tauri";

export interface SetupState {
  engine: EngineStatus;
  /** Null until loaded. */
  settings: Settings | null;
  setSettings: (settings: Settings) => void;
  /** The voice's status or the settings couldn't be had: what to say, and the problem it was logged as. */
  problem: Shown | null;
  /** How many readings started in the panel while this window was open (Try it shows its line on a new one). */
  readings: number;
}

/** What the setup window shows, kept up to date: the engine ("engine-status"), the settings ("settings-changed"), and
 * readings starting in the panel ("reading-started"). */
export function useSetup(): SetupState {
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [statusProblem, setStatusProblem] = useState<Shown | null>(null);
  const [settingsProblem, setSettingsProblem] = useState<Shown | null>(null);
  const [readings, setReadings] = useState(0);

  useEffect(() => {
    let live = true;
    // An event heard is at least as new as the first fetch's answer, which then mustn't overwrite it.
    let heard = false;
    const stops = [
      listen<EngineStatus>("engine-status", (event) => {
        heard = true;
        setEngine(event.payload);
        setStatusProblem(null);
      }),
      listen<Settings>("settings-changed", (event) => setSettings(event.payload)),
      // The panel says so itself (useReading emits it with its window's label to every window).
      listen<string>("reading-started", (event) => event.payload === "panel" && setReadings((count) => count + 1)),
    ];
    // Listen first, then ask: a change in between is then heard rather than lost.
    void Promise.all(stops)
      .then(() => commands.engineStatus())
      .then((status) => live && !heard && setEngine(status))
      .catch((err) => {
        const shown = "Couldn't get the voice's status. Try again.";
        if (live) setStatusProblem({ shown, problem: null });
        void logProblem("voice-status", shown, `Couldn't get the voice's status: ${message(err)}`).then(
          (problem) => live && setStatusProblem((now) => (now?.shown === shown ? { shown, problem } : now)),
        );
      });
    commands.getSettings().then(
      (saved) => live && setSettings(saved),
      (err) => {
        const shown = "Couldn't load the settings. Try again.";
        if (live) setSettingsProblem({ shown, problem: null });
        void logProblem("settings-load", shown, `Couldn't load the settings: ${message(err)}`).then(
          (problem) => live && setSettingsProblem({ shown, problem }),
        );
      },
    );
    return () => {
      live = false;
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  return { engine, settings, setSettings, problem: statusProblem ?? settingsProblem, readings };
}
```

- [ ] **Step 2: The voice strip** (`apps/desktop/src/welcome/VoiceStrip.tsx`)

```tsx
import { EngineActions } from "../reading/EngineActions";
import { engineActions, reportFor, type Shown } from "../reading/statusLine";
import { ReportButton } from "../report/ReportButton";
import type { EngineStatus } from "../tauri";
import { Icon } from "../ui/Icon";
import { Progress } from "../ui/Progress";
import { voiceStrip } from "./steps";

/** The voice, at the bottom of every step: its progress, "Voice ready", or its problem with what can be done. */
export function VoiceStrip({ engine, problem }: { engine: EngineStatus; problem: Shown | null }) {
  const strip = voiceStrip(engine);
  const seen = { engine, error: null, state: { error: null } };
  const actions = strip.kind === "warn" || strip.kind === "problem" ? engineActions(seen) : [];
  return (
    <div className="voice-strip">
      {problem && (
        <p className="strip-line problem" role="alert">
          <Icon name="alert" />
          {problem.shown} <ReportButton problem={problem.problem} />
        </p>
      )}
      <div className={`strip-line ${strip.kind}`}>
        {strip.kind === "ready" && <Icon name="ok" />}
        {(strip.kind === "warn" || strip.kind === "problem") && <Icon name="alert" />}
        {/* Always there, so a screen reader says each new line; the count is outside it (it changes four times a second). */}
        <span role="status">{strip.line}</span>
        {strip.kind === "busy" && strip.count && <span> · {strip.count}</span>}
      </div>
      {strip.kind === "busy" && (
        <Progress
          label="Setting up the voice"
          value={strip.done ?? undefined}
          max={strip.total ?? undefined}
          valueText={strip.count ?? undefined}
        />
      )}
      {actions.length > 0 && (
        <div className="strip-actions">
          <EngineActions actions={actions} problem={reportFor(seen)} />
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 3: The four steps**

`apps/desktop/src/welcome/WelcomeStep.tsx`:

```tsx
import { Icon, type IconName } from "../ui/Icon";

const LINES: { icon: IconName; title: string; detail: string }[] = [
  { icon: "select", title: "Select text, press a shortcut.", detail: "In any app: a browser, a PDF, your email." },
  { icon: "pick", title: "Or pick text on the screen.", detail: "For text you can't select, like in an image." },
  { icon: "private", title: "Stays on your Mac.", detail: "The voice runs on your Mac. Your text is never sent anywhere." },
];

export function WelcomeStep() {
  return (
    <>
      {/* A placeholder until the new logo exists. */}
      <div className="setup-hero">
        <Icon name="voice" />
      </div>
      <h1 id="step-title" tabIndex={-1}>
        Welcome to Voisynk
      </h1>
      <p className="soft">Reads text from anywhere aloud, highlighting each word as it's spoken.</p>
      <ul className="setup-features">
        {LINES.map((line) => (
          <li key={line.title}>
            <Icon name={line.icon} />
            <span>
              <b>{line.title}</b>
              {line.detail}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
```

`apps/desktop/src/welcome/PermissionsStep.tsx`:

```tsx
import { PermissionRows } from "../permissions/PermissionRows";

export function PermissionsStep() {
  return (
    <>
      <h2 id="step-title" tabIndex={-1}>
        Let Voisynk see your text
      </h2>
      <p className="soft">macOS asks you to allow these once. Open Settings, turn on Voisynk, then come back here.</p>
      <PermissionRows />
      <p className="setup-note">You can allow these later in Voisynk's Settings.</p>
    </>
  );
}
```

`apps/desktop/src/welcome/PanelStep.tsx`:

```tsx
import { useState } from "react";
import type { Shown } from "../reading/statusLine";
import { ReportButton } from "../report/ReportButton";
import { oneAtATime } from "../settings/saves";
import { commands, message, problemOf, type Settings } from "../tauri";
import { PanelPositionPicker } from "../ui/PanelPositionPicker";
import { shown, type Choice } from "../ui/positions";

/** Where the panel shows: a click saves at once, one save at a time, the last click winning (Settings' saves). A save
 * that fails puts the picture back to what's saved and says why. */
export function PanelStep({ settings, onSaved }: { settings: Settings | null; onSaved: (settings: Settings) => void }) {
  const [problem, setProblem] = useState<Shown | null>(null);
  const [saves] = useState(() => oneAtATime(commands.updateSettings, onSaved, (err) => setProblem({ shown: message(err), problem: problemOf(err) })));

  const heading = (
    <>
      <h2 id="step-title" tabIndex={-1}>
        Where should the panel show?
      </h2>
      <p className="soft">The panel shows the text and the controls while Voisynk reads.</p>
    </>
  );
  // Until the settings load (or if they can't: the strip says so).
  if (!settings) return heading;

  const choose = (next: Choice) => {
    if (next === shown(settings.panelPosition)) return;
    setProblem(null);
    onSaved({ ...settings, panelPosition: next }); // shown at once; a refusal puts back what Rust kept
    saves.save(settings, { panelPosition: next });
  };
  return (
    <>
      {heading}
      <PanelPositionPicker value={shown(settings.panelPosition)} onChange={choose} />
      {problem ? (
        <p className="setup-problem" role="alert">
          {problem.shown} <ReportButton problem={problem.problem} />
        </p>
      ) : (
        <p className="setup-note">You can change this later in Settings.</p>
      )}
    </>
  );
}
```

`apps/desktop/src/welcome/TryStep.tsx`:

```tsx
import { useState } from "react";
import type { EngineStatus } from "../tauri";
import { Icon } from "../ui/Icon";
import { Keys } from "../ui/Keys";

const SAMPLE = "Voisynk reads any text you select, in any app, and highlights each word as it speaks.";

/** A first reading, through the real shortcut and panel. While the voice is being set up it waits, and says Finish
 * works meanwhile; once ready it asks for the shortcut, and says so when a reading starts. */
export function TryStep({ engine, shortcut, readings }: { engine: EngineStatus; shortcut: string | null; readings: number }) {
  // Only a reading that starts after this step showed counts.
  const [before] = useState(readings);
  const ready = engine.state === "ready";
  return (
    <>
      <h2 id="step-title" tabIndex={-1}>
        Try it
      </h2>
      {ready ? (
        <p>Select the sentence below, then press {shortcut ? <Keys accelerator={shortcut} /> : "your Read selection shortcut"}.</p>
      ) : (
        <p className="soft">Almost there: the voice is still being set up. This step starts by itself when it's ready.</p>
      )}
      <p className={ready ? "setup-sample" : "setup-sample waiting"}>{SAMPLE}</p>
      <p className="setup-done" role="status">
        {ready && readings > before && (
          <>
            <Icon name="ok" />
            That's it. Do the same in any app.
          </>
        )}
      </p>
      {!ready && (
        <p className="setup-note">
          You can finish now and start using Voisynk: anything you ask it to read starts as soon as the voice is ready.
          The dot on Voisynk's menu bar icon goes away when it's ready.
        </p>
      )}
    </>
  );
}
```

- [ ] **Step 4: The window** (`apps/desktop/src/welcome/Setup.tsx`)

```tsx
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { commands } from "../tauri";
import { Button } from "../ui/Button";
import { PanelStep } from "./PanelStep";
import { PermissionsStep } from "./PermissionsStep";
import { footer, STEPS, stepCount } from "./steps";
import { TryStep } from "./TryStep";
import { useSetup } from "./useSetup";
import { VoiceStrip } from "./VoiceStrip";
import { WelcomeStep } from "./WelcomeStep";

/** Setup, one step at a time: Welcome, Permissions, Panel, Try it; the voice strip, the dots and the buttons under
 * every step. Finish or Done marks it finished (it won't show at the next launch) and hides the window; the close
 * button only hides it, so it shows again, from Welcome, at the next launch. */
export function Setup() {
  const { engine, settings, setSettings, problem, readings } = useSetup();
  const [index, setIndex] = useState(0);
  const { back, forward } = footer(index, engine);
  const step = STEPS[index];

  // A new step's heading takes the focus, so a screen reader starts there (not at the first launch's Welcome).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    document.getElementById("step-title")?.focus();
  }, [index]);

  const finish = () => {
    void commands
      .finishSetup()
      .catch(() => {}) // logged by Rust; setup then shows again next launch
      .finally(() => void getCurrentWindow().hide());
  };

  return (
    <div className="setup-page">
      <main className="setup-step">
        {index > 0 && <p className="step-count">{stepCount(index)}</p>}
        {step === "welcome" && <WelcomeStep />}
        {step === "permissions" && <PermissionsStep />}
        {step === "panel" && <PanelStep settings={settings} onSaved={setSettings} />}
        {step === "try" && <TryStep engine={engine} shortcut={settings?.shortcuts.readSelection ?? null} readings={readings} />}
      </main>
      <footer className="setup-footer">
        <VoiceStrip engine={engine} problem={problem} />
        <div className="dots" aria-hidden="true">
          {STEPS.map((id, i) => (
            <i key={id} className={i === index ? "on" : undefined} />
          ))}
        </div>
        {back && <Button onClick={() => setIndex(index - 1)}>Back</Button>}
        <Button variant="primary" onClick={forward === "Continue" ? () => setIndex(index + 1) : finish}>
          {forward}
        </Button>
      </footer>
    </div>
  );
}
```

- [ ] **Step 5: Use it; remove the old window**

`apps/desktop/src/welcome/main.tsx`:

```tsx
import { createRoot } from "react-dom/client";
import { Setup } from "./Setup";

createRoot(document.getElementById("root")!).render(<Setup />);
```

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
git rm apps/desktop/src/welcome/Welcome.tsx
grep -rn "welcome/Welcome\|<Welcome" apps/desktop/src            # nothing
```

`apps/desktop/welcome.html`: change `<body class="settings">` to `<body class="setup">`.

- [ ] **Step 6: Setup's styles**

In `app.css`, replace the `/* Welcome */` block (its five lines, `.welcome-page h1` through `button:disabled, …`) with the block below. The last line, `button:disabled, …`, is kept as it was, because it's for every window.

```css
/* Setup (the welcome window) */
body.setup { background: var(--bg); }
.setup-page { display: flex; flex-direction: column; height: 100vh; font-size: 13px; }
.setup-step { flex: 1; overflow-y: auto; padding: 14px 28px 12px; }
.setup-step h1 { font-size: 20px; margin: 0 0 4px; }
.setup-step h2 { font-size: 15px; margin: 0 0 4px; }
.setup-step [tabindex="-1"]:focus { outline: none; }
.setup-step p { margin: 0 0 8px; line-height: 1.45; }
.setup-step .group { margin: 14px 0 8px; }
.step-count { font-size: 11px; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; color: var(--text-soft); margin: 4px 0; }
.setup-hero { display: inline-flex; align-items: center; justify-content: center; width: 64px; height: 64px; border-radius: 15px; background: linear-gradient(180deg, #3d9bff, var(--accent)); color: #fff; font-size: 34px; margin: 18px 0 14px; }
.setup-features { list-style: none; padding: 0; margin: 18px 0 0; display: flex; flex-direction: column; gap: 14px; }
.setup-features li { display: flex; gap: 12px; align-items: flex-start; line-height: 1.4; }
.setup-features .icon { color: var(--accent); font-size: 18px; margin-top: 1px; }
.setup-features b { display: block; font-weight: 600; }
.setup-note { font-size: 12px; color: var(--text-soft); }
.setup-problem { font-size: 12px; color: var(--problem); }
.setup-sample { background: var(--group); border: 1px solid var(--line); border-radius: 9px; padding: 14px 16px; font-size: 17px; line-height: 1.55; margin: 12px 0; }
.setup-sample.waiting { opacity: 0.45; user-select: none; }
.setup-done { display: flex; align-items: center; gap: 6px; color: var(--ok); min-height: 1.45em; }
.setup-footer { flex: none; display: flex; align-items: center; gap: 12px; padding: 10px 18px; border-top: 1px solid var(--line); }
.voice-strip { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text-soft); }
.voice-strip p { margin: 0; }
.strip-line { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.strip-line.ready { color: var(--ok); }
.strip-line.warn { color: var(--warn); }
.strip-line.problem { color: var(--problem); }
.strip-actions { display: flex; gap: 6px; }
.voice-strip button { font-size: 12px; padding: 1px 8px; background: var(--button); border: 1px solid var(--button-line); }
.dots { display: flex; gap: 6px; }
.dots i { width: 7px; height: 7px; border-radius: 50%; background: var(--button-line); }
.dots i.on { background: var(--accent); }
.engine-actions { display: flex; gap: 8px; }
button:disabled, button[aria-disabled="true"] { opacity: 0.5; cursor: default; }
```

(`.engine-actions` stays because Settings uses it.) Check that nothing else uses the removed classes:

```bash
grep -rn "welcome-page\|welcome-done" apps/desktop/src     # nothing
```

- [ ] **Step 7: Typecheck, test, look at it**

```bash
cd apps/desktop && npx tsc --noEmit -p . && echo tsc ok && npx vitest run 2>&1 | grep "Tests "
```

Expected: `tsc ok`, and Tests D₀ + 18 passed, since this task adds no tests.

Then look at the window in a browser, without Tauri. Run `npx vite` in `apps/desktop` and open `http://localhost:1420/welcome.html`. The commands fail outside Tauri, so the strip shows "Couldn't get the voice's status. Try again." That's expected. Check:
- The Welcome step's layout.
- Continue and Back move between the four steps.
- The Panel step says "Where should the panel show?" with no pictures, because the settings don't load outside Tauri.

Stop Vite.

- [ ] **Step 8: Commit**

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
git add apps/desktop/src/welcome/useSetup.ts apps/desktop/src/welcome/VoiceStrip.tsx apps/desktop/src/welcome/WelcomeStep.tsx apps/desktop/src/welcome/PermissionsStep.tsx apps/desktop/src/welcome/PanelStep.tsx apps/desktop/src/welcome/TryStep.tsx apps/desktop/src/welcome/Setup.tsx apps/desktop/src/welcome/main.tsx apps/desktop/welcome.html apps/desktop/src/app.css
git commit -m "feat(desktop): the Welcome window becomes a guided setup: Welcome, Permissions, Panel and Try it, with the voice under every step"
```

(`Welcome.tsx`'s removal was staged by `git rm`.)

---

### Task 6: What the menu bar icon says (`tray_status.rs`)

**Files:**
- Create: `apps/desktop/src-tauri/src/tray_status.rs`
- Modify: `apps/desktop/src-tauri/src/lib.rs:5-17` (the `mod` list)

- [ ] **Step 1: Write the module with its tests, the function left empty**

`apps/desktop/src-tauri/src/tray_status.rs`:

```rust
//! What the menu-bar icon says: a coloured dot on the icon and a line at the top of its menu, worked out from the
//! engine, the update and the Accessibility permission. Pure: lib.rs listens for the changes and shows the answer.

use crate::engine::EngineStatus;
use crate::setup::Step;
use crate::updates::UpdateState;

/// The dot's colour, by what it means.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dot {
    /// Blue, breathing: the voice is being installed, downloaded, updated or started.
    SettingUp,
    /// Orange: something to do (Accessibility), or to wait for (the internet).
    Attention,
    /// Red: setup failed, or the voice stopped or failed.
    Problem,
    /// Green: an update to install.
    Update,
}

/// What clicking the top line does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LineAction {
    /// Nothing: the line is greyed out.
    None,
    OpenSettings,
    Restart,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Line {
    pub text: String,
    pub action: LineAction,
}

/// The dot, and the menu's top line (None: no line, as when all is well).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TrayStatus {
    pub dot: Option<Dot>,
    pub line: Option<Line>,
}

impl TrayStatus {
    /// The icon's tooltip: what the top line says, or the app's name.
    pub fn tooltip(&self) -> &str {
        self.line.as_ref().map_or("Voisynk", |line| line.text.as_str())
    }
}

/// What the icon says, the most urgent first: a problem (red), something to do (orange), setting up (blue), then an
/// update (green, said by the menu's Install item). `accessibility`: whether it's allowed, None until the helper said.
pub fn tray_status(engine: &EngineStatus, update: &UpdateState, accessibility: Option<bool>) -> TrayStatus {
    todo!()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ready() -> EngineStatus {
        EngineStatus::Ready { url: "u".into() }
    }

    fn installing(step: Step, done: u64, update: bool) -> EngineStatus {
        EngineStatus::Installing { step, done, total: 200, update }
    }

    fn available() -> UpdateState {
        UpdateState::Available { version: "0.2.0".into(), notes: String::new() }
    }

    fn line(status: &TrayStatus) -> Option<(&str, LineAction)> {
        status.line.as_ref().map(|line| (line.text.as_str(), line.action))
    }

    #[test]
    fn says_nothing_when_all_is_well() {
        let status = tray_status(&ready(), &UpdateState::UpToDate, Some(true));
        assert_eq!(status, TrayStatus::default());
        assert_eq!(status.tooltip(), "Voisynk");
        // Before the helper has said, Accessibility doesn't count as missing.
        assert_eq!(tray_status(&ready(), &UpdateState::Unknown, None), TrayStatus::default());
    }

    #[test]
    fn breathes_blue_while_setting_up() {
        let at = |engine: EngineStatus| {
            let status = tray_status(&engine, &UpdateState::Unknown, Some(true));
            assert_eq!(status.dot, Some(Dot::SettingUp), "{engine:?}");
            status.line.expect("a line")
        };
        assert_eq!(at(installing(Step::Environment, 0, false)).text, "Setting up the voice…");
        assert_eq!(at(installing(Step::Files, 124, false)).text, "Setting up the voice · 62%");
        assert_eq!(at(installing(Step::Files, 80, true)).text, "Updating the voice · 40%");
        assert_eq!(at(EngineStatus::Installing { step: Step::Files, done: 0, total: 0, update: false }).text, "Setting up the voice…");
        let starting = at(EngineStatus::Starting);
        assert_eq!(starting.text, "Starting the voice…");
        assert_eq!(starting.action, LineAction::None);
    }

    #[test]
    fn turns_orange_for_something_to_do_or_wait_for() {
        let waiting = tray_status(&EngineStatus::WaitingForInternet { update: false }, &UpdateState::Unknown, Some(true));
        assert_eq!(waiting.dot, Some(Dot::Attention));
        assert_eq!(line(&waiting), Some(("Waiting for the internet…", LineAction::None)));
        let denied = tray_status(&ready(), &UpdateState::Unknown, Some(false));
        assert_eq!(denied.dot, Some(Dot::Attention));
        assert_eq!(line(&denied), Some(("Accessibility isn't allowed. Open Settings…", LineAction::OpenSettings)));
        assert_eq!(denied.tooltip(), "Accessibility isn't allowed. Open Settings…");
    }

    #[test]
    fn turns_red_for_a_problem() {
        let failed_setup = tray_status(&EngineStatus::InstallFailed { error: "x".into(), problem: None }, &UpdateState::Unknown, Some(true));
        assert_eq!(failed_setup.dot, Some(Dot::Problem));
        assert_eq!(line(&failed_setup), Some(("Setup failed. Open Settings…", LineAction::OpenSettings)));
        for stopped in [EngineStatus::Stopped, EngineStatus::Failed { error: "x".into(), problem: None }] {
            let status = tray_status(&stopped, &UpdateState::Unknown, Some(true));
            assert_eq!(status.dot, Some(Dot::Problem), "{stopped:?}");
            assert_eq!(line(&status), Some(("The voice stopped. Restart", LineAction::Restart)));
        }
    }

    #[test]
    fn turns_green_for_an_update_without_a_line_of_its_own() {
        let status = tray_status(&ready(), &available(), Some(true));
        assert_eq!(status.dot, Some(Dot::Update));
        assert_eq!(status.line, None); // the menu's Install item says it
        // Installed and waiting for the reading to end: nothing left to click.
        assert_eq!(tray_status(&ready(), &UpdateState::WaitingForReading { version: "0.2.0".into() }, Some(true)).dot, None);
    }

    #[test]
    fn the_most_urgent_wins() {
        assert_eq!(tray_status(&EngineStatus::Stopped, &available(), Some(false)).dot, Some(Dot::Problem));
        assert_eq!(tray_status(&EngineStatus::Starting, &available(), Some(false)).dot, Some(Dot::Attention));
        assert_eq!(tray_status(&EngineStatus::Starting, &available(), Some(true)).dot, Some(Dot::SettingUp));
        // Two orange things: Accessibility, which needs the person, over the internet, which comes back by itself.
        let both = tray_status(&EngineStatus::WaitingForInternet { update: false }, &UpdateState::Unknown, Some(false));
        assert_eq!(line(&both).map(|(text, _)| text), Some("Accessibility isn't allowed. Open Settings…"));
    }
}
```

In `lib.rs`, add `mod tray_status;` after `mod shortcuts;` (the list is alphabetical; `tray_status` goes before `mod updates;`).

- [ ] **Step 2: Run the tests to see them fail**

Run: `cd apps/desktop/src-tauri && cargo test --lib tray_status 2>&1 | grep -E "panicked|test result" | head -3`
Expected: the tests panic with `not yet implemented`. Unused-import warnings are fine for now.

- [ ] **Step 3: Write `tray_status`** (replace the `todo!()` body)

```rust
pub fn tray_status(engine: &EngineStatus, update: &UpdateState, accessibility: Option<bool>) -> TrayStatus {
    let says = |dot, text: &str, action| TrayStatus { dot: Some(dot), line: Some(Line { text: text.into(), action }) };
    match engine {
        EngineStatus::InstallFailed { .. } => return says(Dot::Problem, "Setup failed. Open Settings…", LineAction::OpenSettings),
        EngineStatus::Stopped | EngineStatus::Failed { .. } => return says(Dot::Problem, "The voice stopped. Restart", LineAction::Restart),
        _ => {}
    }
    if accessibility == Some(false) {
        return says(Dot::Attention, "Accessibility isn't allowed. Open Settings…", LineAction::OpenSettings);
    }
    match engine {
        EngineStatus::WaitingForInternet { .. } => return says(Dot::Attention, "Waiting for the internet…", LineAction::None),
        EngineStatus::Installing { step, done, total, update } => {
            let doing = if *update { "Updating the voice" } else { "Setting up the voice" };
            let text = match step {
                Step::Files if *total > 0 => format!("{doing} · {}%", done * 100 / total),
                _ => format!("{doing}…"),
            };
            return says(Dot::SettingUp, &text, LineAction::None);
        }
        EngineStatus::Starting => return says(Dot::SettingUp, "Starting the voice…", LineAction::None),
        _ => {}
    }
    if update.menu_label().is_some() {
        return TrayStatus { dot: Some(Dot::Update), line: None };
    }
    TrayStatus::default()
}
```

- [ ] **Step 4: Run the tests to see them pass, then commit**

Run: `cd apps/desktop/src-tauri && cargo test --lib tray_status 2>&1 | grep "test result"`
Expected: `ok. 6 passed`. (`dead_code` warnings for the unused types are fine until Task 7.)

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
git add apps/desktop/src-tauri/src/tray_status.rs apps/desktop/src-tauri/src/lib.rs
git commit -m "feat(desktop): what the menu bar icon says, worked out from the voice, the update and Accessibility, the most urgent first"
```

---

### Task 7: The menu's top line and tooltip, and the permission feeding them

**Files:**
- Modify: `apps/desktop/src-tauri/src/lib.rs` (`use` lines, `create_tray`, `permissions`, `report`, `read_selection`, the launch)
- Modify: `apps/desktop/src-tauri/src/engine.rs:779-796` and its test `labels_the_menu_bar_line` (~965-974)

- [ ] **Step 1: Remove the old label** (`engine.rs`)

Delete `pub fn menu_label(status: &EngineStatus) -> String { … }` and its doc line ("/// The menu bar's line about the engine."), and the test `labels_the_menu_bar_line`. If `Step` is now unused in `engine.rs`'s tests, the compiler will say so. Leave `Step` in the main `use` line, because `engine.rs` uses it outside the tests too.

- [ ] **Step 2: The state and how it's shown** (`lib.rs`)

Add to the `use` lines: `use tray_status::{LineAction, TrayStatus};`, and add `IsMenuItem` to the `tauri::menu` import (`use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem};`). Leave `IsMenuItem` out if the compiler says it's unused.

Just above `create_tray` (before its doc comment), add:

```rust
/// The menu's top line and the separator under it: in the menu only while tray_status gives a line.
struct TrayMenu {
    menu: Menu<Wry>,
    line: MenuItem<Wry>,
    separator: PredefinedMenuItem<Wry>,
}

/// What the menu-bar icon's state is worked out from (tray_status), and what it shows now.
#[derive(Default)]
struct TrayInputs {
    /// None until the engine's first status.
    engine: Option<EngineStatus>,
    update: UpdateState,
    /// None until the helper has said.
    accessibility: Option<bool>,
    shown: TrayStatus,
}

/// Change the icon's inputs with `change`, and show what it then says if that's different. Posted to the main thread
/// while the inputs are locked, so two changes are shown in the order they were made.
fn change_tray(app: &AppHandle, change: impl FnOnce(&mut TrayInputs)) {
    let Some(state) = app.try_state::<Mutex<TrayInputs>>() else { return };
    let mut inputs = state.lock().unwrap();
    change(&mut inputs);
    let next = tray_status::tray_status(inputs.engine.as_ref().unwrap_or(&EngineStatus::Starting), &inputs.update, inputs.accessibility);
    if next == inputs.shown {
        return;
    }
    inputs.shown = next.clone();
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || show_tray_status(&handle, &next));
}

/// Show `status`: the menu's top line (added at the top, or removed), the icon's tooltip, and its dot. Main thread.
fn show_tray_status(app: &AppHandle, status: &TrayStatus) {
    let Some(tray_menu) = app.try_state::<TrayMenu>() else { return };
    let shown = tray_menu.menu.get("status-line").is_some();
    match &status.line {
        Some(line) => {
            let _ = tray_menu.line.set_text(&line.text);
            let _ = tray_menu.line.set_enabled(line.action != LineAction::None);
            if !shown {
                let _ = tray_menu.menu.insert_items(&[&tray_menu.line, &tray_menu.separator], 0);
            }
        }
        None if shown => {
            let _ = tray_menu.menu.remove(&tray_menu.line);
            let _ = tray_menu.menu.remove(&tray_menu.separator);
        }
        None => {}
    }
    if let Some(tray) = app.tray_by_id("voisynk") {
        let _ = tray.set_tooltip(Some(status.tooltip()));
    }
}

/// The top line clicked: what it offers (tray_status's LineAction).
fn top_line_clicked(app: &AppHandle) {
    let action = app.state::<Mutex<TrayInputs>>().lock().unwrap().shown.line.as_ref().map(|line| line.action);
    match action {
        Some(LineAction::OpenSettings) => show_and_focus(app, "settings"),
        Some(LineAction::Restart) => restart_engine_in_background(app),
        _ => {}
    }
}
```

- [ ] **Step 3: `create_tray`**

Replace the whole function with the version below. Compared with today:
- the "Engine: starting…" item goes;
- the state is kept, so the listeners call `change_tray`;
- the update item is placed before Settings… wherever that is, since a top line shifts the indexes;
- a tooltip is set;
- clicking the top line is handled.

```rust
/// The menu-bar icon and its menu; returns the two items that show the shortcuts (Read selection, Pick from screen).
/// What the icon says (its dot, the top line, the tooltip) follows the engine, the update and Accessibility.
fn create_tray(app: &AppHandle, keys: &settings::Shortcuts) -> tauri::Result<(MenuItem<Wry>, MenuItem<Wry>)> {
    let read = MenuItem::with_id(app, "read-selection", "Read selection", true, Some(keys.read_selection.as_str()))?;
    let pick = MenuItem::with_id(app, "pick-from-screen", "Pick from screen", true, Some(keys.pick_from_screen.as_str()))?;
    let clipboard = MenuItem::with_id(app, "read-clipboard", "Read clipboard", true, None::<&str>)?;
    let open = MenuItem::with_id(app, "open-reader", "Open Voisynk window…", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "open-settings", "Settings…", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Voisynk", true, None::<&str>)?;
    let separator = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(app, &[&read, &pick, &clipboard, &separator()?, &open, &settings, &separator()?, &quit])?;
    // Only in a test build (VOISYNK_TEST_CRASH set when it's built: build.rs): a way to check the crash report.
    #[cfg(voisynk_test_crash)]
    menu.append(&MenuItem::with_id(app, "test-crash", "Crash Voisynk (test build)", true, None::<&str>)?)?;
    app.manage(TrayMenu {
        menu: menu.clone(),
        line: MenuItem::with_id(app, "status-line", "", false, None::<&str>)?,
        separator: separator()?,
    });
    app.manage(Mutex::new(TrayInputs::default()));

    // Shown above Settings… only while there's an update to install.
    let update = MenuItem::with_id(app, "update", "", true, None::<&str>)?;
    let (shown_menu, handle) = (menu.clone(), app.clone());
    app.listen_any("update-state", move |event| {
        let Ok(state) = serde_json::from_str::<UpdateState>(event.payload()) else { return };
        change_tray(&handle, |inputs| inputs.update = state.clone());
        let (menu, item) = (shown_menu.clone(), update.clone());
        let _ = handle.run_on_main_thread(move || {
            let shown = menu.get("update").is_some();
            match state.menu_label() {
                Some(label) => {
                    let _ = item.set_text(label);
                    if !shown {
                        // Just above Settings…, wherever that is (the top line moves it down while it shows).
                        let at = menu.items().ok().and_then(|items| items.iter().position(|item| item.id().as_ref() == "open-settings"));
                        let _ = menu.insert(&item, at.unwrap_or(0));
                    }
                }
                None if shown => {
                    let _ = menu.remove(&item);
                }
                None => {}
            }
        });
    });

    let handle = app.clone();
    app.listen_any("engine-status", move |event| {
        if let Ok(status) = serde_json::from_str::<EngineStatus>(event.payload()) {
            change_tray(&handle, |inputs| inputs.engine = Some(status));
        }
    });

    TrayIconBuilder::with_id("voisynk")
        .icon(tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?)
        .icon_as_template(true)
        .tooltip("Voisynk")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "status-line" => top_line_clicked(app),
            "read-selection" => read_selection(app.clone()),
            "pick-from-screen" => pick_from_screen(app),
            "read-clipboard" => read_clipboard(app),
            "open-reader" => show_and_focus(app, "reader"),
            "open-settings" => show_and_focus(app, "settings"),
            "update" => {
                show_and_focus(app, "settings");
                let _ = app.emit_to("settings", "show-updates", ());
            }
            "quit" => app.exit(0),
            #[cfg(voisynk_test_crash)]
            "test-crash" => panic!("A test crash, asked for from the menu"),
            _ => {}
        })
        .build(app)?;
    Ok((read, pick))
}
```

- [ ] **Step 4: Accessibility feeds the dot**

Replace the `permissions` command with:

```rust
/// Which permissions the helper has, telling the menu-bar icon whether Accessibility is allowed.
fn check_permissions(app: &AppHandle) -> Result<Permissions, HelperFailure> {
    let permissions = run_helper::<Permissions>(app, &["permissions"], helper::PERMISSIONS_FAILED, Kind::HelperPermissions)?;
    let allowed = permissions.accessibility;
    change_tray(app, |inputs| inputs.accessibility = Some(allowed));
    Ok(permissions)
}

/// Which permissions the helper has (async: it runs the helper, off the main thread).
#[tauri::command(async)]
fn permissions(app: AppHandle) -> Result<Permissions, HelperFailure> {
    check_permissions(&app)
}
```

In `report(app, error)`, before `show_panel(…)`, add:

```rust
    // A reading that failed for lack of Accessibility: the icon says so too.
    if matches!(&error.error, HelperError::Permission { code, .. } if code == "accessibility") {
        change_tray(app, |inputs| inputs.accessibility = Some(false));
    }
```

In `read_selection`, at the top of the `Ok(selection) => {` arm, add:

```rust
                // Reading a selection worked, so Accessibility is allowed (an orange dot for it goes).
                change_tray(&app, |inputs| inputs.accessibility = Some(true));
```

In `run()`'s setup, right after `register_shortcuts(&handle);`, add:

```rust
            // Whether Accessibility is allowed, for the menu-bar icon: the helper says, off the main thread.
            let check = handle.clone();
            thread::spawn(move || {
                let _ = check_permissions(&check);
            });
```

- [ ] **Step 5: Build, test, lint**

```bash
cd apps/desktop/src-tauri
cargo build 2>&1 | grep -E "^(warning|error)" | sort | uniq -c
cargo test --lib 2>&1 | grep "test result"
cargo clippy --all-targets 2>&1 | grep -c "^warning"
```

Expected:
- the build has no errors or warnings;
- the tests pass, R₀ + 1 + 6 − 1 (the old label's test is gone);
- clippy reports `0` warnings.

If `insert_items`, `items` or `id().as_ref()` don't compile, check the method in `~/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/tauri-2.12.4/src/menu/menu.rs`, which has `insert_items(&self, items: &[&dyn IsMenuItem<R>], position: usize)` and `items(&self) -> Result<Vec<MenuItemKind<R>>>`. You may need to write the array as `&[&tray_menu.line as &dyn IsMenuItem<Wry>, &tray_menu.separator]`.

- [ ] **Step 6: Commit**

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
git add apps/desktop/src-tauri/src/lib.rs apps/desktop/src-tauri/src/engine.rs
git commit -m "feat(desktop): the menu's top line and the icon's tooltip say when the voice is being set up or needs attention; Engine: ready goes"
```

---

### Task 8: The dot on the icon (`menu_dot.rs`)

**Files:**
- Create: `apps/desktop/src-tauri/src/menu_dot.rs`
- Modify: `apps/desktop/src-tauri/Cargo.toml` (macOS dependencies), `apps/desktop/src-tauri/src/lib.rs` (`mod`, `show_tray_status`)

This code draws on the screen only, so the Mac checks (Task 9, steps 1 and 8) are its test.

- [ ] **Step 1: The crates** (versions the app already builds through Tauri and tray-icon: `cargo tree` shows them)

In `Cargo.toml`, in `[target.'cfg(target_os = "macos")'.dependencies]`, add after `objc2-app-kit`:

```toml
# The menu-bar icon's dot (menu_dot.rs): a Core Animation layer on the status item's button.
objc2 = "0.6"
objc2-foundation = "0.3"
objc2-quartz-core = "0.3"
objc2-core-foundation = "0.3"
```

and add `"NSAccessibility", "NSButton", "NSColor", "NSControl", "NSStatusBarButton", "NSStatusItem", "NSView", "objc2-core-graphics", "objc2-quartz-core"` to `objc2-app-kit`'s `features`.

Then check that no second copy is built:

```bash
cd apps/desktop/src-tauri && cargo tree -d 2>&1 | grep -E "^objc2" ; echo "(nothing above: one copy of each)"
```

- [ ] **Step 2: Write the dot**

`apps/desktop/src-tauri/src/menu_dot.rs`:

```rust
//! The coloured dot on the menu-bar icon (tray_status's Dot): a small round layer over the icon's bottom-right corner.
//! The icon stays a template image that macOS recolours for the menu bar; the dot keeps its own colour. Blue breathes
//! (opacity 1 → 0.35 → 1 over 1.6 s), and stands still with Reduce Motion on. macOS only.

use tauri::tray::TrayIcon;

use crate::tray_status::Dot;

/// Show `dot` on the icon (None: no dot). False when there's no status item to put it on. Main thread.
#[cfg(target_os = "macos")]
pub fn show(tray: &TrayIcon, dot: Option<Dot>) -> bool {
    tray.with_inner_tray_icon(move |inner| {
        let Some(item) = inner.ns_status_item() else { return false };
        // with_inner_tray_icon runs this on the main thread.
        let Some(mtm) = objc2::MainThreadMarker::new() else { return false };
        let Some(button) = item.button(mtm) else { return false };
        mac::show(&button, dot);
        true
    })
    .unwrap_or(false)
}

#[cfg(not(target_os = "macos"))]
pub fn show(_tray: &TrayIcon, _dot: Option<Dot>) -> bool {
    true
}

#[cfg(target_os = "macos")]
mod mac {
    use std::cell::RefCell;

    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2_app_kit::{NSColor, NSStatusBarButton, NSWorkspace};
    use objc2_core_foundation::{CGPoint, CGRect, CGSize};
    use objc2_foundation::{NSNumber, NSString};
    use objc2_quartz_core::{CABasicAnimation, CALayer, CAMediaTiming};

    use crate::tray_status::Dot;

    /// Across, in points.
    const SIZE: f64 = 6.0;
    /// From the button's right and bottom edges, in points.
    const INSET: f64 = 2.0;
    const BREATHING: &str = "breathing";

    thread_local! {
        /// The dot's layer, made the first time (main thread only).
        static DOT: RefCell<Option<Retained<CALayer>>> = const { RefCell::new(None) };
    }

    pub fn show(button: &NSStatusBarButton, dot: Option<Dot>) {
        DOT.with(|cell| {
            let mut slot = cell.borrow_mut();
            let layer = slot.get_or_insert_with(|| {
                button.setWantsLayer(true);
                let layer = CALayer::new();
                layer.setCornerRadius(SIZE / 2.0);
                if let Some(parent) = button.layer() {
                    parent.addSublayer(&layer);
                }
                layer
            });
            // Bottom right: a flipped button counts y from the top.
            let bounds = button.bounds();
            let y = if button.isFlipped() { bounds.size.height - SIZE - INSET } else { INSET };
            layer.setFrame(CGRect::new(CGPoint::new(bounds.size.width - SIZE - INSET, y), CGSize::new(SIZE, SIZE)));
            layer.removeAnimationForKey(&NSString::from_str(BREATHING));
            let Some(dot) = dot else {
                layer.setHidden(true);
                return;
            };
            let colour = match dot {
                Dot::SettingUp => NSColor::systemBlueColor(),
                Dot::Attention => NSColor::systemOrangeColor(),
                Dot::Problem => NSColor::systemRedColor(),
                Dot::Update => NSColor::systemGreenColor(),
            };
            layer.setBackgroundColor(Some(&colour.CGColor()));
            layer.setHidden(false);
            if dot == Dot::SettingUp && !NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion() {
                layer.addAnimation_forKey(&breathing(), Some(&NSString::from_str(BREATHING)));
            }
        });
    }

    /// Opacity 1 → 0.35 and back, 0.8 s each way, for as long as it's on.
    fn breathing() -> Retained<CABasicAnimation> {
        let animation = CABasicAnimation::animationWithKeyPath(Some(&NSString::from_str("opacity")));
        let (from, to) = (NSNumber::numberWithFloat(1.0), NSNumber::numberWithFloat(0.35));
        let (from, to): (&AnyObject, &AnyObject) = (&from, &to);
        // SAFETY: opacity animates between numbers, which these are.
        unsafe {
            animation.setFromValue(Some(from));
            animation.setToValue(Some(to));
        }
        animation.setDuration(0.8);
        animation.setAutoreverses(true);
        animation.setRepeatCount(f32::INFINITY);
        animation
    }
}
```

If a method doesn't compile under this name, or needs `unsafe` in this version, look it up in the generated bindings under `~/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/`:
- `objc2-quartz-core-0.3.2/src/generated/CALayer.rs`, `CAAnimation.rs` and `CAMediaTiming.rs`;
- `objc2-app-kit-0.3.2/src/generated/NSColor.rs`, `NSView.rs` and `NSAccessibility.rs`.

Use what's there, and keep what the code does.

- [ ] **Step 3: Use it** (`lib.rs`)

Add `mod menu_dot;` after `mod highlight;`. In `show_tray_status`, replace the `if let Some(tray) = app.tray_by_id("voisynk") { … }` block with:

```rust
    if let Some(tray) = app.tray_by_id("voisynk") {
        let _ = tray.set_tooltip(Some(status.tooltip()));
        // No status item for the dot: the top line still says it. Logged once.
        static DOT_MISSING: AtomicBool = AtomicBool::new(false);
        if !menu_dot::show(&tray, status.dot) && status.dot.is_some() && !DOT_MISSING.swap(true, Ordering::SeqCst) {
            log_detail(app, "Couldn't put the dot on the menu bar icon: it has no status item");
        }
    }
```

- [ ] **Step 4: Build, test, lint, commit**

```bash
cd apps/desktop/src-tauri
cargo build 2>&1 | grep -E "^(warning|error)" | sort | uniq -c
cargo test --lib 2>&1 | grep "test result"
cargo clippy --all-targets 2>&1 | grep -c "^warning"
```

Expected: no errors or warnings, the same count as Task 7, and `0`.

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
git add apps/desktop/src-tauri/Cargo.toml apps/desktop/src-tauri/Cargo.lock apps/desktop/src-tauri/src/menu_dot.rs apps/desktop/src-tauri/src/lib.rs
git commit -m "feat(desktop): a coloured dot on the menu bar icon: blue breathing while setting up, orange, red, green; still with Reduce Motion"
```

---

### Task 9: The Report window

**Files:**
- Modify: `apps/desktop/src/report/ReportWindow.tsx:36-91`, `apps/desktop/src/app.css` (replace the `/* Report this problem */` block)

The behaviour is unchanged, and `report.test.ts` covers it.

- [ ] **Step 1: The new look** (`ReportWindow.tsx`)

Add these imports:

```tsx
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
```

Replace everything from `const close = …` to the end of the function with:

```tsx
  const close = () => void getCurrentWindow().hide();
  const { dismiss, send: canSend } = buttons(view);
  if (view.state === "loading") return null;
  if (view.state === "sent") {
    return (
      <div className="report-page sent">
        <p role="status">
          <Icon name="ok" />
          {SENT}
        </p>
      </div>
    );
  }
  return (
    <div className="report-page">
      <div className="group report-message">
        <Icon name="warning" />
        <p>{view.message}</p>
      </div>
      {view.state === "open" && (
        <>
          <label htmlFor="report-note">What were you doing? (optional)</label>
          <textarea
            id="report-note"
            value={view.note}
            onChange={(event) => setView((current) => typed(current, event.target.value))}
          />
          <details>
            <summary>
              <Icon name="chevron" className="disclosure" />
              What will be sent
            </summary>
            <pre className="report-text">{reportText(view.text, view.note)}</pre>
          </details>
          <p className="report-private">
            <Icon name="lock" />
            Nothing you've read is included.
          </p>
          {view.error && (
            <p className="report-problem" role="alert">
              {view.error}
            </p>
          )}
        </>
      )}
      <div className="report-buttons">
        <Button onClick={close}>{dismiss}</Button>
        {canSend && view.state === "open" && (
          <Button
            variant="primary"
            aria-disabled={view.sending}
            onClick={() => {
              if (view.sending) return;
              setView({ ...view, sending: true, error: null });
              // The answer applies only to the report it was for: another Report may have replaced it meanwhile.
              void send(view, commands.sendReport).then((result) =>
                setView((current) => (current.state === "open" && current.problem === view.problem ? result : current)),
              );
            }}
          >
            Send
          </Button>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Its styles** (replace the `/* Report this problem */` block, its seven lines, at the end of `app.css`)

```css
/* Report this problem */
.report-page { display: flex; flex-direction: column; gap: 8px; height: 100vh; padding: 16px 20px; font-size: 13px; }
.report-page p { margin: 0; }
.report-message { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; }
.report-message .icon { color: var(--warn); font-size: 18px; margin-top: 1px; }
.report-message p { font-weight: 600; line-height: 1.4; }
.report-page label { margin-top: 4px; }
.report-page textarea { width: 100%; min-height: 64px; background: var(--group); border: 1px solid var(--button-line); border-radius: 9px; padding: 8px 10px; resize: none; }
.report-page textarea:focus-visible { outline: 3px solid color-mix(in srgb, var(--accent) 45%, transparent); outline-offset: 0; }
.report-page details { min-height: 0; display: flex; flex-direction: column; }
.report-page summary { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; list-style: none; color: var(--text-soft); }
.report-page summary::-webkit-details-marker { display: none; }
.report-page .disclosure { transition: transform 0.15s; }
.report-page details[open] .disclosure { transform: rotate(90deg); }
.report-page .report-text { margin: 6px 0 0; max-height: 150px; overflow: auto; white-space: pre-wrap; font-size: 11px; background: var(--group); border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; }
.report-private { display: flex; align-items: center; gap: 6px; color: var(--text-soft); }
.report-problem { color: var(--problem); }
.report-buttons { display: flex; justify-content: flex-end; gap: 8px; margin-top: auto; }
.report-page.sent { align-items: center; justify-content: center; }
.report-page.sent p { display: flex; align-items: center; gap: 8px; font-size: 15px; }
.report-page.sent .icon { color: var(--ok); font-size: 22px; }
@media (prefers-reduced-motion: reduce) { .report-page .disclosure { transition: none; } }
```

- [ ] **Step 3: Typecheck, test, commit**

```bash
cd apps/desktop && npx tsc --noEmit -p . && echo tsc ok && npx vitest run 2>&1 | grep "Tests "
```

Expected: `tsc ok`, and Tests D₀ + 18 passed.

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
git add apps/desktop/src/report/ReportWindow.tsx apps/desktop/src/app.css
git commit -m "feat(desktop): Report this problem in the new look: the problem in a box with a warning icon, Send as the main button"
```

---

### Task 10: Every suite, the check on the user's Mac, and the decision log

**Files:** Modify `TECHNICAL_DECISION.md`, `docs/superpowers/specs/2026-11-17-ui-pass-design.md` (status line), and `README.md` only if it describes the old Welcome window.

- [ ] **Step 1: Every suite**

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
(cd core && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
(cd interfaces/browser && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result")
(cd apps/desktop/src-tauri && cargo clippy --all-targets 2>&1 | grep -c "^warning"; cargo build 2>&1 | grep -c "^warning")
(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)
```

Expected:
- core and browser: unchanged.
- desktop: D₀ + 18, and `tsc ok`.
- Rust: R₀ + 6.
- clippy and build: `0` and `0`.
- Swift: unchanged.

```bash
grep -n -i "welcome window\|Engine: ready" README.md
```

If the README describes the old Welcome window or "Engine: ready", change that sentence to describe setup's steps and the menu bar dot, and keep it to one sentence.

- [ ] **Step 2: The user's check on the Mac** (the user follows these steps and reports what they saw)

Quit any installed Voisynk first. Then start Voisynk from the worktree. The helper was built in Task 0; rebuild it only if `adapters/macos` changed since then.

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass/apps/desktop
npx tauri dev
```

Voisynk keeps two folders under `tauri dev`. The installed voice is in `~/Library/Application Support/Voisynk Dev` (`paths.rs`), and the settings file is `~/Library/Application Support/dev.voisynk.desktop/settings.json` (the store, named after the identifier). To see a true first launch, quit Voisynk and move both aside:

```bash
cd ~/Library/Application\ Support
mv "Voisynk Dev" ~/Desktop/voisynk-dev-backup
mv dev.voisynk.desktop ~/Desktop/voisynk-settings-backup
```

The voice then downloads again (about 330 MB). Put both folders back afterwards, replacing the new ones. To see setup again without a full first launch, quit Voisynk and set `"setup": "started"` in `settings.json`.

1. **The dot is readable** (check this first; the spec asks for it before anything else). On a first launch, the menu bar icon has a blue dot at its bottom right that fades in and out. Check it with the menu bar light and then dark (System Settings → Appearance), over a light and a dark wallpaper. If it's hard to see, or sits in the wrong corner, say how it looks. `SIZE`, `INSET` and the flip are in `menu_dot.rs`.
2. **A first launch:** setup opens at Welcome, and the strip counts the download ("Downloading the voice · n of 330 MB") with a bar. The menu's top line says "Setting up the voice · n%" and is greyed out. The icon's tooltip says the same.
3. **Permissions:** Continue to Permissions. Click Open Settings for each, allow Voisynk, and come back to the setup window. The row says "Allowed" without a click.
4. **Panel:** Continue to Panel. Choose Top right; the picture gets a blue border. Use the arrow keys too: the choice moves. Later, read something with ⌥Space: the panel shows top right.
5. **Try it before the voice is ready** (on a slow download, or right at the start): the step says it's still being set up, and the button is Finish. Click Finish, quit Voisynk and start it again: setup doesn't show. Press ⌥Space on some text: it reads once the voice is ready, and the dot goes.
6. **Try it once ready:** set `"setup": "started"` again (see above) and launch. Go to Try it; the button is Done. Select the sentence and press ⌥Space. **This checks that Voisynk reads a selection in its own window.** The panel should read the sentence and the green line "That's it. Do the same in any app." should show. If nothing is read, or the panel says "Nothing selected", say so. The fallback is in the spec (§2, Try it), and it's a follow-up task.
7. **Closing halfway:** with setup started, close the window with its close button halfway through, then quit and reopen Voisynk. Setup shows again, from Welcome.
8. **No internet:** on a first launch, turn off Wi-Fi during the download. The dot turns orange and the top line says "Waiting for the internet…". Turn Wi-Fi back on: the dot is blue again, and the download carries on.
9. **Reduce Motion:** turn on System Settings → Accessibility → Display → Reduce motion during setting up. The dot stands still at the next change, for example "Starting the voice…" after a Restart engine in Settings.
10. **A problem:** in Settings, while the voice is ready, use Restart engine and quit the engine process in Activity Monitor (`python`) if needed, until the voice stops. The dot turns red and the top line says "The voice stopped. Restart". Clicking it restarts the voice.
11. **Accessibility** (with setup finished; while it isn't, a missing Accessibility doesn't change the dot): turn Voisynk off in System Settings → Privacy & Security → Accessibility, then press ⌥Space on some text. The dot turns orange, and "Accessibility isn't allowed. Open Settings…" opens Voisynk's Settings. Turn it back on and read with ⌥Space: the dot goes.
12. **Report this problem:** from a problem's Report button, for example step 10's in the panel. The window has the new look: the message in a box with a warning icon, "What will be sent" with a chevron that turns, the lock line, and Send in blue. Send works and the window says "Report sent. Thank you." with a green tick.
13. **The other windows:** the panel and Settings keep their layout, in the new colours (grey background, blue accent). Check that nothing is unreadable in light and dark.

Then say what each step showed.

- [ ] **Step 3: The decision log** (append to `TECHNICAL_DECISION.md`, after §33)

Fill in **Checked on the user's Mac** and **Found while checking** from what Step 2 showed.

```markdown

# 34. The UI pass, phase 1: one look, a guided setup, the menu bar's dot (2026-11-19)

Follows the rough-edges spec's "the setup screens and the UI design pass (next project)". Spec: `docs/superpowers/specs/2026-11-17-ui-pass-design.md` (with its approved mockups); plan: `docs/superpowers/plans/2026-11-19-ui-pass-phase-1.md`.

- **One Native Mac look** (the user's choice): named colours in `app.css`, light and dark, and small shared parts in `src/ui/` (Group, Row, Button, Icon, Status, Keys, Progress) with `lucide-react` icons (ISC), each imported by name in `Icon.tsx`. The spoken word stays yellow (it matches the highlight in other apps); the sentence band turns soft blue. The old colour names are aliases with the new values until phase 2 moves the panel and Settings over. Rejected: Tailwind; a component library.
- **Setup, step by step** (the user's choice): Welcome, Permissions, Panel (five pictures in a radio group; "next to the pointer" is no longer offered), Try it; the voice's progress under every step. It shows at each launch until Finish or Done (a `setup` key beside `settings`: "started", then "finished"; someone who used Voisynk before counts as finished). Try it waits for the voice, with Finish available; it reads through the real shortcut and panel, and hears a reading start from the panel (`reading-started`).
- **The menu bar icon says what's going on** (the user's choice): it stays a template image, and a 6 pt dot layer on the status item's button has its own colour: blue breathing while setting up (still with Reduce Motion), orange for something to do or wait for (Accessibility; the internet), red for a problem, green for an update. The most urgent shows. A line at the top of the menu, and the tooltip, say it in words; "Engine: ready" is gone. `tray_status.rs` decides (pure, tested), `menu_dot.rs` draws. Only Accessibility counts: Screen Recording is for picking from the screen, which some people never use.
- **Report this problem** in the new look; same behaviour.
- **Changed from the spec:** "Waiting for the internet…" isn't clickable (nothing to do); a failed engine shares "The voice stopped. Restart"; a successful read marks Accessibility as allowed; the old `--border` aliases the buttons' edge colour, so the old buttons stay visible.
- **Checked on the user's Mac** through `tauri dev`: (from the plan's Task 10 Step 2)
- **Found while checking:** (from Task 10 Step 2)

**Still open:**
- Phase 2: the Shortcuts step and the shortcut recorder, the frosted panel, Settings in tabs (with the Kokoro-only model dropdown and the Highlight preview), the picker's new hint, removing "next to the pointer" and the Voisynk window, and the last of the old style.
- The new logo, and the icon moving while reading (with it).
- From earlier sections: text in two columns; the installed engine's slower first piece on the Apple GPU; `npm run release` doesn't check for the Sentry key; native crash stacks; the Developer ID and notarization (the Apple account); the clean-Mac test; Intel, Windows and Linux; the GitHub token before the first real release.
```

- [ ] **Step 4: The spec's status**

In `docs/superpowers/specs/2026-11-17-ui-pass-design.md`, change the status line to:

```markdown
> Status: Phase 1 built (plan `docs/superpowers/plans/2026-11-19-ui-pass-phase-1.md`, decision log §34); phase 2 next.
```

- [ ] **Step 5: Commit**

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass
git add TECHNICAL_DECISION.md docs/superpowers/specs/2026-11-17-ui-pass-design.md
git add README.md   # only if Step 1 changed it
git commit -m "docs: decision log §34, the UI pass's first phase, with what the Mac check found"
```
