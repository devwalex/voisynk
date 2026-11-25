# The Panel Never Covers the Text It Reads — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Next to the text" tries below, above, right of and left of the text, then a corner away from it, so the panel never lands on the text it reads.

**Architecture:** `placement.rs` holds pure placement functions in points with a top-left origin. `place` returns a `Spot` (position plus the edges it keeps as it grows), so `show_panel` in `lib.rs` stores both growth directions from it. The room check uses the full panel's largest size (360 × 360), so the bar can expand without being pushed onto the text.

**Tech Stack:** Rust (Tauri 2), cargo test; React + TypeScript, Vitest.

Spec: `docs/superpowers/specs/2026-11-25-panel-placement-design.md`.

**House rules:** hand-formatted at about 140 columns (no Prettier, no rustfmt rewrites of untouched code); stage files by name, never `git add -A`; never commit `adapters/speech/kokoro/.venv`; commit messages carry no Co-Authored-By or other attribution lines.

---

### Task 1: The placement rules and `show_panel`

**Files:**
- Modify: `apps/desktop/src-tauri/src/placement.rs` (all of `place_panel`, `place`, `grows_up`, `grows_left`, `POINTER_OFFSET` and their tests)
- Modify: `apps/desktop/src-tauri/src/lib.rs` (`show_panel`, around line 389–415)

- [ ] **Step 1: Replace the tests.** In `placement.rs`'s `mod tests`, delete these tests: `goes_just_below_the_text`, `goes_above_the_text_when_there_is_no_room_below`, `stays_on_the_display_horizontally`, `goes_next_to_the_pointer_without_a_text_position`, `puts_the_panel_in_a_corner_of_the_usable_area`, `follows_the_text`, `grows_up_in_a_bottom_corner_and_above_the_text` and `works_on_a_second_display`. In `a_resized_window_keeps_its_right_edge_in_a_right_corner`, delete its last two lines (the `grows_left` asserts). Replace the `PANEL` const and `text` helper with the following, and add these tests:

```rust
    const DISPLAY: Rect = Rect { x: 0.0, y: 0.0, width: 1440.0, height: 900.0 };
    /// Below the menu bar, above the Dock: its bottom is at 825.
    const WORK: Rect = Rect { x: 0.0, y: 25.0, width: 1440.0, height: 800.0 };
    /// The full panel now, and at its largest.
    const SIZE: (f64, f64) = (360.0, 200.0);
    const LARGEST: (f64, f64) = (360.0, 360.0);
    const BAR: (f64, f64) = (240.0, 44.0);

    fn text(x: f64, y: f64) -> Option<Rect> {
        Some(Rect { x, y, width: 300.0, height: 40.0 })
    }

    fn next_to_text(size: (f64, f64), anchor: Option<Rect>, pointer: (f64, f64)) -> Spot {
        place(PanelPosition::Text, size, LARGEST, anchor, pointer, WORK)
    }

    fn spot(x: f64, y: f64, grows_up: bool, grows_left: bool) -> Spot {
        Spot { x, y, grows_up, grows_left }
    }

    #[test]
    fn goes_just_below_the_text() {
        assert_eq!(next_to_text(SIZE, text(100.0, 100.0), (0.0, 0.0)), spot(100.0, 148.0, false, false));
    }

    #[test]
    fn goes_above_the_text_without_room_below_and_grows_up() {
        // Below, 748 + 360 runs past 825; above, the bottom edge is at 692 and 692 - 360 stays below 25.
        assert_eq!(next_to_text(SIZE, text(100.0, 700.0), (0.0, 0.0)), spot(100.0, 492.0, true, false));
    }

    #[test]
    fn keeps_its_left_edge_at_the_texts_but_on_the_screen() {
        assert_eq!(next_to_text(SIZE, text(1300.0, 100.0), (0.0, 0.0)).x, 1080.0);
        assert_eq!(next_to_text(SIZE, text(-50.0, 100.0), (0.0, 0.0)).x, 0.0);
    }

    #[test]
    fn goes_right_of_a_tall_selection() {
        let tall = Some(Rect { x: 100.0, y: 100.0, width: 600.0, height: 600.0 });
        assert_eq!(next_to_text(SIZE, tall, (0.0, 0.0)), spot(708.0, 100.0, false, false));
    }

    #[test]
    fn goes_left_of_a_tall_selection_on_the_right_and_grows_left() {
        let tall = Some(Rect { x: 800.0, y: 100.0, width: 600.0, height: 600.0 });
        assert_eq!(next_to_text(SIZE, tall, (0.0, 0.0)), spot(432.0, 100.0, false, true));
    }

    #[test]
    fn goes_to_the_corner_away_from_a_selection_with_no_room_around_it() {
        // Its middle (720, 400) is in the top half, on the right: the bottom right corner.
        let huge = Some(Rect { x: 100.0, y: 50.0, width: 1240.0, height: 700.0 });
        assert_eq!(next_to_text(SIZE, huge, (0.0, 0.0)), spot(1064.0, 609.0, true, true));
    }

    #[test]
    fn goes_to_the_corner_away_from_the_pointer_without_the_texts_place() {
        assert_eq!(next_to_text(SIZE, None, (300.0, 100.0)), spot(16.0, 609.0, true, false));
        assert_eq!(next_to_text(SIZE, None, (1300.0, 700.0)), spot(1064.0, 41.0, false, true));
    }

    #[test]
    fn leaves_the_bar_room_to_become_the_full_panel() {
        // The bar alone fits below (648 + 44), the full panel doesn't (648 + 360): above, growing up.
        assert_eq!(next_to_text(BAR, text(100.0, 600.0), (0.0, 0.0)), spot(100.0, 548.0, true, false));
    }

    #[test]
    fn puts_the_panel_in_a_corner_of_the_usable_area() {
        let anchor = text(100.0, 100.0);
        let corner = |position| place(position, SIZE, LARGEST, anchor, (0.0, 0.0), WORK);
        assert_eq!(corner(PanelPosition::TopLeft), spot(16.0, 41.0, false, false));
        assert_eq!(corner(PanelPosition::TopRight), spot(1064.0, 41.0, false, true));
        assert_eq!(corner(PanelPosition::BottomLeft), spot(16.0, 609.0, true, false));
        assert_eq!(corner(PanelPosition::BottomRight), spot(1064.0, 609.0, true, true));
    }

    #[test]
    fn works_on_a_second_display() {
        let second = Rect { x: 1440.0, y: -200.0, width: 1920.0, height: 1080.0 };
        assert_eq!(place(PanelPosition::Text, SIZE, LARGEST, text(1500.0, -100.0), (0.0, 0.0), second), spot(1500.0, -52.0, false, false));
        assert!(second.contains(1500.0, -100.0));
        assert!(!DISPLAY.contains(1500.0, -100.0));
    }
```

