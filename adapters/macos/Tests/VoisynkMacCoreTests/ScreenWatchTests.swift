import CoreGraphics
import XCTest
@testable import VoisynkMacCore

final class ScreenWatchTests: XCTestCase {
    /// A 100 × 50 picture of grey `level`, with `changed` pixels (from the first) set to `to`.
    private func picture(_ level: UInt8 = 200, changed: Int = 0, to other: UInt8 = 0) -> Greyscale {
        var pixels = [UInt8](repeating: level, count: 100 * 50)
        for i in 0..<changed { pixels[i] = other }
        return Greyscale(width: 100, height: 50, pixels: pixels)
    }

    func testSeesNoChangeInTheSamePicture() {
        XCTAssertFalse(hasChanged(from: picture(), to: picture()))
    }

    func testIgnoresACursorSizedChangeAndSmallShifts() {
        XCTAssertFalse(hasChanged(from: picture(), to: picture(changed: 40)))  // under 1% of 5,000
        XCTAssertFalse(hasChanged(from: picture(), to: picture(changed: 50)))  // exactly 1%
        XCTAssertFalse(hasChanged(from: picture(), to: picture(224)))  // every pixel, by exactly 24
        XCTAssertFalse(hasChanged(from: picture(), to: picture(changed: 5_000, to: 220)))  // every pixel, but slightly
    }

    func testSeesAScrollOrACoveringWindow() {
        XCTAssertTrue(hasChanged(from: picture(), to: picture(changed: 60)))
        XCTAssertTrue(hasChanged(from: picture(), to: picture(changed: 51)))  // just over 1%
        XCTAssertTrue(hasChanged(from: picture(), to: picture(225)))  // every pixel, by 25
        XCTAssertTrue(hasChanged(from: picture(), to: picture(30)))
        XCTAssertTrue(hasChanged(from: picture(), to: Greyscale(width: 100, height: 49, pixels: [])))  // another size
    }

    func testMakesAGreyscalePicture() throws {
        let context = try XCTUnwrap(CGContext(
            data: nil, width: 4, height: 2, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: 4, height: 2))
        context.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
        context.fill(CGRect(x: 0, y: 1, width: 2, height: 1))  // the top row's left half (origin at the bottom left)
        let grey = try XCTUnwrap(greyscale(try XCTUnwrap(context.makeImage())))
        XCTAssertEqual([grey.width, grey.height], [4, 2])
        XCTAssertEqual(grey.pixels, [0, 0, 255, 255, 255, 255, 255, 255])
    }

    func testTakesTheFirstPictureAsTheReference() {
        var watch = BoxWatch()
        XCTAssertNil(watch.check(picture(), now: Date(timeIntervalSince1970: 0)))
        XCTAssertNil(watch.check(picture(changed: 40), now: Date(timeIntervalSince1970: 0.5)))
        XCTAssertEqual(watch.check(picture(30), now: Date(timeIntervalSince1970: 1)), "what's under the box changed")
    }

    func testLosesTheBoxOnlyAfterCapturesFailFor2Seconds() {
        var watch = BoxWatch()
        XCTAssertNil(watch.check(picture(), now: Date(timeIntervalSince1970: 0)))
        XCTAssertNil(watch.check(nil, now: Date(timeIntervalSince1970: 1)))
        XCTAssertNil(watch.check(nil, now: Date(timeIntervalSince1970: 2.9)))
        XCTAssertNil(watch.check(picture(), now: Date(timeIntervalSince1970: 3)))  // seen again: the wait starts over
        XCTAssertNil(watch.check(nil, now: Date(timeIntervalSince1970: 3.5)))
        XCTAssertEqual(watch.check(nil, now: Date(timeIntervalSince1970: 5.5)), "the screen can't be seen")
    }

    func testLosesTheBoxWhenNoReferenceCanBeTaken() {
        var watch = BoxWatch()
        XCTAssertNil(watch.check(nil, now: Date(timeIntervalSince1970: 0)))
        XCTAssertEqual(watch.check(nil, now: Date(timeIntervalSince1970: 2)), "the screen can't be seen")
    }
}
