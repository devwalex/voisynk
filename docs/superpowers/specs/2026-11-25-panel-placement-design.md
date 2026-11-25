# The panel never covers the text it reads

> Status: Designed.
> Date: 2026-11-25
> Follows decision log §34–§36's "Still open": "Next to the text" often covers the text it reads. Needed before launch: it's the default position, so every new user sees it on their first reading.

## The problem

With "Next to the text" (the default), the panel often lands on the text being read:

1. **The app doesn't say where the selection is.** The helper gets the selection's place from the Mac's accessibility features (`AXBoundsForRange`), and many apps, browsers and web-based ones especially, don't give it. The panel then goes just right of and below the pointer (`place_panel`, `POINTER_OFFSET`). The pointer is where the selection ended, on the text.
2. **No room below or above.** With the place known, the panel goes below the text, or above when there's no room below. A tall selection (a few paragraphs) leaves room for neither, and the panel is pushed back onto the screen, over the text.
3. **The bar grows over it.** The bar (44 pt) fits below the text, and expanding it to the full panel (up to 360 pt) runs off the screen's bottom and is pushed up, over the text.

## The design (the user's choice: "smarter fallback")

"Next to the text" stays the default and keeps its name. It tries these in order, and takes the first that fits in the screen's usable area (without the menu bar and Dock):

1. **Below** the text (as now), its left edge at the text's.
2. **Above** the text (as now). It grows up, keeping its bottom edge by the text.
3. **Right of** the text, its top at the text's. **New.**
4. **Left of** the text, its top at the text's. It grows left, keeping its right edge by the text. **New.**
5. **A corner, away from the text** (**new**): the screen's corner on the other half vertically from the text's middle (text in the top half → a bottom corner), on the same side horizontally. It uses the same 16 pt margin, and grows the same way as the corners in Settings.

Without the text's place (the app doesn't give it, or Read clipboard), it goes straight to 5, away from the pointer. The pointer is near the text when there is text.

"Fits" means room for the largest the panel gets, the full panel at 360 × 360, not just its size now. Then the bar can expand, and a short reading can grow, without being pushed onto the text.

```
Place known, room below            Place unknown, pointer ↖ near the top
┌──────────────────────────────┐   ┌──────────────────────────────┐
│  ████ selected text ███      │   │  ████ selected text ███↖     │
│  ┌ panel ┐                   │   │  ██████████████              │
│  └───────┘                   │   │                    ┌ panel ┐ │
│                              │   │                    └───────┘ │
└──────────────────────────────┘   └──────────────────────────────┘
```

A selection that fills the screen can't be avoided completely: then the panel is in a corner, over some of it, which is as good as it gets.

**On screen:** "Next to the text"'s line in setup and Settings changes from "Just below what you selected" (no longer always true) to **"Close to what you selected"**.

## How

- `placement.rs`: `place` returns a `Spot` (`x`, `y`, `grows_up`, `grows_left`) and takes the largest size. The rules above replace `place_panel`'s for `PanelPosition::Text`. `grows_up` and `grows_left` come from the spot, so a panel left of the text grows left, and one above it or in a bottom corner grows up. Pure functions, tested like today's.
- `lib.rs`: `show_panel` stores the spot's two directions. A `PANEL_MAX_HEIGHT` (360, Panel.tsx's `MAX_HEIGHT`) joins `PANEL_WIDTH`.
- `positions.ts`: the new line, and its test.
- The corners chosen in Settings don't change.

## Testing

- Rust unit tests for each step: below, above, right, left, the corner away from the text, the corner away from the pointer without a place. Also: a tall selection, the bar near the bottom (room for the full panel, not just the bar), and the directions each spot grows in.
- On the user's Mac through `tauri dev`:
  - a selection in Safari (place known), a short one and a tall one;
  - one in Chrome or VS Code (often unknown);
  - Read clipboard;
  - expanding the bar near the screen's bottom.
