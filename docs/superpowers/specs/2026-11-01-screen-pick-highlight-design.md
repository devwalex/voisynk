# In-place highlighting: screen picks, from text recognition

> Status: Approved; implemented on `feature/screen-pick-highlight`.
> Date: 2026-11-01
> Core sub-project 4e, step 2b. Builds on step 2a (`2026-10-29-in-place-highlight-design.md`): its highlight layer, bar, helper session messages and ⌥-click.
> Next: **4e step 2c**, text recognition for selections in apps that give no word positions. 4d (reading quality) is separate.

## Goal

When Voisynk reads a box picked from the screen (⌥⇧Space), highlight the spoken word on the screen itself, inside the box, instead of only in the floating panel. The panel shows as the bar meanwhile, as in 2a, and opens in full when the highlight stops.

## Decisions

| Decision | Choice |
| --- | --- |
| What's under the box changes (scroll, the window moves, closes or is covered, the page changes) | **The highlight stops** and the full panel opens ("lost"), as when 2a's text is lost. Nothing is recognised again. |
| ⌥-click | **On a word in the box, reads from there**, as in 2a. Clicks elsewhere go to the app. |
| Where the word boxes come from | **`capture-text` returns them** with the text: each word's place in the text and its rectangles. The session is given them; there's no matching, since the reader reads exactly the text they came from. |
| The session | **A screen session** in the same helper command (`voisynk-mac highlight`), chosen by its first line. It shares 2a's layer, line bands, ⌥-click and output messages; it places and watches differently. |
| Setting | **"Highlight in the app"** (2a's), with its style, colour and sentence band, covers screen picks too. |

## Layout

```
adapters/macos/Sources/VoisynkMacCore/
  ReadingOrder.swift      readingOrder also gives each word's start, end and the box it came from
  ScreenWords.swift       new: Vision rectangle to screen points; the rectangles a range picks; the word at a point
  Recognize.swift         word rectangles from Vision (boundingBox(for:)), converted to screen points
  Output.swift            CaptureResult gains `words`
  HighlightMessage.swift  SessionInput gains the screen start line
  ScreenWatch.swift       new: the picture comparison (pure: two greyscale pictures in, changed or not out)
adapters/macos/Sources/voisynk-mac/
  VoisynkMac.swift        capture-text passes the box to recognizeText
  ScreenSession.swift     new: the screen session (draw, watch, ⌥-click)
  Session.swift           the Following protocol both sessions share; runHighlight picks one from the first line
apps/desktop/src-tauri/src/
  helper.rs               Capture gains `words`
  highlight.rs            screen_start_line; HighlightSession::start takes the first line
  lib.rs                  picker_done starts a screen session
apps/desktop/src/reading/logbook.ts   a placed line without selection removal leaves "; selection …" out
```

## The word boxes

`recognizeText(in:area:)` takes the capture and the box (`area`, global screen points, top-left origin).

- **Words.** Vision returns one observation per run of text on a line. `readingOrder` already joins them into the text: lines top to bottom, left to right on a line, a paragraph's lines with a space, a blank line between paragraphs, list items on their own lines, and a word hyphenated at a line end rejoined. It now also splits each observation's string into words (runs of non-whitespace) and records, for each, its start and end in the finished text (UTF-16 offsets, as the panel's spans are) and the observation and string range it came from.
- **Rectangles.** Each word's rectangle is `topCandidates(1).first.boundingBox(for: range)` (normalised, bottom-left origin), flipped to top-left and scaled onto `area`: `x = area.x + box.minX × area.width`, `y = area.y + (1 − box.maxY) × area.height`, and so on. Retina scaling drops out, as the boxes are normalised.
- **A word rejoined across a hyphen** ("exam-" at a line end and "ple" on the next) is one word in the text with two rectangles: "exam-" and "ple".
- **Output.** `CaptureResult` gains `words: [{start, end, rects: [Bounds]}]`, in text order. A word whose rectangle Vision can't give is left out; it's simply not highlighted.

## The screen session

### Starting

The first line: `{"area": Bounds, "words": [...], "style": HighlightStyle}`. A line with `text` starts 2a's session; one with `area` and `words` starts the screen session (`SessionInput.startScreen(area:words:style:)`). The screen session says `placed` (way "text recognition", the number of words, 0 unmatched, selection ""), says `onScreen`, starts the ⌥-click watch, and takes the reference picture (below) in the background.

### Following

- **A word line** (the panel's spoken word and sentence, offsets in the text): the word's highlight is every rectangle of the words overlapping the word's range; the sentence band is the rectangles of the words overlapping the sentence's range, merged into one band per line (`lineBands`, as in 2a). Drawn on 2a's layer, cut to the box. `"word": null` hides the word.
- No on/off screen changes: the words are inside the box, and anything that would hide them ends the highlight.

### Watching the box

- **The reference picture**, at the start, and **a new one every 0.5 s**: the box captured with ScreenCaptureKit (`SCScreenshotManager.captureImage(contentFilter:configuration:)`, the box's display, excluding the windows of Voisynk and of this session: its highlight layer and the bar), scaled to 160 px wide, greyscale.
- **Changed** when more than **1%** of the pixels differ by more than **24** (of 255) from the reference. A blinking text cursor or a hover effect stays under it; a scroll of a line, a window sliding over the box, or a page changing goes over it. A video or animation in the box ends the highlight (accepted).
- **Changed:** `lost` ("what's under the box changed"): the highlight is cleared, ⌥-click stops, and the panel opens in full.
- **A capture that fails** (the screen locked, the box's display unplugged) is tried again at the next check; failing for 2 s, `lost` ("the screen can't be seen").
- **A capture still out at the next check** counts as failed, so one that hangs also ends in "the screen can't be seen" (about 2.5 s after it began).
- **A capture started before the highlight's windows were made** (the first word drawn, or the screens changing) is thrown away and taken again at once: its window list was taken before those windows existed, so it couldn't leave them out, and the highlight itself would look like a change.
- Voisynk's windows are left out by process: the helper's (its highlight layer) and its parent's, the desktop app (the panel and the bar).

### ⌥-click

As in 2a (`ClickWatch`, ⌥ alone, the click and its drags taken from the app): on a word's rectangle inside the box, the session says `clicked` with the word's start and end, and the panel reads from there. Inside the box but on no word: `clickMissed` ("no word of the text there"); outside the box: not taken, and nothing is said. No window check is needed: anything covering the box ends the highlight.

### Ending

As 2a: the input closing (a new reading, the panel closed, Voisynk quitting) clears the highlight and exits.

## The app

- **`picker_done`**: after `capture-text`, when "Highlight in the app" is on and the capture has words, a highlight session is numbered (`new_highlight`), the panel shows as the bar (`read_in_panel` with the session), and the helper starts with `screen_start_line(area, words, settings)`. The capture runs after the picker has hidden (as today), and the screen picker opening already ends a previous session.
- **`HighlightSession::start`** takes its first line ready-made (`start_line` for selections, `screen_start_line` for screen picks); everything after it (answers, ending, session ids) is unchanged.
- **Keeping the page still** (asked for in the Mac check, as scrolling stops the highlight): the picker's hint says "Keep the page still while it's read: the highlight stops if it scrolls or moves", and while the box is being read a frame in the highlight colour shows just outside it (drawn on the session's layer from the start, so it's never in the box's captures), until the highlight stops or the reading ends.
- **While the picker is open** the panel is put away (asked for in the Mac check: a full panel covered the screen being picked from, and would show in the capture). Its reading pauses, as when it's closed; it shows again with what was picked, or as it was if the pick is cancelled.
- **The panel** needs no other change: it starts as the bar for a reading with a session, stays the bar on `placed`/`onScreen`, and opens in full on `lost` or `notPlaced`.
- **The reading log**: "placed with text recognition (212 words, 0 unmatched)": the "; selection …" part is left out when `selection` is empty.

## Error handling

| What | What happens |
| --- | --- |
| No Screen Recording permission | `capture-text` fails before any of this, as today (the panel says so, with Open Settings). |
| No text found | The panel says "No text found", as today; no session. |
| The helper can't start | notPlaced; the full panel. |
| What's under the box changes | lost ("what's under the box changed"); the full panel. |
| The screen can't be captured for 2 s | lost ("the screen can't be seen"); the full panel. |
| The setting is off | No session; the full panel, as today. |

## Testing

- **Swift (VoisynkMacCore):** `readingOrder`'s words: starts and ends in the text across a paragraph join, a blank-line paragraph break, a list line and a hyphen rejoin (two rectangles); the conversion from normalised boxes to screen points; the rectangles a word range and a sentence range pick (overlap, a reader word with its comma); the picture comparison (identical, a cursor-sized change under 1%, a one-line shift over it); reading the screen start line, and rejecting one without its words or style.
- **Rust:** `Capture` with and without `words` (an older helper); `screen_start_line`'s JSON.
- **Desktop:** the log line for a placed screen pick, without "; selection".
- **On the Mac (the user):** a pick in Chrome, a PDF in Preview, and VS Code: the bar, and the word and sentence band moving on the screen; scrolling, moving the window, and a window over the box each open the full panel; ⌥-click on a word reads from there; a blinking cursor in the box doesn't stop it; the setting off gives the full panel.

## Out of scope

- Following a scroll or a moved window (recognising again): the highlight stops instead.
- Text recognition for selections (4e step 2c).
- Screen picks across two displays (the picker covers one display).
