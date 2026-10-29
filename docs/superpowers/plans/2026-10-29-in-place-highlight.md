# In-place Highlighting (Selections) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When Voisynk reads a selection, the spoken word is highlighted on the original text in the app it came from, while the panel shrinks to a bar of controls; when that can't work, the panel shows as today.

**Architecture:**
- **The macOS helper** gets a long-running command, `voisynk-mac highlight`, one per reading. It reads lines of JSON (the copied text, then each word and sentence), finds the words in the front app with the probe's three ways (plain ranges, text markers by index, static text), draws the spoken word on a see-through layer, follows it every 100 ms, and writes back placed / notPlaced / onScreen / offScreen / lost.
- **Its pure logic** lives in `VoisynkMacCore`, unit-tested: the probe's word matching (now forgiving), finding the selection in static text, a range shifted onto its word, line bands, the windows above the app's, the on-screen rule, the message lines, and mapping Core's ranges onto the app's text. The probe imports it from there.
- **The desktop app** (Rust) starts a session with each selection reading (`highlight.rs`), passes the panel's words to it, its answers to the panel as `highlight-state`, and ends it with the reading. The panel (React) shows a bar or the full panel from those answers (`mode.ts`), and Settings gets a "Highlight in the app" section.

**Tech Stack:**
- Swift 6 (tools 6.0, macOS 15.2), AppKit, ApplicationServices (Accessibility), XCTest.
- Rust 1.99 (Tauri 2.12), serde.
- TypeScript 7 (strict), React 19, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-10-29-in-place-highlight-design.md`. Findings it's built on: `experiments/in-place-highlight/FINDINGS.md`.

**Commits:** use the messages given. Do **not** add a `Co-Authored-By` trailer or any other attribution.

**Every code block was run in a prototype:**
- Each task's commit was built from this plan's text on a fresh copy of `main`, and its files came out identical to the prototype's commit for that task.
- Every suite that exists at that point passes, with no compiler warnings except where a step says so.
- Edits are exact "Replace … With …" pairs. Each `Replace` text appears exactly once in its file at the moment you apply it; apply a file's edits in the order given.
- The helper session was run against the app in front: it answered notPlaced with each way's reason when nothing was selected, and exited when its input closed.

**npm safety:** install with `--offline`. Never interrupt a running `npm install` or `npm ci`, because npm rolls back by deleting `node_modules`.

---

## What changed while executing (2026-10-29)

Task 0 and the first two tasks ran as subagents; the permission check then refused further subagent starts, so, as agreed with the user, Tasks 3–12 were applied in the main session straight from this plan's text, and each commit was compared with the prototype's commit for that task: all twelve came out identical. A review agent read each layer once it was done, and their findings were fixed in four commits:

| After | Commit | What changed, and why |
| --- | --- | --- |
| 6 (pure logic) | `3149a63` | An ignored character the copy has too is matched (text copied from the web keeps U+200B); a range running past the end of the text is still shifted (Mail's last word); `findSelection` skips what only apps' text has, so static text finds a selection past U+200B; the pick-up skips 20 words, not 19; a floating window is found, and only windows in its layer cover it; a colour must be ASCII hex; an error quotes only the first 80 characters of a line. Swift 86 → 92. |
| 7 (the session) | `49b5d44` | A hung app, or a matched word that loses its rectangle (a re-rendered page), is lost after 2 s (`LossWatch`); lines are followed once per run-loop turn and not after the input closes; 0×0 rectangles are neither drawn nor used; words and bands are cut to the app's window (`clipped`); the switches are tried when there's no focused element, and the reason says what each did; SIGPIPE is ignored and SIGTERM/SIGINT clear up; the layer is made on the first drawing and again when the screens change; the session's own windows don't count as covering; Voisynk in front is notPlaced. Swift 92 → 97. |
| 10 (Rust) | `4f8398d` | A selection reading ends the last highlight and waits up to 2 s for its helper to exit before reading, so the old helper's switch can't go off under the new one; each session has an id carried by "read", `highlight_word` and "highlight-state"; lines go through a writer thread; a session ended while it started is ended, not orphaned; opening the screen picker and turning the setting off end the highlight and tell the panel; a native close ends it; `fit_panel` replaces the panel's `setSize` and keeps it on its screen; a colour that isn't #rrggbb falls back to the default; the helper tests take turns (on macOS another test's helper could inherit a pipe). Rust 87 → 91. |
| 12 (the panel) | `2de5193` | A notice, a helper error and closing settle the panel full; one tree keeps the reading view mounted between the bar and the full panel; the bar drags from anywhere but its controls (`data-tauri-drag-region="deep"`); the panel uses the session id; the hold timer fires at its own time; the colour is saved once it rests for 150 ms; the bar's voice menu is capped so its buttons stay. |
| 13 (the check on the Mac) | (this commit) | The bar keeps previous and next sentence; opening the full panel from the bar pins it there, and a "Back to the bar" button (▁) in its header shrinks it again while the words are placed (`mode.ts`: `pinned`, `canShrink`, `shrink`, `settle`); a panel placed in a bottom corner or above the text keeps its bottom edge as it resizes, so the bar stays at the bottom (`placement::grows_up`, `resized`). Desktop 60 → 63, Rust 91 → 93. |
| 13 (the check on the Mac) | (this commit) | The app's selection is taken away once the words are placed (`deselect`, asked back; `placed` carries `deselected`, the log says "selection removed" or "kept"); ⌥-click on a word in the app reads from there (`ClickWatch`, an event tap on its own thread; `isSeekClick`, `wordAt`, `windowOwner`; a `clicked` state; `Reading.readFrom` shared with the panel's own clicks). Swift 97 → 105, Rust 93 (two tests extended), desktop 63 → 64. |
| 13 (the check on the Mac) | (this commit) | Neither worked on the Mac: Chrome and VS Code accept a new selection through Accessibility and ignore it, and the Dock's screen-wide window (layer 20) counted as covering every ⌥-click. The selection is now taken away with ← (editable text) or a click at its start (not in a link or control) when Accessibility doesn't take (`Deselect.swift`); `landsOnApp` replaces `windowOwner` and leaves the Dock's layer out; `placed` carries `selection` (how it went) instead of `deselected`, and an ⌥-click left to the app is said (`clickMissed`) and logged. Swift 105 → 108. |
| 13 (the check on the Mac) | (this commit) | An ⌥-click after the reading ended played the last piece from its start while the highlight stayed on the clicked word: in WebKit, a seek on an `<audio>` that has played to its end (and sat ended for a while) can leave `currentTime` at the target while the sound plays from the start. Seen once in a WKWebView test with the engine's audio, not every time; Core and the engine were right. `createHtmlAudio`'s `seek` now sets the source again when the element has ended, then the time (where it starts once loaded). Browser 17 → 19. |
| 13 (the check on the Mac) | (this commit) | The full panel showed while a reading in the app loaded, then shrank to the bar. A highlight reading now starts as the bar (`start(inApp)`; any other reading starts settled, full), shown at the bar's last height (`fit_panel` keeps it, `show_panel` uses it), with loading on play; it can be shrunk back while the words are being placed. The bar's ▤ and the header's ▁ are now arrows pointing out and in. Desktop 64 → 66. |
| 13 (the check on the Mac) | (this commit) | The user wanted to shrink and open the panel in any reading, not only one highlighted in the app. The full panel always has the shrink button (`canShrink` is gone); `shrink` always gives the bar and lets a reading in the app follow its word again. |

Final counts: Swift 97, the probe 20, Rust 91, desktop 60; Core 339 and browser 17 unchanged.

Left as they are, by decision: a pick-up may land inside an app's word (requiring word starts would break texts an app runs together); lines mixing kinds are accepted (the app writes every line); `collectStaticTexts` checks its time between elements only (each call has the 1 s messaging timeout); the slot-and-id logic in `lib.rs` has no unit tests of its own (it needs the app; the session's end is tested in `highlight.rs`, the rest is the check on the Mac).

---

## File map

| File | Task | Responsibility |
| --- | --- | --- |
| `adapters/macos/Sources/VoisynkMacCore/Words.swift`, `StaticText.swift`, `Placement.swift` (+ tests) | 1 | moved from the probe: word matching, finding the selection in static text, coordinates, `placesWords` |
| `Words.swift` (+ `WordsTests.swift`) | 2 | the match ignores NUL, U+200B, U+FFFC in the app's text and picks up after a difference |
| `Words.swift`, `StaticText.swift` (+ tests) | 3 | `shiftedRange` (Mail's off-by-one), `collectStaticTexts` (with a time limit) |
| `Placement.swift` (+ `PlacementTests.swift`) | 4 | `lineBands`, `WindowInfo`, `windowsAbove`, `isOnScreen` |
| `HighlightMessage.swift` (+ tests) | 5 | the session's input and output lines |
| `Words.swift` (+ `WordsTests.swift`) | 6 | `appRanges`: Core's word or sentence on the app's text |
| `adapters/macos/Sources/voisynk-mac/VoisynkMac.swift` (was `main.swift`), `Accessibility.swift`, `Locate.swift`, `Layer.swift`, `Session.swift` | 7 | `voisynk-mac highlight` |
| `apps/desktop/src-tauri/src/settings.rs` | 8 | the highlight settings |
| `apps/desktop/src-tauri/src/highlight.rs` | 9 | running a session, its lines, its answers |
| `apps/desktop/src-tauri/src/lib.rs`, `build.rs`, `capabilities/panel.json` | 10 | a selection reading starts a session; `highlight_word`, `highlight_end` |
| `apps/desktop/src/tauri.ts`, `panel/mode.ts` (+ test), `reading/logbook.ts` (+ test) | 11 | the types, bar or panel, the log line |
| `apps/desktop/src/panel/Panel.tsx`, `reading/ReadingView.tsx`, `settings/SettingsWindow.tsx`, `app.css` | 12 | the bar, sending words, the Settings section |
| `TECHNICAL_DECISION.md` | 13 | §25, after the check on the Mac |

Test counts: Swift (`adapters/macos`) 16 → 49 (Task 1) → 58 → 65 → 75 → 81 → 86 (Task 6); the probe 53 → 20 (Task 1: 33 tests move to the helper); Rust 79 → 80 (Task 8) → 87 (Task 9); desktop 51 → 60 (Task 11). Core 339 and browser 17 don't change.

---

### Task 0: Worktree and baseline

No commit.

- [ ] **Step 1: Create the worktree and install**

From `/Users/usmansalami/projects/voisynk`:

```bash
git worktree add .worktrees/highlight -b feature/in-place-highlight main
cd .worktrees/highlight
npm ci --offline
npm test 2>&1 | grep "Tests  "
npm run typecheck
(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)
(cd experiments/in-place-highlight && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep 'test result: ok. [1-9]')
```

Expected: `Tests  339 passed (339)` (Core), `Tests  17 passed (17)` (browser), `Tests  51 passed (51)` (desktop); the typecheck exits 0; `Executed 16 tests, with 0 failures` (the helper) and `Executed 53 tests, with 0 failures` (the probe); `test result: ok. 79 passed`. All later paths are relative to the worktree root.

If `cargo` isn't found, run `export PATH="$HOME/.cargo/bin:$PATH"` first, and keep it in every shell that runs `cargo`.

---

### Task 1: The probe's shared logic moves into VoisynkMacCore

The helper needs the probe's word matching, its static-text search and its coordinates. They move, with their tests, into `VoisynkMacCore`; the probe imports them from there. No behaviour changes: the same 69 tests pass, 49 in the helper and 20 in the probe.

**Files:**
- Move: `experiments/in-place-highlight/Sources/ProbeCore/{Words,StaticText}.swift` → `adapters/macos/Sources/VoisynkMacCore/`
- Move: `experiments/in-place-highlight/Tests/ProbeCoreTests/{Words,StaticText}Tests.swift` → `adapters/macos/Tests/VoisynkMacCoreTests/`; `PlacesWordsTests.swift` → `adapters/macos/Tests/VoisynkMacCoreTests/PlacementTests.swift`
- Create: `adapters/macos/Sources/VoisynkMacCore/Placement.swift`
- Modify: the probe's `Measure.swift`, `Report.swift`, `Accessibility.swift`, `OCRCommand.swift`, `MeasureTests.swift`, `ReportTests.swift`

- [ ] **Step 1: Move the files**

```bash
E=experiments/in-place-highlight
M=adapters/macos
git mv $E/Sources/ProbeCore/Words.swift $M/Sources/VoisynkMacCore/Words.swift
git mv $E/Sources/ProbeCore/StaticText.swift $M/Sources/VoisynkMacCore/StaticText.swift
git mv $E/Tests/ProbeCoreTests/WordsTests.swift $M/Tests/VoisynkMacCoreTests/WordsTests.swift
git mv $E/Tests/ProbeCoreTests/StaticTextTests.swift $M/Tests/VoisynkMacCoreTests/StaticTextTests.swift
git mv $E/Tests/ProbeCoreTests/PlacesWordsTests.swift $M/Tests/VoisynkMacCoreTests/PlacementTests.swift
```

- [ ] **Step 2: Move the coordinates and `placesWords` into `Placement.swift`**

Create `adapters/macos/Sources/VoisynkMacCore/Placement.swift`:

```swift
import CoreGraphics

// Where words are on screen: the coordinate spaces, and whether a way put the words in place.

/// A `Bounds` as a `CGRect`, in the same space.
public func cgRect(_ bounds: Bounds) -> CGRect {
    CGRect(x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height)
}

/// A rectangle from Accessibility's space (top-left origin at the main screen's top-left) in AppKit's global
/// space (bottom-left origin at the main screen's bottom-left).
public func appKitRect(_ bounds: Bounds, mainScreenHeight: Double) -> CGRect {
    CGRect(x: bounds.x, y: mainScreenHeight - bounds.y - bounds.height, width: bounds.width, height: bounds.height)
}

/// An AppKit global rectangle in the coordinates of a window that covers `screenFrame` exactly.
public func localRect(_ rect: CGRect, in screenFrame: CGRect) -> CGRect {
    rect.offsetBy(dx: -screenFrame.minX, dy: -screenFrame.minY)
}

/// Whether a way puts the words in place: at least half of them have a rectangle above 0×0 that isn't on other text
/// (`rangeTextMismatches` of them are). Chromium can give the right text with every rectangle 0×0, or one rectangle
/// for every word.
public func placesWords(_ rects: [Bounds?], rangeTextMismatches: Int?) -> Bool {
    let real = rects.filter { rect in rect.map { $0.width > 0 && $0.height > 0 } ?? false }.count
    return real > 0 && 2 * (real - (rangeTextMismatches ?? 0)) >= rects.count
}
```

In `experiments/in-place-highlight/Sources/ProbeCore/Measure.swift` (the same functions leave it):

1. Replace:

```swift
}

func cgRect(_ bounds: Bounds) -> CGRect {
    CGRect(x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height)
}

/// A rectangle from Accessibility's space (top-left origin at the main screen's top-left) in AppKit's global
/// space (bottom-left origin at the main screen's bottom-left).
public func appKitRect(_ bounds: Bounds, mainScreenHeight: Double) -> CGRect {
    CGRect(x: bounds.x, y: mainScreenHeight - bounds.y - bounds.height, width: bounds.width, height: bounds.height)
}

/// An AppKit global rectangle in the coordinates of a window that covers `screenFrame` exactly.
public func localRect(_ rect: CGRect, in screenFrame: CGRect) -> CGRect {
    rect.offsetBy(dx: -screenFrame.minX, dy: -screenFrame.minY)
}

/// An AppKit screen frame in Accessibility's space, for the rectangle checks.
public func accessibilityBounds(of frame: CGRect, mainScreenHeight: Double) -> Bounds {
```

   With:

```swift
}

/// An AppKit screen frame in Accessibility's space, for the rectangle checks.
public func accessibilityBounds(of frame: CGRect, mainScreenHeight: Double) -> Bounds {
```

2. Replace:

```swift
                         totalMs: sorted.reduce(0, +))
}

/// Whether a way puts the words in place: at least half of them have a rectangle above 0×0 that isn't on other text
/// (`rangeTextMismatches` of them are). Chromium can give the right text with every rectangle 0×0, or one rectangle
/// for every word.
public func placesWords(_ rects: [Bounds?], rangeTextMismatches: Int?) -> Bool {
    let real = rects.filter { rect in rect.map { $0.width > 0 && $0.height > 0 } ?? false }.count
    return real > 0 && 2 * (real - (rangeTextMismatches ?? 0)) >= rects.count
}
```

   With:

```swift
                         totalMs: sorted.reduce(0, +))
}
```

- [ ] **Step 3: Move the tests**

In `adapters/macos/Tests/VoisynkMacCoreTests/WordsTests.swift`:

1. Replace:

```swift
import XCTest
@testable import ProbeCore

final class WordsTests: XCTestCase {
```

   With:

```swift
import XCTest
@testable import VoisynkMacCore

final class WordsTests: XCTestCase {
```

In `adapters/macos/Tests/VoisynkMacCoreTests/StaticTextTests.swift`:

1. Replace:

```swift
import XCTest
@testable import ProbeCore

final class StaticTextTests: XCTestCase {
```

   With:

```swift
import XCTest
@testable import VoisynkMacCore

final class StaticTextTests: XCTestCase {
```

In `adapters/macos/Tests/VoisynkMacCoreTests/PlacementTests.swift` (it also takes the three coordinate tests):

1. Replace:

```swift
import VoisynkMacCore
import XCTest
@testable import ProbeCore

final class PlacesWordsTests: XCTestCase {
```

   With:

```swift
import CoreGraphics
import XCTest
@testable import VoisynkMacCore

final class PlacesWordsTests: XCTestCase {
```

2. Replace:

```swift
    }
}
```

   With:

```swift
    }
}

final class CoordinatesTests: XCTestCase {
    func testFlipsToAppKitWithTheMainScreensHeight() {
        let flipped = appKitRect(Bounds(x: 100, y: 50, width: 40, height: 20), mainScreenHeight: 1080)
        XCTAssertEqual(flipped, CGRect(x: 100, y: 1010, width: 40, height: 20))
    }

    func testPlacesARectInAScreenAboveTheMain() {
        // Main 1920 × 1080; a 1512 × 982 screen above it. A word 100 pt below that screen's top.
        let above = CGRect(x: 0, y: 1080, width: 1512, height: 982)
        let word = Bounds(x: 10, y: -882, width: 40, height: 20)
        let local = localRect(appKitRect(word, mainScreenHeight: 1080), in: above)
        XCTAssertEqual(local, CGRect(x: 10, y: 862, width: 40, height: 20))  // 982 − 100 − 20
    }

    func testPlacesARectInAScreenLeftOfTheMain() {
        let left = CGRect(x: -1512, y: 0, width: 1512, height: 982)
        let word = Bounds(x: -1500, y: 1080 - 982 + 30, width: 40, height: 20)  // 30 pt below that screen's top
        let local = localRect(appKitRect(word, mainScreenHeight: 1080), in: left)
        XCTAssertEqual(local, CGRect(x: 12, y: 932, width: 40, height: 20))  // 982 − 30 − 20
    }
}
```

In `experiments/in-place-highlight/Tests/ProbeCoreTests/MeasureTests.swift`:

1. Replace:

```swift

final class CoordinatesTests: XCTestCase {
    func testFlipsToAppKitWithTheMainScreensHeight() {
        let flipped = appKitRect(Bounds(x: 100, y: 50, width: 40, height: 20), mainScreenHeight: 1080)
        XCTAssertEqual(flipped, CGRect(x: 100, y: 1010, width: 40, height: 20))
    }

