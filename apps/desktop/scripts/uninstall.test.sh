#!/usr/bin/env bash
# Checks uninstall.sh against a fake home folder and a fake app: a dry run changes nothing, a real run removes
# every listed path (and only those), the permissions are reset before the app goes, a second run is harmless,
# a wrong app path is refused, and --after waits. Nothing real is touched: HOME is a temp folder, and tccutil,
# defaults, osascript, pgrep and pkill are stubs first on PATH.
# Run: bash apps/desktop/scripts/uninstall.test.sh
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
script="$here/../src-tauri/resources/uninstall.sh"
T="$(cd "$(mktemp -d)" && pwd -P)" # the real path: the script resolves the home folder with pwd -P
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
# Nothing is running by default; with $T/running-once, the app counts as running for one question only.
cat > "$T/bin/pgrep" <<STUB
#!/bin/bash
echo "pgrep \$*" >> "$T/calls.log"
if [ -f "$T/running-once" ] && [[ "\$*" == *voisynk-desktop* ]]; then rm -f "$T/running-once"; exit 0; fi
if [ -f "$T/engine-running-once" ] && [[ "\$*" == *engines* ]]; then rm -f "$T/engine-running-once"; exit 0; fi
exit 1
STUB
cat > "$T/bin/osascript" <<STUB
#!/bin/bash
echo "osascript \$*" >> "$T/calls.log"
for last; do :; done
case "\$last" in "$T"/*) ;; *) echo "stub: refusing \$last" >&2; exit 1 ;; esac
[ ! -f "$T/osascript-fails" ] || exit 1
mkdir -p "$H/.Trash"
mv "\$last" "$H/.Trash/"
STUB

# Fresh fake home and app.
setup() {
  rm -rf "$H" "$T/Applications" "$T/calls.log" "$T/running-once" "$T/engine-running-once" "$T/osascript-fails"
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
  plutil -create xml1 "$APP/Contents/Info.plist"
  plutil -insert CFBundleIdentifier -string "$ID" "$APP/Contents/Info.plist"
}

# Runs a fresh copy, so a run with --after (which deletes its own file) can never remove the real script.
run() { cp "$script" "$T/run.sh"; HOME="$H" PATH="$T/bin:$PATH" /bin/bash "$T/run.sh" "$@"; }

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
grep -qxF "tccutil reset All $ID" "$T/calls.log" || ok=0
[ "$(grep -c '^tccutil' "$T/calls.log")" = 1 ] || ok=0
grep -qxF "defaults delete $ID" "$T/calls.log" || ok=0
t1="$(grep -n '^tccutil reset All' "$T/calls.log" | head -1 | cut -d: -f1)"
o="$(grep -n '^osascript' "$T/calls.log" | head -1 | cut -d: -f1)"
if [ -z "$t1" ] || [ -z "$o" ] || [ "$t1" -ge "$o" ]; then ok=0; fi
# only this user's processes are asked about
uid="$(id -u)"
grep -q '^pgrep' "$T/calls.log" || ok=0
if grep -E '^(pgrep|pkill)' "$T/calls.log" | grep -qv "^p[a-z]* -U $uid -f "; then ok=0; fi
[ "$(echo "$out" | tail -1)" = "Voisynk is uninstalled." ] || ok=0
if [ "$ok" = 1 ]; then pass "a real run removes every listed path, keeps the rest, resets permissions first (with one call), asks only about this user's processes, trashes the app"; else fail "a real run removes every listed path, keeps the rest, resets permissions first (with one call), asks only about this user's processes, trashes the app"; echo "$out" >&2; cat "$T/calls.log" >&2; fi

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
sleep 2 &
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

# 7. --after with no value, or with another option as its value: refused quickly, nothing removed.
setup
run "$APP" --after > "$T/after.out" 2>&1 &
bgpid=$!
for _ in $(seq 1 30); do kill -0 "$bgpid" 2>/dev/null || break; sleep 0.1; done
if kill -0 "$bgpid" 2>/dev/null; then
  kill "$bgpid" 2>/dev/null || true
  fail "--after alone exits at once"
else
  rc=0; wait "$bgpid" || rc=$?
  if [ "$rc" -ne 0 ]; then pass "--after alone exits at once, with an error"; else fail "--after alone exits at once, with an error"; fi
fi
rc=0
run --after --dry-run "$APP" >/dev/null 2>&1 || rc=$?
if [ "$rc" -ne 0 ] && all_listed_there && [ -d "$APP" ]; then
  pass "--after --dry-run is refused and nothing is removed"
else
  fail "--after --dry-run is refused and nothing is removed"
fi

# 8. An empty home, or the root folder: refused before anything runs.
for badhome in "" "/"; do
  setup
  rc=0
  HOME="$badhome" PATH="$T/bin:$PATH" /bin/bash "$script" "$APP" >/dev/null 2>&1 || rc=$?
  if [ "$rc" -ne 0 ] && [ ! -s "$T/calls.log" ] && [ -d "$APP" ] && all_listed_there; then
    pass "HOME='$badhome' is refused, with no command run"
  else
    fail "HOME='$badhome' is refused, with no command run"
  fi
done

# 9. A link named Voisynk.app, and an app with another bundle id: refused, nothing removed, nothing run.
setup
mkdir -p "$T/real/Elsewhere.app/Contents"
ln -s "$T/real/Elsewhere.app" "$T/Applications/Voisynk-link.app"
rc=0
run "$T/Applications/Voisynk-link.app" >/dev/null 2>&1 || rc=$?
if [ "$rc" -ne 0 ] && [ ! -s "$T/calls.log" ] && all_listed_there && [ -d "$T/real/Elsewhere.app" ]; then
  pass "a link named like Voisynk is refused"
else
  fail "a link named like Voisynk is refused"
fi
setup
plutil -replace CFBundleIdentifier -string com.example.other "$APP/Contents/Info.plist"
rc=0
run "$APP" >/dev/null 2>&1 || rc=$?
if [ "$rc" -ne 0 ] && [ ! -s "$T/calls.log" ] && all_listed_there && [ -d "$APP" ]; then
  pass "an app with another bundle identifier is refused"
else
  fail "an app with another bundle identifier is refused"
fi

# 10. The app already deleted (the pasted command's case): the rest still goes.
setup
rm -rf "$APP"
out="$(run "$APP" 2>&1)"
if all_listed_gone && [ "$(echo "$out" | tail -1)" = "Voisynk is uninstalled." ]; then
  pass "with the app already gone, the rest is still removed"
else
  fail "with the app already gone, the rest is still removed"; echo "$out" >&2
fi

# 11. The app running: stopped by its pattern before anything is deleted.
setup
touch "$T/running-once"
out="$(run "$APP" 2>&1)"
if grep -qE "^pkill -U $(id -u) -f /Voisynk\.app/Contents/MacOS/voisynk-desktop" "$T/calls.log" && all_listed_gone; then
  pass "a running Voisynk is stopped first"
else
  fail "a running Voisynk is stopped first"; cat "$T/calls.log" >&2
fi

# 11b. The engine outliving the app: stopped by its pattern, whatever way the home folder is written.
setup
touch "$T/engine-running-once"
out="$(run "$APP" 2>&1)"
if grep -qF "pkill -U $(id -u) -f /Library/Application Support/Voisynk/engines/[^/]*/env/bin/python" "$T/calls.log" && all_listed_gone; then
  pass "an engine left running is stopped"
