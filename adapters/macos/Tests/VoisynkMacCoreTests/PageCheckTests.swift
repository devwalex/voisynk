import XCTest
@testable import VoisynkMacCore

final class PageCheckTests: XCTestCase {
    func testThePageIsTheNearestWebArea() {
        XCTAssertEqual(pageIndex(roles: ["AXStaticText", "AXGroup", "AXWebArea", "AXScrollArea", "AXWebArea"]), 2)
    }

    func testOutsideABrowserThePageIsTheElementItself() {
        XCTAssertEqual(pageIndex(roles: ["AXTextArea", "AXScrollArea", "AXWindow"]), 0)
    }

    func testAWordOnThePageIsOnIt() {
        XCTAssertTrue(isOnPage("page", hitChain: ["text", "group", "page", "window"], same: ==))
    }

    func testAWordOnAnotherTabIsNot() {
        XCTAssertFalse(isOnPage("page", hitChain: ["text", "otherPage", "window"], same: ==))
    }
}
