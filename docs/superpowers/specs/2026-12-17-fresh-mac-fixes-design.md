# Fixes from the fresh-Mac test (2026-12-16)

The fresh-Mac test (a local-signed build, macOS 27) passed its main check: text recognition got ready and picks used it. Watching it with a friend turned up the problems below. Two other notes were dropped after review: the highlight stopping when the page scrolls is intended (the picker says so), and launch at login needed no workaround.

## 1. Pick from screen read Voisynk's Settings instead of Chrome

**Seen (first pick after installing):** pick from screen, started from the menu, over Chrome. Settings came to the front after the drag, and the text read (and highlighted) was the Settings window's.

**Why (likely; to confirm from the log):**
- The first capture brings up macOS 27's one-time screen-capture prompt. Allowing it makes Voisynk the active app, which macOS sends as a reopen (`RunEvent::Reopen`), and `open_voisynk` shows Settings.
- `capture-text` takes its picture with `SCScreenshotManager.captureImage(in:)`, which includes every window, so Settings, in front by then, is what it read.

**The fix:**
- **The picture leaves out Voisynk's own windows.** `capture-text` captures with an `SCContentFilter` of the display holding the box, excluding the windows of the app that started it (its parent process) and its own, cropped to the box: as `ScreenSession` already does for its watch pictures. Settings, setup, the panel, the picker and the highlight can never be read, whatever is in front.
  - The picker covers one display (the pointer's), so a box is always on one display.
- **No Settings during a pick.** A reopen that comes while a pick is under way (from the picker showing until its capture ends) doesn't open Settings.

**Tests:** the reopen rule (a pick under way: ignored; otherwise Settings or setup as today); the helper's filter excludes the parent's and its own windows (a unit test on the window choice). **On the Mac:** a pick over a page with Settings in front of it reads the page.

## 2. The picker's instructions in the middle of the screen

**Seen:** the hint below the menu bar ("Drag a box around the text to read", Esc, and the keep-still note) is easy to miss. A countdown was suggested and turned down: the reading starts as soon as the box is drawn.

**The change:** the hint moves to the middle of the display, larger and on a solid backdrop so it reads over any page. It shows whenever no box is being drawn: it goes away as soon as a drag starts (it would sit over the text being boxed). Its words stay.

**Can the hint be read instead of the text?** No: the picker, hint included, is hidden before the picture, and (1) leaves Voisynk's windows out of it anyway.

**Tests:** the picker shows the hint with no box, and not while one is drawn.

## 3. The highlight stayed when switching browser tabs

**Seen:** reading a selection in a browser, then switching tabs: the word highlight kept drawing over the new tab.

**Why (likely; to confirm in Chrome and Safari first):** `Session.follow` hides the highlight when the text's element is gone, or its first word is under another window. A background tab's page is still alive and still gives rectangles, at its old place, so neither happens.

**The fix:** each follow, ask the app what's at the spoken word's position (`AXUIElementCopyElementAtPosition`). If the answer isn't part of the reading's page (its web area, or a container of it), the word counts as off screen: hidden, and "offScreen" said, as when a window covers it. Back on the tab, it shows again. No answer (the app is slow, doesn't say, or an ask fails partway up the page): today's behaviour.
- **Web pages only.** Outside a browser some apps answer with a view next to the text, which would hide the highlight for a whole reading; a native app's tabs are separate windows, which the window check already handles. (Found in review.)

**Tests:** the "part of the reading's page" rule on stand-in element chains. **On the Mac:** Chrome and Safari, switch away and back during a reading; also a page in a normal window (no change).

## 4. The highlight covered Settings

**Seen:** the in-place highlight drew on top of Voisynk's Settings window.

**Why:** the highlight layer floats above all windows, and a word counts as covered only by windows of other apps: `windowsAbove` (Placement.swift) leaves out Voisynk's own (`ownPID`). That keeps the panel from hiding the highlight, but Settings and setup are left out too.

**The fix:** Voisynk's ordinary windows (Settings, setup: the same window layer as the app being read) count as covering, like any other app's. The panel and picker float on a higher layer and still don't. For a screen pick, the same: a word under Settings is hidden.

**Tests:** `windowsAbove` with an own window on the app's layer (counts) and on a floating layer (doesn't). **On the Mac:** open Settings over a reading's text, the highlight hides there; move it away, it's back.

## 5. Launch at Startup says what it does

The row is renamed, in the user's words: **"Launch at Startup"**, with the line **"Automatically opens Voisynk when you start your Mac."** under it (first written as "Launch at login" / "Starts Voisynk automatically when you log in."; changed by the user on 2026-12-17). Its error says "Couldn't change launch at startup. Try again."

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

"Runs on" (Auto, CPU, Apple GPU) is technical and the engine already picks the fastest by itself. The row goes, with its "can be changed once the voice is set up" note. The `device` setting stays in the settings file and is still honoured (a way out if the graphics chip ever gives trouble), with "auto" as its default as today. The Voice tab then shows the engine's state and the speech model.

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

### 9a. What the timings showed, and what waits until after launch (user, 2026-12-18)

**The user's Mac (about 40 readings on this branch):** the text is got in about 0.15 s (0.6–0.8 s for a pick, through text recognition). The voice starts 0.5–1.2 s after the shortcut (about 1.8 s for a pick); the time between is mostly making the first piece (0.5–1.0 s). The words were placed 0.6–0.9 s after the shortcut: before the audio, or at most 0.13 s after it. No reading here would have missed its first words.

**The friend's Mac (M1, macOS 27; a build from before this branch, so times to the second):**
- Each piece costs about 1 s however short it is (9 characters: 1.0 s; 42: 1.2 s; 85: 1.0 s), so the voice starts 1–2 s after the shortcut.
- A long first sentence with no clause makes a long first piece (196 characters: 2.0 s), since a run's first piece may run on to LONG_SENTENCE.
- The missed first words were in Chromium browsers: in Brave the words were placed about 1 s after the audio started; in Brave and Chrome a first reading gave up after 3 s and went to the panel. §10 (asked early, then retrying) is this branch's fix for that.
- Its disk had under 5 GB free too; the hourly trim (§6) keeps the cache small.
- New, rare: a Chrome selection starting on an image's name ("vote-card") wasn't found in the page's text, so it wasn't placed.

**Decided (the user): no change for §9 before launch.** After launch:
- the first piece kept short even when the first sentence is long (cut at a clause within about 150 characters, else at a space near 100);
- the engine logs how long a piece's pronunciation and its voice model take (times only), to find the fixed second on an M1;
- a selection that starts on an image's name.

**Launch at Startup** stays off by default, and isn't offered in setup, for now (the user, 2026-12-18). Considered: a ticked box on setup's Try it step, a tick item in the menu bar menu, a one-time question later.

## 10. Chrome's first reading still went to the panel

**Seen (the fresh Mac):** the first reading in Chrome was read in the panel, not highlighted on the page; later ones were. No log from that Mac. The user's own Mac has placed every Chrome reading since PR #38.

**Why (likely):** Chrome builds the Accessibility tree the highlight needs only once an app asks for it. Since PR #38 `locate` asks and waits up to 3 s (`switchWait`) for it; on the fresh Mac that wasn't enough, and a reading that isn't placed at its start stays in the panel to its end.

**To confirm first, on the user's Mac:** quit Chrome (⌘Q), open it, read a selection at once. If it goes to the panel, the log's "not placed" reason says why.

**The fix, two parts:**

**10a. Ask Chrome early.** When a Chromium browser comes to the front, Voisynk asks it once for its focused element, which is what makes Chrome start building its tree, so it's ready by the first reading.
- **Which apps:** Chromium browsers by bundle identifier (Chrome and its Beta, Dev and Canary, Chromium, Edge, Brave, Arc, Vivaldi, Opera).
- **When:** each time one comes to the front, once per running copy (its process) per Voisynk run; also at Voisynk's launch for one already in front.
- **How:** the app starts a long-running helper command at launch (`voisynk-mac wake-browsers`, until Voisynk quits), which watches which app comes to the front and asks a Chromium browser for its focused element and its window, reading no text. The log says each browser asked, and if the helper stops. It never sets a switch, so it changes nothing that must be put back. It needs Accessibility; without it, it does nothing.
- **The cost:** Chrome with its tree on uses some more memory. It's on anyway once Voisynk has read from that Chrome; this only turns it on earlier, and only when Chrome is used.

**10b. Don't give up after 3 s.** A reading whose words aren't placed reads in the panel at once, as today, and the highlight session keeps trying in the background, every 0.5 s for up to 30 s (Chrome placed text 26 s after being asked on the clean Mac). In a Chromium browser, a switch it accepted is kept on while it tries, and set back when the session ends. Once the words are found, it says "placed" and the highlight moves to the page from the word being spoken; the panel shrinks to the bar as for a reading placed at its start, and the selection is removed then, as it is at a start.
- **Stops trying** when the reading ends or changes, or another app comes to the front (Voisynk's own panel in front only pauses it).
- **The log** says when a reading was placed late, and after how long.
- This helps any slow app, not only Chrome.

**Tests:** the bundle list and the once-per-copy rule; the session's retry (found on the n-th try: placed, said once; never found: still not placed after 30 s, no more tries); the app and panel take a late "placed" (the panel's mode goes from full to the bar mid-reading). **On the Mac:** Chrome quit and opened, then a reading at once: highlighted on the page, or moved there within seconds.

## Docs

`TECHNICAL_DECISION.md` §50: what the fresh-Mac test found, the fixes, and why (the cache's hour, "Runs on" removed, the permission words chosen by the user).
