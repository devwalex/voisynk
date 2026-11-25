# Remove "Next to the Text" — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The panel shows only in one of the four screen corners, bottom right by default; a saved "Next to the text" loads as bottom right.

**Architecture:** `PanelPosition` loses `Text` (serde reads `"text"` and `"pointer"` as `BottomRight`, the new default). `placement::place` places a corner and returns a `Spot` with the edges it keeps as it grows; `show_panel` no longer takes the text's place. The setup and Settings picker shows the four corners in one row.

**Tech Stack:** Rust (Tauri 2), cargo test; React + TypeScript, Vitest.

Spec: `docs/superpowers/specs/2026-11-25-panel-placement-design.md`. The branch first built a smarter "Next to the text" and reverted it (`e300ee0`, `a830fc7`); this plan starts from the code as it was before that.

**House rules:** hand-formatted at about 140 columns (no Prettier, no rustfmt over files); stage files by name, never `git add -A`; never commit `adapters/speech/kokoro/.venv`; commit messages carry no Co-Authored-By or other attribution lines.

---

### Task 1: Corners only, in Rust

**Files:**
- Modify: `apps/desktop/src-tauri/src/placement.rs`
- Modify: `apps/desktop/src-tauri/src/settings.rs` (the default, around line 119, and two tests around lines 237–255)
- Modify: `apps/desktop/src-tauri/src/lib.rs` (`show_panel`, `read_in_panel` and their callers)

- [ ] **Step 1: The tests.**

In `placement.rs`'s `mod tests`:
1. Delete `goes_just_below_the_text`, `goes_above_the_text_when_there_is_no_room_below`, `stays_on_the_display_horizontally`, `goes_next_to_the_pointer_without_a_text_position`, `follows_the_text`, `grows_up_in_a_bottom_corner_and_above_the_text` and `works_on_a_second_display`, and the `DISPLAY` const and `text` helper.
2. In `a_resized_window_keeps_its_right_edge_in_a_right_corner`, delete its last two lines (the `grows_left(...)` asserts).
3. Replace `puts_the_panel_in_a_corner_of_the_usable_area` and `names_positions_in_kebab_case` with:

```rust
    #[test]
    fn puts_the_panel_in_a_corner_of_the_usable_area() {
        let work = Rect { x: 0.0, y: 25.0, width: 1440.0, height: 800.0 }; // below the menu bar, above the Dock
        let spot = |x, y, grows_up, grows_left| Spot { x, y, grows_up, grows_left };
        // A bottom corner grows up, a right one left.
        assert_eq!(place(PanelPosition::TopLeft, PANEL, work), spot(16.0, 41.0, false, false));
        assert_eq!(place(PanelPosition::TopRight, PANEL, work), spot(1004.0, 41.0, false, true));
        assert_eq!(place(PanelPosition::BottomLeft, PANEL, work), spot(16.0, 609.0, true, false));
        assert_eq!(place(PanelPosition::BottomRight, PANEL, work), spot(1004.0, 609.0, true, true));
    }

    #[test]
    fn puts_the_panel_in_a_corner_of_a_second_display() {
        let second = Rect { x: 1440.0, y: -200.0, width: 1920.0, height: 1080.0 };
        assert_eq!(place(PanelPosition::BottomRight, PANEL, second), Spot { x: 2924.0, y: 664.0, grows_up: true, grows_left: true });
    }

    #[test]
    fn names_positions_in_kebab_case_and_reads_next_to_the_text_as_the_bottom_right() {
        assert_eq!(serde_json::to_value(PanelPosition::BottomRight).unwrap(), serde_json::json!("bottom-right"));
        assert_eq!(serde_json::from_value::<PanelPosition>(serde_json::json!("top-left")).unwrap(), PanelPosition::TopLeft);
        // "Next to the text" ("text", and "pointer" before the UI pass) was removed before launch.
        for removed in ["text", "pointer"] {
            assert_eq!(serde_json::from_value::<PanelPosition>(serde_json::json!(removed)).unwrap(), PanelPosition::BottomRight);
        }
        assert_eq!(PanelPosition::default(), PanelPosition::BottomRight);
    }
```

Keep `PANEL` (`(420.0, 200.0)`), `a_window_that_grows_is_kept_inside_the_usable_area`, both `resized` tests (less the two lines) and the three pointer tests.

In `settings.rs`'s tests, replace `next_to_the_pointer_loads_as_next_to_the_text_keeping_the_rest` with:

```rust
    #[test]
    fn next_to_the_text_loads_as_the_bottom_right_keeping_the_rest() {
        // "Next to the text" ("text", and "pointer" before the UI pass) was removed before launch: a settings file that
        // has it still loads, and only it changes.
        for removed in ["text", "pointer"] {
            let settings = from_stored(Some(json!({ "panelPosition": removed, "autoplay": false })));
            assert_eq!(settings.panel_position, PanelPosition::BottomRight);
            assert!(!settings.autoplay);
        }
    }
```

