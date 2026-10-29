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
