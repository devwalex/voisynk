# In-place highlighting: the probe

> Status: Approved. Plan: `docs/superpowers/plans/2026-10-28-in-place-highlight-probe.md`.
> Date: 2026-10-28
> Core sub-project 4e, step 1: the investigation. Builds on the app shell (`2026-10-18-desktop-app-design.md`), whose panel stays as the fallback.
> Runs alongside 4c (the cache, `.worktrees/cache`) and touches none of its files.
> Next: **4e step 2**, the in-place highlighting itself, brainstormed from this probe's findings. 4d (reading quality) still follows 4c.

## Goal

Find out, app by app, whether Voisynk can highlight the spoken word on the original text instead of only in its panel. Today the helper asks Accessibility for one rectangle, the whole selection's (`selectedText` in `adapters/macos/Sources/voisynk-mac/main.swift`), and uses it only to place the panel. In-place highlighting needs a rectangle for every word, matched to Core's words, kept right while the user scrolls.

The answer decides most of step 2's design, so it comes first, from measurements on the user's own apps. It ends in `FINDINGS.md` with a recommendation.

## Decisions

| Decision | Choice |
| --- | --- |
| Shape of 4e | **Investigate first.** Step 1 is this probe and its findings. Step 2, the feature, gets its own brainstorm, spec and plan. |
| How | **A standalone probe that outlines every word on screen**, with a mode that follows scrolling. Numbers alone can't show whether a rectangle is on its word. |
| Where | **`experiments/in-place-highlight/`**, its own Swift package. It ships nothing; the app and the helper don't change. |
| Apps | **All four groups:** browsers (Safari, Chrome), native text apps (TextEdit, Notes, Mail, Pages), code tools (VS Code, Terminal), PDFs (Preview, and a PDF in Safari or Chrome). |
| OCR | **Measured too:** Vision's box for each word, on the same screen, for comparison. Today Vision gives one box per line, and `recognizeText` discards them once the text is in reading order. |

## Layout

```
experiments/in-place-highlight/
├── Package.swift          # depends on ../../adapters/macos by path
├── Sources/
│   ├── ProbeCore/         # pure logic, unit-tested: word matching, rectangle checks, coordinates, timing figures
│   └── probe/             # the command: Accessibility, ⌘C, Vision, the overlay, the report
├── Tests/ProbeCoreTests/
├── reports/               # one JSON report per run: <app>-<date>.json
└── FINDINGS.md
```

`adapters/macos/Package.swift` gains a library product for `VoisynkMacCore` (`products: [.library(name: "VoisynkMacCore", targets: ["VoisynkMacCore"])]`), which a path dependency needs. That is its only change. The probe reuses `Bounds`, `snapshot`/`restore` and the Vision request from it. It keeps its own copy of the ⌘C copy and the Accessibility lookup, because it needs the focused element and the selection's range, not just the text.

## Commands

- **`probe words [--delay 3]`**
  1. Waits `--delay` seconds (default 3), so the user can switch to the app with the selection.
  2. Reads the selection as the helper does (⌘C with the clipboard restored, plus Accessibility).
  3. Asks for every word's rectangle in every way the app supports (below).
  4. Outlines every word for 5 s.
  5. Asks in the terminal: "Were the outlines on the words? y / n / partly", then for an optional note.
  6. Writes the report, with the answer, to `reports/` in the current directory.