and in `has_the_documented_defaults`, `assert_eq!(settings.panel_position, PanelPosition::Text);` becomes `assert_eq!(settings.panel_position, PanelPosition::BottomRight);`.

- [ ] **Step 2: Run them and see them fail.**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep -E "^error" | head`
Expected: compile errors (`Spot` not found; `place` takes 5 arguments).

- [ ] **Step 3: `placement.rs`.**

1. The module doc's first line becomes `//! Where the floating panel goes: a corner of the screen.`
2. Replace the `PanelPosition` enum (with its doc and attributes) by:

```rust
/// Where the panel goes (a setting): a corner of the screen. "Next to the text" ("text", and "pointer" before the UI
/// pass) was removed before launch, as it often covered the text it read: both read as the bottom right, the default.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PanelPosition {
    TopLeft,
    TopRight,
    BottomLeft,
    #[default]
    #[serde(alias = "text", alias = "pointer")]
    BottomRight,
}
```

3. Delete `GAP`, `POINTER_OFFSET`, `place_panel`, `place`, `grows_up` and `grows_left`. Keep `MARGIN`, `fit_inside`, `resized`, `clamp` and `pointer_in_points`. After `MARGIN`, add:

```rust
/// Where the panel goes, and which edges it keeps as it changes size.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub x: f64,
    pub y: f64,
    /// Keeps its bottom edge as it changes height (a bottom corner), rather than its top.
    pub grows_up: bool,
    /// Keeps its right edge as it changes width (a right corner), rather than its left.
    pub grows_left: bool,
}

/// The panel in the corner `position`, `size` (width, height): MARGIN inside `work_area`, the usable part of the screen
/// (without the menu bar and Dock), and kept within it.
pub fn place(position: PanelPosition, size: (f64, f64), work_area: Rect) -> Spot {
    let (width, height) = size;
    let right = matches!(position, PanelPosition::TopRight | PanelPosition::BottomRight);
    let bottom = matches!(position, PanelPosition::BottomLeft | PanelPosition::BottomRight);
    let x = if right { work_area.right() - width - MARGIN } else { work_area.x + MARGIN };
    let y = if bottom { work_area.bottom() - height - MARGIN } else { work_area.y + MARGIN };
    let (x, y) = fit_inside((x, y), size, work_area);
    Spot { x, y, grows_up: bottom, grows_left: right }
}
```

4. `fit_inside`'s doc: if it mentions the text, reword it to `/// Top-left corner that keeps a window of `size` at `position` inside `area`, moving it as little as possible.` Otherwise leave it.

- [ ] **Step 4: `settings.rs`.** In `impl Default for Settings`, `panel_position: PanelPosition::Text,` becomes `panel_position: PanelPosition::BottomRight,`.

- [ ] **Step 5: `lib.rs`.**

1. `show_panel` loses its `anchor` parameter: `fn show_panel(app: &AppHandle, bar: bool)`. Its doc's first line becomes `/// Show the panel in its corner of the screen the pointer is on, without taking focus from the app. `bar`:` (keep the rest of the doc). In its body, delete the `let (cx, cy) = …` line and the `// Corners use the screen the pointer is on; …` comment, and replace the lines from `let (_, work_area) = if position == …` through `let _ = panel.set_position(LogicalPosition::new(x, y));` with:

```rust
    let (_, work_area) = display_at(app, pointer.0, pointer.1);
    let spot = place(position, size, work_area);
    app.state::<AppState>().panel_grows_up.store(spot.grows_up, Ordering::SeqCst);
    app.state::<AppState>().panel_grows_left.store(spot.grows_left, Ordering::SeqCst);
    let _ = panel.set_position(LogicalPosition::new(spot.x, spot.y));
```

2. `read_in_panel` loses its `anchor: Option<Rect>` parameter, and calls `show_panel(app, highlight.is_some())`. Its doc's first line: `/// Show the panel with `text` to read (its words going to highlight session `highlight`, if any: the` (it said "next to `anchor`").
3. The callers: `show_panel(app, None, false)` becomes `show_panel(app, false)`; `read_in_panel(&app, selection.text, selection.app, selection.bounds, "Nothing selected", session)` drops `selection.bounds`; `read_in_panel(app, text, "Clipboard".into(), None, …)` drops `None`; `read_in_panel(&app, capture.text, "Screen".into(), Some(area), …)` drops `Some(area)`.
4. Run `grep -n "anchor\|PanelPosition::Text\|place_panel\|grows_up(\|grows_left(\|next to the pointer\|next to the text" src/*.rs` and fix any comment or code still about placing the panel by the text. `area` in the screen-pick code is still used for the pick itself; leave it. If `helper::Selection`'s `bounds` field is now never read and the build warns, put `#[allow(dead_code)] // The helper reports it; the panel no longer uses it.` on that field; don't remove it.

