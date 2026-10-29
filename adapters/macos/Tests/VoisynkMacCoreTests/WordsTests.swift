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

    func testADifferenceIsReportedWithContextAndTheMatchPicksUpAfterIt() {
        let match = matchWords(copied: "read the docs now", app: "read the dogs now")
        XCTAssertEqual(match.match, TextMatch(kind: "different", offset: 11, copied: "read the do|cs now", app: "read the do|gs now"))
        XCTAssertEqual(match.ranges, [TextRange(start: 0, length: 4), TextRange(start: 5, length: 3), nil, TextRange(start: 14, length: 3)])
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
        XCTAssertEqual(match.ranges, [nil, TextRange(start: 6, length: 2)])
    }

    func testADifferenceInsideAnEmojiStartsAtTheEmoji() {
        // 👋 and 👍 share their first UTF-16 unit.
        let match = matchWords(copied: "a👋 b", app: "a👍 b")
        XCTAssertEqual(match.match, TextMatch(kind: "different", offset: 1, copied: "a|👋 b", app: "a|👍 b"))
        XCTAssertEqual(match.ranges, [nil, TextRange(start: 4, length: 1)])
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
        // The difference is at w1; "tail" is as many words past it as there are fillers.
        func tail(after fillers: Int) -> VoisynkMacCore.TextRange? {
            let skipped = (1...fillers).map { "w\($0)" }.joined(separator: " ")
            return matchWords(copied: "start \(skipped) tail end", app: "start tail end").ranges.last!
        }
        XCTAssertEqual(tail(after: 20), TextRange(start: 11, length: 3))
        XCTAssertNil(tail(after: 21))
    }

    func testACharacterOnlyAppsUsuallyHaveIsMatchedWhenTheCopyHasItToo() {
        // Text copied from the web can keep its zero-width spaces.
        let match = matchWords(copied: "a\u{200B}b c", app: "a\u{200B}b c")
        XCTAssertEqual(match.match, TextMatch(kind: "exact"))
        XCTAssertEqual(match.ranges, [TextRange(start: 0, length: 3), TextRange(start: 4, length: 1)])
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

    func testTheLastWordOneCharacterOverIsShiftedBack() {
        // The range runs past the end of the text, where the app gives no text at all.
        let text = "\tDear Salami,"
        XCTAssertEqual(shiftedRange(TextRange(start: 7, length: 7), word: "Salami,", textAt: { slice(text, $0) }), TextRange(start: 6, length: 7))
    }

    func testARangeMoreThanThreeOverIsDropped() {
        let text = "abcd word"
        XCTAssertNil(shiftedRange(TextRange(start: 0, length: 4), word: "word", textAt: { slice(text, $0) }))
    }

    func testARangeTheAppCantBeAskedAboutStays() {
        XCTAssertEqual(shiftedRange(TextRange(start: 5, length: 2), word: "hi", textAt: { _ in nil }), TextRange(start: 5, length: 2))
    }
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
    let units = Array(text.utf16)
    guard range.start >= 0, range.start + range.length <= units.count else { return nil }
    return String(decoding: units[range.start..<(range.start + range.length)], as: UTF16.self)
}
