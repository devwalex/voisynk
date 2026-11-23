# UI pass, phase 2a: Settings in tabs, the shortcut recorder, and two removals — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settings becomes five tabs in the Mac look, the shortcuts get a proper recorder (also used by a new Shortcuts step in setup), and "next to the pointer" and the Voisynk window are removed.

**Architecture:** Spec `docs/superpowers/specs/2026-11-17-ui-pass-design.md` §5, §6, §8, §10 and §11 (phase 1 is built: decision log §34). Rust loses the `reader` window, its file commands and `PanelPosition::Pointer`, and learns to open Settings at a tab (`"show-tab"`) and to turn the menu bar dot orange when another app has a shortcut's keys. React gets three shared parts (`Switch`, `TabBar`, the shortcut recorder), Settings is split into one component per tab, and setup gains a fifth step.

**Tech Stack:** Tauri 2.12 (Rust), React 19 + TypeScript, Vitest with `react-dom/server` (no DOM library), `lucide-react` 1.76 icons.

---

## Before starting

- Worktree: `/Users/usmansalami/projects/voisynk/.worktrees/ui-pass-2`, branch `feature/ui-pass-phase-2`, from main `e554710`. `npm install` is done, the helper is built, and `adapters/speech/kokoro/.venv` is a symlink to the main checkout's (never commit it).
- Baseline: core 359, desktop 159, browser 19, Rust 203, Swift 145.
- Commit after each task, staging files **by name** (never `git add -A` or `git add .`). Commit messages carry **no** `Co-Authored-By` or any other attribution line.
- Run the desktop tests from `apps/desktop`: `npx vitest run` and `npx tsc --noEmit -p .`. Rust from `apps/desktop/src-tauri`: `cargo test --lib`, `cargo clippy --all-targets` (0 warnings).

## Changes from the spec