- **`probe words --follow 10`:** the same, but it asks again for every word's rectangle every 100 ms for 10 s and redraws the outlines, while the user scrolls, resizes or moves the window. The report records whether the rectangles changed and how often; whether the outlines lagged behind is the user's note, since only the eye can see the text move.
- **`probe ocr [--delay 3] [--rect x,y,w,h]`:** after the delay, captures the front app's focused window (or that part of the screen), clipped to the screen that holds its middle, takes Vision's box for each word (`VNRecognizedText.boundingBox(for:)` over each word's range), outlines them for 5 s, asks the same question and writes the report. The window is the default because nobody knows a word's screen coordinates by heart.

The probe runs from a terminal, so that terminal app (Terminal, or VS Code for its built-in terminal) needs Accessibility and Screen Recording. The Voisynk app's permissions don't change.

## What it measures

### 1. How the app gives positions

The probe tries each way in turn and records each one's result (works / fails with its `AXError` / not supported):

- **Plain ranges:** `AXSelectedTextRange`, then `AXStringForRange` and `AXBoundsForRange` for each word's range. Expected in AppKit text views: TextEdit, Notes, Mail's compose window, Terminal, probably Pages.
- **Text markers:** `AXSelectedTextMarkerRange`, `AXStringForTextMarkerRange` and `AXBoundsForTextMarkerRange`. Expected in WebKit and Chromium: Safari, Chrome, Mail's message view, maybe a PDF in a browser.
  - A word's marker range is made with `AXTextMarkerForIndex` where the app supports it.
  - Otherwise the probe walks from the selection's start with `AXNextTextMarkerForTextMarker`, one character at a time. The walk's time is the report's `setupMs`.
- **Text markers, walked** (added after the first runs): when `AXTextMarkerForIndex` works, the probe also walks the markers as a separate way, so a page where the index puts every word on the whole element (Chromium) shows whether walking does better.
- **Static text** (added after the first runs): the `AXStaticText` elements under the nearest element holding both ends of the selection (`AXUIElementForTextMarker` on its start and end markers, then their common ancestor), or under the focused element when the app can't say, up to 5,000 elements looked at, their values joined in order. The probe finds the copied text in the joined values (its first 32 non-whitespace characters, from the static text that `AXUIElementForTextMarker` gives for the selection's start where the app says), then calls `AXBoundsForRange` on each word's part of each static text it's in. The look-through's time is `setupMs`; `wordRanges` gives the count.
- **Chrome and Electron:** each run goes first without any switch. When no way puts the words in place (no text, or fewer than half the words with a rectangle above 0×0 on their own text; added after Brave gave the right text with every rectangle 0×0), the probe sets `AXManualAccessibility` (Electron, VS Code), then `AXEnhancedUserInterface` (Chrome), to true on the application element, asking again every 0.25 s for up to 3 s while the app builds its tree. The report records the switches tried and the one that helped; when none helps, its results are from the run before any switch. The user notes any side effect, such as stuttering window animations, which `AXEnhancedUserInterface` is known to cause. The probe sets the attribute back to its old value as soon as the outlines are gone (before the question), on Ctrl-C while they show, and on any error.

### 2. Whether the copied text matches the app's text

Core's words point into the copied text (the reading's source), so each word has to be found in the app's own text for the selection. The probe compares the two:

- **exact:** the same string
- **whitespace only:** the same once whitespace is ignored, as with "perception.The" against the copy's line break
- **different:** the report gives the offset and a few characters on each side of the first difference

**Words:** runs of non-whitespace in the copied text. The probe matches them by stepping through both texts together, skipping whitespace on either side. A word whose characters don't line up is counted as unmatched. Each matched word has its range in the app's text, which is what its rectangle is asked for with.

### 3. Whether the rectangles are believable

Checked automatically for each word:
- not zero in width or height
- on a screen, and inside the frame of the app's focused window (`AXWindow` position and size)
- different from the other words' rectangles. Some apps return the element's or the line's rectangle for any range, so the report counts the words that share a rectangle.
- a plausible height: within 0.5–3 × the median word height. With an even count the median is the lower of the two middle heights, since wrapped words and element-sized rectangles only ever make heights larger.
- a word that wraps onto two lines is flagged: its rectangle is taller than 1.5 × the median and at most 3 × (one taller counts as an implausible height only), which is also how a rectangle covering both lines shows

### 4. Speed

For each way that works: the median, 95th percentile and total time to get every word's rectangle, with the word count. This tells step 2 whether to ask for each word as it's spoken or for all words up front, and how often a follow mode could afford to ask again.

## The overlay

