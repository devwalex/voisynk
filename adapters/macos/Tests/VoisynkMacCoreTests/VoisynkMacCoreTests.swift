import AppKit
import XCTest
@testable import VoisynkMacCore

/// A box on line `row` (0-based, 0.04 tall, rows 0.05 apart) starting at `x`.
private func box(_ text: String, row: Double, x: Double = 0.1, gapBefore: Double = 0) -> TextBox {
    TextBox(text: text, x: x, y: 0.1 + row * 0.05 + gapBefore, width: 0.3, height: 0.04)
}

final class ReadingOrderTests: XCTestCase {
    func testReadsTopToBottomThenLeftToRight() {
        let boxes = [box("third", row: 1), box("second", row: 0, x: 0.5), box("first", row: 0)]
        XCTAssertEqual(readingOrder(boxes).text, "first second third")
        XCTAssertEqual(readingOrder(boxes).lines, 2)
    }

    func testJoinsTheLinesOfAParagraphWithSpaces() {
        let boxes = [box("A sentence that wraps", row: 0), box("onto the next line.", row: 1)]
        XCTAssertEqual(readingOrder(boxes).text, "A sentence that wraps onto the next line.")
    }

    func testRejoinsAWordHyphenatedAtALineEnd() {
        let boxes = [box("an exam-", row: 0), box("ple of it", row: 1)]
        XCTAssertEqual(readingOrder(boxes).text, "an example of it")
    }

    func testKeepsAHyphenBeforeACapitalOrANumber() {
        let boxes = [box("Wi-", row: 0), box("Fi and 2-", row: 1), box("3 times", row: 2)]
        XCTAssertEqual(readingOrder(boxes).text, "Wi- Fi and 2- 3 times")
    }

    func testKeepsEachListItemOnItsOwnLine() {
        let boxes = [
            box("Description", row: 0), box("• feat: Add entities and DTOs for", row: 1), box("unit management", row: 2),
            box("• Merge branch 'main'", row: 3), box("2) Refactor units", row: 4),
        ]
        XCTAssertEqual(
            readingOrder(boxes).text,
            "Description\n• feat: Add entities and DTOs for unit management\n• Merge branch 'main'\n2) Refactor units")
    }

    func testStartsAParagraphAfterABigGap() {
        let boxes = [box("First paragraph.", row: 0), box("Second paragraph.", row: 1, gapBefore: 0.06)]
        XCTAssertEqual(readingOrder(boxes).text, "First paragraph.\n\nSecond paragraph.")
    }

    func testKeepsASpacedDashAndStillRejoinsAHyphenatedWord() {
        let dash = [box("this -", row: 0), box("and that", row: 1)]
        XCTAssertEqual(readingOrder(dash).text, "this - and that")
        let word = [box("an exam-", row: 0), box("ple of it", row: 1)]
        XCTAssertEqual(readingOrder(word).text, "an example of it")
    }

    func testIgnoresEmptyBoxes() {
        XCTAssertEqual(readingOrder([box("  ", row: 0)]).text, "")
        XCTAssertEqual(readingOrder([]).lines, 0)
        XCTAssertEqual(readingOrder([]).words, [])
    }

    func testGivesEachWordsPlaceInTheTextAndInItsBox() {
        let boxes = [box("third", row: 1), box("second", row: 0, x: 0.5), box("first", row: 0)]
        XCTAssertEqual(readingOrder(boxes).words, [
            OrderedWord(start: 0, end: 5, parts: [BoxPart(box: 2, start: 0, end: 5)]),
            OrderedWord(start: 6, end: 12, parts: [BoxPart(box: 1, start: 0, end: 6)]),
            OrderedWord(start: 13, end: 18, parts: [BoxPart(box: 0, start: 0, end: 5)]),
        ])
    }

    func testGivesAWordRejoinedAcrossAHyphenBothItsParts() {
        let boxes = [box("an exam-", row: 0), box("ple of it", row: 1)]
        XCTAssertEqual(readingOrder(boxes).words, [
            OrderedWord(start: 0, end: 2, parts: [BoxPart(box: 0, start: 0, end: 2)]),
            OrderedWord(start: 3, end: 10, parts: [BoxPart(box: 0, start: 3, end: 8), BoxPart(box: 1, start: 0, end: 3)]),
            OrderedWord(start: 11, end: 13, parts: [BoxPart(box: 1, start: 4, end: 6)]),
            OrderedWord(start: 14, end: 16, parts: [BoxPart(box: 1, start: 7, end: 9)]),
        ])
    }

    func testPlacesWordsAfterAParagraphBreakAndAListLine() {
        let boxes = [box("First.", row: 0), box("Second.", row: 1, gapBefore: 0.06), box("• item", row: 2, gapBefore: 0.06)]
        let ordered = readingOrder(boxes)
        XCTAssertEqual(ordered.text, "First.\n\nSecond.\n• item")
        XCTAssertEqual(ordered.words.map { [$0.start, $0.end] }, [[0, 6], [8, 15], [16, 17], [18, 22]])
    }

