#!/usr/bin/env bash
# Checks make-dmg.sh on a small stand-in Voisynk.app, signed ad hoc: a good app gives a disk image that passes
# make-dmg.sh's own checks, an app whose signature is broken is refused, and a wrong call says how to call it.
# Run: apps/desktop/scripts/make-dmg.test.sh (a minute or so; the first run fetches Python and dmgbuild).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
work_real="$(cd "$work" && pwd -P)"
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

# 2b. A trailing slash on the app path (tab-completion adds one) works too.
if "$here/make-dmg.sh" "$work/good/Voisynk.app/" "$work/out/slash.dmg" > "$work/slash.log" 2>&1 && [ -f "$work/out/slash.dmg" ]; then
  pass "an app path with a trailing slash works"
else
  fail "an app path with a trailing slash works"
  cat "$work/slash.log" >&2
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

# 5. Nothing from the test is left mounted (hdiutil may print /private/var/... for /var/...).
if hdiutil info | grep -qF -e "$work" -e "$work_real"; then
  fail "an image from the test is still mounted"
else
  pass "nothing is left mounted"
fi

if [ "$failures" -gt 0 ]; then
  echo "$failures failed" >&2
  exit 1
fi
echo "all passed"
