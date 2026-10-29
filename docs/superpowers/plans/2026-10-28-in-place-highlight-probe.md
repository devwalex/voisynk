# In-Place Highlighting Probe Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A standalone probe that measures, app by app, whether Voisynk can highlight each spoken word on the original text: it asks the app for every selected word's rectangle (and Vision for every recognised word's box), outlines them on screen, and writes a JSON report per run that becomes `FINDINGS.md`.

**Architecture:**
- **`experiments/in-place-highlight/`** is its own Swift package that depends on `adapters/macos` by path. It ships nothing; the app and the helper's commands don't change.
- **`ProbeCore`** (unit-tested, no screen or permissions): matching the copied text's words to the app's text (`Words.swift`), the rectangle checks, coordinate conversion and timing figures (`Measure.swift`), and the report's shape and file name (`Report.swift`).
- **`probe`** (the command, checked by running it): the Accessibility calls for plain ranges and text markers (`Accessibility.swift`), the helper's ⌘C copy (`Copy.swift`), the outline overlay (`Overlay.swift`), `probe words` with `--follow` (`WordsCommand.swift`), `probe ocr` (`OCRCommand.swift`) and the argument parsing (`main.swift`).
- **`adapters/macos/Package.swift`** gains a library product for `VoisynkMacCore`, which a path dependency needs. That is its only change.

**Tech Stack:** Swift 6 (tools 6.0, macOS 15.2), XCTest, ApplicationServices (Accessibility), AppKit, ScreenCaptureKit, Vision.

**Spec:** `docs/superpowers/specs/2026-10-28-in-place-highlight-probe-design.md`.

**Commits:** use the messages given. Do **not** add a `Co-Authored-By` trailer or any other attribution.

**Every code block was run in a prototype:**
- Each task's commit was checked on its own: the probe's tests and the helper's tests pass, and `swift build` gives no warnings.
- Each "Expected: FAIL" below is the real output of the task's new tests, run before the code they test.
- File contents are given whole. The few edits to existing files are exact "Replace … with …" pairs; each `Replace` text appears exactly once in its file.
- The probe was run live on the developer's Mac against TextEdit: `words` outlined all 21 words exactly on them (checked on a screenshot), `--follow 2` made 20 polls, and `ocr` outlined every word in the window exactly. The clipboard came back unchanged. Those notes are in `FINDINGS.md` (Task 6).

**Running commands:** every `swift` command below runs from the directory named in it. `swift test` prints its summary twice (the bundle and "All tests"); the counts below are the last line.

---

## File map

| File | Task | Responsibility |
| --- | --- | --- |
| `adapters/macos/Package.swift` | 1 | a library product for `VoisynkMacCore` |
| `experiments/in-place-highlight/Package.swift` | 1 | the probe's package: `ProbeCore`, `probe`, `ProbeCoreTests` |
| `…/Sources/ProbeCore/Words.swift` (+ `WordsTests.swift`) | 1 | words of the copied text, matched to the app's text |
| `…/Sources/ProbeCore/Measure.swift` (+ `MeasureTests.swift`) | 2 | rectangle checks, coordinates, timing figures |
| `…/Sources/ProbeCore/Report.swift` (+ `ReportTests.swift`) | 3 | the report's shape, its JSON and its file name |
| `…/Sources/probe/Accessibility.swift`, `Copy.swift`, `Overlay.swift`, `WordsCommand.swift`, `main.swift` | 4 | `probe words` and `--follow` |
| `…/Sources/probe/OCRCommand.swift`, `main.swift` | 5 | `probe ocr` |
| `…/FINDINGS.md`, the spec | 6 | the findings' frame and the spec's updates |
| `…/reports/*.json`, `FINDINGS.md` | 7 | the user's runs and the findings |

`…` is `experiments/in-place-highlight`. Test counts: probe 7 (Task 1) → 21 (Task 2) → 23 (Task 3); the helper's 16 don't change.

---

### Task 0: Worktree and baseline

No commit.

- [ ] **Step 1: Create the worktree**

From `/Users/usmansalami/projects/voisynk`:

```bash
git worktree add .worktrees/probe -b feature/in-place-probe main
cd .worktrees/probe
(cd adapters/macos && swift test 2>&1 | grep "Executed" | tail -1)
```

Expected: `Executed 16 tests, with 0 failures (0 unexpected)`.

The cache work (4c) runs at the same time in `.worktrees/cache`. This branch touches none of its files.

---

### Task 1: The package, and matching words

**Files:**
- Modify: `adapters/macos/Package.swift`
- Create: `experiments/in-place-highlight/Package.swift`, `Sources/probe/main.swift`, `Sources/ProbeCore/Words.swift`
- Test: `experiments/in-place-highlight/Tests/ProbeCoreTests/WordsTests.swift`

Words are runs of non-whitespace in the copied text (the reading's source, which Core's word ranges point into). Ranges are in UTF-16 units throughout, as Accessibility's `CFRange`, `NSString` and Core's JavaScript strings count. Matching steps through both texts together, skipping whitespace on either side, so "perception.\n\nThe" in the copy matches "perception.The" in an app that runs paragraphs together. The first difference stops the matching: every word from there on has no range.

- [ ] **Step 1: Give the helper's package a library product**

In `adapters/macos/Package.swift`, replace:

```swift
    platforms: [.macOS("15.2")],
    targets: [
```

with:

```swift
    platforms: [.macOS("15.2")],
    products: [
        // For the in-place highlighting probe (experiments/in-place-highlight), which reuses the pure logic.
        .library(name: "VoisynkMacCore", targets: ["VoisynkMacCore"]),
    ],
    targets: [
```

- [ ] **Step 2: Create the probe's package**

Create `experiments/in-place-highlight/Package.swift`:

```swift
// swift-tools-version:6.0
import PackageDescription

let package = Package(
    name: "in-place-highlight-probe",
    platforms: [.macOS("15.2")],
    dependencies: [.package(path: "../../adapters/macos")],
    targets: [
        // The pure logic, tested without the screen or permissions.
        .target(name: "ProbeCore", dependencies: [.product(name: "VoisynkMacCore", package: "macos")]),
        // The command: Accessibility, ⌘C, Vision, the overlay, the report.
        .executableTarget(
            name: "probe", dependencies: ["ProbeCore", .product(name: "VoisynkMacCore", package: "macos")]),
        .testTarget(name: "ProbeCoreTests", dependencies: ["ProbeCore"]),
    ]
)
```

Create `experiments/in-place-highlight/Sources/probe/main.swift` (Task 4 replaces it):

```swift
// probe: measures, app by app, whether Voisynk can highlight each word on the original text.
// See docs/superpowers/specs/2026-10-28-in-place-highlight-probe-design.md.
print("Usage: probe words [--delay 3] [--follow 10] | ocr [--delay 3] [--rect x,y,width,height]")
```

Create `experiments/in-place-highlight/Sources/ProbeCore/Words.swift` with the types only:

```swift
import Foundation

/// A range of text in UTF-16 units, as Accessibility (`CFRange`), `NSString` and Core's JavaScript strings count.
public struct TextRange: Codable, Equatable {
    public var start: Int
    public var length: Int

    public init(start: Int, length: Int) {
        self.start = start
        self.length = length
    }
}

/// A word: a run of non-whitespace in the copied text, and where it is in that text.
public struct Word: Equatable {
    public var text: String
    public var range: TextRange

    public init(text: String, range: TextRange) {
        self.text = text
        self.range = range
    }
}

/// How the copied text compares with the app's own text for the selection.
public struct TextMatch: Codable, Equatable {
    /// "exact", "whitespace only" or "different".
    public var kind: String
    /// For "different": the first difference's offset in the copied text, and the text around it in each, with
    /// "|" where they part.
    public var offset: Int?
    public var copied: String?
    public var app: String?

    public init(kind: String, offset: Int? = nil, copied: String? = nil, app: String? = nil) {
        self.kind = kind
        self.offset = offset
        self.copied = copied
        self.app = app
    }
}
```

- [ ] **Step 3: Write the failing tests**

Create `experiments/in-place-highlight/Tests/ProbeCoreTests/WordsTests.swift`:

```swift
import XCTest
@testable import ProbeCore

final class WordsTests: XCTestCase {
    func testSplitsAtWhitespaceWithUTF16Ranges() {
        XCTAssertEqual(words(in: " Hi,  café\nnaïve 👋x "), [
            Word(text: "Hi,", range: TextRange(start: 1, length: 3)),
            Word(text: "café", range: TextRange(start: 6, length: 4)),
            Word(text: "naïve", range: TextRange(start: 11, length: 5)),
            Word(text: "👋x", range: TextRange(start: 17, length: 3)),  // the emoji is 2 UTF-16 units
        ])
        XCTAssertEqual(words(in: " \n "), [])
    }

    func testTheSameTextIsAnExactMatch() {
        let match = matchWords(copied: "one two", app: "one two")
        XCTAssertEqual(match.match, TextMatch(kind: "exact"))
        XCTAssertEqual(match.ranges, [TextRange(start: 0, length: 3), TextRange(start: 4, length: 3)])
    }

    func testLineBreaksAgainstNoSpaceMatchOnWhitespaceOnly() {
        // The app's text runs the paragraphs together; the copy keeps the line break.
        let match = matchWords(copied: "the perception.\n\nThe three steps", app: "the perception.The three  steps")
        XCTAssertEqual(match.match, TextMatch(kind: "whitespace only"))
        XCTAssertEqual(match.ranges, [
            TextRange(start: 0, length: 3), TextRange(start: 4, length: 11), TextRange(start: 15, length: 3),
            TextRange(start: 19, length: 5), TextRange(start: 26, length: 5),
        ])
    }

    func testAWordSplitInTheAppsTextSpansTheGap() {
        // "perception.The" in the copy is two words in neither text, but its characters still line up.
        let match = matchWords(copied: "perception.The end", app: "perception. The end")
        XCTAssertEqual(match.match, TextMatch(kind: "whitespace only"))
        XCTAssertEqual(match.ranges, [TextRange(start: 0, length: 15), TextRange(start: 16, length: 3)])
    }

    func testADifferenceStopsTheMatchAndIsReportedWithContext() {
        let match = matchWords(copied: "read the docs now", app: "read the dogs now")
        XCTAssertEqual(match.match, TextMatch(kind: "different", offset: 11, copied: "read the do|cs now", app: "read the do|gs now"))
        XCTAssertEqual(match.ranges, [TextRange(start: 0, length: 4), TextRange(start: 5, length: 3), nil, nil])
    }

    func testTheAppsTextEndingEarlyIsADifference() {
        let match = matchWords(copied: "one two", app: "one")
        XCTAssertEqual(match.match.kind, "different")
        XCTAssertEqual(match.match.offset, 4)
        XCTAssertEqual(match.ranges, [TextRange(start: 0, length: 3), nil])
    }

    func testExtraTextInTheAppIsADifference() {
        let match = matchWords(copied: "one", app: "one two")
        XCTAssertEqual(match.match.kind, "different")
        XCTAssertEqual(match.match.offset, 3)
        XCTAssertEqual(match.ranges, [TextRange(start: 0, length: 3)])
    }
}
```