1. **Phase 2 is split** (the user's choice, 2026-11-20): this plan is 2a. Phase 2b, a later plan, does the frosted panel (§7), the picker (§9) and the last of the old style (§12).
2. A refused recording, and "used by another app", show **under the group** (as setup's §5 says), in Settings too, rather than under the row.
3. One wording for a shortcut another app has, in setup and in Settings: "⌥Space is used by another app. Click it and choose another shortcut."
4. The menu's orange "⌥Space is used by another app. Open Settings…" line counts only **once setup is finished**, as Accessibility does: until then setup's own Shortcuts step says it.
5. The `"show-updates"` event becomes `"show-tab"`, carrying the tab (`"general"`, `"voice"`, `"permissions"`, `"updates"`). The Settings… item and reopening Voisynk keep the tab Settings was on.
6. The Voice tab's engine status uses four tones, like the dot: green ready, blue starting or setting up, orange waiting for the internet, red stopped or failed.
7. Setup's failed save says Rust's own words when Rust refused it (for example "Both shortcuts can't be the same. Choose another one."), else "Couldn't save the shortcut. Try again." (or the panel's sentence, as today).

## File structure

| File | What changes |
| --- | --- |
| `src-tauri/src/placement.rs` | `PanelPosition::Pointer` goes; `"pointer"` reads as `Text` |
| `src-tauri/src/settings.rs` | a test: a stored `"pointer"` loads as `Text`, keeping the rest |
| `src-tauri/src/lib.rs` | the reader window, its menu item and file commands go; `open_settings` with a tab; the tray's `unavailable`; welcome closing resumes the shortcuts; capability tests |
| `src-tauri/src/tray_status.rs` | `SettingsTab`, `LineAction::OpenSettings(SettingsTab)`, the unavailable-shortcut line |
| `src-tauri/src/shortcuts.rs` | `label("Alt+Space") == "⌥Space"` |
| `src-tauri/build.rs`, `Cargo.toml`, `capabilities/*.json` | `open_text_file` and the dialog plugin go; `reader.json` deleted; settings may set its title; welcome may pause shortcuts |
| `reader.html`, `src/reader/`, `vite.config.ts` | deleted / its input removed |
| `src/tauri.ts` | `"pointer"`, `openTextFile`, `OpenedFile` go |
| `src/ui/Switch.tsx`, `src/ui/TabBar.tsx`, `src/ui/tabs.ts` | new shared parts |
| `src/ui/Icon.tsx`, `src/ui/Status.tsx`, `src/ui/positions.ts` | new icons; a `busy` tone; `Choice` is any position |
| `src/settings/accelerator.ts` | `DEFAULT_SHORTCUTS`, `resetLabel`, the new unavailable wording |
| `src/settings/ShortcutFields.tsx` | the recorder (moved out of SettingsWindow) |
| `src/settings/SettingsWindow.tsx` | the tab shell |
| `src/settings/tabs.ts`, `GeneralTab.tsx`, `HighlightTab.tsx`, `VoiceTab.tsx`, `PermissionsTab.tsx`, `UpdatesTab.tsx` (was `UpdatesSection.tsx`), `voice.ts` | one per tab |
| `src/settings/CacheRow.tsx` | in a Group |
| `src/settings/PermissionList.tsx` | deleted (Settings uses `PermissionRows`) |
| `src/settings/preview.ts`, `HighlightPreview.tsx` | the Highlight preview |
| `src/settings/models.ts`, `menu.ts`, `ModelMenu.tsx` | the speech model pop-up |
| `src/settings/saves.ts` | `refusal(err)` |
| `src/welcome/steps.ts`, `useSetup.ts`, `Setup.tsx`, `PanelStep.tsx`, `ShortcutsStep.tsx` | the fifth step |
| `src/app.css` | switch, tabs, recorder, preview, menu, settings layout; `.reader-page` rules go |

---

### Task 1: "Next to the pointer" goes

**Files:** Modify `apps/desktop/src-tauri/src/placement.rs`, `apps/desktop/src-tauri/src/settings.rs` (tests), `apps/desktop/src-tauri/src/lib.rs:378`, `apps/desktop/src/tauri.ts`, `apps/desktop/src/ui/positions.ts`, `apps/desktop/src/ui/positions.test.ts`, `apps/desktop/src/welcome/PanelStep.tsx`, `apps/desktop/src/settings/SettingsWindow.tsx`.

- [ ] **Step 1: Failing Rust tests.** In `settings.rs`'s tests, after `has_the_documented_defaults`, add:

```rust
    #[test]
    fn next_to_the_pointer_loads_as_next_to_the_text_keeping_the_rest() {
        // "pointer" was a choice until the UI pass: a settings file that has it still loads, and only it changes.
        let settings = from_stored(Some(json!({ "panelPosition": "pointer", "autoplay": false })));
        assert_eq!(settings.panel_position, PanelPosition::Text);
        assert!(!settings.autoplay);
    }
```

In `placement.rs`'s tests, replace `follows_the_text_or_only_the_pointer` with:

```rust
    #[test]
    fn follows_the_text() {
        assert_eq!(place(PanelPosition::Text, PANEL, text(100.0, 100.0), (500.0, 300.0), DISPLAY), (100.0, 148.0));
        // Without a text position (Read clipboard), next to the pointer.
        assert_eq!(place(PanelPosition::Text, PANEL, None, (500.0, 300.0), DISPLAY), (516.0, 316.0));
    }
```

and in `names_positions_in_kebab_case` add:

```rust
        assert_eq!(serde_json::from_value::<PanelPosition>(serde_json::json!("pointer")).unwrap(), PanelPosition::Text);
        assert_eq!(serde_json::to_value(PanelPosition::Text).unwrap(), serde_json::json!("text"));
```

In `grows_up_in_a_bottom_corner_and_above_the_text`, delete the line `assert!(!grows_up(PanelPosition::Pointer, 316.0, 200.0, text(100.0, 800.0)));`.

- [ ] **Step 2: Run them** (`cd apps/desktop/src-tauri && cargo test --lib`): the new ones pass today, since `Pointer` is still a variant (and a missing variant would make the whole settings file fall back to the defaults). They guard Step 3: without the alias, `next_to_the_pointer_loads_as_next_to_the_text_keeping_the_rest` fails. The one that doesn't compile yet is fine to see only after Step 3 removes `Pointer`.

- [ ] **Step 3: The enum.** In `placement.rs`, the module doc's first line becomes `//! Where the floating panel goes: next to the picked text, or a corner of the screen.` and the enum:

```rust
/// Where the panel goes (a setting): next to the picked text, or a corner of the screen.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PanelPosition {
    /// Next to the picked text; next to the pointer when its position isn't known (Read clipboard). "pointer", a choice
    /// until the UI pass, reads as this.
    #[default]
    #[serde(alias = "pointer")]
    Text,
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}
```

In `place`, delete the arm `PanelPosition::Pointer => place_panel(size, None, pointer, work_area),`. In `lib.rs` (about line 378) the comment becomes `// Corners use the screen the pointer is on; "next to the text" the text's screen.`

- [ ] **Step 4:** `cargo test --lib` → 204 passed (203 + 1). `cargo clippy --all-targets 2>&1 | grep -c "^warning"` → 0.

- [ ] **Step 5: TypeScript.** In `src/tauri.ts`:

```ts
/** Where the panel goes: next to the picked text, or a corner of the screen. */
export type PanelPosition = "text" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
```

`src/ui/positions.ts` becomes:

```ts
// Where the panel shows, as setup's Panel step and Settings' General tab offer it: next to the text, or a corner.
import type { PanelPosition } from "../tauri";

export type Choice = PanelPosition;

export const POSITIONS: { value: Choice; label: string; detail?: string }[] = [
  { value: "text", label: "Next to the text", detail: "Just below what you selected" },
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];

/** The choice an arrow key moves to, as in any radio group (round from the last to the first); null for other keys. */
export function moved(current: Choice, key: string): Choice | null {
  const step = key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  if (step === 0) return null;
  const at = POSITIONS.findIndex((position) => position.value === current);
  return POSITIONS[(at + step + POSITIONS.length) % POSITIONS.length].value;
}
```

In `positions.test.ts`, remove `shown` from the import and delete the test "show next to the pointer as next to the text". In `welcome/PanelStep.tsx`, change the import to `import type { Choice } from "../ui/positions";` and the picker line to:

```tsx
      <PanelPositionPicker value={settings.panelPosition} onChange={(next) => next !== settings.panelPosition && save(next)} />
```

In `settings/SettingsWindow.tsx`, delete the line `{ value: "pointer", label: "Next to the pointer" },` (the whole file is replaced in Task 6).

- [ ] **Step 6:** From `apps/desktop`: `npx vitest run` → 158 passed (one test removed); `npx tsc --noEmit -p .` clean.

- [ ] **Step 7: Commit.**

```bash
git add apps/desktop/src-tauri/src/placement.rs apps/desktop/src-tauri/src/settings.rs apps/desktop/src-tauri/src/lib.rs apps/desktop/src/tauri.ts apps/desktop/src/ui/positions.ts apps/desktop/src/ui/positions.test.ts apps/desktop/src/welcome/PanelStep.tsx apps/desktop/src/settings/SettingsWindow.tsx
git commit -m "feat(desktop): \"next to the pointer\" goes; a saved \"pointer\" loads as next to the text"
```

---

### Task 2: The Voisynk window goes

**Files:** Modify `apps/desktop/src-tauri/src/lib.rs`, `apps/desktop/src-tauri/build.rs`, `apps/desktop/src-tauri/Cargo.toml` (and `Cargo.lock` as cargo updates it), `apps/desktop/vite.config.ts`, `apps/desktop/src/tauri.ts`, `apps/desktop/src/app.css`. Delete `apps/desktop/src-tauri/capabilities/reader.json`, `apps/desktop/reader.html`, `apps/desktop/src/reader/` (all of it).

- [ ] **Step 1: The tests first.** In `lib.rs`'s `each_window_may_call_only_the_commands_it_uses`: delete the `let reader = …` line and the `assert_eq!(allowed(reader), …)` line, and change `for none in [reader, picker, settings]` to `for none in [picker, settings]`. In `every_command_is_declared_in_build_rs`, `25` becomes `24`. Delete the tests `reads_a_picked_text_file_but_nothing_else` and `opens_only_text_and_markdown_files`.

- [ ] **Step 2: Rust.** In `lib.rs`:
  - Delete `use tauri_plugin_dialog::DialogExt;` and `.plugin(tauri_plugin_dialog::init())`.
  - In `create_windows`, delete the `WebviewWindowBuilder::new(app, "reader", …)…build()?;` statement, and the comment above the panel becomes `// The panel takes the click that activates it as a click on the page too (macOS gives it only to the window by default), so pause and play work on the first click.`
  - In `setup_window_shown`, the list becomes `["settings", "report"]`, and its doc comment's "(Settings, the reader, a report)" becomes "(Settings, a report)".
  - Delete `TEXT_FILE_LIMIT`, `is_text_file`, `text_format`, `file_name`, `couldnt_open`, `marked_path`, `read_text_file`, `struct OpenedFile` and `open_text_file` (the block from `/// The biggest file the reader opens` to the end of `open_text_file`), and `open_text_file,` in `generate_handler!`.
  - In `create_tray`: delete the `open` item; the menu becomes `Menu::with_items(app, &[&read, &pick, &clipboard, &separator()?, &settings, &separator()?, &quit])?`; delete the `"open-reader" => …` arm.
  - Delete any import the compiler now says is unused (likely `use std::io::Read;`).

  In `build.rs`, delete `"open_text_file",`. In `Cargo.toml`, delete `tauri-plugin-dialog = "2"`. Delete `capabilities/reader.json`.

- [ ] **Step 3:** `cargo test --lib` → 202 passed (204 − 2). Clippy 0 warnings. `git diff --stat Cargo.lock` shows the dialog plugin's crates gone.

- [ ] **Step 4: The front end.** Delete `apps/desktop/reader.html` and `apps/desktop/src/reader/`. In `vite.config.ts`, delete the `reader: resolve(import.meta.dirname, "reader.html"),` line. In `src/tauri.ts`, delete `interface OpenedFile` (with its comment) and the `openTextFile` command (with its comment). In `src/app.css`, delete every rule whose selector starts with `.reader-page`.

  Check nothing else refers to them: `grep -rn "reader\.html\|openTextFile\|OpenedFile\|reader-page\|from \"../reader" apps/desktop/src apps/desktop/*.html apps/desktop/vite.config.ts` → no output.

- [ ] **Step 5:** `npx vitest run` → 158 passed; `npx tsc --noEmit -p .` clean; `npm run build` (from `apps/desktop`) succeeds.

- [ ] **Step 6: Commit.**

```bash
git add apps/desktop/src-tauri/src/lib.rs apps/desktop/src-tauri/build.rs apps/desktop/src-tauri/Cargo.toml apps/desktop/src-tauri/Cargo.lock apps/desktop/vite.config.ts apps/desktop/src/tauri.ts apps/desktop/src/app.css
git rm -q -r apps/desktop/src-tauri/capabilities/reader.json apps/desktop/reader.html apps/desktop/src/reader
git commit -m "feat(desktop): the Voisynk window goes, with Open… and the file dialog; Read clipboard stays in the menu"
```

(If `Cargo.lock` lives at the repository root rather than `src-tauri/`, stage it there: `git status --short | grep Cargo.lock`.)

---

### Task 3: Settings opens at the right tab; a shortcut another app has turns the dot orange

**Files:** Modify `apps/desktop/src-tauri/src/tray_status.rs`, `apps/desktop/src-tauri/src/shortcuts.rs`, `apps/desktop/src-tauri/src/lib.rs`.

- [ ] **Step 1: `shortcuts::label`, test first.** In `shortcuts.rs`'s tests add:

```rust
    #[test]
    fn labels_a_shortcut_as_the_windows_do() {
        assert_eq!(label("Alt+Space"), "⌥Space");
        assert_eq!(label("Control+Alt+Shift+Command+R"), "⌃⌥⇧⌘R");
        assert_eq!(label("F5"), "F5");
    }
```

Then, after `menu_item`:

```rust
/// "Alt+Shift+Space" → "⌥⇧Space": a shortcut as the windows show it (accelerator.ts shortcutLabel).
pub fn label(keys: &str) -> String {
    let mut parts: Vec<&str> = keys.split('+').collect();
    let key = parts.pop().unwrap_or_default();
    let modifiers: String = parts
        .iter()
        .map(|part| match *part {
            "Control" => "⌃",
            "Alt" => "⌥",
            "Shift" => "⇧",
            "Command" | "CommandOrControl" => "⌘",
            other => other,
        })
        .collect();
    format!("{modifiers}{key}")
}
```

- [ ] **Step 2: `tray_status`, tests first.** Every existing call `tray_status(a, b, c, d)` in the tests gains `None` as a new fourth argument: `tray_status(a, b, c, None, d)`. Replace the three `LineAction::OpenSettings` in the tests: the denied Accessibility one becomes `LineAction::OpenSettings(SettingsTab::Permissions)`, the failed setup one `LineAction::OpenSettings(SettingsTab::Voice)`. Add:

```rust
    #[test]
    fn turns_orange_when_another_app_has_a_shortcut() {
        let taken = tray_status(&ready(), &UpdateState::Unknown, Some(true), Some("⌥Space"), true);
        assert_eq!(taken.dot, Some(Dot::Attention));
        assert_eq!(line(&taken), Some(("⌥Space is used by another app. Open Settings…", LineAction::OpenSettings(SettingsTab::General))));
        // Accessibility first: reading needs it.
        let both = tray_status(&ready(), &UpdateState::Unknown, Some(false), Some("⌥Space"), true);
        assert_eq!(line(&both).map(|(text, _)| text), Some("Accessibility isn't allowed. Open Settings…"));
        // During setup its Shortcuts step says it: the dot shows the voice.
        assert_eq!(tray_status(&ready(), &UpdateState::Unknown, Some(true), Some("⌥Space"), false), TrayStatus::default());
    }

    #[test]
    fn names_the_tabs_as_the_settings_window_does() {
        assert_eq!(serde_json::to_value(SettingsTab::Permissions).unwrap(), serde_json::json!("permissions"));
        assert_eq!(serde_json::to_value(SettingsTab::Updates).unwrap(), serde_json::json!("updates"));
    }
```

- [ ] **Step 3: Run, see them fail** (`cargo test --lib tray_status labels_a_shortcut`): they don't compile.

- [ ] **Step 4: The code.** In `tray_status.rs`, add `use serde::Serialize;` and:

```rust
/// A tab of the Settings window, by the name the window knows it by ("show-tab").
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SettingsTab {
    General,
    Voice,
    Permissions,
    Updates,
}
```

`LineAction::OpenSettings` becomes `OpenSettings(SettingsTab)` (doc: `/// Settings, at the tab that says more.`). `tray_status` becomes (the doc gains one sentence):

```rust
/// What the icon says, the most urgent first: a problem (red), something to do (orange), setting up (blue), then an
/// update (green, said by the menu's Install item). `accessibility`: whether it's allowed, None until the helper said.
/// `unavailable`: the label of a shortcut another app has the keys of. Both count only once setup is finished
/// (`setup_finished`): until then setup's own steps ask for them, and the dot shows the voice's progress.
pub fn tray_status(
    engine: &EngineStatus,
    update: &UpdateState,
    accessibility: Option<bool>,
    unavailable: Option<&str>,
    setup_finished: bool,
) -> TrayStatus {
    let says = |dot, text: &str, action| TrayStatus { dot: Some(dot), line: Some(Line { text: text.into(), action }) };
    match engine {
        EngineStatus::InstallFailed { .. } => {
            return says(Dot::Problem, "Setup failed. Open Settings…", LineAction::OpenSettings(SettingsTab::Voice));
        }
        EngineStatus::Stopped | EngineStatus::Failed { .. } => return says(Dot::Problem, "The voice stopped. Restart", LineAction::Restart),
        _ => {}
    }
    if setup_finished && accessibility == Some(false) {
        return says(Dot::Attention, "Accessibility isn't allowed. Open Settings…", LineAction::OpenSettings(SettingsTab::Permissions));
    }
    if let (true, Some(keys)) = (setup_finished, unavailable) {
        return says(Dot::Attention, &format!("{keys} is used by another app. Open Settings…"), LineAction::OpenSettings(SettingsTab::General));
    }
    // … the rest as it was (WaitingForInternet, Installing, Starting, the update, default) …
}
```

In `lib.rs`:
  - `use tray_status::{LineAction, SettingsTab, TrayStatus};`
  - `TrayInputs` gains, after `accessibility`:

```rust
    /// The label of a shortcut another app has the keys of (the first, if both), or None.
    unavailable: Option<String>,
```

  - In `change_tray`: `tray_status::tray_status(engine, &inputs.update, inputs.accessibility, inputs.unavailable.as_deref(), inputs.setup_finished)`.
  - At the top of `show_shortcuts`:

```rust
    // The menu bar icon says so too when another app has a shortcut's keys.
    let taken = shown.unavailable.first().map(|action| shortcuts::label(shown.settings.shortcuts.keys(*action)));
    change_tray(app, |inputs| inputs.unavailable = taken);
```

  - After `show_and_focus`, add:

```rust
/// Show Settings; at `tab` when it's opened for a reason (the menu's top line, an update). Without one it keeps the
/// tab it was on.
fn open_settings(app: &AppHandle, tab: Option<SettingsTab>) {
    if let Some(tab) = tab {
        let _ = app.emit_to("settings", "show-tab", tab);
    }
    show_and_focus(app, "settings");
}
```

  - In `top_line_clicked`: `Some(LineAction::OpenSettings(tab)) => open_settings(app, Some(tab)),`.
  - In the menu handler: `"open-settings" => open_settings(app, None),` and `"update" => open_settings(app, Some(SettingsTab::Updates)),` (replacing the `show_and_focus` + `"show-updates"` pair).

- [ ] **Step 5:** `cargo test --lib` → 205 passed (202 + 3). Clippy 0 warnings. `grep -n "show-updates" -r apps/desktop/src-tauri/src` → nothing (the window side moves in Task 6).

- [ ] **Step 6: Commit.**

```bash
git add apps/desktop/src-tauri/src/tray_status.rs apps/desktop/src-tauri/src/shortcuts.rs apps/desktop/src-tauri/src/lib.rs
git commit -m "feat(desktop): Settings opens at the tab that says more; a shortcut another app has turns the dot orange once setup is finished"
```

---

### Task 4: Two shared parts: a switch and a tab bar

**Files:** Create `apps/desktop/src/ui/Switch.tsx`, `apps/desktop/src/ui/TabBar.tsx`, `apps/desktop/src/ui/tabs.ts`, `apps/desktop/src/ui/tabs.test.ts`. Modify `apps/desktop/src/ui/Icon.tsx`, `apps/desktop/src/ui/Status.tsx`, `apps/desktop/src/ui/ui.test.tsx`, `apps/desktop/src/app.css`.

- [ ] **Step 1: Failing tests.** `src/ui/tabs.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { nextTab } from "./tabs";

const IDS = ["general", "highlight", "voice"] as const;

describe("the tab bar's keys", () => {
  it("move with ← and →, round at either end", () => {
    expect(nextTab(IDS, "general", "ArrowRight")).toBe("highlight");
    expect(nextTab(IDS, "voice", "ArrowRight")).toBe("general");
    expect(nextTab(IDS, "general", "ArrowLeft")).toBe("voice");
  });

  it("go to the first and last with Home and End", () => {
    expect(nextTab(IDS, "highlight", "Home")).toBe("general");
    expect(nextTab(IDS, "highlight", "End")).toBe("voice");
  });

  it("leave other keys alone", () => {
    expect(nextTab(IDS, "general", "ArrowDown")).toBeNull();
    expect(nextTab(IDS, "general", "Enter")).toBeNull();
  });
});
```

In `src/ui/ui.test.tsx`, import `Switch` and `TabBar`, and add to the `describe`:

```tsx
  it("makes a switch a checkbox with the switch role, named by its text", () => {
    const html = renderToStaticMarkup(<Switch label="Launch at login" checked onChange={() => {}} />);
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-label="Launch at login"');
    expect(html).toContain('checked=""');
  });

  it("makes a tab bar a tab list, the chosen tab selected and the only one in the tab order", () => {
    const tabs = [
      { id: "general", label: "General", icon: "settings" },
      { id: "voice", label: "Voice", icon: "voice" },
    ] as const;
    const html = renderToStaticMarkup(<TabBar label="Settings" tabs={tabs} value="voice" onChange={() => {}} panelId="tab-panel" />);
    expect(html).toContain('role="tablist"');
    expect(html).toContain('id="tab-voice" aria-selected="true" aria-controls="tab-panel" tabindex="0"');
    expect(html).toContain('id="tab-general" aria-selected="false" aria-controls="tab-panel" tabindex="-1"');
    expect(html).toContain("General");
  });

  it("says a busy status in blue words, with an icon", () => {
    expect(renderToStaticMarkup(<Status tone="busy">Starting</Status>)).toContain('class="status busy"');
  });
```

- [ ] **Step 2: Run, see them fail** (`npx vitest run src/ui`).

- [ ] **Step 3: The parts.** `src/ui/tabs.ts`:

```ts
/** The tab ←, →, Home or End moves to from `current` (round at either end); null for other keys. */
export function nextTab<T>(ids: readonly T[], current: T, key: string): T | null {
  if (key === "Home") return ids[0];
  if (key === "End") return ids[ids.length - 1];
  const step = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
  const at = ids.indexOf(current);
  if (step === 0 || at < 0) return null;
  return ids[(at + step + ids.length) % ids.length];
}
```

`src/ui/TabBar.tsx`:

```tsx
import { useRef } from "react";
import { Icon, type IconName } from "./Icon";
import { nextTab } from "./tabs";

export interface TabInfo<T extends string> {
  id: T;
  label: string;
  icon: IconName;
}

/** The tab bar under a window's title, as in System Settings: an icon over each name. A tab list: ← and → move to the
 * next tab and show it, Home and End to the first and last. Each tab controls the panel `panelId`. */
export function TabBar<T extends string>({
  label,
  tabs,
  value,
  onChange,
  panelId,
}: {
  label: string;
  tabs: readonly TabInfo<T>[];
  value: T;
  onChange: (next: T) => void;
  panelId: string;
}) {
  const buttons = useRef(new Map<T, HTMLButtonElement>());
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => {
        const on = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={on}
            aria-controls={panelId}
            tabIndex={on ? 0 : -1}
            className={on ? "tab on" : "tab"}
            ref={(button) => {
              if (button) buttons.current.set(tab.id, button);
              else buttons.current.delete(tab.id);
            }}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => {
              if (event.metaKey || event.altKey || event.ctrlKey) return;
              const next = nextTab(
                tabs.map((t) => t.id),
                tab.id,
                event.key,
              );
              if (next === null) return;
              event.preventDefault();
              onChange(next);
              buttons.current.get(next)?.focus();
            }}
          >
            <Icon name={tab.icon} />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
```

`src/ui/Switch.tsx`:

```tsx
/** An on/off switch, as in System Settings: a checkbox underneath (role "switch"), named by `label` (its row's text). */
export function Switch({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      className="switch"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.target.checked)}
    />
  );
}
```

In `src/ui/Icon.tsx`, add `Check`, `ChevronDown`, `Highlighter`, `Pencil`, `RefreshCw`, `RotateCcw`, `Settings` to the import (alphabetical), and to `ICONS`:

```ts
  check: Check,
  chevronDown: ChevronDown,
  highlight: Highlighter,
  pencil: Pencil,
  reset: RotateCcw,
  settings: Settings,
  updates: RefreshCw,
```

In `src/ui/Status.tsx`: `export type Tone = "ok" | "busy" | "warn" | "problem";` and `const ICON: Record<Tone, IconName> = { ok: "ok", busy: "voice", warn: "alert", problem: "alert" };`.

In `src/app.css`, after `.status.problem { … }`:

```css
.status.busy { color: var(--accent); }
.switch { appearance: none; position: relative; width: 32px; height: 18px; margin: 0; border-radius: 9px; background: color-mix(in srgb, var(--text-soft) 35%, transparent); cursor: pointer; transition: background 0.15s; flex: none; }
.switch::before { content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25); transition: transform 0.15s; }
.switch:checked { background: var(--accent); }
.switch:checked::before { transform: translateX(14px); }
.switch:disabled { opacity: 0.45; cursor: default; }
.switch:focus-visible { outline: 3px solid color-mix(in srgb, var(--accent) 45%, transparent); outline-offset: 1px; }
.tabs { display: flex; justify-content: center; gap: 2px; padding: 4px 8px 8px; border-bottom: 1px solid var(--line); background: var(--bg); }
.tab { display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 64px; padding: 4px 8px; border: none; border-radius: 6px; background: none; color: var(--text-soft); font-size: 11px; }
.tab .icon { width: 18px; height: 18px; }
.tab.on { background: color-mix(in srgb, var(--text) 7%, transparent); color: var(--accent); }
.tab:focus-visible { outline: 3px solid color-mix(in srgb, var(--accent) 45%, transparent); }
@media (prefers-reduced-motion: reduce) {
  .switch, .switch::before { transition: none; }
}
```

- [ ] **Step 4:** `npx vitest run` → 164 passed (158 + 3 + 3); tsc clean.

- [ ] **Step 5: Commit.**

```bash
git add apps/desktop/src/ui/Switch.tsx apps/desktop/src/ui/TabBar.tsx apps/desktop/src/ui/tabs.ts apps/desktop/src/ui/tabs.test.ts apps/desktop/src/ui/Icon.tsx apps/desktop/src/ui/Status.tsx apps/desktop/src/ui/ui.test.tsx apps/desktop/src/app.css
git commit -m "feat(desktop): a switch and a tab bar in the Mac look, and a busy status"
```

---

### Task 5: The shortcut recorder

**Files:** Modify `apps/desktop/src/settings/accelerator.ts`, `apps/desktop/src/settings/accelerator.test.ts`, `apps/desktop/src/app.css`. Create `apps/desktop/src/settings/ShortcutFields.tsx`, `apps/desktop/src/settings/ShortcutFields.test.tsx`.

- [ ] **Step 1: Failing tests.** In `accelerator.test.ts`, import `DEFAULT_SHORTCUTS` and `resetLabel` too. Change the expected text in "says under a shortcut's row that another app uses its keys" to `"⌥Space is used by another app. Click it and choose another shortcut."`, and add:

```ts
describe("the defaults and ↺", () => {
  it("are ⌥Space and ⌥⇧Space, as Rust's Settings::default", () => {
    expect(DEFAULT_SHORTCUTS).toEqual({ readSelection: "Alt+Space", pickFromScreen: "Alt+Shift+Space" });
  });

  it("offer ↺ only for a shortcut that isn't its default, saying what it goes back to", () => {
    const shortcuts = { readSelection: "Control+Alt+R", pickFromScreen: "Alt+Shift+Space" };
    expect(resetLabel(shortcuts, "readSelection")).toBe("Back to ⌥Space");
    expect(resetLabel(shortcuts, "pickFromScreen")).toBeNull();
  });
});
```

`src/settings/ShortcutFields.test.tsx`:

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ShortcutField, ShortcutFields } from "./ShortcutFields";

const field = (recording: boolean) =>
  renderToStaticMarkup(
    <ShortcutField label="Read selection" keys="Alt+Space" recording={recording} onStart={() => {}} onStop={() => {}} />,
  );

describe("the shortcut recorder", () => {
  it("shows the keys as key caps with a pencil, and says how to change them on hover", () => {
    const html = field(false);
    expect(html).toContain('title="Click to change"');
    expect(html).toContain("<kbd>⌥</kbd><kbd>Space</kbd>");
    expect(html).toContain('aria-label="Read selection shortcut, ⌥Space. Press to change"');
    expect(html).toContain('class="shortcut-field"');
  });

  it("says Press keys… and Esc while recording", () => {
    const html = field(true);
    expect(html).toContain('class="shortcut-field recording"');
    expect(html).toContain("Press keys…");
    expect(html).toContain("<kbd>Esc</kbd>");
    expect(html).toContain('aria-pressed="true"');
  });

  it("offers ↺ beside a changed shortcut, and says when another app has one, under the group", () => {
    const html = renderToStaticMarkup(
      <ShortcutFields
        shortcuts={{ readSelection: "Control+Alt+R", pickFromScreen: "Alt+Shift+Space" }}
        unavailable={["pickFromScreen"]}
        onChange={() => {}}
        hint
      />,
    );
    expect(html).toContain('title="Back to ⌥Space"');
    expect(html.match(/shortcut-reset/g)).toHaveLength(1);
    expect(html).toContain("⌥⇧Space is used by another app. Click it and choose another shortcut.");
    expect(html).toContain("Click a shortcut, then press the new keys. Esc cancels.");
    expect(html).toContain("Reads the text you selected");
    expect(html).toContain("Drag a box around text on the screen");
  });
});
```

- [ ] **Step 2: Run, see them fail.**

- [ ] **Step 3: `accelerator.ts`.** After the imports:

```ts
/** The shortcuts a new install has (Rust's Settings::default): ↺ puts one back. */
export const DEFAULT_SHORTCUTS: Shortcuts = { readSelection: "Alt+Space", pickFromScreen: "Alt+Shift+Space" };

/** What ↺ beside `key`'s shortcut says ("Back to ⌥Space"), or null when it is the default already. */
export function resetLabel(shortcuts: Shortcuts, key: keyof Shortcuts): string | null {
  return shortcuts[key] === DEFAULT_SHORTCUTS[key] ? null : `Back to ${shortcutLabel(DEFAULT_SHORTCUTS[key])}`;
}
```

`unavailableNotice`'s doc becomes `/** What's said under the shortcuts when one couldn't be registered, as another app has its keys; else null. */` and its return `` `${shortcutLabel(settings.shortcuts[key])} is used by another app. Click it and choose another shortcut.` ``.

- [ ] **Step 4: `ShortcutFields.tsx`** (the recording code moves here from `SettingsWindow.tsx`, unchanged in what it does):

```tsx
import { useEffect, useRef, useState } from "react";
import { commands, type Shortcuts } from "../tauri";
import { Group, Row } from "../ui/Group";
import { Icon } from "../ui/Icon";
import { Keys } from "../ui/Keys";
import { DEFAULT_SHORTCUTS, recordKey, resetLabel, shortcutLabel, takenByTheOther, unavailableNotice } from "./accelerator";

const SHORTCUTS: { key: keyof Shortcuts; label: string; detail: string }[] = [
  { key: "readSelection", label: "Read selection", detail: "Reads the text you selected" },
  { key: "pickFromScreen", label: "Pick from screen", detail: "Drag a box around text on the screen" },
];

/** One shortcut's field: its keys with a pencil ("Click to change" on hover), or, while recording, "Press keys…" and Esc. */
export function ShortcutField({
  label,
  keys,
  recording,
  onStart,
  onStop,
  fieldRef,
}: {
  label: string;
  keys: string;
  recording: boolean;
  onStart: () => void;
  onStop: () => void;
  fieldRef?: (button: HTMLButtonElement | null) => void;
}) {
  return (
    <button
      type="button"
      ref={fieldRef}
      className={recording ? "shortcut-field recording" : "shortcut-field"}
      title={recording ? undefined : "Click to change"}
      aria-pressed={recording}
      aria-label={recording ? `${label} shortcut: press the keys, or Esc to cancel` : `${label} shortcut, ${shortcutLabel(keys)}. Press to change`}
      onClick={onStart}
      onBlur={onStop}
    >
      {recording ? (
        <>
          <span className="soft">Press keys…</span>
          <kbd>Esc</kbd>
        </>
      ) : (
        <>
          <Keys accelerator={keys} />
          <Icon name="pencil" className="pencil" />
        </>
      )}
    </button>
  );
}

/**
 * The two shortcuts, each a field to click and press new keys in, with ↺ back to its default; under them, why a
 * recording was refused and which shortcut another app has. Settings' General tab and setup's Shortcuts step use it.
 * While recording, the shortcuts are paused, so pressing one is recorded rather than run; Esc, a click elsewhere or the
 * window losing focus stops it.
 */
export function ShortcutFields({
  shortcuts,
  unavailable,
  onChange,
  hint = false,
}: {
  shortcuts: Shortcuts;
  unavailable?: (keyof Shortcuts)[];
  onChange: (next: Shortcuts) => void;
  hint?: boolean;
}) {
  const [recording, setRecording] = useState<keyof Shortcuts | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const field = useRef<HTMLButtonElement | null>(null);
  // The newest shortcuts and callback, for the key listener (it's set up once per recording).
  const latest = useRef({ shortcuts, onChange });
  latest.current = { shortcuts, onChange };

  /** Take `keys` for `key`, unless the other shortcut has them; says whether it did. */
  function choose(key: keyof Shortcuts, keys: string): boolean {
    const taken = takenByTheOther(latest.current.shortcuts, key, keys);
    if (taken) {
      setRefusal(taken);
      return false;
    }
    setRefusal(null);
    latest.current.onChange({ ...latest.current.shortcuts, [key]: keys });
    return true;
  }

  useEffect(() => {
    if (!recording) return;
    void commands.pauseShortcuts().catch(() => {});
    const stop = () => setRecording(null);
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      const recorded = recordKey(event);
      if (recorded.kind === "cancel") return stop();
      if (recorded.kind === "refused") return setRefusal(recorded.reason);
      if (recorded.kind === "wait") return;
      if (choose(recording, recorded.keys)) stop();
    };
    // WebKit doesn't focus a button on a click, so the field's onBlur rarely fires: a click anywhere else ends it too.
    const onPointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node && field.current?.contains(event.target))) stop();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("blur", stop);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("blur", stop);
      void commands.resumeShortcuts().catch(() => {});
    };
  }, [recording]);

  const notices = SHORTCUTS.map(({ key }) => (recording === key ? null : unavailableNotice({ shortcuts, unavailable }, key))).filter(
    (notice): notice is string => notice !== null,
  );
  return (
    <>
      <Group>
        {SHORTCUTS.map(({ key, label, detail }) => {
          const on = recording === key;
          const reset = on ? null : resetLabel(shortcuts, key);
          return (
            <Row key={key} label={label} detail={detail}>
              {reset && (
                <button type="button" className="shortcut-reset" title={reset} aria-label={`${label}: ${reset}`} onClick={() => choose(key, DEFAULT_SHORTCUTS[key])}>
                  <Icon name="reset" />
                </button>
              )}
              <ShortcutField
                label={label}
                keys={shortcuts[key]}
                recording={on}
                fieldRef={on ? (button) => (field.current = button) : undefined}
                onStart={() => {
                  setRefusal(null);
                  setRecording(key);
                }}
                onStop={() => setRecording(null)}
              />
            </Row>
          );
        })}
      </Group>
      {hint && <p className="group-note">Click a shortcut, then press the new keys. Esc cancels.</p>}
      {refusal && (
        <p className="problem-line" role="alert">
          {refusal}
        </p>
      )}
      {notices.map((notice) => (
        <p key={notice} className="problem-line" role="alert">
          {notice}
        </p>
      ))}
    </>
  );
}
```

- [ ] **Step 5: CSS.** In `src/app.css`, after the `.keys kbd` rule:

```css
.shortcut-field { display: inline-flex; align-items: center; gap: 6px; min-width: 96px; justify-content: flex-end; padding: 3px 8px; background: var(--button); border: 1px solid var(--button-line); border-radius: 6px; font-size: 12px; }
.shortcut-field .pencil { color: var(--text-soft); width: 12px; height: 12px; }
.shortcut-field:hover { border-color: var(--accent); }
.shortcut-field.recording { border-color: var(--accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent); }
.shortcut-field kbd { font: inherit; font-size: 11px; color: var(--text-soft); border: 1px solid var(--button-line); border-radius: 4px; padding: 0 5px; }
.shortcut-reset { display: inline-flex; padding: 3px; border: none; background: none; color: var(--text-soft); }
.shortcut-reset:hover { color: var(--accent); }
.group-note { margin: 6px 2px 0; font-size: 12px; color: var(--text-soft); }
.group-title { margin: 18px 2px 6px; font-size: 13px; font-weight: 600; }
.group-title:first-child { margin-top: 4px; }
```

- [ ] **Step 6:** `npx vitest run` → 169 passed (164 + 2 + 3); tsc clean. (`SettingsWindow.tsx` still has its own copy of the recording code until Task 6.)

- [ ] **Step 7: Commit.**

```bash
git add apps/desktop/src/settings/accelerator.ts apps/desktop/src/settings/accelerator.test.ts apps/desktop/src/settings/ShortcutFields.tsx apps/desktop/src/settings/ShortcutFields.test.tsx apps/desktop/src/app.css
git commit -m "feat(desktop): the shortcut recorder: a field with a pencil, Press keys… while recording, and ↺ back to the default"
```

---

### Task 6: Settings in tabs

**Files:** Rewrite `apps/desktop/src/settings/SettingsWindow.tsx`. Create `apps/desktop/src/settings/tabs.ts`, `tabs.test.ts`, `GeneralTab.tsx`, `HighlightTab.tsx`, `VoiceTab.tsx`, `voice.ts`, `voice.test.ts`, `PermissionsTab.tsx`. Rename `UpdatesSection.tsx` → `UpdatesTab.tsx` (`git mv`) and rewrite it. Modify `CacheRow.tsx`, `apps/desktop/src-tauri/capabilities/settings.json`, `apps/desktop/src-tauri/src/lib.rs` (capability test), `apps/desktop/src/app.css`. Delete `PermissionList.tsx`.

- [ ] **Step 1: Failing tests.** `src/settings/tabs.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { asTab, TABS, tabTitle } from "./tabs";

