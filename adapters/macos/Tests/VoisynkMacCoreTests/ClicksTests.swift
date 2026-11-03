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

final class LandsOnAppTests: XCTestCase {
    let appBounds = Bounds(x: 0, y: 39, width: 800, height: 600)
    var app: WindowInfo { WindowInfo(pid: 10, bounds: appBounds, layer: 0, alpha: 1) }

    func lands(_ point: CGPoint, _ windows: [WindowInfo]) -> Bool {
        landsOnApp(point, windows: windows, appPID: 10, appWindow: appBounds, ownPID: 99)
    }

    func testAClickInTheAppsWindowWithNothingOverItLands() {
        XCTAssertTrue(lands(CGPoint(x: 100, y: 100), [app]))
    }

    func testAClickOnAnotherWindowOfTheAppWithTheSameFrameDoesnt() {
        let text = WindowInfo(pid: 10, bounds: appBounds, layer: 0, alpha: 1, number: 1)
        let other = WindowInfo(pid: 10, bounds: appBounds, layer: 0, alpha: 1, number: 2)
        let point = CGPoint(x: 100, y: 100)
        XCTAssertFalse(landsOnApp(point, windows: [other, text], appPID: 10, appWindow: appBounds, appWindowNumber: 1,
                                  ownPID: 99))
        XCTAssertTrue(landsOnApp(point, windows: [text, other], appPID: 10, appWindow: appBounds, appWindowNumber: 1,
                                 ownPID: 99))
    }

    func testAClickOutsideTheAppsWindowDoesnt() {
        XCTAssertFalse(lands(CGPoint(x: 900, y: 100), [app]))
        XCTAssertFalse(lands(CGPoint(x: 100, y: 10), [app]))  // the menu bar
    }

    func testAWindowInFrontTakesTheClickWhateverItsLayer() {
        let panel = WindowInfo(pid: 20, bounds: Bounds(x: 500, y: 400, width: 420, height: 200), layer: 25, alpha: 1)
        let other = WindowInfo(pid: 30, bounds: Bounds(x: 0, y: 39, width: 200, height: 200), layer: 0, alpha: 1)
        XCTAssertFalse(lands(CGPoint(x: 600, y: 500), [panel, app]))
        XCTAssertFalse(lands(CGPoint(x: 100, y: 100), [other, app]))
        XCTAssertTrue(lands(CGPoint(x: 300, y: 300), [panel, other, app]))
    }

    func testTheDocksScreenWideWindowTheSessionsOwnAndSeeThroughOnesDont() {
        // Seen on a Mac: the Dock keeps a window over the whole screen, at its own layer.
        let dock = WindowInfo(pid: 701, bounds: Bounds(x: 0, y: 0, width: 1800, height: 1169), layer: 20, alpha: 1)
        let layer = WindowInfo(pid: 99, bounds: Bounds(x: 0, y: 0, width: 1800, height: 1169), layer: 25, alpha: 1)
        let clear = WindowInfo(pid: 30, bounds: Bounds(x: 0, y: 0, width: 1800, height: 1169), layer: 0, alpha: 0)
        XCTAssertTrue(lands(CGPoint(x: 100, y: 100), [layer, dock, clear, app]))
    }

    func testNotWhenTheAppsWindowIsntOnScreen() {
        XCTAssertFalse(lands(CGPoint(x: 100, y: 100), []))
    }
}
