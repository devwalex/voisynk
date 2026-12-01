# The bar as a macOS panel: its menus open on the first click

## The problem

The panel window (the small bar while reading, and the full panel) is created `.focused(false)`, so it doesn't take focus when it shows, and `.accept_first_mouse(true)`, so play and pause work on the first click (decision log, commit 99b9c5c). The speed and voice pills are native `<select>`s (`ui/Pill.tsx`), whose menus are macOS's own.

On the first click on a pill, two things happen:

1. The click reaches the page, and macOS opens the select's menu.
2. The same click activates Voisynk, and that activation closes the menu.

The second click works, because Voisynk is active by then. The bug predates the security fixes.

## The fix

**Make the window a macOS panel (`NSPanel`)** that is **non-activating** (`NSWindowStyleMask::NonactivatingPanel`): a click on it doesn't make Voisynk the active app, so nothing closes the menu. This is how Spotlight-style panels work.

The panel also **can't become the key window** (`can_become_key_window: false`). The first test build let it become key, and that broke in-app highlighting:

- The bar took keyboard focus from the app being read.
- That app then reported no focused element: the log said "Highlight in the app: not placed (the app reports no focused element)" at every reading.
- Voisynk fell back to the full panel.

With the panel unable to become key, highlighting works again, and the menus still open and stay open.

**How:** with `tauri-nspanel` 2.1, MIT OR Apache-2.0, a macOS-only dependency. Its one new dependency, `pastey`, is also MIT OR Apache-2.0.

- **The plugin:** `tauri_nspanel::init()` is registered on macOS only. The single-instance plugin stays first; a test checks that.
- **The panel class:** `tauri_panel!` defines `BarPanel` with `can_become_key_window: false` and `is_floating_panel: true`.
- **The conversion:** in `create_windows`, right after the panel window is built and **before** `float_everywhere` and `round_corners`, a function `make_panel(&panel)` converts it with `to_panel::<BarPanel>()` and adds `NonactivatingPanel`.
  - It's the same window, with only its class changed. Tauri's handle, events and positioning are untouched.
- **On failure:** if either step fails, the window stays an ordinary window, the bar works as it does today with the first-click menu problem, and the reason is noted in the log once it is open (the windows are made before it), as a missing helper or uv is. The app doesn't stop.
- **What stays:** `.focused(false)` and `.accept_first_mouse(true)` stay. Nothing in the app focuses the panel.

## What doesn't change

- In-app highlighting.
- Play and pause on the first click.
- The panel's corners, shadow, level and every-desktop behaviour (`float_everywhere`, `round_corners` still apply).
- Expanding and collapsing, and clicking a word in the panel.
- The other windows: Settings, setup and the picker.

**What gets better:** besides the menus, a click on the bar no longer activates Voisynk, so the app being read stays in front.

## Checks

- **Rust tests**, by source, as the plugin-order test does:
  - `BarPanel` can't become key and is floating;
  - the panel is converted and made non-activating before `float_everywhere` and `round_corners`;
  - a failure is logged and doesn't stop `create_windows`;
  - the nspanel plugin is registered on macOS only, and the single-instance plugin is still first.
- **All suites,** and `cargo build --release`.
- **The user's Mac check:**
  - **Menus:** speed and voice open on the first click, over their pill, and a choice takes effect.
  - **Highlighting:** in VS Code and one other app, with the small bar.
  - **Clicks:** play and pause on the first click, and the reading app stays active.
  - **Looks and placement:** corners and shadow; the bar on another desktop and over a full-screen app.
  - **The panel:** expand and collapse, and clicking a word in the panel.