    func testPlacesARectInAScreenAboveTheMain() {
        // Main 1920 × 1080; a 1512 × 982 screen above it. A word 100 pt below that screen's top.
        let above = CGRect(x: 0, y: 1080, width: 1512, height: 982)
        let word = Bounds(x: 10, y: -882, width: 40, height: 20)
        let local = localRect(appKitRect(word, mainScreenHeight: 1080), in: above)
        XCTAssertEqual(local, CGRect(x: 10, y: 862, width: 40, height: 20))  // 982 − 100 − 20
    }

    func testPlacesARectInAScreenLeftOfTheMain() {
        let left = CGRect(x: -1512, y: 0, width: 1512, height: 982)
        let word = Bounds(x: -1500, y: 1080 - 982 + 30, width: 40, height: 20)  // 30 pt below that screen's top
        let local = localRect(appKitRect(word, mainScreenHeight: 1080), in: left)
        XCTAssertEqual(local, CGRect(x: 12, y: 932, width: 40, height: 20))  // 982 − 30 − 20
    }

    func testTurnsAScreenFrameIntoAccessibilitysSpace() {
        XCTAssertEqual(accessibilityBounds(of: CGRect(x: 0, y: 1080, width: 1512, height: 982), mainScreenHeight: 1080),
```

   With:

```swift

final class CoordinatesTests: XCTestCase {
    func testTurnsAScreenFrameIntoAccessibilitysSpace() {
        XCTAssertEqual(accessibilityBounds(of: CGRect(x: 0, y: 1080, width: 1512, height: 982), mainScreenHeight: 1080),
```

- [ ] **Step 4: The probe takes them from VoisynkMacCore**

`TextRange` is now another module's, and an SDK type has the same name, so the probe names it `VoisynkMacCore.TextRange`.

In `experiments/in-place-highlight/Sources/probe/Accessibility.swift`:

1. Replace:

```swift
    /// Whether this way put the words in place: real rectangles, on their own text.
    var placesWords: Bool {
        ProbeCore.placesWords(report.words.map(\.rect), rangeTextMismatches: report.rangeTextMismatches)
    }
}

/// Fill in a way's words, text match, checks and timing from each word's rectangle.
func finish(_ report: inout WayReport, words: [Word], match: TextMatch, ranges: [ProbeCore.TextRange?], rects: [Bounds?],
            times: [Double], screens: [Bounds], window: Bounds?) {
    report.textMatch = match
```

   With:

```swift
    /// Whether this way put the words in place: real rectangles, on their own text.
    var placesWords: Bool {
        VoisynkMacCore.placesWords(report.words.map(\.rect), rangeTextMismatches: report.rangeTextMismatches)
    }
}

/// Fill in a way's words, text match, checks and timing from each word's rectangle.
func finish(_ report: inout WayReport, words: [Word], match: TextMatch, ranges: [VoisynkMacCore.TextRange?], rects: [Bounds?],
            times: [Double], screens: [Bounds], window: Bounds?) {
    report.textMatch = match
```

2. Replace:

```swift
    }

    let words = ProbeCore.words(in: text)
    let (match, ranges) = matchWords(copied: text, app: appText)
    let absolute = ranges.map { range in
```

   With:

```swift
    }

    let words = VoisynkMacCore.words(in: text)
    let (match, ranges) = matchWords(copied: text, app: appText)
    let absolute = ranges.map { range in
```

3. Replace:

```swift
    report.textFrom = "AXStringForTextMarkerRange"

    let words = ProbeCore.words(in: text)
    let (match, ranges) = matchWords(copied: text, app: appText)
    let start = AXTextMarkerRangeCopyStartMarker(selection)
```

   With:

```swift
    report.textFrom = "AXStringForTextMarkerRange"

    let words = VoisynkMacCore.words(in: text)
    let (match, ranges) = matchWords(copied: text, app: appText)
    let start = AXTextMarkerRangeCopyStartMarker(selection)
```

4. Replace:

```swift
    let appText = String(decoding: joined[found.start..<(found.start + found.length)], as: UTF16.self)

    let words = ProbeCore.words(in: text)
    let (match, ranges) = matchWords(copied: text, app: appText)
    // Each word's parts, one for each static text it's in (a word can run across an inline element's edge).
    let parts = ranges.map { range in
        range.map { pieces(of: ProbeCore.TextRange(start: found.start + $0.start, length: $0.length), lengths: lengths) }
    }
    func parameter(_ range: ProbeCore.TextRange) -> AXValue? {
        var range = CFRange(location: range.start, length: range.length)
        return AXValueCreate(.cfRange, &range)
```

   With:

```swift
    let appText = String(decoding: joined[found.start..<(found.start + found.length)], as: UTF16.self)

    let words = VoisynkMacCore.words(in: text)
    let (match, ranges) = matchWords(copied: text, app: appText)
    // Each word's parts, one for each static text it's in (a word can run across an inline element's edge).
    let parts = ranges.map { range in
        range.map { pieces(of: VoisynkMacCore.TextRange(start: found.start + $0.start, length: $0.length), lengths: lengths) }
    }
    func parameter(_ range: VoisynkMacCore.TextRange) -> AXValue? {
        var range = CFRange(location: range.start, length: range.length)
        return AXValueCreate(.cfRange, &range)
```

In `experiments/in-place-highlight/Sources/probe/OCRCommand.swift`:

1. Replace:

```swift
        let base = text.utf16.count
        let line = candidate.string
        for word in ProbeCore.words(in: line) {
            let utf16 = line.utf16
            let lower = utf16.index(utf16.startIndex, offsetBy: word.range.start)
```

   With:

```swift
        let base = text.utf16.count
        let line = candidate.string
        for word in VoisynkMacCore.words(in: line) {
            let utf16 = line.utf16
            let lower = utf16.index(utf16.startIndex, offsetBy: word.range.start)
```

2. Replace:

```swift
                       width: $0.width * area.width, height: $0.height * area.height)
            }
            let range = ProbeCore.TextRange(start: base + word.range.start, length: word.range.length)
            entries.append(WordEntry(text: word.text, copiedRange: range, appRange: nil, rect: rect))
        }
```

   With:

```swift
                       width: $0.width * area.width, height: $0.height * area.height)
            }
            let range = VoisynkMacCore.TextRange(start: base + word.range.start, length: word.range.length)
            entries.append(WordEntry(text: word.text, copiedRange: range, appRange: nil, rect: rect))
        }
```

In `experiments/in-place-highlight/Sources/ProbeCore/Report.swift`:

1. Replace:

```swift
    public var text: String
    /// Where the word is in the report's `text`.
    public var copiedRange: TextRange
    /// Where it is in the app's text (Accessibility's offsets); nil when it didn't match.
    public var appRange: TextRange?
    public var rect: Bounds?

    public init(text: String, copiedRange: TextRange, appRange: TextRange?, rect: Bounds?) {
        self.text = text
        self.copiedRange = copiedRange
```

   With:

```swift
    public var text: String
    /// Where the word is in the report's `text`.
    public var copiedRange: VoisynkMacCore.TextRange
    /// Where it is in the app's text (Accessibility's offsets); nil when it didn't match.
    public var appRange: VoisynkMacCore.TextRange?
    public var rect: Bounds?

    public init(text: String, copiedRange: VoisynkMacCore.TextRange, appRange: VoisynkMacCore.TextRange?, rect: Bounds?) {
        self.text = text
        self.copiedRange = copiedRange
```

In `experiments/in-place-highlight/Tests/ProbeCoreTests/ReportTests.swift`:

1. Replace:

```swift
        var way = WayReport(name: "plain ranges", result: "works")
        way.textMatch = TextMatch(kind: "exact")
        way.words = [WordEntry(text: "Hi", copiedRange: TextRange(start: 0, length: 2),
                               appRange: TextRange(start: 10, length: 2), rect: Bounds(x: 1, y: 2, width: 3, height: 4))]
        let report = ProbeReport(
            kind: "words", date: "2026-10-28 14:05:06",
```

   With:

```swift
        var way = WayReport(name: "plain ranges", result: "works")
        way.textMatch = TextMatch(kind: "exact")
        way.words = [WordEntry(text: "Hi", copiedRange: VoisynkMacCore.TextRange(start: 0, length: 2),
                               appRange: VoisynkMacCore.TextRange(start: 10, length: 2), rect: Bounds(x: 1, y: 2, width: 3, height: 4))]
        let report = ProbeReport(
            kind: "words", date: "2026-10-28 14:05:06",
```

- [ ] **Step 5: Run both suites**

```bash
(cd adapters/macos && swift test 2>&1 | grep -E "error:|warning:|Executed .* tests" | tail -1)
(cd experiments/in-place-highlight && swift build 2>&1 | grep -E "error:|warning:" ; swift test 2>&1 | grep -E "Executed .* tests" | tail -1)
```

Expected: `Executed 49 tests, with 0 failures` (the helper); no build output, then `Executed 20 tests, with 0 failures` (the probe).

- [ ] **Step 6: Commit**

```bash
git add -A adapters/macos experiments/in-place-highlight
git commit -m "refactor(macos): the probe's word matching, static text and placement move into VoisynkMacCore"
```

---

### Task 2: A forgiving match

The probe's match stopped at the first difference, which turned Obsidian, Slack, iTerm2 and Mail's compose window into "partly". Now it skips the characters only an app's text has (NUL, U+200B, U+FFFC) and, at a difference, picks up again at the next two copied words it finds in the next 200 units of the app's text, skipping up to 20 words of the copy. It still reports the first difference.

**Files:**
- Modify: `adapters/macos/Sources/VoisynkMacCore/Words.swift`
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/WordsTests.swift`

- [ ] **Step 1: Write the failing tests**

Three tests change (the word after a difference now matches) and nine are new.

In `adapters/macos/Tests/VoisynkMacCoreTests/WordsTests.swift`:

1. Replace:

```swift
    }

    func testADifferenceStopsTheMatchAndIsReportedWithContext() {
        let match = matchWords(copied: "read the docs now", app: "read the dogs now")
        XCTAssertEqual(match.match, TextMatch(kind: "different", offset: 11, copied: "read the do|cs now", app: "read the do|gs now"))
        XCTAssertEqual(match.ranges, [TextRange(start: 0, length: 4), TextRange(start: 5, length: 3), nil, nil])
    }

```

   With:

```swift
    }

    func testADifferenceIsReportedWithContextAndTheMatchPicksUpAfterIt() {
        let match = matchWords(copied: "read the docs now", app: "read the dogs now")
        XCTAssertEqual(match.match, TextMatch(kind: "different", offset: 11, copied: "read the do|cs now", app: "read the do|gs now"))
        XCTAssertEqual(match.ranges, [TextRange(start: 0, length: 4), TextRange(start: 5, length: 3), nil, TextRange(start: 14, length: 3)])
    }

```

2. Replace:

```swift
        XCTAssertEqual(match.match.kind, "different")
        XCTAssertEqual(match.match.offset, 3)
        XCTAssertEqual(match.ranges, [nil, nil])
    }

```

   With:

```swift
        XCTAssertEqual(match.match.kind, "different")
        XCTAssertEqual(match.match.offset, 3)
        XCTAssertEqual(match.ranges, [nil, TextRange(start: 6, length: 2)])
    }

```

3. Replace:

```swift
        let match = matchWords(copied: "a👋 b", app: "a👍 b")
        XCTAssertEqual(match.match, TextMatch(kind: "different", offset: 1, copied: "a|👋 b", app: "a|👍 b"))
        XCTAssertEqual(match.ranges, [nil, nil])
    }

```

   With:

```swift
        let match = matchWords(copied: "a👋 b", app: "a👍 b")
        XCTAssertEqual(match.match, TextMatch(kind: "different", offset: 1, copied: "a|👋 b", app: "a|👍 b"))
        XCTAssertEqual(match.ranges, [nil, TextRange(start: 4, length: 1)])
    }

```

4. Replace:

```swift
        XCTAssertEqual(matchWords(copied: "  ", app: "").match, TextMatch(kind: "whitespace only"))
    }
}
```

   With:

```swift
        XCTAssertEqual(matchWords(copied: "  ", app: "").match, TextMatch(kind: "whitespace only"))
    }

    // MARK: Forgiving

    /// Where `word` first starts in `text`, in UTF-16 units.
    private func offset(of word: String, in text: String) -> Int {
        text.utf16.count - text.components(separatedBy: word).dropFirst().joined(separator: word).utf16.count - word.utf16.count
    }

    func testIgnoresTheNulsAnAppPutsForTabCells() {
        // iTerm2: a tab is a run of NULs and the tab itself.
        let app = "{deb_pref}\n\u{0}\u{0}\u{0}\u{0}\u{0}\u{0}\u{0}\tPackage: *"
        let match = matchWords(copied: "{deb_pref}\n\tPackage: *", app: app)
        XCTAssertEqual(match.match.kind, "whitespace only")
        XCTAssertEqual(match.ranges, [TextRange(start: 0, length: 10), TextRange(start: offset(of: "Package:", in: app), length: 8),
                                      TextRange(start: offset(of: "*", in: app), length: 1)])
    }

    func testIgnoresZeroWidthSpacesAndObjectReplacementCharacters() {
        // Chrome and Obsidian: zero-width spaces between blocks, U+FFFC for an embedded object.
        let space = matchWords(copied: "readiness.\n\nGet Started", app: "readiness.\n\u{200B}\nGet Started")
        XCTAssertFalse(space.ranges.contains(nil))
        let object = matchWords(copied: "in ChatGPT\n\nLearn how", app: "in ChatGPT\u{FFFC}Learn how")
        XCTAssertEqual(object.ranges.last, TextRange(start: 17, length: 3))
        XCTAssertFalse(object.ranges.contains(nil))
    }

    func testPicksUpAfterAWordTheAppDoesNotHave() {
        // Slack: the copy has "@channel", the app's text doesn't.
        let match = matchWords(copied: "@channel\nGood morning all.", app: "Good morning all.")
        XCTAssertEqual(match.match.kind, "different")
        XCTAssertEqual(match.match.offset, 0)
        XCTAssertEqual(match.ranges, [nil, TextRange(start: 0, length: 4), TextRange(start: 5, length: 7), TextRange(start: 13, length: 4)])
    }

    func testPicksUpAfterTextOnlyTheAppHas() {
        // Mail's compose window: list numbers in the app's text, not in the copy.
        let match = matchWords(copied: "Keychain Access opens", app: "1. Keychain Access opens")
        XCTAssertEqual(match.ranges, [TextRange(start: 3, length: 8), TextRange(start: 12, length: 6), TextRange(start: 19, length: 5)])
    }

    func testPicksUpAfterAnEmojiTheAppShowsAsAPicture() {
        // Slack: ":smile:" copied, nothing for it in the app's text.
        let match = matchWords(copied: "status call :smile:) and share", app: "status call ) and share")
        XCTAssertEqual(match.ranges, [TextRange(start: 0, length: 6), TextRange(start: 7, length: 4), nil,
                                      TextRange(start: 14, length: 3), TextRange(start: 18, length: 5)])
    }

    func testPicksUpAgainAfterASecondDifferenceAndReportsTheFirst() {
        let match = matchWords(copied: "@x one two :y: three four", app: "one two three four")
        XCTAssertEqual(match.match.offset, 0)
        XCTAssertEqual(match.ranges, [nil, TextRange(start: 0, length: 3), TextRange(start: 4, length: 3), nil,
                                      TextRange(start: 8, length: 5), TextRange(start: 14, length: 4)])
    }

    func testStopsWhenNothingAheadMatches() {
        let match = matchWords(copied: "one two three four", app: "one six seven eight")
        XCTAssertEqual(match.ranges, [TextRange(start: 0, length: 3), nil, nil, nil])
    }

    func testLooksOnlyTwoHundredUnitsAheadInTheApp() {
        let near = "start " + String(repeating: "x ", count: 50) + "tail end"
        XCTAssertEqual(matchWords(copied: "start tail end", app: near).ranges.last, TextRange(start: offset(of: "end", in: near), length: 3))
        let far = "start " + String(repeating: "x ", count: 150) + "tail end"
        XCTAssertEqual(matchWords(copied: "start tail end", app: far).ranges, [TextRange(start: 0, length: 5), nil, nil])
    }

    func testSkipsAtMostTwentyWordsOfTheCopy() {
        let skipped = (1...25).map { "w\($0)" }.joined(separator: " ")
        let match = matchWords(copied: "start \(skipped) tail end", app: "start tail end")
        XCTAssertEqual(match.ranges.first, TextRange(start: 0, length: 5))
        XCTAssertNil(match.ranges.last!)  // "tail" is 26 words past the difference
        let few = (1...5).map { "w\($0)" }.joined(separator: " ")
        XCTAssertEqual(matchWords(copied: "start \(few) tail end", app: "start tail end").ranges.last, TextRange(start: 11, length: 3))
    }
}
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)`

Expected: `Executed 58 tests, with 14 failures`.

- [ ] **Step 3: Make the match forgiving**

In `adapters/macos/Sources/VoisynkMacCore/Words.swift`:

1. Replace:

```swift
}

/// Find each word of `copied` in `app` by stepping through both texts together, skipping whitespace on either side.
/// A word's range is in `app`'s UTF-16 units; it's nil when its characters don't line up (from the first
/// difference on, every word is nil).
public func matchWords(copied: String, app: String) -> (match: TextMatch, ranges: [TextRange?]) {
    let left = Array(copied.utf16), right = Array(app.utf16)
    var appIndex = [Int?](repeating: nil, count: left.count)  // where each copied unit is in `app`
    var i = 0, j = 0
    var difference: (Int, Int)?
    while true {
        while i < left.count, isWhitespace(left[i]) { i += 1 }
        while j < right.count, isWhitespace(right[j]) { j += 1 }
        if i == left.count, j == right.count { break }
        if i == left.count || j == right.count || left[i] != right[j] {
            // Two characters that share a lead surrogate differ in the second half: start the difference at the
            // character, so its offset and context show it whole.
            if i < left.count, i > 0, UTF16.isTrailSurrogate(left[i]) {
                appIndex[i - 1] = nil
                i -= 1
                j -= 1
            }
            difference = (i, j)
            break
        }
        appIndex[i] = j
        i += 1
        j += 1
    }

    let ranges = words(in: copied).map { word -> TextRange? in
        let span = word.range.start..<(word.range.start + word.range.length)
        guard let first = appIndex[span.lowerBound], let last = appIndex[span.upperBound - 1],
```

   With:

```swift
}

/// How far ahead in the app's text a pick-up looks, in UTF-16 units.
let pickUpReach = 200
/// How many words of the copy a pick-up may skip.
let pickUpWords = 20

/// Find each word of `copied` in `app` by stepping through both texts together, skipping whitespace on either side,
/// and on the app's side the units an app's text can hold that a copy never has (`isIgnored`). A word's range is in
/// `app`'s UTF-16 units; it's nil when its characters don't line up.
///
/// At a difference the match picks up again: it looks for the next copied word, with the one after it, in the next
/// `pickUpReach` units of the app's text, skipping ahead in the copy a word at a time up to `pickUpWords` words. The
/// words passed over are nil; when nothing ahead lines up, every later word is. The match reports the first
/// difference.
public func matchWords(copied: String, app: String) -> (match: TextMatch, ranges: [TextRange?]) {
    let left = Array(copied.utf16), right = Array(app.utf16)
    let copiedWords = words(in: copied)
    var appIndex = [Int?](repeating: nil, count: left.count)  // where each copied unit is in `app`

    /// Step through both texts from (i, j) until the copy reaches `end`, noting where each copied unit is when
    /// `record`. True when they line up all the way; false with (i, j) where they part.
    func advance(_ i: inout Int, _ j: inout Int, to end: Int, record: Bool) -> Bool {
        while true {
            while i < end, isWhitespace(left[i]) { i += 1 }
            while j < right.count, isWhitespace(right[j]) || isIgnored(right[j]) { j += 1 }
            if i == end { return true }
            if j == right.count || left[i] != right[j] {
                // Two characters that share a lead surrogate differ in the second half: start the difference at the
                // character, so its offset and context show it whole.
                if record, i > 0, UTF16.isTrailSurrogate(left[i]) {
                    appIndex[i - 1] = nil
                    i -= 1
                    j -= 1
                }
                return false
            }
            if record { appIndex[i] = j }
            i += 1
            j += 1
        }
    }

    /// Where to carry on after a difference at copied unit `i` and app unit `j`, or nil when nothing ahead lines up.
    func pickUp(after i: Int, from j: Int) -> (Int, Int)? {
        // From the word starting at the difference, else the next one: a word the difference fell inside can't match.
        guard let first = copiedWords.firstIndex(where: { $0.range.start >= i }) else { return nil }
        for candidate in first..<min(copiedWords.count, first + pickUpWords) {
            let start = copiedWords[candidate].range.start
            let last = copiedWords[min(candidate + 1, copiedWords.count - 1)].range
            for place in j..<min(right.count, j + pickUpReach)
            where !isWhitespace(right[place]) && !isIgnored(right[place]) {
                var (ti, tj) = (start, place)
                if advance(&ti, &tj, to: last.start + last.length, record: false) { return (start, place) }
            }
        }
        return nil
    }

    var i = 0, j = 0
    var difference: (Int, Int)?
    while true {
        if advance(&i, &j, to: left.count, record: true) {
            // The copy is done: anything left in the app's text but whitespace is a difference.
            while j < right.count, isWhitespace(right[j]) || isIgnored(right[j]) { j += 1 }
            if j < right.count, difference == nil { difference = (i, j) }
            break
        }
        if difference == nil { difference = (i, j) }
        guard let (nextI, nextJ) = pickUp(after: i, from: j) else { break }
        (i, j) = (nextI, nextJ)
    }

    let ranges = copiedWords.map { word -> TextRange? in
        let span = word.range.start..<(word.range.start + word.range.length)
        guard let first = appIndex[span.lowerBound], let last = appIndex[span.upperBound - 1],
```

2. Replace:

```swift
}

/// Whether a UTF-16 unit is whitespace (a surrogate half never is).
func isWhitespace(_ unit: UInt16) -> Bool {
```

   With:

```swift
}

/// Whether a unit of an app's text is one a copy never has: NUL (iTerm2's tab cells), the zero-width space and the
/// object replacement character (Chrome, Obsidian and Slack put them between blocks and for embedded objects).
func isIgnored(_ unit: UInt16) -> Bool {
    unit == 0 || unit == 0x200B || unit == 0xFFFC
}

/// Whether a UTF-16 unit is whitespace (a surrogate half never is).
func isWhitespace(_ unit: UInt16) -> Bool {
```

- [ ] **Step 4: Run the tests, and build the probe**

```bash
(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)
(cd experiments/in-place-highlight && swift build 2>&1 | grep -E "error:|warning:")
```

Expected: `Executed 58 tests, with 0 failures`; no build output.

- [ ] **Step 5: Commit**

```bash
git add adapters/macos/Sources/VoisynkMacCore/Words.swift adapters/macos/Tests/VoisynkMacCoreTests/WordsTests.swift
git commit -m "feat(macos): word matching ignores what only apps' text has, and picks up after a difference"
```

---

### Task 3: A range shifted onto its word, and static text within a time limit

`shiftedRange` keeps a range whose text is its word, else tries it shifted by 1, 2 and 3 units either way (Mail put every range one character over after a tab). `collectStaticTexts` walks any tree, so its time limit is tested with a stand-in clock; the helper gives it the Accessibility tree and 1 s.

**Files:**
- Modify: `adapters/macos/Sources/VoisynkMacCore/Words.swift`, `StaticText.swift`
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/WordsTests.swift`, `StaticTextTests.swift`

- [ ] **Step 1: Write the failing tests**

In `adapters/macos/Tests/VoisynkMacCoreTests/WordsTests.swift`:

1. Replace:

```swift
        XCTAssertEqual(matchWords(copied: "start \(few) tail end", app: "start tail end").ranges.last, TextRange(start: 11, length: 3))
    }
}
```

   With:

```swift
        XCTAssertEqual(matchWords(copied: "start \(few) tail end", app: "start tail end").ranges.last, TextRange(start: 11, length: 3))
    }

    // MARK: Shifted ranges

    func testARangeOnItsWordStays() {
        let text = "Dear Salami,"
        XCTAssertEqual(shiftedRange(TextRange(start: 0, length: 4), word: "Dear", textAt: { slice(text, $0) }), TextRange(start: 0, length: 4))
    }

    func testARangeOneCharacterOverIsShiftedBack() {
        // Mail: after a leading tab every range sat one character to the right.
        let text = "\tDear Salami,"
        XCTAssertEqual(shiftedRange(TextRange(start: 2, length: 4), word: "Dear", textAt: { slice(text, $0) }), TextRange(start: 1, length: 4))
        XCTAssertEqual(shiftedRange(TextRange(start: 3, length: 7), word: "Salami,", textAt: { slice(text, $0) }), TextRange(start: 6, length: 7))
    }

    func testARangeMoreThanThreeOverIsDropped() {
        let text = "abcd word"
        XCTAssertNil(shiftedRange(TextRange(start: 0, length: 4), word: "word", textAt: { slice(text, $0) }))
    }

    func testARangeTheAppCantBeAskedAboutStays() {
        XCTAssertEqual(shiftedRange(TextRange(start: 5, length: 2), word: "hi", textAt: { _ in nil }), TextRange(start: 5, length: 2))
    }
}

/// `text`'s units in `range`, or nil when the range runs outside it (as an app answers).
private func slice(_ text: String, _ range: VoisynkMacCore.TextRange) -> String? {
    let units = Array(text.utf16)
    guard range.start >= 0, range.start + range.length <= units.count else { return nil }
    return String(decoding: units[range.start..<(range.start + range.length)], as: UTF16.self)
}
```

In `adapters/macos/Tests/VoisynkMacCoreTests/StaticTextTests.swift`:

1. Replace:

```swift
    }
}
```

   With:

```swift
    }
}

/// A tree for `collectStaticTexts`: each node's children, and the text of the static ones.
struct StandInTree {
    var children: [Int: [Int]]
    var texts: [Int: String]
}

final class CollectStaticTextsTests: XCTestCase {
    // 1 ─┬─ 2 "Hello "
    //    ├─ 3 ─┬─ 4 "big "
    //    │     └─ 5 "world"
    //    └─ 6 "!"
    let tree = StandInTree(children: [1: [2, 3, 6], 3: [4, 5]], texts: [2: "Hello ", 4: "big ", 5: "world", 6: "!"])