- [ ] **Step 6: Run the tests, clippy and the build.**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result"; cargo clippy --all-targets 2>&1 | grep -cE "^(warning|error)"; cargo build 2>&1 | grep -cE "^(warning|error)"`
Expected: `test result: ok. 203 passed` (209 − 7 deleted + 1 added), then `0` and `0`.

- [ ] **Step 7: Commit.**

```bash
git add apps/desktop/src-tauri/src/placement.rs apps/desktop/src-tauri/src/settings.rs apps/desktop/src-tauri/src/lib.rs
git commit -m "feat(desktop): the panel shows in a corner, bottom right by default; next to the text is gone"
```

(If Step 5.4 touched `apps/desktop/src-tauri/src/helper.rs`, add it by name too.)

### Task 2: The four corners on screen

**Files:**
- Modify: `apps/desktop/src/tauri.ts:48-49`, `apps/desktop/src/ui/positions.ts`, `apps/desktop/src/ui/PanelPositionPicker.tsx`, `apps/desktop/src/app.css` (the "panel positions" block, around lines 255–280), `apps/desktop/src/panel/Panel.tsx:17` (a comment)
- Test: `apps/desktop/src/ui/positions.test.ts`, `apps/desktop/src/ui/ui.test.tsx` (the `PanelPositionPicker` describe block)

- [ ] **Step 1: The tests.**

`positions.test.ts`, the whole `describe` becomes:

```ts
describe("the panel positions", () => {
  it("are the four corners", () => {
    expect(POSITIONS.map((p) => p.label)).toEqual(["Top left", "Top right", "Bottom left", "Bottom right"]);
  });

  it("move with the arrow keys, round from the last to the first", () => {
    expect(moved("top-left", "ArrowRight")).toBe("top-right");
    expect(moved("top-left", "ArrowDown")).toBe("top-right");
    expect(moved("top-right", "ArrowLeft")).toBe("top-left");
    expect(moved("top-left", "ArrowUp")).toBe("bottom-right");
    expect(moved("bottom-right", "ArrowRight")).toBe("top-left");
  });

  it("leave other keys alone", () => {
    expect(moved("top-left", "Enter")).toBeNull();
    expect(moved("top-left", " ")).toBeNull();
  });
});
```

`ui.test.tsx`, the two `PanelPositionPicker` tests become:

```tsx
  it("is a radio group of four pictures, the chosen one checked and the only one in the tab order", () => {
    const html = renderToStaticMarkup(<PanelPositionPicker value="top-right" onChange={() => {}} />);
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/role="radio"/g)).toHaveLength(4);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-checked="true" tabindex="0" class="position on"[^>]*><span class="screen at-top-right"/);
    expect(html.match(/tabindex="-1"/g)).toHaveLength(3);
  });

  it("names each picture by its label", () => {
    const html = renderToStaticMarkup(<PanelPositionPicker value="top-right" onChange={() => {}} />);
    expect(html).toContain('<span class="position-name">Bottom right</span>');
    expect(html).not.toContain("aria-describedby");
  });
```

- [ ] **Step 2: Run them and see them fail.**

Run: `cd apps/desktop && npx vitest run src/ui 2>&1 | grep -E "Tests |FAIL"`
Expected: failures in `positions.test.ts` and `ui.test.tsx` (five positions, "Next to the text").

- [ ] **Step 3: The code.**

`tauri.ts` lines 48–49:

```ts
/** Where the panel goes: a corner of the screen. */
export type PanelPosition = "top-left" | "top-right" | "bottom-left" | "bottom-right";
```

`positions.ts`: line 1 becomes `// Where the panel shows, as setup's Panel step and Settings' General tab offer it: a corner of the screen.`, and `POSITIONS` becomes:

```ts
export const POSITIONS: { value: Choice; label: string }[] = [
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];
```

`PanelPositionPicker.tsx`:
1. The doc becomes `/** The four corners the panel can show in, each a tiny screen with the panel drawn there. A radio group:` (second line unchanged).
2. Remove `useId` from the import and the `const detailId = useId();` line.
3. Remove the `aria-describedby={…}` prop, the `{position.value === "text" && (…)}` block (the three text lines), and the `{position.detail && …}` line.

