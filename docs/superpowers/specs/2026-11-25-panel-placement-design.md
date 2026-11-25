# The panel never covers the text it reads: "Next to the text" goes

> Status: Built (plan `docs/superpowers/plans/2026-11-25-panel-placement.md`, decision log §37).
> Date: 2026-11-25
> Follows decision log §34–§36's "Still open": "Next to the text" often covers the text it reads. Needed before launch: it was the default, so every new user would see it on their first reading.

## The problem

With "Next to the text" (the default), the panel often landed on the text being read:

1. **The app doesn't say where the selection is.** The helper gets the selection's place from the Mac's accessibility features (`AXBoundsForRange`), and many apps, browsers and web-based ones especially, don't give it. The panel then went by the pointer, which is on the text.
2. **No room below or above** a tall selection, so the panel was pushed back onto it.
3. **The bar grew over it** when expanded near the screen's bottom.

## Tried first: a smarter "Next to the text"

Below, above, right of and left of the text, each with room for the full panel at its largest, then a corner away from the text; without the text's place, the corner away from the pointer. It was built, then dropped after the first look on the user's Mac: where the app doesn't give the selection's place, the panel ended up in a corner anyway, a different one each time. That isn't what "Next to the text" promises, and it can't be made reliable in every app.

## The design (the user's choice)

**"Next to the text" is removed. The panel shows in one of the four corners, bottom right by default.**

- Why a corner is enough: when the word is highlighted in the app, you follow the highlight there, not the bar. In the full panel, the panel shows the text itself with its own highlight. Neither needs the panel by the selection, and a corner is predictable and never on what you read.
- **Bottom right** by default: clear of where reading usually starts (a page's top left), of the menu bar, and of macOS notifications (top right).
- **A saved "Next to the text"** (`"text"`, and the older `"pointer"`) loads as bottom right; nothing else in the settings changes. No error, no message.
- The panel goes in the corner of the screen the pointer is on, as the corners do now.
- **Setup's Panel step and Settings' General tab** offer the four corners as the same small screen pictures, in one row of four (it was 3 across for five; a 2 × 2 grid was tried first and was too big):

```
┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐
│▀▀     │ │     ▀▀│ │       │ │       │
│       │ │       │ │▄▄     │ │     ▄▄│
└───────┘ └───────┘ └───────┘ └───────┘
Top left  Top right Bottom    Bottom
                    left      right
```

## How

- `placement.rs`: `PanelPosition` loses `Text`; `BottomRight` is the default and reads `"text"` and `"pointer"`. `place` places a corner and returns a `Spot` (`x`, `y`, `grows_up`, `grows_left`). `place_panel`, `grows_up`, `grows_left`, `GAP` and `POINTER_OFFSET` go.
- `lib.rs`: `show_panel` and `read_in_panel` no longer take the text's place; the panel goes on the pointer's screen.
- `settings.rs`: the default.
- `tauri.ts`, `positions.ts`, `PanelPositionPicker.tsx`, `app.css`: the four corners; the text lines in the picture, the detail line, and the `.at-text` style go.
- The helper still reports the selection's place (it's in its output, and other uses may come); the app doesn't use it to place the panel.

## Testing

- Rust: the corners as now; `"text"` and `"pointer"` load as bottom right, keeping the other settings; the default is bottom right.
- Vitest: four positions, arrow keys round the four.
- On the user's Mac through `tauri dev`:
  - the setting (saved as "Next to the text") now shows Bottom right;
  - readings in Safari, Chrome or VS Code, and from the clipboard, all show in that corner, as the bar and as the full panel;
  - setup's Panel step and Settings show the four corners.
