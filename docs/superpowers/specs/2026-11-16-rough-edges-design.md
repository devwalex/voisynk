# Rough edges, first batch

> Status: Approved in brainstorming; waiting for the user's review of this spec.
> Date: 2026-11-16
> Closes most of FINDINGS §7h's "Known gaps" (kept open in §27 and §28), the panel's two-click buttons the user noticed, and §32's "no single-instance guard".

## Goal

Twelve small things that make Voisynk feel unfinished in daily use, fixed without changing how it works otherwise.

## Decisions

| Decision | Choice |
| --- | --- |
| The panel's first click | **It works, and the panel becomes active** (the user's choice). Rejected: a panel that never takes focus (a community plugin turning the window into an NSPanel, and its keyboard use untested). |
| A clipboard that held something private | **Not put back: left empty** (the user's choice). A password manager clears a password only if nothing touched the clipboard since; our put-back would keep it there. Rejected: putting it back as it was. |
| A shortcut taken at launch | **Said in the menu and in Settings** (the user's choice). Rejected: opening Settings by itself; a notification (a new permission). New users get a live check in the setup screens, part of the UI design pass. |
| VS Code and JetBrains copying the whole line | **No copy when Accessibility reports an empty selection, only in apps known to do it.** Rejected: for every app (Accessibility is wrong about the selection in some apps; needs testing app by app). |
| A second copy of the app | **Opens the running copy's Settings** and quits (Tauri's official `tauri-plugin-single-instance`). |

## What changes

### 1. The panel's buttons work on the first click

The panel and the reader windows are built with `accept_first_mouse(true)` (`lib.rs`, `create_windows`): macOS delivers the click that activates the window to the page as well. One press pauses or plays; the panel then has keyboard focus until the person clicks back into their app, as with any window they click.

### 2. The clipboard (the macOS helper, `VoisynkMac.swift`)

- **The copy keystroke on any keyboard layout.** Today ⌘C is posted as key code 8, the C key's position on QWERTY: on Dvorak or Colemak that's another shortcut. The helper now asks the current keyboard layout (`TISCopyCurrentKeyboardLayoutInputSource`, `UCKeyTranslate`) which key types "c" **with ⌘ held** (layouts such as "Dvorak – QWERTY ⌘" switch to QWERTY under ⌘), and posts that. If no key gives "c", or the layout can't be read, it posts key code 8 as today. The search is a pure function over a key → character table, tested with QWERTY, Dvorak, Colemak and a "QWERTY under ⌘" table.
- **No whole line from code editors.** VS Code, VS Code Insiders, Cursor, VSCodium and the JetBrains IDEs copy the current line when nothing is selected. For those apps only (by bundle identifier: `com.microsoft.VSCode`, `com.microsoft.VSCodeInsiders`, `com.todesktop.230313mzl4w4u92`, `com.vscodium`, and any `com.jetbrains.` one), when Accessibility answered and reports an empty selection, the helper doesn't copy and returns no text, so the panel says "Nothing selected." When Accessibility didn't answer, it copies as today.
- **A late copy is still put back.** When Accessibility didn't answer (common in Chromium and Electron apps), the helper waited only 0.5 s, and a copy landing later replaced the person's clipboard for good. It now waits up to 1.5 s, as when Accessibility saw a selection. Only "Nothing selected" in those apps takes longer; with a selection, the copy usually lands within 0.1 s.
- **The put-back is marked temporary.** The restored clipboard carries `org.nspasteboard.TransientType` (the nspasteboard.org convention clipboard-history apps follow), so it isn't recorded again as a new entry. The copy of the selection is made by the other app; a history app may still record that one.
- **A private clipboard isn't put back.** When the clipboard held an item marked `org.nspasteboard.ConcealedType` (how 1Password, Bitwarden, KeePassXC and other password managers mark a copied password), the helper leaves the clipboard empty after the copy instead of restoring it. A password copied without that mark (Apple's Passwords app, Chrome) can't be told from ordinary text, and is put back as it was.
- These decisions are pure functions in `VoisynkMacCore` (which key, whether to copy, how long to wait, what to restore), tested in Swift; `VoisynkMac.swift` only calls them.

### 3. Shortcuts and the screen picker

