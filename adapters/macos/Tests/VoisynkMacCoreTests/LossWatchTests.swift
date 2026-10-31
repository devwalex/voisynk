import XCTest
@testable import VoisynkMacCore

final class LossWatchTests: XCTestCase {
    let start = Date(timeIntervalSinceReferenceDate: 0)

    func at(_ seconds: Double) -> Date { start.addingTimeInterval(seconds) }

    func testAnAppThatStopsAnsweringIsLostAfterTheLimit() {
        var watch = LossWatch(limit: 2)
        XCTAssertNil(watch.check(answering: false, wordWithoutRectangle: false, now: at(0)))
        XCTAssertNil(watch.check(answering: false, wordWithoutRectangle: false, now: at(1.9)))
        XCTAssertEqual(watch.check(answering: false, wordWithoutRectangle: false, now: at(2)), "the app stopped answering")
    }

    func testAnswersAgainStartTheWaitAgain() {
        var watch = LossWatch(limit: 2)
        _ = watch.check(answering: false, wordWithoutRectangle: false, now: at(0))
        XCTAssertNil(watch.check(answering: true, wordWithoutRectangle: false, now: at(1.5)))
        XCTAssertNil(watch.check(answering: false, wordWithoutRectangle: false, now: at(3)))
        XCTAssertNil(watch.check(answering: false, wordWithoutRectangle: false, now: at(4.9)))
        XCTAssertNotNil(watch.check(answering: false, wordWithoutRectangle: false, now: at(5)))
    }

    func testAMatchedWordWithoutARectangleForTheLimitMeansTheTextIsGone() {
        // The page re-rendered: the word was found, but its elements no longer give a position.
        var watch = LossWatch(limit: 1)
        XCTAssertNil(watch.check(answering: true, wordWithoutRectangle: true, now: at(0)))
        XCTAssertNil(watch.check(answering: true, wordWithoutRectangle: false, now: at(0.5)))
        XCTAssertNil(watch.check(answering: true, wordWithoutRectangle: true, now: at(0.6)))
        XCTAssertEqual(watch.check(answering: true, wordWithoutRectangle: true, now: at(1.6)),
                       "the app no longer gives the word's position")
    }
}
