#!/bin/bash
# Uninstalls Voisynk from this Mac: the app, everything it saved, Launch at Startup and its permissions.
# The only list of what Voisynk leaves behind. The app runs it from Settings → General ("Uninstall Voisynk…"), and
# each release uploads it, so the README's one command (curl … | bash) runs this same file.
#   uninstall.sh [--after PID] [--dry-run] [APP]   (APP: /Applications/Voisynk.app when not given)
# --after: wait (up to 10 s) for that process, the app quitting, so it can't write a file again once deleted.
# --dry-run: say what would be removed, and change nothing (a test build's button).
# Never sudo; nothing outside this user's home folder but APP.
set -u

ID=dev.voisynk.desktop

main() {
  local app=/Applications/Voisynk.app after="" dry=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --after)
        if [ $# -lt 2 ]; then echo "--after needs a process number" >&2; exit 2; fi
        after="$2"
        case "$after" in ''|*[!0-9]*) echo "--after needs a process number" >&2; exit 2 ;; esac
        shift 2 ;;
      --dry-run) dry=1; shift ;;
      *) app="$1"; shift ;;
    esac
  done

  # Never as root (the home folder would be root's), and only with a real home folder of this user's.
  [ "$(/usr/bin/id -u)" -ne 0 ] || { echo "Run this without sudo." >&2; exit 2; }
  local home
  home="$(cd "${HOME:-/nonexistent}" 2>/dev/null && pwd -P)"
  if [ -z "$home" ] || [ "$home" = "/" ] || [ "$(/usr/bin/stat -f %u "$home" 2>/dev/null)" != "$(/usr/bin/id -u)" ]; then
    echo "Can't find your home folder." >&2
    exit 2
  fi
  local L="$home/Library"

  case "$(basename "$app")" in
    Voisynk*.app) ;;
    *) echo "Not Voisynk: $app" >&2; exit 2 ;;
  esac
  # Really Voisynk, not just named so: not a link, and with Voisynk's bundle identifier.
  if [ -e "$app" ] || [ -L "${app%/}" ]; then
    if [ -L "${app%/}" ] || [ "$(/usr/bin/plutil -extract CFBundleIdentifier raw -o - "$app/Contents/Info.plist" 2>/dev/null)" != "$ID" ]; then
      echo "Not Voisynk: $app" >&2
      exit 2
    fi
  fi

  local paths=(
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
  local p

  if [ "$dry" = 1 ]; then
    for p in "${paths[@]}"; do [ -e "$p" ] && echo "would remove: $p"; done
    echo "would remove: the Accessibility and Screen Recording permissions"
    [ -d "$app" ] && echo "would move to the Trash: $app"
    exit 0
  fi

  # Voisynk quitting by itself (the app's button): waited for, up to 10 s. Still running after that, or run by hand
  # (the pasted command): stopped here, and then its engine.
  local uid _ exe="/Voisynk.app/Contents/MacOS/voisynk-desktop"
  # no home prefix: the engine's command line has the home folder as written, not as resolved
  local engine="/Library/Application Support/Voisynk/engines/[^/]*/env/bin/python"
  uid="$(/usr/bin/id -u)"
  if [ -n "$after" ]; then
    for _ in $(seq 1 100); do kill -0 "$after" 2>/dev/null || break; sleep 0.1; done
  fi
  if pgrep -U "$uid" -f "$exe" >/dev/null 2>&1; then
    pkill -U "$uid" -f "$exe" 2>/dev/null
    for _ in $(seq 1 100); do pgrep -U "$uid" -f "$exe" >/dev/null 2>&1 || break; sleep 0.1; done
  fi
  if pgrep -U "$uid" -f "$engine" >/dev/null 2>&1; then # the engine, if it outlived the app
    pkill -U "$uid" -f "$engine" 2>/dev/null
    for _ in $(seq 1 20); do pgrep -U "$uid" -f "$engine" >/dev/null 2>&1 || break; sleep 0.1; done
  fi

  # The permissions first, while the app is still where macOS knows it ("No such bundle identifier" once it's gone).
  local permissions=1
  tccutil reset All "$ID" >/dev/null 2>&1 || permissions=0

  for p in "${paths[@]}"; do rm -rf "$p"; done
  defaults delete "$ID" >/dev/null 2>&1 # macOS's cached copy of the preferences file

  # To the Trash, not deleted: a mistaken uninstall can still get the app back. NSFileManager's trash renames on a clash
  # and needs no permission (Terminal can't even list ~/.Trash without Full Disk Access).
  if [ -d "$app" ]; then
    osascript -l JavaScript \
      -e 'function run(argv) { ObjC.import("Foundation"); return $.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(argv[0]), null, null) }' \
      "$app" >/dev/null 2>&1
  fi

  if [ -d "$app" ]; then
    echo "Almost done: drag Voisynk to the Trash."
  else
    echo "Voisynk is uninstalled."
  fi
  [ "$permissions" = 1 ] || echo "To remove Voisynk from Privacy & Security, select it under Accessibility and Screen Recording and click −."
  # The app's temp copy of this script (started with --after) removes itself; a file run by hand stays ($0 is "bash" when piped).
  if [ -n "$after" ]; then rm -f "$0"; fi
  exit 0
}

main "$@"
