import AppKit
import XCTest
@testable import VoisynkMacCore

/// What each letter key types with ⌘ held, given the three letter rows as a layout prints them (QWERTY's positions:
/// Q to P, A to ;, Z to /).
private func layout(_ top: String, _ home: String, _ bottom: String) -> [UInt16: String] {
    let codes: [[UInt16]] = [
        [12, 13, 14, 15, 17, 16, 32, 34, 31, 35],
        [0, 1, 2, 3, 5, 4, 38, 40, 37, 41],
        [6, 7, 8, 9, 11, 45, 46, 43, 47, 44],
    ]
    var typed: [UInt16: String] = [:]
    for (row, letters) in zip(codes, [top, home, bottom]) {
        for (code, letter) in zip(row, letters) { typed[code] = String(letter) }
    }
    return typed
}

final class CopyKeyTests: XCTestCase {
    func testQwertysCIsKeyCode8() {
        XCTAssertEqual(copyKey(typing: layout("qwertyuiop", "asdfghjkl;", "zxcvbnm,./")), 8)
    }

    func testDvoraksCIsWhereQwertyHasI() {
        XCTAssertEqual(copyKey(typing: layout("',.pyfgcrl", "aoeuidhtns", ";qjkxbmwvz")), 34)
    }

    func testColemakKeepsCWhereQwertyHasIt() {
        XCTAssertEqual(copyKey(typing: layout("qwfpgjluy;", "arstdhneio", "zxcvbkm,./")), 8)
    }

    func testALayoutThatIsQwertyUnderCommandGivesQwertysC() {
        // "Dvorak – QWERTY ⌘": Dvorak when typing, QWERTY with ⌘ held, so ⌘C is where QWERTY has C.
        XCTAssertEqual(copyKey(typing: layout("qwertyuiop", "asdfghjkl;", "zxcvbnm,./")), 8)
        XCTAssertNotEqual(copyKey(typing: layout("',.pyfgcrl", "aoeuidhtns", ";qjkxbmwvz")), 8)
    }

    func testALayoutWithoutCOrUnreadableGivesKeyCode8() {
        XCTAssertEqual(copyKey(typing: layout("йцукенгшщз", "фывапролдж", "ячсмитьбю.")), 8)
        XCTAssertEqual(copyKey(typing: [:]), 8)
    }

    func testAnUppercaseCIsNotC() {
        XCTAssertEqual(copyKey(typing: [3: "C"]), 8)
    }
}

final class ShouldCopyTests: XCTestCase {
    let editors = [
        "com.microsoft.VSCode", "com.microsoft.VSCodeInsiders", "com.todesktop.230313mzl4w4u92", "com.vscodium",
        "com.jetbrains.intellij", "com.jetbrains.pycharm",
    ]

    func testAnEditorWithNothingSelectedIsNotCopiedAsItWouldCopyTheLine() {
        for editor in editors {
            XCTAssertFalse(shouldCopy(app: editor, selected: ""), editor)
        }
    }

    func testAnEditorWithASelectionIsCopied() {
        for editor in editors {
            XCTAssertTrue(shouldCopy(app: editor, selected: "let x = 1"), editor)
        }
    }

    func testAnEditorWhoseAccessibilityDidNotAnswerIsCopied() {
        for editor in editors {
            XCTAssertTrue(shouldCopy(app: editor, selected: nil), editor)
        }
    }

    func testAnyOtherAppIsAlwaysCopied() {
        for app in ["com.apple.TextEdit", "com.google.Chrome", "com.microsoft.VSCodeHelper", nil] as [String?] {
            XCTAssertTrue(shouldCopy(app: app, selected: ""))
            XCTAssertTrue(shouldCopy(app: app, selected: "text"))
            XCTAssertTrue(shouldCopy(app: app, selected: nil))
        }
    }
}

final class CopyWaitTests: XCTestCase {
    func testWaitsLongWhenAccessibilitySawASelectionOrDidNotAnswer() {
        XCTAssertEqual(copyWait(selected: "text"), 1.5)
        XCTAssertEqual(copyWait(selected: nil), 1.5)
    }

    func testWaitsShortWhenAccessibilitySawNothingSelected() {
        XCTAssertEqual(copyWait(selected: ""), 0.5)
    }
}

final class PutBackTests: XCTestCase {
    private let text = NSPasteboard.PasteboardType("public.utf8-plain-text")

    private func names(_ snapshot: PasteboardSnapshot) -> [[String]] {
        snapshot.map { $0.map { "\($0.0.rawValue)=\(String(decoding: $0.1, as: UTF8.self))" } }
    }

    func testAnOrdinaryClipboardIsPutBackMarkedTemporary() {
        let saved: PasteboardSnapshot = [
            [(text, Data("one".utf8)), (.init("public.html"), Data("<b>one</b>".utf8))],
            [(text, Data("two".utf8))],
        ]
        XCTAssertEqual(names(putBack(saved)), [
            ["public.utf8-plain-text=one", "public.html=<b>one</b>", "org.nspasteboard.TransientType="],
            ["public.utf8-plain-text=two", "org.nspasteboard.TransientType="],
        ])
    }

    func testAnItemAlreadyMarkedTemporaryIsNotMarkedTwice() {
        let saved: PasteboardSnapshot = [[(text, Data("one".utf8)), (.init("org.nspasteboard.TransientType"), Data())]]
        XCTAssertEqual(names(putBack(saved)), names(saved))
    }

    func testAClipboardHoldingAPasswordIsNotPutBack() {
        let saved: PasteboardSnapshot = [
            [(text, Data("notes".utf8))],
            [(text, Data("secret".utf8)), (.init("org.nspasteboard.ConcealedType"), Data())],
        ]
        XCTAssertTrue(putBack(saved).isEmpty)
    }

    func testAnEmptyClipboardStaysEmpty() {
        XCTAssertTrue(putBack([]).isEmpty)
    }

    func testThePutBackClipboardHoldsTheTextAndTheMark() {
        let pasteboard = NSPasteboard(name: .init("voisynk-test-\(UUID())"))
        defer { pasteboard.releaseGlobally() }
        pasteboard.clearContents()
        pasteboard.setString("mine", forType: .string)
        let saved = snapshot(pasteboard)
        pasteboard.clearContents()
        pasteboard.setString("copied selection", forType: .string)
        restore(putBack(saved), to: pasteboard)
        XCTAssertEqual(pasteboard.string(forType: .string), "mine")
        XCTAssertTrue(pasteboard.types?.contains(.init("org.nspasteboard.TransientType")) ?? false)
    }
}