describe("Settings' tabs", () => {
  it("are General, Highlight, Voice, Permissions and Updates", () => {
    expect(TABS.map((tab) => tab.label)).toEqual(["General", "Highlight", "Voice", "Permissions", "Updates"]);
    expect(tabTitle("voice")).toBe("Voice");
  });

  it("open at the tab Rust names (\"show-tab\"), and ignore anything else", () => {
    expect(asTab("permissions")).toBe("permissions");
    expect(asTab("updates")).toBe("updates");
    expect(asTab("reader")).toBeNull();
    expect(asTab(3)).toBeNull();
  });
});
```

`src/settings/voice.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { engineHeadline, engineTone } from "./voice";

const files = { state: "installing", step: "files", done: 312_400_000, total: 330_355_142, update: false } as const;

describe("the Voice tab's engine status", () => {
  it("is a headline in the panel's words", () => {
    expect(engineHeadline({ state: "ready", url: "u" })).toBe("Ready");
    expect(engineHeadline(files)).toBe("Setting up the voice, 312 of 330 MB");
    expect(engineHeadline({ state: "installFailed", error: "x" })).toBe("Setup failed");
  });

  it("is green when ready, blue on its way, orange waiting for the internet, red stopped or failed", () => {
    expect(engineTone({ state: "ready", url: "u" })).toBe("ok");
    expect(engineTone(files)).toBe("busy");
    expect(engineTone({ state: "starting" })).toBe("busy");
    expect(engineTone({ state: "waitingForInternet", update: false })).toBe("warn");
    expect(engineTone({ state: "stopped" })).toBe("problem");
    expect(engineTone({ state: "failed", error: "x" })).toBe("problem");
  });
});
```

In `lib.rs`'s capability test: settings may now set its title. Replace `for none in [picker, settings] { … }` with:

```rust
        assert_eq!(window_permissions(settings), ["core:window:allow-set-title"]);
        assert!(window_permissions(picker).is_empty());
