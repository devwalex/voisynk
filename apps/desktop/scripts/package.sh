#!/usr/bin/env bash
# Builds Voisynk.app, its update archive and its .dmg for Apple Silicon: the macOS helper, a pinned uv, then `tauri
# build` with the bundle settings (tauri.bundle.json: the helper and uv inside the app, the engine's code as
# resources, the update archive), then the disk image. `npm run release` runs it to publish a version.
#
# Needs APPLE_SIGNING_IDENTITY: "Voisynk Local" (the certificate the README makes), or "-" for an ad-hoc build.
# macOS ties Accessibility and Screen Recording to the signature, and an ad-hoc one changes with every build.
# Needs cargo-about (cargo install cargo-about --locked --features cli) for the notices inside the app.
# The update archive is signed with the update key, ~/.tauri/voisynk-updater.key, its password in the keychain as
# "voisynk-updater-key" (README: Making a release); TAURI_SIGNING_PRIVATE_KEY(_PASSWORD) replace them when set.
# Without a key, the app is built without an update archive.
# VOISYNK_UPDATE_FEED: a test build, which checks that feed (plain http allowed) instead of GitHub's.
# APPLE_API_ISSUER, APPLE_API_KEY and APPLE_API_KEY_PATH (an App Store Connect API key): Tauri notarizes the app,
# and the disk image is notarized here; without them, nothing is notarized.
set -euo pipefail

UV_VERSION=0.11.23
# A new version: refresh notices/uv-LICENSE-MIT from its tag (curl …/astral-sh/uv/<version>/LICENSE-MIT).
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
if ! cargo about --version > /dev/null 2>&1; then
  echo "Building needs cargo-about, to list the Rust crates' licences: cargo install cargo-about --locked --features cli" >&2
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

echo "── The notices"
# THIRD_PARTY_NOTICES.txt, inside the app (tauri.bundle.json): the licences of what it ships (scripts/notices.mjs).
notices="$desktop/src-tauri/target/notices"
rm -rf "$notices"
mkdir -p "$notices"
# cargo-about may fetch a licence text from a crate's repository when the crate ships none (so this needs the network):
# wanted, the full text over a generic one.
(cd "$desktop/src-tauri" && cargo about generate -c "$desktop/notices/about.toml" "$desktop/notices/about.hbs" -o "$notices/rust.txt")
node "$desktop/scripts/notices.mjs" "$notices/rust.txt" "$UV_VERSION" "$notices/THIRD_PARTY_NOTICES.txt"

echo "── The app icon"
# The Icon Composer icon (icons/Voisynk.icon) compiled into Assets.car, which macOS 26 shows in its own shape, with its
# dark and tinted looks; tauri.bundle.json puts it in the app and Info.icon.plist names it. Here rather than through
# Tauri's own .icon support, whose actool run fails inside `tauri build` (decision log §38). Paths are absolute: actool
# works in a background process with its own current folder.
icon="$desktop/src-tauri/target/app-icon"
rm -rf "$icon"
mkdir -p "$icon"
xcrun actool "$desktop/src-tauri/icons/Voisynk.icon" --compile "$icon" --output-format human-readable-text --warnings \
  --output-partial-info-plist "$icon/partial.plist" --app-icon Voisynk --include-all-app-icons \
  --enable-on-demand-resources NO --development-region en --target-device mac --minimum-deployment-target 15.2 \
  --platform macosx > "$icon/actool.txt" 2>&1 || true
if [ ! -f "$icon/Assets.car" ]; then
  echo "Couldn't build the app icon (Xcode 26 or newer is needed):" >&2
  cat "$icon/actool.txt" >&2
  exit 1
fi

echo "── Voisynk.app"
cd "$desktop"
configs=(--config src-tauri/tauri.bundle.json)
signing=() # the update key, for `tauri build` only
key="$HOME/.tauri/voisynk-updater.key"
if [ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
  : # tauri reads it from the environment
elif [ -f "$key" ]; then
  password="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-$(security find-generic-password -s voisynk-updater-key -w 2>/dev/null || true)}"
  signing=(TAURI_SIGNING_PRIVATE_KEY="$(cat "$key")" TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$password")
else
  echo "No update key at $key: building without an update archive (README: Making a release)." >&2
  configs+=(--config '{"bundle":{"createUpdaterArtifacts":false}}')
fi
if [ -n "${VOISYNK_UPDATE_FEED:-}" ]; then
  echo "A test build: it checks $VOISYNK_UPDATE_FEED for updates." >&2
  configs+=(--config "{\"plugins\":{\"updater\":{\"endpoints\":[\"$VOISYNK_UPDATE_FEED\"],\"dangerousInsecureTransportProtocol\":true}}}")
fi
# Exported in a subshell: the key reaches `tauri build` alone, and never shows in the process list.
(
  if [ ${#signing[@]} -gt 0 ]; then export "${signing[@]}"; fi
  npx tauri build --target "$TARGET" --bundles app "${configs[@]}"
)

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
if [ -n "${APPLE_API_ISSUER:-}" ] && [ -n "${APPLE_API_KEY:-}" ] && [ -n "${APPLE_API_KEY_PATH:-}" ]; then
  echo "── Notarizing the disk image"
  xcrun notarytool submit "$dmg" --key "$APPLE_API_KEY_PATH" --key-id "$APPLE_API_KEY" --issuer "$APPLE_API_ISSUER" --wait
  xcrun stapler staple "$dmg"
else
  echo "Not notarized: no Apple credentials (APPLE_API_ISSUER, APPLE_API_KEY, APPLE_API_KEY_PATH)." >&2
fi
echo "$dmg"