- [ ] **Step 4: Run them to see them fail**

Run: `cd experiments/in-place-highlight && swift test 2>&1 | grep "error:" | head -3`

Expected: FAIL, the functions don't exist yet:

```
experiments/in-place-highlight/Tests/ProbeCoreTests/WordsTests.swift:6:24: error: cannot find 'words' in scope
   |                        `- error: cannot find 'words' in scope
experiments/in-place-highlight/Tests/ProbeCoreTests/WordsTests.swift:12:24: error: cannot find 'words' in scope
```

- [ ] **Step 5: Write the matching**

Replace the whole of `experiments/in-place-highlight/Sources/ProbeCore/Words.swift` with:

```swift
import Foundation

/// A range of text in UTF-16 units, as Accessibility (`CFRange`), `NSString` and Core's JavaScript strings count.
public struct TextRange: Codable, Equatable {
    public var start: Int
    public var length: Int

    public init(start: Int, length: Int) {
        self.start = start
        self.length = length
    }
}

/// A word: a run of non-whitespace in the copied text, and where it is in that text.
public struct Word: Equatable {
    public var text: String
    public var range: TextRange

    public init(text: String, range: TextRange) {
        self.text = text
        self.range = range
    }
}

/// How the copied text compares with the app's own text for the selection.
public struct TextMatch: Codable, Equatable {
    /// "exact", "whitespace only" or "different".
    public var kind: String
    /// For "different": the first difference's offset in the copied text, and the text around it in each, with
    /// "|" where they part.
    public var offset: Int?
    public var copied: String?
    public var app: String?

    public init(kind: String, offset: Int? = nil, copied: String? = nil, app: String? = nil) {
        self.kind = kind
        self.offset = offset
        self.copied = copied
        self.app = app
    }
}

/// The words of `text`, in order.
public func words(in text: String) -> [Word] {
    let units = Array(text.utf16)
    var found: [Word] = []
    var start: Int?
    for index in 0...units.count {
        let atWord = index < units.count && !isWhitespace(units[index])
        if atWord, start == nil { start = index }
        if !atWord, let begin = start {
            found.append(Word(text: String(utf16CodeUnits: Array(units[begin..<index]), count: index - begin),
                              range: TextRange(start: begin, length: index - begin)))
            start = nil
        }
    }
    return found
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
              span.allSatisfy({ appIndex[$0] != nil })
        else { return nil }
        return TextRange(start: first, length: last - first + 1)
    }

    let match: TextMatch
    if copied == app {
        match = TextMatch(kind: "exact")
    } else if let (i, j) = difference {
        match = TextMatch(kind: "different", offset: i, copied: context(left, at: i), app: context(right, at: j))
    } else {
        match = TextMatch(kind: "whitespace only")
    }
    return (match, ranges)
}

/// Up to 12 units each side of `index`, with "|" at `index`.
func context(_ units: [UInt16], at index: Int) -> String {
    let before = Array(units[max(0, index - 12)..<index])
    let after = Array(units[index..<min(units.count, index + 12)])
    return String(decoding: before, as: UTF16.self) + "|" + String(decoding: after, as: UTF16.self)
}

/// Whether a UTF-16 unit is whitespace (a surrogate half never is).
func isWhitespace(_ unit: UInt16) -> Bool {
    guard let scalar = Unicode.Scalar(unit) else { return false }
    return scalar.properties.isWhitespace
}
```

- [ ] **Step 6: Run the tests**

Run: `cd experiments/in-place-highlight && swift test 2>&1 | grep "Executed" | tail -1`

Expected: PASS:

```
	 Executed 7 tests, with 0 failures (0 unexpected)
```

- [ ] **Step 7: Check the helper still builds and passes**

Run: `cd adapters/macos && swift test 2>&1 | grep "Executed" | tail -1 && swift build -c release --arch arm64 2>&1 | tail -1`

Expected: `Executed 16 tests, with 0 failures (0 unexpected)`, then `Build complete!`. The app's packaging (`apps/desktop/scripts/package.sh`) runs that same release build.

- [ ] **Step 8: Commit**

```bash
git add adapters/macos/Package.swift experiments/in-place-highlight
git commit -m "feat(probe): the probe's package, and matching the copied words to the app's text"
```

---

### Task 2: Rectangle checks, coordinates and timings

**Files:**
- Create: `experiments/in-place-highlight/Sources/ProbeCore/Measure.swift`
- Test: `experiments/in-place-highlight/Tests/ProbeCoreTests/MeasureTests.swift`

The checks catch rectangles that look plausible but aren't: missing or zero, off every screen, outside the app's window (1 pt of slack), shared by several words (an app returning the line's or the element's rectangle for any range), an implausible height (under 0.5 × or over 3 × the median), or a word wrapped onto two lines (over 1.5 × the median).

Coordinates: Accessibility gives global points with a top-left origin at the main screen's top-left; AppKit's windows use a bottom-left origin at the main screen's bottom-left. `appKitRect` flips with the main screen's height, `localRect` moves into one screen's overlay window, and `accessibilityBounds` turns a screen's frame the other way, for the checks.

- [ ] **Step 1: Write the failing tests**

Create `experiments/in-place-highlight/Tests/ProbeCoreTests/MeasureTests.swift`:

```swift
import CoreGraphics
import VoisynkMacCore
import XCTest
@testable import ProbeCore

/// A word's rectangle on a line 20 pt tall.
private func rect(_ x: Double, _ y: Double, width: Double = 40, height: Double = 20) -> Bounds {
    Bounds(x: x, y: y, width: width, height: height)
}

final class RectChecksTests: XCTestCase {
    let screen = Bounds(x: 0, y: 0, width: 1000, height: 800)
    let window = Bounds(x: 100, y: 100, width: 600, height: 400)

    func testGoodRectanglesPassEveryCheck() {
        let checks = checkRects([rect(110, 110), rect(160, 110), rect(110, 140)], screens: [screen], window: window)
        XCTAssertEqual(checks, RectChecks(words: 3))
    }

    func testCountsMissingAndZeroRectangles() {
        let checks = checkRects(
            [nil, rect(110, 110, width: 0), rect(160, 110), rect(210, 110)], screens: [screen], window: window)
        XCTAssertEqual(checks.missing, 1)
        XCTAssertEqual(checks.zero, 1)
        XCTAssertEqual(checks.shared, 0)
    }

    func testCountsRectanglesOffEveryScreenAndOutsideTheWindow() {
        let checks = checkRects([rect(110, 110), rect(1200, 110), rect(50, 110)], screens: [screen], window: window)
        XCTAssertEqual(checks.offScreen, 1)  // its middle is right of the screen
        XCTAssertEqual(checks.outsideWindow, 2)
    }

    func testAWindowEdgeWithinAPointStillCountsAsInside() {
        let checks = checkRects([rect(99.5, 100, height: 20)], screens: [screen], window: window)
        XCTAssertEqual(checks.outsideWindow, 0)
    }

    func testOutsideTheWindowIsNotCheckedWithoutAWindow() {
        XCTAssertEqual(checkRects([rect(50, 50)], screens: [screen], window: nil).outsideWindow, 0)
    }

    func testCountsWordsThatShareARectangle() {
        // An app that returns the line's rectangle for any range.
        let line = rect(110, 110, width: 300)
        let checks = checkRects([line, line, line, rect(110, 140)], screens: [screen], window: window)
        XCTAssertEqual(checks.shared, 3)
    }

    func testFlagsImplausibleHeightsAndWrappedWords() {
        let heights: [Double] = [20, 20, 20, 20, 8, 34, 70]
        let rects = heights.enumerated().map { rect(110 + Double($0.offset) * 45, 110, height: $0.element) }
        let checks = checkRects(rects, screens: [screen], window: window)
        XCTAssertEqual(checks.implausibleHeight, 2)  // 8 is under 0.5 × 20, 70 is over 3 × 20
        XCTAssertEqual(checks.wrapped, 2)  // 34 and 70 are over 1.5 × 20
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

    func testTurnsAScreenFrameIntoAccessibilitysSpace() {
        XCTAssertEqual(accessibilityBounds(of: CGRect(x: 0, y: 1080, width: 1512, height: 982), mainScreenHeight: 1080),
                       Bounds(x: 0, y: -982, width: 1512, height: 982))
        XCTAssertEqual(accessibilityBounds(of: CGRect(x: 0, y: 0, width: 1920, height: 1080), mainScreenHeight: 1080),
                       Bounds(x: 0, y: 0, width: 1920, height: 1080))
    }
}

final class TimingTests: XCTestCase {
    func testMedianPercentileAndTotal() {
        let figures = timingFigures(milliseconds: [5, 1, 3, 2, 4, 100, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19])
        XCTAssertEqual(figures, TimingFigures(count: 20, medianMs: 10.5, p95Ms: 19, totalMs: 290))
    }