```

- [ ] **Step 2: Run, see them fail.**

- [ ] **Step 3: `tabs.ts` and `voice.ts`.**

```ts
// src/settings/tabs.ts — Settings' tabs, and what each tab's component is given.
import type { HighlightSettings, Settings } from "../tauri";
import type { TabInfo } from "../ui/TabBar";

export const TABS = [
  { id: "general", label: "General", icon: "settings" },
  { id: "highlight", label: "Highlight", icon: "highlight" },
  { id: "voice", label: "Voice", icon: "voice" },
  { id: "permissions", label: "Permissions", icon: "lock" },
  { id: "updates", label: "Updates", icon: "updates" },
] as const satisfies readonly TabInfo<string>[];

export type TabId = (typeof TABS)[number]["id"];

/** The tab named by a "show-tab" event, or null for anything else. */
export function asTab(value: unknown): TabId | null {
  return TABS.find((tab) => tab.id === value)?.id ?? null;
}

/** The window's title on `tab`: the tab's name, as System Settings does. */
export function tabTitle(tab: TabId): string {
  return TABS.find((t) => t.id === tab)!.label;
}

/** What a tab gets: the settings on screen, and a way to save changes (one at a time; see saves.ts). */
export interface TabProps {
  settings: Settings;
  save: (changes: Partial<Settings>) => void;
}