`app.css`, in the "panel positions" block:
1. The comment becomes `/* The panel positions (src/ui/PanelPositionPicker): a tiny screen for each corner, the panel drawn there */`.
2. `.positions`'s `grid-template-columns: repeat(3, 1fr)` becomes `repeat(2, 1fr)`.
3. Delete the `.position-detail { … }` rule, `.screen.at-text .mini-panel { … }`, the four `.screen .text-line…` rules, and `.screen .text-line { … }` inside the dark-mode block.

`Panel.tsx` line 17: `reads what was picked in another app, next to it.` becomes `reads what was picked in another app, in a corner of the screen.` (keep the rest of the comment).

Then run `grep -rn '"text"\|Next to the text\|next to the text\|position-detail\|text-line\|at-text' src` from `apps/desktop` and fix anything left about the removed position (ignore `format: "text"` and unrelated uses of the word).

- [ ] **Step 4: Run every desktop test and the types.**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: `Tests  207 passed (207)` and `tsc ok`.

- [ ] **Step 5: Commit.**

```bash
git add apps/desktop/src/tauri.ts apps/desktop/src/ui/positions.ts apps/desktop/src/ui/positions.test.ts apps/desktop/src/ui/PanelPositionPicker.tsx apps/desktop/src/ui/ui.test.tsx apps/desktop/src/app.css apps/desktop/src/panel/Panel.tsx
git commit -m "feat(desktop): setup and Settings offer the four corners"
```

### Task 3: The check on the user's Mac and the decision log

**Files:** Modify `TECHNICAL_DECISION.md`, `docs/superpowers/specs/2026-11-25-panel-placement-design.md` (status line).

- [ ] **Step 1: The user's check on the Mac.** Quit any other `tauri dev`, then `cd apps/desktop && npx tauri dev` from this worktree:

1. **The saved setting:** Settings → General shows four corners in one row, and Bottom right is chosen (it was "Next to the text").
2. **Readings:** a selection in Safari (the bar), one in Chrome or VS Code, and Read clipboard all show in the bottom right corner; expanding the bar grows it up and left, staying in the corner.
3. **Another corner:** choose Top left; the next reading shows there.
4. **Setup's Panel step** (if easy to reach): the same four corners.
5. **Light and dark:** the pictures in both.

- [ ] **Step 2: The decision log** (append to `TECHNICAL_DECISION.md`, after §36). Fill in **Checked on the user's Mac** and **Found while checking** from Step 1.

```markdown

# 37. "Next to the text" goes: the panel shows in a corner (2026-11-25)

Spec: `docs/superpowers/specs/2026-11-25-panel-placement-design.md`; plan: `docs/superpowers/plans/2026-11-25-panel-placement.md`. Needed before launch: "Next to the text" was the default, and often covered the text it read.

- **Why it covered the text:** many apps (browsers and web-based ones especially) don't give the selection's place, and the panel went by the pointer, which is on the text; a tall selection left no room above or below; and the bar, placed with room for itself only, was pushed onto the text when expanded near the screen's bottom.
- **Tried first, and dropped:** a smarter "Next to the text" (below, above, right of, left of the text, with room for the full panel, then a corner away from it; without the text's place, the corner away from the pointer). On the user's Mac, a reading in an app that doesn't give the selection's place went to a corner anyway, a different one each time. The user's call: remove the option, since it can't be reliable in every app.
- **Corners only, bottom right by default:** when the word is highlighted in the app, you follow it there; in the full panel, the panel shows the text with its own highlight. Neither needs the panel by the selection. Bottom right is clear of where reading starts, the menu bar and notifications. A saved "text" (or the older "pointer") loads as bottom right.
- **On screen:** setup's Panel step and Settings' General tab show the four corners in one row (a 2 × 2 grid was tried first, and was too big).
- **The helper still reports the selection's place;** the app no longer uses it to place the panel.
- **Checked on the user's Mac** through `tauri dev`: (from the plan's Task 3 Step 1)
- **Found while checking:** (from Task 3 Step 1)

**Still open:**
- The new logo, and the icon moving while reading.
- Before launch: the Developer ID and notarization (the Apple account); the clean-Mac test; a licence; the GitHub token and the first real release; `npm run release` doesn't check for the Sentry key; the changelog and a README for users.
- From earlier sections: text in two columns; the installed engine's slower first piece on the Apple GPU; an engine update made offline leaves no speech (before the first engine update); native crash stacks; Intel, Windows and Linux.
```

- [ ] **Step 3: The spec's status.** In `docs/superpowers/specs/2026-11-25-panel-placement-design.md`, line 3 becomes `> Status: Built (plan `docs/superpowers/plans/2026-11-25-panel-placement.md`, decision log §37).`

- [ ] **Step 4: Commit.**

```bash
git add TECHNICAL_DECISION.md docs/superpowers/specs/2026-11-25-panel-placement-design.md
git commit -m "docs: decision log §37, next to the text goes and the panel shows in a corner"
```
