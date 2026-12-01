# A designed disk image: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When `Voisynk_<version>_aarch64.dmg` opens, its window shows the Voisynk icon on the left, an Applications shortcut on the right, and a picture with an arrow and "Drag Voisynk into Applications" between and under them.

**Architecture:** A committed background picture (`assets/brand/dmg/`, an SVG master and 1×/2× PNGs). dmgbuild 2.0.0, pinned with `uv.lock` in `apps/desktop/dmg/`, writes Finder's window settings (`.DS_Store`) directly and makes the image, with no Finder scripting. A new `apps/desktop/scripts/make-dmg.sh` runs dmgbuild and then mounts the result read-only to check it; `package.sh` calls it in place of its `hdiutil` lines.

**Tech Stack:** bash, uv, Python (dmgbuild 2.0.0, which brings `ds_store` and `mac_alias`), `rsvg-convert` (Homebrew librsvg, for rendering the picture once), `hdiutil`, `codesign`.

**As built:** the window is 431 points tall, not 400 (Finder counts the title bar inside; found in Task 5, see §47), and the review's fixes are in `make-dmg.sh`. The code below is the plan as written.

**Spec:** `docs/superpowers/specs/2026-12-01-designed-dmg-design.md`. **Decision log:** §47 (§46 belongs to launch item #13, on another branch).

**Do not touch:** the app's screens (`apps/desktop/src/`, the `.html` files): launch item #13 is changing them in parallel. `apps/desktop/scripts/release.mjs` (the disk image keeps its name and path).

**Working directory for every task:** `/Users/usmansalami/projects/voisynk/.worktrees/designed-dmg` (branch `feature/designed-dmg`). Never commit on `main`.

**Commits:** no `Co-Authored-By` trailer, no "Generated with Claude Code" line.

**Facts checked while planning** (from dmgbuild 2.0.0's source):
- Given `background.png`, dmgbuild finds `background@2x.png` beside it and joins the two with `/usr/bin/tiffutil -cathidpicheck`; the image then holds `.background.tiff` at its root. With no `@2x`, it would hold `.background.png` instead, so `.background.tiff` existing proves the Retina picture went in.
- It copies files into the image with `/usr/bin/ditto`, which keeps an app's signature.
- `-D key=value` on its command line shows up in the settings file as `defines["key"]`. The settings file is plain Python, executed with dmgbuild's options as its globals.
- With an `icon`, it writes `.VolumeIcon.icns` at the image's root and marks the volume with `SetFile -a C` (Xcode's command-line tools, which `package.sh` already needs).
- It removes an existing output file before writing, so re-running overwrites.
- Its command line: `dmgbuild -s <settings> [-D k=v]... <volume-name> <output.dmg>`.

---

## File structure

| File | What it is |
| --- | --- |
| `assets/brand/dmg/background.svg` (new) | The picture's editable master, 660 × 400. |
| `assets/brand/dmg/background.png`, `background@2x.png` (new) | Rendered from the SVG, 660 × 400 and 1320 × 800; committed. |
| `assets/brand/README.md` | One new row in "Choose a file". |
| `apps/desktop/dmg/pyproject.toml`, `uv.lock`, `.python-version` (new) | The pinned dmgbuild. |
| `apps/desktop/dmg/settings.py` (new) | dmgbuild's layout: window, icon spots, background, volume icon. |
| `apps/desktop/scripts/make-dmg.sh` (new) | Makes and checks the disk image from a built `Voisynk.app`. |
| `apps/desktop/scripts/make-dmg.test.sh` (new) | Runs `make-dmg.sh` on a stand-in app: good app passes, tampered app is refused. |
| `apps/desktop/scripts/package.sh` | Its disk-image step calls `make-dmg.sh`. |
| `DEVELOPMENT.md` | A sentence on `make-dmg.sh`. |
| `TECHNICAL_DECISION.md` | §47. |

---

### Task 1: The background picture

**Files:**
- Create: `assets/brand/dmg/background.svg`
- Create: `assets/brand/dmg/background.png`, `assets/brand/dmg/background@2x.png` (rendered)
- Modify: `assets/brand/README.md` (the "Choose a file" table)

- [ ] **Step 1: Write the SVG master**

Create `assets/brand/dmg/background.svg` with exactly:

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="660" height="400" viewBox="0 0 660 400">
  <!-- The disk image window's background (apps/desktop/dmg/settings.py). Finder puts Voisynk.app's icon centred at
       (170, 190) and the Applications link's at (490, 190), 128 px, and draws their names; this picture gives the
       wash, the arrow between them and the line under them. Render: rsvg-convert -w 660 -h 400 background.svg -o
       background.png && rsvg-convert -w 1320 -h 800 background.svg -o background@2x.png -->
  <defs>
    <linearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#F7FBFF"/>
      <stop offset="1" stop-color="#E6F2FE"/>
    </linearGradient>
  </defs>
  <rect width="660" height="400" fill="url(#wash)"/>
  <g fill="none" stroke="#0B82FB" stroke-opacity="0.85" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M262 190 Q330 150 398 190"/>
    <path d="M391 174 L398 190 L380 191"/>
  </g>
  <text x="330" y="350" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="15" fill="#5A6B80">Drag Voisynk into Applications</text>
</svg>
```

(The arrowhead's two arms sit ±35° either side of the curve's direction at its end, (68, 40), so the head points along the curve.)

- [ ] **Step 2: Render the two PNGs**

Run:
```bash
cd assets/brand/dmg
rsvg-convert -w 660 -h 400 background.svg -o background.png
rsvg-convert -w 1320 -h 800 background.svg -o background@2x.png
sips -g pixelWidth -g pixelHeight background.png background@2x.png
```
Expected: `background.png` 660 × 400, `background@2x.png` 1320 × 800. (`rsvg-convert` is at `/opt/homebrew/bin/rsvg-convert`; if missing, `brew install librsvg`.)

- [ ] **Step 3: Look at it**

Open `background@2x.png` with the Read tool (it shows images). Expected: a very light blue wash, a blue arc in the middle with its head pointing right and down along the curve, and "Drag Voisynk into Applications" in grey near the bottom, centred. Nothing else.

- [ ] **Step 4: Add the README row**

In `assets/brand/README.md`, in the "Choose a file" table, add this row after the `| macOS menu bar | … |` row:

```markdown
| Disk image window background | `dmg/background.svg`, rendered to `dmg/background.png` and `dmg/background@2x.png` (the command is in the SVG) |
```

- [ ] **Step 5: Commit**

```bash
git add assets/brand/dmg assets/brand/README.md
git commit -m "feat(brand): the disk image window's background picture"
```

---

### Task 2: dmgbuild, the layout and make-dmg.sh

**Files:**
- Create: `apps/desktop/scripts/make-dmg.test.sh`
- Create: `apps/desktop/dmg/pyproject.toml`, `apps/desktop/dmg/.python-version`, `apps/desktop/dmg/uv.lock` (generated)
- Create: `apps/desktop/dmg/settings.py`
- Create: `apps/desktop/scripts/make-dmg.sh`

- [ ] **Step 1: Write the failing test**

Create `apps/desktop/scripts/make-dmg.test.sh`:

```bash
#!/usr/bin/env bash
# Checks make-dmg.sh on a small stand-in Voisynk.app, signed ad hoc: a good app gives a disk image that passes
# make-dmg.sh's own checks, an app whose signature is broken is refused, and a wrong call says how to call it.
# Run: apps/desktop/scripts/make-dmg.test.sh (a minute or so; the first run fetches Python and dmgbuild).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failures=0

pass() { echo "ok - $1"; }
fail() { echo "not ok - $1" >&2; failures=$((failures + 1)); }

# A minimal app bundle named Voisynk.app in folder $1, signed ad hoc.
make_app() {
  local app="$1/Voisynk.app"
  mkdir -p "$app/Contents/MacOS"
  cp /usr/bin/true "$app/Contents/MacOS/Voisynk"
  cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>Voisynk</string>
  <key>CFBundleIdentifier</key><string>dev.voisynk.dmg-test</string>
  <key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
PLIST
  codesign --force --sign - "$app" 2>/dev/null
}

# 1. A good app: make-dmg.sh succeeds (its own checks passed) and the image exists.
mkdir -p "$work/good"
make_app "$work/good"
if "$here/make-dmg.sh" "$work/good/Voisynk.app" "$work/out/good.dmg" > "$work/good.log" 2>&1 && [ -f "$work/out/good.dmg" ]; then
  pass "a signed app gives a disk image that passes its checks"
else
  fail "a signed app gives a disk image that passes its checks"
  cat "$work/good.log" >&2
fi

# 2. Re-running over an existing image works (dmgbuild replaces it).
if "$here/make-dmg.sh" "$work/good/Voisynk.app" "$work/out/good.dmg" > "$work/again.log" 2>&1; then
  pass "re-making the image over an old one works"
else
  fail "re-making the image over an old one works"
  cat "$work/again.log" >&2
fi

# 3. A tampered app (Info.plist changed after signing): refused, and the message names the signature.
mkdir -p "$work/bad"
make_app "$work/bad"
plutil -replace CFBundleIdentifier -string dev.voisynk.tampered "$work/bad/Voisynk.app/Contents/Info.plist"
if "$here/make-dmg.sh" "$work/bad/Voisynk.app" "$work/out/bad.dmg" > "$work/bad.log" 2>&1; then
  fail "an app with a broken signature is refused"
elif grep -q "signature" "$work/bad.log"; then
  pass "an app with a broken signature is refused"
else
  fail "an app with a broken signature is refused, naming the signature"
  cat "$work/bad.log" >&2
fi

# 4. Called wrongly: exits 2 with the usage line.
set +e
"$here/make-dmg.sh" > "$work/usage.log" 2>&1
status=$?
set -e
if [ "$status" -eq 2 ] && grep -q "Usage:" "$work/usage.log"; then
  pass "a wrong call prints the usage and exits 2"
else
  fail "a wrong call prints the usage and exits 2 (got $status)"
fi

if [ "$failures" -gt 0 ]; then
  echo "$failures failed" >&2
  exit 1
fi
echo "all passed"
```

Then `chmod +x apps/desktop/scripts/make-dmg.test.sh`.

- [ ] **Step 2: Run it to see it fail**

Run: `apps/desktop/scripts/make-dmg.test.sh`
Expected: exit 1, with `not ok` on tests 1, 2 and 4 (no `make-dmg.sh`; test 3's "refused" passes trivially or fails on the message, either is fine at this point).

- [ ] **Step 3: The pinned dmgbuild**

Create `apps/desktop/dmg/pyproject.toml`:

```toml
# dmgbuild, which lays out the disk image's window (settings.py) and makes the image, for scripts/make-dmg.sh.
# It runs at build time only; nothing of it ships in the app or the image. uv.lock pins it and its two dependencies
# (ds_store, mac_alias) with their hashes. A new version: change it here, then `uv lock` in this folder.
[project]
name = "voisynk-dmg"
version = "0"
requires-python = ">=3.11"
dependencies = ["dmgbuild==2.0.0"]

[tool.uv]
package = false
```

Create `apps/desktop/dmg/.python-version` containing one line:

```
3.13
```

Then generate the lock:
```bash
cd apps/desktop/dmg && uv lock && cd -
grep -E '^name = |^version = ' apps/desktop/dmg/uv.lock
```
Expected: `uv.lock` lists `dmgbuild` 2.0.0, `ds_store`, `mac-alias` (and `voisynk-dmg`), each package with `sha256` hashes. If `uv lock` made a `.venv` in `apps/desktop/dmg/`, delete it (`.venv/` is gitignored anyway).

- [ ] **Step 4: The layout**

Create `apps/desktop/dmg/settings.py`:

```python
# dmgbuild's settings for Voisynk's disk image (scripts/make-dmg.sh passes the paths with -D). dmgbuild runs this
# file with its options as globals: each name below sets one. The window is 660 x 400 points, the size of the
# background picture (assets/brand/dmg/background.svg), with the app on the left and the Applications link on the
# right, where the picture's arrow points.
import os.path

app = defines["app"]  # noqa: F821 (dmgbuild provides `defines`)

format = "UDZO"  # compressed, as hdiutil made it before
files = [app]
symlinks = {"Applications": "/Applications"}

icon = defines["icon"]  # noqa: F821 (the disk's own icon, on the desktop and in Finder's sidebar)
background = defines["background"]  # noqa: F821 (background@2x.png beside it is found and joined)

window_rect = ((200, 120), (660, 400))
default_view = "icon-view"
show_toolbar = False
show_sidebar = False
show_status_bar = False
show_pathbar = False
show_tab_view = False

icon_size = 128
text_size = 13
icon_locations = {
    os.path.basename(app): (170, 190),
    "Applications": (490, 190),
}
```

- [ ] **Step 5: make-dmg.sh**

Create `apps/desktop/scripts/make-dmg.sh`:

```bash
#!/usr/bin/env bash
# Makes Voisynk's disk image from a built Voisynk.app: its window shows the app, a link to Applications and a
# picture with an arrow between them (assets/brand/dmg), laid out by dmgbuild (dmg/settings.py), which writes
# Finder's window settings itself instead of scripting Finder (decision log §47). Then it checks the image.
#
#   scripts/make-dmg.sh <path/to/Voisynk.app> <out.dmg>
#
# package.sh runs it; it also runs on its own, to re-make the image from an app already built. It uses the uv in
# VOISYNK_UV (package.sh passes its pinned one), or else the uv on the PATH. The first run needs the network: uv
# fetches Python and dmgbuild, as dmg/uv.lock pins them, into src-tauri/target/dmg-env.
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "Usage: $0 <Voisynk.app> <out.dmg>" >&2
  exit 2
fi
app="$1"
dmg="$2"
desktop="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(cd "$desktop/../.." && pwd)"

if [ "$(basename "$app")" != "Voisynk.app" ] || [ ! -d "$app" ]; then
  echo "No Voisynk.app at $app." >&2
  exit 1
fi
uv="${VOISYNK_UV:-$(command -v uv || true)}"
if [ -z "$uv" ] || [ ! -x "$uv" ]; then
  echo "Making the disk image needs uv: run package.sh, or install uv (DEVELOPMENT.md)." >&2
  exit 1
fi

mkdir -p "$(dirname "$dmg")"
UV_PROJECT_ENVIRONMENT="$desktop/src-tauri/target/dmg-env" "$uv" run --locked --quiet --project "$desktop/dmg" \
  dmgbuild -s "$desktop/dmg/settings.py" \
  -D app="$app" \
  -D background="$repo/assets/brand/dmg/background.png" \
  -D icon="$desktop/src-tauri/icons/icon.icns" \
  Voisynk "$dmg"

# The checks: mounted read-only where Finder won't show it, and always detached.
mnt="$(mktemp -d)"
cleanup() {
  hdiutil detach "$mnt" -quiet > /dev/null 2>&1 || true
  rmdir "$mnt" 2> /dev/null || true
}
trap cleanup EXIT
hdiutil attach "$dmg" -readonly -nobrowse -noautoopen -mountpoint "$mnt" -quiet

wrong() {
  echo "The disk image isn't right: $1" >&2
  exit 1
}
[ -d "$mnt/Voisynk.app" ] || wrong "Voisynk.app is missing."
codesign --verify --deep --strict "$mnt/Voisynk.app" 2> /dev/null || wrong "Voisynk.app's signature doesn't verify."
{ [ -L "$mnt/Applications" ] && [ "$(readlink "$mnt/Applications")" = /Applications ]; } ||
  wrong "the link to Applications is missing."
[ -f "$mnt/.DS_Store" ] || wrong "the window layout (.DS_Store) is missing."
[ -f "$mnt/.background.tiff" ] || wrong "the background picture (.background.tiff, 1x and 2x) is missing."
[ -f "$mnt/.VolumeIcon.icns" ] || wrong "the disk icon is missing."
```

Then `chmod +x apps/desktop/scripts/make-dmg.sh`.

- [ ] **Step 6: Run the test to see it pass**

Run: `apps/desktop/scripts/make-dmg.test.sh`
Expected: four `ok -` lines and `all passed`, exit 0. Then confirm nothing is left mounted: `hdiutil info | grep -c dmg-test` → `0` (and no `/Volumes/Voisynk*` from the test: `ls /Volumes`).

If test 1 fails, read the printed log: a dmgbuild error names the setting at fault; `uv run --locked` failing means `uv.lock` doesn't match `pyproject.toml` (re-run `uv lock`).

- [ ] **Step 7: Lint**

Run: `bash -n apps/desktop/scripts/make-dmg.sh apps/desktop/scripts/make-dmg.test.sh` and, if installed, `shellcheck apps/desktop/scripts/make-dmg.sh apps/desktop/scripts/make-dmg.test.sh`.
Expected: no errors (fix any shellcheck warning that is a real bug; quoting warnings must be fixed).

- [ ] **Step 8: Commit**

```bash
git add apps/desktop/dmg apps/desktop/scripts/make-dmg.sh apps/desktop/scripts/make-dmg.test.sh
git status --short   # no .venv, no dmg-env, no .dmg staged
git commit -m "feat(package): make-dmg.sh, a disk image laid out by dmgbuild, and its test"
```

---

### Task 3: package.sh uses make-dmg.sh

**Files:**
- Modify: `apps/desktop/scripts/package.sh` (the "The disk image" step, near the end)

- [ ] **Step 1: Replace the disk-image lines**

In `apps/desktop/scripts/package.sh`, replace this block:

```bash
echo "── The disk image"
# hdiutil rather than Tauri's dmg bundler, which lays its window out by scripting Finder (and times out without
# the Automation permission). ditto keeps the app's signature intact.
bundle="$desktop/src-tauri/target/$TARGET/release/bundle"
version="$(plutil -extract CFBundleShortVersionString raw "$bundle/macos/Voisynk.app/Contents/Info.plist")"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
ditto "$bundle/macos/Voisynk.app" "$stage/Voisynk.app"
ln -s /Applications "$stage/Applications"
mkdir -p "$bundle/dmg"
dmg="$bundle/dmg/Voisynk_${version}_aarch64.dmg"
hdiutil create -volname Voisynk -srcfolder "$stage" -ov -format UDZO "$dmg" >/dev/null
```

with:

```bash
echo "── The disk image"
# make-dmg.sh: its window shows how to drag Voisynk into Applications, laid out by dmgbuild rather than Tauri's dmg
# bundler, which scripts Finder (and times out without the Automation permission); it then checks the image.
bundle="$desktop/src-tauri/target/$TARGET/release/bundle"
version="$(plutil -extract CFBundleShortVersionString raw "$bundle/macos/Voisynk.app/Contents/Info.plist")"
dmg="$bundle/dmg/Voisynk_${version}_aarch64.dmg"
VOISYNK_UV="$binaries/uv-$TARGET" "$desktop/scripts/make-dmg.sh" "$bundle/macos/Voisynk.app" "$dmg"
```

Leave the notarizing block and the final `echo "$dmg"` as they are.

- [ ] **Step 2: Update the header comment**

In the header comment at the top of `package.sh`, change the first line's end so it names the new step. Replace:

```bash
# Builds Voisynk.app, its update archive and its .dmg for Apple Silicon: the macOS helper, a pinned uv, then `tauri
# build` with the bundle settings (tauri.bundle.json: the helper and uv inside the app, the engine's code as
# resources, the update archive), then the disk image. `npm run release` runs it to publish a version.
```

with:

```bash
# Builds Voisynk.app, its update archive and its .dmg for Apple Silicon: the macOS helper, a pinned uv, then `tauri
# build` with the bundle settings (tauri.bundle.json: the helper and uv inside the app, the engine's code as
# resources, the update archive), then the disk image (make-dmg.sh). `npm run release` runs it to publish a version.
```

- [ ] **Step 3: Check it**

Run:
```bash
bash -n apps/desktop/scripts/package.sh
grep -n "stage\|hdiutil create\|ln -s" apps/desktop/scripts/package.sh
```
Expected: no syntax error; the grep finds nothing (the staging folder, its trap and `hdiutil create` are gone). `grep -n 'dmg=' apps/desktop/scripts/release.mjs` still shows `dmg/Voisynk_${version}_aarch64.dmg`, the same path.

The full build runs in Task 5.

- [ ] **Step 4: Commit**

```bash
git add apps/desktop/scripts/package.sh
git commit -m "feat(package): the disk image comes from make-dmg.sh"
```

---

### Task 4: Docs

**Files:**
- Modify: `DEVELOPMENT.md` (section "Building Voisynk.app")
- Modify: `TECHNICAL_DECISION.md` (append §47)

- [ ] **Step 1: DEVELOPMENT.md**

In `DEVELOPMENT.md`, right after the paragraph that starts "This builds `Voisynk.app` and `Voisynk_0.1.0_aarch64.dmg`", add this paragraph:

```markdown
The disk image's window shows how to install: Voisynk on the left, an arrow, Applications on the right (`scripts/make-dmg.sh`, with dmgbuild pinned in `apps/desktop/dmg/`; the picture is `assets/brand/dmg/`). To re-make only the disk image from an app already built: `apps/desktop/scripts/make-dmg.sh <path/to/Voisynk.app> <out.dmg>`. The first build fetches Python and dmgbuild, so it needs the network. `apps/desktop/scripts/make-dmg.test.sh` checks it on a stand-in app.
```

- [ ] **Step 2: Decision log §47**

Append to the end of `TECHNICAL_DECISION.md` (after §45; §46 is launch item #13's, on another branch, and lands before or after this one; if `main` has §46 when this merges, §47 goes after it):

```markdown
# 47. The disk image shows how to install Voisynk (2026-12-01)

Spec: `docs/superpowers/specs/2026-12-01-designed-dmg-design.md`; plan: `docs/superpowers/plans/2026-12-01-designed-dmg.md`. Launch item #14.

**Before:** `package.sh` made the `.dmg` with `hdiutil` from a folder holding the app and a link to Applications. Opened, it showed a plain Finder window with the two icons wherever Finder put them.

**Now:** a 660 × 400 window with no toolbar or sidebar: Voisynk on the left, Applications on the right, a brand-blue arrow between them and "Drag Voisynk into Applications" under them, on a light wash (the user chose this look from three). The disk's own icon is Voisynk's.

- **The picture:** `assets/brand/dmg/background.svg`, rendered to `background.png` and `@2x` and committed; joined into one Retina TIFF in the image.
- **The layout: dmgbuild 2.0.0** (MIT; `ds_store` and `mac_alias`, same author, MIT), pinned with hashes in `apps/desktop/dmg/uv.lock` and run with the pinned uv. It writes Finder's window settings (`.DS_Store`) itself, so nothing scripts Finder and no Automation permission is asked. It copies the app with `ditto`, which keeps its signature. It runs at build time only: nothing of it ships, so `THIRD_PARTY_NOTICES.txt` doesn't change.
- **`scripts/make-dmg.sh`** makes the image, then mounts it read-only and checks it: the app's signature verifies (`codesign --verify --deep --strict`), Applications links to `/Applications`, and the layout, the Retina background and the disk icon are there. `package.sh` calls it; it also runs alone on an app already built. `make-dmg.test.sh` runs it on a stand-in app, signed and tampered.

**Turned down:**
- Scripting Finder (Tauri's dmg bundler, `create-dmg`): times out without the Automation permission (§23).
- A `.DS_Store` arranged once by hand and committed: no dependency, but a binary nobody can review, which breaks silently if the volume name or picture path changes, and is redone by hand.

**Checked on the user's Mac:** RESULT_OF_TASK_5
```

(Task 5 replaces `RESULT_OF_TASK_5` with what was actually seen; it is the only placeholder in this plan and is filled before the PR.)

- [ ] **Step 3: Commit**

```bash
git add DEVELOPMENT.md TECHNICAL_DECISION.md
git commit -m "docs: decision log §47, the designed disk image; make-dmg.sh in DEVELOPMENT.md"
```

---

### Task 5: A real build, by eye, and an install (controller, with the user)

Not for a subagent: it needs the signing identity in the keychain and the user's eyes.

- [ ] **Step 1: Build**

From the worktree (package.sh builds the helper and fetches uv itself), run:
```bash
APPLE_SIGNING_IDENTITY="Voisynk Local" npm run package -w apps/desktop
```
Expected: ends by printing `…/bundle/dmg/Voisynk_0.1.0_aarch64.dmg`, with no "The disk image isn't right" line. If "Voisynk Local" isn't in the keychain, ask the user (an ad-hoc `-` build also proves the layout).

- [ ] **Step 2: By eye, Light Mode**

`open` the `.dmg`. Check, and ask the user to confirm:
- the window is the picture's size, with nothing cut off at the bottom (the line under the icons fully visible) and no grey band;
- the Voisynk icon sits left of the arrow's tail and Applications right of its head, with the names under them;
- the picture is sharp (Retina);
- the disk's icon on the desktop / in Finder's sidebar is Voisynk's.

If the bottom is cut off (Finder counting the title bar inside the 400), raise the height in `window_rect` by the title bar (try `(660, 428)`), re-make with `make-dmg.sh` alone, and check again.

Eject it.

- [ ] **Step 3: By eye, Dark Mode**

Switch to Dark Mode, `open` the `.dmg` again. Check the icon names read on the light picture. **If they come out white and don't read, stop and bring the user the options** (e.g. a darker band behind the names, or a darker picture) before changing anything.

- [ ] **Step 4: An install**

Quit any running Voisynk. Move any existing `/Applications/Voisynk.app` aside only with the user's OK. Drag Voisynk onto Applications in the window, launch it from Applications, and confirm it opens (the menu-bar icon appears). Then put back whatever was there before.

- [ ] **Step 5: Fill §47 and commit**

Replace `RESULT_OF_TASK_5` in `TECHNICAL_DECISION.md` with what was seen, e.g. "the window in Light and Dark Mode, sharp on the built-in display, the names readable; a drag into Applications, and Voisynk launched from there." Commit:
```bash
git add TECHNICAL_DECISION.md
git commit -m "docs: §47, what was checked"
```

Then `superpowers:finishing-a-development-branch` (push, PR).
