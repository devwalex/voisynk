# Four fixes from using Voisynk

> Status: Approved (2026-11-03).
> Core sub-project 4f: four things the user noticed after 4d.

## Goal

1. "id" on its own is read "I D", not "hid".
2. Key symbols (⌘ ⌥ ⇧ ⌃ and a few others) are read as their names, not skipped.
3. When a reading ends, the panel shrinks to the bar, and closes after 5 s untouched.
4. The highlight in the app follows only the text's own window: switching to another window of the same app (two VS Code windows of the same size) no longer draws the highlight over the other window's words.

## 1. "id" as a word

- **Today:** inside a name, "id" is already "I D" (`user_id`, `userId` → "user I D", the PRONUNCIATIONS table). On its own ("the user id", "ID card") it goes to Kokoro as it is, which says it like the word "id" ("hid").
- **Change:** in prose, the whole word "id" in any case ("id", "ID", "Id") is spoken "I D". A word is a run of letters with no letter or digit on either side, so "idea", "IDs" and "valid" are untouched.

## 2. Key symbols

| Symbol | Spoken |
| --- | --- |
| ⌘ | Command |
| ⌥ | Option |
| ⇧ | Shift |
| ⌃ | Control |
| ↩ | Return |
| ⌫ | Delete |
| ⇥ | Tab |
| ⎋ | Escape |

- Each symbol is spoken as its name, with a space between it and whatever follows or precedes it without one: "⇧⌘P" → "Shift Command P", "⌥Space" → "Option Space", "press ⌘C." → "press Command C.".
- Each name maps back to its symbol in the source, so the panel highlights the symbol while its name is spoken.
- Everywhere in prose. Code blocks keep their own rules.

## 3. The panel when a reading ends

- When the Reader reaches the end ("ended"), the panel shrinks to the bar (whatever it was: full, or already the bar), and a 5 s timer starts.
- When the timer runs out, the panel closes, as the close button does (the reading paused, the highlight in the app ended, the panel hidden).
- **Touching the panel cancels the close** and keeps the bar until the user closes it: the pointer entering the panel, a click or key press in it, or the reading leaving "ended" (play, a seek, a new reading).
- Any reading: a selection, a screen pick, the clipboard, a file.

## 4. The text's own window

- **Today:** the helper finds the text's window among the on-screen windows by its process and its frame (`appWindowIndex`: the first window of the app within 1 pt of the Accessibility window's frame). Two windows of one app with the same frame (VS Code maximized twice, or full screen in two Spaces) can't be told apart: after a switch, the other window counts as the text's, with nothing over it, and the highlight is drawn at the old word positions over it.
- **Change:** each on-screen window's number (`kCGWindowNumber`) is kept in `WindowInfo`, and the text's window number comes from its Accessibility element (`_AXUIElementGetWindow`, a private call that window managers use; declared with `@_silgen_name`). The text's window is found by its number when there is one, else by its frame as today.
- So after a switch, the text's window is either behind the other (the highlight hides under it, as for any covering window) or not on screen at all (another Space: hidden). Either way the panel opens in full after the word has been off screen for 0.5 s, as today.
- ⌥-click uses the same check (a click lands on the text's own window only).

## Error handling

| What | What happens |
| --- | --- |
| `_AXUIElementGetWindow` fails, or has no number | The frame match, as today. |
| The text's window is closed | No window with its number: off screen, so the full panel, as today. |
| The panel is touched after it closed | Nothing: it's closed. |

## Testing

- **Core:** "the user id is 5", "ID card", "Id" → "I D"; "idea", "IDs", "valid", "user_id" unchanged (the last still "user I D"); "⇧⌘P" → "Shift Command P", "⌥Space" → "Option Space", "⌘ C" → "Command C"; the symbol maps back to the source.
- **Desktop (panel):** the end-of-reading rule (pure): ended → the bar and a close due in 5 s; touched → no close; leaving "ended" → no close.
- **Swift:** `appWindowIndex` with two windows of one app and the same frame picks the one with the text's number; without a number, the frame match.
- **On the Mac (the user):** "the user id" and "⇧⌘P" in a shortcut list read right; a reading that ends shrinks to the bar and closes after 5 s, and doesn't when the pointer is over it; two maximized VS Code windows: switching away hides the highlight and opens the full panel.

## Out of scope

- Other ambiguous short words ("us", "it" as acronyms).
- Function keys and other symbols (fn, ⏏, arrows).