Keep `names_positions_in_kebab_case`, `a_window_that_grows_is_kept_inside_the_usable_area`, `a_resized_window_keeps_its_bottom_edge_when_it_grows_up`, `a_resized_window_keeps_its_right_edge_in_a_right_corner` (less its last two lines) and the three pointer tests unchanged. `a_window_that_grows_is_kept_inside_the_usable_area` and the `resized` tests define their own `work`; leave them as they are.

- [ ] **Step 2: Run them and see them fail.**

Run: `cd apps/desktop/src-tauri && cargo test --lib placement 2>&1 | tail -20`
Expected: compile errors: `Spot` not found, and `place` takes 5 arguments, not 6.

- [ ] **Step 3: The rules.** In `placement.rs`:

1. The module doc's first line becomes `//! Where the floating panel goes: close to the picked text, never on it, or a corner of the screen.`
2. `PanelPosition::Text`'s doc becomes:

```rust
    /// Close to the picked text, never on it (`next_to`); a corner away from the pointer when the text's place isn't
    /// known (Read clipboard, or an app that doesn't give it). "pointer", a choice until the UI pass, reads as this.
```

3. Delete `POINTER_OFFSET`, `place_panel`, `place`, `grows_up` and `grows_left`. In their place (after `MARGIN`; keep `fit_inside`, `resized`, `clamp` and `pointer_in_points`):