- **Paused while recording.** When Settings starts recording a shortcut, it calls a new command, `pause_shortcuts`, which unregisters both global shortcuts; `resume_shortcuts` registers them again when recording ends, by a key, Esc, a click elsewhere, or the window closing or hiding. A pause outlives no window: Rust resumes them when the Settings window hides or is destroyed. Pressing ⌥Space while recording is then recorded, not run.
- **A shortcut taken at launch says so.** Rust keeps which shortcuts couldn't be registered (at launch, or after a change that failed), and:
  - the menu item shows "Read selection — shortcut unavailable" (and the same for "Pick from screen") in place of the shortcut;
  - `get_settings` carries them (`unavailable: ["readSelection"]`), and Settings shows under that row "⌥Space is used by another app. Choose another shortcut.";
  - choosing a shortcut that registers clears it; the reason still goes to the log.
- **Two quick saves can't undo each other.** Settings sends one `update_settings` at a time: a change made while one is on its way waits and is sent after it, merged into what the first returned. Rust takes the settings lock for the whole update, so two calls can't interleave either.
- **The picker cancels when it loses focus.** When another app takes focus, the picker window's `blur` cancels the pick (`picker_done(null)`), as Esc does, so the shortcuts work again. Checked first on the Mac: whether macOS takes focus from the picker as it appears; if it does, the cancel waits for the picker to have had focus once.

### 4. After an engine restart, and a second copy

- **Only the reading being listened to is made again at once.** After a restart (a new engine address), a window whose reading is playing and showing makes it again from the same word, as today. Every other window (the hidden panel, a paused reader) only marks its reading stale, and makes it again when play is pressed there. The engine then serves the reading being listened to first.
- **One copy only.** With `tauri-plugin-single-instance`, launching Voisynk while it runs (from Finder, Spotlight or the login item) makes the running copy open Settings, and the new one quits before it writes its `running` note, opens the log or starts an engine. A second copy is then never taken for a crash (§32).

## Error handling

| What | What happens |
| --- | --- |
| The keyboard layout can't be read, or no key types "c" | Key code 8, as today. |
| Accessibility doesn't answer in a code editor | It copies, as today (the whole line may be read). |
| `resume_shortcuts` registers a shortcut another app took meanwhile | That shortcut is marked unavailable, in the menu and Settings. |
| Settings closes while recording | The shortcuts resume (Rust, on the window hiding). |
| A save fails while another waits | The failure shows as today; the waiting change is sent after it, on what Rust returned. |
| The single-instance plugin can't reach the running copy | The new copy starts as today. |

## Testing

- **Swift:** the key for "c" under ⌘ (QWERTY, Dvorak, Colemak, "QWERTY under ⌘", a layout without "c"); whether to copy (each editor with an empty, a non-empty, and no Accessibility answer; another app); the wait; what to restore (an ordinary clipboard, marked temporary; a concealed one, nothing).
- **Rust:** which shortcuts are unavailable, and the menu label; `pause_shortcuts` and `resume_shortcuts` (allowed only in the Settings window's capability); the settings lock held across an update.
- **Desktop (Vitest):** the saves sent one at a time; the unavailable message under a shortcut's row; which window makes its reading again after a restart (playing and showing: now; any other: on play).
- **On the user's Mac** (`tauri dev`):
  1. Read, then click pause once in the panel: it pauses.
  2. In VS Code, with nothing selected, press ⌥Space: "Nothing selected." With a selection: it reads.
  3. Copy a password from a password manager that marks it (1Password, Bitwarden, KeePassXC), press ⌥Space on some text, then paste in TextEdit: nothing is pasted. Copy ordinary text, read, paste: the ordinary text.
  4. In Settings, record a new shortcut and press ⌥Space while recording: it's recorded, nothing is read. Esc: ⌥Space reads again.
  5. Let another app take ⌥Space (for example, set it in Raycast or Alfred), start Voisynk: the menu says "shortcut unavailable", and Settings says why.
  6. Open the screen picker, then click into another app: the picker closes, and the shortcuts work.
  7. Open Voisynk again while it runs: Settings opens; no second icon in the menu bar.
  8. With a reading paused in the reader and another playing in the panel, restart the engine: only the panel goes on at once; the reader makes its speech when play is pressed.

## Out of scope

- Text in two columns, and the slower first piece on the Apple GPU (the next batch).
- The setup screens and the UI design pass (next project).
- The Developer ID, notarization and Intel Macs.