    func testCollectsTheStaticTextsInOrder() {
        let found = collectStaticTexts(from: 1, children: { self.tree.children[$0] ?? [] }, text: { self.tree.texts[$0] },
                                       timeUp: { false })
        XCTAssertEqual(found.texts.map(\.element), [2, 4, 5, 6])
        XCTAssertEqual(found.texts.map(\.text).joined(), "Hello big world!")
        XCTAssertEqual(found.visited, 6)
        XCTAssertFalse(found.stopped)
    }

    func testDoesNotLookInsideAStaticText() {
        let tree = StandInTree(children: [1: [2], 2: [3]], texts: [2: "outer", 3: "inner"])
        let found = collectStaticTexts(from: 1, children: { tree.children[$0] ?? [] }, text: { tree.texts[$0] }, timeUp: { false })
        XCTAssertEqual(found.texts.map(\.text), ["outer"])
    }

    func testStopsWhenTimeIsUpAndKeepsWhatItFound() {
        var looked = 0
        let found = collectStaticTexts(from: 1, children: { self.tree.children[$0] ?? [] }, text: { self.tree.texts[$0] },
                                       timeUp: {
                                           looked += 1
                                           return looked > 4  // a clock that runs out after four elements
                                       })
        XCTAssertEqual(found.texts.map(\.element), [2, 4])
        XCTAssertEqual(found.visited, 4)
        XCTAssertTrue(found.stopped)
    }
}
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `(cd adapters/macos && swift build --build-tests 2>&1 | grep -o "cannot find '[A-Za-z]*' in scope" | sort -u)`

Expected: the build fails:

```text
cannot find 'collectStaticTexts' in scope
cannot find 'shiftedRange' in scope
```

- [ ] **Step 3: Write the two functions**

In `adapters/macos/Sources/VoisynkMacCore/Words.swift`:

1. Replace:

```swift
}

/// Whether two texts are the same unit by unit once whitespace is left out: a word's range, asked back for its text.
public func sameText(_ a: String, _ b: String) -> Bool {
```

   With:

```swift
}

/// `range` when the app's text there is `word` (or the app can't say), else the first of the range shifted by 1, 2 or 3
/// units either way that is; nil when none is. Mail put every range one character over after a leading tab.
public func shiftedRange(_ range: TextRange, word: String, textAt: (TextRange) -> String?) -> TextRange? {
    guard let here = textAt(range) else { return range }  // a range the app can't be asked about is kept
    if sameText(here, word) { return range }
    for shift in [-1, 1, -2, 2, -3, 3] where range.start + shift >= 0 {
        let moved = TextRange(start: range.start + shift, length: range.length)
        if let there = textAt(moved), sameText(there, word) { return moved }
    }
    return nil
}

/// Whether two texts are the same unit by unit once whitespace is left out: a word's range, asked back for its text.
public func sameText(_ a: String, _ b: String) -> Bool {
```

In `adapters/macos/Sources/VoisynkMacCore/StaticText.swift`:

1. Replace:

```swift
    b.first { element in a.contains { same($0, element) } }
}
```

   With:

```swift
    b.first { element in a.contains { same($0, element) } }
}

/// A static text found by `collectStaticTexts`: the element and its text.
public struct FoundText<Element> {
    public var element: Element
    public var text: String
}

/// What `collectStaticTexts` found: the static texts in order, how many elements it looked at, and whether it stopped
/// because time was up.
public struct StaticTexts<Element> {
    public var texts: [FoundText<Element>]
    public var visited: Int
    public var stopped: Bool
}

/// The static texts under `root` in order (`text` gives a static text's text, nil for any other element), without
/// looking inside one. Before each element it asks `timeUp`, and stops once that says so, keeping what it found.
public func collectStaticTexts<Element>(from root: Element, children: (Element) -> [Element],
                                        text: (Element) -> String?, timeUp: () -> Bool) -> StaticTexts<Element> {
    var found = StaticTexts<Element>(texts: [], visited: 0, stopped: false)
    func look(_ element: Element) {
        guard !found.stopped else { return }
        if timeUp() {
            found.stopped = true
            return
        }
        found.visited += 1
        if let value = text(element) {
            found.texts.append(FoundText(element: element, text: value))
            return
        }
        children(element).forEach(look)
    }
    look(root)
    return found
}
```

- [ ] **Step 4: Run the tests**

Run: `(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)`

Expected: `Executed 65 tests, with 0 failures`.

- [ ] **Step 5: Commit**

```bash
git add adapters/macos/Sources/VoisynkMacCore adapters/macos/Tests/VoisynkMacCoreTests
git commit -m "feat(macos): shift a word's range onto its text, and collect static texts within a time limit"
```

---

### Task 4: Line bands, and whether the word can be seen

`lineBands` merges a sentence's word rectangles into one band per line, leaving a wrapped word's rectangle whole. `windowsAbove` finds the ordinary windows in front of the app's window (nil when that window isn't on screen); `isOnScreen` is the spec's off-screen rule.

**Files:**
- Modify: `adapters/macos/Sources/VoisynkMacCore/Placement.swift`
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/PlacementTests.swift`

- [ ] **Step 1: Write the failing tests**

In `adapters/macos/Tests/VoisynkMacCoreTests/PlacementTests.swift`:

1. Replace:

```swift
        XCTAssertEqual(local, CGRect(x: 12, y: 932, width: 40, height: 20))  // 982 − 30 − 20
    }
}
```

   With:

```swift
        XCTAssertEqual(local, CGRect(x: 12, y: 932, width: 40, height: 20))  // 982 − 30 − 20
    }
}

/// A word's rectangle, 16 pt tall unless said otherwise.
private func word(_ x: Double, _ y: Double, width: Double = 30, height: Double = 16) -> Bounds {
    Bounds(x: x, y: y, width: width, height: height)
}

final class LineBandsTests: XCTestCase {
    func testOneBandPerLine() {
        let words = [word(100, 50), word(140, 50), word(180, 51), word(100, 70), word(140, 70), word(100, 90)]
        XCTAssertEqual(lineBands(words), [
            Bounds(x: 100, y: 50, width: 110, height: 17),
            Bounds(x: 100, y: 70, width: 70, height: 16),
            Bounds(x: 100, y: 90, width: 30, height: 16),
        ])
    }

    func testAWordWrappedOntoTwoLinesIsLeftWhole() {
        // Its rectangle covers the end of one line and the start of the next.
        let wrapped = Bounds(x: 100, y: 50, width: 300, height: 36)
        let words = [word(100, 50), word(140, 50), wrapped, word(140, 70)]
        XCTAssertEqual(lineBands(words), [Bounds(x: 100, y: 50, width: 70, height: 16), wrapped, Bounds(x: 140, y: 70, width: 30, height: 16)])
    }

    func testNoWordsNoBands() {
        XCTAssertEqual(lineBands([]), [])
    }
}

final class WindowsAboveTests: XCTestCase {
    let app: Int32 = 10, voisynk: Int32 = 99, other: Int32 = 20
    let frame = Bounds(x: 0, y: 25, width: 800, height: 600)

    func testWindowsInFrontOfTheAppsWindow() {
        let dialog = Bounds(x: 100, y: 100, width: 300, height: 200)
        let windows = [
            WindowInfo(pid: 0, bounds: Bounds(x: 0, y: 0, width: 1440, height: 25), layer: 25, alpha: 1),  // the menu bar
            WindowInfo(pid: voisynk, bounds: Bounds(x: 500, y: 500, width: 420, height: 60), layer: 25, alpha: 1),
            WindowInfo(pid: voisynk, bounds: Bounds(x: 0, y: 0, width: 1440, height: 900), layer: 0, alpha: 1),
            WindowInfo(pid: other, bounds: Bounds(x: 0, y: 0, width: 1440, height: 900), layer: 0, alpha: 0),  // see-through
            WindowInfo(pid: other, bounds: dialog, layer: 0, alpha: 1),
            WindowInfo(pid: app, bounds: Bounds(x: 0.4, y: 25, width: 800, height: 600.5), layer: 0, alpha: 1),
            WindowInfo(pid: other, bounds: Bounds(x: 0, y: 0, width: 900, height: 700), layer: 0, alpha: 1),  // behind
        ]
        XCTAssertEqual(windowsAbove(windows, appPID: app, appWindow: frame, ownPID: voisynk), [dialog])
    }

    func testAnAppWindowNotOnScreenHasNone() {
        let windows = [WindowInfo(pid: other, bounds: frame, layer: 0, alpha: 1)]
        XCTAssertNil(windowsAbove(windows, appPID: app, appWindow: frame, ownPID: voisynk))
    }
}

final class OnScreenTests: XCTestCase {
    let screens = [Bounds(x: 0, y: 0, width: 1440, height: 900)]
    let window = Bounds(x: 0, y: 25, width: 800, height: 600)

    func testAWordInTheWindowOnAScreenWithNothingAboveIsOnScreen() {
        XCTAssertTrue(isOnScreen(word(100, 100), window: window, screens: screens, above: []))
    }

    func testAWordScrolledOutOfTheWindowIsNot() {
        XCTAssertFalse(isOnScreen(word(100, 700), window: window, screens: screens, above: []))
        XCTAssertTrue(isOnScreen(word(100, 620), window: window, screens: screens, above: []))  // partly inside
    }

    func testAWordOffEveryScreenIsNot() {
        XCTAssertFalse(isOnScreen(word(100, 950), window: nil, screens: screens, above: []))
    }

    func testAWordUnderAnotherWindowIsNot() {
        let over = Bounds(x: 50, y: 50, width: 200, height: 200)
        XCTAssertFalse(isOnScreen(word(100, 100), window: window, screens: screens, above: [over]))
        XCTAssertTrue(isOnScreen(word(400, 100), window: window, screens: screens, above: [over]))
    }

    func testNoAppWindowOnScreenMeansNot() {
        XCTAssertFalse(isOnScreen(word(100, 100), window: window, screens: screens, above: nil))
    }
}
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `(cd adapters/macos && swift build --build-tests 2>&1 | grep -o "cannot find '[A-Za-z]*' in scope" | sort -u)`

Expected: the build fails:

```text
cannot find 'WindowInfo' in scope
cannot find 'isOnScreen' in scope
cannot find 'lineBands' in scope
cannot find 'windowsAbove' in scope
```

- [ ] **Step 3: Write them**

In `adapters/macos/Sources/VoisynkMacCore/Placement.swift`:

1. Replace:

```swift
    return real > 0 && 2 * (real - (rangeTextMismatches ?? 0)) >= rects.count
}
```

   With:

