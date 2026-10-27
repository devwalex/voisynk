#!/usr/bin/env bash
# Builds Voisynk.app and its .dmg for Apple Silicon: the macOS helper, a pinned uv, then `tauri build` with the
# bundle settings (tauri.bundle.json: the helper and uv inside the app, the engine's code as resources), then the
# disk image.
#
# Needs APPLE_SIGNING_IDENTITY: "Voisynk Local" (the certificate the README makes), or "-" for an ad-hoc build.
# macOS ties Accessibility and Screen Recording to the signature, and an ad-hoc one changes with every build.
set -euo pipefail

UV_VERSION=0.11.23
UV_SHA256=71ef9de85db820749b3b12b7585624ee279e9c5afcbc6f8236bc3d628c4305b0
TARGET=aarch64-apple-darwin

desktop="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(cd "$desktop/../.." && pwd)"
binaries="$desktop/src-tauri/binaries"

if [ -z "${APPLE_SIGNING_IDENTITY:-}" ]; then
  echo "Set APPLE_SIGNING_IDENTITY to \"Voisynk Local\" (see the README), or to \"-\" for an ad-hoc build." >&2
  echo "An ad-hoc build loses its Accessibility and Screen Recording permissions every time it's replaced." >&2
  exit 1
fi
if [ "$APPLE_SIGNING_IDENTITY" = "-" ]; then
  echo "Ad-hoc signing: macOS will ask for the permissions again after each update." >&2
fi
if [ "$APPLE_SIGNING_IDENTITY" != "-" ] && ! security find-identity -v -p codesigning | grep -qF "\"$APPLE_SIGNING_IDENTITY\""; then
  echo "No valid code-signing identity \"$APPLE_SIGNING_IDENTITY\" in the keychain: see the README (Building Voisynk.app)." >&2
  exit 1
fi
mkdir -p "$binaries"

echo "── The macOS helper"
(cd "$repo/adapters/macos" && swift build -c release --arch arm64)
cp "$(cd "$repo/adapters/macos" && swift build -c release --arch arm64 --show-bin-path)/voisynk-mac" "$binaries/voisynk-mac-$TARGET"

echo "── uv $UV_VERSION"
archive="$binaries/uv-$UV_VERSION-$TARGET.tar.gz"
if [ ! -f "$archive" ] || [ "$(shasum -a 256 "$archive" | cut -d' ' -f1)" != "$UV_SHA256" ]; then
  /usr/bin/curl --location --fail --silent --show-error --output "$archive" \
    "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-$TARGET.tar.gz"
fi
if [ "$(shasum -a 256 "$archive" | cut -d' ' -f1)" != "$UV_SHA256" ]; then
  rm -f "$archive"
  echo "The uv download didn't match its checksum." >&2
  exit 1
fi
tar -xzf "$archive" -C "$binaries" --strip-components 1 "uv-$TARGET/uv"
mv "$binaries/uv" "$binaries/uv-$TARGET"

echo "── Voisynk.app"
cd "$desktop"
npx tauri build --target "$TARGET" --bundles app --config src-tauri/tauri.bundle.json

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
echo "$dmg"