/** The Highlight tab also gets its own save (built on the newest highlight), and the colour being dragged. */
export interface HighlightTabProps extends TabProps {
  saveHighlight: (changes: Partial<HighlightSettings>) => void;
  color: string | null;
  setColor: (color: string) => void;
}
```

```ts
// src/settings/voice.ts — what the Voice tab says about the engine.
import { engineSummary } from "../reading/setup";
import type { EngineStatus } from "../tauri";
import type { Tone } from "../ui/Status";

/** The engine's state as a headline, in the panel's words: "Ready", "Setting up the voice, 12 of 330 MB". */
export function engineHeadline(engine: EngineStatus): string {
  const summary = engineSummary(engine);
  return summary.charAt(0).toUpperCase() + summary.slice(1);
}

/** Its colour and icon, as the menu bar's dot: green when ready, blue on its way, orange while it waits for the
 * internet, red when it stopped or failed. */
export function engineTone(engine: EngineStatus): Tone {
  switch (engine.state) {
    case "ready":
      return "ok";
    case "installing":
    case "starting":
      return "busy";
    case "waitingForInternet":
      return "warn";
    default:
      return "problem";
  }
}
```

- [ ] **Step 4: The tabs.** `GeneralTab.tsx`:

```tsx
import { Group, Row } from "../ui/Group";
import { PanelPositionPicker } from "../ui/PanelPositionPicker";
import { Switch } from "../ui/Switch";
import { ShortcutFields } from "./ShortcutFields";
import type { TabProps } from "./tabs";

/** The shortcuts, reading (autoplay, where the panel shows) and startup. */
export function GeneralTab({ settings, save }: TabProps) {
  return (
    <>
      <h2 className="group-title">Shortcuts</h2>
      <ShortcutFields shortcuts={settings.shortcuts} unavailable={settings.unavailable} onChange={(shortcuts) => save({ shortcuts })} hint />
      <h2 className="group-title">Reading</h2>
      <Group>
        <Row label="Start reading as soon as text is picked">
          <Switch label="Start reading as soon as text is picked" checked={settings.autoplay} onChange={(autoplay) => save({ autoplay })} />
        </Row>
      </Group>
      <p className="group-label">Show the panel</p>
      <PanelPositionPicker
        value={settings.panelPosition}
        onChange={(panelPosition) => panelPosition !== settings.panelPosition && save({ panelPosition })}
      />
      <h2 className="group-title">Startup</h2>
      <Group>
        <Row label="Launch at login">
          <Switch label="Launch at login" checked={settings.launchAtLogin} onChange={(launchAtLogin) => save({ launchAtLogin })} />
        </Row>
      </Group>
    </>
  );
}
```

`HighlightTab.tsx`:

```tsx
import type { HighlightStyle } from "../tauri";
import { Group, Row } from "../ui/Group";
import { Switch } from "../ui/Switch";
import type { HighlightTabProps } from "./tabs";

const STYLES: { value: HighlightStyle; label: string }[] = [
  { value: "fill", label: "Fill" },
  { value: "underline", label: "Underline" },
  { value: "outline", label: "Outline" },
];

