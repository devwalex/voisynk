import XCTest
@testable import VoisynkMacCore

final class SampleImageTests: XCTestCase {
    func testTheSampleImageHasItsSizeAndIsNotBlank() throws {
        let image = sampleTextImage()
        XCTAssertEqual(image.width, 1200)
        XCTAssertEqual(image.height, 160)
        let data = try XCTUnwrap(image.dataProvider?.data)
        let bytes = CFDataGetBytePtr(data)!
        let count = CFDataGetLength(data)
        XCTAssertTrue((0..<count).contains { bytes[$0] < 128 }, "the sentence should leave dark pixels")
    }

    func testFastRecognitionReadsTheSample() throws {
        let result = try recognizeText(in: sampleTextImage(), level: .fast, correction: false)
        XCTAssertTrue(result.text.lowercased().contains("quick brown fox"), result.text)
    }
}
