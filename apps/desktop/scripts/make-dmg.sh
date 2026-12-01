#!/usr/bin/env bash
# Makes Voisynk's disk image from a built Voisynk.app: its window shows the app, a link to Applications and a
# picture with an arrow between them (assets/brand/dmg), laid out by dmgbuild (dmg/settings.py), which writes
# Finder's window settings itself instead of scripting Finder (decision log §47). Then it checks the image.
#
#   scripts/make-dmg.sh <path/to/Voisynk.app> <out.dmg>
#
# package.sh runs it; it also runs on its own, to re-make the image from an app already built. It uses the uv in
# VOISYNK_UV (package.sh passes its pinned one), else the pinned one if package.sh has fetched it, else the uv on the
# PATH. The first run needs the network: uv fetches Python and dmgbuild, as dmg/uv.lock pins them, into
# src-tauri/target/dmg-env. dmgbuild makes the image with `diskutil image`, so this needs macOS 14 or newer.
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "Usage: $0 <Voisynk.app> <out.dmg>" >&2
  exit 2
fi
app="${1%/}"
dmg="$2"
desktop="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(cd "$desktop/../.." && pwd)"

if [ "$(basename "$app")" != "Voisynk.app" ] || [ ! -d "$app" ]; then
  echo "No Voisynk.app at $app." >&2
  exit 1
fi
pinned="$desktop/src-tauri/binaries/uv-aarch64-apple-darwin"
if [ -n "${VOISYNK_UV:-}" ]; then
  uv="$VOISYNK_UV"
elif [ -x "$pinned" ]; then
  uv="$pinned"
else
  uv="$(command -v uv || true)"
fi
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
  Voisynk "$dmg" || {
  echo "dmgbuild couldn't make the disk image (its output is above)." >&2
  exit 1
}

# The checks: mounted read-only where Finder won't show it, and always detached.
wrong() {
  echo "The disk image isn't right: $1" >&2
  exit 1
}
mnt="$(mktemp -d)"
mounted=0
cleanup() {
  if [ "$mounted" -eq 1 ] && ! hdiutil detach "$mnt" -quiet > /dev/null 2>&1; then
    if ! hdiutil detach "$mnt" -force -quiet > /dev/null 2>&1; then
      echo "Couldn't detach the disk image from $mnt." >&2
    fi
  fi
  rmdir "$mnt" 2> /dev/null || true
}
trap cleanup EXIT
hdiutil attach "$dmg" -readonly -nobrowse -noautoopen -mountpoint "$mnt" -quiet ||
  wrong "it couldn't be mounted to check it."
mounted=1

[ -d "$mnt/Voisynk.app" ] || wrong "Voisynk.app is missing."
if ! reason="$(codesign --verify --deep --strict "$mnt/Voisynk.app" 2>&1)"; then
  echo "$reason" >&2
  wrong "Voisynk.app's signature doesn't verify."
fi
{ [ -L "$mnt/Applications" ] && [ "$(readlink "$mnt/Applications")" = /Applications ]; } ||
  wrong "the link to Applications is missing."
[ -f "$mnt/.DS_Store" ] || wrong "the window layout (.DS_Store) is missing."
[ -f "$mnt/.background.tiff" ] || wrong "the background picture (.background.tiff, 1x and 2x) is missing."
[ -f "$mnt/.VolumeIcon.icns" ] || wrong "the disk icon is missing."
