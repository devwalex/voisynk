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

## 4. The stuck accurate pass blocks the fast one in the same process (found by `check-recognition`)

**On the friend's Mac** (macOS 27.0 (26A428), M1), `check-recognition` printed:
- fast: 0.40 s;
- fast + correction: 0.06 s;
- accurate and accurate + correction: didn't finish in 20 s.

Yet in `capture-text` the fast pass, run *after* the stuck accurate one, also didn't finish in 8 s. **A stuck accurate pass blocks Vision for the whole process,** so a fallback in the same process can't work.

**The fix:**
- **The accurate pass runs in a child process:** `voisynk-mac recognize --rect x,y,w,h`.
  - It reads the picture as PNG bytes on stdin. There's no file, because the picture holds what's on the screen.
  - It answers with the same JSON as `capture-text`.
  - `capture-text` waits for it at most 5 s, then kills it, and with it the stuck state.
  - It then runs the fast pass (no correction) in its own process, within 8 s.
  - If the child fails for any other reason (an error, a bad answer), it also falls back to fast, and stderr says why.
- **Session memory:**
  - The answer gains `"fellBack": true` when the accurate pass got stuck or failed and fast answered.
  - The app remembers that in memory, in `AppState`, until it quits, and passes `--fast` to later `capture-text` runs, which skip the accurate pass. So only the first pick of a session waits 5 s.
  - It isn't written to disk, so a macOS update that fixes the accurate pass is used at the next launch.
- **The diagnostic also tries Apple's newer recognisers,** to learn whether one of them gives accurate quality on macOS 27. Fast mode merges words ("foxjumps").
  - The modes are:
    1. fast;
    2. fast + correction;
    3. the Vision framework's Swift `RecognizeTextRequest` (accurate);
    4. VisionKit's `ImageAnalyzer` (Live Text);
    5. accurate;
    6. accurate + correction.
  - **Each mode runs in a child process of its own** (`check-recognition --mode <name>`), with a 20 s limit, so one that sticks can't block the next.

## 5. The accurate pass was getting ready, not broken (found by the next `check-recognition` runs)

**On the friend's Mac, the next runs showed:**
- **First run:** accurate didn't finish in 20 s, then accurate + correction, in the same process, answered in 7.58 s.
- **Every run after:** all four modes answered in under 0.25 s, each in a fresh process, and pick from screen worked in the app.

So macOS was preparing the accurate model the first time it was asked; once ready, it stays ready for every process. It's either a download or a first-time local preparation, and Apple doesn't document which. It seems to progress only while a process keeps waiting: the earlier helpers, stopped at 5 s or 15 s, may have interrupted it every time.

The first pick after it became ready used the fast pass. Its text was jumbled ("I project from Google Al Studio. development in this workspace…") and its highlight loose. **The fast pass is a bad experience, so a pick waits for the accurate one instead.**

**The design:**
- **Warm-up:** `voisynk-mac warm-recognition` runs the accurate pass with correction (the pick's mode) on the sample sentence, in its own process, with no budget. It answers `{"seconds": 0.21}`. It needs no Screen Recording.
  - The app starts it in the background at every launch. The first launch is when setup shows, so on a first install it runs during setup, next to the voice download. Nothing new shows in setup.
  - The app gives it 10 minutes. A pick never stops it.
  - The log says how long it took at every launch ("Text recognition ready in 0.2 s"), so a report shows the check ran and how long a fresh Mac waited. It also says when it timed out or failed.
  - It isn't remembered across launches, so a macOS update that resets the model is caught at the next launch.
- **A pick from screen:**
  - **Warm-up done:** the pick runs as now. The accurate pass runs in a child and is killed after 5 s, then fast. That fallback stays only as a safety net.
  - **Warm-up still running:** the pick waits up to 60 s for it. Meanwhile the panel shows "Getting ready to read the screen (first time only)…", which stays until the reading (or a notice, or an error) arrives.
    - Ready in time: the pick runs as above.
    - Still not ready: the pick passes `--fast`, which gives rough text but a working pick. The log says so. The warm-up keeps running.
  - **Warm-up timed out or failed:** the pick starts a new one, then waits as above.
  - The pick doesn't start a second accurate pass beside a running warm-up. Vision allows only a few at once, and one waiting on the model is no help.
- **Removed:** the session memory (`recognition_fast`, "using fast recognition until Voisynk restarts"). Every fallback is now logged, for that pick only.
- **Kept:** the 5 s child and fast fallback, `--fast`, `fellBack`, the progress lines, and `check-recognition` with its six modes.