/** The highlight drawn over the spoken word in the app the text came from. */
export function HighlightTab({ settings, saveHighlight, color, setColor }: HighlightTabProps) {
  const { highlight } = settings;
  const off = !highlight.enabled;
  return (
    <>
      <h2 className="group-title">In the app the text came from</h2>
      <Group>
        <Row label="Highlight the spoken word">
          <Switch label="Highlight the spoken word" checked={highlight.enabled} onChange={(enabled) => saveHighlight({ enabled })} />
        </Row>
        <Row label="Style">
          <select aria-label="Style" value={highlight.style} disabled={off} onChange={(e) => saveHighlight({ style: e.target.value as HighlightStyle })}>
            {STYLES.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Colour">
          <input type="color" aria-label="Colour" value={color ?? highlight.color} disabled={off} onChange={(e) => setColor(e.target.value)} />
        </Row>
        <Row label="Show a band over the sentence">
          <Switch
            label="Show a band over the sentence"
            checked={highlight.sentenceBand}
            disabled={off}
            onChange={(sentenceBand) => saveHighlight({ sentenceBand })}
          />
        </Row>
      </Group>
    </>
  );
}
```

`VoiceTab.tsx`:

```tsx
import { EngineActions } from "../reading/EngineActions";
import { settingsActions, waitingForInternet } from "../reading/statusLine";
import type { EngineStatus, Settings } from "../tauri";
import { Group, Row } from "../ui/Group";
import { Status } from "../ui/Status";
import { CacheRow } from "./CacheRow";
import type { TabProps } from "./tabs";
import { engineHeadline, engineTone } from "./voice";

/** The speech engine (its status and actions, where it runs) and the speech it keeps. */
export function VoiceTab({ settings, save, engine }: TabProps & { engine: EngineStatus }) {
  // Changing where it runs restarts the engine, which would cancel and restart the setup: it waits until the voice is set up.
  const settingUp = engine.state === "installing";
  const failed = engine.state === "failed" || engine.state === "installFailed";
  const detail = failed ? (
    <span className="problem-text">{engine.error}</span>
  ) : engine.state === "waitingForInternet" ? (
    waitingForInternet(engine.update)
  ) : null;
  return (
    <>
      <h2 className="group-title">Speech engine</h2>
      <Group>
        <Row label={<Status tone={engineTone(engine)}>{engineHeadline(engine)}</Status>} detail={detail}>
          <EngineActions actions={settingsActions(engine)} problem={failed ? engine.problem : null} />
        </Row>
        <Row label="Runs on" detail={settingUp ? "This can be changed once the voice is set up." : null}>
          <select aria-label="Runs on" value={settings.device} disabled={settingUp} onChange={(e) => save({ device: e.target.value as Settings["device"] })}>
            <option value="auto">Auto</option>
            <option value="cpu">CPU</option>
            <option value="mps">Apple GPU</option>
          </select>
        </Row>
      </Group>
      <h2 className="group-title">Saved speech</h2>
      <CacheRow engine={engine} />
    </>
  );
}
```

`PermissionsTab.tsx`:

```tsx
import { PermissionRows } from "../permissions/PermissionRows";

/** The two permissions, as setup's Permissions step shows them. */
export function PermissionsTab() {
  return (
    <>
      <p className="tab-intro soft">Voisynk needs these to read the text you select, and the text you pick on the screen.</p>
      <PermissionRows />
    </>
  );
}
```

`git mv apps/desktop/src/settings/UpdatesSection.tsx apps/desktop/src/settings/UpdatesTab.tsx`, then make it:

```tsx
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { ReportButton } from "../report/ReportButton";
import { commands, message, type UpdateState } from "../tauri";
import { Button } from "../ui/Button";
import { Group, Row } from "../ui/Group";
import { Switch } from "../ui/Switch";
import { updateSummary } from "./updates";

/**
 * Settings' Updates tab: the version, "Check for updates automatically", and what the app knows about a newer version,
 * with Check now, Update and restart (the main button), or Retry. The menu's update item opens Settings here.
 */
export function UpdatesTab({ automatic, onAutomatic }: { automatic: boolean; onAutomatic: (on: boolean) => void }) {
  const [version, setVersion] = useState<string | null>(null);
  const [update, setUpdate] = useState<UpdateState>({ state: "unknown" });
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    let heard = false; // an event is at least as new as the first fetch's answer
    void getVersion().then((v) => live && setVersion(v), () => {});
    const stop = listen<UpdateState>("update-state", (event) => {
      heard = true;
      setUpdate(event.payload);
    });
    void stop
      .then(() => commands.updateState())
      .then((state) => live && !heard && setUpdate(state))
      .catch(() => {});
    return () => {
      live = false;
      void stop.then((unlisten) => unlisten());
    };
  }, []);

  const summary = updateSummary(update);
  const run = (action: "check" | "install") => {
    setProblem(null);
    (action === "check" ? commands.checkForUpdates() : commands.installUpdate()).catch((err) => setProblem(message(err)));
  };

  return (
    <>
      <Group>
        <Row label={`Voisynk ${version ?? ""}`} />
        <Row label="Check for updates automatically">
          <Switch label="Check for updates automatically" checked={automatic} onChange={onAutomatic} />
        </Row>
        <Row
          label={<span aria-live="polite">{summary.line}</span>}
          detail={
            summary.problem && (
              <span className="problem-text">
                {summary.problem} {update.state === "failed" && <ReportButton problem={update.problem} />}
              </span>
            )
          }
        >
          {summary.action && (
            <Button variant={summary.action.run === "install" ? "primary" : "plain"} onClick={() => run(summary.action!.run)}>
              {summary.action.label}
            </Button>
          )}
        </Row>
      </Group>
      {summary.notes && <p className="update-notes">{summary.notes}</p>}
      {problem && (
        <p className="problem-line" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
```

`CacheRow.tsx`: import `Button`, `Group`, `Row`, and replace its returned JSX with:

```tsx
    <>
      <Group>
        <Row label={summary.line}>
          <Button aria-disabled={!summary.canClear || clearing} onClick={() => void clear()}>
            {clearing ? "Clearing…" : "Clear cache"}
          </Button>
        </Row>
      </Group>
      <div role="status">
        {summary.notes.map((note) => (
          <p key={note} className="group-note">
            {note}
          </p>
        ))}
      </div>
      {summary.problem && (
        <p className="problem-line" role="alert">
          {summary.problem} <ReportButton problem={logged?.shown === summary.problem ? logged.problem : null} />
        </p>
      )}
    </>
```

- [ ] **Step 5: The shell.** `SettingsWindow.tsx` becomes:

```tsx
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { ReportButton } from "../report/ReportButton";
import { commands, logProblem, message, problemOf, type EngineStatus, type HighlightSettings, type Settings } from "../tauri";
import { TabBar } from "../ui/TabBar";
import { GeneralTab } from "./GeneralTab";
import { HighlightTab } from "./HighlightTab";
import { PermissionsTab } from "./PermissionsTab";
import { oneAtATime } from "./saves";
import { asTab, TABS, tabTitle, type TabId } from "./tabs";
import { UpdatesTab } from "./UpdatesTab";
import { VoiceTab } from "./VoiceTab";

/**
 * Settings, in five tabs: General, Highlight, Voice, Permissions and Updates. Opened for a reason (the menu's top line,
 * an update), it shows that reason's tab ("show-tab"); otherwise the one it was on. The window's title follows the tab.
 */
export function SettingsWindow() {
  const [settings, setSettings] = useState<Settings | null>(null);
  // What's on screen, at once: two quick changes each build on the one before, not on the last render.
  const latest = useRef<Settings | null>(null);
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [tab, setTab] = useState<TabId>("general");
  const [problem, setProblem] = useState<string | null>(null);
  /** The problem behind `problem`, when it can be reported. */
  const [problemId, setProblemId] = useState<number | null>(null);

  function show(next: Settings) {
    latest.current = next;
    setSettings(next);
  }

  // One save at a time: a change made while one is on its way is sent after it, on what Rust kept.
  const saves = useRef(
    oneAtATime(
      (next) => commands.updateSettings(next),
      show,
      (err) => {
        setProblem(message(err));
        setProblemId(problemOf(err));
      },
    ),
  ).current;

  useEffect(() => {
    let live = true;
    // An event heard is at least as new as the first fetch's answer, which then mustn't overwrite it.
    let heard = false;
    commands.getSettings().then(show, (err) => {
      const shown = "Couldn't load the settings. Try again.";
      void logProblem("settings-load", shown, `Couldn't load the settings: ${message(err)}`).then(setProblemId);
      setProblem(shown);
    });
    const stops = [
      listen<Settings>("settings-changed", (event) => show({ ...event.payload, ...saves.waiting() })),
      listen<EngineStatus>("engine-status", (event) => {
        heard = true;
        setEngine(event.payload);
      }),
      listen<string>("show-tab", (event) => {
        const next = asTab(event.payload);
        if (next) setTab(next);
      }),
    ];
    // Listen first, then ask: a change in between is then heard rather than lost.
    void Promise.all(stops)
      .then(() => commands.engineStatus())
      .then((status) => live && !heard && setEngine(status))
      .catch(() => {}); // the status stays at "starting" until an event arrives
    return () => {
      live = false;
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  useEffect(() => {
    void getCurrentWindow()
      .setTitle(tabTitle(tab))
      .catch(() => {});
  }, [tab]);

  function save(changes: Partial<Settings>) {
    if (!latest.current) return;
    const current = latest.current;
    show({ ...current, ...changes });
    setProblem(null);
    setProblemId(null);
    saves.save(current, changes);
  }

  function saveHighlight(changes: Partial<HighlightSettings>) {
    if (latest.current) save({ highlight: { ...latest.current.highlight, ...changes } });
  }

  // The colour picker reports every step of a drag: the colour is saved (and sent to a reading under way) once it
  // rests for 150 ms. Kept here, so switching tabs mid-drag doesn't lose it.
  const [color, setColor] = useState<string | null>(null);
  useEffect(() => {
    if (color === null) return;
    const timer = setTimeout(() => {
      saveHighlight({ color });
      setColor(null);
    }, 150);
    return () => clearTimeout(timer);
  }, [color]);

  const problemLine = problem && (
    <p className="problem-line" role="alert">
      {problem} <ReportButton problem={problemId} />
    </p>
  );
  if (!settings) return problemLine ? <div className="tab-panel">{problemLine}</div> : null;
  return (
    <div className="settings-window">
      <TabBar label="Settings" tabs={TABS} value={tab} onChange={setTab} panelId="tab-panel" />
      <div className="tab-panel" id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "general" && <GeneralTab settings={settings} save={save} />}
        {tab === "highlight" && <HighlightTab settings={settings} save={save} saveHighlight={saveHighlight} color={color} setColor={setColor} />}
        {tab === "voice" && <VoiceTab settings={settings} save={save} engine={engine} />}
        {tab === "permissions" && <PermissionsTab />}
        {tab === "updates" && <UpdatesTab automatic={settings.checkForUpdates} onAutomatic={(on) => save({ checkForUpdates: on })} />}
        {problemLine}
      </div>
    </div>
  );
}
```

`git rm apps/desktop/src/settings/PermissionList.tsx`. In `capabilities/settings.json`, add `"core:window:allow-set-title"` after `"core:default"`, and its description gains ", and its title (the tab)".

- [ ] **Step 6: CSS.** In `src/app.css`, add:

```css
/* Settings */
.settings-window { display: flex; flex-direction: column; height: 100vh; font-size: 13px; }
.tab-panel { flex: 1; overflow-y: auto; padding: 8px 20px 20px; font-size: 13px; }
.tab-intro { margin: 8px 2px 12px; }
.group-label { margin: 14px 2px 6px; }
.problem-text { color: var(--problem); }
.update-notes { margin: 8px 2px 0; white-space: pre-line; color: var(--text-soft); font-size: 12px; }
.row-control select { min-width: 110px; }
```

Delete the rules for `.settings-page`, `.settings-page h2`, `.settings-row`, `.settings-refusal`, `.settings-notes`, `.settings-hint` and `.settings-soft` if nothing uses them any more: `grep -rn "settings-page\|settings-row\|settings-refusal\|settings-notes\|settings-hint\|settings-soft\|settings-problem" apps/desktop/src --include=*.tsx` must print nothing before you delete each (`.settings-problem` may still be used: keep any rule a component still uses).

- [ ] **Step 7:** `npx vitest run` → 173 passed (169 + 2 + 2); tsc clean; `cargo test --lib` → 205 passed; `grep -rn "show-updates\|UpdatesSection\|PermissionList" apps/desktop/src` → nothing.

- [ ] **Step 8: Commit.**

```bash
git add apps/desktop/src/settings/SettingsWindow.tsx apps/desktop/src/settings/tabs.ts apps/desktop/src/settings/tabs.test.ts apps/desktop/src/settings/GeneralTab.tsx apps/desktop/src/settings/HighlightTab.tsx apps/desktop/src/settings/VoiceTab.tsx apps/desktop/src/settings/voice.ts apps/desktop/src/settings/voice.test.ts apps/desktop/src/settings/PermissionsTab.tsx apps/desktop/src/settings/UpdatesTab.tsx apps/desktop/src/settings/CacheRow.tsx apps/desktop/src/app.css apps/desktop/src-tauri/capabilities/settings.json apps/desktop/src-tauri/src/lib.rs
git rm -q apps/desktop/src/settings/PermissionList.tsx
git commit -m "feat(desktop): Settings in five tabs, in the Mac look, opening at the tab a reason names; the title follows the tab"
```

(`git mv` already staged the rename of `UpdatesSection.tsx`.)

---

### Task 7: The Highlight preview and the speech model menu

**Files:** Create `apps/desktop/src/settings/preview.ts`, `preview.test.ts`, `HighlightPreview.tsx`, `models.ts`, `menu.ts`, `menu.test.ts`, `ModelMenu.tsx`, `ModelMenu.test.tsx`. Modify `HighlightTab.tsx`, `VoiceTab.tsx`, `apps/desktop/src/app.css`.

- [ ] **Step 1: Failing tests.** `preview.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { bandStyle, wordStyle } from "./preview";

const on = { enabled: true, style: "fill", color: "#ffe066", sentenceBand: true } as const;

describe("the Highlight preview, drawn as the helper draws (Layer.swift)", () => {
  it("fills the word at 45 %, underlines it 3 pt, or outlines it 2 pt, in the colour", () => {
    expect(wordStyle(on)).toEqual({ backgroundColor: "#ffe06673", borderRadius: 3 });
    expect(wordStyle({ ...on, style: "underline" })).toEqual({
      textDecorationLine: "underline",
      textDecorationColor: "#ffe066",
      textDecorationThickness: 3,
      textUnderlineOffset: 3,
    });
    expect(wordStyle({ ...on, style: "outline", color: "#ff0000" })).toEqual({ outline: "2px solid #ff0000", outlineOffset: 1, borderRadius: 4 });
  });

  it("bands the sentence at 12 % when the band is on", () => {
    expect(bandStyle(on)).toEqual({ backgroundColor: "#ffe0661f" });
    expect(bandStyle({ ...on, sentenceBand: false })).toBeNull();
  });

  it("draws nothing when the highlight is off", () => {
    expect(wordStyle({ ...on, enabled: false })).toBeNull();
    expect(bandStyle({ ...on, enabled: false })).toBeNull();
  });
});
```

`menu.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { menuKey } from "./menu";

const closed = { open: false, active: 0 };
const open = (active: number) => ({ open: true, active });

describe("the model menu's keys", () => {
  it("open it on ↓, ↑, Return or Space, at the model in use", () => {
    for (const key of ["ArrowDown", "ArrowUp", "Enter", " "]) {
      expect(menuKey(closed, key, 3, 1)).toEqual({ state: open(1), chosen: null });
    }
    expect(menuKey(closed, "a", 3, 1)).toBeNull();
  });

  it("move with ↓ and ↑ (stopping at the ends), Home and End", () => {
    expect(menuKey(open(0), "ArrowDown", 3, 0)).toEqual({ state: open(1), chosen: null });
    expect(menuKey(open(2), "ArrowDown", 3, 0)).toEqual({ state: open(2), chosen: null });
    expect(menuKey(open(0), "ArrowUp", 3, 0)).toEqual({ state: open(0), chosen: null });
    expect(menuKey(open(1), "End", 3, 0)).toEqual({ state: open(2), chosen: null });
    expect(menuKey(open(2), "Home", 3, 0)).toEqual({ state: open(0), chosen: null });
  });

  it("choose with Return or Space, and close without choosing on Esc", () => {
    expect(menuKey(open(2), "Enter", 3, 0)).toEqual({ state: { open: false, active: 2 }, chosen: 2 });
    expect(menuKey(open(2), " ", 3, 0)).toEqual({ state: { open: false, active: 2 }, chosen: 2 });
    expect(menuKey(open(2), "Escape", 3, 0)).toEqual({ state: { open: false, active: 0 }, chosen: null });
  });
});
```

`ModelMenu.test.tsx`:

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ModelMenu } from "./ModelMenu";
import { MODELS, modelLine } from "./models";

describe("the speech model menu", () => {
  it("is a closed pop-up showing the model in use", () => {
    const html = renderToStaticMarkup(<ModelMenu models={MODELS} value="kokoro" onChoose={() => {}} />);
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain("Kokoro");
  });

  it("describes Kokoro, the only model for now", () => {
    expect(MODELS.map((model) => model.id)).toEqual(["kokoro"]);
    expect(modelLine(MODELS[0])).toBe("Natural-sounding English voices · 28 voices · 330 MB");
  });
});
```

- [ ] **Step 2: Run, see them fail.**

- [ ] **Step 3: The code.** `preview.ts`:

```ts
// The Highlight tab's preview: the spoken word and its sentence drawn as the helper draws them over the app's text
// (adapters/macos Layer.swift): a fill at 45 % of the colour, a 3 pt underline, or a 2 pt outline; the band at 12 %.
import type { CSSProperties } from "react";
import type { HighlightSettings } from "../tauri";

/** The word's style, or null when the highlight is off. */
export function wordStyle(highlight: HighlightSettings): CSSProperties | null {
  if (!highlight.enabled) return null;
  switch (highlight.style) {
    case "fill":
      return { backgroundColor: `${highlight.color}73`, borderRadius: 3 };
    case "underline":
      return { textDecorationLine: "underline", textDecorationColor: highlight.color, textDecorationThickness: 3, textUnderlineOffset: 3 };
    case "outline":
      return { outline: `2px solid ${highlight.color}`, outlineOffset: 1, borderRadius: 4 };
  }
}

/** The sentence band's style, or null when there's no band. */
export function bandStyle(highlight: HighlightSettings): CSSProperties | null {
  return highlight.enabled && highlight.sentenceBand ? { backgroundColor: `${highlight.color}1f` } : null;
}
```

`HighlightPreview.tsx`:

```tsx
import type { HighlightSettings } from "../tauri";
import { bandStyle, wordStyle } from "./preview";

/** One line, "Voisynk reads each word aloud.", with "reads" highlighted as the settings say, changing as they do. */
export function HighlightPreview({ highlight }: { highlight: HighlightSettings }) {
  return (
    <p className="highlight-preview">
      <span style={bandStyle(highlight) ?? undefined}>
        Voisynk <span style={wordStyle(highlight) ?? undefined}>reads</span> each word aloud.
      </span>
    </p>
  );
}
```

`models.ts`:

```ts
/** A speech model Voisynk can read with. */
export interface SpeechModel {
  id: string;
  name: string;
  description: string;
  voices: number;
  size: string;
}

/** The models offered: Kokoro alone for now. Choosing, downloading and removing others is its own project. */
export const MODELS: SpeechModel[] = [{ id: "kokoro", name: "Kokoro", description: "Natural-sounding English voices", voices: 28, size: "330 MB" }];

/** The line under the menu: "Natural-sounding English voices · 28 voices · 330 MB". */
export function modelLine(model: SpeechModel): string {
  return `${model.description} · ${model.voices} voices · ${model.size}`;
}
```

`menu.ts`:

```ts
/** A pop-up menu: whether its list shows, and the option the keys are on. */
export interface MenuState {
  open: boolean;
  active: number;
}

/**
 * What a key does to a pop-up menu of `count` options, `selected` being the one in use: closed, ↓ ↑ Return and Space
 * open it at the one in use; open, ↓ and ↑ move (stopping at the ends), Home and End jump, Return and Space choose,
 * Esc closes without choosing. Null: the key isn't the menu's.
 */
export function menuKey(menu: MenuState, key: string, count: number, selected: number): { state: MenuState; chosen: number | null } | null {
  if (!menu.open) {
    return ["ArrowDown", "ArrowUp", "Enter", " "].includes(key) ? { state: { open: true, active: selected }, chosen: null } : null;
  }
  const at = (active: number) => ({ state: { open: true, active }, chosen: null });
  switch (key) {
    case "ArrowDown":
      return at(Math.min(menu.active + 1, count - 1));
    case "ArrowUp":
      return at(Math.max(menu.active - 1, 0));
    case "Home":
      return at(0);
    case "End":
      return at(count - 1);
    case "Enter":
    case " ":
      return { state: { open: false, active: menu.active }, chosen: menu.active };
    case "Escape":
      return { state: { open: false, active: selected }, chosen: null };
    default:
      return null;
  }
}
```

`ModelMenu.tsx`:

```tsx
import { useId, useState } from "react";
import { Icon } from "../ui/Icon";
import { menuKey, type MenuState } from "./menu";
import type { SpeechModel } from "./models";

/**
 * The speech model, as a pop-up of our own (a native <select> couldn't later show a download's progress or a remove
 * button): a button showing the model in use, and a list moved through with the keys (menu.ts). Focus stays on the
 * button; the list follows it with aria-activedescendant.
 */
export function ModelMenu({ models, value, onChoose }: { models: SpeechModel[]; value: string; onChoose: (id: string) => void }) {
  const listId = useId();
  const selected = Math.max(
    0,
    models.findIndex((model) => model.id === value),
  );
  const [menu, setMenu] = useState<MenuState>({ open: false, active: selected });
  const choose = (index: number) => {
    setMenu({ open: false, active: index });
    if (models[index].id !== value) onChoose(models[index].id);
  };
  return (
    <div className="model-menu">
      <button
        type="button"
        role="combobox"
        className="menu-button"
        aria-label="Speech model"
        aria-haspopup="listbox"
        aria-expanded={menu.open}
        aria-controls={listId}
        aria-activedescendant={menu.open ? `${listId}-${menu.active}` : undefined}
        onClick={() => setMenu(menu.open ? { ...menu, open: false } : { open: true, active: selected })}
        onBlur={() => setMenu((now) => ({ ...now, open: false }))}
        onKeyDown={(event) => {
          const step = menuKey(menu, event.key, models.length, selected);
          if (!step) return;
          event.preventDefault();
          if (step.chosen !== null) choose(step.chosen);
          else setMenu(step.state);
        }}
      >
        <span>{models[selected].name}</span>
        <Icon name="chevronDown" />
      </button>
      {menu.open && (
        <ul className="menu-list" role="listbox" id={listId} aria-label="Speech models">
          {models.map((model, i) => (
            <li
              key={model.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === selected}
              className={i === menu.active ? "active" : undefined}
              onMouseDown={(event) => event.preventDefault()} // keep the focus on the button
              onClick={() => choose(i)}
            >
              <span>{model.name}</span>
              {i === selected && (
                <span className="menu-note">
                  <Icon name="check" /> In use
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
```

In `HighlightTab.tsx`, import `HighlightPreview` and add after the `</Group>`:

```tsx
      <h2 className="group-title">Preview</h2>
      <HighlightPreview highlight={{ ...highlight, color: color ?? highlight.color }} />
```

In `VoiceTab.tsx`, import `ModelMenu` and `MODELS, modelLine`, and add after `<CacheRow engine={engine} />`:

```tsx
      <h2 className="group-title">Speech model</h2>
      <Group>
        <Row label="Model" detail={modelLine(MODELS[0])}>
          <ModelMenu models={MODELS} value={MODELS[0].id} onChoose={() => {}} />
        </Row>
      </Group>
```

CSS, in `src/app.css`:

```css
.highlight-preview { margin: 0; padding: 14px 16px; background: var(--group); border: 1px solid var(--line); border-radius: 9px; font-size: 17px; line-height: 1.6; }
.model-menu { position: relative; }
.menu-button { display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px 3px 10px; background: var(--button); border: 1px solid var(--button-line); border-radius: 6px; }
.menu-button:focus-visible { outline: 3px solid color-mix(in srgb, var(--accent) 45%, transparent); outline-offset: 1px; }
.menu-list { position: absolute; right: 0; top: calc(100% + 4px); z-index: 1; min-width: 200px; margin: 0; padding: 4px; list-style: none; background: var(--group); border: 1px solid var(--line); border-radius: 8px; box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18); }
.menu-list li { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 5px 8px; border-radius: 5px; cursor: default; }
.menu-list li.active { background: var(--accent); color: #fff; }
.menu-note { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--text-soft); }
.menu-list li.active .menu-note { color: inherit; }
```

- [ ] **Step 4:** `npx vitest run` → 181 passed (173 + 3 + 3 + 2); tsc clean.

- [ ] **Step 5: Commit.**

```bash
git add apps/desktop/src/settings/preview.ts apps/desktop/src/settings/preview.test.ts apps/desktop/src/settings/HighlightPreview.tsx apps/desktop/src/settings/models.ts apps/desktop/src/settings/menu.ts apps/desktop/src/settings/menu.test.ts apps/desktop/src/settings/ModelMenu.tsx apps/desktop/src/settings/ModelMenu.test.tsx apps/desktop/src/settings/HighlightTab.tsx apps/desktop/src/settings/VoiceTab.tsx apps/desktop/src/app.css
git commit -m "feat(desktop): a Highlight preview that follows the settings, and the speech model menu with Kokoro"
```

---

### Task 8: Setup's Shortcuts step

**Files:** Create `apps/desktop/src/welcome/ShortcutsStep.tsx`. Modify `apps/desktop/src/welcome/steps.ts`, `steps.test.ts`, `useSetup.ts`, `Setup.tsx`, `apps/desktop/src/settings/saves.ts`, `saves.test.ts`, `apps/desktop/src-tauri/capabilities/welcome.json`, `apps/desktop/src-tauri/src/lib.rs`.

- [ ] **Step 1: Failing tests.** In `steps.test.ts`: the first test becomes

```ts
  it("are Welcome, Permissions, Panel, Shortcuts and Try it", () => {
    expect(STEPS).toEqual(["welcome", "permissions", "panel", "shortcuts", "try"]);
    expect(stepCount(1)).toBe("Step 2 of 5");
  });
```

in "offer Back after the first…" add `expect(footer(3, ready)).toEqual({ back: true, forward: "Continue" });`, and in "end with Finish…" every `footer(3, …)` becomes `footer(4, …)`.

In `saves.test.ts`, import `refusal` and add:

```ts
describe("refusal", () => {
  it("is what Rust said when it refused a save, and null for any other failure", () => {
    const refused = { error: "Both shortcuts can't be the same. Choose another one.", problem: null, settings: {} };
    expect(refusal(refused)).toBe("Both shortcuts can't be the same. Choose another one.");
    expect(refusal("the window went away")).toBeNull();
    expect(refusal(new Error("x"))).toBeNull();
  });
});
```

In `lib.rs`'s capability test, the welcome list gains `"pause_shortcuts"` (after `"open_report"`) and `"resume_shortcuts"` (after `"restart_engine"`), keeping it sorted.

- [ ] **Step 2: Run, see them fail.**

- [ ] **Step 3: The code.** `steps.ts`: `export const STEPS = ["welcome", "permissions", "panel", "shortcuts", "try"] as const;` (delete the "Phase 2 adds" comment).

`saves.ts`: its import becomes `import { message, type Settings } from "../tauri";`, and after `kept` add:

```ts
/** What Rust said when it refused a save (update_settings' Refusal, in plain words), or null for any other failure. */
export function refusal(err: unknown): string | null {
  return kept(err) ? message(err) : null;
}
```

`useSetup.ts`:
  - The saves import becomes `import { oneAtATime, refusal } from "../settings/saves";` (`type Settings` is already imported from `../tauri`).
  - In `SetupState`, replace `savePanelPosition` with:

```ts
  /** Save `changes` from the Panel or Shortcuts step: shown at once, sent one at a time (the last change winning). */
  save: (step: "panel" | "shortcuts", changes: Partial<Settings>) => void;
  /** Forget the last failed save (a new step shows). */
  clearSaveProblem: () => void;
```

  and `saveProblem`'s doc becomes `/** The last save failed: what to say, and the problem it was logged as. */`.
  - Replace the queue and `savePanelPosition` with:

```ts
  /** Which step the last save came from: a failure that Rust didn't explain says what couldn't be saved. */
  const saving = useRef<"panel" | "shortcuts">("panel");
  // One queue for the window's life: a choice waiting to be sent stays on screen over what an event brings meanwhile.
  const [saves] = useState(() =>
    oneAtATime(commands.updateSettings, show, (err) => {
      logDetail(message(err));
      const fallback = saving.current === "panel" ? "Couldn't save where the panel shows. Try again." : "Couldn't save the shortcut. Try again.";
      setSaveProblem({ shown: refusal(err) ?? fallback, problem: problemOf(err) });
    }),
  );
```

```ts
  const save = (step: "panel" | "shortcuts", changes: Partial<Settings>) => {
    if (!latest.current) return;
    saving.current = step;
    setSaveProblem(null);
    show({ ...latest.current, ...changes }); // shown at once; a refusal puts back what Rust kept
    saves.save(latest.current, changes);
  };
```

  - The return becomes `return { engine, settings, save, clearSaveProblem: () => setSaveProblem(null), saveProblem, problem: statusProblem ?? settingsProblem, readings };`, and drop the now-unused `Choice` import.

`ShortcutsStep.tsx`:

```tsx
import type { Shown } from "../reading/statusLine";
import { ReportButton } from "../report/ReportButton";
import { ShortcutFields } from "../settings/ShortcutFields";
import type { Settings, Shortcuts } from "../tauri";

/** The two shortcuts, each changed by clicking it and pressing new keys (the recorder Settings uses too). When another
 * app has one's keys, it says so under them. */
export function ShortcutsStep({
  settings,
  save,
  problem,
}: {
  settings: Settings | null;
  save: (next: Shortcuts) => void;
  problem: Shown | null;
}) {
  const heading = (
    <>
      <h2 id="step-title" tabIndex={-1} aria-describedby="step-count">
        Your shortcuts
      </h2>
      <p className="soft">Press these in any app. Click a shortcut to change it.</p>
    </>
  );
  if (!settings) return heading;
  return (
    <>
      {heading}
      <ShortcutFields shortcuts={settings.shortcuts} unavailable={settings.unavailable} onChange={save} />
      {problem && (
        <p className="setup-problem" role="alert">
          {problem.shown} <ReportButton problem={problem.problem} />
        </p>
      )}
    </>
  );
}
```

`Setup.tsx`:
  - `const { engine, settings, save, clearSaveProblem, saveProblem, problem, readings } = useSetup();`
  - The doc comment's "Welcome, Permissions, Panel, Try it" becomes "Welcome, Permissions, Panel, Shortcuts, Try it".
  - In the index effect, first line: `clearSaveProblem(); // a failed save belongs to the step it was made on`.
  - `import { ShortcutsStep } from "./ShortcutsStep";`, the Panel line becomes `<PanelStep settings={settings} save={(next) => save("panel", { panelPosition: next })} problem={saveProblem} />`, and after it:

```tsx
        {step === "shortcuts" && <ShortcutsStep settings={settings} save={(next) => save("shortcuts", { shortcuts: next })} problem={saveProblem} />}
```

`capabilities/welcome.json`: add `"allow-pause-shortcuts"` and `"allow-resume-shortcuts"`; its description becomes "The setup window: the voice's progress and controls, the permissions, where the panel shows, the shortcuts, and finishing setup."

`lib.rs`, in `on_window_event`, the shortcuts backstop covers setup too:

```rust
            // A pause outlives no window: Settings or setup closing while it records a shortcut brings them back.
            if matches!(window.label(), "settings" | "welcome") && matches!(event, WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed) {
                register_shortcuts(window.app_handle());
            }
```

- [ ] **Step 4:** `npx vitest run` → 182 passed (181 + the refusal test; the steps tests change, not grow); tsc clean; `cargo test --lib` → 205 passed; clippy 0.

- [ ] **Step 5: Commit.**

```bash
git add apps/desktop/src/welcome/ShortcutsStep.tsx apps/desktop/src/welcome/steps.ts apps/desktop/src/welcome/steps.test.ts apps/desktop/src/welcome/useSetup.ts apps/desktop/src/welcome/Setup.tsx apps/desktop/src/settings/saves.ts apps/desktop/src/settings/saves.test.ts apps/desktop/src-tauri/capabilities/welcome.json apps/desktop/src-tauri/src/lib.rs
git commit -m "feat(desktop): setup's Shortcuts step, with the same recorder as Settings"
```

---

### Task 9: Every suite, the check on the user's Mac, and the decision log

**Files:** Modify `TECHNICAL_DECISION.md`, `docs/superpowers/specs/2026-11-17-ui-pass-design.md` (status line), and `README.md` only if it mentions the Voisynk window or "next to the pointer".

- [ ] **Step 1: Every suite.**

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/ui-pass-2
(cd core && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
(cd interfaces/browser && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result")
(cd apps/desktop/src-tauri && cargo clippy --all-targets 2>&1 | grep -c "^warning"; cargo build 2>&1 | grep -c "^warning")
(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)
grep -n -i "voisynk window\|open voisynk window\|next to the pointer" README.md
```

Expected: core 359, desktop 182 and `tsc ok`, browser 19, Rust 205, clippy and build `0` and `0`, Swift 145. If the README names the Voisynk window or "next to the pointer", take that out of the sentence (one line).

- [ ] **Step 2: The user's check on the Mac.** Quit any installed Voisynk and the main checkout's `tauri dev` (port 1420), then `cd apps/desktop && npx tauri dev` from this worktree.

1. **Settings in tabs:** open Settings… from the menu. Five tabs with icons; it opens on General; the window's title says the tab. Click each tab, then use ← and → on the tab bar: the tab and the title follow.
2. **The recorder (General):** hover a shortcut: its border turns blue and "Click to change" shows. Click it: "Press keys…" and Esc. Press ⌃⌥R: it's saved and a ↺ appears beside it. Press R alone on another try: the reason shows under the group. Esc cancels. Click ↺: ⌥Space is back. ⌃⌥R (or whatever you set) works in another app.
3. **General's other rows:** the autoplay and Launch at login switches, and the panel pictures (choose Top right, read something: the panel shows top right).
4. **Highlight:** the preview's "reads" follows Fill, Underline and Outline, the colour (while dragging), and the band switch; with the highlight off it's plain.
5. **Voice:** the status has an icon (green when ready); Restart engine shows blue "Starting" with its icon, then green. Runs on, Clear cache. The model menu opens with a click or ↓, shows Kokoro with "In use", and closes with Esc.
6. **Permissions:** the same rows as setup. Turn Accessibility off for the app running `tauri dev` (with setup finished), press ⌥Space on some text: the menu's orange line "Accessibility isn't allowed. Open Settings…" opens Settings **at Permissions**.
7. **Updates:** the version, the switch, the status line and Check now.
8. **Setup's Shortcuts step:** set `"setup": "started"` in `~/Library/Application Support/dev.voisynk.desktop/settings.json` (Voisynk quit), launch. The steps say "of 5"; step 4 is "Your shortcuts". Change one there; it works in another app afterwards.
9. **"Next to the pointer" goes:** with Voisynk quit, set `"panelPosition": "pointer"` in the same file, launch: General shows "Next to the text" chosen, and the other settings are as they were.
10. **The Voisynk window goes:** the menu has no "Open Voisynk window…"; Read clipboard still reads.
11. **Light and dark:** every tab readable in both.

Then say what each step showed.

- [ ] **Step 3: The decision log** (append to `TECHNICAL_DECISION.md`, after §34). Fill in **Checked on the user's Mac** and **Found while checking** from Step 2.

```markdown

# 35. The UI pass, phase 2a: Settings in tabs, the shortcut recorder, and two removals (2026-11-20)

Spec: `docs/superpowers/specs/2026-11-17-ui-pass-design.md` §5, §6, §8, §10, §11; plan: `docs/superpowers/plans/2026-11-20-ui-pass-phase-2a.md`. Phase 2 was split in two (the user's choice): 2b is the frosted panel, the picker and the last of the old style.

- **Settings in five tabs** (General, Highlight, Voice, Permissions, Updates), one component each, in the shared parts, with switches (`role="switch"`) for the checkboxes and a tab bar that moves with ← and →. The window's title follows the tab. Opened for a reason it shows that tab: Rust sends `"show-tab"` (the menu's Accessibility line → Permissions, a failed setup → Voice, a shortcut another app has → General, an update → Updates); otherwise it keeps the tab it was on.
- **The shortcut recorder**, shared by Settings and setup's new Shortcuts step (setup has five steps): a field with a pencil and "Click to change", "Press keys…" and Esc while recording, ↺ back to the default. The refusals and "used by another app" show under the group, in one wording for both windows. Setup's window may pause the shortcuts now, and closing it brings them back, as Settings.
- **The menu bar dot turns orange** when another app has a shortcut's keys ("⌥Space is used by another app. Open Settings…"), once setup is finished, as Accessibility.
- **The Highlight tab's preview** draws "reads" as the helper does (Layer.swift's fill, underline and outline, and the band). **The speech model** is a pop-up of our own with Kokoro alone, ready for the multi-model project.
- **"Next to the pointer" goes:** a saved `"pointer"` reads as next to the text (a serde alias), keeping the rest of the settings. **The Voisynk window goes**, with Open… and its file dialog (`open_text_file`, `tauri-plugin-dialog`); Read clipboard stays.
- **Checked on the user's Mac** through `tauri dev`: (from the plan's Task 9 Step 2)
- **Found while checking:** (from Task 9 Step 2)

**Still open:**
- Phase 2b: the frosted panel with icons, the picker's new hint, removing the last of the old style.
- Rough edges, next batch: "Next to the text" covering the text.
- The new logo, and the icon moving while reading.
- From earlier sections: text in two columns; the installed engine's slower first piece on the Apple GPU; `npm run release` doesn't check for the Sentry key; native crash stacks; the Developer ID and notarization; the clean-Mac test; Intel, Windows and Linux; the GitHub token before the first real release.
```

- [ ] **Step 4: The spec's status.** In `docs/superpowers/specs/2026-11-17-ui-pass-design.md`, the status line becomes:

```markdown
> Status: Phase 1 built (decision log §34); phase 2a built (plan `docs/superpowers/plans/2026-11-20-ui-pass-phase-2a.md`, decision log §35); phase 2b next.
```

- [ ] **Step 5: Commit.**

```bash
git add TECHNICAL_DECISION.md docs/superpowers/specs/2026-11-17-ui-pass-design.md
git add README.md   # only if Step 1 changed it
git commit -m "docs: decision log §35, the UI pass's phase 2a, with what the Mac check found"
```