```swift
    return real > 0 && 2 * (real - (rangeTextMismatches ?? 0)) >= rects.count
}

/// One band per line for a sentence's word rectangles, in reading order: rectangles overlapping by at least half
/// their height are on the same line, and a line's band spans them all. A rectangle taller than 1.5 times the median
/// (a word wrapped onto two lines, whose rectangle covers both) is kept as it is.
public func lineBands(_ rects: [Bounds]) -> [Bounds] {
    guard !rects.isEmpty else { return [] }
    let heights = rects.map(\.height).sorted()
    let median = heights[(heights.count - 1) / 2]
    var bands: [(rect: CGRect, merges: Bool)] = []
    for bounds in rects {
        let rect = cgRect(bounds)
        guard rect.height <= 1.5 * median else {
            bands.append((rect, false))
            continue
        }
        let line = bands.firstIndex { band in
            band.merges && min(band.rect.maxY, rect.maxY) - max(band.rect.minY, rect.minY) >= rect.height / 2
        }
        if let line {
            bands[line].rect = bands[line].rect.union(rect)
        } else {
            bands.append((rect, true))
        }
    }
    return bands.map { Bounds(x: $0.rect.minX, y: $0.rect.minY, width: $0.rect.width, height: $0.rect.height) }
}

/// An on-screen window, as `CGWindowListCopyWindowInfo` describes it.
public struct WindowInfo: Equatable {
    public var pid: Int32
    /// In Accessibility's space (top-left origin), like `kCGWindowBounds`.
    public var bounds: Bounds
    /// 0 for an app's ordinary windows; the menu bar, the Dock and floating panels are higher.
    public var layer: Int
    public var alpha: Double

    public init(pid: Int32, bounds: Bounds, layer: Int, alpha: Double) {
        self.pid = pid
        self.bounds = bounds
        self.layer = layer
        self.alpha = alpha
    }
}

/// The ordinary windows in front of the app's window, given the on-screen windows front to back: the app's window is
/// the first of its process within 1 pt of `appWindow` (its Accessibility frame). Voisynk's own windows (`ownPID`)
/// and see-through ones don't count. Nil when the app's window isn't on screen (another Space, minimised).
public func windowsAbove(_ windows: [WindowInfo], appPID: Int32, appWindow: Bounds, ownPID: Int32) -> [Bounds]? {
    func close(_ a: Bounds, _ b: Bounds) -> Bool {
        abs(a.x - b.x) <= 1 && abs(a.y - b.y) <= 1 && abs(a.width - b.width) <= 1 && abs(a.height - b.height) <= 1
    }
    var above: [Bounds] = []
    for window in windows where window.layer == 0 {
        if window.pid == appPID, close(window.bounds, appWindow) { return above }
        if window.alpha > 0, window.pid != ownPID { above.append(window.bounds) }
    }
    return nil
}

/// Whether the spoken word can be seen: some of it inside the app's window (when that's known), its middle on a
/// screen and under none of the windows `above` the app's. `above` is nil when the app's window isn't on screen.
public func isOnScreen(_ word: Bounds, window: Bounds?, screens: [Bounds], above: [Bounds]?) -> Bool {
    guard let above else { return false }
    let rect = cgRect(word)
    if let window, !rect.intersects(cgRect(window)) { return false }
    let middle = CGPoint(x: rect.midX, y: rect.midY)
    return screens.contains { cgRect($0).contains(middle) } && !above.contains { cgRect($0).contains(middle) }
}
```

- [ ] **Step 4: Run the tests**

Run: `(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)`

Expected: `Executed 75 tests, with 0 failures`.

- [ ] **Step 5: Commit**

```bash
git add adapters/macos/Sources/VoisynkMacCore/Placement.swift adapters/macos/Tests/VoisynkMacCoreTests/PlacementTests.swift
git commit -m "feat(macos): a sentence's line bands, and whether the spoken word can be seen"
```

---

### Task 5: The session's message lines

**Files:**
- Create: `adapters/macos/Sources/VoisynkMacCore/HighlightMessage.swift`
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/HighlightMessageTests.swift`

- [ ] **Step 1: Write the failing tests**

A line with a colour needs `##"…"##`: the colour's `"#` would end a `#"…"#` string.

Create `adapters/macos/Tests/VoisynkMacCoreTests/HighlightMessageTests.swift`:

```swift
import XCTest
@testable import VoisynkMacCore

final class HighlightMessageTests: XCTestCase {
    let fill = HighlightStyle(kind: .fill, color: "#ffe066", sentenceBand: true)

    func testReadsTheFirstLine() throws {
        let line = ##"{"style":{"color":"#ffe066","kind":"fill","sentenceBand":true},"text":"Hello world"}"##
        XCTAssertEqual(try parseInput(line), .start(text: "Hello world", style: fill))
    }

    func testReadsAWordLine() throws {
        XCTAssertEqual(try parseInput(#"{"sentence":{"end":11,"start":0},"word":{"end":5,"start":0}}"#),
                       .word(word: Span(start: 0, end: 5), sentence: Span(start: 0, end: 11)))
        XCTAssertEqual(try parseInput(#"{"sentence":null,"word":null}"#), .word(word: nil, sentence: nil))
        XCTAssertEqual(try parseInput(#"{"word":{"end":5,"start":0}}"#), .word(word: Span(start: 0, end: 5), sentence: nil))
    }

    func testReadsAStyleLine() throws {
        XCTAssertEqual(try parseInput(##"{"style":{"color":"#3366FF","kind":"outline","sentenceBand":false}}"##),
                       .style(HighlightStyle(kind: .outline, color: "#3366FF", sentenceBand: false)))
    }

    func testRejectsWhatItCantUse() {
        for line in [
            "not json",
            "{}",
            #"{"text":"Hi"}"#,  // a first line without its style
            ##"{"style":{"color":"#ffe066","kind":"glow","sentenceBand":true}}"##,
            #"{"style":{"color":"yellow","kind":"fill","sentenceBand":true}}"#,
            #"{"word":{"end":2,"start":5}}"#,
            #"{"word":{"end":2,"start":-1}}"#,
        ] {
            XCTAssertThrowsError(try parseInput(line), line)
        }
    }

    func testASpanIsARangeOfTheText() {
        XCTAssertEqual(Span(start: 4, end: 9).range, TextRange(start: 4, length: 5))
    }

    func testWritesEachOutputLine() {
        XCTAssertEqual(outputLine(.placed(way: "static text", words: 212, unmatched: 3)),
                       #"{"state":"placed","unmatched":3,"way":"static text","words":212}"#)
        XCTAssertEqual(outputLine(.notPlaced(reason: "every rectangle is 0×0")), #"{"reason":"every rectangle is 0×0","state":"notPlaced"}"#)
        XCTAssertEqual(outputLine(.onScreen), #"{"state":"onScreen"}"#)
        XCTAssertEqual(outputLine(.offScreen), #"{"state":"offScreen"}"#)
        XCTAssertEqual(outputLine(.lost(reason: "the window closed")), #"{"reason":"the window closed","state":"lost"}"#)
    }
}
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `(cd adapters/macos && swift build --build-tests 2>&1 | grep -o "cannot find '[A-Za-z]*' in scope" | sort -u)`

Expected: the build fails:

```text
cannot find 'HighlightStyle' in scope
cannot find 'outputLine' in scope
cannot find 'parseInput' in scope
```

- [ ] **Step 3: Write the messages**

Create `adapters/macos/Sources/VoisynkMacCore/HighlightMessage.swift`:

```swift
import Foundation

// The `highlight` session's messages: one JSON object per line, in from the desktop app and out to it.

/// How the spoken word is drawn.
public struct HighlightStyle: Codable, Equatable {
    public enum Kind: String, Codable {
        case fill, underline, outline
    }

    public var kind: Kind
    /// "#rrggbb".
    public var color: String
    /// A faint band over the current sentence's lines.
    public var sentenceBand: Bool

    public init(kind: Kind, color: String, sentenceBand: Bool) {
        self.kind = kind
        self.color = color
        self.sentenceBand = sentenceBand
    }
}

/// Core's `Range`: from `start` up to `end` (not included), in UTF-16 units of the copied text.
public struct Span: Codable, Equatable {
    public var start: Int
    public var end: Int

    public init(start: Int, end: Int) {
        self.start = start
        self.end = end
    }

    public var range: TextRange { TextRange(start: start, length: end - start) }
}

/// A line in.
public enum SessionInput: Equatable {
    /// The first line: the copied text, exactly as the panel reads it, and how to draw.
    case start(text: String, style: HighlightStyle)
    /// The current word and sentence; nil hides that part.
    case word(word: Span?, sentence: Span?)
    /// A setting changed during the reading.
    case style(HighlightStyle)
}

/// A line out.
public enum SessionOutput: Equatable {
    case placed(way: String, words: Int, unmatched: Int)
    case notPlaced(reason: String)
    case onScreen
    case offScreen
    case lost(reason: String)
}

/// An input line's fields; `hasWord` tells `"word": null` (hide the word) from no "word" at all.
private struct InputLine: Decodable {
    var text: String?
    var style: HighlightStyle?
    var hasWord: Bool
    var word: Span?
    var sentence: Span?

    enum CodingKeys: String, CodingKey {
        case text, style, word, sentence
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        text = try container.decodeIfPresent(String.self, forKey: .text)
        style = try container.decodeIfPresent(HighlightStyle.self, forKey: .style)
        hasWord = container.contains(.word)
        word = try container.decodeIfPresent(Span.self, forKey: .word)
        sentence = try container.decodeIfPresent(Span.self, forKey: .sentence)
    }
}

/// Read a line in, or throw a `Failure` saying what's wrong with it.
public func parseInput(_ line: String) throws -> SessionInput {
    guard let input = try? JSONDecoder().decode(InputLine.self, from: Data(line.utf8)) else {
        throw Failure("Not a highlight message: \(line)")
    }
    for span in [input.word, input.sentence].compactMap({ $0 }) where span.start < 0 || span.end < span.start {
        throw Failure("A range needs 0 ≤ start ≤ end: \(line)")
    }
    if let style = input.style, !isColor(style.color) {
        throw Failure("A colour is #rrggbb: \(line)")
    }
    if let text = input.text {
        guard let style = input.style else { throw Failure("The first line needs the style too: \(line)") }
        return .start(text: text, style: style)
    }
    if input.hasWord { return .word(word: input.word, sentence: input.sentence) }
    if let style = input.style { return .style(style) }
    throw Failure("Not a highlight message: \(line)")
}

/// "#" and six hex digits.
private func isColor(_ text: String) -> Bool {
    text.count == 7 && text.first == "#" && text.dropFirst().allSatisfy(\.isHexDigit)
}

private struct OutputLine: Encodable {
    var state: String
    var way: String?
    var words: Int?
    var unmatched: Int?
    var reason: String?
}

/// A line out, as one line of JSON.
public func outputLine(_ output: SessionOutput) -> String {
    switch output {
    case let .placed(way, words, unmatched):
        json(OutputLine(state: "placed", way: way, words: words, unmatched: unmatched))
    case let .notPlaced(reason):
        json(OutputLine(state: "notPlaced", reason: reason))
    case .onScreen:
        json(OutputLine(state: "onScreen"))
    case .offScreen:
        json(OutputLine(state: "offScreen"))
    case let .lost(reason):
        json(OutputLine(state: "lost", reason: reason))
    }
}
```

- [ ] **Step 4: Run the tests**

Run: `(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)`

Expected: `Executed 81 tests, with 0 failures`.

- [ ] **Step 5: Commit**

```bash
git add adapters/macos/Sources/VoisynkMacCore/HighlightMessage.swift adapters/macos/Tests/VoisynkMacCoreTests/HighlightMessageTests.swift
git commit -m "feat(macos): the highlight session's message lines"
```

---

### Task 6: Core's word on the app's text

Core's words don't always match the helper's (Core's "Salami" is inside the copied word "Salami,"), so the session maps a Core range onto each matched word it touches.

**Files:**
- Modify: `adapters/macos/Sources/VoisynkMacCore/Words.swift`
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/WordsTests.swift`

- [ ] **Step 1: Write the failing tests**

In `adapters/macos/Tests/VoisynkMacCoreTests/WordsTests.swift`:

1. Replace:

```swift
}

/// `text`'s units in `range`, or nil when the range runs outside it (as an app answers).
private func slice(_ text: String, _ range: VoisynkMacCore.TextRange) -> String? {
```

   With:

```swift
}

final class AppRangesTests: XCTestCase {
    // The copy "Dear Salami," found in the app's text "\tDear Salami,".
    let words = VoisynkMacCore.words(in: "Dear Salami,")
    let ranges: [VoisynkMacCore.TextRange?] = [TextRange(start: 1, length: 4), TextRange(start: 6, length: 7)]

    func testAWholeWord() {
        XCTAssertEqual(appRanges(of: Span(start: 0, end: 4), words: words, ranges: ranges), [TextRange(start: 1, length: 4)])
    }

    func testPartOfAWord() {
        // Core's word "Salami" without the comma.
        XCTAssertEqual(appRanges(of: Span(start: 5, end: 11), words: words, ranges: ranges), [TextRange(start: 6, length: 6)])
    }

    func testASentenceGivesEachWordsPart() {
        XCTAssertEqual(appRanges(of: Span(start: 0, end: 12), words: words, ranges: ranges),
                       [TextRange(start: 1, length: 4), TextRange(start: 6, length: 7)])
    }

    func testUnmatchedWordsAndWhitespaceGiveNothing() {
        XCTAssertEqual(appRanges(of: Span(start: 0, end: 12), words: words, ranges: [nil, TextRange(start: 6, length: 7)]),
                       [TextRange(start: 6, length: 7)])
        XCTAssertEqual(appRanges(of: Span(start: 4, end: 5), words: words, ranges: ranges), [])
    }

    func testAWordTheAppSpellsLongerIsTakenWhole() {
        // "abc" matched "ab\u{200B}c": the parts no longer line up one to one.
        let words = VoisynkMacCore.words(in: "abc")
        XCTAssertEqual(appRanges(of: Span(start: 0, end: 2), words: words, ranges: [TextRange(start: 0, length: 4)]),
                       [TextRange(start: 0, length: 4)])
    }
}

/// `text`'s units in `range`, or nil when the range runs outside it (as an app answers).
private func slice(_ text: String, _ range: VoisynkMacCore.TextRange) -> String? {
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `(cd adapters/macos && swift build --build-tests 2>&1 | grep -o "cannot find '[A-Za-z]*' in scope" | sort -u)`

Expected: the build fails:

```text
cannot find 'appRanges' in scope
```

- [ ] **Step 3: Write `appRanges`**

In `adapters/macos/Sources/VoisynkMacCore/Words.swift`:

1. Replace:

```swift
}

/// Whether two texts are the same unit by unit once whitespace is left out: a word's range, asked back for its text.
public func sameText(_ a: String, _ b: String) -> Bool {
```

   With:

```swift
}

/// The app's text under `span` of the copy: for each matched word the span touches, that word's part of the span, at
/// the same place in the word's app range, or the whole app range when the app's word isn't the same length (an
/// ignored character inside it). `ranges` are `matchWords`' ranges for `words`.
public func appRanges(of span: Span, words: [Word], ranges: [TextRange?]) -> [TextRange] {
    zip(words, ranges).compactMap { word, range in
        guard let range else { return nil }
        let start = max(span.start, word.range.start), end = min(span.end, word.range.start + word.range.length)
        guard start < end else { return nil }
        guard range.length == word.range.length else { return range }
        return TextRange(start: range.start + start - word.range.start, length: end - start)
    }
}

