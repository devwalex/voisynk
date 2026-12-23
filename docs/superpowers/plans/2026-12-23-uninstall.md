# Uninstall in one step: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Voisynk uninstalls in one step: a button in Settings → General, or one pasted command, both running the same `uninstall.sh`.

**Architecture:** One bash script (`apps/desktop/src-tauri/resources/uninstall.sh`) holds the only list of what Voisynk leaves on a Mac. The app bundles it and runs a temp copy of it, detached, as it quits. Each release uploads it as an asset, so the README's `curl … | bash` line fetches the very same file.

**Tech stack:** bash (macOS's /bin/bash 3.2: no associative arrays, no `mapfile`), Rust (Tauri 2), React + vitest, Node (release script).

**Spec:** `docs/superpowers/specs/2026-12-23-uninstall-design.md`. One change from it: the detached script's output goes to /dev/null (not to the log), since Voisynk quits at once.

**Rules for every task:**
- Commit messages carry **no trailer lines** (no Co-Authored-By).
- Users never see technical words (paths, "bash", error codes); details go to the log only.
- Work only in `/Users/usmansalami/projects/voisynk/.worktrees/uninstall` (branch `feature/uninstall`).

**Test commands:**
- Script: `bash apps/desktop/scripts/uninstall.test.sh`
- Rust: `cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E "test result|FAILED|panicked"`
- UI: `npm test -w apps/desktop` and `npm run typecheck -w apps/desktop`
- Release lib: `node --test apps/desktop/scripts/release-lib.test.mjs`

---

### Task 1: `uninstall.sh` and its test

**Files:**
- Create: `apps/desktop/src-tauri/resources/uninstall.sh`
- Create: `apps/desktop/scripts/uninstall.test.sh`

The script's interface: `uninstall.sh [--after PID] [--dry-run] [APP]`, where APP defaults to `/Applications/Voisynk.app`.

- [ ] **Step 1: Write the test first** (`apps/desktop/scripts/uninstall.test.sh`, executable, in the style of `make-dmg.test.sh`: `set -euo pipefail`, a `fail()` helper, a temp dir removed on exit). It must:
  - Make a fake home `$T/home` holding every path in the spec's table (folders with a file inside; the two plain files `Library/Preferences/dev.voisynk.desktop.plist` and `Library/LaunchAgents/Voisynk.plist`), plus an unrelated `Library/Application Support/Other/keep.txt` and `Library/Caches/Other/keep.txt`.
  - Make a fake app `$T/Applications/Voisynk.app/Contents/Info.plist`.
  - Put stubs first on `PATH` in `$T/bin`: `tccutil`, `defaults`, `osascript`, `pgrep`, `pkill`, each appending `"$(basename "$0") $*"` to `$T/calls.log` and exiting 0. The `osascript` stub must also do what the real call does for the test: move its last argument into `$T/home/.Trash/` (the script passes the app path as osascript's last argument).
  - **Dry run:** `HOME=$T/home PATH=$T/bin:$PATH bash uninstall.sh --dry-run "$T/Applications/Voisynk.app"` prints a line `would remove: <path>` for each listed path that exists, plus `would remove: the Accessibility and Screen Recording permissions` and `would move to the Trash: <app>`; afterwards every path still exists and `calls.log` has no `tccutil` or `osascript` line.
  - **Real run:** the same without `--dry-run`. Afterwards: every listed path is gone; both `Other/keep.txt` files remain; `$T/home/.Trash/Voisynk.app` exists and the app is gone from `$T/Applications`; `calls.log` has `tccutil reset Accessibility dev.voisynk.desktop`, `tccutil reset ScreenCapture dev.voisynk.desktop` and `defaults delete dev.voisynk.desktop`, and the two `tccutil` lines come before the `osascript` line; the output's last line is `Voisynk is uninstalled.`
  - **Second run** (nothing left): exits 0 and still prints `Voisynk is uninstalled.`
  - **A failing tccutil:** with a `tccutil` stub that exits 64, the output also has the line `To remove Voisynk from Privacy & Security, select it under Accessibility and Screen Recording and click −.`
  - **Refuses a wrong app path:** `bash uninstall.sh "$T/Applications/Other.app"` (an existing folder) exits non-zero and leaves that folder and every listed path in place.
  - **`--after` waits:** start `sleep 1 & pid=$!`, run with `--after $pid`, and check it took at least about 1 s (record `SECONDS` before and after) and still uninstalled.
  - Prints `uninstall.sh: all checks passed` at the end.

- [ ] **Step 2: Run it.** `bash apps/desktop/scripts/uninstall.test.sh` fails (no script).

- [ ] **Step 3: Write the script** (`apps/desktop/src-tauri/resources/uninstall.sh`):

```bash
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
```

- [ ] **Step 4: Run the test** until it passes. Also run `bash -n` on the script, and check it with `/bin/bash` 3.2 (the test runs it with `bash`; make sure that's `/bin/bash`).

- [ ] **Step 5: Commit:** `feat(uninstall): one script removes Voisynk, everything it saved and its two permissions`

### Task 2: bundled in the app, uploaded with each release

**Files:**
- Modify: `apps/desktop/src-tauri/tauri.bundle.json` (`resources`)
- Modify: `apps/desktop/scripts/release.mjs` (the upload list, around line 160)
- Modify: `apps/desktop/scripts/release-lib.test.mjs` (or add a small test there)

- [ ] **Step 1:** Add `"resources/uninstall.sh": "uninstall.sh"` to `resources` in `tauri.bundle.json` (paths there are relative to `src-tauri`), so the app has `Contents/Resources/uninstall.sh`.
- [ ] **Step 2:** In `release.mjs`, add `const uninstallScript = join(desktop, "src-tauri/resources/uninstall.sh");` next to `archive`/`dmg` (use whatever variable names the file already has for the desktop folder; read the file first), include it in the existence check the script already does for the other files (if there is one), and add `["uninstall.sh", uninstallScript, "text/x-shellscript"]` to the upload list after `latest.json`.
- [ ] **Step 3: Test:** in `release-lib.test.mjs`, a test that reads `release.mjs`'s text and asserts it uploads an asset named `"uninstall.sh"` from `src-tauri/resources/uninstall.sh`, and that `tauri.bundle.json`'s `resources` maps `resources/uninstall.sh` to `uninstall.sh`. Run `node --test apps/desktop/scripts/release-lib.test.mjs`.
- [ ] **Step 4: Commit:** `feat(uninstall): the app carries the uninstall script, and each release uploads it`

### Task 3: the `uninstall` command (Rust)

**Files:**
- Modify: `apps/desktop/src-tauri/src/lib.rs`
- Modify: `apps/desktop/src-tauri/build.rs` (`COMMANDS`)
- Modify: `apps/desktop/src-tauri/capabilities/settings.json`

Read first: `app_paths` (~line 177, `tauri::is_dev()`), `log_detail` (~121), the menu's `"quit" => app.exit(0)` (~1619), the launch-at-login code in `update_settings` (~1212: `app.autolaunch()`), and the tests `each_window_may_call_only_the_commands_it_uses` and `every_command_is_declared_in_build_rs` (~1918–1995).

- [ ] **Step 1: Tests first** (in lib.rs's `mod tests`):
  - `app_bundle(Path::new("/Applications/Voisynk.app/Contents/MacOS/voisynk-desktop"))` is `Some("/Applications/Voisynk.app")`; a path not inside a `.app` (`/Users/x/repo/target/debug/voisynk-desktop`) is `None`.
  - `uninstall_args(4242, Path::new("/Applications/Voisynk.app"))` is `["--after", "4242", "/Applications/Voisynk.app"]`.
  - Update `each_window_may_call_only_the_commands_it_uses`: settings gains `"uninstall"` (keep the list sorted).
  - Update `every_command_is_declared_in_build_rs`: 25 commands.
- [ ] **Step 2: Implement:**
  - `fn app_bundle(exe: &Path) -> Option<PathBuf>`: the third ancestor of the executable when it ends in `.app` (`exe.parent()?.parent()?.parent()?`, check the extension).
  - `fn uninstall_args(pid: u32, app: &Path) -> Vec<String>`.
  - `#[tauri::command] fn uninstall(app: AppHandle)`:
    1. **A test build** (`tauri::is_dev()`): run `/bin/bash <repo>/apps/desktop/src-tauri/resources/uninstall.sh --dry-run /Applications/Voisynk.app` (repo from `repo_dir()`), wait for it, log `"Uninstall (test build): nothing removed; it would remove:"` followed by its output (one `log_detail`), then `app.exit(0)`.
    2. **Packaged:** turn off Launch at Startup (`app.autolaunch().disable()`, ignoring an error, logged); find the script at `app.path().resource_dir()?.join("uninstall.sh")`; copy it to `std::env::temp_dir().join("voisynk-uninstall.sh")` (the original moves to the Trash with the app while it runs); find the bundle with `app_bundle(&std::env::current_exe()?)`; spawn `/bin/bash <temp copy>` with `uninstall_args(std::process::id(), &bundle)`, `stdin`/`stdout`/`stderr` null, and `std::os::unix::process::CommandExt::process_group(0)` so it outlives the app; log `"Uninstalling: Voisynk quits, then the uninstall script removes it"`; then `app.exit(0)` (the normal quit: the engine and helpers stop in `RunEvent::Exit`).
    3. If the script or the bundle can't be found, or the spawn fails: log the reason and return an error string in plain words, "Couldn't uninstall Voisynk. Try again.", without quitting.
  - Register `uninstall` in the `invoke_handler` list, add `"uninstall",` to `build.rs`'s `COMMANDS`, and `"allow-uninstall"` to `capabilities/settings.json` (and its `description`: "…, updates, uninstalling, and its title (the tab).").
- [ ] **Step 3:** Run the Rust tests; all pass.
- [ ] **Step 4: Commit:** `feat(uninstall): an uninstall command: Launch at Startup off, the script started to outlive the app, then quit`

### Task 4: "Uninstall Voisynk…" in Settings → General

**Files:**
- Modify: `apps/desktop/src/tauri.ts` (`commands`)
- Modify: `apps/desktop/src/settings/GeneralTab.tsx`
- Modify: `apps/desktop/src/ui/Button.tsx` and `apps/desktop/src/app.css` (a `danger` variant)
- Create: `apps/desktop/src/settings/UninstallRow.tsx`, `apps/desktop/src/settings/UninstallRow.test.tsx`

Read first: `GeneralTab.tsx`, `ui/Group.tsx` (`Group`, `Row`), `ui/Button.tsx`, the `.button` rules in `app.css` (~line 51), and an existing component test that mocks `../tauri` (e.g. `src/picker/Picker.test.tsx` or `settings/settingsWords.test.tsx`) for the testing style.

- [ ] **Step 1: Tests first** (`UninstallRow.test.tsx`, with `../tauri` mocked):
  - At first: the row "Uninstall Voisynk", its line "Removes Voisynk, its voice and everything it saved.", and a button "Uninstall…".
  - Clicking "Uninstall…" shows "Uninstall Voisynk? This can't be undone." with buttons "Cancel" and "Uninstall".
  - "Cancel" brings back the first state, and `commands.uninstall` isn't called.
  - "Uninstall" calls `commands.uninstall` once, and disables both buttons while it waits.
  - When `commands.uninstall` rejects, the row shows "Couldn't uninstall Voisynk. Try again." and the first state's button again.
- [ ] **Step 2: Implement:**
  - `commands.uninstall: () => invoke<void>("uninstall")` in `tauri.ts`, with a one-line doc comment like its neighbours.
  - `Button`'s variants gain `"danger"`; `app.css`: `.button.danger { background: var(--danger); border: 1px solid transparent; color: #fff; }` with a `--danger` colour defined next to `--accent` for light and dark (system red: `#ff3b30` light, `#ff453a` dark, as macOS uses), and the same focus ring rule as the other buttons.
  - `UninstallRow`: a `Row` (label "Uninstall Voisynk", detail as above) whose control is the "Uninstall…" plain button; in the asking state the row's label is "Uninstall Voisynk? This can't be undone." with Cancel (plain) and Uninstall (danger). The error line shows as the row's detail.
  - `GeneralTab`: after the Startup group, `<h2 className="group-title">Uninstall</h2>` and `<Group><UninstallRow /></Group>`.
- [ ] **Step 3:** `npm test -w apps/desktop` and `npm run typecheck -w apps/desktop` pass.
- [ ] **Step 4: Commit:** `feat(settings): "Uninstall Voisynk…" at the bottom of General, asking once`

### Task 5: docs

**Files:**
- Modify: `README.md` (the "How do I uninstall Voisynk?" answer, ~line 83)
- Modify: `TECHNICAL_DECISION.md` (a new §51 at the end, in §50's style)

- [ ] **Step 1: README:** replace the answer with:

```markdown
**How do I uninstall Voisynk?**
Open Voisynk's Settings, go to General, and click **Uninstall…** at the bottom. It removes Voisynk, its voice, its settings and its two permissions, then moves the app to the Trash.

Already deleted the app? Paste this into Terminal to remove everything it left behind:

    curl -fsSL https://github.com/devwalex/voisynk/releases/latest/download/uninstall.sh | bash

It runs the same uninstall as the button ([what it removes](apps/desktop/src-tauri/resources/uninstall.sh)).
```

- [ ] **Step 2: TECHNICAL_DECISION.md §51** "Uninstall in one step (2026-12-23)": why (the user's words: too many steps; the old list missed six things), the list and where it lives (one script), why the permissions go first (`tccutil` needs the app where macOS knows it), why the Trash and how (NSFileManager through `osascript -l JavaScript`: no permission prompt, renames on a clash; Terminal can't list `~/.Trash`), why a fetched script and from the release asset (the user's choice of the short command; the same file the app ships; the same trust as the download), the test build's dry run, and that the script runs from a temp copy, detached, after the app quits.
- [ ] **Step 3: Commit:** `docs(§51): uninstall in one step`

### Task 6: checks, and the user's check on the Mac

- [ ] **Step 1:** All suites: the script test, Rust, UI + typecheck, release-lib, and `npm test` for `core`.
- [ ] **Step 2:** Hand over to the user, from the worktree (`npm run tauri dev`):
  1. Settings → General: the Uninstall group at the bottom; "Uninstall…" asks once; Cancel goes back.
  2. Uninstall in the dev app: Voisynk quits, nothing is removed, and the log (`~/Library/Logs/Voisynk Dev/engine.log`) lists what it would remove.
  3. A real uninstall, on a Mac where losing the install is fine (the fresh Mac): a packaged build, Uninstall, then check that the app is in the Trash, the Library folders are gone, and Voisynk is gone from Privacy & Security's two lists.
  4. After the first release: the README's command on a Mac with the app already in the Trash.
