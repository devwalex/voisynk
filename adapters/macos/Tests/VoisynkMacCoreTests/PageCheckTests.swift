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
        XCTAssertTrue(isOnPage("page", pageChain: ["page", "scrollArea", "window"], hitChain: ["text", "group", "page", "window"], same: ==))
    }

    func testAWordOnAnotherTabIsNot() {
        XCTAssertFalse(isOnPage("page", pageChain: ["page", "scrollArea", "window"], hitChain: ["text", "otherPage", "window"], same: ==))
    }

    func testAContainerOfThePageIsOnIt() {
        let chain = ["page", "scrollArea", "window"]
        XCTAssertTrue(isOnPage("page", pageChain: chain, hitChain: ["scrollArea", "window"], same: ==))
        XCTAssertTrue(isOnPage("page", pageChain: chain, hitChain: ["window"], same: ==))
    }

    func testAnotherPageInTheSameWindowIsNot() {
        XCTAssertFalse(isOnPage("page", pageChain: ["page", "scrollArea", "window"],
                                hitChain: ["text", "otherPage", "window"], same: ==))
    }
}