/// Whether two texts are the same unit by unit once whitespace is left out: a word's range, asked back for its text.
public func sameText(_ a: String, _ b: String) -> Bool {
```

- [ ] **Step 4: Run the tests**

Run: `(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)`

Expected: `Executed 86 tests, with 0 failures`.

- [ ] **Step 5: Commit**

```bash
git add adapters/macos/Sources/VoisynkMacCore/Words.swift adapters/macos/Tests/VoisynkMacCoreTests/WordsTests.swift
git commit -m "feat(macos): map Core's word and sentence onto the app's text"
```

---

### Task 7: `voisynk-mac highlight`

The session itself: Accessibility calls, so it's checked by building it, by a run on bad input, and on the Mac in Task 13. It's the probe's code (`experiments/in-place-highlight/Sources/probe/`) cut down to the three ways that worked, plus the session loop.

`main.swift` becomes `VoisynkMac.swift`: with more than one file in the target, SwiftPM compiles a file named `main.swift` as top-level code, which can't sit beside `@main`.

**Files:**
- Move: `adapters/macos/Sources/voisynk-mac/main.swift` → `VoisynkMac.swift`
- Create: `adapters/macos/Sources/voisynk-mac/Accessibility.swift`, `Locate.swift`, `Layer.swift`, `Session.swift`
- Modify: `experiments/in-place-highlight/Sources/probe/Copy.swift` (a comment names the file)

- [ ] **Step 1: Rename the entry file**

```bash
git mv adapters/macos/Sources/voisynk-mac/main.swift adapters/macos/Sources/voisynk-mac/VoisynkMac.swift
```

In `experiments/in-place-highlight/Sources/probe/Copy.swift`:

1. Replace:

```swift
import VoisynkMacCore

// A copy of the helper's ⌘C copy (adapters/macos/Sources/voisynk-mac/main.swift), so the probe reads the
// selection exactly as the app does.

```

   With:

```swift
import VoisynkMacCore

// A copy of the helper's ⌘C copy (adapters/macos/Sources/voisynk-mac/VoisynkMac.swift), so the probe reads the
// selection exactly as the app does.

```

- [ ] **Step 2: The Accessibility calls**

Create `adapters/macos/Sources/voisynk-mac/Accessibility.swift`:

```swift
import AppKit
import ApplicationServices
import VoisynkMacCore

// The Accessibility calls the highlight session makes, with their errors.

/// An attribute's value, or the error.
func attribute(_ element: AXUIElement, _ name: String) -> (CFTypeRef?, AXError) {
    var value: CFTypeRef?
    let error = AXUIElementCopyAttributeValue(element, name as CFString, &value)
    return (error == .success ? value : nil, error)
}

/// A parameterized attribute's value, or nil.
func parameterized(_ element: AXUIElement, _ name: String, _ parameter: CFTypeRef) -> CFTypeRef? {
    var value: CFTypeRef?
    let error = AXUIElementCopyParameterizedAttributeValue(element, name as CFString, parameter, &value)
    return error == .success ? value : nil
}

func stringAttribute(_ element: AXUIElement, _ name: String) -> String {
    attribute(element, name).0 as? String ?? ""
}

/// An attribute's value as an element, or nil.
func elementAttribute(_ element: AXUIElement, _ name: String) -> AXUIElement? {
    guard let value = attribute(element, name).0, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}

/// The focused element of an app, or nil.
func focusedElement(of application: AXUIElement) -> AXUIElement? {
    elementAttribute(application, kAXFocusedUIElementAttribute)
}

/// The frame of the window an element is in, in Accessibility's space.
func windowBounds(of element: AXUIElement) -> Bounds? {
    guard let window = elementAttribute(element, kAXWindowAttribute) else { return nil }
    var position = CGPoint.zero, size = CGSize.zero
    guard let positionValue = attribute(window, kAXPositionAttribute).0,
          let sizeValue = attribute(window, kAXSizeAttribute).0,
          CFGetTypeID(positionValue) == AXValueGetTypeID(), CFGetTypeID(sizeValue) == AXValueGetTypeID(),
          AXValueGetValue(positionValue as! AXValue, .cgPoint, &position),
          AXValueGetValue(sizeValue as! AXValue, .cgSize, &size)
    else { return nil }
    return Bounds(x: position.x, y: position.y, width: size.width, height: size.height)
}

/// An `AXValue` holding a rectangle, as `Bounds`; nil for anything else.
func bounds(from value: CFTypeRef?) -> Bounds? {
    guard let value, CFGetTypeID(value) == AXValueGetTypeID() else { return nil }
    var rect = CGRect.zero
    guard AXValueGetValue(value as! AXValue, .cgRect, &rect) else { return nil }
    return Bounds(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height)
}

/// A range of text as the `AXValue` that plain-range calls take.
func rangeValue(location: Int, length: Int) -> AXValue? {
    var range = CFRange(location: location, length: length)
    return AXValueCreate(.cfRange, &range)
}

/// Whether the element is gone (its window closed, the page went away).
func isGone(_ element: AXUIElement) -> Bool {
    attribute(element, kAXRoleAttribute).1 == .invalidUIElement
}

/// Every screen's frame in Accessibility's space.
@MainActor
func screenBounds() -> [Bounds] {
    let mainHeight = NSScreen.screens.first?.frame.height ?? 0
    return NSScreen.screens.map { screen in
        Bounds(x: screen.frame.minX, y: mainHeight - screen.frame.maxY, width: screen.frame.width,
               height: screen.frame.height)
    }
}

/// The on-screen windows, front to back.
func onScreenWindows() -> [WindowInfo] {
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
    let windows = list as? [[String: Any]] ?? []
    return windows.compactMap { window in
        guard let pid = window[kCGWindowOwnerPID as String] as? Int32,
              let frame = window[kCGWindowBounds as String] as? NSDictionary,
              let rect = CGRect(dictionaryRepresentation: frame as CFDictionary)
        else { return nil }
        return WindowInfo(pid: pid, bounds: Bounds(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height),
                          layer: window[kCGWindowLayer as String] as? Int ?? 0,
                          alpha: window[kCGWindowAlpha as String] as? Double ?? 1)
    }
}
```

- [ ] **Step 3: Finding the words**

Create `adapters/macos/Sources/voisynk-mac/Locate.swift`:

```swift
import AppKit
import ApplicationServices
import VoisynkMacCore

// Finding the copied words in the app's text, once at the start of a session: plain ranges, then text markers by
// index, then static text (experiments/in-place-highlight/FINDINGS.md). The first way that places at least half the
// words is used for the whole reading.

/// The copy's words, found in the app's text one way, ready to be asked for their rectangles.
struct Located {
    var way: String
    /// The focused element: the session watches it to tell when the text is gone, and its window.
    var element: AXUIElement
    var words: [Word]
    /// Each word's range in the app's text (nil: not matched), in the way's own offsets.
    var ranges: [VoisynkMacCore.TextRange?]
    /// The rectangle of a range of the app's text, nil when the app gives none.
    var rectangle: (VoisynkMacCore.TextRange) -> Bounds?

    var unmatched: Int { ranges.filter { $0 == nil }.count }
}

/// One way's result: the words found, or why not.
enum Attempt {
    case found(Located)
    case failed(String)
}

/// How long static text may look through the app's elements.
let staticTextTime: TimeInterval = 1

/// Plain ranges: `AXSelectedTextRange`, the app's text from `AXStringForRange` (or `AXSelectedText` when it's as long
/// as the range), and `AXBoundsForRange` for each range.
func plainRanges(_ element: AXUIElement, text: String) -> Attempt {
    var selection = CFRange()
    guard let value = attribute(element, kAXSelectedTextRangeAttribute).0, CFGetTypeID(value) == AXValueGetTypeID(),
          AXValueGetValue(value as! AXValue, .cfRange, &selection)
    else { return .failed("plain ranges: no selected range") }
    var appText = parameterized(element, kAXStringForRangeParameterizedAttribute, value) as? String ?? ""
    if appText.isEmpty {
        let selected = stringAttribute(element, kAXSelectedTextAttribute)
        if selected.utf16.count == selection.length { appText = selected }
    }
    guard !appText.isEmpty else { return .failed("plain ranges: no text") }
    let start = selection.location
    return .found(Located(
        way: "plain ranges", element: element, words: words(in: text),
        ranges: matchWords(copied: text, app: appText).ranges,
        rectangle: { range in
            rangeValue(location: start + range.start, length: range.length)
                .flatMap { bounds(from: parameterized(element, kAXBoundsForRangeParameterizedAttribute, $0)) }
        }))
}

/// Text markers by index: `AXSelectedTextMarkerRange`, `AXStringForTextMarkerRange`, `AXTextMarkerForIndex` and
/// `AXBoundsForTextMarkerRange`. Each word's range is asked back for its text, and shifted onto its word when it's a
/// little off (Mail); a word it can't be shifted onto is left unmatched.
func textMarkers(_ element: AXUIElement, text: String) -> Attempt {
    guard let value = attribute(element, "AXSelectedTextMarkerRange").0,
          CFGetTypeID(value) == AXTextMarkerRangeGetTypeID()
    else { return .failed("text markers: no selected marker range") }
    let selection = value as! AXTextMarkerRange
    guard let appText = parameterized(element, "AXStringForTextMarkerRange", selection) as? String, !appText.isEmpty
    else { return .failed("text markers: no text") }
    guard let startIndex = (parameterized(element, "AXIndexForTextMarker", AXTextMarkerRangeCopyStartMarker(selection))
        as? NSNumber)?.intValue
    else { return .failed("text markers: no index") }
    func marker(_ offset: Int) -> AXTextMarker? {
        guard let value = parameterized(element, "AXTextMarkerForIndex", NSNumber(value: startIndex + offset)),
              CFGetTypeID(value) == AXTextMarkerGetTypeID()
        else { return nil }
        return (value as! AXTextMarker)
    }
    func markerRange(_ range: VoisynkMacCore.TextRange) -> AXTextMarkerRange? {
        guard let from = marker(range.start), let to = marker(range.start + range.length) else { return nil }
        return AXTextMarkerRangeCreate(kCFAllocatorDefault, from, to)
    }
    guard marker(0) != nil else { return .failed("text markers: no marker for an index") }
    let copiedWords = words(in: text)
    let ranges = zip(copiedWords, matchWords(copied: text, app: appText).ranges).map { word, range in
        range.flatMap { range in
            shiftedRange(range, word: word.text, textAt: { markerRange($0).flatMap {
                parameterized(element, "AXStringForTextMarkerRange", $0) as? String
            } })
        }
    }
    return .found(Located(
        way: "text markers", element: element, words: copiedWords, ranges: ranges,
        rectangle: { range in
            markerRange(range).flatMap { bounds(from: parameterized(element, "AXBoundsForTextMarkerRange", $0)) }
        }))
}

/// Static text: the `AXStaticText` elements under the nearest element holding both ends of the selection (or under
/// the focused element when the app has no text markers), their values joined, the copy found in them, and
/// `AXBoundsForRange` on each word's part of each static text it's in. It looks for up to `staticTextTime`.
func staticText(_ element: AXUIElement, text: String) -> Attempt {
    var root = element
    var first: AXUIElement?
    if let value = attribute(element, "AXSelectedTextMarkerRange").0,
       CFGetTypeID(value) == AXTextMarkerRangeGetTypeID() {
        let selection = value as! AXTextMarkerRange
        func holder(of marker: AXTextMarker) -> AXUIElement? {
            guard let value = parameterized(element, "AXUIElementForTextMarker", marker),
                  CFGetTypeID(value) == AXUIElementGetTypeID()
            else { return nil }
            return (value as! AXUIElement)
        }
        first = holder(of: AXTextMarkerRangeCopyStartMarker(selection))
        if let first, let last = holder(of: AXTextMarkerRangeCopyEndMarker(selection)),
           let common = commonAncestor(ancestors(of: first), ancestors(of: last), same: { CFEqual($0, $1) }) {
            root = common
        }
    }
    let deadline = Date(timeIntervalSinceNow: staticTextTime)
    let found = collectStaticTexts(
        from: root, children: { attribute($0, kAXChildrenAttribute).0 as? [AXUIElement] ?? [] },
        text: { element in
            guard stringAttribute(element, kAXRoleAttribute) == kAXStaticTextRole else { return nil }
            return stringAttribute(element, kAXValueAttribute)
        },
        timeUp: { Date() >= deadline })
    guard !found.texts.isEmpty else { return .failed("static text: none") }
    let lengths = found.texts.map(\.text.utf16.count)
    let joined = Array(found.texts.map(\.text).joined().utf16)
    var hint = 0
    if let first, let index = found.texts.firstIndex(where: { CFEqual($0.element, first) }) {
        hint = lengths[..<index].reduce(0, +)
    }
    guard let place = findSelection(text, in: String(decoding: joined, as: UTF16.self), near: hint) else {
        return .failed(found.stopped ? "static text: the selection isn't in the first second's elements"
                                     : "static text: the selection isn't in the text")
    }
    let appText = String(decoding: joined[place.start..<(place.start + place.length)], as: UTF16.self)
    let ranges = matchWords(copied: text, app: appText).ranges.map { range in
        range.map { VoisynkMacCore.TextRange(start: place.start + $0.start, length: $0.length) }
    }
    let elements = found.texts.map(\.element)
    return .found(Located(
        way: "static text", element: element, words: words(in: text), ranges: ranges,
        rectangle: { range in
            // A word can run across an inline element's edge: one rectangle over its parts.
            let rects = pieces(of: range, lengths: lengths).compactMap { piece in
                rangeValue(location: piece.range.start, length: piece.range.length).flatMap {
                    bounds(from: parameterized(elements[piece.index], kAXBoundsForRangeParameterizedAttribute, $0))
                }
            }
            guard let firstRect = rects.first else { return nil }
            let whole = rects.dropFirst().reduce(cgRect(firstRect)) { $0.union(cgRect($1)) }
            return Bounds(x: whole.minX, y: whole.minY, width: whole.width, height: whole.height)
        }))
}

/// An element and its parents, up to the top.
func ancestors(of element: AXUIElement) -> [AXUIElement] {
    var chain = [element]
    while chain.count < 500, let parent = elementAttribute(chain[chain.count - 1], kAXParentAttribute) {
        chain.append(parent)
    }
    return chain
}

/// Whether a way's words are in place: at least half of them with a rectangle above 0×0.
func placed(_ located: Located) -> Bool {
    placesWords(located.ranges.map { $0.flatMap(located.rectangle) }, rangeTextMismatches: 0)
}

/// The three ways in order: the first that places the words, or why none did.
func findWords(_ element: AXUIElement, text: String) -> Attempt {
    var reasons: [String] = []
    for way in [plainRanges, textMarkers, staticText] {
        switch way(element, text) {
        case let .found(located) where placed(located):
            return .found(located)
        case let .found(located):
            let rects = located.ranges.compactMap { $0.flatMap(located.rectangle) }
            reasons.append(rects.isEmpty ? "\(located.way): no rectangles"
                                         : "\(located.way): fewer than half the words placed (0×0 or none)")
        case let .failed(reason):
            reasons.append(reason)
        }
    }
    return .failed(reasons.joined(separator: "; "))
}

/// A Chromium switch the session set on the app, to put back when it ends.
struct Switch {
    var name: String
    var was: Bool
}

/// The switches that make Chromium build its Accessibility tree: Electron's first (no side effects), then Chrome's.
let switches = ["AXManualAccessibility", "AXEnhancedUserInterface"]

/// How long to wait for the app to build its tree after a switch.
let switchWait: TimeInterval = 3

/// Find the words in the front app's focused element, setting a Chromium switch when no way places them: asked again
/// every 0.25 s for up to 3 s. A switch that doesn't help is set back at once; the one that helps is returned, to be
/// set back when the session ends.
@MainActor
func locate(_ application: AXUIElement, text: String) -> (Attempt, Switch?) {
    func focused() -> AXUIElement? {
        if let element = focusedElement(of: application) { return element }
        Thread.sleep(forTimeInterval: 0.3)  // five apps in the probe needed a second ask
        return focusedElement(of: application)
    }
    guard let element = focused() else { return (.failed("the app reports no focused element"), nil) }
    let first = findWords(element, text: text)
    if case .found = first { return (first, nil) }
    for name in switches {
        let was = attribute(application, name).0 as? Bool ?? false
        guard AXUIElementSetAttributeValue(application, name as CFString, kCFBooleanTrue) == .success else { continue }
        let deadline = Date(timeIntervalSinceNow: switchWait)
        repeat {
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.25))
            if let element = focusedElement(of: application),
               case let .found(located) = findWords(element, text: text) {
                return (.found(located), Switch(name: name, was: was))
            }
        } while Date() < deadline
        AXUIElementSetAttributeValue(application, name as CFString, was ? kCFBooleanTrue : kCFBooleanFalse)
    }
    return (first, nil)
}

/// Put a switch back as it was.
func setBack(_ change: Switch, on application: AXUIElement) {
    AXUIElementSetAttributeValue(application, change.name as CFString, change.was ? kCFBooleanTrue : kCFBooleanFalse)
}
```

- [ ] **Step 4: The layer**

Create `adapters/macos/Sources/voisynk-mac/Layer.swift`:

```swift
import AppKit
import VoisynkMacCore

/// One see-through window over each screen that draws the spoken word and its sentence. It ignores the mouse and
/// shows on every Space and over full-screen apps, like the app's panel.
@MainActor
final class Layer {
    private var windows: [(NSWindow, HighlightView)] = []
    private var shown: (word: [Bounds], sentence: [Bounds], style: HighlightStyle?) = ([], [], nil)

    init() {
        for screen in NSScreen.screens {
            let window = NSWindow(contentRect: screen.frame, styleMask: .borderless, backing: .buffered, defer: false)
            window.setFrame(screen.frame, display: false)
            window.isOpaque = false
            window.backgroundColor = .clear
            window.hasShadow = false
            window.ignoresMouseEvents = true
            window.level = NSWindow.Level(rawValue: 25)  // the status-window level
            window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
            let view = HighlightView(frame: NSRect(origin: .zero, size: screen.frame.size))
            window.contentView = view
            window.orderFrontRegardless()
            windows.append((window, view))
        }
    }

    /// Draw the word's rectangles and the sentence's line bands (all in Accessibility's space) in `style`.
    func show(word: [Bounds], sentence: [Bounds], style: HighlightStyle) {
        guard word != shown.word || sentence != shown.sentence || style != shown.style else { return }
        shown = (word, sentence, style)
        let mainHeight = NSScreen.screens.first?.frame.height ?? 0
        for (window, view) in windows {
            let local = { (rect: Bounds) in
                localRect(appKitRect(rect, mainScreenHeight: mainHeight), in: window.frame)
            }
            view.word = word.map(local)
            view.sentence = sentence.map(local)
            view.style = style
            view.needsDisplay = true
        }
    }

    func clear() {
        for (window, _) in windows { window.orderOut(nil) }
        windows = []
    }
}

final class HighlightView: NSView {
    var word: [CGRect] = []
    var sentence: [CGRect] = []
    var style = HighlightStyle(kind: .fill, color: "#ffe066", sentenceBand: true)

    override func draw(_ dirtyRect: NSRect) {
        let color = nsColor(style.color)
        if style.sentenceBand {
            color.withAlphaComponent(0.12).setFill()
            for band in sentence where band.intersects(bounds) { NSBezierPath(rect: band).fill() }
        }
        for rect in word where rect.intersects(bounds) {
            switch style.kind {
            case .fill:
                color.withAlphaComponent(0.45).setFill()
                NSBezierPath(roundedRect: rect.insetBy(dx: -1, dy: -1), xRadius: 3, yRadius: 3).fill()
            case .underline:
                color.setFill()
                // AppKit's y runs up: 2 pt below the word is 2 pt under its minY.
                NSBezierPath(roundedRect: NSRect(x: rect.minX, y: rect.minY - 5, width: rect.width, height: 3),
                             xRadius: 1.5, yRadius: 1.5).fill()
            case .outline:
                color.setStroke()
                let path = NSBezierPath(roundedRect: rect.insetBy(dx: -3, dy: -3), xRadius: 4, yRadius: 4)
                path.lineWidth = 2
                path.stroke()
            }
        }
    }
}

/// "#rrggbb" as a colour; the panel's yellow for anything else.
func nsColor(_ hex: String) -> NSColor {
    guard hex.count == 7, let value = Int(hex.dropFirst(), radix: 16) else {
        return NSColor(srgbRed: 1, green: 0xe0 / 255, blue: 0x66 / 255, alpha: 1)
    }
    return NSColor(srgbRed: CGFloat((value >> 16) & 0xff) / 255, green: CGFloat((value >> 8) & 0xff) / 255,
                   blue: CGFloat(value & 0xff) / 255, alpha: 1)
}
```

- [ ] **Step 5: The session**

Lines are read on a thread of their own and handed to the main thread with `CFRunLoopPerformBlock`, which runs inside the main run loop the session spins (a dispatch to the main queue wouldn't run there).

Create `adapters/macos/Sources/voisynk-mac/Session.swift`:

```swift
import AppKit
import ApplicationServices
import VoisynkMacCore

// `voisynk-mac highlight`: one reading's in-place highlighting. The desktop app writes lines of JSON to it (the text,
// then each word and sentence); it finds the words in the front app, draws the spoken one over the app's text, follows
// it every 100 ms, and writes back whether the words are placed and on screen. It ends when its input closes.

/// How often the session asks again where the word is.
let followInterval: TimeInterval = 0.1

@MainActor
final class Session {
    private let application: AXUIElement
    private let pid: pid_t
    private var style: HighlightStyle
    private var located: Located?
    private var change: Switch?
    private var word: Span?
    private var sentence: Span?
    /// What the app was last told: nil until the first word is placed.
    private var onScreen: Bool?
    private var lost = false
    private let layer = Layer()

    init(pid: pid_t, style: HighlightStyle) {
        self.application = AXUIElementCreateApplication(pid)
        self.pid = pid
        self.style = style
    }

    /// Find the words and say whether they're placed.
    func start(text: String) {
        let (attempt, change) = locate(application, text: text)
        self.change = change
        switch attempt {
        case let .found(located):
            self.located = located
            say(.placed(way: located.way, words: located.words.count, unmatched: located.unmatched))
        case let .failed(reason):
            say(.notPlaced(reason: reason))
        }
    }

    func receive(_ line: String) {
        do {
            switch try parseInput(line) {
            case .start:
                break  // the text comes once, first
            case let .word(word, sentence):
                self.word = word
                self.sentence = sentence
                follow()
            case let .style(style):
                self.style = style
                follow()
            }
        } catch {
            FileHandle.standardError.write(Data("voisynk-mac highlight: \(error)\n".utf8))
        }
    }

    /// Ask where the word and sentence are now, say when the word comes on or goes off screen, and draw them.
    func follow() {
        guard let located, !lost else { return }
        if NSRunningApplication(processIdentifier: pid)?.isTerminated ?? true {
            return lose("the app quit")
        }
        if isGone(located.element) { return lose("the text is gone") }
        let wordRects = word.map { appRanges(of: $0, words: located.words, ranges: located.ranges) }
            .map { $0.compactMap(located.rectangle) } ?? []
        let sentenceRects = style.sentenceBand ? sentence.map {
            lineBands(appRanges(of: $0, words: located.words, ranges: located.ranges).compactMap(located.rectangle))
        } ?? [] : []
        // A word without a rectangle (unmatched, or no word) keeps the last state.
        if let first = wordRects.first {
            let window = windowBounds(of: located.element)
            let above = window.flatMap {
                windowsAbove(onScreenWindows(), appPID: pid, appWindow: $0, ownPID: getppid())
            }
            let visible = isOnScreen(first, window: window, screens: screenBounds(), above: window == nil ? [] : above)
            if visible != onScreen {
                onScreen = visible
                say(visible ? .onScreen : .offScreen)
            }
        }
        let showing = onScreen == true
        layer.show(word: showing ? wordRects : [], sentence: showing ? sentenceRects : [], style: style)
    }

    private func lose(_ reason: String) {
        lost = true
        layer.clear()
        say(.lost(reason: reason))
    }

    /// The input closed: clear the highlight, put back any switch, and exit.
    func end() -> Never {
        layer.clear()
        if let change { setBack(change, on: application) }
        exit(0)
    }

