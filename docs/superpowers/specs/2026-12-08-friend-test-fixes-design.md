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

## 3. Pick from screen: the text recognition never finishes on macOS 27 (found by §2's log)

**The friend's log:** "Its last words: capture-text: taking the picture (354×275 pt) / capture-text: took the picture in 0.08 s (712×552 px) / capture-text: recognising the text".
- The picture is fine. `VNRecognizeTextRequest` (`.accurate`, `usesLanguageCorrection = true`) never returns on that Mac.
- On macOS 26.4 it returns in well under a second.

**The fix: a time budget and a fallback.**
- **The thorough try:** `.accurate` with language correction, as today, gets **5 s**.
- **If it hasn't returned:** the helper leaves it, because a stuck perform can't be interrupted, so it's left on its thread and the process exits after answering. It then tries **`.fast` without language correction** for up to **8 s**.
- **If neither returns,** the helper fails with its own words ("Text recognition didn't finish: accurate in 5 s, fast in 8 s") rather than being stopped at the app's 15 s limit. 0.1 s + 5 s + 8 s stays under 15 s.
- **Progress lines:**
  - `capture-text: recognising the text (accurate)`
  - `capture-text: accurate didn't finish in 5 s, trying fast`
  - `capture-text: recognised N lines in X s (accurate|fast)`
- **The budget runner** is a pure, generic function in VoisynkMacCore (run a closure on its own thread, and give up waiting after N s), tested with a slow closure.

**A diagnostic: `voisynk-mac check-recognition`.**
- **What it reads:** it draws a sample sentence ("The quick brown fox jumps over the lazy dog") into an image, so it needs no Screen Recording.
- **What it tries:** recognition in four modes, each with a 20 s budget, in this order:
  1. fast;
  2. fast with correction;
  3. accurate;
  4. accurate with correction (the one known to stick, so last, where it can't hold up the others).
- **What it prints:** one line per mode, with its seconds and the text it read, or "didn't finish in 20 s". It also prints the macOS version.
- **Safe to print:** the sample sentence is the only text involved, never the user's.
