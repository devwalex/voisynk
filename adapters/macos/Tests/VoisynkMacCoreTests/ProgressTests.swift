import XCTest
@testable import VoisynkMacCore

final class ProgressTests: XCTestCase {
    func testSaysTheSizeBeforeTheCapture() {
        XCTAssertEqual(CaptureProgress.taking(width: 400, height: 120), "capture-text: taking the picture (400×120 pt)")
        XCTAssertEqual(CaptureProgress.taking(width: 400.4, height: 119.6), "capture-text: taking the picture (400×120 pt)")
    }

    func testSaysTheTimeAndPixelsAfterTheCapture() {
        XCTAssertEqual(CaptureProgress.took(seconds: 0.31, pixelsWide: 800, pixelsHigh: 240),
                       "capture-text: took the picture in 0.31 s (800×240 px)")
        XCTAssertEqual(CaptureProgress.took(seconds: 2, pixelsWide: 1, pixelsHigh: 1), "capture-text: took the picture in 2.00 s (1×1 px)")
    }

    func testSaysItIsRecognising() {
        XCTAssertEqual(CaptureProgress.recognising, "capture-text: recognising the text")
    }

    func testCountsTheLinesRecognised() {
        XCTAssertEqual(CaptureProgress.recognised(lines: 3, seconds: 0.524), "capture-text: recognised 3 lines in 0.52 s")
        XCTAssertEqual(CaptureProgress.recognised(lines: 1, seconds: 0.5), "capture-text: recognised 1 line in 0.50 s")
        XCTAssertEqual(CaptureProgress.recognised(lines: 0, seconds: 0.5), "capture-text: recognised 0 lines in 0.50 s")
    }

    func testNeverCarriesAnyText() {
        // Only numbers go in: the formats take no string.
        for line in [CaptureProgress.taking(width: 1, height: 1), CaptureProgress.recognised(lines: 2, seconds: 1)] {
            XCTAssertFalse(line.contains("\n"))
        }
    }
}