    func testAnOddCountsMedianIsTheMiddle() {
        XCTAssertEqual(timingFigures(milliseconds: [3, 1, 2])?.medianMs, 2)
        XCTAssertEqual(timingFigures(milliseconds: [3, 1, 2])?.p95Ms, 3)
    }

    func testNoTimings() {
        XCTAssertNil(timingFigures(milliseconds: []))
    }
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd experiments/in-place-highlight && swift test 2>&1 | grep "error:" | head -3`

Expected: FAIL:

```
experiments/in-place-highlight/Tests/ProbeCoreTests/MeasureTests.swift:16:22: error: cannot find 'checkRects' in scope
    |                      `- error: cannot find 'checkRects' in scope
experiments/in-place-highlight/Tests/ProbeCoreTests/MeasureTests.swift:17:32: error: cannot find 'RectChecks' in scope
```

- [ ] **Step 3: Write the checks, coordinates and timings**

Create `experiments/in-place-highlight/Sources/ProbeCore/Measure.swift`:

```swift
import CoreGraphics
import VoisynkMacCore

/// How many words' rectangles fail each check. A word can fail several.
public struct RectChecks: Codable, Equatable {
    public var words: Int
    /// No rectangle at all (the call failed, or the word didn't match the app's text).
    public var missing = 0
    /// Zero in width or height.
    public var zero = 0
    /// Its middle isn't on any screen.
    public var offScreen = 0
    /// Not inside the app's focused window (1 pt of slack).
    public var outsideWindow = 0
    /// Exactly the same as another word's rectangle: the app gave the line's or the element's instead.
    public var shared = 0
    /// Under 0.5 × or over 3 × the median height.
    public var implausibleHeight = 0
    /// Over 1.5 × the median height: probably a word wrapped onto two lines.
    public var wrapped = 0

    public init(words: Int) {
        self.words = words
    }
}

/// Check each word's rectangle. `screens` and `window` are in Accessibility's space (global points, top-left).
public func checkRects(_ rects: [Bounds?], screens: [Bounds], window: Bounds?) -> RectChecks {
    var checks = RectChecks(words: rects.count)
    let present = rects.compactMap { $0 }.filter { $0.width > 0 && $0.height > 0 }
    let heights = present.map(\.height).sorted()
    let median = heights.isEmpty ? 0 : heights[heights.count / 2]
    for rect in rects {
        guard let rect else {
            checks.missing += 1
            continue
        }
        guard rect.width > 0, rect.height > 0 else {
            checks.zero += 1
            continue
        }
        let middle = CGPoint(x: rect.x + rect.width / 2, y: rect.y + rect.height / 2)
        if !screens.contains(where: { cgRect($0).contains(middle) }) { checks.offScreen += 1 }
        if let window, !cgRect(window).insetBy(dx: -1, dy: -1).contains(cgRect(rect)) { checks.outsideWindow += 1 }
        if present.filter({ $0 == rect }).count > 1 { checks.shared += 1 }
        if rect.height < 0.5 * median || rect.height > 3 * median { checks.implausibleHeight += 1 }
        if rect.height > 1.5 * median { checks.wrapped += 1 }
    }
    return checks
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
    Bounds(x: frame.minX, y: mainScreenHeight - frame.maxY, width: frame.width, height: frame.height)
}

/// How long the calls took.
public struct TimingFigures: Codable, Equatable {
    public var count: Int
    public var medianMs: Double
    /// The 95th percentile, by nearest rank.
    public var p95Ms: Double
    public var totalMs: Double

    public init(count: Int, medianMs: Double, p95Ms: Double, totalMs: Double) {
        self.count = count
        self.medianMs = medianMs
        self.p95Ms = p95Ms
        self.totalMs = totalMs
    }
}

/// The figures for some calls' times, in milliseconds; nil for none.
public func timingFigures(milliseconds: [Double]) -> TimingFigures? {
    guard !milliseconds.isEmpty else { return nil }
    let sorted = milliseconds.sorted()
    let middle = sorted.count / 2
    let median = sorted.count % 2 == 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
    let rank = Int((0.95 * Double(sorted.count)).rounded(.up))
    return TimingFigures(count: sorted.count, medianMs: median, p95Ms: sorted[rank - 1],
                         totalMs: sorted.reduce(0, +))
}
```

- [ ] **Step 4: Run the tests**

Run: `cd experiments/in-place-highlight && swift test 2>&1 | grep "Executed" | tail -1`

Expected: PASS:

```
	 Executed 21 tests, with 0 failures (0 unexpected)
```

- [ ] **Step 5: Commit**

```bash
git add experiments/in-place-highlight
git commit -m "feat(probe): rectangle checks, screen coordinates and timing figures"
```

---

### Task 3: The report

**Files:**
- Create: `experiments/in-place-highlight/Sources/ProbeCore/Report.swift`
- Test: `experiments/in-place-highlight/Tests/ProbeCoreTests/ReportTests.swift`

One report per run, `reports/<app>-<kind>-<yyyy-mm-dd-hhmmss>.json` (`kind` is `words`, `follow` or `ocr`), pretty-printed with sorted keys. Each way of getting positions has its own words, text match, checks and timings, so two ways in one app can be compared. Missing values (no answer yet, an exact match's difference) are left out of the JSON.

- [ ] **Step 1: Write the failing tests**

Create `experiments/in-place-highlight/Tests/ProbeCoreTests/ReportTests.swift`:

```swift
import Foundation
import VoisynkMacCore
import XCTest
@testable import ProbeCore

final class ReportTests: XCTestCase {
    func testFileNameHasTheAppTheKindAndTheTime() {
        let date = Date(timeIntervalSince1970: 1_793_196_306)  // 2026-10-28 14:05:06 UTC
        let utc = TimeZone(identifier: "UTC")!
        XCTAssertEqual(reportFileName(app: "Google Chrome", kind: "words", date: date, timeZone: utc),
                       "google-chrome-words-2026-10-28-140506.json")
        XCTAssertEqual(reportFileName(app: "Visual Studio Code", kind: "follow", date: date, timeZone: utc),
                       "visual-studio-code-follow-2026-10-28-140506.json")
        XCTAssertEqual(reportFileName(app: "", kind: "ocr", date: date, timeZone: utc),
                       "app-ocr-2026-10-28-140506.json")
    }

    func testTheReportRoundTripsAndLeavesOutWhatIsMissing() throws {
        var way = WayReport(name: "plain ranges", result: "works")
        way.textMatch = TextMatch(kind: "exact")
        way.words = [WordEntry(text: "Hi", copiedRange: TextRange(start: 0, length: 2),
                               appRange: TextRange(start: 10, length: 2), rect: Bounds(x: 1, y: 2, width: 3, height: 4))]
        let report = ProbeReport(
            kind: "words", date: "2026-10-28 14:05:06",
            app: AppInfo(name: "TextEdit", bundleID: "com.apple.TextEdit", version: "1.20", role: "AXTextArea", subrole: ""),
            switchUsed: "none", text: "Hi", ways: [way])

        let data = try reportJSON(report)
        XCTAssertEqual(try JSONDecoder().decode(ProbeReport.self, from: data), report)
        let json = String(decoding: data, as: UTF8.self)
        XCTAssertFalse(json.contains("\"answer\""))  // not answered yet
        XCTAssertFalse(json.contains("\"offset\""))  // an exact match has no difference
        XCTAssertTrue(json.contains("\"switchUsed\" : \"none\""))
    }
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd experiments/in-place-highlight && swift test 2>&1 | grep "error:" | head -3`

Expected: FAIL:

```
experiments/in-place-highlight/Tests/ProbeCoreTests/ReportTests.swift:10:24: error: cannot find 'reportFileName' in scope
   |                        `- error: cannot find 'reportFileName' in scope
experiments/in-place-highlight/Tests/ProbeCoreTests/ReportTests.swift:12:24: error: cannot find 'reportFileName' in scope
```

- [ ] **Step 3: Write the report**

Create `experiments/in-place-highlight/Sources/ProbeCore/Report.swift`:

```swift
import Foundation
import VoisynkMacCore

/// One run's report, written to `reports/` as pretty-printed JSON.
public struct ProbeReport: Codable, Equatable {
    /// "words", "follow" or "ocr".
    public var kind: String
    /// When the run started, as yyyy-MM-dd HH:mm:ss local time.
    public var date: String
    public var app: AppInfo
    /// "none", "AXManualAccessibility" or "AXEnhancedUserInterface": the switch set on the app before the run.
    public var switchUsed: String
    /// The copied text (or, for OCR, the recognised text) that the words come from.
    public var text: String
    public var ways: [WayReport]
    public var follow: FollowStats?
    /// The user's answer to "Were the outlines on the words?": "y", "n" or "partly".
    public var answer: String?
    public var note: String?

    public init(kind: String, date: String, app: AppInfo, switchUsed: String, text: String, ways: [WayReport]) {
        self.kind = kind
        self.date = date
        self.app = app
        self.switchUsed = switchUsed
        self.text = text
        self.ways = ways
    }
}

public struct AppInfo: Codable, Equatable {
    public var name: String
    public var bundleID: String
    public var version: String
    /// The focused element's role and subrole, as Accessibility gives them.
    public var role: String
    public var subrole: String

    public init(name: String, bundleID: String, version: String, role: String, subrole: String) {
        self.name = name
        self.bundleID = bundleID
        self.version = version
        self.role = role
        self.subrole = subrole
    }
}

/// One way of getting positions: "plain ranges", "text markers" or "ocr".
public struct WayReport: Codable, Equatable {
    public var name: String
    /// "works" (text and at least one rectangle), "fails" (a call failed: see `error`) or "not supported".
    public var result: String
    public var error: String?
    /// For text markers: how each word's marker range was made, "AXTextMarkerForIndex" or "walked".
    public var wordRanges: String?
    /// Time spent before asking for any word's rectangle: walking the text markers, or Vision's recognition.
    public var setupMs: Double?
    public var textMatch: TextMatch?
    public var unmatchedWords = 0
    public var checks: RectChecks?
    public var timing: TimingFigures?
    public var words: [WordEntry] = []

    public init(name: String, result: String, error: String? = nil) {
        self.name = name
        self.result = result
        self.error = error
    }
}

public struct WordEntry: Codable, Equatable {
    public var text: String
    /// Where the word is in the report's `text`.
    public var copiedRange: TextRange
    /// Where it is in the app's text (Accessibility's offsets); nil when it didn't match.
    public var appRange: TextRange?
    public var rect: Bounds?

    public init(text: String, copiedRange: TextRange, appRange: TextRange?, rect: Bounds?) {
        self.text = text
        self.copiedRange = copiedRange
        self.appRange = appRange
        self.rect = rect
    }
}

/// What `--follow` saw while the user scrolled, resized or moved the window.
public struct FollowStats: Codable, Equatable {
    public var seconds: Double
    public var polls: Int
    /// Polls in which any word's rectangle was different from the poll before.
    public var pollsWithChanges: Int
    /// The longest one poll took, asking for every word's rectangle.
    public var longestPollMs: Double

    public init(seconds: Double, polls: Int, pollsWithChanges: Int, longestPollMs: Double) {
        self.seconds = seconds
        self.polls = polls
        self.pollsWithChanges = pollsWithChanges
        self.longestPollMs = longestPollMs
    }
}

/// `<app>-<kind>-<yyyy-mm-dd-hhmmss>.json`, the app's name in lowercase with runs of other characters as "-".
public func reportFileName(app: String, kind: String, date: Date, timeZone: TimeZone = .current) -> String {
    let slug = app.lowercased().replacingOccurrences(of: "[^a-z0-9]+", with: "-", options: .regularExpression)
        .trimmingCharacters(in: CharacterSet(charactersIn: "-"))
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = timeZone
    formatter.dateFormat = "yyyy-MM-dd-HHmmss"
    return "\(slug.isEmpty ? "app" : slug)-\(kind)-\(formatter.string(from: date)).json"
}

/// The report as pretty-printed JSON, keys sorted.
public func reportJSON(_ report: ProbeReport) throws -> Data {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
    return try encoder.encode(report)
}
```

- [ ] **Step 4: Run the tests**

Run: `cd experiments/in-place-highlight && swift test 2>&1 | grep "Executed" | tail -1`

Expected: PASS:

```
	 Executed 23 tests, with 0 failures (0 unexpected)
```

- [ ] **Step 5: Commit**

```bash
git add experiments/in-place-highlight
git commit -m "feat(probe): the report, its JSON and its file name"
```

---

### Task 4: `probe words` and `--follow`

**Files:**
- Create: `experiments/in-place-highlight/Sources/probe/Accessibility.swift`, `Copy.swift`, `Overlay.swift`, `WordsCommand.swift`
- Modify: `experiments/in-place-highlight/Sources/probe/main.swift` (replaced whole)

No unit tests: this is the part that needs the screen, Accessibility and a real app, and the user's runs in Task 7 check it. The build must give no warnings.

How `probe words` runs:
1. Waits `--delay` seconds (default 3) so the user can switch to the app, then reads the selection as the helper does: the app's own ⌘C copy with the clipboard restored, or Accessibility's selected text when the copy gives nothing.
2. Tries both ways on the focused element:
   - **Plain ranges:** `AXSelectedTextRange`, the app's text from `AXStringForRange` (or `AXSelectedText`), then `AXBoundsForRange` for each matched word's range (offset by the selection's start).
   - **Text markers:** `AXSelectedTextMarkerRange` and `AXStringForTextMarkerRange`; each word's marker range from `AXTextMarkerForIndex` (with the selection start's `AXIndexForTextMarker`), or else by walking `AXNextTextMarkerForTextMarker` one character at a time (the walk's time is `setupMs`); then `AXBoundsForTextMarkerRange`.
3. When neither way gets the app's text, sets `AXManualAccessibility` (Electron) on the app, waits 0.5 s and tries again; then the same with `AXEnhancedUserInterface` (Chrome). A switch that doesn't help is set back to false at once; the one that helped is set back to false when the run ends.
4. Prints one line per way, outlines every rectangle (green plain ranges, blue text markers) for 5 s, or with `--follow N` asks again every 100 ms for N seconds and redraws when anything changed.
5. Asks "Were the outlines on the words? y / n / partly" and for an optional note, then writes the report to `reports/` in the current directory.

Notes for the implementer:
- `AppKit` has its own `TextRange`, so the command spells the probe's as `ProbeCore.TextRange`.
- The overlay windows only draw while the main run loop runs: `pump(_:)` runs it for a time. `NSApplication.shared.setActivationPolicy(.accessory)` in `main.swift` keeps the probe out of the Dock, and `orderFrontRegardless()` shows the windows without taking the focus from the app being probed.
- `Copy.swift` is a copy of the helper's `copySelection` (`adapters/macos/Sources/voisynk-mac/main.swift`), which lives in the helper's executable and can't be imported.

- [ ] **Step 1: The Accessibility calls and the two ways**

Create `experiments/in-place-highlight/Sources/probe/Accessibility.swift`:

```swift
import AppKit
import ApplicationServices
import ProbeCore
import VoisynkMacCore

// MARK: - Calls

/// An attribute's value, or the error.
func attribute(_ element: AXUIElement, _ name: String) -> (CFTypeRef?, AXError) {
    var value: CFTypeRef?
    let error = AXUIElementCopyAttributeValue(element, name as CFString, &value)
    return (error == .success ? value : nil, error)
}

/// A parameterized attribute's value, or the error.
func parameterized(_ element: AXUIElement, _ name: String, _ parameter: CFTypeRef) -> (CFTypeRef?, AXError) {
    var value: CFTypeRef?
    let error = AXUIElementCopyParameterizedAttributeValue(element, name as CFString, parameter, &value)
    return (error == .success ? value : nil, error)
}

func stringAttribute(_ element: AXUIElement, _ name: String) -> String {
    attribute(element, name).0 as? String ?? ""
}

/// The focused element of an app, or nil.
func focusedElement(of application: AXUIElement) -> AXUIElement? {
    guard let value = attribute(application, kAXFocusedUIElementAttribute).0,
          CFGetTypeID(value) == AXUIElementGetTypeID()
    else { return nil }
    return (value as! AXUIElement)
}

/// The frame of the window an element is in, in Accessibility's space.
func windowBounds(of element: AXUIElement) -> Bounds? {
    windowFrame(attribute(element, kAXWindowAttribute).0)
}

/// The frame of an app's focused window, in Accessibility's space.
func focusedWindowBounds(of application: AXUIElement) -> Bounds? {
    windowFrame(attribute(application, kAXFocusedWindowAttribute).0)
}

/// A window element's frame, from its position and size.
func windowFrame(_ value: CFTypeRef?) -> Bounds? {
    guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    let window = value as! AXUIElement
    var position = CGPoint.zero, size = CGSize.zero
    guard let positionValue = attribute(window, kAXPositionAttribute).0,
          let sizeValue = attribute(window, kAXSizeAttribute).0,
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

/// "not supported" for the errors that mean the app doesn't offer this, "fails" for the rest.
func result(for error: AXError) -> String {
    switch error {
    case .attributeUnsupported, .parameterizedAttributeUnsupported, .noValue, .actionUnsupported: "not supported"
    default: "fails"
    }
}

/// An Accessibility error's name, for the report.
func name(_ error: AXError) -> String {
    switch error {
    case .success: "success"
    case .failure: "failure"
    case .illegalArgument: "illegalArgument"
    case .invalidUIElement: "invalidUIElement"
    case .invalidUIElementObserver: "invalidUIElementObserver"
    case .cannotComplete: "cannotComplete"
    case .attributeUnsupported: "attributeUnsupported"
    case .actionUnsupported: "actionUnsupported"
    case .notificationUnsupported: "notificationUnsupported"
    case .notImplemented: "notImplemented"
    case .notificationAlreadyRegistered: "notificationAlreadyRegistered"
    case .notificationNotRegistered: "notificationNotRegistered"
    case .apiDisabled: "apiDisabled"
    case .noValue: "noValue"
    case .parameterizedAttributeUnsupported: "parameterizedAttributeUnsupported"
    case .notEnoughPrecision: "notEnoughPrecision"
    @unknown default: "AXError \(error.rawValue)"
    }
}

/// Milliseconds since `start`.
func milliseconds(since start: UInt64) -> Double {
    Double(DispatchTime.now().uptimeNanoseconds - start) / 1_000_000
}

// MARK: - Ways

/// One way of asking for positions, set up for the current selection.
struct Located {
    var report: WayReport
    /// Asks again for every word's rectangle (nil for a word that didn't match), for `--follow`.
    var rectangles: () -> [Bounds?]
    /// Whether this way got the app's text for the selection.
    var hasText: Bool
}

/// Fill in a way's words, text match, checks and timing from each word's rectangle.
func finish(_ report: inout WayReport, words: [Word], match: TextMatch, ranges: [ProbeCore.TextRange?], rects: [Bounds?],
            times: [Double], screens: [Bounds], window: Bounds?) {
    report.textMatch = match
    report.unmatchedWords = ranges.filter { $0 == nil }.count
    report.words = zip(words, zip(ranges, rects)).map {
        WordEntry(text: $0.text, copiedRange: $0.range, appRange: $1.0, rect: $1.1)
    }
    report.checks = checkRects(rects, screens: screens, window: window)
    report.timing = timingFigures(milliseconds: times)
}

/// Plain ranges: `AXSelectedTextRange`, `AXStringForRange` and `AXBoundsForRange`.
func plainRanges(_ element: AXUIElement, text: String, screens: [Bounds], window: Bounds?) -> Located {
    var report = WayReport(name: "plain ranges", result: "works")
    let (rangeValue, rangeError) = attribute(element, kAXSelectedTextRangeAttribute)
    var selection = CFRange()
    guard let rangeValue, CFGetTypeID(rangeValue) == AXValueGetTypeID(),
          AXValueGetValue(rangeValue as! AXValue, .cfRange, &selection)
    else {
        report.result = result(for: rangeError)
        report.error = "AXSelectedTextRange: \(name(rangeError))"
        return Located(report: report, rectangles: { [] }, hasText: false)
    }
    var (stringValue, stringError) = parameterized(element, kAXStringForRangeParameterizedAttribute, rangeValue)
    if stringValue as? String == nil {
        stringValue = attribute(element, kAXSelectedTextAttribute).0
    }
    guard let appText = stringValue as? String, !appText.isEmpty else {
        report.result = result(for: stringError)
        report.error = "AXStringForRange: \(name(stringError))"
        return Located(report: report, rectangles: { [] }, hasText: false)
    }

    let words = ProbeCore.words(in: text)
    let (match, ranges) = matchWords(copied: text, app: appText)
    let absolute = ranges.map { range in
        range.map { CFRange(location: selection.location + $0.start, length: $0.length) }
    }
    var lastError = AXError.success
    func ask() -> ([Bounds?], [Double]) {
        var rects: [Bounds?] = [], times: [Double] = []
        for range in absolute {
            guard var range, let parameter = AXValueCreate(.cfRange, &range) else {
                rects.append(nil)
                continue
            }
            let start = DispatchTime.now().uptimeNanoseconds
            let (value, error) = parameterized(element, kAXBoundsForRangeParameterizedAttribute, parameter)
            times.append(milliseconds(since: start))
            if error != .success { lastError = error }
            rects.append(bounds(from: value))
        }
        return (rects, times)
    }
    let (rects, times) = ask()
    finish(&report, words: words, match: match, ranges: ranges, rects: rects, times: times, screens: screens,
           window: window)
    if !rects.contains(where: { $0 != nil }) {
        report.result = lastError == .success ? "fails" : result(for: lastError)
        report.error = "AXBoundsForRange: \(lastError == .success ? "no rectangles" : name(lastError))"
    }
    return Located(report: report, rectangles: { ask().0 }, hasText: true)
}

/// Text markers: `AXSelectedTextMarkerRange`, `AXStringForTextMarkerRange` and `AXBoundsForTextMarkerRange`. Each
/// word's marker range comes from `AXTextMarkerForIndex`, or else from walking the markers one character at a time.
func textMarkers(_ element: AXUIElement, text: String, screens: [Bounds], window: Bounds?) -> Located {
    var report = WayReport(name: "text markers", result: "works")
    let (selectionValue, selectionError) = attribute(element, "AXSelectedTextMarkerRange")
    guard let selectionValue, CFGetTypeID(selectionValue) == AXTextMarkerRangeGetTypeID() else {
        report.result = result(for: selectionError)
        report.error = "AXSelectedTextMarkerRange: \(name(selectionError))"
        return Located(report: report, rectangles: { [] }, hasText: false)
    }
    let selection = selectionValue as! AXTextMarkerRange
    let (stringValue, stringError) = parameterized(element, "AXStringForTextMarkerRange", selection)
    guard let appText = stringValue as? String, !appText.isEmpty else {
        report.result = result(for: stringError)
        report.error = "AXStringForTextMarkerRange: \(name(stringError))"
        return Located(report: report, rectangles: { [] }, hasText: false)
    }

    let words = ProbeCore.words(in: text)
    let (match, ranges) = matchWords(copied: text, app: appText)
    let start = AXTextMarkerRangeCopyStartMarker(selection)

    // A marker for each offset in the app's text: by index where the app supports it, else by walking.
    var marker: (Int) -> AXTextMarker?
    let startIndex = (parameterized(element, "AXIndexForTextMarker", start).0 as? NSNumber)?.intValue
    let byIndex: (Int) -> AXTextMarker? = { offset in
        guard let startIndex,
              let value = parameterized(element, "AXTextMarkerForIndex", NSNumber(value: startIndex + offset)).0,
              CFGetTypeID(value) == AXTextMarkerGetTypeID()
        else { return nil }
        return (value as! AXTextMarker)
    }
    if byIndex(0) != nil {
        report.wordRanges = "AXTextMarkerForIndex"
        marker = byIndex
    } else {
        report.wordRanges = "walked"
        let walkStart = DispatchTime.now().uptimeNanoseconds
        var walked: [AXTextMarker] = [start]
        for _ in 0..<appText.utf16.count {
            guard let value = parameterized(element, "AXNextTextMarkerForTextMarker", walked[walked.count - 1]).0,
                  CFGetTypeID(value) == AXTextMarkerGetTypeID()
            else { break }
            walked.append(value as! AXTextMarker)
        }
        report.setupMs = milliseconds(since: walkStart)
        marker = { $0 < walked.count ? walked[$0] : nil }
    }

    var lastError = AXError.success
    var made: [AXTextMarkerRange?] = []  // each word's marker range, made once and asked again by --follow
    var times: [Double] = []
    for range in ranges {
        let begin = DispatchTime.now().uptimeNanoseconds
        guard let range, let from = marker(range.start), let to = marker(range.start + range.length) else {
            made.append(nil)
            continue
        }
        made.append(AXTextMarkerRangeCreate(kCFAllocatorDefault, from, to))
        times.append(milliseconds(since: begin))  // completed below with the rectangle's call
    }
    func ask(timing: Bool) -> [Bounds?] {
        var rects: [Bounds?] = []
        var index = 0
        for range in made {
            guard let range else {
                rects.append(nil)
                continue
            }
            let begin = DispatchTime.now().uptimeNanoseconds
            let (value, error) = parameterized(element, "AXBoundsForTextMarkerRange", range)
            if timing { times[index] += milliseconds(since: begin) }
            index += 1
            if error != .success { lastError = error }
            rects.append(bounds(from: value))
        }
        return rects
    }
    let rects = ask(timing: true)
    finish(&report, words: words, match: match, ranges: ranges, rects: rects, times: times, screens: screens,
           window: window)
    if !rects.contains(where: { $0 != nil }) {
        report.result = lastError == .success ? "fails" : result(for: lastError)
        report.error = "AXBoundsForTextMarkerRange: \(lastError == .success ? "no rectangles" : name(lastError))"
    }
    return Located(report: report, rectangles: { ask(timing: false) }, hasText: true)
}
```

- [ ] **Step 2: The copy**

Create `experiments/in-place-highlight/Sources/probe/Copy.swift`:

```swift
import AppKit
import VoisynkMacCore

// A copy of the helper's ⌘C copy (adapters/macos/Sources/voisynk-mac/main.swift), so the probe reads the
// selection exactly as the app does.

/// How often to check the clipboard while waiting.
let copyPollInterval: TimeInterval = 0.02

/// Copy the selection with ⌘C and read it, then put the clipboard back exactly as it was. "" when nothing was copied.
func copySelection(waitingUpTo wait: TimeInterval) -> String {
    let pasteboard = NSPasteboard.general
    let saved = snapshot(pasteboard)
    let before = pasteboard.changeCount

    let source = CGEventSource(stateID: .combinedSessionState)
    let keyC: CGKeyCode = 8
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: source, virtualKey: keyC, keyDown: down)
        event?.flags = .maskCommand
        event?.post(tap: .cghidEventTap)
    }
    let deadline = Date().addingTimeInterval(wait)
    while pasteboard.changeCount == before, Date() < deadline {
        Thread.sleep(forTimeInterval: copyPollInterval)
    }
    guard pasteboard.changeCount != before else { return "" }
    // The app may clear the clipboard before it writes to it, so keep trying until the text is there.
    var text = pasteboard.string(forType: .string)
    while text == nil, Date() < deadline {
        Thread.sleep(forTimeInterval: copyPollInterval)
        text = pasteboard.string(forType: .string)
    }

    restore(saved, to: pasteboard)
    return text ?? ""
}
```

- [ ] **Step 3: The overlay**

Create `experiments/in-place-highlight/Sources/probe/Overlay.swift`:

```swift
import AppKit
import ProbeCore
import VoisynkMacCore

/// A rectangle to outline, in Accessibility's space, and its colour.
struct Outline {
    var rect: Bounds
    var color: NSColor
}

/// The colour of each way's outlines.
func color(for way: String) -> NSColor {
    switch way {
    case "plain ranges": .systemGreen
    case "text markers": .systemBlue
    default: .systemOrange
    }
}

/// One transparent window over each screen that outlines words. It ignores the mouse and shows on every Space and
/// over full-screen apps, like the app's panel.
@MainActor
final class Overlay {
    private var windows: [(NSWindow, OutlineView)] = []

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
            let view = OutlineView(frame: NSRect(origin: .zero, size: screen.frame.size))
            window.contentView = view
            window.orderFrontRegardless()
            windows.append((window, view))
        }
    }

