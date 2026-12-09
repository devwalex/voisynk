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
                       #"{"fellBack":false,"lines":1,"text":"Hi","words":[{"end":2,"rects":[{"height":4,"width":3,"x":1,"y":2}],"start":0}]}"#)
    }
}
