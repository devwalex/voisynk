# Highlighting screen picks in place Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When Voisynk reads a box picked from the screen (⌥⇧Space), highlight the spoken word on the screen inside the box, with the panel as the bar, and open the full panel when anything under the box changes.

**Architecture:** `capture-text` keeps each recognised word's place in the text and its rectangles on the screen (from Vision's `boundingBox(for:)`). The desktop app passes them to the helper's highlight session in a new first line, which starts a *screen session*: it draws the spoken word on 2a's layer, takes ⌥-clicks on the words, and every 0.5 s compares a small greyscale capture of the box (without Voisynk's windows) with the first; a change ends the highlight ("lost"). The panel needs no change.

**Tech Stack:** Swift 6 (Vision, ScreenCaptureKit, AppKit) in `adapters/macos`; Rust (Tauri v2) in `apps/desktop/src-tauri`; TypeScript (Vitest) in `apps/desktop/src`.

**Spec:** `docs/superpowers/specs/2026-11-01-screen-pick-highlight-design.md`.

**Prototyped:** every task's code was built and its tests run in a scratch clone before this plan was written; the diffs below are that code. The counts it gives: Swift 109 → 113 → 117 → 124 → 125 → 126 (Tasks 1–5; Task 6 adds none), Rust 93 → 94, desktop 66 (one test gains an assertion). With the release helper, `capture-text` gave real words with screen rectangles, the screen session said placed and onScreen and stayed quiet while nothing changed, and said `lost` ("what's under the box changed") when a Finder window opened over the box.

**How the diffs apply:** each task's diffs apply, in order, on top of the previous task's (`git apply` with the block saved to a file works; so does making the change by hand). Rust test changes sit in each file's `mod tests`, so a Rust file's test hunks and code hunks are shown in separate steps.

**Commits:** no Co-Authored-By or any other attribution line.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `adapters/macos/Sources/VoisynkMacCore/ReadingOrder.swift` | `readingOrder` also gives each word's start and end in the text and its part of a box (`OrderedWord`, `BoxPart`). |
| `adapters/macos/Sources/VoisynkMacCore/Output.swift` | `CaptureResult.words`, `CapturedWord`; `Bounds` becomes `Sendable`. |
| `adapters/macos/Sources/VoisynkMacCore/ScreenWords.swift` (new) | Vision rectangle → screen points; the rectangles a range overlaps; the word at a point. |
| `adapters/macos/Sources/VoisynkMacCore/ScreenWatch.swift` (new) | `Greyscale`, `greyscale(_:)`, `hasChanged`, `BoxWatch` (pure). |
| `adapters/macos/Sources/VoisynkMacCore/HighlightMessage.swift` | `SessionInput.startScreen(area:words:style:)`. |
| `adapters/macos/Sources/VoisynkMacCore/Recognize.swift` | `recognizeText(in:area:)` returns the words with their rectangles. |
| `adapters/macos/Sources/voisynk-mac/VoisynkMac.swift` | `capture-text` passes its box to `recognizeText`. |
| `adapters/macos/Sources/voisynk-mac/ScreenSession.swift` (new) | The screen session: draw, ⌥-click, watch the box. |
| `adapters/macos/Sources/voisynk-mac/Session.swift` | The `Following` protocol; `runHighlight` starts either session from the first line. |
| `apps/desktop/src-tauri/src/helper.rs` | `Capture.words`, `CapturedWord`. |
| `apps/desktop/src-tauri/src/highlight.rs` | `screen_start_line`; `HighlightSession::start` takes the first line. |
| `apps/desktop/src-tauri/src/lib.rs` | `start_highlight` takes a first-line maker; `picker_done` starts a screen session. |
| `apps/desktop/src/reading/logbook.ts` | A placed line without selection removal leaves out "; selection …". |

---

### Task 0: Set up the worktree

- [ ] **Step 1: Create the worktree and branch**

```bash
cd /Users/usmansalami/projects/voisynk
git worktree add .worktrees/screen-highlight -b feature/screen-pick-highlight
cd .worktrees/screen-highlight
npm install --offline
```

- [ ] **Step 2: Record the baseline**

```bash
(cd adapters/macos && swift test 2>&1 | grep "Executed .* tests" | tail -1)
(cd apps/desktop/src-tauri && cargo test -q 2>&1 | grep "test result" | head -1)
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests ")
```

Expected: Swift `Executed 109 tests, with 0 failures`; Rust `93 passed`; desktop `66 passed`.

---

### Task 1: Each word's place, from the reading order

**Files:**
- Modify: `adapters/macos/Sources/VoisynkMacCore/ReadingOrder.swift`
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/VoisynkMacCoreTests.swift`

`readingOrder` already joins Vision's boxes into the text. It now also returns, for each word (a run between spaces), its start and end in that text in UTF-16 units (the panel's ranges are UTF-16) and the part of its box it came from: two parts for a word rejoined across a hyphen at a line end. The boxes are tracked by their index in the input, so Task 5 can ask Vision for each part's rectangle.

- [ ] **Step 1: Write the failing tests**

In `adapters/macos/Tests/VoisynkMacCoreTests/VoisynkMacCoreTests.swift`, apply:

```diff
@@ -54,6 +54,43 @@ final class ReadingOrderTests: XCTestCase {
     func testIgnoresEmptyBoxes() {
         XCTAssertEqual(readingOrder([box("  ", row: 0)]).text, "")
         XCTAssertEqual(readingOrder([]).lines, 0)
+        XCTAssertEqual(readingOrder([]).words, [])
+    }
+
+    func testGivesEachWordsPlaceInTheTextAndInItsBox() {
+        let boxes = [box("third", row: 1), box("second", row: 0, x: 0.5), box("first", row: 0)]
+        XCTAssertEqual(readingOrder(boxes).words, [
+            OrderedWord(start: 0, end: 5, parts: [BoxPart(box: 2, start: 0, end: 5)]),
+            OrderedWord(start: 6, end: 12, parts: [BoxPart(box: 1, start: 0, end: 6)]),
+            OrderedWord(start: 13, end: 18, parts: [BoxPart(box: 0, start: 0, end: 5)]),
+        ])
+    }
+
+    func testGivesAWordRejoinedAcrossAHyphenBothItsParts() {
+        let boxes = [box("an exam-", row: 0), box("ple of it", row: 1)]
+        XCTAssertEqual(readingOrder(boxes).words, [
+            OrderedWord(start: 0, end: 2, parts: [BoxPart(box: 0, start: 0, end: 2)]),
+            OrderedWord(start: 3, end: 10, parts: [BoxPart(box: 0, start: 3, end: 8), BoxPart(box: 1, start: 0, end: 3)]),
+            OrderedWord(start: 11, end: 13, parts: [BoxPart(box: 1, start: 4, end: 6)]),
+            OrderedWord(start: 14, end: 16, parts: [BoxPart(box: 1, start: 7, end: 9)]),
+        ])
+    }
+
+    func testPlacesWordsAfterAParagraphBreakAndAListLine() {
+        let boxes = [box("First.", row: 0), box("Second.", row: 1, gapBefore: 0.06), box("• item", row: 2, gapBefore: 0.06)]
+        let ordered = readingOrder(boxes)
+        XCTAssertEqual(ordered.text, "First.\n\nSecond.\n• item")
+        XCTAssertEqual(ordered.words.map { [$0.start, $0.end] }, [[0, 6], [8, 15], [16, 17], [18, 22]])
+    }
+
+    func testCountsInUTF16AndSkipsABoxsSpaces() {
+        let ordered = readingOrder([box("  café 😀 ok ", row: 0)])
+        XCTAssertEqual(ordered.text, "café 😀 ok")
+        XCTAssertEqual(ordered.words, [
+            OrderedWord(start: 0, end: 4, parts: [BoxPart(box: 0, start: 2, end: 6)]),
+            OrderedWord(start: 5, end: 7, parts: [BoxPart(box: 0, start: 7, end: 9)]),
+            OrderedWord(start: 8, end: 10, parts: [BoxPart(box: 0, start: 10, end: 12)]),
+        ])
     }
 }
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd adapters/macos && swift build --build-tests 2>&1 | grep error: | head -2`
Expected: `error: value of tuple type '(text: String, lines: Int)' has no member 'words'`

- [ ] **Step 3: Implement**

In `adapters/macos/Sources/VoisynkMacCore/ReadingOrder.swift`, apply:

```diff
@@ -20,51 +20,112 @@ public struct TextBox: Equatable {
     var bottom: Double { y + height }
 }
 
+/// A word of the read text: its start and end in the text (UTF-16 units, as Core's ranges are), and the part of each box
+/// it was read from (two parts for a word rejoined across a hyphen at a line end).
+public struct OrderedWord: Equatable {
+    public var start: Int
+    public var end: Int
+    public var parts: [BoxPart]
+}
+
+/// Part of a box's text: the box's index in the boxes given, and a UTF-16 range of its text.
+public struct BoxPart: Equatable {
+    public var box: Int
+    public var start: Int
+    public var end: Int
+}
+
 /// The boxes' text in reading order: top to bottom, left to right on each line. Lines of one paragraph are
 /// joined with a space (Core treats a line start as a sentence start, so keeping wrapped lines apart would cut
 /// sentences), and a word hyphenated at a line end is rejoined. A line that starts a list item ("• ", "- ",
 /// "1. ") keeps its own line, so a list reads and shows as a list. A vertical gap larger than 1.2 × the median
-/// line height starts a new paragraph, separated by a blank line.
-public func readingOrder(_ boxes: [TextBox]) -> (text: String, lines: Int) {
-    let present = boxes.filter { !$0.text.trimmingCharacters(in: .whitespaces).isEmpty }
-    guard !present.isEmpty else { return ("", 0) }
+/// line height starts a new paragraph, separated by a blank line. With it, each word's place in the text and in its box.
+public func readingOrder(_ boxes: [TextBox]) -> (text: String, lines: Int, words: [OrderedWord]) {
+    let present = boxes.indices.filter { !boxes[$0].text.trimmingCharacters(in: .whitespaces).isEmpty }
+    guard !present.isEmpty else { return ("", 0, []) }
 
     // Group into lines: a box joins the line whose middle it's level with (within half the smaller height).
-    var lines: [[TextBox]] = []
-    for box in present.sorted(by: { $0.midY < $1.midY }) {
-        if let last = lines.last, let reference = last.first,
+    var lines: [[Int]] = []
+    for index in present.sorted(by: { boxes[$0].midY < boxes[$1].midY }) {
+        let box = boxes[index]
+        if let last = lines.last, let reference = last.first.map({ boxes[$0] }),
            abs(box.midY - reference.midY) < min(box.height, reference.height) / 2 {
-            lines[lines.count - 1].append(box)
+            lines[lines.count - 1].append(index)
         } else {
-            lines.append([box])
+            lines.append([index])
         }
     }
-    let ordered = lines.map { $0.sorted { $0.x < $1.x } }
-    let heights = ordered.map { line in line.map(\.height).max() ?? 0 }.sorted()
+    let ordered = lines.map { $0.sorted { boxes[$0].x < boxes[$1].x } }
+    let heights = ordered.map { line in line.map { boxes[$0].height }.max() ?? 0 }.sorted()
     let medianHeight = heights[heights.count / 2]
 
     var text = ""
+    var words: [OrderedWord] = []
     var previousBottom: Double?
     for line in ordered {
-        let lineText = line.map { $0.text.trimmingCharacters(in: .whitespaces) }.joined(separator: " ")
-        let top = line.map(\.y).min() ?? 0
+        let (lineText, lineWords) = joinLine(line, of: boxes)
+        let top = line.map { boxes[$0].y }.min() ?? 0
+        var rejoined = false
         if let bottom = previousBottom {
             if top - bottom > 1.2 * medianHeight {
-                text += "\n\n" + lineText
+                text += "\n\n"
             } else if startsListItem(lineText) {
-                text += "\n" + lineText
+                text += "\n"
             } else if text.hasSuffix("-"), text.dropLast().last?.isLetter == true, let first = lineText.first, first.isLowercase {
                 text.removeLast()  // "exam-" + "ple" → "example"
-                text += lineText
+                rejoined = true
             } else {
-                text += " " + lineText
+                text += " "
             }
-        } else {
-            text = lineText
         }
-        previousBottom = line.map(\.bottom).max()
+        let shift = text.utf16.count
+        text += lineText
+        var placed = lineWords.map { OrderedWord(start: $0.start + shift, end: $0.end + shift, parts: $0.parts) }
+        if rejoined, !placed.isEmpty, !words.isEmpty {
+            let rest = placed.removeFirst()
+            words[words.count - 1].end = rest.end
+            words[words.count - 1].parts += rest.parts
+        }
+        words += placed
+        previousBottom = line.map { boxes[$0].bottom }.max()
+    }
+    return (text, ordered.count, words)
+}
+
+/// A line's boxes, each trimmed, joined with spaces; and its words, placed in that line's text.
+private func joinLine(_ line: [Int], of boxes: [TextBox]) -> (String, [OrderedWord]) {
+    var text = ""
+    var words: [OrderedWord] = []
+    for index in line {
+        let runs = wordRuns(boxes[index].text)
+        guard let lead = runs.first?.start else { continue }
+        if !text.isEmpty { text += " " }
+        let base = text.utf16.count - lead
+        text += boxes[index].text.trimmingCharacters(in: .whitespaces)
+        words += runs.map { run in
+            OrderedWord(start: base + run.start, end: base + run.end,
+                        parts: [BoxPart(box: index, start: run.start, end: run.end)])
+        }
+    }
+    return (text, words)
+}
+
+/// The runs of text between spaces (and tabs) in `text`, as UTF-16 ranges.
+func wordRuns(_ text: String) -> [(start: Int, end: Int)] {
+    var runs: [(start: Int, end: Int)] = []
+    var offset = 0
+    var start: Int?
+    for scalar in text.unicodeScalars {
+        if CharacterSet.whitespaces.contains(scalar) {
+            if let begun = start { runs.append((begun, offset)) }
+            start = nil
+        } else if start == nil {
+            start = offset
+        }
+        offset += scalar.utf16.count
     }
-    return (text, ordered.count)
+    if let begun = start { runs.append((begun, offset)) }
+    return runs
 }
 
 /// Whether a line starts a list item: a bullet or dash, or a number with "." or ")", then a space.
```

- [ ] **Step 4: Run the tests**

Run: `swift test 2>&1 | grep -E "error:|Executed .* tests" | tail -1`
Expected: `Executed 113 tests, with 0 failures`

- [ ] **Step 5: Commit**

```bash
git add adapters/macos
git commit -m "feat(macos): reading order gives each word's place in the text and in its box"
```

---

### Task 2: Captured words and their rectangles

**Files:**
- Modify: `adapters/macos/Sources/VoisynkMacCore/Output.swift`, `adapters/macos/Sources/VoisynkMacCore/Recognize.swift`
- Create: `adapters/macos/Sources/VoisynkMacCore/ScreenWords.swift`
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/ScreenWordsTests.swift` (new)

`CaptureResult` gains `words: [CapturedWord]` (start, end, rectangles), written by `capture-text`. `Bounds` becomes `Sendable`, since the screen session (Task 6) captures on another thread. `ScreenWords.swift` holds the pure pieces: Vision's normalised rectangle (origin bottom left) on the screen, the rectangles a range overlaps (the reader's word "world" lands on recognition's "world,"), and the word at a point (with 2a's `clickSlack`). `Recognize.swift` passes no words yet (Task 5 does).

- [ ] **Step 1: Write the failing tests**

Create `adapters/macos/Tests/VoisynkMacCoreTests/ScreenWordsTests.swift`:

```swift
import CoreGraphics
import XCTest
@testable import VoisynkMacCore

final class ScreenWordsTests: XCTestCase {
    /// "Hello world, again": "Hello" and "world," on one line, "again" split across two.
    let words = [
        CapturedWord(start: 0, end: 5, rects: [Bounds(x: 10, y: 10, width: 50, height: 20)]),
        CapturedWord(start: 6, end: 12, rects: [Bounds(x: 66, y: 10, width: 60, height: 20)]),
        CapturedWord(start: 13, end: 18, rects: [Bounds(x: 130, y: 10, width: 30, height: 20),
                                                  Bounds(x: 10, y: 40, width: 25, height: 20)]),
    ]

    func testPutsVisionsRectangleOnTheScreen() {
        // Vision's rectangles are normalised to the image with the origin at the bottom left.
        let area = Bounds(x: 100, y: 200, width: 400, height: 100)
        XCTAssertEqual(screenRect(CGRect(x: 0.25, y: 0.5, width: 0.5, height: 0.25), in: area),
                       Bounds(x: 200, y: 225, width: 200, height: 25))
        XCTAssertEqual(screenRect(CGRect(x: 0, y: 0, width: 1, height: 1), in: area), area)
    }

    func testPicksTheRectanglesOfTheWordsARangeOverlaps() {
        XCTAssertEqual(rects(overlapping: Span(start: 6, end: 11), in: words), [words[1].rects[0]])  // "world" of "world,"
        XCTAssertEqual(rects(overlapping: Span(start: 13, end: 18), in: words), words[2].rects)  // both parts
        XCTAssertEqual(rects(overlapping: Span(start: 0, end: 12), in: words), [words[0].rects[0], words[1].rects[0]])
        XCTAssertEqual(rects(overlapping: Span(start: 5, end: 6), in: words), [])  // the space between
    }

    func testFindsTheWordAtAPoint() {
        XCTAssertEqual(wordContaining(CGPoint(x: 30, y: 20), in: words), 0)
        XCTAssertEqual(wordContaining(CGPoint(x: 20, y: 50), in: words), 2)  // the second part of "again"
        XCTAssertEqual(wordContaining(CGPoint(x: 61, y: 20), in: words), 0)  // just past "Hello", within the slack
        XCTAssertNil(wordContaining(CGPoint(x: 63, y: 20), in: words))  // between the words
        XCTAssertNil(wordContaining(CGPoint(x: 30, y: 35), in: words))  // between the lines
    }

    func testWritesTheCapturedWords() {
        let result = CaptureResult(text: "Hi", lines: 1, words: [
            CapturedWord(start: 0, end: 2, rects: [Bounds(x: 1, y: 2, width: 3, height: 4)]),
        ])
        XCTAssertEqual(json(result),
                       #"{"lines":1,"text":"Hi","words":[{"end":2,"rects":[{"height":4,"width":3,"x":1,"y":2}],"start":0}]}"#)
    }
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `swift build --build-tests 2>&1 | grep error: | head -1`
Expected: `error: cannot find 'CapturedWord' in scope`

- [ ] **Step 3: Implement**

In `adapters/macos/Sources/VoisynkMacCore/Output.swift`, apply:

```diff
@@ -1,7 +1,7 @@
 import Foundation
 
 /// A rectangle in global screen points, top-left origin (the same space as Accessibility and Tauri).
-public struct Bounds: Codable, Equatable {
+public struct Bounds: Codable, Equatable, Sendable {
     public var x: Double
     public var y: Double
     public var width: Double
@@ -48,10 +48,27 @@ public struct SelectionResult: Codable, Equatable {
 public struct CaptureResult: Codable, Equatable {
     public var text: String
     public var lines: Int
+    /// Each word of `text` and where it is on the screen, for highlighting it there.
+    public var words: [CapturedWord]
 
-    public init(text: String, lines: Int) {
+    public init(text: String, lines: Int, words: [CapturedWord]) {
         self.text = text
         self.lines = lines
+        self.words = words
+    }
+}
+
+/// A word of a capture's text: its start and end in the text (UTF-16 units, as Core's ranges are) and its rectangles
+/// on the screen (two for a word rejoined across a hyphen at a line end).
+public struct CapturedWord: Codable, Equatable, Sendable {
+    public var start: Int
+    public var end: Int
+    public var rects: [Bounds]
+
+    public init(start: Int, end: Int, rects: [Bounds]) {
+        self.start = start
+        self.end = end
+        self.rects = rects
     }
 }
```

In `adapters/macos/Sources/VoisynkMacCore/Recognize.swift`, apply:

```diff
@@ -15,5 +15,5 @@ public func recognizeText(in image: CGImage) throws -> CaptureResult {
         return TextBox(text: candidate.string, x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height)
     }
     let ordered = readingOrder(boxes)
-    return CaptureResult(text: ordered.text, lines: ordered.lines)
+    return CaptureResult(text: ordered.text, lines: ordered.lines, words: [])
 }
```

Create `adapters/macos/Sources/VoisynkMacCore/ScreenWords.swift`:

```swift
import CoreGraphics

// A screen pick's words: where text recognition saw them, used to highlight the spoken word on the screen.

/// A rectangle Vision gives (normalised to the captured image, origin at the bottom left) in screen points, given the
/// captured `area`.
public func screenRect(_ normalized: CGRect, in area: Bounds) -> Bounds {
    Bounds(x: area.x + normalized.minX * area.width, y: area.y + (1 - normalized.maxY) * area.height,
           width: normalized.width * area.width, height: normalized.height * area.height)
}

/// The rectangles of the words `span` overlaps: the reader's word can differ a little from recognition's ("world" of
/// "world,"), and still lands on its box.
public func rects(overlapping span: Span, in words: [CapturedWord]) -> [Bounds] {
    words.filter { $0.start < span.end && $0.end > span.start }.flatMap(\.rects)
}

/// The index of the word with a rectangle at `point` (within `clickSlack` either side), if any.
public func wordContaining(_ point: CGPoint, in words: [CapturedWord]) -> Int? {
    words.firstIndex { word in word.rects.contains { cgRect($0).insetBy(dx: -clickSlack, dy: 0).contains(point) } }
}
```

- [ ] **Step 4: Run the tests, and build the probe (it uses this library)**

Run: `swift test 2>&1 | grep -E "error:|Executed .* tests" | tail -1 && (cd ../../experiments/in-place-highlight && swift build 2>&1 | tail -1)`
Expected: `Executed 117 tests, with 0 failures`, then `Build complete!`

- [ ] **Step 5: Commit**

```bash
git add adapters/macos
git commit -m "feat(macos): captured words, their rectangles on the screen, and the word at a point"
```

---

### Task 3: Comparing pictures of the box

**Files:**
- Create: `adapters/macos/Sources/VoisynkMacCore/ScreenWatch.swift`
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/ScreenWatchTests.swift` (new)

Pure: a `Greyscale` picture, `greyscale(_:)` from a `CGImage`, `hasChanged` (more than 1% of the pixels moved by more than 24 of 255, or another size), and `BoxWatch`, which takes the first picture as the reference and says why the highlight must stop: "what's under the box changed", or "the screen can't be seen" after 2 s of failed captures (or no reference yet).

- [ ] **Step 1: Write the failing tests**

Create `adapters/macos/Tests/VoisynkMacCoreTests/ScreenWatchTests.swift`:

```swift
import CoreGraphics
import XCTest
@testable import VoisynkMacCore

final class ScreenWatchTests: XCTestCase {
    /// A 100 × 50 picture of grey `level`, with `changed` pixels (from the first) set to `to`.
    private func picture(_ level: UInt8 = 200, changed: Int = 0, to other: UInt8 = 0) -> Greyscale {
        var pixels = [UInt8](repeating: level, count: 100 * 50)
        for i in 0..<changed { pixels[i] = other }
        return Greyscale(width: 100, height: 50, pixels: pixels)
    }

    func testSeesNoChangeInTheSamePicture() {
        XCTAssertFalse(hasChanged(from: picture(), to: picture()))
    }

    func testIgnoresACursorSizedChangeAndSmallShifts() {
        XCTAssertFalse(hasChanged(from: picture(), to: picture(changed: 40)))  // under 1% of 5,000
        XCTAssertFalse(hasChanged(from: picture(), to: picture(changed: 5_000, to: 220)))  // every pixel, but slightly
    }

    func testSeesAScrollOrACoveringWindow() {
        XCTAssertTrue(hasChanged(from: picture(), to: picture(changed: 60)))
        XCTAssertTrue(hasChanged(from: picture(), to: picture(30)))
        XCTAssertTrue(hasChanged(from: picture(), to: Greyscale(width: 100, height: 49, pixels: [])))  // another size
    }

    func testMakesAGreyscalePicture() throws {
        let context = try XCTUnwrap(CGContext(
            data: nil, width: 4, height: 2, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: 4, height: 2))
        context.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
        context.fill(CGRect(x: 0, y: 1, width: 2, height: 1))  // the top row's left half (origin at the bottom left)
        let grey = try XCTUnwrap(greyscale(try XCTUnwrap(context.makeImage())))
        XCTAssertEqual([grey.width, grey.height], [4, 2])
        XCTAssertEqual(grey.pixels, [0, 0, 255, 255, 255, 255, 255, 255])
    }

    func testTakesTheFirstPictureAsTheReference() {
        var watch = BoxWatch()
        XCTAssertNil(watch.check(picture(), now: Date(timeIntervalSince1970: 0)))
        XCTAssertNil(watch.check(picture(changed: 40), now: Date(timeIntervalSince1970: 0.5)))
        XCTAssertEqual(watch.check(picture(30), now: Date(timeIntervalSince1970: 1)), "what's under the box changed")
    }

    func testLosesTheBoxOnlyAfterCapturesFailFor2Seconds() {
        var watch = BoxWatch()
        XCTAssertNil(watch.check(picture(), now: Date(timeIntervalSince1970: 0)))
        XCTAssertNil(watch.check(nil, now: Date(timeIntervalSince1970: 1)))
        XCTAssertNil(watch.check(nil, now: Date(timeIntervalSince1970: 2.9)))
        XCTAssertNil(watch.check(picture(), now: Date(timeIntervalSince1970: 3)))  // seen again: the wait starts over
        XCTAssertNil(watch.check(nil, now: Date(timeIntervalSince1970: 3.5)))
        XCTAssertEqual(watch.check(nil, now: Date(timeIntervalSince1970: 5.5)), "the screen can't be seen")
    }

    func testLosesTheBoxWhenNoReferenceCanBeTaken() {
        var watch = BoxWatch()
        XCTAssertNil(watch.check(nil, now: Date(timeIntervalSince1970: 0)))
        XCTAssertEqual(watch.check(nil, now: Date(timeIntervalSince1970: 2)), "the screen can't be seen")
    }
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `swift build --build-tests 2>&1 | grep error: | head -2`
Expected: `error: cannot find type 'Greyscale' in scope`

- [ ] **Step 3: Implement**

Create `adapters/macos/Sources/VoisynkMacCore/ScreenWatch.swift`:

```swift
import CoreGraphics
import Foundation

// Watching a screen pick's box: nothing can follow its words, so any change under it (a scroll, a window moving or
// coming over it) ends the highlight. The box is captured again every half second, small and grey, and compared with
// the first capture.

/// A small greyscale picture: `width` × `height` bytes, row by row from the top.
public struct Greyscale: Equatable, Sendable {
    public var width: Int
    public var height: Int
    public var pixels: [UInt8]

    public init(width: Int, height: Int, pixels: [UInt8]) {
        self.width = width
        self.height = height
        self.pixels = pixels
    }
}

/// How wide the box's pictures are.
public let pictureWidth = 160

/// How far a pixel's grey may move (of 255) before it counts as changed: about a tenth.
let changedLevel = 24

/// The share of the pixels that may change before the box counts as changed: a blinking cursor or a hover stays under
/// it, a scroll of a line or a window over the box goes over it.
let changedShare = 0.01

/// How long the box may go without a capture before the highlight stops.
let unseenLimit: TimeInterval = 2

/// `image` as a greyscale picture of the same size.
public func greyscale(_ image: CGImage) -> Greyscale? {
    let width = image.width, height = image.height
    var pixels = [UInt8](repeating: 0, count: width * height)
    let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
        guard let context = CGContext(
            data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width,
            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
        else { return false }
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        return true
    }
    return drawn ? Greyscale(width: width, height: height, pixels: pixels) : nil
}

/// Whether `picture` differs from `reference`: more than `changedShare` of its pixels moved by more than
/// `changedLevel`, or it's another size.
public func hasChanged(from reference: Greyscale, to picture: Greyscale) -> Bool {
    guard reference.width == picture.width, reference.height == picture.height,
          reference.pixels.count == picture.pixels.count
    else { return true }
    let changed = zip(reference.pixels, picture.pixels).reduce(0) { count, pair in
        abs(Int(pair.0) - Int(pair.1)) > changedLevel ? count + 1 : count
    }
    return Double(changed) > changedShare * Double(reference.pixels.count)
}

/// The box's watch: the first picture is the reference, and each later one is compared with it.
public struct BoxWatch {
    public private(set) var reference: Greyscale?
    /// Since when captures have failed (or none has been taken yet).
    private var unseenSince: Date?

    public init() {}

    /// After a capture at `now` (nil: it failed), why the highlight must stop, or nil.
    public mutating func check(_ picture: Greyscale?, now: Date) -> String? {
        guard let picture else {
            let since = unseenSince ?? now
            unseenSince = since
            return now.timeIntervalSince(since) >= unseenLimit ? "the screen can't be seen" : nil
        }
        unseenSince = nil
        guard let reference else {
            reference = picture
            return nil
        }
        return hasChanged(from: reference, to: picture) ? "what's under the box changed" : nil
    }
}
```

- [ ] **Step 4: Run the tests**

Run: `swift test 2>&1 | grep -E "error:|Executed .* tests" | tail -1`
Expected: `Executed 124 tests, with 0 failures`

- [ ] **Step 5: Commit**

```bash
git add adapters/macos
git commit -m "feat(macos): watch a screen pick's box by comparing small greyscale pictures"
```

---

### Task 4: The screen session's first line

**Files:**
- Modify: `adapters/macos/Sources/VoisynkMacCore/HighlightMessage.swift`, `adapters/macos/Sources/voisynk-mac/Session.swift`
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/HighlightMessageTests.swift`

A first line with `area` and `words` (and `style`) starts a screen session: `SessionInput.startScreen(area:words:style:)`. One with either but not all three, or a box without a size, is refused. `Session.receive` switches over every input, so it gains the new case (ignored after the first line, like `.start`).

- [ ] **Step 1: Write the failing tests**

In `adapters/macos/Tests/VoisynkMacCoreTests/HighlightMessageTests.swift`, apply:

```diff
@@ -14,6 +14,14 @@ final class HighlightMessageTests: XCTestCase {
         XCTAssertEqual(try parseInput(line), .start(text: "Hi", style: fill, pid: 668))
     }
 
+    func testReadsAScreenPicksFirstLine() throws {
+        let line = ##"{"area":{"height":100,"width":400,"x":10,"y":20},"style":{"color":"#ffe066","kind":"fill","sentenceBand":true},"words":[{"end":2,"rects":[{"height":20,"width":30,"x":12,"y":24}],"start":0}]}"##
+        XCTAssertEqual(try parseInput(line), .startScreen(
+            area: Bounds(x: 10, y: 20, width: 400, height: 100),
+            words: [CapturedWord(start: 0, end: 2, rects: [Bounds(x: 12, y: 24, width: 30, height: 20)])],
+            style: fill))
+    }
+
     func testReadsAWordLine() throws {
         XCTAssertEqual(try parseInput(#"{"sentence":{"end":11,"start":0},"word":{"end":5,"start":0}}"#),
                        .word(word: Span(start: 0, end: 5), sentence: Span(start: 0, end: 11)))
@@ -36,6 +44,9 @@ final class HighlightMessageTests: XCTestCase {
             ##"{"style":{"color":"#ＦＦ0000","kind":"fill","sentenceBand":true}}"##,  // fullwidth digits
             #"{"word":{"end":2,"start":5}}"#,
             #"{"word":{"end":2,"start":-1}}"#,
+            #"{"area":{"height":100,"width":400,"x":10,"y":20},"words":[]}"#,  // a screen pick without its style
+            ##"{"area":{"height":100,"width":400,"x":10,"y":20},"style":{"color":"#ffe066","kind":"fill","sentenceBand":true}}"##,
+            ##"{"area":{"height":0,"width":400,"x":10,"y":20},"style":{"color":"#ffe066","kind":"fill","sentenceBand":true},"words":[]}"##,
         ] {
             XCTAssertThrowsError(try parseInput(line), line)
         }
```

- [ ] **Step 2: Run them to see them fail**

Run: `swift build --build-tests 2>&1 | grep error: | head -1`
Expected: `error: type 'SessionInput' has no member 'startScreen'`

- [ ] **Step 3: Implement**

In `adapters/macos/Sources/VoisynkMacCore/HighlightMessage.swift`, apply:

```diff
@@ -39,6 +39,8 @@ public enum SessionInput: Equatable {
     /// The first line: the copied text, exactly as the panel reads it, how to draw, and the app it was copied from
     /// (its process id; nil: the app in front).
     case start(text: String, style: HighlightStyle, pid: Int32?)
+    /// A screen pick's first line: the picked box, the words text recognition found in it, and how to draw.
+    case startScreen(area: Bounds, words: [CapturedWord], style: HighlightStyle)
     /// The current word and sentence; nil hides that part.
     case word(word: Span?, sentence: Span?)
     /// A setting changed during the reading.
@@ -65,12 +67,14 @@ private struct InputLine: Decodable {
     var text: String?
     var style: HighlightStyle?
     var pid: Int32?
+    var area: Bounds?
+    var words: [CapturedWord]?
     var hasWord: Bool
     var word: Span?
     var sentence: Span?
 
     enum CodingKeys: String, CodingKey {
-        case text, style, pid, word, sentence
+        case text, style, pid, area, words, word, sentence
     }
 
     init(from decoder: Decoder) throws {
@@ -78,6 +82,8 @@ private struct InputLine: Decodable {
         text = try container.decodeIfPresent(String.self, forKey: .text)
         style = try container.decodeIfPresent(HighlightStyle.self, forKey: .style)
         pid = try container.decodeIfPresent(Int32.self, forKey: .pid)
+        area = try container.decodeIfPresent(Bounds.self, forKey: .area)
+        words = try container.decodeIfPresent([CapturedWord].self, forKey: .words)
         hasWord = container.contains(.word)
         word = try container.decodeIfPresent(Span.self, forKey: .word)
         sentence = try container.decodeIfPresent(Span.self, forKey: .sentence)
@@ -101,6 +107,13 @@ public func parseInput(_ line: String) throws -> SessionInput {
         guard let style = input.style else { throw Failure("The first line needs the style too: \(quoted)") }
         return .start(text: text, style: style, pid: input.pid)
     }
+    if input.area != nil || input.words != nil {
+        guard let area = input.area, let words = input.words, let style = input.style else {
+            throw Failure("A screen pick's first line needs the box, its words and the style: \(quoted)")
+        }
+        guard area.width > 0, area.height > 0 else { throw Failure("The box needs a size: \(quoted)") }
+        return .startScreen(area: area, words: words, style: style)
+    }
     if input.hasWord { return .word(word: input.word, sentence: input.sentence) }
     if let style = input.style { return .style(style) }
     throw Failure("Not a highlight message: \(quoted)")
```

In `adapters/macos/Sources/voisynk-mac/Session.swift`, apply:

```diff
@@ -66,8 +66,8 @@ final class Session {
     func receive(_ line: String) {
         do {
             switch try parseInput(line) {
-            case .start:
-                break  // the text comes once, first
+            case .start, .startScreen:
+                break  // the first line comes once, first
             case let .word(word, sentence):
                 self.word = word
                 self.sentence = sentence
```

- [ ] **Step 4: Run the tests (they build the helper too)**

Run: `swift test 2>&1 | grep -E "error:|Executed .* tests" | tail -1`
Expected: `Executed 125 tests, with 0 failures`

- [ ] **Step 5: Commit**

```bash
git add adapters/macos
git commit -m "feat(macos): read a screen pick's first line"
```

---

### Task 5: Words and rectangles from text recognition

**Files:**
- Modify: `adapters/macos/Sources/VoisynkMacCore/Recognize.swift`, `adapters/macos/Sources/voisynk-mac/VoisynkMac.swift`
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/VoisynkMacCoreTests.swift`

`recognizeText(in:area:)` keeps each observation's top candidate, and for each word asks Vision for each part's rectangle (`boundingBox(for:)` on the part's range of the candidate's string), converted onto `area`. A word Vision gives no rectangle for is left out. `area` defaults to the unit square, so the existing calls keep working; `capture-text` passes its box. The new test runs real text recognition on drawn text.

- [ ] **Step 1: Write the failing test**

In `adapters/macos/Tests/VoisynkMacCoreTests/VoisynkMacCoreTests.swift`, apply:

```diff
@@ -220,6 +220,25 @@ final class RecognizeTests: XCTestCase {
     }
 
     func testFindsNothingInABlankImage() throws {
-        XCTAssertEqual(try recognizeText(in: image([""])).text, "")
+        let result = try recognizeText(in: image([""]))
+        XCTAssertEqual(result.text, "")
+        XCTAssertEqual(result.words, [])
+    }
+
+    func testGivesEachWordsPlaceInTheTextAndOnTheScreen() throws {
+        // The image is 900 × 88 points of screen at (100, 200); the line is drawn from x 20, on a baseline 44 down.
+        let area = Bounds(x: 100, y: 200, width: 900, height: 88)
+        let result = try recognizeText(in: image(["Voisynk reads text aloud"]), area: area)
+        let utf16 = Array(result.text.utf16)
+        let texts = result.words.map { String(decoding: utf16[$0.start..<$0.end], as: UTF16.self) }
+        XCTAssertEqual(texts, ["Voisynk", "reads", "text", "aloud"])
+        let rects = result.words.map { $0.rects.first! }
+        for rect in rects {
+            XCTAssertGreaterThanOrEqual(rect.x, 110)  // the text starts 20 px in
+            XCTAssertLessThan(rect.x + rect.width, 1000)
+            XCTAssertGreaterThanOrEqual(rect.y, 200)
+            XCTAssertLessThan(rect.y + rect.height, 260)  // the baseline is at 244, and the boxes reach a little below
+        }
+        XCTAssertEqual(rects.map(\.x), rects.map(\.x).sorted())  // left to right
     }
 }
```

- [ ] **Step 2: Run it to see it fail**

Run: `swift build --build-tests 2>&1 | grep error: | head -1`
Expected: `error: extra argument 'area' in call`

- [ ] **Step 3: Implement**

In `adapters/macos/Sources/VoisynkMacCore/Recognize.swift`, apply:

```diff
@@ -1,19 +1,35 @@
 import CoreGraphics
 import Vision
 
-/// The text Vision recognises in `image` (on-device, accurate, with language correction), in reading order.
-public func recognizeText(in image: CGImage) throws -> CaptureResult {
+/// The text Vision recognises in `image` (on-device, accurate, with language correction), in reading order, and each
+/// word's place in it and on the screen: `image` is a capture of `area` (screen points; by default the unit square, so
+/// rectangles are the image's own top-left fractions).
+public func recognizeText(in image: CGImage, area: Bounds = Bounds(x: 0, y: 0, width: 1, height: 1)) throws
+    -> CaptureResult
+{
     let request = VNRecognizeTextRequest()
     request.recognitionLevel = .accurate
     request.usesLanguageCorrection = true
     try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
 
+    let candidates = (request.results ?? []).compactMap { observation -> (VNRecognizedText, CGRect)? in
+        observation.topCandidates(1).first.map { ($0, observation.boundingBox) }
+    }
     // Vision's boxes are normalised with a bottom-left origin; flip them to top-left.
-    let boxes = (request.results ?? []).compactMap { observation -> TextBox? in
-        guard let candidate = observation.topCandidates(1).first else { return nil }
-        let box = observation.boundingBox
-        return TextBox(text: candidate.string, x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height)
+    let boxes = candidates.map { candidate, box in
+        TextBox(text: candidate.string, x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height)
     }
     let ordered = readingOrder(boxes)
-    return CaptureResult(text: ordered.text, lines: ordered.lines, words: [])
+    let words = ordered.words.compactMap { word -> CapturedWord? in
+        let rects = word.parts.compactMap { part -> Bounds? in
+            let candidate = candidates[part.box].0
+            let string = candidate.string
+            let range = String.Index(utf16Offset: part.start, in: string)..<String.Index(utf16Offset: part.end, in: string)
+            guard let box = try? candidate.boundingBox(for: range)?.boundingBox else { return nil }
+            return screenRect(box, in: area)
+        }
+        // A word Vision gives no rectangle for is left out: it just isn't highlighted.
+        return rects.isEmpty ? nil : CapturedWord(start: word.start, end: word.end, rects: rects)
+    }
+    return CaptureResult(text: ordered.text, lines: ordered.lines, words: words)
 }
```

In `adapters/macos/Sources/voisynk-mac/VoisynkMac.swift`, apply:

```diff
@@ -139,7 +139,7 @@ func captureText(in rect: Bounds) async throws -> CaptureResult {
     }
     let area = CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height)
     do {
-        return try recognizeText(in: try await SCScreenshotManager.captureImage(in: area))
+        return try recognizeText(in: try await SCScreenshotManager.captureImage(in: area), area: rect)
     } catch let error as SCStreamError where error.code == .userDeclined {
         throw Failure.screenRecording
     }
```

- [ ] **Step 4: Run the tests, and build the probe**

Run: `swift test 2>&1 | grep -E "error:|Executed .* tests" | tail -1 && (cd ../../experiments/in-place-highlight && swift build 2>&1 | tail -1)`
Expected: `Executed 126 tests, with 0 failures`, then `Build complete!`

- [ ] **Step 5: Commit**

```bash
git add adapters/macos
git commit -m "feat(macos): text recognition gives each word's rectangles on the screen"
```

---

### Task 6: The screen session

**Files:**
- Create: `adapters/macos/Sources/voisynk-mac/ScreenSession.swift`
- Modify: `adapters/macos/Sources/voisynk-mac/Session.swift`

A `Following` protocol (receive, follow, end) lets `runHighlight` drive either session; it's `Sendable` because the reading thread and signal handlers hand it to the main thread (both sessions are main-actor classes). `ScreenSession` says `placed` (way "text recognition", selection "") and `onScreen`, draws on word and style lines (cut to the box), takes ⌥-clicks inside the box, and every 0.5 s captures the box on another thread (the helper's main thread runs its own run loop, so main-actor tasks never start: results come back through `onMain`). `capturePicture` leaves out Voisynk's windows (the panel's process, `getppid()`, and the helper's layer, `getpid()`) and the pointer.

This code needs the screen, so it's checked by building here and by the smoke run in Step 3; the user's check is Task 9.

- [ ] **Step 1: Implement**

Create `adapters/macos/Sources/voisynk-mac/ScreenSession.swift`:

```swift
import AppKit
import ScreenCaptureKit
import VoisynkMacCore

// A screen pick's session: its words' rectangles come from the capture's text recognition, so it draws the spoken word
// and sentence on them, takes ⌥-clicks on them, and watches the box. Nothing can follow the words there, so anything
// changing under the box (a scroll, a window moving or coming over it) ends the highlight, and the panel opens in full.

/// How often the box is captured again and compared with the first capture.
let watchInterval: TimeInterval = 0.5

@MainActor
final class ScreenSession: Following {
    private let area: Bounds
    private let words: [CapturedWord]
    private var style: HighlightStyle
    private var word: Span?
    private var sentence: Span?
    private var lost = false
    private var watch = BoxWatch()
    private var lastWatch = Date.distantPast
    private var capturing = false
    /// Made on the first drawing, and again when the screens change.
    private var layer: Layer?
    private var clicks: ClickWatch?

    init(area: Bounds, words: [CapturedWord], style: HighlightStyle) {
        self.area = area
        self.words = words
        self.style = style
    }

    /// Say the words are placed (they're where recognition saw them) and on screen, and start watching.
    func start() {
        say(.placed(way: "text recognition", words: words.count, unmatched: 0, selection: ""))
        say(.onScreen)
        clicks = ClickWatch.start { [weak self] point in self?.click(at: point) ?? false }
        watchBox()
    }

    func receive(_ line: String) {
        do {
            switch try parseInput(line) {
            case .start, .startScreen:
                break  // the first line comes once, first
            case let .word(word, sentence):
                self.word = word
                self.sentence = sentence
                draw()
            case let .style(style):
                self.style = style
                draw()
            }
        } catch {
            FileHandle.standardError.write(Data("voisynk-mac highlight: \(error)\n".utf8))
        }
    }

    /// Every `followInterval`: capture the box again once `watchInterval` has passed.
    func follow() {
        if Date().timeIntervalSince(lastWatch) >= watchInterval { watchBox() }
    }

    /// Draw the spoken word and its sentence's line bands, cut to the box.
    private func draw() {
        guard !lost else { return }
        let wordRects = word.map { rects(overlapping: $0, in: words) } ?? []
        let bands = style.sentenceBand ? sentence.map { lineBands(rects(overlapping: $0, in: words)) } ?? [] : []
        if layer?.frames != NSScreen.screens.map(\.frame) {
            layer?.clear()
            layer = Layer()
        }
        layer?.show(word: clipped(wordRects, to: area), sentence: clipped(bands, to: area), style: style)
    }

    /// Capture the box (on another thread: this one runs its own run loop) and check it on this one.
    private func watchBox() {
        guard !capturing, !lost else { return }
        capturing = true
        lastWatch = Date()
        let area = area
        Task.detached {
            let picture = await capturePicture(of: area)
            onMain { [weak self] in self?.checked(picture) }
        }
    }

    private func checked(_ picture: Greyscale?) {
        capturing = false
        guard !lost else { return }
        if let reason = watch.check(picture, now: Date()) { lose(reason) }
    }

    /// An ⌥-click at `point`: on a word in the box, it's said to the panel (which reads from there) and taken from the
    /// app. Elsewhere in the box it's said as missed and goes on to the app; outside the box it just goes on.
    private func click(at point: CGPoint) -> Bool {
        guard !lost, cgRect(area).contains(point) else { return false }
        guard let index = wordContaining(point, in: words) else {
            say(.clickMissed(reason: "no word of the text there"))
            return false
        }
        say(.clicked(word: Span(start: words[index].start, end: words[index].end)))
        return true
    }

    private func lose(_ reason: String) {
        lost = true
        clicks?.stop()
        clicks = nil
        layer?.clear()
        layer = nil
        say(.lost(reason: reason))
    }

    /// The input closed, or the session was told to stop: clear the highlight and exit.
    func end() -> Never {
        clicks?.stop()
        layer?.clear()
        exit(0)
    }

    private func say(_ output: SessionOutput) {
        print(outputLine(output))
        fflush(stdout)
    }
}

/// The box, captured without Voisynk's own windows (its panel, and this session's highlight) or the pointer, as a small
/// greyscale picture; nil when it can't be captured (the screen locked, the box's display gone).
func capturePicture(of area: Bounds) async -> Greyscale? {
    guard let content = try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    else { return nil }
    let box = cgRect(area)
    guard let display = content.displays.first(where: { $0.frame.contains(CGPoint(x: box.midX, y: box.midY)) })
    else { return nil }
    let voisynk: Set<pid_t> = [getpid(), getppid()]
    let ours = content.windows.filter { window in window.owningApplication.map { voisynk.contains($0.processID) } ?? false }
    let configuration = SCStreamConfiguration()
    configuration.sourceRect = box.offsetBy(dx: -display.frame.minX, dy: -display.frame.minY)
    configuration.width = pictureWidth
    configuration.height = max(1, Int((Double(pictureWidth) * area.height / area.width).rounded()))
    configuration.showsCursor = false
    let filter = SCContentFilter(display: display, excludingWindows: ours)
    guard let image = try? await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration)
    else { return nil }
    return greyscale(image)
}
```

In `adapters/macos/Sources/voisynk-mac/Session.swift`, apply:

```diff
@@ -17,8 +17,19 @@ let lossLimit: TimeInterval = 2
 /// Set by the reading thread when the input closes: the main thread then stops following, and ends.
 let inputClosed = OSAllocatedUnfairLock(initialState: false)
 
+/// What runHighlight drives: a selection's session (`Session`) or a screen pick's (`ScreenSession`).
 @MainActor
-final class Session {
+protocol Following: AnyObject, Sendable {
+    /// A line from the desktop app, after the first.
+    func receive(_ line: String)
+    /// Called every `followInterval`.
+    func follow()
+    /// The input closed, or the session was told to stop.
+    func end() -> Never
+}
+
+@MainActor
+final class Session: Following {
     private let application: AXUIElement
     private let pid: pid_t
     private var style: HighlightStyle
@@ -192,26 +203,36 @@ func isReal(_ rect: Bounds) -> Bool {
     rect.width > 0 && rect.height > 0
 }
 
-/// Run a session: read the first line, find the words, then follow each word until the input closes.
+/// Run a session: read the first line, start a selection's or a screen pick's session, then follow each word until the
+/// input closes.
 @MainActor
 func runHighlight() throws -> Never {
     guard AXIsProcessTrusted() else { throw Failure.accessibility }
     // A closed output (Voisynk gone) must not kill the session before it puts a switch back: writes just fail.
     signal(SIGPIPE, SIG_IGN)
     guard let first = readLine() else { exit(0) }
-    guard case let .start(text, style, pid) = try parseInput(first) else {
-        throw Failure("The first line must carry the text and the style.")
-    }
-    // The app the text was copied from: Voisynk can come to the front as its panel shows (the first reading after
-    // launch, while macOS grants launch's activation), and hands the front back.
-    guard let pid = pid ?? NSWorkspace.shared.frontmostApplication?.processIdentifier else {
-        throw Failure("No app is in front.")
-    }
-    NSApplication.shared.setActivationPolicy(.accessory)  // windows need the app; no Dock icon, and no focus taken
-    // For every element (set on one element, it covers only that one): a hung app must not block a call for ~6 s.
-    AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 1.0)
-    let session = Session(pid: pid, style: style)
-    session.start(text: text)
+    let session: any Following
+    switch try parseInput(first) {
+    case let .start(text, style, pid):
+        // The app the text was copied from: Voisynk can come to the front as its panel shows (the first reading after
+        // launch, while macOS grants launch's activation), and hands the front back.
+        guard let pid = pid ?? NSWorkspace.shared.frontmostApplication?.processIdentifier else {
+            throw Failure("No app is in front.")
+        }
+        NSApplication.shared.setActivationPolicy(.accessory)  // windows need the app; no Dock icon, and no focus taken
+        // For every element (set on one element, it covers only that one): a hung app must not block a call for ~6 s.
+        AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 1.0)
+        let selection = Session(pid: pid, style: style)
+        selection.start(text: text)
+        session = selection
+    case let .startScreen(area, words, style):
+        NSApplication.shared.setActivationPolicy(.accessory)
+        let screen = ScreenSession(area: area, words: words, style: style)
+        screen.start()
+        session = screen
+    case .word, .style:
+        throw Failure("The first line must carry the text (or a screen pick's box and words) and the style.")
+    }
 
     // Lines are read on another thread and handled on the main one, where the windows are.
     let reader = Thread {
```

- [ ] **Step 2: Build (no warnings) and run the tests**

Run: `swift build 2>&1 | grep -E "error|warning: "; swift test 2>&1 | grep -E "Executed .* tests" | tail -1`
Expected: no `error` or `warning` lines; `Executed 126 tests, with 0 failures`

- [ ] **Step 3: Smoke-run the session on part of the screen**

The terminal running this needs Screen Recording and Accessibility (VS Code's terminal: VS Code). It draws a highlight at the top left of the screen for a few seconds.

```bash
swift build -c release 2>&1 | tail -1
./.build/release/voisynk-mac capture-text --rect 0,40,900,300 > /tmp/capture.json
python3 - > /tmp/screen-in.txt <<'PY'
import json
d = json.load(open("/tmp/capture.json"))
print(json.dumps({"area": {"x": 0, "y": 40, "width": 900, "height": 300}, "words": d["words"],
                  "style": {"color": "#ffe066", "kind": "fill", "sentenceBand": True}}))
w = d["words"]
print(json.dumps({"word": {"start": w[1]["start"], "end": w[1]["end"]}, "sentence": {"start": w[0]["start"], "end": w[3]["end"]}}))
PY
( cat /tmp/screen-in.txt; sleep 3 ) | ./.build/release/voisynk-mac highlight
```

Expected: `{"selection":"","state":"placed","unmatched":0,"way":"text recognition","words":N}`, then `{"state":"onScreen"}`, and nothing more (no `lost` while nothing under the box changes). Then run the last line again and, within 2 s, open a Finder window over the top left of the screen: it adds `{"reason":"what's under the box changed","state":"lost"}`.

- [ ] **Step 4: Commit**

```bash
git add adapters/macos
git commit -m "feat(macos): a screen pick's highlight session"
```

---

### Task 7: The desktop app starts a screen session

**Files:**
- Modify: `apps/desktop/src-tauri/src/helper.rs`, `apps/desktop/src-tauri/src/highlight.rs`, `apps/desktop/src-tauri/src/lib.rs`

`Capture` reads `words` (missing from an older helper: none). `screen_start_line` writes the screen session's first line. `HighlightSession::start` takes its first line ready-made, and `start_highlight` takes a function that makes it from the highlight settings: `start_line` for a selection (as before), `screen_start_line` for a screen pick. `picker_done` numbers a session when the capture has words and the setting is on (`new_highlight`), shows the panel with it (so it starts as the bar), and starts the helper.

- [ ] **Step 1: Write the failing tests**

In `apps/desktop/src-tauri/src/helper.rs`, apply:

```diff
@@ -150,6 +162,21 @@ mod tests {
         assert_eq!(older.pid, None);
     }
 
+    #[test]
+    fn reads_a_capture_with_its_words() {
+        let capture: Capture = parse(
+            Some(0),
+            r#"{"lines":1,"text":"Hi","words":[{"end":2,"rects":[{"height":4,"width":3,"x":1,"y":2}],"start":0}]}"#,
+            "",
+        )
+        .unwrap();
+        let word = CapturedWord { start: 0, end: 2, rects: vec![Rect { x: 1.0, y: 2.0, width: 3.0, height: 4.0 }] };
+        assert_eq!((capture.text.as_str(), capture.words), ("Hi", vec![word]));
+        // An older helper doesn't give the words.
+        let older: Capture = parse(Some(0), r#"{"lines":1,"text":"Hi"}"#, "").unwrap();
+        assert!(older.words.is_empty());
+    }
+
     #[test]
     fn tells_a_missing_permission_from_other_failures() {
         let missing = parse::<Selection>(Some(2), r#"{"code":"accessibility","error":"Needs Accessibility."}"#, "");
```

In `apps/desktop/src-tauri/src/highlight.rs`, apply:

```diff
@@ -235,7 +242,7 @@ mod tests {
     /// Start a session on `helper` whose answers arrive on the returned receiver.
     fn session(helper: &std::path::Path) -> (HighlightSession, mpsc::Receiver<HighlightState>) {
         let (sender, receiver) = mpsc::channel();
-        let session = HighlightSession::start(helper, "Hello world", &HighlightSettings::default(), None, move |state| {
+        let session = HighlightSession::start(helper, start_line("Hello world", &HighlightSettings::default(), None), move |state| {
             let _ = sender.send(state);
         })
         .unwrap();
@@ -250,6 +257,12 @@ mod tests {
     fn writes_each_line() {
         assert_eq!(start_line("Hi", &HighlightSettings::default(), None), format!(r#"{{"pid":null,"style":{STYLE},"text":"Hi"}}"#));
         assert_eq!(start_line("Hi", &HighlightSettings::default(), Some(668)), format!(r#"{{"pid":668,"style":{STYLE},"text":"Hi"}}"#));
+        let area = Rect { x: 10.0, y: 20.0, width: 400.0, height: 100.0 };
+        let words = [CapturedWord { start: 0, end: 2, rects: vec![Rect { x: 12.0, y: 24.0, width: 30.0, height: 20.0 }] }];
+        assert_eq!(
+            screen_start_line(area, &words, &HighlightSettings::default()),
+            format!(r#"{{"area":{{"height":100.0,"width":400.0,"x":10.0,"y":20.0}},"style":{STYLE},"words":[{{"end":2,"rects":[{{"height":20.0,"width":30.0,"x":12.0,"y":24.0}}],"start":0}}]}}"#)
+        );
         let word = Some(Span { start: 0, end: 5 });
         assert_eq!(word_line(word, Some(Span { start: 0, end: 11 })), r#"{"sentence":{"end":11,"start":0},"word":{"end":5,"start":0}}"#);
         assert_eq!(word_line(None, None), r#"{"sentence":null,"word":null}"#);
@@ -352,6 +365,6 @@ mod tests {
     fn a_helper_that_cannot_start_is_an_error() {
         let _turn = one_at_a_time();
         let missing = std::env::temp_dir().join("voisynk-no-such-helper");
-        assert!(HighlightSession::start(&missing, "Hi", &HighlightSettings::default(), None, |_| {}).is_err());
+        assert!(HighlightSession::start(&missing, start_line("Hi", &HighlightSettings::default(), None), |_| {}).is_err());
     }
 }
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd apps/desktop/src-tauri && cargo test -q 2>&1 | grep -E "^error" | sort | uniq -c`
Expected: errors including `cannot find struct, variant or union type \`CapturedWord\``, `cannot find function \`screen_start_line\``, `no field \`words\` on type \`helper::Capture\`` and `this function takes 5 arguments but 3 arguments were supplied`.

- [ ] **Step 3: Implement**

In `apps/desktop/src-tauri/src/helper.rs`, apply:

```diff
@@ -26,6 +26,18 @@ pub struct Selection {
 #[derive(Clone, Debug, PartialEq, Deserialize)]
 pub struct Capture {
     pub text: String,
+    /// Each word of `text` and where it is on the screen, for highlighting it there.
+    #[serde(default)]
+    pub words: Vec<CapturedWord>,
+}
+
+/// A word of a capture's text: its start and end in the text (UTF-16 units) and its rectangles on the screen (two for
+/// a word rejoined across a hyphen at a line end).
+#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
+pub struct CapturedWord {
+    pub start: usize,
+    pub end: usize,
+    pub rects: Vec<Rect>,
 }
 
 /// What `voisynk-mac permissions` returns.
```

In `apps/desktop/src-tauri/src/highlight.rs`, apply:

```diff
@@ -13,6 +13,8 @@ use std::time::Duration;
 use serde::{Deserialize, Serialize};
 use serde_json::json;
 
+use crate::helper::CapturedWord;
+use crate::placement::Rect;
 use crate::settings::{HighlightSettings, HighlightStyle};
 
 /// Core's Range: from `start` up to `end` (not included), in UTF-16 units of the copied text.
@@ -74,6 +76,11 @@ pub fn start_line(text: &str, settings: &HighlightSettings, pid: Option<i32>) ->
     json!({ "text": text, "style": style_value(settings), "pid": pid }).to_string()
 }
 
+/// A screen pick's first line: the picked box, the words text recognition found in it, and how to draw.
+pub fn screen_start_line(area: Rect, words: &[CapturedWord], settings: &HighlightSettings) -> String {
+    json!({ "area": area, "words": words, "style": style_value(settings) }).to_string()
+}
+
 /// The current word and sentence; None hides that part.
 pub fn word_line(word: Option<Span>, sentence: Option<Span>) -> String {
     json!({ "word": word, "sentence": sentence }).to_string()
@@ -119,10 +126,10 @@ impl Ending {
 }
 
 impl HighlightSession {
-    /// Start the helper at `helper` on `text`, in app `pid` (None: the app in front). `on_state` gets each of its
-    /// answers, on another thread; a helper that stops before it's ended is Lost (or NotPlaced, if it never said
-    /// whether it placed the words).
-    pub fn start(helper: &Path, text: &str, settings: &HighlightSettings, pid: Option<i32>, on_state: impl Fn(HighlightState) + Send + 'static) -> Result<Self, String> {
+    /// Start the helper at `helper` with `first_line` (`start_line` for a selection, `screen_start_line` for a screen
+    /// pick). `on_state` gets each of its answers, on another thread; a helper that stops before it's ended is Lost
+    /// (or NotPlaced, if it never said whether it placed the words).
+    pub fn start(helper: &Path, first_line: String, on_state: impl Fn(HighlightState) + Send + 'static) -> Result<Self, String> {
         let mut child = Command::new(helper)
             .arg("highlight")
             .stdin(Stdio::piped())
@@ -144,7 +151,7 @@ impl HighlightSession {
                 }
             }
         });
-        let _ = lines.send(start_line(text, settings, pid));
+        let _ = lines.send(first_line);
         let ended = Arc::new(AtomicBool::new(false));
         let (exit_signal, exited) = mpsc::channel();
         let ended_for_reader = ended.clone();
```

In `apps/desktop/src-tauri/src/lib.rs`, apply:

```diff
@@ -32,10 +32,10 @@ use tauri_plugin_store::StoreExt;
 
 use engine::{Engine, EngineStatus};
 use helper::{Capture, HelperError, Permissions, Selection};
-use highlight::{Ending, HighlightEvent, HighlightSession, HighlightState, Span};
+use highlight::{screen_start_line, start_line, Ending, HighlightEvent, HighlightSession, HighlightState, Span};
 use paths::Paths;
 use placement::{place, Rect};
-use settings::Settings;
+use settings::{HighlightSettings, Settings};
 use setup::Install;
 
 struct AppState {
@@ -299,9 +299,10 @@ fn new_highlight(app: &AppHandle, text: &str) -> Option<u64> {
     (enabled && !text.trim().is_empty()).then(|| state.highlight_generation.fetch_add(1, Ordering::SeqCst) + 1)
 }
 
-/// Start highlight session `session` on `text`, in app `pid` (None: the app in front). Its answers go to the panel as
-/// "highlight-state" while it's the current session; one that can't start is NotPlaced, so the panel stays full.
-fn start_highlight(app: &AppHandle, session: u64, text: &str, pid: Option<i32>) {
+/// Start highlight session `session` with the first line `first_line` makes from the highlight settings (`start_line`
+/// for a selection, `screen_start_line` for a screen pick). Its answers go to the panel as "highlight-state" while it's
+/// the current session; one that can't start is NotPlaced, so the panel stays full.
+fn start_highlight(app: &AppHandle, session: u64, first_line: impl FnOnce(&HighlightSettings) -> String) {
     let state = app.state::<AppState>();
     let settings = state.settings.lock().unwrap().highlight.clone();
     let handle = app.clone();
@@ -311,7 +312,7 @@ fn start_highlight(app: &AppHandle, session: u64, text: &str, pid: Option<i32>)
         }
     };
     let started = match &state.paths.helper {
-        Ok(helper) => HighlightSession::start(helper, text, &settings, pid, on_state),
+        Ok(helper) => HighlightSession::start(helper, first_line(&settings), on_state),
         Err(error) => Err(error.clone()),
     };
     match started {
@@ -374,7 +375,7 @@ fn read_selection(app: AppHandle) {
                     give_front_back(&app, pid);
                 }
                 if let Some(session) = session {
-                    start_highlight(&app, session, &text, selection.pid);
+                    start_highlight(&app, session, |settings| start_line(&text, settings, selection.pid));
                 }
             }
             Err(error) => report(&app, error),
@@ -715,7 +716,12 @@ fn picker_done(app: AppHandle, rect: Option<Rect>) {
         match helper::run::<Capture>(&helper, &["capture-text", "--rect", &arg]) {
             Ok(capture) => {
                 end_highlight(&app);
-                read_in_panel(&app, capture.text, "Screen".into(), Some(area), "No text found", None);
+                // Highlighted on the screen, where text recognition saw the words, when it gave their rectangles.
+                let session = if capture.words.is_empty() { None } else { new_highlight(&app, &capture.text) };
+                read_in_panel(&app, capture.text, "Screen".into(), Some(area), "No text found", session);
+                if let Some(session) = session {
+                    start_highlight(&app, session, |settings| screen_start_line(area, &capture.words, settings));
+                }
             }
             Err(error) => report(&app, error),
         }
```

- [ ] **Step 4: Run the tests and clippy**

Run: `cargo test -q 2>&1 | grep "test result" | head -1; cargo clippy -q --all-targets 2>&1 | tail -3`
Expected: `test result: ok. 94 passed`; clippy prints nothing.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri
git commit -m "feat(desktop): highlight a screen pick in place, from its captured words"
```

---

### Task 8: The reading log for a screen pick

**Files:**
- Modify: `apps/desktop/src/reading/logbook.ts`
- Test: `apps/desktop/src/reading/logbook.test.ts`

A screen pick has no selection to take away (`selection: ""`), so its placed line ends at "unmatched)".

- [ ] **Step 1: Write the failing test**

In `apps/desktop/src/reading/logbook.test.ts`, apply:

```diff
@@ -43,6 +43,10 @@ describe("highlightNote", () => {
     expect(highlightNote(at, { state: "placed", way: "static text", words: 212, unmatched: 3, selection: "removed with a click" })).toBe(
       "── 11:05:02 · Highlight in the app: placed with static text (212 words, 3 unmatched; selection removed with a click) ──",
     );
+    // A screen pick has no selection to take away.
+    expect(highlightNote(at, { state: "placed", way: "text recognition", words: 40, unmatched: 0, selection: "" })).toBe(
+      "── 11:05:02 · Highlight in the app: placed with text recognition (40 words, 0 unmatched) ──",
+    );
     expect(highlightNote(at, { state: "clickMissed", reason: "no word of the text there" })).toBe(
       "── 11:05:02 · Highlight in the app: ⌥-click left to the app (no word of the text there) ──",
     );
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd apps/desktop && npx vitest run src/reading/logbook.test.ts 2>&1 | grep "Tests "`
Expected: `Tests  1 failed | 6 passed (7)`

- [ ] **Step 3: Implement**

In `apps/desktop/src/reading/logbook.ts`, apply:

```diff
@@ -32,12 +32,12 @@ export function voiceChange(now: Date, voice: string): string {
 }
 
 /** The note saying how the highlight in the app went: placed (which way, and how taking the app's selection away
- * went), not placed or lost (why), or an ⌥-click left to the app (why). Null for on and off screen, which change too
- * often to log, and for a word clicked. */
+ * went, when there was one: a screen pick has none), not placed or lost (why), or an ⌥-click left to the app (why).
+ * Null for on and off screen, which change too often to log, and for a word clicked. */
 export function highlightNote(now: Date, state: HighlightState): string | null {
   const said =
     state.state === "placed"
-      ? `placed with ${state.way} (${state.words} words, ${state.unmatched} unmatched; selection ${state.selection})`
+      ? `placed with ${state.way} (${state.words} words, ${state.unmatched} unmatched${state.selection ? `; selection ${state.selection}` : ""})`
       : state.state === "notPlaced"
         ? `not placed (${state.reason})`
         : state.state === "lost"
```

- [ ] **Step 4: Run the tests and the typecheck**

Run: `npx vitest run 2>&1 | grep "Tests "; npx tsc --noEmit -p . && echo tsc ok`
Expected: `Tests  66 passed (66)`, then `tsc ok`

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/reading
git commit -m "feat(desktop): log a placed screen pick without the selection"
```

---

### Task 9: The user's check on the Mac, and the decision log

- [ ] **Step 1: Every suite**

```bash
(cd adapters/macos && swift test 2>&1 | grep "Executed .* tests" | tail -1 && swift build -c release 2>&1 | tail -1)
(cd experiments/in-place-highlight && swift build 2>&1 | tail -1)
(cd apps/desktop/src-tauri && cargo test -q 2>&1 | grep "test result" | head -1 && cargo clippy -q --all-targets)
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p .)
(cd core && npx vitest run 2>&1 | grep "Tests ")
(cd interfaces/browser && npx vitest run 2>&1 | grep "Tests ")
```

Expected: Swift 126, probe builds, Rust 94 and clippy clean, desktop 66 and tsc clean, Core 339, browser 19.

- [ ] **Step 2: The user checks on the Mac** (`npm run tauri dev` in `apps/desktop`, from the worktree, after the release helper build above)

1. Pick a box over text in Chrome (⌥⇧Space): the panel shows as the bar, and the spoken word and its sentence band move inside the box.
2. The same in a PDF in Preview, and in the VS Code editor.
3. Scroll the page under the box: within about half a second the highlight goes and the full panel opens; the log says "lost (what's under the box changed)".
4. Pick again, then move the window, and then put another window over the box: each opens the full panel.
5. ⌥-click a word in the box: it reads from there. ⌥-click between words in the box: nothing is taken from the app.
6. Pick a box over text with a blinking cursor in it (an editor): the highlight stays.
7. Turn "Highlight in the app" off in Settings, and pick: the full panel, as before.
8. A selection reading (⌥Space) still highlights in the app as in 2a.

- [ ] **Step 3: Fix what the check finds**, each with its test, and add a row to the table below for each change.

- [ ] **Step 4: Add §26 to `TECHNICAL_DECISION.md`** (after §25): what a screen pick highlights and how (words and rectangles from text recognition, the screen session, the box watched by comparing pictures, ⌥-click), what's open (following a scroll by recognising again; text recognition for selections, 4e step 2c), and "Closed from §25: screen-picker reads in place".

- [ ] **Step 5: Commit**

```bash
git add TECHNICAL_DECISION.md docs
git commit -m "docs: in-place highlighting for screen picks, §26"
```

Then finishing (superpowers:finishing-a-development-branch): push the branch and hand the user the pull/new link and the PR description (no gh CLI; no attribution).

---

## What changed while executing

| Task | Commit | Change |
| --- | --- | --- |
| 3 | bb378ab | Review: the box watch's tests pin both thresholds at their edges (exactly 1% and exactly 24 don't count); the unseen clock's comments say it starts at the first failed capture. |
| 6 | 242805d | Smoke run: about half the runs said `lost` just after the first word was drawn. A capture's window list was taken before the highlight layer's windows existed, so it couldn't leave them out. A capture started before the current layer is now thrown away (`layerCount`). Also, a capture still out at the next 0.5 s check counts as failed, so one that hangs still ends in "the screen can't be seen" (about 2.5 s after it began). 0 false `lost` in 16 runs after. |
| 6 | 2c2590f | Review: after a hung capture's `lost`, `follow()` kept saying `lost` every 0.5 s; it now stops at `lost`. A thrown-away picture is retaken on the next tick, so the reference comes sooner after the first word. |
| 7 | 597b75e | Review: `new_highlight`'s comment says it numbers screen picks' sessions too. |
| 9 | ffaa4b3 | Mac check: the user didn't want the full panel over the screen while picking. The picker opening now puts the panel away (pausing its reading, as closing does); it shows again with the pick, or as it was if the pick is cancelled. |
| 9 | (this commit) | Mac check: scrolling stops a screen pick's highlight, so the user asked to be told to keep the page still: a second line in the picker's hint, and a frame around the box while it's read (`Layer.show(box:)`). |
