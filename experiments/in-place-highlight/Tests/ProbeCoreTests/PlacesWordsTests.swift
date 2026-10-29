import VoisynkMacCore
import XCTest
@testable import ProbeCore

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