- One borderless, transparent window per screen. It ignores the mouse, sits at the status-window level (25), and shows on every Space and over full-screen apps, like the app's panel (can join all Spaces, full-screen auxiliary, stationary, ignores the window cycle).
- It draws 1-pt outlines: **green** for plain ranges, **blue** for text markers, **purple** for walked text markers, **pink** for static text, **orange** for OCR.
- **Coordinates:** Accessibility gives global points with a top-left origin at the main screen's top-left. The overlay converts them to AppKit's bottom-left origin with the main screen's height (`y' = mainHeight − y − height`), then into each screen window's own coordinates.
- **Mixed scales:** the developer's Mac has two displays, an external 1080p screen (the main display) and the built-in Retina screen. At least one app is probed on each, to check the conversion where the scales differ.

## The report

`reports/<app>-<kind>-<yyyy-mm-dd-hhmmss>.json` (`kind` is `words`, `follow` or `ocr`), one per run, pretty-printed:

- the app's name, bundle ID and version, and the focused element's role and subrole
- the switch used (none, `AXEnhancedUserInterface` or `AXManualAccessibility`) and the switches tried
- each way tried, its result, and the attribute that gave the app's text
- the text match (exact / whitespace only / different, with the first difference) and the count of unmatched words
- the count of words whose range, asked back for its text, isn't that word (`rangeTextMismatches`): a range on other characters still gets a believable rectangle
- the automatic checks: the count of words failing each check
- the timing figures for each way that works, and its `setupMs`: the marker walk, or Vision's recognition
- every word: its text, its range in the copied text, its range in the app's text, and its rectangle for each way
- in follow mode: the number of polls and, for each way, the number in which any of its rectangles changed and the longest it took in one poll (all words)
- the user's answer (y / n / partly) and an optional note typed after it

## FINDINGS.md

One row per app:

| Column | Values |
| --- | --- |
| Word rectangles | yes / no / partly (from the user's answer and the checks) |
| Way | plain ranges / text markers / none |
| Text match | exact / whitespace only / different |
| Follows scrolling | yes / no / lags |
| Time per word | the median, in ms |
| Switch needed | none / `AXEnhancedUserInterface` / `AXManualAccessibility` |

Plus a row each for OCR on the same screens. Under the table, a recommendation for step 2:
- which apps get in-place highlighting through Accessibility
- whether OCR highlighting is worth building when its boxes go stale on scrolling
- how to ask for positions (per word as it's spoken, or all up front) and how often to ask again
- where the panel stays the only highlight

## Apps to probe

Safari, Chrome, TextEdit, Notes, Mail (a message and a compose window), Pages, VS Code (the editor, and a Markdown preview), Terminal, Preview (a PDF), and a PDF in Safari or Chrome. Each app gets a `words` run and a `words --follow` run. OCR runs on at least a browser page, a PDF and the VS Code editor.

## Error handling

The probe is a measuring tool, so it records failures instead of stopping:

| Case | What happens |
| --- | --- |
| No Accessibility or Screen Recording permission | It says which is missing and that the terminal app needs it, and exits 2 |
| Nothing selected (copy and Accessibility both empty) | "Nothing selected", exit 1, no report |
| An Accessibility call fails | Its `AXError` goes in the report under that way; the next way is tried |
| No way gives rectangles | The report is still written, and the overlay shows nothing; the user answers "n" |
| A hung app | Accessibility's messaging timeout is 1 s, as in the helper |

## Testing

`ProbeCoreTests` cover the pure parts:
- **word matching:** exact; whitespace only (line breaks against spaces, "perception.The" against "perception.\nThe"); different, with the first difference's offset; unmatched words
- **rectangle checks:** each check on made-up rectangles, including the shared-rectangle count and the wrapped word
- **coordinates:** top-left to bottom-left with one screen, and with two screens where the second is left of or above the main one
- **timing figures:** median, 95th percentile and total

The Accessibility, Vision and overlay parts are checked by the user's runs in each app, which is the investigation itself.

## Who does what

- Claude builds the probe and its tests.
- The user runs it in each app, a minute or two per app, and answers y / n / partly.
- Claude writes `FINDINGS.md` from the reports and the user's notes, with the recommendation.

## Done when

- `swift test` passes in `experiments/in-place-highlight/`, and `swift test` still passes in `adapters/macos/`.
- Every app on the list has a `words` report and a `--follow` report, and the OCR runs are done.
- `FINDINGS.md` has the table and the recommendation, and the user has read it.

## Out of scope

- Any change to the app, the helper's commands, the panel or Core.
- Highlighting during playback: that's step 2.
- Accessibility notifications (`AXObserver`) for scrolling and moving: the probe only polls. Whether step 2 needs notifications follows from the poll timings.
- Apps beyond the list. Step 2's findings will say how to handle the rest (the panel).
