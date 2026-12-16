# Fixes from the fresh-Mac test (2026-12-16)

The fresh-Mac test (a local-signed build, macOS 27) passed its main check: text recognition got ready and picks used it. Watching it with a friend turned up the problems below. Two other notes were dropped after review: the highlight stopping when the page scrolls is intended (the picker says so), and launch at login needed no workaround.

## 1. Pick from screen read Voisynk's Settings instead of Chrome

**Seen (first pick after installing):** pick from screen, started from the menu, over Chrome. Settings came to the front after the drag, and the text read (and highlighted) was the Settings window's.

**Why (likely; to confirm from the log):**
- The first capture brings up macOS 27's one-time screen-capture prompt. Allowing it makes Voisynk the active app, which macOS sends as a reopen (`RunEvent::Reopen`), and `open_voisynk` shows Settings.
- `capture-text` takes its picture with `SCScreenshotManager.captureImage(in:)`, which includes every window, so Settings, in front by then, is what it read.

**The fix:**
- **The picture leaves out Voisynk's own windows.** `capture-text` captures with an `SCContentFilter` of the display holding the box, excluding the windows of the app that started it (its parent process) and its own, cropped to the box: as `ScreenSession` already does for its watch pictures. Settings, setup, the panel, the picker and the highlight can never be read, whatever is in front.
  - A box across two displays: the part on the display holding its centre is read (the picker spans one display today; to check in the plan).
- **No Settings during a pick.** A reopen that comes while a pick is under way (from the picker showing until its capture ends) doesn't open Settings.

**Tests:** the reopen rule (a pick under way: ignored; otherwise Settings or setup as today); the helper's filter excludes the parent's and its own windows (a unit test on the window choice). **On the Mac:** a pick over a page with Settings in front of it reads the page.

## 2. The picker's instructions in the middle of the screen

**Seen:** the hint below the menu bar ("Drag a box around the text to read", Esc, and the keep-still note) is easy to miss. A countdown was suggested and turned down: the reading starts as soon as the box is drawn.

**The change:** the hint moves to the middle of the display, larger and on a solid backdrop so it reads over any page. It goes away as soon as a drag starts (it would sit over the text being boxed), and comes back if the drag is cancelled without a box. Its words stay.

**Can the hint be read instead of the text?** No: the picker, hint included, is hidden before the picture, and (1) leaves Voisynk's windows out of it anyway.

**Tests:** the hint shows before a drag, hides once one starts, returns after a box too small to count.

## 3. The highlight stayed when switching browser tabs

**Seen:** reading a selection in a browser, then switching tabs: the word highlight kept drawing over the new tab.

**Why (likely; to confirm in Chrome and Safari first):** `Session.follow` hides the highlight when the text's element is gone, or its first word is under another window. A background tab's page is still alive and still gives rectangles, at its old place, so neither happens.

**The fix:** each follow, ask the app what's at the spoken word's position (`AXUIElementCopyElementAtPosition`). If the answer isn't part of the reading's page (its web area, or the element itself outside a browser), the word counts as off screen: hidden, and "offScreen" said, as when a window covers it. Back on the tab, it shows again. No answer (the app is slow, or doesn't say): today's behaviour.

**Tests:** the "part of the reading's page" rule on stand-in element chains. **On the Mac:** Chrome and Safari, switch away and back during a reading; also a page in a normal window (no change).

## 4. The highlight covered Settings

**Seen:** the in-place highlight drew on top of Voisynk's Settings window.

**Why:** the highlight layer floats above all windows, and a word counts as covered only by windows of other apps: `windowsAbove` (Placement.swift) leaves out Voisynk's own (`ownPID`). That keeps the panel from hiding the highlight, but Settings and setup are left out too.

**The fix:** Voisynk's ordinary windows (Settings, setup: the same window layer as the app being read) count as covering, like any other app's. The panel and picker float on a higher layer and still don't. For a screen pick, the same: a word under Settings is hidden.

**Tests:** `windowsAbove` with an own window on the app's layer (counts) and on a floating layer (doesn't). **On the Mac:** open Settings over a reading's text, the highlight hides there; move it away, it's back.

## 5. Launch at login says what it does

"Launch at login" gets a line under it: **"Starts Voisynk automatically when you log in."**

## 6. The speech cache keeps itself, out of sight

**Now:** speech is kept up to 500 MB (oldest deleted first), less when the disk is low, and Settings shows "Saved speech" with its size and "Clear cache".

**The change:**
- **Speech unused for an hour is deleted.** Most text isn't read twice, so the cache only needs to cover a reading and going back over it. An hour, not less: a long text's pieces are made ahead, and the cache already keeps every piece used in the last hour (`PROTECT`) so they're there when played.
  - The engine trims at start, after each piece (as now), and every 10 minutes while it runs, so an idle Mac clears too.
  - The 500 MB limit and the low-disk rule stay, as a backstop.
- **"Saved speech" leaves Settings**, with "Clear cache". The app's code that only it used goes too; the engine's cache API stays.
- **A reading resumed after more than an hour** (paused, then played): its pieces may be gone. It must make them again, not fail. To check in the plan, with a test.

**Tests:** the engine's trim deletes entries unused for over an hour, keeps newer ones, and still honours the size limit; the timer trims without a request. The Voice tab has no cache row.

## 7. "Runs on" leaves Settings

"Runs on" (Auto, CPU, Apple GPU) is technical and the engine already picks the fastest by itself. The row goes, with its "can be changed once the voice is set up" note. The `device` setting stays in the settings file and is still honoured (a way out if the graphics chip ever gives trouble), with "auto" as its default as today. The Voice tab then shows the engine's state, the voice and the speech model.

## 8. The two permissions read as different things

Setup and Settings' Permissions tab (both `PermissionRows`):
- **Accessibility:** "Allows Voisynk to read text you select in other apps."
- **Screen Recording:** "Allows Voisynk to read text displayed anywhere on your screen."

The Permissions tab's line above them ("Voisynk needs these to read the text you select, and the text you pick on the screen.") is removed.

## 9. A slow start, and the first words not highlighted

**Seen (the user's Mac and the friend's):** a reading is slow to start, and the first word or words, sometimes the whole first sentence, aren't highlighted; the highlight starts later in the text.

**What the log shows (the user's Mac):** pieces are made in 0.4–1.2 s each, so making speech isn't the slow part. The disk had under 5 GB free several times on 2026-12-16 (the cache then dropped to the pieces in use); a full disk may slow the Mac, but the friend's Mac shows the same, so it isn't taken as the cause.

**This change first measures, then fixes:**
- **Timings in the log for each reading** (times only, never text): the shortcut or pick, the text got, the first piece asked for, the first piece made, its audio started, and the words placed in the app (or the panel used).
- The user repeats a reading on their Mac; the log says where the time goes and whether the highlight starts after the audio (the likely reason the first words are missed).
- The fix is then written into this spec (a section 9a) and the plan, on the same branch.

## Docs

`TECHNICAL_DECISION.md` §50: what the fresh-Mac test found, the fixes, and why (the cache's hour, "Runs on" removed, the permission words chosen by the user).
