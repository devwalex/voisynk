# Fixes from the first clean-Mac test (a friend's MacBook, macOS 27)

## 1. Chrome: the first reading's highlight fell back to the panel

**Seen:**
- The first reading in a freshly opened Chrome went to the panel. The log said "Highlight in the app: not placed (the app reports no focused element; AXManualAccessibility refused; AXEnhancedUserInterface refused)".
- 26 s later, the same text was placed in the app.

**Why:** `locate` (adapters/macos/Sources/voisynk-mac/Locate.swift) waits up to `switchWait` (3 s) for Chromium to build its Accessibility tree only after a switch is *accepted*. When every switch is refused, it gives up at once. Being asked is enough for Chrome to build its tree by itself, a moment later.

**The fix:**
- When no switch was accepted (every one refused), still ask again every 0.25 s for up to `switchWait`, as after an accepted switch.
- **If the words are found,** return `.found` with no switch to set back, because none was set.
- **Otherwise** the reason ends "; waited 3 s, still not placed".
- A switch that was accepted and didn't help is set back as today.

## 2. Pick from screen: the helper never answered (macOS 27)

**Seen:**
- Every `capture-text` was stopped at the 15 s limit: "The macOS helper (capture-text) failed: The macOS helper didn't answer within 15 s, so it was stopped".
- The permission check had passed (otherwise it fails at once with the Screen Recording message).
- macOS's "bypass the private window picker" prompt showed only once, and was allowed quickly.
- It works on macOS 26.4.

**What we don't know:** which step waits. It's either the screenshot (`SCScreenshotManager.captureImage(in:)`) or the text recognition (`VNRecognizeTextRequest`, `.accurate`, which may wait for an on-demand model on a fresh Mac). The app can't tell, because when it stops a helper it drops everything the helper wrote on stderr.

**This change makes the log say which step it stopped at.** The fix itself waits for that answer.

- **The helper's progress:** `capture-text` writes one line to stderr before and after each step, with sizes and seconds only, never text:
  - `capture-text: taking the picture (W×H pt)`
  - `capture-text: took the picture in 0.31 s (W×H px)`
  - `capture-text: recognising the text`
  - `capture-text: recognised N lines in 0.52 s`

  The line formats are pure functions in VoisynkMacCore, so Swift tests cover them.
- **The app keeps what a stopped helper said:** `helper.rs` `attempt`, when it stops a helper at the limit, reads the end of its stderr (the collector thread ends once the helper is killed) and adds its last `STDERR_LINES` lines: "The macOS helper didn't answer within 15 s, so it was stopped. Its last words: …".
  - The limit becomes a parameter internally, so a test can use a short one with a stand-in helper script that writes to stderr and then sleeps.
- **Nothing changes on screen:** the same plain message ("Couldn't read the screen. Try again."). The details are only in the log.

## Checks

- **Swift tests** for the progress lines; **a Rust test** that a stopped helper's stderr reaches the error; all suites.
- **On the user's Mac:**
  - quit Chrome fully, open it, select text and press ⌥Space: the highlight is in Chrome on the first reading;
  - pick from screen still works.
- **On the friend's Mac** (a new build): pick from screen again; the log line shows which step it stopped at.