else
  fail "an engine left running is stopped"; cat "$T/calls.log" >&2
fi

# 12. The Trash move fails: the app stays, and the closing line says what to do instead of claiming success.
setup
touch "$T/osascript-fails"
out="$(run "$APP" 2>&1)"
if [ -d "$APP" ] && echo "$out" | grep -qxF "Almost done: drag Voisynk to the Trash." && ! echo "$out" | grep -qF "Voisynk is uninstalled."; then
  pass "an app left behind gets the drag-to-Trash line"
else
  fail "an app left behind gets the drag-to-Trash line"; echo "$out" >&2
fi

# 13. A wrong app name runs no command at all.
setup
mkdir -p "$T/Applications/Other.app"
run "$T/Applications/Other.app" >/dev/null 2>&1 || true
if [ ! -s "$T/calls.log" ]; then pass "a refused app runs no command"; else fail "a refused app runs no command"; fi

# 14. Started with --after (the app's temp copy), the script file is gone afterwards; run without it, the file stays.
setup
cp "$script" "$T/copy-after.sh"
cp "$script" "$T/copy-plain.sh"
HOME="$H" PATH="$T/bin:$PATH" /bin/bash "$T/copy-after.sh" --after 999999 "$APP" >/dev/null 2>&1 || true
setup
HOME="$H" PATH="$T/bin:$PATH" /bin/bash "$T/copy-plain.sh" "$APP" >/dev/null 2>&1 || true
if [ ! -e "$T/copy-after.sh" ] && [ -f "$T/copy-plain.sh" ]; then
  pass "a copy run with --after removes itself, and one run by hand stays"
else
  fail "a copy run with --after removes itself, and one run by hand stays"
fi

if [ "$failures" -ne 0 ]; then
  echo "uninstall.sh: $failures check(s) failed" >&2
  exit 1
fi
echo "uninstall.sh: all checks passed"