    func show(_ outlines: [Outline]) {
        let mainHeight = NSScreen.screens.first?.frame.height ?? 0
        for (window, view) in windows {
            view.outlines = outlines.map { (localRect(appKitRect($0.rect, mainScreenHeight: mainHeight), in: window.frame), $0.color) }
            view.needsDisplay = true
        }
    }

    func close() {
        for (window, _) in windows { window.orderOut(nil) }
        windows = []
    }
}

final class OutlineView: NSView {
    var outlines: [(CGRect, NSColor)] = []

    override func draw(_ dirtyRect: NSRect) {
        for (rect, color) in outlines where rect.intersects(bounds) {
            color.setStroke()
            let path = NSBezierPath(rect: rect.insetBy(dx: 0.5, dy: 0.5))
            path.lineWidth = 1
            path.stroke()
        }
    }
}

/// Run the main run loop for `seconds`, so the overlay draws, without leaving the main thread.
@MainActor
func pump(_ seconds: Double) {
    RunLoop.current.run(until: Date(timeIntervalSinceNow: seconds))
}

/// The outlines for each way's rectangles.
func outlines(_ ways: [(String, [Bounds?])]) -> [Outline] {
    ways.flatMap { way, rects in rects.compactMap { $0 }.map { Outline(rect: $0, color: color(for: way)) } }
}

