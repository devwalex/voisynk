import XCTest
@testable import VoisynkMacCore

final class PNGTests: XCTestCase {
    func testAPictureSurvivesTheRoundTrip() throws {
        let original = sampleTextImage()
        let data = try XCTUnwrap(pngData(original))
        XCTAssertEqual(Array(data.prefix(4)), [0x89, 0x50, 0x4E, 0x47])  // PNG's signature
        let back = try XCTUnwrap(image(fromPNG: data))
        XCTAssertEqual(back.width, original.width)
        XCTAssertEqual(back.height, original.height)
    }

    func testBytesThatArentAPNGGiveNil() {
        XCTAssertNil(image(fromPNG: Data("not a picture".utf8)))
        XCTAssertNil(image(fromPNG: Data()))
    }
}
