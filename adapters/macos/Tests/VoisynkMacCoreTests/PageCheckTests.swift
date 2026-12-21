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

final class ClimbTests: XCTestCase {
    /// A tree as each element's parent; an element missing here is the top, one in `failing` gives an error.
    let parents = ["text": "group", "group": "page", "page": "scrollArea", "scrollArea": "window", "window": "app"]

    func answer(failing: Set<String> = []) -> (String) -> ParentAnswer<String> {
        { element in
            if failing.contains(element) { return .noAnswer }
            return self.parents[element].map { .parent($0) } ?? .top
        }
    }

    func testClimbsToTheTopAndIsWhole() {
        let climbed = climb(from: "text", parent: answer())
        XCTAssertEqual(climbed.chain, ["text", "group", "page", "scrollArea", "window", "app"])
        XCTAssertTrue(climbed.complete)
    }

    func testAnErrorIsNoAnswerNotTheTop() {
        // The app didn't answer (timeout, cannot complete) for the group's parent: the chain isn't known to be whole.
        let climbed = climb(from: "text", parent: answer(failing: ["group"]))
        XCTAssertEqual(climbed.chain, ["text", "group"])
        XCTAssertFalse(climbed.complete)
    }

    func testCutAtTheLimitIsNotWhole() {
        let climbed = climb(from: "text", limit: 3, parent: answer())
        XCTAssertEqual(climbed.chain, ["text", "group", "page"])
        XCTAssertFalse(climbed.complete)
    }

    func testStopsWholeAtTheGivenElement() {
        let climbed = climb(from: "text", stopsAt: { $0 == "page" }, parent: answer(failing: ["page"]))
        XCTAssertEqual(climbed.chain, ["text", "group", "page"])
        XCTAssertTrue(climbed.complete)
        let itself = climb(from: "page", stopsAt: { $0 == "page" }, parent: answer())
        XCTAssertEqual(itself.chain, ["page"])
        XCTAssertTrue(itself.complete)
    }
}
