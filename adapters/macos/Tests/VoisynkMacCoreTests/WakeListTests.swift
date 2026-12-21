import XCTest
@testable import VoisynkMacCore

final class WakeListTests: XCTestCase {
    func testWakesEachRunningChromiumBrowserOnce() {
        var list = WakeList()
        XCTAssertTrue(list.shouldWake(bundle: "com.google.Chrome", pid: 10))
        XCTAssertFalse(list.shouldWake(bundle: "com.google.Chrome", pid: 10))  // the same copy, again in front
        XCTAssertTrue(list.shouldWake(bundle: "com.google.Chrome", pid: 11))  // quit and opened again
        XCTAssertTrue(list.shouldWake(bundle: "com.brave.Browser", pid: 12))
    }

    func testLeavesOtherAppsAlone() {
        var list = WakeList()
        XCTAssertFalse(list.shouldWake(bundle: "com.apple.Safari", pid: 13))
        XCTAssertFalse(list.shouldWake(bundle: nil, pid: 14))
    }
}