/// Every screen's frame in Accessibility's space, for the rectangle checks.
@MainActor
func screenBounds() -> [Bounds] {
    let mainHeight = NSScreen.screens.first?.frame.height ?? 0
    return NSScreen.screens.map { accessibilityBounds(of: $0.frame, mainScreenHeight: mainHeight) }
}
```

- [ ] **Step 4: The command**

Create `experiments/in-place-highlight/Sources/probe/WordsCommand.swift`:

```swift
import AppKit
import ApplicationServices
import ProbeCore
import VoisynkMacCore

/// The switches that make Chromium build its Accessibility tree: Electron's first (no side effects), then Chrome's.
let switches = ["AXManualAccessibility", "AXEnhancedUserInterface"]

/// `probe words`: every word's rectangle in every way the app supports, outlined; with `follow`, asked again every
/// 100 ms for that many seconds.
@MainActor
func runWords(delay: Double, follow: Double?) throws -> URL {
    guard AXIsProcessTrusted() else { throw Failure.terminalAccessibility }
    print("Select text, then switch to its app. Reading the selection in \(String(format: "%g", delay)) s…")
    pump(delay)

    guard let app = NSWorkspace.shared.frontmostApplication else { throw Failure("No app is in front.") }
    let date = Date()
    let application = AXUIElementCreateApplication(app.processIdentifier)
    AXUIElementSetMessagingTimeout(application, 1.0)  // a hung app must not block the probe for ~6 s

    var text = copySelection(waitingUpTo: 1.5)
    if text.isEmpty, let element = focusedElement(of: application) {
        text = stringAttribute(element, kAXSelectedTextAttribute)
    }
    guard !text.isEmpty else { throw Failure("Nothing selected.") }

    let screens = screenBounds()
    func locate() -> (AXUIElement?, [Located]) {
        guard let element = focusedElement(of: application) else { return (nil, []) }
        let window = windowBounds(of: element)
        return (element, [plainRanges(element, text: text, screens: screens, window: window),
                          textMarkers(element, text: text, screens: screens, window: window)])
    }
    var (element, ways) = locate()
    var switchUsed = "none"
    if !ways.contains(where: \.hasText) {
        for name in switches where AXUIElementSetAttributeValue(application, name as CFString, kCFBooleanTrue) == .success {
            pump(0.5)  // let the app build its tree
            (element, ways) = locate()
            if ways.contains(where: \.hasText) {
                switchUsed = name
                break
            }
            AXUIElementSetAttributeValue(application, name as CFString, kCFBooleanFalse)
        }
    }
    defer {
        if switchUsed != "none" { AXUIElementSetAttributeValue(application, switchUsed as CFString, kCFBooleanFalse) }
    }

    var report = ProbeReport(
        kind: follow == nil ? "words" : "follow", date: reportDate(date), app: appInfo(app, element: element),
        switchUsed: switchUsed, text: text, ways: ways.map(\.report))
    for way in report.ways { printSummary(way) }

    let overlay = Overlay()
    var current = ways.map { ($0.report.name, $0.report.words.map(\.rect)) }
    overlay.show(outlines(current))
    if let follow {
        print("Following for \(String(format: "%g", follow)) s: scroll, resize or move the window.")
        var stats = FollowStats(seconds: follow, polls: 0, pollsWithChanges: 0, longestPollMs: 0)
        let end = Date(timeIntervalSinceNow: follow)
        while Date() < end {
            let start = DispatchTime.now().uptimeNanoseconds
            let next = ways.map { ($0.report.name, $0.hasText ? $0.rectangles() : []) }
            let took = milliseconds(since: start)
            stats.polls += 1
            stats.longestPollMs = max(stats.longestPollMs, took)
            if next.map(\.1) != current.map(\.1) {
                stats.pollsWithChanges += 1
                current = next
                overlay.show(outlines(current))
            }
            pump(max(0.001, 0.1 - took / 1000))
        }
        report.follow = stats
        print("\(stats.polls) polls, \(stats.pollsWithChanges) with changes, the longest \(format(stats.longestPollMs)) ms.")
    } else {
        pump(5)
    }
    overlay.close()
    pump(0.05)  // let the overlay disappear before the question
    return try save(report, date: date, appName: app.localizedName ?? "")
}

