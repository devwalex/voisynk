#!/bin/bash
# Uninstalls Voisynk from this Mac: the app, everything it saved, Launch at Startup and its two permissions.
# The only list of what Voisynk leaves behind. The app runs it from Settings → General ("Uninstall Voisynk…"), and
# each release uploads it, so the README's one command (curl … | bash) runs this same file.
#   uninstall.sh [--after PID] [--dry-run] [APP]   (APP: /Applications/Voisynk.app when not given)
# --after: wait (up to 10 s) for that process, the app quitting, so it can't write a file again once deleted.
# --dry-run: say what would be removed, and change nothing (a test build's button).
# Never sudo; nothing outside this user's home folder but APP.
set -u

ID=dev.voisynk.desktop
app=/Applications/Voisynk.app
after=""
dry=0
while [ $# -gt 0 ]; do
  case "$1" in
    --after) after="${2:-}"; shift 2 ;;
    --dry-run) dry=1; shift ;;
    *) app="$1"; shift ;;
  esac
done

case "$(basename "$app")" in
  Voisynk*.app) ;;
  *) echo "Not Voisynk: $app" >&2; exit 2 ;;
esac

L="$HOME/Library"
paths=(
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

if [ "$dry" = 1 ]; then
  for p in "${paths[@]}"; do [ -e "$p" ] && echo "would remove: $p"; done
  echo "would remove: the Accessibility and Screen Recording permissions"
  [ -d "$app" ] && echo "would move to the Trash: $app"
  exit 0
fi

# Voisynk quitting by itself (the app's button), or still running (the pasted command): stopped first, with its engine.
if [ -n "$after" ]; then
  for _ in $(seq 1 100); do kill -0 "$after" 2>/dev/null || break; sleep 0.1; done
elif pgrep -f "/Voisynk.app/Contents/MacOS/voisynk-desktop" >/dev/null 2>&1; then
  pkill -f "/Voisynk.app/Contents/MacOS/voisynk-desktop" 2>/dev/null
  for _ in $(seq 1 100); do pgrep -f "/Voisynk.app/Contents/MacOS/voisynk-desktop" >/dev/null 2>&1 || break; sleep 0.1; done
fi
pkill -f "$L/Application Support/Voisynk/" 2>/dev/null # the engine, if it outlived the app

# The permissions first, while the app is still where macOS knows it ("No such bundle identifier" once it's gone).
permissions=1
tccutil reset Accessibility "$ID" >/dev/null 2>&1 || permissions=0
tccutil reset ScreenCapture "$ID" >/dev/null 2>&1 || permissions=0

for p in "${paths[@]}"; do rm -rf "$p"; done
defaults delete "$ID" >/dev/null 2>&1 # macOS's cached copy of the preferences file

# To the Trash, not deleted: a mistaken uninstall can still get the app back. NSFileManager's trash renames on a clash
# and needs no permission (Terminal can't even list ~/.Trash without Full Disk Access).
if [ -d "$app" ]; then
  osascript -l JavaScript \
    -e 'function run(argv) { ObjC.import("Foundation"); return $.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(argv[0]), null, null) }' \
    "$app" >/dev/null 2>&1
fi

echo "Voisynk is uninstalled."
[ -d "$app" ] && echo "To finish, drag Voisynk from Applications to the Trash."
[ "$permissions" = 1 ] || echo "To remove Voisynk from Privacy & Security, select it under Accessibility and Screen Recording and click −."
exit 0
