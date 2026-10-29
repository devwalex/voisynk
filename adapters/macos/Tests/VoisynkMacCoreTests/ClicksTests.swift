import CoreGraphics
import XCTest
@testable import VoisynkMacCore

final class SeekClickTests: XCTestCase {
    func testOptionAloneIsASeekClick() {
        XCTAssertTrue(isSeekClick([.maskAlternate]))
        XCTAssertTrue(isSeekClick([.maskAlternate, .maskAlphaShift]))  // caps lock doesn't count
    }

    func testAPlainClickOrAnotherModifierIsNot() {
        XCTAssertFalse(isSeekClick([]))
        XCTAssertFalse(isSeekClick([.maskAlternate, .maskCommand]))
        XCTAssertFalse(isSeekClick([.maskAlternate, .maskShift]))
        XCTAssertFalse(isSeekClick([.maskAlternate, .maskControl]))
    }
}

final class WordAtTests: XCTestCase {
    /// Three lines of four words, 20 pt tall, each word 40 pt wide with 10 pt between.
    let lines: [Bounds] = (0..<12).map { index in
        Bounds(x: 10 + Double(index % 4) * 50, y: 100 + Double(index / 4) * 20, width: 40, height: 16)
    }

    func testFindsTheWordUnderThePoint() {
        let rect: (Int) -> Bounds? = { self.lines[$0] }
        XCTAssertEqual(wordAt(CGPoint(x: 15, y: 105), count: 12, rect: rect), 0)
        XCTAssertEqual(wordAt(CGPoint(x: 120, y: 125), count: 12, rect: rect), 6)
        XCTAssertEqual(wordAt(CGPoint(x: 200, y: 150), count: 12, rect: rect), 11)
    }

    func testBetweenWordsOrLinesOrOutsideTheTextIsNone() {
        let rect: (Int) -> Bounds? = { self.lines[$0] }
        XCTAssertNil(wordAt(CGPoint(x: 55, y: 105), count: 12, rect: rect))   // the gap between two words
        XCTAssertNil(wordAt(CGPoint(x: 15, y: 118), count: 12, rect: rect))   // between two lines
        XCTAssertNil(wordAt(CGPoint(x: 15, y: 50), count: 12, rect: rect))    // above the text
        XCTAssertNil(wordAt(CGPoint(x: 15, y: 300), count: 12, rect: rect))   // below it
        XCTAssertNil(wordAt(CGPoint(x: 15, y: 105), count: 0, rect: rect))
    }

    func testSkipsWordsWithoutARectangle() {
        let rect: (Int) -> Bounds? = { [1, 2, 5, 6, 7].contains($0) ? nil : self.lines[$0] }
        XCTAssertNil(wordAt(CGPoint(x: 160, y: 125), count: 12, rect: rect))  // word 7 has none
        XCTAssertEqual(wordAt(CGPoint(x: 15, y: 125), count: 12, rect: rect), 4)
        XCTAssertEqual(wordAt(CGPoint(x: 165, y: 105), count: 12, rect: rect), 3)
        XCTAssertNil(wordAt(CGPoint(x: 15, y: 105), count: 12, rect: { _ in nil }))
    }

    func testAsksForFewRectangles() {
        var asked = 0
        let many: [Bounds] = (0..<2000).map { index in
            Bounds(x: 10 + Double(index % 10) * 50, y: Double(index / 10) * 20, width: 40, height: 16)
        }
        let found = wordAt(CGPoint(x: 115, y: 1505), count: many.count) { index in
            asked += 1
            return many[index]
        }
        XCTAssertEqual(found, 752)
        XCTAssertLessThan(asked, 30)
    }
}

final class WindowOwnerTests: XCTestCase {
    let app = WindowInfo(pid: 10, bounds: Bounds(x: 0, y: 0, width: 800, height: 600), layer: 0, alpha: 1)

    func testTheFrontmostWindowUnderThePointOwnsIt() {
        let panel = WindowInfo(pid: 20, bounds: Bounds(x: 500, y: 400, width: 420, height: 200), layer: 3, alpha: 1)
        XCTAssertEqual(windowOwner(at: CGPoint(x: 600, y: 500), windows: [panel, app], ownPID: 99), 20)
        XCTAssertEqual(windowOwner(at: CGPoint(x: 100, y: 100), windows: [panel, app], ownPID: 99), 10)
        XCTAssertNil(windowOwner(at: CGPoint(x: 900, y: 100), windows: [panel, app], ownPID: 99))
    }

    func testTheSessionsOwnAndSeeThroughWindowsDontCount() {
        let layer = WindowInfo(pid: 99, bounds: Bounds(x: 0, y: 0, width: 1440, height: 900), layer: 25, alpha: 1)
        let clear = WindowInfo(pid: 30, bounds: Bounds(x: 0, y: 0, width: 1440, height: 900), layer: 0, alpha: 0)
        XCTAssertEqual(windowOwner(at: CGPoint(x: 100, y: 100), windows: [layer, clear, app], ownPID: 99), 10)
    }
}