    private func say(_ output: SessionOutput) {
        print(outputLine(output))
        fflush(stdout)
    }
}

/// Run a session: read the first line, find the words, then follow each word until the input closes.
@MainActor
func runHighlight() throws -> Never {
    guard AXIsProcessTrusted() else { throw Failure.accessibility }
    guard let first = readLine() else { exit(0) }
    guard case let .start(text, style) = try parseInput(first) else {
        throw Failure("The first line must carry the text and the style.")
    }
    guard let app = NSWorkspace.shared.frontmostApplication else { throw Failure("No app is in front.") }
    NSApplication.shared.setActivationPolicy(.accessory)  // windows need the app; no Dock icon, and no focus taken
    // For every element (set on one element, it covers only that one): a hung app must not block a call for ~6 s.
    AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 1.0)
    let session = Session(pid: app.processIdentifier, style: style)
    session.start(text: text)

    // Lines are read on another thread and handled on the main one, where the windows are.
    let reader = Thread {
        let main = CFRunLoopGetMain()
        while let line = readLine() {
            CFRunLoopPerformBlock(main, CFRunLoopMode.commonModes.rawValue) {
                MainActor.assumeIsolated { session.receive(line) }
            }
            CFRunLoopWakeUp(main)
        }
        CFRunLoopPerformBlock(main, CFRunLoopMode.commonModes.rawValue) {
            MainActor.assumeIsolated { () -> Void in session.end() }
        }
        CFRunLoopWakeUp(main)
    }
    reader.start()
    let timer = Timer(timeInterval: followInterval, repeats: true) { _ in
        MainActor.assumeIsolated { session.follow() }
    }
    RunLoop.main.add(timer, forMode: .common)
    while true { RunLoop.main.run(until: .distantFuture) }
}
```

- [ ] **Step 6: The command**

In `adapters/macos/Sources/voisynk-mac/VoisynkMac.swift`:

1. Replace:

```swift
//   voisynk-mac capture-text --rect x,y,w,h        the text recognised in that part of the screen (on-device)
//   voisynk-mac permissions                        whether Accessibility and Screen Recording are granted
// Exit codes: 0 success; 2 a permission is missing ({"error", "code"}); 1 any other failure ({"error"}).
import AppKit
```

   With:

```swift
//   voisynk-mac capture-text --rect x,y,w,h        the text recognised in that part of the screen (on-device)
//   voisynk-mac permissions                        whether Accessibility and Screen Recording are granted
//   voisynk-mac highlight                          one reading's in-place highlighting (Session.swift)
// Exit codes: 0 success; 2 a permission is missing ({"error", "code"}); 1 any other failure ({"error"}).
import AppKit
```

2. Replace:

```swift
                print(json(PermissionsResult(
                    accessibility: AXIsProcessTrusted(), screenRecording: CGPreflightScreenCaptureAccess())))
            default:
                throw Failure("Usage: voisynk-mac selection | capture-text --rect x,y,width,height | permissions")
            }
        } catch let failure as Failure {
```

   With:

```swift
                print(json(PermissionsResult(
                    accessibility: AXIsProcessTrusted(), screenRecording: CGPreflightScreenCaptureAccess())))
            case "highlight":
                try runHighlight()
            default:
                throw Failure(
                    "Usage: voisynk-mac selection | capture-text --rect x,y,width,height | permissions | highlight")
            }
        } catch let failure as Failure {
```

- [ ] **Step 7: Build it, run the tests, and try bad input**

```bash
cd adapters/macos
swift build 2>&1 | grep -E "error:|warning:"
swift test 2>&1 | grep -E "Executed .* tests" | tail -1
printf '%s\n' 'not json' | .build/debug/voisynk-mac highlight; echo "exit $?"
cd ../..
```

Expected: no build output; `Executed 86 tests, with 0 failures`; then `{"error":"Not a highlight message: not json"}` and `exit 1`. (Run from a terminal without Accessibility, the last one instead prints `{"code":"accessibility","error":…}` and `exit 2`; either shows the command runs.)

- [ ] **Step 8: Commit**

```bash
git add -A adapters/macos/Sources/voisynk-mac experiments/in-place-highlight/Sources/probe/Copy.swift
git commit -m "feat(macos): voisynk-mac highlight, a session that finds the words, draws the spoken one and follows it"
```

---

### Task 8: The highlight settings

**Files:**
- Modify: `apps/desktop/src-tauri/src/settings.rs`

- [ ] **Step 1: Write the failing tests**

In `apps/desktop/src-tauri/src/settings.rs`:

1. Replace:

```rust
        assert!(settings.autoplay);
        assert_eq!(settings.panel_position, PanelPosition::Text);
    }

```

   With:

```rust
        assert!(settings.autoplay);
        assert_eq!(settings.panel_position, PanelPosition::Text);
        assert_eq!(
            settings.highlight,
            HighlightSettings { enabled: true, style: HighlightStyle::Fill, color: "#ffe066".into(), sentence_band: true }
        );
    }

    #[test]
    fn reads_the_highlight_settings_and_fills_what_is_missing() {
        let settings = from_stored(Some(json!({ "highlight": { "style": "outline", "color": "#3366ff" } })));
        assert_eq!(settings.highlight.style, HighlightStyle::Outline);
        assert_eq!(settings.highlight.color, "#3366ff");
        assert!(settings.highlight.enabled);
        assert!(settings.highlight.sentence_band);
        let stored = serde_json::to_value(&settings.highlight).unwrap();
        assert_eq!(stored, json!({ "enabled": true, "style": "outline", "color": "#3366ff", "sentenceBand": true }));
    }

```

- [ ] **Step 2: Run them to make sure they fail**

Run: `(cd apps/desktop/src-tauri && cargo test settings 2>&1 | grep -E "^error" | sort -u | head -3)`

Expected: `cannot find struct, variant or union type 'HighlightSettings'`, `cannot find type 'HighlightStyle'` and `no field 'highlight'`.

- [ ] **Step 3: Add the settings**

In `apps/desktop/src-tauri/src/settings.rs`:

1. Replace:

```rust
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
```

   With:

```rust
}

/// How the spoken word is drawn on the app's text.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HighlightStyle {
    Fill,
    Underline,
    Outline,
}

/// Highlighting the spoken word in place, on the text of the app a selection came from.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HighlightSettings {
    pub enabled: bool,
    pub style: HighlightStyle,
    /// "#rrggbb".
    pub color: String,
    /// A faint band over the current sentence.
    pub sentence_band: bool,
}

impl Default for HighlightSettings {
    fn default() -> Self {
        // The panel's word colour (app.css --word).
        Self { enabled: true, style: HighlightStyle::Fill, color: "#ffe066".into(), sentence_band: true }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
```

2. Replace:

```rust
    pub autoplay: bool,
    pub panel_position: PanelPosition,
}

```

   With:

```rust
    pub autoplay: bool,
    pub panel_position: PanelPosition,
    pub highlight: HighlightSettings,
}

```

3. Replace:

```rust
            autoplay: true,
            panel_position: PanelPosition::Text,
        }
    }
```

   With:

```rust
            autoplay: true,
            panel_position: PanelPosition::Text,
            highlight: HighlightSettings::default(),
        }
    }
```

- [ ] **Step 4: Run every Rust test**

Run: `(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E "test result: ok. [1-9]|warning")`

Expected: `test result: ok. 80 passed`, no warnings.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/settings.rs
git commit -m "feat(desktop): the highlight settings: on or off, style, colour, sentence band"
```

---

### Task 9: Running a session

`HighlightSession` starts the helper, writes it lines, and hands its answers to a callback on another thread. A helper that stops by itself is Lost once it placed the words, NotPlaced before it answered; ending a session isn't losing it. The tests run shell scripts in place of the helper.

**Files:**
- Create: `apps/desktop/src-tauri/src/highlight.rs`
- Modify: `apps/desktop/src-tauri/src/lib.rs` (the module)

- [ ] **Step 1: Write the failing tests**

Create `apps/desktop/src-tauri/src/highlight.rs` with its tests:

```rust
//! One reading's in-place highlighting: runs `voisynk-mac highlight` for as long as the reading is open, writes it the
//! text and then each spoken word (lines of JSON), and hands each of its answers to `on_state`.

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    const STYLE: &str = r##"{"color":"#ffe066","kind":"fill","sentenceBand":true}"##;

    /// A stand-in helper: the shell script `body`, in its own folder (where it can keep a log), made executable.
    fn stand_in(name: &str, body: &str) -> std::path::PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("voisynk-highlight-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("helper");
        std::fs::write(&script, format!("#!/bin/sh\nDIR=$(dirname \"$0\")\n{body}")).unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        script
    }

    /// Start a session on `helper` whose answers arrive on the returned receiver.
    fn session(helper: &std::path::Path) -> (HighlightSession, mpsc::Receiver<HighlightState>) {
        let (sender, receiver) = mpsc::channel();
        let session = HighlightSession::start(helper, "Hello world", &HighlightSettings::default(), move |state| {
            let _ = sender.send(state);
        })
        .unwrap();
        (session, receiver)
    }

    fn next(receiver: &mpsc::Receiver<HighlightState>) -> HighlightState {
        receiver.recv_timeout(Duration::from_secs(5)).expect("an answer from the session")
    }

    #[test]
    fn writes_each_line() {
        assert_eq!(start_line("Hi", &HighlightSettings::default()), format!(r#"{{"style":{STYLE},"text":"Hi"}}"#));
        let word = Some(Span { start: 0, end: 5 });
        assert_eq!(word_line(word, Some(Span { start: 0, end: 11 })), r#"{"sentence":{"end":11,"start":0},"word":{"end":5,"start":0}}"#);
        assert_eq!(word_line(None, None), r#"{"sentence":null,"word":null}"#);
        assert_eq!(style_line(&HighlightSettings::default()), format!(r#"{{"style":{STYLE}}}"#));
    }

    #[test]
    fn reads_each_answer() {
        assert_eq!(
            parse_line(r#"{"state":"placed","unmatched":3,"way":"static text","words":212}"#),
            Some(HighlightState::Placed { way: "static text".into(), words: 212, unmatched: 3 })
        );
        assert_eq!(parse_line(r#"{"reason":"none","state":"notPlaced"}"#), Some(HighlightState::NotPlaced { reason: "none".into() }));
        assert_eq!(parse_line(r#"{"state":"onScreen"}"#), Some(HighlightState::OnScreen));
        assert_eq!(parse_line(r#"{"state":"offScreen"}"#), Some(HighlightState::OffScreen));
        assert_eq!(parse_line(r#"{"reason":"gone","state":"lost"}"#), Some(HighlightState::Lost { reason: "gone".into() }));
        // A failure to start (a missing permission) means the words can't be placed.
        assert_eq!(
            parse_line(r#"{"code":"accessibility","error":"Needs Accessibility."}"#),
            Some(HighlightState::NotPlaced { reason: "Needs Accessibility.".into() })
        );
        assert_eq!(parse_line("Segmentation fault"), None);
    }

    #[test]
    fn writes_the_text_then_the_words_and_passes_the_answers_on() {
        let helper = stand_in(
            "words",
            "read first\necho \"$first\" > \"$DIR/in.log\"\necho '{\"state\":\"placed\",\"unmatched\":0,\"way\":\"plain ranges\",\"words\":2}'\n\
             while read line; do echo \"$line\" >> \"$DIR/in.log\"; echo '{\"state\":\"onScreen\"}'; done\n",
        );
        let (mut session, answers) = session(&helper);
        assert_eq!(next(&answers), HighlightState::Placed { way: "plain ranges".into(), words: 2, unmatched: 0 });
        session.word(Some(Span { start: 0, end: 5 }), None);
        assert_eq!(next(&answers), HighlightState::OnScreen);
        session.end();
        let log = std::fs::read_to_string(helper.with_file_name("in.log")).unwrap();
        assert_eq!(log, format!("{}\n{}\n", start_line("Hello world", &HighlightSettings::default()), word_line(Some(Span { start: 0, end: 5 }), None)));
    }

    #[test]
    fn ending_is_not_losing() {
        let helper = stand_in("end", "read first\necho '{\"state\":\"placed\",\"unmatched\":0,\"way\":\"plain ranges\",\"words\":2}'\nwhile read line; do :; done\n");
        let (session, answers) = session(&helper);
        assert!(matches!(next(&answers), HighlightState::Placed { .. }));
        session.end();
        assert!(answers.recv_timeout(Duration::from_millis(500)).is_err(), "no answer after the end");
    }

    #[test]
    fn a_helper_that_stops_by_itself_is_lost() {
        let helper = stand_in("crash", "read first\necho '{\"state\":\"placed\",\"unmatched\":0,\"way\":\"plain ranges\",\"words\":2}'\nexit 1\n");
        let (_session, answers) = session(&helper);
        assert!(matches!(next(&answers), HighlightState::Placed { .. }));
        assert_eq!(next(&answers), HighlightState::Lost { reason: "the macOS helper stopped".into() });
    }

    #[test]
    fn a_helper_that_stops_before_answering_has_not_placed_the_words() {
        let helper = stand_in("silent", "exit 1\n");
        let (_session, answers) = session(&helper);
        assert_eq!(next(&answers), HighlightState::NotPlaced { reason: "the macOS helper stopped before answering".into() });
        let refused = stand_in("refused", "echo '{\"code\":\"accessibility\",\"error\":\"Needs Accessibility.\"}'\nexit 2\n");
        let (_session, answers) = session(&refused);
        assert_eq!(next(&answers), HighlightState::NotPlaced { reason: "Needs Accessibility.".into() });
        assert!(answers.recv_timeout(Duration::from_millis(500)).is_err(), "nothing more once it said why");
    }

    #[test]
    fn a_helper_that_cannot_start_is_an_error() {
        let missing = std::env::temp_dir().join("voisynk-no-such-helper");
        assert!(HighlightSession::start(&missing, "Hi", &HighlightSettings::default(), |_| {}).is_err());
    }
}
```

In `apps/desktop/src-tauri/src/lib.rs`:

1. Replace:

```rust
mod engine;
mod helper;
mod paths;
mod placement;
```

   With:

```rust
mod engine;
mod helper;
mod highlight;
mod paths;
mod placement;
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `(cd apps/desktop/src-tauri && cargo test highlight 2>&1 | grep -E "^error" | sort | uniq -c | head -4)`

Expected: errors such as `cannot find struct, variant or union type 'Span'` and `cannot find function 'parse_line'`.

- [ ] **Step 3: Write the session**

In `apps/desktop/src-tauri/src/highlight.rs`:

1. Replace:

```rust
//! One reading's in-place highlighting: runs `voisynk-mac highlight` for as long as the reading is open, writes it the
//! text and then each spoken word (lines of JSON), and hands each of its answers to `on_state`.

#[cfg(test)]
```

   With:

```rust
//! One reading's in-place highlighting: runs `voisynk-mac highlight` for as long as the reading is open, writes it the
//! text and then each spoken word (lines of JSON), and hands each of its answers to `on_state`.


use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::settings::{HighlightSettings, HighlightStyle};

/// Core's Range: from `start` up to `end` (not included), in UTF-16 units of the copied text.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Span {
    pub start: usize,
    pub end: usize,
}

/// What the session says, passed on to the panel as "highlight-state".
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum HighlightState {
    /// The words are found: the way, and how many words, of which how many weren't matched.
    Placed { way: String, words: usize, unmatched: usize },
    /// The words couldn't be placed; the session draws nothing.
    NotPlaced { reason: String },
    OnScreen,
    OffScreen,
    /// The text went away (the app quit, the window closed) or the helper stopped.
    Lost { reason: String },
}

/// The style part of a line: how the helper draws.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Style<'a> {
    kind: HighlightStyle,
    color: &'a str,
    sentence_band: bool,
}

fn style(settings: &HighlightSettings) -> serde_json::Value {
    serde_json::to_value(Style { kind: settings.style, color: &settings.color, sentence_band: settings.sentence_band })
        .unwrap_or_default()
}

/// The first line: the copied text and how to draw.
pub fn start_line(text: &str, settings: &HighlightSettings) -> String {
    json!({ "text": text, "style": style(settings) }).to_string()
}

/// The current word and sentence; None hides that part.
pub fn word_line(word: Option<Span>, sentence: Option<Span>) -> String {
    json!({ "word": word, "sentence": sentence }).to_string()
}

/// A change of style during the reading.
pub fn style_line(settings: &HighlightSettings) -> String {
    json!({ "style": style(settings) }).to_string()
}

#[derive(Deserialize)]
struct FailureJson {
    error: String,
}

/// One of the helper's lines: a state, or a failure to start (a missing permission), which means the words can't be
/// placed. None for anything else.
pub fn parse_line(line: &str) -> Option<HighlightState> {
    serde_json::from_str::<HighlightState>(line)
        .ok()
        .or_else(|| serde_json::from_str::<FailureJson>(line).ok().map(|failure| HighlightState::NotPlaced { reason: failure.error }))
}

/// A running session. Ending it (or dropping it) closes the helper's input: the helper clears the highlight, puts
/// back any switch it set, and exits.
pub struct HighlightSession {
    input: Option<ChildStdin>,
    ended: Arc<AtomicBool>,
}

impl HighlightSession {
    /// Start the helper at `helper` on `text`. `on_state` gets each of its answers, on another thread; a helper that
    /// stops before it's ended is Lost (or NotPlaced, if it never said whether it placed the words).
    pub fn start(helper: &Path, text: &str, settings: &HighlightSettings, on_state: impl Fn(HighlightState) + Send + 'static) -> Result<Self, String> {
        let mut child = Command::new(helper)
            .arg("highlight")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|err| format!("Could not run the macOS helper: {err}"))?;
        let output = child.stdout.take().ok_or("The macOS helper has no output")?;
        let mut session = HighlightSession { input: child.stdin.take(), ended: Arc::new(AtomicBool::new(false)) };
        session.write(&start_line(text, settings));
        let ended = session.ended.clone();
        thread::spawn(move || {
            let mut answered = false;
            let mut placed = false;
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                if let Some(state) = parse_line(&line) {
                    answered = true;
                    placed |= matches!(state, HighlightState::Placed { .. });
                    on_state(state);
                }
            }
            let _ = child.wait();
            if !ended.load(Ordering::SeqCst) {
                if placed {
                    on_state(HighlightState::Lost { reason: "the macOS helper stopped".into() });
                } else if !answered {
                    on_state(HighlightState::NotPlaced { reason: "the macOS helper stopped before answering".into() });
                }
            }
        });
        Ok(session)
    }

    /// The current word and sentence.
    pub fn word(&mut self, word: Option<Span>, sentence: Option<Span>) {
        self.write(&word_line(word, sentence));
    }

    /// The highlight settings changed.
    pub fn style(&mut self, settings: &HighlightSettings) {
        self.write(&style_line(settings));
    }

    /// End the session.
    pub fn end(mut self) {
        self.close();
    }

    fn close(&mut self) {
        self.ended.store(true, Ordering::SeqCst);
        self.input = None; // closing the pipe is the helper's end of input
    }

    /// Write a line; a helper that has stopped is already reported by the reading thread.
    fn write(&mut self, line: &str) {
        if let Some(input) = self.input.as_mut() {
            let _ = writeln!(input, "{line}").and_then(|()| input.flush());
        }
    }
}

impl Drop for HighlightSession {
    fn drop(&mut self) {
        self.close();
    }
}