```rust
/// Where the panel goes, and which edges it keeps as it changes size.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub x: f64,
    pub y: f64,
    /// Keeps its bottom edge as it changes height (above the text, or a bottom corner), rather than its top.
    pub grows_up: bool,
    /// Keeps its right edge as it changes width (left of the text, or a right corner), rather than its left.
    pub grows_left: bool,
}

/// Where the panel at `position` goes, `size` (width, height) now and at most `largest` (the full panel at its
/// tallest). `work_area` is the usable part of the screen (without the menu bar and Dock): corners sit MARGIN inside
/// it, and every spot stays within it.
pub fn place(position: PanelPosition, size: (f64, f64), largest: (f64, f64), anchor: Option<Rect>, pointer: (f64, f64), work_area: Rect) -> Spot {
    match position {
        PanelPosition::Text => next_to(size, largest, anchor, pointer, work_area),
        corner => in_corner(corner, size, work_area),
    }
}

/// Close to the text at `anchor`, never on it: the first of below, above, right of and left of it with room for
/// `largest` (so the bar can become the full panel, and a reading grow, without being pushed onto the text), else the
/// corner away from it. Without its place, the corner away from `pointer`, which is near the text when there is text.
fn next_to(size: (f64, f64), largest: (f64, f64), anchor: Option<Rect>, pointer: (f64, f64), area: Rect) -> Spot {
    let Some(text) = anchor else { return in_corner(corner_away_from(pointer, area), size, area) };
    let (width, height) = size;
    let (room_width, room_height) = (width.max(largest.0), height.max(largest.1));
    // Below or above, its left edge at the text's; right or left of it, its top at the text's: kept on the screen.
    let across = clamp(text.x, area.x, area.right() - width);
    let down = clamp(text.y, area.y, area.bottom() - height);
    let below = text.bottom() + GAP;
    if below + room_height <= area.bottom() {
        return Spot { x: across, y: below, grows_up: false, grows_left: false };
    }
    let above = text.y - GAP; // its bottom edge
    if above - room_height >= area.y {
        return Spot { x: across, y: above - height, grows_up: true, grows_left: false };
    }
    let right = text.right() + GAP;
    if right + room_width <= area.right() {
        return Spot { x: right, y: down, grows_up: false, grows_left: false };
    }
    let left = text.x - GAP; // its right edge
    if left - room_width >= area.x {
        return Spot { x: left - width, y: down, grows_up: false, grows_left: true };
    }
    in_corner(corner_away_from((text.x + text.width / 2.0, text.y + text.height / 2.0), area), size, area)
}

/// The corner of `area` away from `point`: on the other half vertically, the same half horizontally.
fn corner_away_from(point: (f64, f64), area: Rect) -> PanelPosition {
    let (right, top) = (point.0 >= area.x + area.width / 2.0, point.1 < area.y + area.height / 2.0);
    match (right, top) {
        (true, true) => PanelPosition::BottomRight,
        (false, true) => PanelPosition::BottomLeft,
        (true, false) => PanelPosition::TopRight,
        (false, false) => PanelPosition::TopLeft,
    }
}

/// The panel in `corner`, MARGIN inside `area`: a bottom corner grows up, a right one left.
fn in_corner(corner: PanelPosition, size: (f64, f64), area: Rect) -> Spot {
    let (width, height) = size;
    let right = matches!(corner, PanelPosition::TopRight | PanelPosition::BottomRight);
    let bottom = matches!(corner, PanelPosition::BottomLeft | PanelPosition::BottomRight);
    let x = if right { area.right() - width - MARGIN } else { area.x + MARGIN };
    let y = if bottom { area.bottom() - height - MARGIN } else { area.y + MARGIN };
    let (x, y) = fit_inside((x, y), size, area);
    Spot { x, y, grows_up: bottom, grows_left: right }
}
```

4. `fit_inside`'s doc stays as is.

- [ ] **Step 4: `show_panel`.** In `lib.rs`:

1. After `const PANEL_WIDTH: f64 = 360.0;` add:

```rust
/// The full panel's tallest (Panel.tsx MAX_HEIGHT): placing it leaves room for this, so it can grow there.
const PANEL_MAX_HEIGHT: f64 = 360.0;
```

2. `show_panel`'s doc first line becomes `/// Show the panel close to `anchor` (picked text, never on it), without taking focus from the app. `bar`:` (keep the rest of the doc).
3. Replace these lines in `show_panel`:

```rust
    let (x, y) = place(position, size, anchor, pointer, work_area);
    app.state::<AppState>().panel_grows_up.store(placement::grows_up(position, y, size.1, anchor), Ordering::SeqCst);
    app.state::<AppState>().panel_grows_left.store(placement::grows_left(position), Ordering::SeqCst);
    let _ = panel.set_position(LogicalPosition::new(x, y));
```

with:

```rust
    let spot = place(position, size, (PANEL_WIDTH, PANEL_MAX_HEIGHT), anchor, pointer, work_area);
    app.state::<AppState>().panel_grows_up.store(spot.grows_up, Ordering::SeqCst);
    app.state::<AppState>().panel_grows_left.store(spot.grows_left, Ordering::SeqCst);
    let _ = panel.set_position(LogicalPosition::new(spot.x, spot.y));
```