/// The app's name, bundle ID and version, and the focused element's role and subrole.
func appInfo(_ app: NSRunningApplication, element: AXUIElement?) -> AppInfo {
    let version = app.bundleURL.flatMap { Bundle(url: $0)?.infoDictionary?["CFBundleShortVersionString"] as? String }
    return AppInfo(
        name: app.localizedName ?? "", bundleID: app.bundleIdentifier ?? "", version: version ?? "",
        role: element.map { stringAttribute($0, kAXRoleAttribute) } ?? "",
        subrole: element.map { stringAttribute($0, kAXSubroleAttribute) } ?? "")
}

/// One line per way in the terminal.
func printSummary(_ way: WayReport) {
    var line = "\(way.name): \(way.result)"
    if let error = way.error { line += " (\(error))" }
    if let match = way.textMatch { line += ", text \(match.kind)" }
    if let checks = way.checks { line += ", \(checks.words - checks.missing) of \(checks.words) rectangles" }
    if let timing = way.timing { line += ", \(format(timing.medianMs)) ms a word" }
    if let ranges = way.wordRanges { line += ", ranges \(ranges)" }
    print(line)
}

func format(_ milliseconds: Double) -> String {
    String(format: "%.2f", milliseconds)
}

func reportDate(_ date: Date) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd HH:mm:ss"
    return formatter.string(from: date)
}

/// Ask whether the outlines were on the words, then write the report to `reports/` in the current directory.
func save(_ report: ProbeReport, date: Date, appName: String) throws -> URL {
    var report = report
    var answer = ""
    while !["y", "n", "partly"].contains(answer) {
        print("Were the outlines on the words? y / n / partly: ", terminator: "")
        answer = (readLine() ?? "n").trimmingCharacters(in: .whitespaces).lowercased()
    }
    report.answer = answer
    print("A note (Return for none): ", terminator: "")
    let note = (readLine() ?? "").trimmingCharacters(in: .whitespaces)
    report.note = note.isEmpty ? nil : note

    let folder = URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent("reports")
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appendingPathComponent(reportFileName(app: appName, kind: report.kind, date: date))
    try reportJSON(report).write(to: file)
    return file
}

extension Failure {
    static let terminalAccessibility = Failure(
        "The terminal app running the probe needs Accessibility: System Settings › Privacy & Security › Accessibility.",
        code: "accessibility")
    static let terminalScreenRecording = Failure(
        "The terminal app running the probe needs Screen Recording: System Settings › Privacy & Security › Screen Recording.",
        code: "screen-recording")
}
```

Replace the whole of `experiments/in-place-highlight/Sources/probe/main.swift` with:

```swift
// probe: measures, app by app, whether Voisynk can highlight each word on the original text.
// See docs/superpowers/specs/2026-10-28-in-place-highlight-probe-design.md.
//   probe words [--delay 3] [--follow 10]      every word's rectangle in the selection, outlined
// Each run writes a report to reports/ in the current directory, after asking whether the outlines were right.
// Exit codes: 0 success; 2 a permission is missing; 1 any other failure.
import AppKit
import VoisynkMacCore

let usage = "Usage: probe words [--delay 3] [--follow 10]"

/// The value after `flag`, if it's there.
func option(_ flag: String, in arguments: [String]) -> String? {
    guard let index = arguments.firstIndex(of: flag), index + 1 < arguments.count else { return nil }
    return arguments[index + 1]
}

/// A number of seconds above 0 after `flag`, or `fallback` when the flag is absent.
func seconds(_ flag: String, in arguments: [String], fallback: Double?) throws -> Double? {
    guard arguments.contains(flag) else { return fallback }
    guard let value = option(flag, in: arguments).flatMap(Double.init), value > 0, value.isFinite else {
        throw Failure("\(flag) needs a number of seconds above 0.")
    }
    return value
}