#[cfg(test)]
```

- [ ] **Step 4: Run every Rust test**

Run: `(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E "test result: ok. [1-9]")`

Expected: `test result: ok. 87 passed`. Rust warns that the module's items are never used: Task 10 uses them.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/highlight.rs apps/desktop/src-tauri/src/lib.rs
git commit -m "feat(desktop): run a highlight session and pass its answers on"
```

---

### Task 10: A selection reading highlights in the app

A selection reading starts a session right after the selection is read; any new reading, the panel closing (`highlight_end`) and quitting end it. The panel sends words with `highlight_word`. A session number keeps a late answer from an ended session away from the panel. A settings change reaches the session at once; turning the setting off ends it and tells the panel notPlaced.

**Files:**
- Modify: `apps/desktop/src-tauri/src/lib.rs`, `apps/desktop/src-tauri/build.rs`, `apps/desktop/src-tauri/capabilities/panel.json`

- [ ] **Step 1: Write the failing tests**

The two new commands must be declared and allowed to the panel only.

In `apps/desktop/src-tauri/src/lib.rs`:

1. Replace:

```rust
        let settings = include_str!("../capabilities/settings.json");
        let welcome = include_str!("../capabilities/welcome.json");
        assert_eq!(allowed(panel), with(&["open_permission_settings"]));
        assert_eq!(allowed(reader), with(&["open_text_file"]));
        assert_eq!(allowed(picker), ["picker_done"]);
```

   With:

```rust
        let settings = include_str!("../capabilities/settings.json");
        let welcome = include_str!("../capabilities/welcome.json");
        assert_eq!(allowed(panel), with(&["highlight_end", "highlight_word", "open_permission_settings"]));
        assert_eq!(allowed(reader), with(&["open_text_file"]));
        assert_eq!(allowed(picker), ["picker_done"]);
```

2. Replace:

```rust
            }
        }
        assert_eq!(commands.len(), 11, "found: {commands:?}");
        let build = include_str!("../build.rs");
        for name in commands {
```

   With:

```rust
            }
        }
        assert_eq!(commands.len(), 13, "found: {commands:?}");
        let build = include_str!("../build.rs");
        for name in commands {
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E "FAILED|test result")`

Expected: `tests::each_window_may_call_only_the_commands_it_uses` and `tests::every_command_is_declared_in_build_rs` FAILED; `test result: FAILED. 85 passed; 2 failed`.

- [ ] **Step 3: Declare and allow the commands**

In `apps/desktop/src-tauri/build.rs`:

1. Replace:

```rust
    "picker_done",
    "open_text_file",
];

```

   With:

```rust
    "picker_done",
    "open_text_file",
    "highlight_word",
    "highlight_end",
];

```

In `apps/desktop/src-tauri/capabilities/panel.json`:

1. Replace:

```json
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "panel",
  "description": "The panel: reads the picked text, saves the voice and speed, and offers System Settings when a permission is missing.",
  "windows": [
    "panel"
```

   With:

```json
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "panel",
  "description": "The panel: reads the picked text, saves the voice and speed, offers System Settings when a permission is missing, and sends the spoken word to the highlight in the app.",
  "windows": [
    "panel"
```

2. Replace:

```json
    "allow-get-settings",
    "allow-update-settings",
    "allow-open-permission-settings"
  ]
}
```

   With:

```json
    "allow-get-settings",
    "allow-update-settings",
    "allow-open-permission-settings",
    "allow-highlight-word",
    "allow-highlight-end"
  ]
}
```

- [ ] **Step 4: Start, feed and end the session**

In `apps/desktop/src-tauri/src/lib.rs`:

1. Replace:

```rust
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
```

   With:

```rust
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::thread;
```

2. Replace:

```rust
use engine::{Engine, EngineStatus};
use helper::{Capture, HelperError, Permissions, Selection};
use paths::Paths;
use placement::{place, Rect};
```

   With:

```rust
use engine::{Engine, EngineStatus};
use helper::{Capture, HelperError, Permissions, Selection};
use highlight::{HighlightSession, HighlightState, Span};
use paths::Paths;
use placement::{place, Rect};
```

3. Replace:

```rust
    /// While the picker is open: the reading it belongs to, ended by picker_done or by closing the picker.
    picking: Mutex<Option<Reading>>,
    /// The menu-bar items that show the two shortcuts.
    read_item: MenuItem<Wry>,
```

   With:

```rust
    /// While the picker is open: the reading it belongs to, ended by picker_done or by closing the picker.
    picking: Mutex<Option<Reading>>,
    /// The reading's highlight in the app it came from, while a selection reading is open in the panel.
    highlight: Mutex<Option<HighlightSession>>,
    /// Counts highlight sessions: an answer from a session that has since ended (or been replaced) isn't passed on.
    highlight_generation: AtomicU64,
    /// The menu-bar items that show the two shortcuts.
    read_item: MenuItem<Wry>,
```

4. Replace:

```rust
}

/// Show the panel next to `anchor` with `text` to read, or with a short notice when there's nothing to read.
fn read_in_panel(app: &AppHandle, text: String, source: String, anchor: Option<Rect>, empty_notice: &str) {
    show_panel(app, anchor);
    if text.trim().is_empty() {
```

   With:

```rust
}

/// Show the panel next to `anchor` with `text` to read, or with a short notice when there's nothing to read. A new
/// reading ends the last one's highlight in the app.
fn read_in_panel(app: &AppHandle, text: String, source: String, anchor: Option<Rect>, empty_notice: &str) {
    end_highlight(app);
    show_panel(app, anchor);
    if text.trim().is_empty() {
```

5. Replace:

```rust
}

// MARK: - the three ways to read

```

   With:

```rust
}

// MARK: - highlighting in the app

/// Highlight the reading of `text` in place, in the app in front, when the setting is on. The session's answers go to
/// the panel as "highlight-state"; one that can't start is NotPlaced, so the panel stays full.
fn start_highlight(app: &AppHandle, text: &str) {
    end_highlight(app);
    let state = app.state::<AppState>();
    let settings = state.settings.lock().unwrap().highlight.clone();
    if !settings.enabled || text.trim().is_empty() {
        return;
    }
    let generation = state.highlight_generation.fetch_add(1, Ordering::SeqCst) + 1;
    let handle = app.clone();
    let on_state = move |answer: HighlightState| {
        if handle.state::<AppState>().highlight_generation.load(Ordering::SeqCst) == generation {
            let _ = handle.emit_to("panel", "highlight-state", answer);
        }
    };
    let started = match &state.paths.helper {
        Ok(helper) => HighlightSession::start(helper, text, &settings, on_state),
        Err(error) => Err(error.clone()),
    };
    match started {
        Ok(session) => *state.highlight.lock().unwrap() = Some(session),
        Err(reason) => {
            let _ = app.emit_to("panel", "highlight-state", HighlightState::NotPlaced { reason });
        }
    }
}

/// End the highlight in the app, if there is one: the helper clears it and exits.
fn end_highlight(app: &AppHandle) {
    let state = app.state::<AppState>();
    state.highlight_generation.fetch_add(1, Ordering::SeqCst);
    let session = state.highlight.lock().unwrap().take();
    if let Some(session) = session {
        session.end();
    }
}

// MARK: - the three ways to read

```

6. Replace:

```rust
    thread::spawn(move || {
        let _reading = reading;
        let helper = app.state::<AppState>().paths.helper.clone();
        match helper::run::<Selection>(&helper, &["selection"]) {
            Ok(selection) => read_in_panel(&app, selection.text, selection.app, selection.bounds, "Nothing selected"),
            Err(error) => report(&app, error),
        }
```

   With:

```rust
    thread::spawn(move || {
        let _reading = reading;
        end_highlight(&app);
        let helper = app.state::<AppState>().paths.helper.clone();
        match helper::run::<Selection>(&helper, &["selection"]) {
            Ok(selection) => {
                let text = selection.text.clone();
                read_in_panel(&app, selection.text, selection.app, selection.bounds, "Nothing selected");
                start_highlight(&app, &text);
            }
            Err(error) => report(&app, error),
        }
```

7. Replace:

```rust
}

#[tauri::command]
fn get_settings(state: State<AppState>) -> Settings {
```

   With:

```rust
}

/// The spoken word and its sentence, from the panel, for the highlight in the app.
#[tauri::command]
fn highlight_word(state: State<AppState>, word: Option<Span>, sentence: Option<Span>) {
    if let Some(session) = state.highlight.lock().unwrap().as_mut() {
        session.word(word, sentence);
    }
}

/// The panel closed: the highlight in the app ends with it.
#[tauri::command]
fn highlight_end(app: AppHandle) {
    end_highlight(&app);
}

#[tauri::command]
fn get_settings(state: State<AppState>) -> Settings {
```

8. Replace:

```rust
    if previous.device != saved.device {
        restart_engine_in_background(&app);
    }
    let _ = app.emit("settings-changed", saved.clone());
```

   With:

```rust
    if previous.device != saved.device {
        restart_engine_in_background(&app);
    }
    if previous.highlight != saved.highlight {
        // A reading under way takes the new style at once; turned off, its highlight ends and the panel goes full.
        if saved.highlight.enabled {
            if let Some(session) = state.highlight.lock().unwrap().as_mut() {
                session.style(&saved.highlight);
            }
        } else if state.highlight.lock().unwrap().is_some() {
            end_highlight(&app);
            let reason = "Highlight in the app is off".to_string();
            let _ = app.emit_to("panel", "highlight-state", HighlightState::NotPlaced { reason });
        }
    }
    let _ = app.emit("settings-changed", saved.clone());
```

9. Replace:

```rust
            picker_done,
            open_text_file,
        ])
        .setup(|app| {
```

   With:

```rust
            picker_done,
            open_text_file,
            highlight_word,
            highlight_end,
        ])
        .setup(|app| {
```

10. Replace:

```rust
                reading: AtomicBool::new(false),
                picking: Mutex::new(None),
                read_item,
                pick_item,
```

   With:

```rust
                reading: AtomicBool::new(false),
                picking: Mutex::new(None),
                highlight: Mutex::new(None),
                highlight_generation: AtomicU64::new(0),
                read_item,
                pick_item,
```

11. Replace:

```rust
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<AppState>().engine.shutdown();
            }
```

   With:

```rust
        .run(|app, event| {
            if let RunEvent::Exit = event {
                end_highlight(app);
                app.state::<AppState>().engine.shutdown();
            }
```

- [ ] **Step 5: Run every Rust test**

Run: `(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E "test result: ok. [1-9]|warning")`

Expected: `test result: ok. 87 passed`, no warnings.

- [ ] **Step 6: Commit**

```bash
git add apps/desktop/src-tauri/src/lib.rs apps/desktop/src-tauri/build.rs apps/desktop/src-tauri/capabilities/panel.json
git commit -m "feat(desktop): a selection reading highlights in the app; the panel sends the spoken word"
```

---

### Task 11: Bar or panel, and the log line

`mode.ts` is the spec's "Bar or panel" as pure functions: a change waits 0.5 s for its state to hold; notPlaced, lost and the user's "Show the text" keep the full panel until the reading ends.

**Files:**
- Create: `apps/desktop/src/panel/mode.ts` (+ `mode.test.ts`)
- Modify: `apps/desktop/src/tauri.ts`, `apps/desktop/src/reading/logbook.ts` (+ `logbook.test.ts`)

- [ ] **Step 1: Write the failing tests**

Create `apps/desktop/src/panel/mode.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { HOLD_MS, onState, onTick, openFull, START } from "./mode";

const placed = { state: "placed", way: "static text", words: 12, unmatched: 0 } as const;
const on = { state: "onScreen" } as const;
const off = { state: "offScreen" } as const;

/** The highlight after `states`, each arriving at its time, then ticked at `now`. */
function after(states: [number, Parameters<typeof onState>[1]][], now: number) {
  let highlight = START;
  for (const [at, state] of states) highlight = onTick(onState(onTick(highlight, at), state, at), at);
  return onTick(highlight, now);
}

describe("the panel's mode", () => {
  it("starts full", () => {
    expect(START.mode).toBe("full");
  });

  it("shrinks to the bar once the placed word has been on screen for the hold", () => {
    expect(after([[0, placed], [10, on]], 10 + HOLD_MS - 1).mode).toBe("full");
    expect(after([[0, placed], [10, on]], 10 + HOLD_MS).mode).toBe("bar");
  });

  it("opens in full while the word is off screen, and shrinks again when it's back", () => {
    const states: [number, typeof placed | typeof on | typeof off][] = [[0, placed], [0, on], [1000, off]];
    expect(after(states, 1000 + HOLD_MS - 1).mode).toBe("bar");
    expect(after(states, 1000 + HOLD_MS).mode).toBe("full");
    expect(after([...states, [2000, on]], 2000 + HOLD_MS).mode).toBe("bar");
  });

  it("doesn't flicker when the word is off screen for less than the hold", () => {
    expect(after([[0, placed], [0, on], [1000, off], [1200, on]], 3000).mode).toBe("bar");
  });

  it("ignores on and off screen before the words are placed", () => {
    expect(after([[0, on]], 5000).mode).toBe("full");
  });

  it("stays full for the rest of the reading once the words couldn't be placed or were lost", () => {
    expect(after([[0, { state: "notPlaced", reason: "none" }], [10, on]], 5000).mode).toBe("full");
    expect(after([[0, placed], [0, on], [1000, { state: "lost", reason: "gone" }], [1100, on]], 5000).mode).toBe("full");
  });

  it("stays full once the user opened the full panel", () => {
    const bar = after([[0, placed], [0, on]], HOLD_MS);
    expect(bar.mode).toBe("bar");
    const opened = openFull(bar);
    expect(opened.mode).toBe("full");
    expect(onTick(onState(opened, on, 1000), 5000).mode).toBe("full");
  });
});
```

In `apps/desktop/src/reading/logbook.test.ts`:

1. Replace:

```ts
import { describe, expect, it } from "vitest";
import { engineRestarted, readingHeader, voiceChange } from "./logbook";

const at = new Date(2026, 9, 23, 11, 5, 2);
```

   With:

```ts
import { describe, expect, it } from "vitest";
import { engineRestarted, highlightNote, readingHeader, voiceChange } from "./logbook";

const at = new Date(2026, 9, 23, 11, 5, 2);
```

2. Replace:

```ts
    expect(engineRestarted(at)).toBe("── 11:05:02 · The speech engine restarted; same text, same place ──");
  });
});
```

   With:

```ts
    expect(engineRestarted(at)).toBe("── 11:05:02 · The speech engine restarted; same text, same place ──");
  });
});

describe("highlightNote", () => {
  it("says how the words were placed in the app, or why not", () => {
    expect(highlightNote(at, { state: "placed", way: "static text", words: 212, unmatched: 3 })).toBe(
      "── 11:05:02 · Highlight in the app: placed with static text (212 words, 3 unmatched) ──",
    );
    expect(highlightNote(at, { state: "notPlaced", reason: "every rectangle is 0×0" })).toBe(
      "── 11:05:02 · Highlight in the app: not placed (every rectangle is 0×0) ──",
    );
    expect(highlightNote(at, { state: "lost", reason: "the app quit" })).toBe("── 11:05:02 · Highlight in the app: lost (the app quit) ──");
  });

  it("leaves on and off screen out of the log", () => {
    expect(highlightNote(at, { state: "onScreen" })).toBeNull();
    expect(highlightNote(at, { state: "offScreen" })).toBeNull();
  });
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `(cd apps/desktop && npx vitest run 2>&1 | grep -E "FAIL|Error" | head -4)`

Expected: `Cannot find module './mode'`, and `highlightNote is not a function`.

- [ ] **Step 3: The types and commands**

In `apps/desktop/src/tauri.ts`:

1. Replace:

```ts
export type PanelPosition = "text" | "pointer" | "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface Settings {
  voice: string;
```

   With:

```ts
export type PanelPosition = "text" | "pointer" | "top-left" | "top-right" | "bottom-left" | "bottom-right";

/** How the spoken word is drawn on the app's text. */
export type HighlightStyle = "fill" | "underline" | "outline";

/** Highlighting the spoken word in place, on the text of the app a selection came from. */
export interface HighlightSettings {
  enabled: boolean;
  style: HighlightStyle;
  /** "#rrggbb". */
  color: string;
  /** A faint band over the current sentence. */
  sentenceBand: boolean;
}

export interface Settings {
  voice: string;
```

2. Replace:

```ts
  autoplay: boolean;
  panelPosition: PanelPosition;
}

export interface Permissions {
```

   With:

```ts
  autoplay: boolean;
  panelPosition: PanelPosition;
  highlight: HighlightSettings;
}

/** Core's Range in the copied text, as the highlight in the app takes it. */
export interface Span {
  start: number;
  end: number;
}

/** What the highlight in the app says ("highlight-state" event). */
export type HighlightState =
  | { state: "placed"; way: string; words: number; unmatched: number }
  | { state: "notPlaced"; reason: string }
  | { state: "onScreen" }
  | { state: "offScreen" }
  | { state: "lost"; reason: string };

export interface Permissions {
```

3. Replace:

```ts
  /** Shows the Open… dialog; null when cancelled. */
  openTextFile: () => invoke<OpenedFile | null>("open_text_file"),
};

```

   With:

```ts
  /** Shows the Open… dialog; null when cancelled. */
  openTextFile: () => invoke<OpenedFile | null>("open_text_file"),
  /** The spoken word and its sentence, for the highlight in the app; null hides that part. */
  highlightWord: (word: Span | null, sentence: Span | null) => invoke<void>("highlight_word", { word, sentence }),
  /** Ends the highlight in the app (the panel closed). */
  highlightEnd: () => invoke<void>("highlight_end"),
};

```

- [ ] **Step 4: Bar or panel**

Create `apps/desktop/src/panel/mode.ts`:

```ts
// Whether the panel shows in full or as the small bar, from what the highlight in the app says (spec:
// docs/superpowers/specs/2026-10-29-in-place-highlight-design.md, "Bar or panel").
import type { HighlightState } from "../tauri";

/** How long the word must stay on (or off) screen before the panel changes, so a quick scroll doesn't flicker it. */
export const HOLD_MS = 500;

export type PanelMode = "full" | "bar";

export interface Highlight {
  mode: PanelMode;
  /** A change waiting for its state to hold: the mode it leads to, and from when. */
  pending: { mode: PanelMode; at: number } | null;
  /** The words are placed in the app. */
  live: boolean;
  /** The words couldn't be placed, were lost, or the user opened the full panel: full until the reading ends. */
  settled: boolean;
}

/** Each reading starts with the full panel. */
export const START: Highlight = { mode: "full", pending: null, live: false, settled: false };

/** The highlight after `state` arrived at `now` (milliseconds). */
export function onState(highlight: Highlight, state: HighlightState, now: number): Highlight {
  if (highlight.settled) return highlight;
  switch (state.state) {
    case "placed":
      return { ...highlight, live: true };
    case "notPlaced":
    case "lost":
      return { mode: "full", pending: null, live: false, settled: true };
    case "onScreen":
    case "offScreen": {
      if (!highlight.live) return highlight;
      const mode = state.state === "onScreen" ? "bar" : "full";
      if (mode === highlight.mode) return { ...highlight, pending: null };
      return { ...highlight, pending: { mode, at: now + HOLD_MS } };
    }
  }
}

