import Foundation
import XCTest
@testable import VoisynkMacCore

final class WithinTests: XCTestCase {
    private struct Boom: Error {}

    func testAQuickClosureGivesItsResult() throws {
        let result = try XCTUnwrap(within(1) { 42 })
        XCTAssertEqual(try result.get(), 42)
    }

    func testAThrowingClosureGivesTheFailure() throws {
        let result = try XCTUnwrap(within(1) { () throws -> Int in throw Boom() })
        XCTAssertThrowsError(try result.get()) { XCTAssertTrue($0 is Boom) }
    }

    func testAClosureThatOverrunsGivesNilAtTheBudget() {
        let started = Date()
        let result = within(0.2) { () throws -> Int in
            Thread.sleep(forTimeInterval: 2)
            return 1
        }
        XCTAssertNil(result)
        XCTAssertLessThan(Date().timeIntervalSince(started), 0.5)
    }
}
