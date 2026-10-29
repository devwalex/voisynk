import XCTest
@testable import VoisynkMacCore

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

    func testUnicodeNormalisationIsADifferenceNotAnExactMatch() {
        // The same text to Swift's ==, but not unit by unit: é against e and a combining acute accent.
        let match = matchWords(copied: "caf\u{E9} ok", app: "cafe\u{301} ok")
        XCTAssertEqual(match.match.kind, "different")
        XCTAssertEqual(match.match.offset, 3)
        XCTAssertEqual(match.ranges, [nil, nil])
    }

    func testADifferenceInsideAnEmojiStartsAtTheEmoji() {
        // 👋 and 👍 share their first UTF-16 unit.
        let match = matchWords(copied: "a👋 b", app: "a👍 b")
        XCTAssertEqual(match.match, TextMatch(kind: "different", offset: 1, copied: "a|👋 b", app: "a|👍 b"))
        XCTAssertEqual(match.ranges, [nil, nil])
    }

    func testLeadingWhitespaceInTheAppsTextShiftsTheRanges() {
        let match = matchWords(copied: "one", app: "  one")
        XCTAssertEqual(match.match, TextMatch(kind: "whitespace only"))
        XCTAssertEqual(match.ranges, [TextRange(start: 2, length: 3)])
    }

    func testSameTextIgnoresOnlyWhitespace() {
        XCTAssertTrue(sameText("perception.The", "perception.\nThe"))
        XCTAssertFalse(sameText("word", "wor"))
        XCTAssertFalse(sameText("caf\u{E9}", "cafe\u{301}"))
    }

    func testEmptyTextsMatch() {
        XCTAssertEqual(matchWords(copied: "", app: "").match, TextMatch(kind: "exact"))
        XCTAssertEqual(matchWords(copied: "  ", app: "").match, TextMatch(kind: "whitespace only"))
    }
}
