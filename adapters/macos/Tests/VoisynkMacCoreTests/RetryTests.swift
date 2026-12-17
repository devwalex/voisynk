import XCTest
@testable import VoisynkMacCore

final class RetryPlanTests: XCTestCase {
    let start = Date(timeIntervalSinceReferenceDate: 0)

    func plan() -> RetryPlan { RetryPlan(start: start, for: 30, every: 0.5) }
    func at(_ seconds: TimeInterval) -> Date { start.addingTimeInterval(seconds) }

    func testTriesEveryHalfSecondNotMoreOften() {
        var retry = plan()
        XCTAssertEqual(retry.next(now: at(0.1), appInFront: true, voisynkInFront: false), .wait)
        XCTAssertEqual(retry.next(now: at(0.5), appInFront: true, voisynkInFront: false), .tryNow)
        XCTAssertEqual(retry.next(now: at(0.6), appInFront: true, voisynkInFront: false), .wait)
        XCTAssertEqual(retry.next(now: at(0.9), appInFront: true, voisynkInFront: false), .wait)
        XCTAssertEqual(retry.next(now: at(1.0), appInFront: true, voisynkInFront: false), .tryNow)
    }

    func testWaitsWhileVoisynkIsInFront() {
        // Its panel showing: it hands the front back.
        var retry = plan()
        XCTAssertEqual(retry.next(now: at(0.5), appInFront: false, voisynkInFront: true), .wait)
        XCTAssertEqual(retry.next(now: at(1.0), appInFront: false, voisynkInFront: true), .wait)
        XCTAssertEqual(retry.next(now: at(1.5), appInFront: true, voisynkInFront: false), .tryNow)
    }

    func testStopsWhenAnotherAppComesInFront() {
        var retry = plan()
        XCTAssertEqual(retry.next(now: at(0.5), appInFront: false, voisynkInFront: false),
                       .stop(reason: "the app was left; stopped trying again"))
    }

    func testStopsAfterTheDeadlineWithTheReason() {
        var retry = plan()
        XCTAssertEqual(retry.next(now: at(29.9), appInFront: true, voisynkInFront: false), .tryNow)
        XCTAssertEqual(retry.next(now: at(30.4), appInFront: true, voisynkInFront: false),
                       .stop(reason: "tried again for 30 s, still not placed"))
    }

    func testNeverTriesAgainAfterAStop() {
        var retry = plan()
        XCTAssertEqual(retry.next(now: at(0.5), appInFront: false, voisynkInFront: false),
                       .stop(reason: "the app was left; stopped trying again"))
        XCTAssertEqual(retry.next(now: at(1.0), appInFront: true, voisynkInFront: false), .wait)
        XCTAssertEqual(retry.next(now: at(5.0), appInFront: false, voisynkInFront: false), .wait)
    }
}