    func testCountsInUTF16AndSkipsABoxsSpaces() {
        let ordered = readingOrder([box("  café 😀 ok ", row: 0)])
        XCTAssertEqual(ordered.text, "café 😀 ok")
        XCTAssertEqual(ordered.words, [
            OrderedWord(start: 0, end: 4, parts: [BoxPart(box: 0, start: 2, end: 6)]),
            OrderedWord(start: 5, end: 7, parts: [BoxPart(box: 0, start: 7, end: 9)]),
            OrderedWord(start: 8, end: 10, parts: [BoxPart(box: 0, start: 10, end: 12)]),
        ])
    }
}

final class OutputTests: XCTestCase {
    func testWritesASelectionWithAndWithoutBounds() {
        let withBounds = SelectionResult(
            text: "Hi", bounds: Bounds(x: 1, y: 2, width: 3, height: 4), app: "Safari", pid: 42, method: "accessibility")
        XCTAssertEqual(
            json(withBounds),
            #"{"app":"Safari","bounds":{"height":4,"width":3,"x":1,"y":2},"method":"accessibility","pid":42,"text":"Hi"}"#)
        let without = SelectionResult(text: "", bounds: nil, app: "Terminal", pid: nil, method: "copy")
        XCTAssertEqual(json(without), #"{"app":"Terminal","bounds":null,"method":"copy","pid":null,"text":""}"#)
    }

    func testWritesAFailureWithItsExitCode() {
        XCTAssertEqual(Failure.accessibility.exitCode, 2)
        XCTAssertTrue(json(Failure.screenRecording).contains(#""code":"screen-recording""#))
        XCTAssertEqual(Failure("boom").exitCode, 1)
        XCTAssertEqual(json(Failure("boom")), #"{"error":"boom"}"#)
    }

    func testWritesWhetherACaptureFellBack() {
        let fellBack = CaptureResult(text: "", lines: 0, words: [], fellBack: true)
        XCTAssertEqual(json(fellBack), #"{"fellBack":true,"lines":0,"text":"","words":[]}"#)
    }

    func testReadsACaptureWithOrWithoutFellBack() throws {
        // The recognize child's answer: written by this same code, but an answer without the key still reads.
        let without = try JSONDecoder().decode(CaptureResult.self, from: Data(#"{"lines":1,"text":"Hi","words":[]}"#.utf8))
        XCTAssertEqual(without, CaptureResult(text: "Hi", lines: 1, words: []))
        XCTAssertFalse(without.fellBack)
        let with = try JSONDecoder().decode(
            CaptureResult.self, from: Data(#"{"fellBack":true,"lines":1,"text":"Hi","words":[]}"#.utf8))
        XCTAssertTrue(with.fellBack)
        let roundTrip = CaptureResult(text: "Hi", lines: 1, words: [
            CapturedWord(start: 0, end: 2, rects: [Bounds(x: 1, y: 2, width: 3, height: 4)]),
        ])
        XCTAssertEqual(try JSONDecoder().decode(CaptureResult.self, from: Data(json(roundTrip).utf8)), roundTrip)
    }

    func testWritesAndReadsAWarmUp() throws {
        XCTAssertEqual(json(WarmResult(seconds: 0.21)), #"{"seconds":0.21}"#)
        XCTAssertEqual(
            try JSONDecoder().decode(WarmResult.self, from: Data(#"{"seconds":28.4}"#.utf8)), WarmResult(seconds: 28.4))
    }

    func testParsesARect() throws {
        XCTAssertEqual(try parseRect("10, 20,300,40.5"), Bounds(x: 10, y: 20, width: 300, height: 40.5))
        XCTAssertThrowsError(try parseRect("10,20,0,40"))
        XCTAssertThrowsError(try parseRect("10,20,30"))
        XCTAssertThrowsError(try parseRect("a,b,c,d"))
        XCTAssertThrowsError(try parseRect("nan,0,10,5"))
        XCTAssertThrowsError(try parseRect("0,0,inf,5"))
    }
}

final class PasteboardTests: XCTestCase {
    private func privatePasteboard() -> NSPasteboard {
        NSPasteboard(name: .init("voisynk-test-\(UUID())"))
    }

    private func contents(_ pasteboard: NSPasteboard) -> [[String]] {
        (pasteboard.pasteboardItems ?? []).map { item in
            item.types.map { "\($0.rawValue)=\(item.data(forType: $0).map { $0.base64EncodedString() } ?? "")" }
        }
    }

    private func fill(_ pasteboard: NSPasteboard, _ items: [[(String, String)]]) {
        pasteboard.clearContents()
        let made = items.map { pairs -> NSPasteboardItem in
            let item = NSPasteboardItem()
            for (type, value) in pairs { item.setData(Data(value.utf8), forType: .init(type)) }
            return item
        }
        pasteboard.writeObjects(made)
    }

    func testRestoresSeveralItemsWithSeveralTypesExactly() {
        let pasteboard = privatePasteboard()
        defer { pasteboard.releaseGlobally() }
        fill(pasteboard, [
            [("public.utf8-plain-text", "one"), ("public.html", "<b>one</b>")],
            [("public.utf8-plain-text", "two"), ("com.example.custom", "\u{1}\u{2}binary")],
        ])
        let before = contents(pasteboard)
        let saved = snapshot(pasteboard)
        XCTAssertEqual(saved.count, 2)

        pasteboard.clearContents()
        pasteboard.setString("copied selection", forType: .string)
        restore(saved, to: pasteboard)

        XCTAssertEqual(contents(pasteboard), before)
        XCTAssertEqual(snapshot(pasteboard).map { $0.map { "\($0.0.rawValue)=\($0.1.base64EncodedString())" } }, before)
    }

    func testKeepsTheConcealedMarkerType() {
        let pasteboard = privatePasteboard()
        defer { pasteboard.releaseGlobally() }
        fill(pasteboard, [[("public.utf8-plain-text", "secret"), ("org.nspasteboard.ConcealedType", "")]])
        let saved = snapshot(pasteboard)
        pasteboard.clearContents()
        restore(saved, to: pasteboard)
        let types = pasteboard.pasteboardItems?.first?.types.map(\.rawValue) ?? []
        XCTAssertTrue(types.contains("org.nspasteboard.ConcealedType"))
        XCTAssertEqual(pasteboard.string(forType: .string), "secret")
    }

    func testAnEmptyPasteboardStaysEmpty() {
        let pasteboard = privatePasteboard()
        defer { pasteboard.releaseGlobally() }
        pasteboard.clearContents()
        let saved = snapshot(pasteboard)
        XCTAssertTrue(saved.isEmpty)
        pasteboard.setString("something", forType: .string)
        restore(saved, to: pasteboard)
        XCTAssertTrue((pasteboard.pasteboardItems ?? []).isEmpty)
    }
}

final class RecognizeTests: XCTestCase {
    /// A white image with each line of `lines` drawn in black, top to bottom; "" leaves a blank line.
    private func image(_ lines: [String]) -> CGImage {
        let width = 900, lineHeight = 44
        let height = lineHeight * (lines.count + 1)
        let context = CGContext(
            data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        let font = CTFontCreateWithName("Helvetica" as CFString, 26, nil)
        for (i, line) in lines.enumerated() where !line.isEmpty {
            let attributes: [CFString: Any] = [kCTFontAttributeName: font, kCTForegroundColorAttributeName: CGColor(red: 0, green: 0, blue: 0, alpha: 1)]
            let text = CTLineCreateWithAttributedString(CFAttributedStringCreate(nil, line as CFString, attributes as CFDictionary))
            context.textPosition = CGPoint(x: 20, y: CGFloat(height - lineHeight * (i + 1)))
            CTLineDraw(text, context)
        }
        return context.makeImage()!
    }

    func testRecognisesTextInReadingOrderWithParagraphs() throws {
        let result = try recognizeText(in: image([
            "Voisynk reads text aloud and highlights",
            "each word as it is spoken.",
            "",
            "A second paragraph follows here.",
        ]))
        XCTAssertEqual(
            result.text,
            "Voisynk reads text aloud and highlights each word as it is spoken.\n\nA second paragraph follows here.")
        XCTAssertEqual(result.lines, 3)
    }

    func testFindsNothingInABlankImage() throws {
        let result = try recognizeText(in: image([""]))
        XCTAssertEqual(result.text, "")
        XCTAssertEqual(result.words, [])
    }

    func testGivesEachWordsPlaceInTheTextAndOnTheScreen() throws {
        // The image is 900 × 88 points of screen at (100, 200); the line is drawn from x 20, on a baseline 44 down.
        let area = Bounds(x: 100, y: 200, width: 900, height: 88)
        let result = try recognizeText(in: image(["Voisynk reads text aloud"]), area: area)
        let utf16 = Array(result.text.utf16)
        let texts = result.words.map { String(decoding: utf16[$0.start..<$0.end], as: UTF16.self) }
        XCTAssertEqual(texts, ["Voisynk", "reads", "text", "aloud"])
        let rects = result.words.map { $0.rects.first! }
        for rect in rects {
            XCTAssertGreaterThanOrEqual(rect.x, 110)  // the text starts 20 px in
            XCTAssertLessThan(rect.x + rect.width, 1000)
            XCTAssertGreaterThanOrEqual(rect.y, 200)
            XCTAssertLessThan(rect.y + rect.height, 260)  // the baseline is at 244, and the boxes reach a little below
        }
        XCTAssertEqual(rects.map(\.x), rects.map(\.x).sorted())  // left to right
    }
}
