import CoreGraphics
import XCTest
@testable import VoisynkMacCore

final class PlacesWordsTests: XCTestCase {
    let real = Bounds(x: 10, y: 20, width: 30, height: 14)
    let flat = Bounds(x: 221, y: 139, width: 0, height: 0)

    func testRealRectanglesOnTheirOwnTextPlaceTheWords() {
        XCTAssertTrue(placesWords([real, real, real], rangeTextMismatches: 0))
        XCTAssertTrue(placesWords([real, real, nil, flat], rangeTextMismatches: nil))  // half is enough
    }

    func testRectanglesThatAreAll0x0DoNot() {
        // Brave: the right text, every rectangle 0×0.
        XCTAssertFalse(placesWords([flat, flat, flat], rangeTextMismatches: 0))
    }

    func testRectanglesOnOtherTextDoNot() {
        // Chromium's indexed markers: one big rectangle for every word, every range on other text.
        XCTAssertFalse(placesWords([real, real, real], rangeTextMismatches: 3))
        XCTAssertFalse(placesWords([real, real, flat, flat, flat, flat], rangeTextMismatches: 1))
    }

    func testNoWordsPlaceNothing() {
        XCTAssertFalse(placesWords([], rangeTextMismatches: nil))
        XCTAssertFalse(placesWords([nil, nil], rangeTextMismatches: nil))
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
}