4. Search `lib.rs` for any other use of `place_panel`, `placement::grows_up`, `placement::grows_left` or `POINTER_OFFSET` (`grep -n "place_panel\|grows_up(\|grows_left(\|POINTER_OFFSET" src/*.rs`); there should be none left. Fix any comment that still says the panel goes "next to the pointer".

- [ ] **Step 5: Run the tests, clippy and the build.**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result"; cargo clippy --all-targets 2>&1 | grep -cE "^(warning|error)"; cargo build 2>&1 | grep -cE "^(warning|error)"`
Expected: `test result: ok. 211 passed` (209 − 8 deleted + 10 added), then `0` and `0`.

- [ ] **Step 6: Commit.**

```bash
git add apps/desktop/src-tauri/src/placement.rs apps/desktop/src-tauri/src/lib.rs
git commit -m "feat(desktop): next to the text, the panel goes below, above, beside, or to a corner away from it, never on it"
```

### Task 2: The line under "Next to the text"

**Files:**
- Modify: `apps/desktop/src/ui/positions.ts:7`
- Test: `apps/desktop/src/ui/positions.test.ts:7`, `apps/desktop/src/ui/ui.test.tsx:135,142`

- [ ] **Step 1: The tests.** In `positions.test.ts` line 7 and `ui.test.tsx` lines 135 and 142, replace `Just below what you selected` with `Close to what you selected`.

- [ ] **Step 2: Run them and see them fail.**

Run: `cd apps/desktop && npx vitest run src/ui 2>&1 | grep -E "Tests |FAIL"`
Expected: 3 failures, each expecting "Close to what you selected".

- [ ] **Step 3: The line.** In `positions.ts` line 7, `detail: "Just below what you selected"` becomes `detail: "Close to what you selected"`.

- [ ] **Step 4: Run every desktop test and the types.**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: `Tests  207 passed (207)` and `tsc ok`.

- [ ] **Step 5: Commit.**

```bash
git add apps/desktop/src/ui/positions.ts apps/desktop/src/ui/positions.test.ts apps/desktop/src/ui/ui.test.tsx
git commit -m "feat(desktop): \"Next to the text\" says it's close to what you selected"
```

### Task 3: The check on the user's Mac and the decision log

**Files:** Modify `TECHNICAL_DECISION.md`, `docs/superpowers/specs/2026-11-25-panel-placement-design.md` (status line).

- [ ] **Step 1: The user's check on the Mac.** Quit any other `tauri dev`, then `cd apps/desktop && npx tauri dev` from this worktree, with the panel on "Next to the text":

1. **Safari, a line or two:** select and press ⌥Space. The bar goes just below the selection (or above, near the screen's bottom). Expand it: it becomes the full panel without moving onto the text.
2. **Safari, a few paragraphs** filling most of the window's height: the panel goes beside the selection, or to a corner away from it, not on it.
3. **Chrome or VS Code:** select and press ⌥Space. If the panel isn't by the selection, it's in a corner on the other half of the screen, not on the text.
4. **Read clipboard** from the menu: the panel goes to the corner away from the pointer.
5. **Settings → General:** "Next to the text" says "Close to what you selected"; the four corners still work as before.

- [ ] **Step 2: The decision log** (append to `TECHNICAL_DECISION.md`, after §36). Fill in **Checked on the user's Mac** and **Found while checking** from Step 1.

```markdown

# 37. The panel never covers the text it reads (2026-11-25)

Spec: `docs/superpowers/specs/2026-11-25-panel-placement-design.md`; plan: `docs/superpowers/plans/2026-11-25-panel-placement.md`. Needed before launch: "Next to the text" is the default.

- **Why it covered the text:** many apps (browsers and web-based ones especially) don't give the selection's place, and the panel went by the pointer, which is on the text; a tall selection left no room above or below; and the bar, placed with room for itself only, was pushed onto the text when expanded near the screen's bottom.
- **Next to the text now tries, in order:** below, above, right of and left of the text, then the screen's corner away from it (the other half vertically, the same half horizontally). Without the text's place (Read clipboard too), the corner away from the pointer. The user's choice over making a corner the default.
- **Room for the full panel at its largest** (360 × 360), not just the size now, so expanding the bar or a growing reading never lands on the text. Each spot says which edges it keeps (`Spot`): above the text it grows up, left of it it grows left.
- **Its line** in setup and Settings is "Close to what you selected" (it was "Just below…").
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
git commit -m "docs: decision log §37, the panel never covers the text it reads"
```
