import CoreGraphics
import XCTest
@testable import VoisynkMacCore

final class CaptureGeometryTests: XCTestCase {
    func testTheBoxOnTheMainDisplayAtItsScale() {
        let display = CGRect(x: 0, y: 0, width: 1440, height: 900)
        let geometry = captureGeometry(box: CGRect(x: 100, y: 50, width: 300, height: 40), display: display, scale: 2)
        XCTAssertEqual(geometry?.sourceRect, CGRect(x: 100, y: 50, width: 300, height: 40))
        XCTAssertEqual(geometry?.width, 600)
        XCTAssertEqual(geometry?.height, 80)
    }

    func testABoxOnASecondDisplayIsInThatDisplaysOwnSpace() {
        let display = CGRect(x: 1440, y: -200, width: 1920, height: 1080)
        let geometry = captureGeometry(box: CGRect(x: 1500, y: 0, width: 200, height: 100), display: display, scale: 1)
        XCTAssertEqual(geometry?.sourceRect, CGRect(x: 60, y: 200, width: 200, height: 100))
        XCTAssertEqual(geometry?.width, 200)
    }

    func testABoxPastTheDisplaysEdgeIsCutToIt() {
        let display = CGRect(x: 0, y: 0, width: 1440, height: 900)
        let geometry = captureGeometry(box: CGRect(x: 1400, y: 880, width: 100, height: 100), display: display, scale: 1)
        XCTAssertEqual(geometry?.sourceRect, CGRect(x: 1400, y: 880, width: 40, height: 20))
    }

    func testABoxOffTheDisplayHasNone() {
        let display = CGRect(x: 0, y: 0, width: 1440, height: 900)
        XCTAssertNil(captureGeometry(box: CGRect(x: 2000, y: 0, width: 10, height: 10), display: display, scale: 1))
    }
}