let arguments = Array(CommandLine.arguments.dropFirst())
NSApplication.shared.setActivationPolicy(.accessory)  // no Dock icon, and the app in front keeps the focus
do {
    let delay = try seconds("--delay", in: arguments, fallback: 3) ?? 3
    let file: URL
    switch arguments.first {
    case "words":
        file = try runWords(delay: delay, follow: try seconds("--follow", in: arguments, fallback: nil))
    default:
        throw Failure(usage)
    }
    print("Report: \(file.path)")
} catch let failure as Failure {
    FileHandle.standardError.write(Data((failure.error + "\n").utf8))
    exit(failure.exitCode)
} catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(1)
}
```

- [ ] **Step 5: Build and check the arguments**

Run:

```bash
cd experiments/in-place-highlight
swift build 2>&1 | grep -E "warning|error" ; swift build 2>&1 | tail -1
.build/debug/probe; echo "exit $?"
.build/debug/probe words --delay x; echo "exit $?"
swift test 2>&1 | grep "Executed" | tail -1
```

Expected: no warnings or errors, then:

```
Build complete!
Usage: probe words [--delay 3] [--follow 10]
exit 1
--delay needs a number of seconds above 0.
exit 1
	 Executed 23 tests, with 0 failures (0 unexpected)
```

Don't run `probe words` itself here: it posts ⌘C to whatever app is in front. The live runs are Task 7's.

- [ ] **Step 6: Commit**

```bash
git add experiments/in-place-highlight
git commit -m "feat(probe): probe words outlines each word's rectangle, with --follow"
```

---

### Task 5: `probe ocr`

**Files:**
- Create: `experiments/in-place-highlight/Sources/probe/OCRCommand.swift`
- Modify: `experiments/in-place-highlight/Sources/probe/main.swift` (replaced whole)

`probe ocr [--delay 3] [--rect x,y,w,h]` captures the front app's focused window (`kAXFocusedWindowAttribute`), or the rectangle given, and takes Vision's box for each word: `VNRecognizedText.boundingBox(for:)` over each word's range in each recognised line. Vision's boxes are normalised with a bottom-left origin, so they're scaled into the captured area's points. The report's `text` is the recognised lines joined with "\n", its one way is `ocr` (outlined in orange), and `setupMs` is the recognition's time. It needs Screen Recording, and Accessibility to find the window when there's no `--rect`.

- [ ] **Step 1: The command**

Create `experiments/in-place-highlight/Sources/probe/OCRCommand.swift`:

```swift
import AppKit
import ApplicationServices
import ProbeCore
import ScreenCaptureKit
import Vision
import VoisynkMacCore

/// `probe ocr`: Vision's box for each word in `rect`, or in the front app's focused window when there's no `rect`.
@MainActor
func runOCR(delay: Double, rect: Bounds?) async throws -> URL {
    guard CGPreflightScreenCaptureAccess() else {
        _ = CGRequestScreenCaptureAccess()  // shows macOS's prompt the first time
        throw Failure.terminalScreenRecording
    }
    if rect == nil, !AXIsProcessTrusted() { throw Failure.terminalAccessibility }
    print("Switch to the app to read. Capturing in \(String(format: "%g", delay)) s…")
    pump(delay)

    guard let app = NSWorkspace.shared.frontmostApplication else { throw Failure("No app is in front.") }
    let date = Date()
    let application = AXUIElementCreateApplication(app.processIdentifier)
    AXUIElementSetMessagingTimeout(application, 1.0)
    let element = focusedElement(of: application)
    let window = focusedWindowBounds(of: application)
    guard let area = rect ?? window else {
        throw Failure("\(app.localizedName ?? "The app in front") reports no window: use --rect.")
    }

    let image: CGImage
    do {
        image = try await SCScreenshotManager.captureImage(
            in: CGRect(x: area.x, y: area.y, width: area.width, height: area.height))
    } catch let error as SCStreamError where error.code == .userDeclined {
        throw Failure.terminalScreenRecording
    }

    var way = WayReport(name: "ocr", result: "works")
    let recognizeStart = DispatchTime.now().uptimeNanoseconds
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
    way.setupMs = milliseconds(since: recognizeStart)

    // Each line's words, with their boxes; the report's text is the lines joined with "\n".
    var text = ""
    var entries: [WordEntry] = []
    var times: [Double] = []
    for observation in request.results ?? [] {
        guard let candidate = observation.topCandidates(1).first else { continue }
        if !text.isEmpty { text += "\n" }
        let base = text.utf16.count
        let line = candidate.string
        for word in ProbeCore.words(in: line) {
            let utf16 = line.utf16
            let lower = utf16.index(utf16.startIndex, offsetBy: word.range.start)
            let upper = utf16.index(lower, offsetBy: word.range.length)
            let start = DispatchTime.now().uptimeNanoseconds
            let box = try? candidate.boundingBox(for: lower..<upper)?.boundingBox
            times.append(milliseconds(since: start))
            // Vision's boxes are normalised with a bottom-left origin; turn them into screen points.
            let rect = box.map {
                Bounds(x: area.x + $0.minX * area.width, y: area.y + (1 - $0.maxY) * area.height,
                       width: $0.width * area.width, height: $0.height * area.height)
            }
            let range = ProbeCore.TextRange(start: base + word.range.start, length: word.range.length)
            entries.append(WordEntry(text: word.text, copiedRange: range, appRange: nil, rect: rect))
        }
        text += line
    }
    way.words = entries
    way.checks = checkRects(entries.map(\.rect), screens: screenBounds(), window: window)
    way.timing = timingFigures(milliseconds: times)
    if !entries.contains(where: { $0.rect != nil }) {
        way.result = "fails"
        way.error = entries.isEmpty ? "no text found" : "no word boxes"
    }

    let report = ProbeReport(kind: "ocr", date: reportDate(date), app: appInfo(app, element: element),
                             switchUsed: "none", text: text, ways: [way])
    printSummary(way)
    let overlay = Overlay()
    overlay.show(outlines([(way.name, entries.map(\.rect))]))
    pump(5)
    overlay.close()
    pump(0.05)
    return try save(report, date: date, appName: app.localizedName ?? "")
}
```

Replace the whole of `experiments/in-place-highlight/Sources/probe/main.swift` with:

```swift
// probe: measures, app by app, whether Voisynk can highlight each word on the original text.
// See docs/superpowers/specs/2026-10-28-in-place-highlight-probe-design.md.
//   probe words [--delay 3] [--follow 10]      every word's rectangle in the selection, outlined
//   probe ocr [--delay 3] [--rect x,y,w,h]     Vision's box for each word, in the front window or the rect
// Each run writes a report to reports/ in the current directory, after asking whether the outlines were right.
// Exit codes: 0 success; 2 a permission is missing; 1 any other failure.
import AppKit
import VoisynkMacCore

let usage = "Usage: probe words [--delay 3] [--follow 10] | ocr [--delay 3] [--rect x,y,width,height]"

/// The value after `flag`, if it's there.
func option(_ flag: String, in arguments: [String]) -> String? {
    guard let index = arguments.firstIndex(of: flag), index + 1 < arguments.count else { return nil }
    return arguments[index + 1]
}

/// A number of seconds above 0 after `flag`, or `fallback` when the flag is absent.
func seconds(_ flag: String, in arguments: [String], fallback: Double?) throws -> Double? {
    guard arguments.contains(flag) else { return fallback }
    guard let value = option(flag, in: arguments).flatMap(Double.init), value > 0, value.isFinite else {
        throw Failure("\(flag) needs a number of seconds above 0.")
    }
    return value
}

let arguments = Array(CommandLine.arguments.dropFirst())
NSApplication.shared.setActivationPolicy(.accessory)  // no Dock icon, and the app in front keeps the focus
do {
    let delay = try seconds("--delay", in: arguments, fallback: 3) ?? 3
    let file: URL
    switch arguments.first {
    case "words":
        file = try runWords(delay: delay, follow: try seconds("--follow", in: arguments, fallback: nil))
    case "ocr":
        file = try await runOCR(delay: delay, rect: try option("--rect", in: arguments).map(parseRect))
    default:
        throw Failure(usage)
    }
    print("Report: \(file.path)")
} catch let failure as Failure {
    FileHandle.standardError.write(Data((failure.error + "\n").utf8))
    exit(failure.exitCode)
} catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(1)
}
```

- [ ] **Step 2: Build and check the arguments**

Run:

```bash
cd experiments/in-place-highlight
swift build 2>&1 | grep -E "warning|error" ; swift build 2>&1 | tail -1
.build/debug/probe; echo "exit $?"
.build/debug/probe ocr --rect 1,2,0,4; echo "exit $?"
swift test 2>&1 | grep "Executed" | tail -1
```

Expected: no warnings or errors, then:

```
Build complete!
Usage: probe words [--delay 3] [--follow 10] | ocr [--delay 3] [--rect x,y,width,height]
exit 1
--rect must be x,y,width,height in points, with a width and height above 0.
exit 1
	 Executed 23 tests, with 0 failures (0 unexpected)
