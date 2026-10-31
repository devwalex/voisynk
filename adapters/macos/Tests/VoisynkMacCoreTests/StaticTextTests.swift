import XCTest
@testable import VoisynkMacCore

final class StaticTextTests: XCTestCase {
    func testFindsASelectionThatStartsInsideAPiece() {
        // Three static texts joined: "Home", "Say hello world.", "Footer".
        XCTAssertEqual(findSelection("hello world.", in: "HomeSay hello world.Footer", near: 0),
                       TextRange(start: 8, length: 12))
    }

    func testWhitespaceBetweenPiecesDoesNotMatter() {
        XCTAssertEqual(findSelection("Title\n\nFirst para.", in: "TitleFirst para.", near: 0),
                       TextRange(start: 0, length: 16))
    }

    func testTheHintPicksALaterCopyOfTheSameText() {
        XCTAssertEqual(findSelection("the cat.", in: "the cat. the cat.", near: 9), TextRange(start: 9, length: 8))
        XCTAssertEqual(findSelection("the cat.", in: "the cat. the cat.", near: 0), TextRange(start: 0, length: 8))
    }

    func testAHintPastTheSelectionFallsBackToTheStart() {
        XCTAssertEqual(findSelection("abc", in: "abc def", near: 4), TextRange(start: 0, length: 3))
    }

    func testZeroWidthSpacesBetweenPiecesDoNotMatter() {
        // Chrome and Obsidian put U+200B between blocks.
        XCTAssertEqual(findSelection("Get Started", in: "Home\u{200B}Get\u{200B} Started", near: 0), TextRange(start: 5, length: 12))
    }

    func testTextThatIsNotThereIsNotFound() {
        XCTAssertNil(findSelection("one six", in: "one two three", near: 0))
        XCTAssertNil(findSelection(" \n", in: "one", near: 0))
    }

    func testADifferenceAfterTheFirst32CharactersStillFindsTheStart() {
        // The first 32 non-whitespace characters match; the 33rd doesn't. The range runs on past the copy's length,
        // so matchWords can show where they part.
        let letters = "a b c d e f g h i j k l m n o p q r s t u v w x y z A B C D E F "
        let text = "menu " + letters + "G tail"
        let found = findSelection(letters + "X", in: text, near: 0)
        XCTAssertEqual(found, TextRange(start: 5, length: text.utf16.count - 5))
    }

    func testARangeInsideOnePiece() {
        XCTAssertEqual(pieces(of: TextRange(start: 8, length: 5), lengths: [4, 16, 6]),
                       [Piece(index: 1, range: TextRange(start: 4, length: 5))])
    }

    func testARangeAcrossTwoPieces() {
        XCTAssertEqual(pieces(of: TextRange(start: 18, length: 4), lengths: [4, 16, 6]), [
            Piece(index: 1, range: TextRange(start: 14, length: 2)),
            Piece(index: 2, range: TextRange(start: 0, length: 2)),
        ])
    }

    func testEmptyPiecesAreSkipped() {
        XCTAssertEqual(pieces(of: TextRange(start: 2, length: 2), lengths: [3, 0, 3]), [
            Piece(index: 0, range: TextRange(start: 2, length: 1)),
            Piece(index: 2, range: TextRange(start: 0, length: 1)),
        ])
    }

    func testARangePastTheEndKeepsOnlyWhatIsThere() {
        XCTAssertEqual(pieces(of: TextRange(start: 2, length: 5), lengths: [3]),
                       [Piece(index: 0, range: TextRange(start: 2, length: 1))])
    }

    func testTheNearestCommonAncestorOfTwoChains() {
        // Each chain runs from an element up to the root.
        XCTAssertEqual(commonAncestor([1, 10, 100, 1000], [2, 20, 100, 1000], same: ==), 100)
    }

    func testTheSameElementIsItsOwnCommonAncestor() {
        XCTAssertEqual(commonAncestor([1, 10], [1, 10], same: ==), 1)
    }

    func testAnElementInsideTheOtherHasTheOtherAsCommonAncestor() {
        XCTAssertEqual(commonAncestor([1, 10, 100], [10, 100], same: ==), 10)
    }

    func testChainsWithNothingInCommonHaveNoCommonAncestor() {
        XCTAssertNil(commonAncestor([1], [2], same: ==))
    }
}

/// A tree for `collectStaticTexts`: each node's children, and the text of the static ones.
struct StandInTree {
    var children: [Int: [Int]]
    var texts: [Int: String]
}

final class CollectStaticTextsTests: XCTestCase {
    // 1 ─┬─ 2 "Hello "
    //    ├─ 3 ─┬─ 4 "big "
    //    │     └─ 5 "world"
    //    └─ 6 "!"
    let tree = StandInTree(children: [1: [2, 3, 6], 3: [4, 5]], texts: [2: "Hello ", 4: "big ", 5: "world", 6: "!"])

    func testCollectsTheStaticTextsInOrder() {
        let found = collectStaticTexts(from: 1, children: { self.tree.children[$0] ?? [] }, text: { self.tree.texts[$0] },
                                       timeUp: { false })
        XCTAssertEqual(found.texts.map(\.element), [2, 4, 5, 6])
        XCTAssertEqual(found.texts.map(\.text).joined(), "Hello big world!")
        XCTAssertEqual(found.visited, 6)
        XCTAssertFalse(found.stopped)
    }

    func testDoesNotLookInsideAStaticText() {
        let tree = StandInTree(children: [1: [2], 2: [3]], texts: [2: "outer", 3: "inner"])
        let found = collectStaticTexts(from: 1, children: { tree.children[$0] ?? [] }, text: { tree.texts[$0] }, timeUp: { false })
        XCTAssertEqual(found.texts.map(\.text), ["outer"])
    }

    func testStopsWhenTimeIsUpAndKeepsWhatItFound() {
        var looked = 0
        let found = collectStaticTexts(from: 1, children: { self.tree.children[$0] ?? [] }, text: { self.tree.texts[$0] },
                                       timeUp: {
                                           looked += 1
                                           return looked > 4  // a clock that runs out after four elements
                                       })
        XCTAssertEqual(found.texts.map(\.element), [2, 4])
        XCTAssertEqual(found.visited, 4)
        XCTAssertTrue(found.stopped)
    }
}
