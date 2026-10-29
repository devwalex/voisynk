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
        XCTAssertEqual(checks.wrapped, 1)  // 34 is over 1.5 × 20; 70, over 3 ×, counts as implausible only
    }

    func testATwoWordSelectionWithOneWrappedWord() {
        // An even count's median is the lower middle, so the taller word is the one flagged.
        let checks = checkRects([rect(110, 110), rect(160, 110, height: 44)], screens: [screen], window: window)
        XCTAssertEqual(checks.wrapped, 1)
        XCTAssertEqual(checks.implausibleHeight, 0)
    }

    func testAZeroRectangleCountsOnlyAsZero() {
        var expected = RectChecks(words: 2)
        expected.zero = 1
        XCTAssertEqual(checkRects([rect(2000, 2000, width: 0), rect(110, 110)], screens: [screen], window: window),
                       expected)
    }

    func testAWordOnAScreenAboveTheMainIsOnAScreen() {
        // The screens as the probe gets them: AppKit frames turned into Accessibility's space.
        let screens = [CGRect(x: 0, y: 0, width: 1920, height: 1080), CGRect(x: 0, y: 1080, width: 1512, height: 982)]
            .map { accessibilityBounds(of: $0, mainScreenHeight: 1080) }
        XCTAssertEqual(checkRects([rect(10, -882)], screens: screens, window: nil).offScreen, 0)
        XCTAssertEqual(checkRects([rect(10, -1200)], screens: screens, window: nil).offScreen, 1)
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

final class VisiblePartTests: XCTestCase {
    let screens = [Bounds(x: 0, y: 0, width: 1920, height: 1080), Bounds(x: 0, y: -982, width: 1512, height: 982)]

    func testAnAreaOnOneScreenIsWhole() {
        let area = Bounds(x: 100, y: 100, width: 600, height: 400)
        XCTAssertEqual(visiblePart(of: area, screens: screens), area)
    }

    func testAWindowPartlyOffTheRightEdgeIsClipped() {
        XCTAssertEqual(visiblePart(of: Bounds(x: 1600, y: 100, width: 600, height: 400), screens: screens),
                       Bounds(x: 1600, y: 100, width: 320, height: 400))
    }

    func testAnAreaIsClippedToTheScreenHoldingItsMiddle() {
        // Mostly on the screen above: the part on the main screen is left out.
        XCTAssertEqual(visiblePart(of: Bounds(x: 100, y: -500, width: 600, height: 600), screens: screens),
                       Bounds(x: 100, y: -500, width: 600, height: 500))
    }

    func testAnAreaWhoseMiddleIsOnNoScreen() {
        XCTAssertNil(visiblePart(of: Bounds(x: 3000, y: 100, width: 100, height: 100), screens: screens))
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