```

- [ ] **Step 3: Commit**

```bash
git add experiments/in-place-highlight
git commit -m "feat(probe): probe ocr outlines Vision's box for each word"
```

---

### Task 6: The findings' frame, and the spec

**Files:**
- Create: `experiments/in-place-highlight/FINDINGS.md`
- Modify: `docs/superpowers/specs/2026-10-28-in-place-highlight-probe-design.md`

- [ ] **Step 1: The findings' frame**

Create `experiments/in-place-highlight/FINDINGS.md`:

````markdown
# In-place highlighting: findings

Spec: `docs/superpowers/specs/2026-10-28-in-place-highlight-probe-design.md`.

Can Voisynk highlight the spoken word on the original text, app by app? The probe asks each app for every selected word's rectangle, outlines them on screen, and writes a report to `reports/`.

## Running the probe

The terminal app that runs it (Terminal, or VS Code for its built-in terminal) needs **Accessibility** and, for `ocr`, **Screen Recording** (System Settings › Privacy & Security).

```bash
cd experiments/in-place-highlight
swift build
.build/debug/probe words              # select text, switch to its app within 3 s
.build/debug/probe words --follow 10  # then scroll, resize or move the window for 10 s
.build/debug/probe ocr                # Vision's word boxes in the front app's window
```

Outlines: **green** plain ranges, **blue** text markers, **orange** OCR. After the outlines go, answer "Were the outlines on the words?" with y, n or partly, and add a note if anything looked off (outlines trailing the scroll, a switch's side effects).

## Results

| App | Word rectangles | Way | Text match | Follows scrolling | Time per word | Switch needed |
| --- | --- | --- | --- | --- | --- | --- |
| Safari | | | | | | |
| Chrome | | | | | | |
| TextEdit | | | | | | |
| Notes | | | | | | |
| Mail (message) | | | | | | |
| Mail (compose) | | | | | | |
| Pages | | | | | | |
| VS Code (editor) | | | | | | |
| VS Code (Markdown preview) | | | | | | |
| Terminal | | | | | | |
| Preview (PDF) | | | | | | |
| PDF in a browser | | | | | | |

### OCR

| Screen | Word boxes | Time per word | Recognition |
| --- | --- | --- | --- |
| A browser page | | | |
| A PDF | | | |
| VS Code editor | | | |

## From building the probe (2026-10-28)

- **TextEdit, run in the prototype:** plain ranges gave all 21 words' rectangles, exactly on the words (checked on a screenshot), at 0.04–0.06 ms a word; it doesn't offer text markers. `--follow` for 2 s: 20 polls, the longest 5.3 ms. OCR on the same window: every word's box exactly on it, 0.87 s to recognise the window, then 0.01 ms a word.
- **A first run right after TextEdit launched** outlined the words 466 pt left of where the text was drawn (the right height, the right spacing). A second run was exact. Most likely the new window moved after its rectangles were read. Watch for rectangles that go stale while a window settles; `--follow` shows whether the app reports the move.

## Recommendation for step 2

Written after the runs.
````

- [ ] **Step 2: Bring the spec up to date**

These follow what the prototype changed: the question comes before the report is written, `ocr` defaults to the front window, and the file name and `setupMs`. In `docs/superpowers/specs/2026-10-28-in-place-highlight-probe-design.md`, make each replacement:

**Edit 1.** Replace:

````markdown
> Status: Approved design, waiting for the user's review of this document
````

with:

````markdown
> Status: Approved. Plan: `docs/superpowers/plans/2026-10-28-in-place-highlight-probe.md`.
````

**Edit 2.** Replace:

````markdown
  5. Writes the report.
  6. Asks in the terminal: "Were the outlines on the words? y / n / partly". The answer goes in the report.
````

with:

````markdown
  5. Asks in the terminal: "Were the outlines on the words? y / n / partly", then for an optional note.
  6. Writes the report, with the answer, to `reports/` in the current directory.
````

**Edit 3.** Replace:

````markdown
- **`probe ocr --rect x,y,w,h`:** captures that part of the screen, takes Vision's box for each word (`VNRecognizedText.boundingBox(for:)` over each word's range), outlines them for 5 s, writes the report and asks the same question.
````

with:

````markdown
- **`probe ocr [--delay 3] [--rect x,y,w,h]`:** after the delay, captures the front app's focused window (or that part of the screen), takes Vision's box for each word (`VNRecognizedText.boundingBox(for:)` over each word's range), outlines them for 5 s, asks the same question and writes the report. The window is the default because nobody knows a word's screen coordinates by heart.
````

**Edit 4.** Replace:

````markdown
That way's cost is part of the timings.
````

with:

````markdown
The walk's time is the report's `setupMs`.
````

**Edit 5.** Replace:

````markdown
`reports/<app>-<yyyy-mm-dd-hhmm>.json`, one per run, pretty-printed:
````

with:

````markdown
`reports/<app>-<kind>-<yyyy-mm-dd-hhmmss>.json` (`kind` is `words`, `follow` or `ocr`), one per run, pretty-printed:
````

**Edit 6.** Replace:

````markdown
- the timing figures for each way that works
````

with:

````markdown
- the timing figures for each way that works, and its `setupMs`: the marker walk, or Vision's recognition
````

- [ ] **Step 3: Commit**

```bash
git add experiments/in-place-highlight/FINDINGS.md docs/superpowers/specs/2026-10-28-in-place-highlight-probe-design.md
git commit -m "docs(probe): the findings' frame, and the spec's updates from the prototype"
```

---

### Task 7: The user's runs, and the findings

This is the investigation itself. The user runs the probe; the agent writes up what it found.

- [ ] **Step 1: Permissions (the user)**

In System Settings › Privacy & Security, give the terminal app that will run the probe **Accessibility** and **Screen Recording**. For VS Code's built-in terminal that's Visual Studio Code. Restart that app if macOS asks.

- [ ] **Step 2: Build (the user)**

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/probe/experiments/in-place-highlight
swift build
```

- [ ] **Step 3: Run each app (the user)**

For each app below, open some real text (a paragraph or two, with a line that wraps), select it, then:
1. Run `.build/debug/probe words`, switch to the app within 3 s, look at the outlines, and answer y / n / partly in the terminal. Add a note for anything odd.
2. Select the same text again and run `.build/debug/probe words --follow 10`. Switch to the app, then scroll, resize and move the window during the 10 s. Note whether the outlines kept up.

Apps: Safari, Chrome, TextEdit, Notes, Mail (a message, and a compose window), Pages, VS Code (the editor, and a Markdown preview), Terminal, Preview (a PDF), and a PDF in Safari or Chrome. Do at least one app on the built-in display and one on the external display.

For Chrome and VS Code, note any side effect after the probe sets its switch (stuttering window animations, a slow app).

- [ ] **Step 4: Run OCR (the user)**

Run `.build/debug/probe ocr` and switch to the app within 3 s, on a browser page, a PDF and the VS Code editor. Answer y / n / partly.

- [ ] **Step 5: Write the findings (the agent)**

From `reports/*.json` and the user's notes, fill in both tables in `FINDINGS.md` (one row per app; "Follows scrolling" from the `follow` reports' `pollsWithChanges` and the user's note), and replace "Written after the runs." with the recommendation for step 2:
- which apps get in-place highlighting through Accessibility, and by which way
- whether OCR highlighting is worth building when its boxes go stale on scrolling
- how to ask for positions (per word as it's spoken, or all up front) and how often to ask again
- where the panel stays the only highlight

- [ ] **Step 6: Commit**

```bash
git add experiments/in-place-highlight/reports experiments/in-place-highlight/FINDINGS.md
git commit -m "docs(probe): findings and the recommendation for in-place highlighting"
```

Then the user reads `FINDINGS.md`, and the branch finishes with superpowers:finishing-a-development-branch (a PR, as before). Step 2, the feature itself, gets its own brainstorm from the findings.

---

## What changed while executing

The code blocks above are the plan as prototyped. The reviews changed these, each in its own commit after the task's:

| Task | Found by | Change | Commit |
| --- | --- | --- | --- |
| 1 | quality review | "exact" used Swift's `==` (canonical equivalence), so é against e + combining accent was "exact" with every word unmatched; it now compares UTF-16 units. A difference inside an emoji starts at the emoji. `words(in:)` decodes like `context`. 4 tests (11). | `7432399` |
| 2 | quality review | With an even count the median was the upper middle, so a two-word selection with one wrapped word flagged the other; it's now the lower middle. A rectangle over 3 × the median counts as implausible only, not also as wrapped. 3 tests (28). | `bd57c51` |
| 3 | — | As planned (30 tests). | `905b370` |
| 4–5 | quality review | Every word's range is asked back for its text (`rangeTextMismatches`, ProbeCore's `sameText`); `AXSelectedText` stands in for plain ranges' text only at the same length (`textFrom`). The Chromium switch: up to 3 s for the tree, the run before any switch reported when none helps (`switchesTried`), set back to its old value before the question and on Ctrl-C. The 1 s messaging timeout is system-wide. `--follow` is timed per way (`FollowStats.ways`). OCR captures only the part on the screen holding its middle (`visiblePart`). Clearer errors; no answer recorded when input ends; `--rect` needs a value; Ctrl-C while waiting for the tree sets the switch back; a range the app gives no text for isn't a mismatch. 5 tests (35). | `9604caa`, `670655c` |
| 6 | the fixes above | The spec's height rules, Chrome/Electron switch, report and OCR lines, and FINDINGS' "Reading the reports". | after `5deab5e` |
| 7 | the runs | The reports hold the selected text, some of it private (messages, emails, client code), so `reports/` is in the experiment's `.gitignore` and only FINDINGS.md is committed; its tables carry the numbers. | `7548248` |
| after 7 | the findings | Chromium failed both ways, so two more ways: text markers walked even where the index works, and static text (`AXBoundsForRange` on each `AXStaticText`, found with ProbeCore's `findSelection` and `pieces`). 10 tests (45). | `2217835` |
| after 7 | the Claude panel | A long conversation in VS Code's Claude panel had more elements than the limit before the selection, so static text looks only under the common ancestor of the elements holding the selection's two ends (ProbeCore's `commonAncestor`). 4 tests (49). | `0edadaa` |
| after 7 | Brave | Brave gave the right text with every rectangle 0×0, and the switch was only tried when there was no text, so it's now tried whenever no way puts the words in place (ProbeCore's `placesWords`). 4 tests (53). | this change's commit |

Tasks 3–6 ran in the main session rather than as subagents (two subagent starts were refused by the permission check); each was byte-compared with the prototype's commit for that task.
