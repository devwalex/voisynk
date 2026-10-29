# In-place highlighting: selections, through Accessibility

> Status: Approved. Plan: `docs/superpowers/plans/2026-10-29-in-place-highlight.md`.
> Date: 2026-10-29
> Core sub-project 4e, step 2a. Built from the probe's findings (`experiments/in-place-highlight/FINDINGS.md`, spec `2026-10-28-in-place-highlight-probe-design.md`).
> Next: **4e step 2b**, in-place highlighting for screen-picker reads (Vision's word boxes), then **4e step 2c**, OCR for selections in apps that give no positions. Each gets its own spec. 4d (reading quality) is separate.

## Goal

When Voisynk reads a selection, highlight the spoken word on the original text, in the app it came from, instead of only in the floating panel. The panel shrinks to a small control bar while that works, and takes over whenever it doesn't.

The probe showed three Accessibility ways that together cover most apps: plain ranges (AppKit text views), text markers by index (WebKit), and static text (Chromium, Electron, PDFs, VS Code in screen-reader mode). This step builds those three. Everything else keeps today's panel.

## Decisions

| Decision | Choice |
| --- | --- |
| Reads covered | **Selections only**, through the three Accessibility ways. Screen-picker reads (2b) and OCR for selections (2c) come next, reusing this step's highlight layer. Clipboard reads and the main reader window are unchanged. |
| The panel meanwhile | **A small control bar** (play/pause, speed, voice, open the full panel, close) while the word is highlighted in the app. The full panel shows as today when the words can't be placed, while the word is off screen, and after the text is lost. |
| Off screen | **The full panel takes over** while the spoken word is off screen, and shrinks back to the bar when it returns. |
| Look | **A see-through fill** by default, in the panel's word colour, with a faint band over the current sentence. |
| Settings | **On or off, style (fill, underline, outline), colour, sentence band.** |
| Where the work runs | **A helper session per reading**: `voisynk-mac highlight`, a long-running helper command that finds the words, follows them and draws the highlight, talking to the desktop app in lines of JSON. The found Accessibility elements must stay in the process that found them. |

## Layout

```
adapters/macos/
├── Sources/VoisynkMacCore/
│   ├── Words.swift          # moved from the probe's ProbeCore: words, matching (now forgiving), sameText
│   ├── StaticText.swift     # moved: findSelection, pieces, commonAncestor
│   ├── Placement.swift      # moved: placesWords and the coordinate functions; new: line bands, the off-screen rule
│   └── HighlightMessage.swift  # new: the session's input and output lines
├── Sources/voisynk-mac/
│   ├── VoisynkMac.swift     # was main.swift; gains the "highlight" command
│   ├── Accessibility.swift  # the Accessibility calls, the screens and the on-screen windows
│   ├── Locate.swift         # the three ways, the switch, the time limit (from the probe's Accessibility.swift)
│   ├── Session.swift        # the input loop, the 100 ms follow, the state reports
│   └── Layer.swift          # the see-through windows and their drawing (from the probe's Overlay.swift)
└── Tests/VoisynkMacCoreTests/   # the moved tests, and the new ones

apps/desktop/src-tauri/src/
├── highlight.rs             # starts, feeds and ends the session; turns its lines into events
├── settings.rs              # gains the highlight settings
└── lib.rs                   # starts a session with a selection reading

apps/desktop/src/
├── panel/Panel.tsx          # the bar or the full panel; sends words to the session
├── panel/mode.ts            # new: bar or panel, from the session's states (pure, tested)
└── settings/SettingsWindow.tsx  # the "Highlight in the app" section
```

`main.swift` becomes `VoisynkMac.swift`: once the target has more than one file, SwiftPM compiles a file named `main.swift` as top-level code, which can't sit beside `@main`.

The probe (`experiments/in-place-highlight/`) imports the moved code from `VoisynkMacCore` instead of keeping its own, so it keeps building. Its ProbeCore keeps only what the helper doesn't need (the rectangle checks, coordinates and timing figures).

## The helper session

### Messages

One JSON object per line, both ways. Ranges are Core's `Range`, `{start, end}` with `end` exclusive, in UTF-16 units of the copied text: the units Accessibility, `NSString` and JavaScript strings all count in.

Into the session (its standard input):

| Line | When |
| --- | --- |
| `{"text": "…", "style": Style}` | First, once. The copied text exactly as the panel reads it. |
| `{"word": Range \| null, "sentence": Range \| null}` | On every change of `currentWord.source` or `currentSentence.source`. `null` hides that part (loading, buffering, a word Core couldn't place, the reading ended). |
| `{"style": Style}` | When a highlight setting changes during the reading. |

`Style` is `{"kind": "fill" | "underline" | "outline", "color": "#rrggbb", "sentenceBand": true | false}`. When the input closes, the session clears the highlight, puts back any switch it set, and exits.

Out of the session (its standard output):

| Line | Meaning |
| --- | --- |
| `{"state": "placed", "way": "plain ranges" \| "text markers" \| "static text", "words": n, "unmatched": n}` | The words are found. Sent once, before any "onScreen". |
| `{"state": "notPlaced", "reason": "…"}` | No way placed the words. The session then waits for its input to close and draws nothing. |
| `{"state": "onScreen"}` / `{"state": "offScreen"}` | The current word became visible / stopped being visible (see Following). Sent on change only. |
| `{"state": "lost", "reason": "…"}` | The app quit, the window closed, or the element stopped answering. The session clears the highlight and waits for its input to close. |

A missing Accessibility permission ends the session at once with the helper's usual `{"error", "code": "accessibility"}` and exit code 2. Any other failure to start is `{"error"}` and exit code 1.

### Finding the words

Once, at the start, against the app in front:

1. **The selection.** The focused element of the front app. With no focused element, wait 0.3 s and ask once more (five apps needed that in the probe). Still none: notPlaced.
2. **The ways, in order.** The first that places at least half the words (`placesWords`) is used for the whole reading:
   1. **Plain ranges.** `AXSelectedTextRange`; the app's text from `AXStringForRange`, or from `AXSelectedText` when it has the selection's length; `AXBoundsForRange` per word.
   2. **Text markers, by index.** `AXSelectedTextMarkerRange`, `AXStringForTextMarkerRange`, `AXTextMarkerForIndex`, `AXBoundsForTextMarkerRange`. Each word's range is asked back for its text (`AXStringForTextMarkerRange`); when it isn't the word, the ranges shifted by 1, 2 and 3 units either way are tried, and the first that is the word is kept. None: the word is unmatched.
   3. **Static text.** The `AXStaticText` elements under the common ancestor of the elements holding the selection's two ends (`AXUIElementForTextMarker`), or under the focused element when the app has no text markers; their values joined; the copy found in them (`findSelection`); `AXBoundsForRange` on each word's part of each static text it's in (`pieces`), joined into one rectangle. The look-through stops after **1 s**; what it collected by then is used.

   Walked text markers are not used: they put most ranges on other text in Chrome, Safari and Brave.
3. **The switch.** When no way places the words, set `AXManualAccessibility`, then `AXEnhancedUserInterface`, to true on the application element, each only if the app accepts it, asking again every 0.25 s for up to 3 s. A switch that doesn't help is set back at once; one that helps is set back when the session ends. The full panel is already showing and the speech is loading meanwhile, so this adds no delay to the reading.
4. **Not placed.** No way places the words, or every rectangle is 0×0 (Brave, on a page opened before anything asked for positions): notPlaced, with the reason.

### Matching the copy to the app's text

`matchWords` (moved from the probe) steps through both texts, skipping whitespace on either side. It becomes forgiving:

- **Ignored in the app's text:** NUL (U+0000), zero-width space (U+200B) and the object replacement character (U+FFFC), which iTerm2, Chrome, Obsidian and Slack put there.
- **Picking up after a difference.** At a difference, look for the next copied word (with the one after it, so a single common word doesn't match too early) in the next 200 units of the app's text, skipping ahead in the copy a word at a time up to 20 words. Found: carry on from there; the words skipped are unmatched. Not found: every later word is unmatched, as today.
- The match kind ("exact", "whitespace only", "different") stays, for the reading log.

An unmatched word gets no highlight. While it's spoken, the bar stays as it is and the sentence band still shows.

### Following

- **On each word line:** ask for the word's rectangle, and the rectangles of the sentence's words. Merge the sentence's rectangles into **one band per line**: rectangles overlapping by at least half their height are on the same line, and the band spans the leftmost to the rightmost. A word whose rectangle is taller than 1.5 times the sentence's median word height (a word wrapped onto two lines) is drawn as it comes, without being merged.
- **Every 100 ms:** ask for the current word and sentence again, never the whole selection (the probe took up to 330 ms for 600 words). Redraw when anything moved.
- **Off screen** when any of these holds, checked on each word line and every 100 ms:
  - the word's rectangle has no part inside the app window's frame;
  - its middle is on no screen;
  - another window above the app's window covers its middle. The windows come from `CGWindowListCopyWindowInfo` (on-screen windows, front to back); the app's window is the first of its process whose bounds match the window's Accessibility frame; Voisynk's own windows and the highlight layer don't count.
  
  Otherwise on screen. A word line with `"word": null` changes nothing. The highlight is hidden while off screen.
- **Lost** when the element or its window gives `invalidUIElement`, or the app quits.

### Drawing

One borderless, see-through, click-through window per screen, above normal windows (level 25) and on every Space, as in the probe. Coordinates go from Accessibility's (top-left of the main screen) to each screen's, as the probe's `appKitRect` and `localRect` do.

- **fill:** the word's rectangle, 1 pt bigger each side, in the colour at 45% opacity, corners rounded 3 pt.
- **underline:** a 3 pt bar under the rectangle, 2 pt below it, in the colour, full opacity.
- **outline:** a 2 pt border 2 pt outside the rectangle, in the colour, corners rounded 4 pt.
- **sentence band:** each line band in the colour at 12% opacity, under the word's highlight.

A style line redraws at once.

## The app

### Starting and ending the session (`highlight.rs`)

- A **selection reading** with the setting on starts a session right after the selection is read, with the same text. A session left from an earlier reading is ended first.
- The panel sends word and sentence ranges with a Tauri command (`highlight_word`); the app writes them to the session's input. Style changes go the same way.
- The session's output lines become `highlight-state` events to the panel.
- The session ends (its input is closed) when a new reading starts, when the panel closes, and when Voisynk quits. It isn't ended when the reading reaches its end, so playing again from the start highlights again.
- The session exiting on its own counts as lost once it has placed the words; before it has answered at all, as notPlaced. One that can't start is notPlaced.
- Turning the setting off during a reading ends the session and sends the panel notPlaced ("Highlight in the app is off"), so it goes full.

### Bar or panel (`mode.ts`)

A pure function of the session's states, the time each arrived, and whether the user opened the full panel:

- Starts **full** (today's panel).
- **placed** and **onScreen**, held for 0.5 s: **bar**.
- **offScreen**, held for 0.5 s: **full**; back **onScreen** for 0.5 s: **bar**.
- **notPlaced**, **lost**, or the full-panel button pressed: **full** until the reading ends.

The bar keeps the panel's width (420 pt) and is one row high: play/pause, speed, voice, "Show the text" (▤) and close. The window stays where the panel was placed (next to the text, the pointer or a corner, by the panel-position setting) and resizes between the two.

The panel sends the word and sentence on every change of Core's state. While Core has no current word (starting, buffering) it sends nothing, so the last word stays highlighted; a stopped or finished reading, and a word Core couldn't place, send `null`.

### Settings

`settings.rs` gains, with these defaults:

```rust
pub struct HighlightSettings {
    pub enabled: bool,          // true
    pub style: HighlightStyle,  // Fill (Fill | Underline | Outline)
    pub color: String,          // "#ffe066", the panel's word colour
    pub sentence_band: bool,    // true
}
```

The Settings window gets a "Highlight in the app" section: a switch, a style picker, a colour picker (`<input type="color">`), and a sentence-band switch. A change during a reading is sent to the session at once. The panel's own highlight is unchanged.

### The reading log

The panel writes it (`log_note`) when the session says placed, notPlaced or lost: one line per selection reading, "Highlight in the app: placed with static text (212 words, 3 unmatched)", or "Highlight in the app: not placed (every rectangle 0×0)", or "… lost (the window closed)". It's the place to look when an app misbehaves.

## Error handling

| What | What happens |
| --- | --- |
| No Accessibility permission | The session exits with code 2; the panel stays full. (Reading the selection needs the same permission, so it's normally already given.) |
| No focused element, no way places the words, all 0×0 | notPlaced; full panel; the reason in the log. |
| The app hangs | Every Accessibility call has the 1 s messaging timeout (set on the system-wide element, as in the probe); static text's look-through stops after 1 s. |
| The app quits, the window closes, the page goes away | lost; full panel; the highlight cleared. |
| The session crashes or never starts | Treated as lost. |
| Voisynk quits mid-reading | The session's input closes; it clears the highlight, sets any switch back, and exits. |

## Testing

- **Swift (XCTest, `adapters/macos`, no screen or permissions):**
  - the moved tests (word splitting, matching, `sameText`, `findSelection`, `pieces`, `commonAncestor`, `placesWords`);
  - the forgiving match: each ignored character; picking up after "@channel", ":smile:" and a "1." the copy doesn't have; a difference with no pick-up;
  - the marker shift, against a stand-in "text for this range" function: an off-by-one found, nothing found;
  - line bands: three lines; a wrapped word left whole; one line;
  - the off-screen rule: outside the window, off every screen, covered by a window above, Voisynk's windows ignored, a window below not counting;
  - static text's time limit, with a stand-in clock;
  - the message lines: each input line parsed, each output line written, bad lines rejected.
- **Rust (`highlight.rs`):** with a stand-in script in place of the helper: a word reaches the session's input; an output line becomes an event; a new reading ends the old session; the script exiting counts as lost.
- **TypeScript (vitest):** `mode.ts` through every row of Bar or panel, the 0.5 s hold included; the settings defaults.

## Verification (before calling it done)

The user runs, on the Mac, from a checklist in the plan:

- TextEdit (plain ranges), Safari (text markers), Chrome and the VS Code editor in screen-reader mode (static text): the highlight on each spoken word, the sentence band on its lines, the bar instead of the panel.
- Scroll the word away and back: the full panel and back to the bar. Switch to another app over the text: the full panel.
- Brave on a page opened before anything asked for positions: the full panel all along, and the log says why.
- Each style, another colour, the sentence band off, the feature off.

## Out of scope

- In-place highlighting for screen-picker reads (4e step 2b) and OCR for selections (4e step 2c).
- Asking browsers for positions early, so pages opened later have them.
- Scrolling the app to keep the word in view.
- Clipboard reads and the main reader window.

## After review (2026-10-29)

The reviews of the built code changed these (the plan's "What changed while executing" has the details):

- **Lost** also when the app stops answering for 2 s, or the matched spoken word gets no rectangle for 2 s (the page re-rendered). A session that never starts is notPlaced; one that crashes after placing the words is lost.
- **Drawing:** 0×0 rectangles are neither drawn nor used to decide on or off screen; words and bands are cut to the app's window.
- **Switches** are tried when the app reports no focused element too; the notPlaced reason says what each did.
- **Sessions carry an id:** the "read" event, `highlight_word` and "highlight-state" all carry it, and anything for another session is dropped. A selection reading ends the last session and waits up to 2 s for its helper to exit, so the old helper's switch can't go off under the new reading. The screen picker opening and the setting turned off end the session and tell the panel (lost, so it goes full).
- **The panel** resizes through `fit_panel`, which keeps it inside its screen's usable area; the bar drags from anywhere but its controls.

## After the check on the Mac (2026-10-29)

What the user asked for once they had run it:

- **The bar** keeps previous and next sentence. Opening the full panel from the bar (arrows pointing out) holds it full until the user shrinks it back with the arrows pointing in, in its header. That button is on every reading's full panel: a reading not in the app (or no longer) can be the bar too, and stays it until opened; a reading in the app follows its word again once shrunk. A text lost or never placed still opens the panel full. A panel placed in a bottom corner or above the text keeps its bottom edge as it resizes.
- **A reading in the app starts as the bar**, not the full panel: the window shows at the bar's last height, and loading shows as the ring on play while the words are placed. It opens in full only when they can't be placed, are lost, or the word stays off screen for the hold.
- **The app's selection is taken away** once the words are placed, so its blue doesn't mix with the spoken word's colour: through Accessibility (collapsed to its start); Chrome and VS Code accept that and ignore it, so then as the user would, while the app is still in front: ← when the focused element is editable, else a click at the first word's left edge (no modifiers, the pointer put back) when it reaches the app's window and isn't in a link or another control. Each is asked back 0.15 s later. `placed` carries how it went (`selection`: "removed", "removed with ←", "removed with a click", "kept (why)"), and the log line shows it. It isn't put back afterwards.
- **⌥-click on a word of the text in the app reads from there**, as a click in the panel does. An event tap on a thread of its own sees left clicks; one with ⌥ alone, in the app's own window with no window in front of it there (the Dock's screen-wide window at its layer 20 doesn't count), on a word with a rectangle, is taken from the app (with its drags and release) and said as `{"state":"clicked","word":{"start","end"}}` (the word's range in the copy). Every other click goes on to the app at once, and an ⌥-click waits at most 0.5 s for the session's main thread. The word is found by halving through the lines (a few dozen rectangles), so text in columns side by side may not be found; such a click goes on to the app. An ⌥-click left to the app is said (`clickMissed`, why) and logged.
