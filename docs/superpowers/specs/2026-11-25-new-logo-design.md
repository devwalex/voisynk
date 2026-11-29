# The new logo: app icon, menu-bar icon, Welcome screen, and the icon moving while reading

> Status: Built (plan docs/superpowers/plans/2026-11-25-new-logo.md, decision log §38).
> Date: 2026-11-25
> Follows launch item 4: the old logo (a white V on a blue rounded square) is used by other apps. The UI pass held back the Welcome icon and the moving menu-bar icon until the new logo existed (spec `2026-11-17-ui-pass-design.md`, "Later, with the new logo").

## The logo (the user's own)

The user supplied a finished kit (`voisynk-brand-assets`): a blue tile with a gradient from `#0B82FB` (top left) to `#0054DF` (bottom right), a white V with a fold at its foot, and three light-blue lines to its right (`#A6D8FC`, `#BBE2FF`, `#C3E7FF`), like lines of text. The kit has the editable SVG, the PNG sizes, `voisynk.icns`, an 18 pt black menu-bar icon (idle plus three reading frames), a status dot, the web icons and a social picture. Its README gives the colours, spacing and menu-bar rules.

Decisions:

- **The logo stays as it is.** It isn't recoloured to the Mac's blue: its gradient already starts at almost the same blue as `#007aff`, the deeper end makes it stand out in the Dock, and a flat Mac blue would look like many other apps. (The user's choice.)
- **The app's accent stays the Mac's own blue** (`--accent` `#007aff` / `#0a84ff`). It isn't changed to the brand's `#0054DF`. (The user's choice.)
- Four ideas drawn up first (a highlighted word, a V made of sound bars, a speech bubble, a text cursor with sound) were turned down for the user's own logo.

## What changes

### 1 · The app icon

- **macOS 26:** an Icon Composer icon (`icons/Voisynk.icon`), built from the kit's layers: the gradient background, the V with its fold, and the three lines.
  - On macOS 26 an old-style icon can be shown shrunk inside a grey rounded square. An Icon Composer icon gets the system's shape, its glass sheen, and its dark and tinted versions.
  - `scripts/package.sh` compiles it with Xcode 26's `actool` into `Assets.car` before `tauri build` runs, and stops with a clear message if that fails.
  - `tauri.bundle.json` copies `Assets.car` into the app (`bundle.macOS.files`), and merges `Info.icon.plist`, which names the icon (`CFBundleIconName`).
  - Tauri's own `.icon` support (listing the `.icon` in `bundle.icon`) was tried first. Its `actool` run fails inside `tauri build` with "attempt to insert nil object", although the same command, files, folder and environment work outside it (decision log §38).
- **Older macOS, and the fallback:** the kit's `voisynk.icns` as `icons/icon.icns`.
- **`icons/icon.png`:** the kit's 1024 px icon with transparent corners, used where Tauri wants a PNG (the window icon).
- `icons/make_icons.py`, which drew the old V, goes.

### 2 · The menu-bar icon

- The kit's idle template at 36 px (`@2x`) replaces `icons/tray.png`. macOS shows the icon 18 pt high, so the 36 px image is sharp on Retina screens. It stays a template image, which macOS colours for light and dark menu bars.
- The coloured dot (`menu_dot.rs`) stays as it is: its own layer on the icon's bottom-right corner. The kit suggests the dot beside the icon, but the user saw it on the corner and kept it there.

### 3 · The Welcome screen

- The first setup screen's top icon (`.setup-hero`, now a blue square with a voice symbol, marked as a placeholder) becomes the app icon from the kit's SVG, 64 × 64 pt. The square, its gradient and the placeholder comment go.
- Nothing else on the screen changes.

### 4 · The menu-bar icon moves while reading

- **While the voice is speaking** (a reading playing or buffering in the panel, which also reads setup's Try it), the icon cycles through the kit's three reading frames, one every **180 ms**. Each frame lights one line and dims the other two to 55 %.
- **When no window is speaking** (paused, stopped, finished, closed), it goes back to the idle icon.
- **With Reduce Motion on**, it stays the idle icon.
- **Where it comes from:** `useReading` already tells the app when a window starts and stops speaking (`set_playing`, used by updates so an update waits for the reading to end). The animation follows that same signal across all windows: it runs while any window is speaking.
- The frames stay template images, and the coloured dot stays on top of whichever frame is showing.
- The tooltip stays "Voisynk".

### The kit in the project

The whole kit (without `.DS_Store`) is copied to `assets/brand/`, with its README, so the web icons and the social picture are there for the download page (launch item 7). The app's own copies live in `apps/desktop/src-tauri/icons/` and `apps/desktop/src/`, as now.

## Testing

- **Rust:** the frame for "speaking" and "not speaking"; Reduce Motion keeps the idle frame; the animation starts with the first window speaking and stops with the last.
- **Vitest:** the Welcome step shows the logo image with an empty alt (the heading names the app), and no longer shows the voice symbol.
- **Build check:** `scripts/package.sh` makes `Voisynk.app` with `Assets.car` and `CFBundleIconName`, as well as `icon.icns` (`CFBundleIconFile`).
- **On the user's Mac:**
  - a built app, in light, dark and tinted icon modes: the Dock (during setup), Finder, Launchpad, and the "Open Voisynk?" message;
  - through `tauri dev`: the menu-bar icon in light and dark, with a dot; it moves while reading, stops when paused, and stays still with Reduce Motion; the Welcome screen.
