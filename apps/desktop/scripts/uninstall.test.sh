#!/usr/bin/env bash
# Checks uninstall.sh against a fake home folder and a fake app: a dry run changes nothing, a real run removes
# every listed path (and only those), the permissions are reset before the app goes, a second run is harmless,
# a wrong app path is refused, and --after waits. Nothing real is touched: HOME is a temp folder, and tccutil,
# defaults, osascript, pgrep and pkill are stubs first on PATH.
# Run: bash apps/desktop/scripts/uninstall.test.sh
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
script="$here/../src-tauri/resources/uninstall.sh"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
failures=0

pass() { echo "ok - $1"; }
fail() { echo "not ok - $1" >&2; failures=$((failures + 1)); }

H="$T/home"
L="$H/Library"
ID=dev.voisynk.desktop
APP="$T/Applications/Voisynk.app"
listed=(
  "$L/Application Support/Voisynk"
  "$L/Application Support/$ID"
  "$L/Caches/Voisynk"
  "$L/Caches/$ID"
  "$L/Logs/Voisynk"
  "$L/WebKit/$ID"
  "$L/HTTPStorages/$ID"
  "$L/Preferences/$ID.plist"
  "$L/Saved Application State/$ID.savedState"
  "$L/LaunchAgents/Voisynk.plist"
)

# Stubs: each records its call; osascript also moves its last argument into the fake Trash.
mkdir -p "$T/bin" "$H"
for name in tccutil defaults osascript pgrep pkill; do
  cat > "$T/bin/$name" <<STUB
#!/bin/bash
echo "\$(basename "\$0") \$*" >> "$T/calls.log"
STUB
  chmod +x "$T/bin/$name"
done
# Nothing is running by default.
printf '#!/bin/bash\necho "pgrep $*" >> "%s/calls.log"\nexit 1\n' "$T" > "$T/bin/pgrep"
cat > "$T/bin/osascript" <<STUB
#!/bin/bash
echo "osascript \$*" >> "$T/calls.log"
for last; do :; done
mkdir -p "$H/.Trash"
mv "\$last" "$H/.Trash/"
STUB

# Fresh fake home and app.
setup() {
  rm -rf "$H" "$T/Applications" "$T/calls.log"
  mkdir -p "$H"
  : > "$T/calls.log"
  for p in "${listed[@]}"; do
    case "$p" in
      *.plist) mkdir -p "$(dirname "$p")"; echo x > "$p" ;;
      *) mkdir -p "$p"; echo x > "$p/file" ;;
    esac
  done
  mkdir -p "$L/Application Support/Other" "$L/Caches/Other"
  echo keep > "$L/Application Support/Other/keep.txt"
  echo keep > "$L/Caches/Other/keep.txt"
  mkdir -p "$APP/Contents"
  echo x > "$APP/Contents/Info.plist"
}

run() { HOME="$H" PATH="$T/bin:$PATH" /bin/bash "$script" "$@"; }

all_listed_gone() { for p in "${listed[@]}"; do [ ! -e "$p" ] || return 1; done; }
all_listed_there() { for p in "${listed[@]}"; do [ -e "$p" ] || return 1; done; }

# 1. Dry run: says what would go, changes nothing, calls neither tccutil nor osascript.
setup
out="$(run --dry-run "$APP" 2>&1)"
ok=1
for p in "${listed[@]}"; do echo "$out" | grep -qxF "would remove: $p" || ok=0; done
echo "$out" | grep -qxF "would remove: the Accessibility and Screen Recording permissions" || ok=0
echo "$out" | grep -qxF "would move to the Trash: $APP" || ok=0
all_listed_there || ok=0
[ -d "$APP" ] || ok=0
if grep -qE '^(tccutil|osascript)' "$T/calls.log"; then ok=0; fi
if [ "$ok" = 1 ]; then pass "a dry run lists everything and changes nothing"; else fail "a dry run lists everything and changes nothing"; echo "$out" >&2; fi

# 2. Real run.
setup
out="$(run "$APP" 2>&1)"
ok=1
all_listed_gone || ok=0
[ -f "$L/Application Support/Other/keep.txt" ] || ok=0
[ -f "$L/Caches/Other/keep.txt" ] || ok=0
[ -d "$H/.Trash/Voisynk.app" ] || ok=0
[ ! -e "$APP" ] || ok=0
grep -qxF "tccutil reset Accessibility $ID" "$T/calls.log" || ok=0
grep -qxF "tccutil reset ScreenCapture $ID" "$T/calls.log" || ok=0
grep -qxF "defaults delete $ID" "$T/calls.log" || ok=0
t1="$(grep -n '^tccutil reset Accessibility' "$T/calls.log" | head -1 | cut -d: -f1)"
t2="$(grep -n '^tccutil reset ScreenCapture' "$T/calls.log" | head -1 | cut -d: -f1)"
o="$(grep -n '^osascript' "$T/calls.log" | head -1 | cut -d: -f1)"
if [ -z "$t1" ] || [ -z "$t2" ] || [ -z "$o" ] || [ "$t1" -ge "$o" ] || [ "$t2" -ge "$o" ]; then ok=0; fi
[ "$(echo "$out" | tail -1)" = "Voisynk is uninstalled." ] || ok=0
if [ "$ok" = 1 ]; then pass "a real run removes every listed path, keeps the rest, resets permissions first, trashes the app"; else fail "a real run removes every listed path, keeps the rest, resets permissions first, trashes the app"; echo "$out" >&2; cat "$T/calls.log" >&2; fi

# 3. Second run: nothing left, still fine.
if out="$(run "$APP" 2>&1)" && [ "$(echo "$out" | tail -1)" = "Voisynk is uninstalled." ]; then
  pass "running again with nothing left is fine"
else
  fail "running again with nothing left is fine"; echo "$out" >&2
fi

# 4. A failing tccutil gets the manual line.
setup
printf '#!/bin/bash\necho "tccutil $*" >> "%s/calls.log"\nexit 64\n' "$T" > "$T/bin/tccutil"
out="$(run "$APP" 2>&1)"
if echo "$out" | grep -qxF "To remove Voisynk from Privacy & Security, select it under Accessibility and Screen Recording and click −."; then
  pass "a failed permission reset says how to finish by hand"
else
  fail "a failed permission reset says how to finish by hand"; echo "$out" >&2
fi
printf '#!/bin/bash\necho "tccutil $*" >> "%s/calls.log"\n' "$T" > "$T/bin/tccutil"

# 5. A wrong app path is refused and nothing is touched.
setup
mkdir -p "$T/Applications/Other.app"
rc=0
run "$T/Applications/Other.app" >/dev/null 2>&1 || rc=$?
if [ "$rc" -ne 0 ] && [ -d "$T/Applications/Other.app" ] && all_listed_there; then
  pass "a path that isn't Voisynk is refused and nothing is removed"
else
  fail "a path that isn't Voisynk is refused and nothing is removed (exit $rc)"
fi

# 6. --after waits for the process.
setup
sleep 1 &
pid=$!
start=$SECONDS
out="$(run --after "$pid" "$APP" 2>&1)"
elapsed=$((SECONDS - start))
if [ "$elapsed" -ge 1 ] && all_listed_gone && [ ! -e "$APP" ]; then
  pass "--after waits for the process, then uninstalls"
else
  fail "--after waits for the process, then uninstalls (took ${elapsed}s)"; echo "$out" >&2
fi
wait "$pid" 2>/dev/null || true

if [ "$failures" -ne 0 ]; then
  echo "uninstall.sh: $failures check(s) failed" >&2
  exit 1
fi
echo "uninstall.sh: all checks passed"
