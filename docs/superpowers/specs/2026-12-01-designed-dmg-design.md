# A designed disk image: the window shows how to install Voisynk

Launch item #14. Decision log §47.

## The problem

`package.sh` makes `Voisynk_<version>_aarch64.dmg` with `hdiutil`: a staging folder holding `Voisynk.app` (copied with `ditto`, which keeps its signature) and a link to `/Applications`. Opened, the disk image shows a plain Finder window with the two icons wherever Finder puts them, and nothing says what to do.

Tauri's own `.dmg` bundler lays the window out by scripting Finder, and that timed out without the Automation permission (decision log, packaging). Whatever lays the window out here must not script Finder.

## What the person sees

A window showing the 660 × 400 picture (431 points tall: Finder counts its 31-point title bar inside), no toolbar, sidebar or status bar, on a light background:

- the Voisynk icon on the left, centred at (170, 190), named "Voisynk";
- the Applications folder on the right, centred at (490, 190), named "Applications";
- a curved arrow in brand blue between them, pointing right;
- under them, in grey: "Drag Voisynk into Applications".

Icons are 128 px. The disk's own icon (on the desktop and in the Finder sidebar) is the Voisynk icon.

The background (design A, chosen by the user from three):

- a vertical wash from `#F7FBFF` to `#E6F2FE`;
- the arrow `#0B82FB` at 85% opacity, about 5 px wide with round caps, a gentle arc from just right of the Voisynk icon to just left of Applications, with an open arrowhead;
- the line in the system font, 15 px, `#5A6B80`, centred at y ≈ 350.

The icon names are drawn by Finder, not by the picture.

## How

**dmgbuild 2.0.0** (MIT; depends on `ds_store` and `mac_alias`, same author, MIT) writes the window's `.DS_Store` directly and makes the image itself (with `diskutil image`, so building needs macOS 14 or newer; the image opens on any macOS Voisynk runs on): no Finder, no Automation permission. The two other ways were turned down:

- a `.DS_Store` arranged once in Finder and committed: no dependency, but an unreviewable binary that breaks silently when the volume name or background path changes, and is redone by hand;
- scripting Finder (Tauri, `create-dmg`): times out without the Automation permission, as before.

### The picture: `assets/brand/dmg/`

- `background.svg`: the editable master, 660 × 400.
- `background.png` (660 × 400) and `background@2x.png` (1320 × 800): rendered from it and committed, like the other brand PNGs.
- dmgbuild is given `background.png`; it finds `background@2x.png` beside it and joins the two into one multi-resolution TIFF (`tiffutil -cathidpicheck`, its own code), stored in the image as `.background.tiff`. The picture is sharp on Retina and non-Retina screens.
- `assets/brand/README.md`'s table gets a row: "Disk image window background | `dmg/background.svg`, rendered to `dmg/background.png` and `@2x`".

### The layout: `apps/desktop/dmg/`

- `settings.py`: dmgbuild's settings. Values from the command line (`-D app=… -D background=… -D icon=…`); volume name `Voisynk`; format `UDZO` (as today); `files` = the app; `symlinks` = `Applications` → `/Applications`; `icon_locations` as above; `window_rect` origin (200, 120), size (660, 431) (the title bar is inside it); `icon_size` 128; `text_size` 13; toolbar, sidebar, status bar, path bar and tab view hidden; `background` the picture; `icon` = `apps/desktop/src-tauri/icons/icon.icns` (the volume icon).
- `pyproject.toml`: one dependency, `dmgbuild==2.0.0`; `uv.lock` beside it (hash-checked, as the engine's); `.python-version`.
- The environment lives in `apps/desktop/src-tauri/target/dmg-env` (`UV_PROJECT_ENVIRONMENT`), so nothing new appears in the source tree and `target/` is already ignored.

### The build: `apps/desktop/scripts/make-dmg.sh`

`make-dmg.sh <Voisynk.app> <out.dmg>`:

1. Uses the uv in `VOISYNK_UV` (`package.sh` passes its pinned one), else the pinned `src-tauri/binaries/uv-aarch64-apple-darwin` if `package.sh` has fetched it, else the uv on the PATH; with none, says to run `package.sh` or install uv.
2. `uv run --locked --project apps/desktop/dmg dmgbuild -s settings.py -D app=… -D background=assets/brand/dmg/background.png -D icon=… Voisynk <out.dmg>`. dmgbuild copies the app with `ditto`, which keeps its signature, as today.
3. Checks the result, mounting it read-only (`hdiutil attach -readonly -nobrowse -mountpoint <tmp>`, always detached on exit):
   - `Voisynk.app` is there and `codesign --verify --deep --strict` passes on it (the signature survived the copy);
   - `Applications` is a link to `/Applications`;
   - `.DS_Store`, `.background.tiff` and `.VolumeIcon.icns` are there.

   Any failure stops with one plain line saying which, and a non-zero exit.

`package.sh` calls it in place of its `ditto`/`ln`/`hdiutil create` lines, with the same output path. Notarizing and stapling the disk image, and printing its path, are unchanged. `release.mjs` reads the same path and is not touched.

`make-dmg.sh` also runs on its own, on an app already built, so the layout can be adjusted without a full `tauri build`.

## Checks

- `make-dmg.sh`'s own checks, at every build.
- **By eye**, on the built image, in Light and in Dark Mode: the picture is sharp, the icons sit on their spots with the arrow between them, the line reads, and the icon names read.
  - If Dark Mode draws the names in white and they don't read on the light background, stop and bring the user the options before changing the design.
- **An install:** drag Voisynk onto Applications from the window, launch it from Applications, and it opens.
- `npm run release`'s own checks are unaffected (same file name and path).

## Docs

- Decision log §47 (§46 is taken by launch item #13): the designed disk image, dmgbuild rather than scripting Finder or a committed `.DS_Store`, and what was checked.
- `DEVELOPMENT.md`, Building Voisynk.app: a sentence on `make-dmg.sh` (re-making the disk image from an app already built) and that the first build needs the network for dmgbuild.
- `CHANGELOG.md`: nothing. 0.1.0 is the first release; the window is simply how it installs.
- `THIRD_PARTY_NOTICES.txt`: nothing. dmgbuild runs at build time and ships nothing inside the app or the image.

## Out of scope

- The app's screens (launch item #13 is changing them in parallel).
- An Intel or universal disk image.
- A licence agreement shown on opening the image.
