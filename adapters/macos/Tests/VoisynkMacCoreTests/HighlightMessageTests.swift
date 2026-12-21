import XCTest
@testable import VoisynkMacCore

final class HighlightMessageTests: XCTestCase {
    let fill = HighlightStyle(kind: .fill, color: "#ffe066", sentenceBand: true)

    func testReadsTheFirstLine() throws {
        let line = ##"{"style":{"color":"#ffe066","kind":"fill","sentenceBand":true},"text":"Hello world"}"##
        XCTAssertEqual(try parseInput(line), .start(text: "Hello world", style: fill, pid: nil))
    }

    func testReadsTheAppToHighlightInFromTheFirstLine() throws {
        let line = ##"{"pid":668,"style":{"color":"#ffe066","kind":"fill","sentenceBand":true},"text":"Hi"}"##
        XCTAssertEqual(try parseInput(line), .start(text: "Hi", style: fill, pid: 668))
    }

    func testReadsAScreenPicksFirstLine() throws {
        let line = ##"{"area":{"height":100,"width":400,"x":10,"y":20},"style":{"color":"#ffe066","kind":"fill","sentenceBand":true},"words":[{"end":2,"rects":[{"height":20,"width":30,"x":12,"y":24}],"start":0}]}"##
        XCTAssertEqual(try parseInput(line), .startScreen(
            area: Bounds(x: 10, y: 20, width: 400, height: 100),
            words: [CapturedWord(start: 0, end: 2, rects: [Bounds(x: 12, y: 24, width: 30, height: 20)])],
            style: fill))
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
            ##"{"style":{"color":"#ＦＦ0000","kind":"fill","sentenceBand":true}}"##,  // fullwidth digits
            #"{"word":{"end":2,"start":5}}"#,
            #"{"word":{"end":2,"start":-1}}"#,
            #"{"area":{"height":100,"width":400,"x":10,"y":20},"words":[]}"#,  // a screen pick without its style
            ##"{"area":{"height":100,"width":400,"x":10,"y":20},"style":{"color":"#ffe066","kind":"fill","sentenceBand":true}}"##,
            ##"{"area":{"height":0,"width":400,"x":10,"y":20},"style":{"color":"#ffe066","kind":"fill","sentenceBand":true},"words":[]}"##,
        ] {
            XCTAssertThrowsError(try parseInput(line), line)
        }
    }

    func testAnErrorQuotesOnlyTheStartOfALongLine() {
        // The first line holds the whole copied text, which can be long or private.
        let line = "not json " + String(repeating: "x", count: 500)
        XCTAssertThrowsError(try parseInput(line)) { error in
            XCTAssertLessThan((error as? Failure)?.error.count ?? .max, 120)
        }
    }

    func testASpanIsARangeOfTheText() {
        XCTAssertEqual(Span(start: 4, end: 9).range, TextRange(start: 4, length: 5))
    }

    func testWritesEachOutputLine() {
        XCTAssertEqual(outputLine(.placed(way: "static text", words: 212, unmatched: 3, selection: "removed with a click")),
                       #"{"selection":"removed with a click","state":"placed","unmatched":3,"way":"static text","words":212}"#)
        XCTAssertEqual(outputLine(.notPlaced(reason: "every rectangle is 0×0")), #"{"reason":"every rectangle is 0×0","state":"notPlaced"}"#)
        XCTAssertEqual(outputLine(.onScreen), #"{"state":"onScreen"}"#)
        XCTAssertEqual(outputLine(.offScreen), #"{"state":"offScreen"}"#)
        XCTAssertEqual(outputLine(.lost(reason: "the window closed")), #"{"reason":"the window closed","state":"lost"}"#)
        XCTAssertEqual(outputLine(.clicked(word: Span(start: 12, end: 17))),
                       #"{"state":"clicked","word":{"end":17,"start":12}}"#)
        XCTAssertEqual(outputLine(.clickMissed(reason: "no word there")), #"{"reason":"no word there","state":"clickMissed"}"#)
    }

    func testALatePlacingSaysAfterHowLong() {
        XCTAssertEqual(outputLine(.placedLate(way: "static text", words: 5, unmatched: 0, selection: "kept", after: 4.25)),
                       #"{"after":4.25,"selection":"kept","state":"placed","unmatched":0,"way":"static text","words":5}"#)
    }

    func testNotPlacedYetSaysItKeepsTrying() {
        XCTAssertEqual(outputLine(.notPlacedYet(reason: "x")), #"{"reason":"x","retrying":true,"state":"notPlaced"}"#)
    }
}