/** The highlight at `now`: a pending change whose hold is over takes effect. */
export function onTick(highlight: Highlight, now: number): Highlight {
  if (!highlight.pending || now < highlight.pending.at) return highlight;
  return { ...highlight, mode: highlight.pending.mode, pending: null };
}

/** The user opened the full panel: it stays for the rest of the reading. */
export function openFull(highlight: Highlight): Highlight {
  return { ...highlight, mode: "full", pending: null, settled: true };
}
```

- [ ] **Step 5: The log line**

In `apps/desktop/src/reading/logbook.ts`:

1. Replace:

```ts
// Lines the app adds to the engine log (~/Library/Logs/Voisynk/engine.log, or "Voisynk Dev" under tauri dev), so each
// reading is easy to find among the engine's own lines: a header where a reading starts, and a note when the voice
// changes or the engine restarts.

/** How much of a reading its header quotes. */
```

   With:

```ts
// Lines the app adds to the engine log (~/Library/Logs/Voisynk/engine.log, or "Voisynk Dev" under tauri dev), so each
// reading is easy to find among the engine's own lines: a header where a reading starts, a note when the voice changes
// or the engine restarts, and how the highlight in the app went.
import type { HighlightState } from "../tauri";

/** How much of a reading its header quotes. */
```

2. Replace:

```ts
}

/** The note when the engine restarted under a reading: the same text is made again, read from the same place. */
export function engineRestarted(now: Date): string {
```

   With:

```ts
}

/** The note saying how the highlight in the app went: placed (which way), not placed or lost (why). Null for on and
 * off screen, which change too often to log. */
export function highlightNote(now: Date, state: HighlightState): string | null {
  const said =
    state.state === "placed"
      ? `placed with ${state.way} (${state.words} words, ${state.unmatched} unmatched)`
      : state.state === "notPlaced"
        ? `not placed (${state.reason})`
        : state.state === "lost"
          ? `lost (${state.reason})`
          : null;
  return said && `── ${clock(now)} · Highlight in the app: ${said} ──`;
}

/** The note when the engine restarted under a reading: the same text is made again, read from the same place. */
export function engineRestarted(now: Date): string {
```

- [ ] **Step 6: Run the tests and the typecheck**

```bash
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests  ")
npm run typecheck
```

Expected: `Tests  60 passed (60)`; the typecheck exits 0.

- [ ] **Step 7: Commit**

```bash
git add apps/desktop/src/panel/mode.ts apps/desktop/src/panel/mode.test.ts apps/desktop/src/tauri.ts apps/desktop/src/reading/logbook.ts apps/desktop/src/reading/logbook.test.ts
git commit -m "feat(desktop): bar or full panel from the highlight's states, and its line in the log"
```

---

### Task 12: The bar, the words, and Settings

The panel follows the session's states, sends each word and sentence, and shows the bar: the reading view in `compact` form (play/pause, speed, voice) with "Show the text" (▤) and close. The window keeps the panel's width; its height follows whichever box is shown, measured with its padding (`borderBoxSize`), so the bar is one row high. Settings gets "Highlight in the app".

**Files:**
- Modify: `apps/desktop/src/reading/ReadingView.tsx`, `apps/desktop/src/panel/Panel.tsx`, `apps/desktop/src/app.css`, `apps/desktop/src/settings/SettingsWindow.tsx`, `apps/desktop/src/reading/logbook.test.ts` (a line wrapped)

- [ ] **Step 1: The reading view's compact form**

In `apps/desktop/src/reading/ReadingView.tsx`:

1. Replace:

```tsx
}

/** The text being read, with the moving highlight, click-to-seek, the controls and a status line. */
export function ReadingView({ reading, maxTextHeight }: { reading: Reading; maxTextHeight?: number }) {
  const { reader, state, settings, voices, engine } = reading;
  const textBox = useRef<HTMLDivElement>(null);
```

   With:

```tsx
}

/**
 * The text being read, with the moving highlight, click-to-seek, the controls and a status line. `compact` (the
 * panel's bar, while the word is highlighted in the app) keeps play/pause, speed and voice, and the status line only
 * for a problem.
 */
export function ReadingView({
  reading,
  maxTextHeight,
  compact = false,
}: {
  reading: Reading;
  maxTextHeight?: number;
  compact?: boolean;
}) {
  const { reader, state, settings, voices, engine } = reading;
  const textBox = useRef<HTMLDivElement>(null);
```

2. Replace:

```tsx
  const problem = engineDown || reading.error !== null || state.error !== null;
  return (
    <div className="reading">
      <div className="reading-text" ref={textBox} style={{ maxHeight: maxTextHeight }} onClick={onTextClick}>
        {source}
      </div>
      {/* Always there (empty when all is well), so a screen reader announces what appears in it. */}
      <div role="status">
        {status && (
          <p className={`reading-status${problem ? " problem" : ""}`}>
            {status}
```

   With:

```tsx
  const problem = engineDown || reading.error !== null || state.error !== null;
  return (
    <div className={`reading${compact ? " compact" : ""}`}>
      <div className="reading-text" ref={textBox} style={{ maxHeight: maxTextHeight }} hidden={compact} onClick={onTextClick}>
        {source}
      </div>
      {/* Always there (empty when all is well), so a screen reader announces what appears in it. */}
      <div role="status">
        {status && (!compact || problem) && (
          <p className={`reading-status${problem ? " problem" : ""}`}>
            {status}
```

3. Replace:

```tsx
      </div>
      <div className="reading-controls">
        <button type="button" title="Previous sentence (←)" aria-label="Previous sentence" onClick={() => reader.previousSentence()}>
          ⏮
        </button>
```

   With:

```tsx
      </div>
      <div className="reading-controls">
        <button
          type="button"
          title="Previous sentence (←)"
          aria-label="Previous sentence"
          hidden={compact}
          onClick={() => reader.previousSentence()}
        >
          ⏮
        </button>
```

4. Replace:

```tsx
          {playing ? "⏸" : "▶"}
        </button>
        <button type="button" title="Next sentence (→)" aria-label="Next sentence" onClick={() => reader.nextSentence()}>
          ⏭
        </button>
        <button type="button" title="Stop" aria-label="Stop" onClick={() => reader.stop()}>
          ⏹
        </button>
```

   With:

```tsx
          {playing ? "⏸" : "▶"}
        </button>
        <button
          type="button"
          title="Next sentence (→)"
          aria-label="Next sentence"
          hidden={compact}
          onClick={() => reader.nextSentence()}
        >
          ⏭
        </button>
        <button type="button" title="Stop" aria-label="Stop" hidden={compact} onClick={() => reader.stop()}>
          ⏹
        </button>
```

- [ ] **Step 2: The panel**

In `apps/desktop/src/panel/Panel.tsx`:

1. Replace:

```tsx
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ReadingView } from "../reading/ReadingView";
import { useReading } from "../reading/useReading";
import { commands, type HelperError, type ReadPayload } from "../tauri";

const WIDTH = 420;
const MAX_HEIGHT = 480;

/** The floating panel: reads what was picked in another app, next to it. */
export function Panel() {
  const reading = useReading();
```

   With:

```tsx
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { highlightNote } from "../reading/logbook";
import { ReadingView } from "../reading/ReadingView";
import { useReading } from "../reading/useReading";
import { commands, type HelperError, type HighlightState, type ReadPayload } from "../tauri";
import { onState, onTick, openFull, START, type Highlight } from "./mode";

const WIDTH = 420;
const MAX_HEIGHT = 480;

/**
 * The floating panel: reads what was picked in another app, next to it. While the spoken word is highlighted in that
 * app, the panel is a small bar of controls (mode.ts).
 */
export function Panel() {
  const reading = useReading();
```

2. Replace:

```tsx
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<HelperError | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const panel = getCurrentWindow();
```

   With:

```tsx
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<HelperError | null>(null);
  const [highlight, setHighlight] = useState<Highlight>(START);
  const bar = highlight.mode === "bar" && !notice && !problem;
  const box = useRef<HTMLDivElement>(null);
  const panel = getCurrentWindow();
```

3. Replace:

```tsx
  function close() {
    reading.reader.pause();
    void panel.hide();
  }
```

   With:

```tsx
  function close() {
    reading.reader.pause();
    void commands.highlightEnd();
    void panel.hide();
  }
```

4. Replace:

```tsx
    setNotice(null);
    setProblem(null);
    setSource(payload.source);
    reading.open(payload.text, payload.format, payload.source);
  });

```

   With:

```tsx
    setNotice(null);
    setProblem(null);
    setHighlight(START);
    setSource(payload.source);
    reading.open(payload.text, payload.format, payload.source);
  });

  const onHighlight = useEffectEvent((state: HighlightState) => {
    const note = highlightNote(new Date(), state);
    if (note) void commands.logNote(note);
    setHighlight((current) => onState(current, state, Date.now()));
  });

```

5. Replace:

```tsx
    const stops = [
      listen<ReadPayload>("read", (event) => onRead(event.payload)),
      listen<string>("notice", (event) => {
        setProblem(null);
```

   With:

```tsx
    const stops = [
      listen<ReadPayload>("read", (event) => onRead(event.payload)),
      listen<HighlightState>("highlight-state", (event) => onHighlight(event.payload)),
      listen<string>("notice", (event) => {
        setProblem(null);
```

6. Replace:

```tsx
  });

  // The window follows the panel's height (up to MAX_HEIGHT; the text scrolls inside).
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => {
      void panel.setSize(new LogicalSize(WIDTH, Math.min(Math.ceil(entry.contentRect.height) + 26, MAX_HEIGHT)));
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="panel-box" ref={box}>
```

   With:

```tsx
  });

  // A change waiting for the word to stay on (or off) screen takes effect when the hold is over.
  useEffect(() => {
    if (!highlight.pending) return;
    const timer = setTimeout(() => setHighlight((current) => onTick(current, Date.now())), highlight.pending.at - Date.now());
    return () => clearTimeout(timer);
  }, [highlight.pending]);

  // The spoken word and its sentence go to the highlight in the app. Nothing is sent while Core has no word (starting,
  // buffering), so the last one stays; a word Core couldn't place on the text, and a stopped or finished reading,
  // hide it.
  const { state } = reading;
  const hide = state.status === "empty" || state.status === "loading" || state.status === "stopped" || state.status === "ended";
  const word = hide ? null : state.currentWord?.source;
  const sentence = hide ? null : (state.currentSentence?.source ?? null);
  useEffect(() => {
    if (word === undefined) return;
    void commands.highlightWord(word, sentence).catch(() => {});
  }, [word?.start, word?.end, word === null, sentence?.start, sentence?.end]);

  // The window follows the panel's height (up to MAX_HEIGHT; the text scrolls inside). The bar and the full panel are
  // different boxes, so each is observed in turn.
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => {
      void panel.setSize(new LogicalSize(WIDTH, Math.min(Math.ceil(entry.borderBoxSize[0].blockSize) + 2, MAX_HEIGHT)));
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [bar]);

  if (bar) {
    return (
      <div className="panel-box bar" ref={box}>
        <div className="panel-bar" data-tauri-drag-region>
          <ReadingView reading={reading} compact />
          <button type="button" title="Show the text" aria-label="Show the text" onClick={() => setHighlight(openFull)}>
            ▤
          </button>
          <button type="button" title="Close (Esc)" aria-label="Close" onClick={close}>
            ✕
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="panel-box" ref={box}>
```

In `apps/desktop/src/app.css`:

1. Replace:

```css
.panel-header button { border: none; background: none; padding: 0 2px; font-size: 14px; }
.panel-notice { font-size: 14px; }

/* The reader window */
```

   With:

```css
.panel-header button { border: none; background: none; padding: 0 2px; font-size: 14px; }
.panel-notice { font-size: 14px; }
/* The panel as a bar: while the spoken word is highlighted in the app */
.panel-box.bar { padding: 6px 10px; }
.panel-bar { display: flex; align-items: center; gap: 6px; cursor: grab; }
.panel-bar > button { border: none; background: none; padding: 0 2px; font-size: 14px; }
.reading.compact { flex: 1; }
.reading.compact .reading-controls { margin-top: 0; flex-wrap: nowrap; }
.reading [hidden] { display: none; }

/* The reader window */
```

- [ ] **Step 3: Settings**

In `apps/desktop/src/settings/SettingsWindow.tsx`:

1. Replace:

```tsx
import { engineSummary } from "../reading/setup";
import { settingsActions } from "../reading/statusLine";
import { commands, message, type EngineStatus, type PanelPosition, type Settings, type Shortcuts } from "../tauri";
import { recordKey, shortcutLabel } from "./accelerator";
import { CacheRow } from "./CacheRow";
```

   With:

```tsx
import { engineSummary } from "../reading/setup";
import { settingsActions } from "../reading/statusLine";
import {
  commands,
  message,
  type EngineStatus,
  type HighlightSettings,
  type HighlightStyle,
  type PanelPosition,
  type Settings,
  type Shortcuts,
} from "../tauri";
import { recordKey, shortcutLabel } from "./accelerator";
import { CacheRow } from "./CacheRow";
```

2. Replace:

```tsx
];

const SHORTCUTS: { key: keyof Shortcuts; label: string }[] = [
  { key: "readSelection", label: "Read selection" },
```

   With:

```tsx
];

const STYLES: { value: HighlightStyle; label: string }[] = [
  { value: "fill", label: "Fill" },
  { value: "underline", label: "Underline" },
  { value: "outline", label: "Outline" },
];

const SHORTCUTS: { key: keyof Shortcuts; label: string }[] = [
  { key: "readSelection", label: "Read selection" },
```

3. Replace:

```tsx
];

/** Settings: the two shortcuts, where the engine runs, its speech cache, launch at login, and the permissions. */
export function SettingsWindow() {
  const [settings, setSettings] = useState<Settings | null>(null);
```

   With:

```tsx
];

/**
 * Settings: the two shortcuts, reading, the highlight in the app, where the engine runs, its speech cache, launch at
 * login, and the permissions.
 */
export function SettingsWindow() {
  const [settings, setSettings] = useState<Settings | null>(null);
```

4. Replace:

```tsx
    // On a rejection, "settings-changed" brings back what was saved.
    commands.updateSettings(next).then(show, (err) => setProblem(message(err)));
  }

```

   With:

```tsx
    // On a rejection, "settings-changed" brings back what was saved.
    commands.updateSettings(next).then(show, (err) => setProblem(message(err)));
  }

  function saveHighlight(changes: Partial<HighlightSettings>) {
    if (latest.current) save({ highlight: { ...latest.current.highlight, ...changes } });
  }

```

5. Replace:

```tsx
      </div>

      <h2>Speech engine</h2>
      <div className="settings-row">
```

   With:

```tsx
      </div>

      <h2>Highlight in the app</h2>
      <div className="settings-row">
        <label>
          <input
            type="checkbox"
            checked={settings.highlight.enabled}
            onChange={(e) => saveHighlight({ enabled: e.target.checked })}
          />{" "}
          Highlight the spoken word in the app the text came from
        </label>
      </div>
      <div className="settings-row">
        <label htmlFor="highlight-style">Style</label>
        <select
          id="highlight-style"
          value={settings.highlight.style}
          disabled={!settings.highlight.enabled}
          onChange={(e) => saveHighlight({ style: e.target.value as HighlightStyle })}
        >
          {STYLES.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="settings-row">
        <label htmlFor="highlight-color">Colour</label>
        <input
          id="highlight-color"
          type="color"
          value={settings.highlight.color}
          disabled={!settings.highlight.enabled}
          onChange={(e) => saveHighlight({ color: e.target.value })}
        />
      </div>
      <div className="settings-row">
        <label>
          <input
            type="checkbox"
            checked={settings.highlight.sentenceBand}
            disabled={!settings.highlight.enabled}
            onChange={(e) => saveHighlight({ sentenceBand: e.target.checked })}
          />{" "}
          Show a band over the sentence being read
        </label>
      </div>

      <h2>Speech engine</h2>
      <div className="settings-row">
```

In `apps/desktop/src/reading/logbook.test.ts` (a long line wrapped):

1. Replace:

```ts
      "── 11:05:02 · Highlight in the app: not placed (every rectangle is 0×0) ──",
    );
    expect(highlightNote(at, { state: "lost", reason: "the app quit" })).toBe("── 11:05:02 · Highlight in the app: lost (the app quit) ──");
  });

```

   With:

```ts
      "── 11:05:02 · Highlight in the app: not placed (every rectangle is 0×0) ──",
    );
    expect(highlightNote(at, { state: "lost", reason: "the app quit" })).toBe(
      "── 11:05:02 · Highlight in the app: lost (the app quit) ──",
    );
  });

```

- [ ] **Step 4: Typecheck, test and build**

```bash
npm run typecheck
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests  " && npx vite build 2>&1 | tail -1)
```

Expected: the typecheck exits 0; `Tests  60 passed (60)`; `✓ built in …`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src
git commit -m "feat(desktop): the panel's bar while the word is highlighted in the app, and the highlight settings"
```

---

### Task 13: The check on the Mac, and the decision record

- [ ] **Step 1: Build the helper and start the app**

The app in development runs the helper's release build if there is one, else the debug build, so build the release one:

```bash
(cd adapters/macos && swift build -c release 2>&1 | tail -1)
(cd apps/desktop && npm run tauri dev)
```

- [ ] **Step 2: The user checks each case**

The user runs each with the read-selection shortcut, and says what they saw:

| # | Where | Expected |
| --- | --- | --- |
| 1 | TextEdit, a paragraph with a wrapped line | The panel opens, then becomes the bar; the spoken word is filled in yellow on TextEdit's text, the sentence banded on each of its lines. |
| 2 | Safari, a paragraph | The same (text markers). |
| 3 | Chrome, a paragraph | The same (static text). |
| 4 | The VS Code editor (screen-reader mode on, `editor.editContext` left on) | The same (static text). |
| 5 | Any of those: scroll the word out of the window, then back | The full panel opens about 0.5 s after it leaves; the bar returns about 0.5 s after it's back. |
| 6 | Switch to another app whose window covers the text | The full panel opens; the highlight doesn't show over the other app. |
| 7 | Brave on a page opened before anything asked it for positions | The full panel all along; the engine log says "Highlight in the app: not placed (…)". |
| 8 | Settings › Highlight in the app: underline, then outline, another colour, the band off, during a reading | Each applies at once. |
| 9 | Settings: highlighting off, then read a selection | The full panel only, as before this feature. |
| 10 | The bar's ▤, and ✕ | ▤ opens the full panel for the rest of the reading; ✕ closes it and the highlight goes. |

Anything that doesn't behave as expected is fixed (with a test where it's pure logic) and recorded below the plan's header in a "What changed while executing" table, as in the earlier plans.

- [ ] **Step 3: The decision record**

Add §25 to `TECHNICAL_DECISION.md`, after §24, from what the check showed: what's highlighted in place and how (the three ways, the session, the bar), what stays in the panel (and the OCR and screen-picker steps to come), and what's still open (a fresh Chrome's switch, asking browsers early, Brave's 0×0 pages).

- [ ] **Step 4: Commit**

```bash
git add TECHNICAL_DECISION.md docs/superpowers/plans/2026-10-29-in-place-highlight.md
git commit -m "docs: in-place highlighting for selections, §25"
```
