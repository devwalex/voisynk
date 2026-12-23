# Uninstall in one step

**Why (the user, 2026-12-23, after the notarized fresh-Mac test):** the README's uninstall steps are too many (quit, drag to the Trash, then four folders by hand), and the list misses several things Voisynk leaves behind. The user chose both ways below.

## What Voisynk leaves on a Mac (the packaged app, `dev.voisynk.desktop`)

Found on the user's Mac and in the code (`paths.rs`, `setup.rs`, the autostart plugin):

| What | Where |
|---|---|
| The app | wherever it runs from (usually `/Applications/Voisynk.app`) |
| The engine, its Python, the voice files, problem reports | `~/Library/Application Support/Voisynk` |
| Settings and the app's own data | `~/Library/Application Support/dev.voisynk.desktop` |
| uv's cache and the speech cache | `~/Library/Caches/Voisynk` (the speech cache's `voisynk` is the same folder on a Mac's case-insensitive disk) |
| WebKit's cache | `~/Library/Caches/dev.voisynk.desktop` |
| The log | `~/Library/Logs/Voisynk` |
| WebKit's data | `~/Library/WebKit/dev.voisynk.desktop` |
| Web storage, if any | `~/Library/HTTPStorages/dev.voisynk.desktop` |
| macOS's preferences file | `~/Library/Preferences/dev.voisynk.desktop.plist` |
| Saved window state, if any | `~/Library/Saved Application State/dev.voisynk.desktop.savedState` |
| Launch at Startup | `~/Library/LaunchAgents/Voisynk.plist` (the autostart plugin names it after the product) |
| The permissions | Whatever permission `dev.voisynk.desktop` has been given: today Accessibility and Screen Recording |

The development build's own folders ("Voisynk Dev") are not part of this list.

## One script, used both ways

`apps/desktop/src-tauri/resources/uninstall.sh` is the only place the list lives. It takes the app's path as its one argument (default `/Applications/Voisynk.app`) and:

1. **Waits for Voisynk to quit**, when given a process id (`--after <pid>`, up to 10 s), so the app can't write a file again after it's deleted. Run by the pasted command while Voisynk is still open, it stops it first (and its engine).
2. **Removes the permissions** with one `tccutil reset All dev.voisynk.desktop` (every permission Voisynk has, so the list can't drift; today Accessibility and Screen Recording), while the app is still where macOS knows it (once the app is gone, `tccutil` answers "No such bundle identifier"). No password is needed. A failure here doesn't stop the rest.
3. **Deletes every folder and file in the table**, and `defaults delete dev.voisynk.desktop` so macOS forgets cached preferences.
4. **Moves the app to the Trash** with macOS's own trash call (NSFileManager, through `osascript -l JavaScript`: no permission prompt, and a unique name if one is already there), so a mistaken uninstall can still get the app back. It skips this when the app isn't there.
5. Prints one plain line at the end: "Voisynk is uninstalled.", or "Almost done: drag Voisynk to the Trash." when the Trash move failed and the app is still there. If the permissions couldn't be removed, it adds: "To remove Voisynk from Privacy & Security, select it under Accessibility and Screen Recording and click −."

It never uses `sudo` and touches nothing outside the user's home folder except the app it was given.

### 1. In the app: "Uninstall Voisynk…"

- **Where:** the bottom of Settings → General, under a group titled "Uninstall": a row "Uninstall Voisynk", with the line "Removes Voisynk, its voice and everything it saved.", and a button "Uninstall…".
- **Asking once:** the button turns the row into "Uninstall Voisynk? This can't be undone." with Cancel and Uninstall (a destructive red button). Cancel puts the row back.
- **On Uninstall:** Voisynk starts `uninstall.sh --after <its pid> <its own .app path>` detached (it keeps running after Voisynk quits), then turns off Launch at Startup (the plugin's own `disable`; a backstop, since the script deletes the LaunchAgent itself), and quits as it does from the menu (the engine and helpers stop).
- **A test build** (`tauri dev`) removes nothing: it logs the list it would remove ("Uninstall (test build): nothing removed; it would remove:" and the list) and quits, so a check on the developer's Mac never deletes the real install.
- **A copy not in Applications:** a copy opened from the disk image or Downloads without moving it runs from a translocated path, which the script can't remove. The button then says "Move Voisynk to Applications, open it from there, then try again." and quits nothing. Any other failure says "Couldn't uninstall Voisynk. Try again." The app shows the sentence the command returns, which is always one of these two.
- The script runs from a temp copy (the original moves to the Trash with the app), detached, its output dropped: Voisynk has quit by then.

### 2. For people who already deleted the app: one command

The README's "How do I uninstall Voisynk?" answer, and later the website's help page, give one line to paste into Terminal. It's the same script, fetched from the release it belongs to, never from `main`:

```
curl -fsSL https://github.com/devwalex/voisynk/releases/latest/download/uninstall.sh | bash
```

`npm run release` uploads `uninstall.sh` with each release, next to the disk image. The README says plainly what the command does before it ("removes Voisynk, its voice, its settings and its permissions") and that the app's own button does the same.

Why a fetched script rather than pasting its whole text: the full list is about a dozen paths, too long to paste reliably as one line; the release asset is the same file the app ships, so the two can't drift. Why `releases/latest/download`: it's the same place the disk image comes from, so it asks no more trust than the download did.

## Tests

- **The script** (`uninstall.test.sh`, like `make-dmg.test.sh`): runs against a fake home (`HOME=<temp>`) holding every path in the table plus an unrelated folder, and a fake app; checks every listed path is gone, the unrelated folder stays, the app is in the fake Trash, and a second run (nothing left) still ends with "Voisynk is uninstalled." `tccutil` and `defaults` are replaced by stubs on `PATH` that record their arguments.
- **Rust:** the command starts the script with `--after <pid>` and the app's path in a packaged build, and only logs in a test build; the script is started first, then Launch at Startup is turned off, then the app quits; a translocated copy gets the move-to-Applications sentence.
- **UI:** the row, the confirm step, Cancel, and that Uninstall calls the command.
- **The release:** `release-lib` includes `uninstall.sh` among the files it uploads.

## Docs

- README: the uninstall answer becomes the button, then the command.
- TECHNICAL_DECISION.md §51: the list, why one script, why the release asset, why the permissions go first.
