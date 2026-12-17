import CoreGraphics
import XCTest
@testable import VoisynkMacCore

final class PlacesWordsTests: XCTestCase {
    let real = Bounds(x: 10, y: 20, width: 30, height: 14)
    let flat = Bounds(x: 221, y: 139, width: 0, height: 0)

    func testRealRectanglesOnTheirOwnTextPlaceTheWords() {
        XCTAssertTrue(placesWords([real, real, real], rangeTextMismatches: 0))
        XCTAssertTrue(placesWords([real, real, nil, flat], rangeTextMismatches: nil))  // half is enough
    }

    func testRectanglesThatAreAll0x0DoNot() {
        // Brave: the right text, every rectangle 0×0.
        XCTAssertFalse(placesWords([flat, flat, flat], rangeTextMismatches: 0))
    }

    func testRectanglesOnOtherTextDoNot() {
        // Chromium's indexed markers: one big rectangle for every word, every range on other text.
        XCTAssertFalse(placesWords([real, real, real], rangeTextMismatches: 3))
        XCTAssertFalse(placesWords([real, real, flat, flat, flat, flat], rangeTextMismatches: 1))
    }

    func testNoWordsPlaceNothing() {
        XCTAssertFalse(placesWords([], rangeTextMismatches: nil))
        XCTAssertFalse(placesWords([nil, nil], rangeTextMismatches: nil))
    }
}

final class CoordinatesTests: XCTestCase {
    func testFlipsToAppKitWithTheMainScreensHeight() {
        let flipped = appKitRect(Bounds(x: 100, y: 50, width: 40, height: 20), mainScreenHeight: 1080)
        XCTAssertEqual(flipped, CGRect(x: 100, y: 1010, width: 40, height: 20))
    }

    func testPlacesARectInAScreenAboveTheMain() {
        // Main 1920 × 1080; a 1512 × 982 screen above it. A word 100 pt below that screen's top.
        let above = CGRect(x: 0, y: 1080, width: 1512, height: 982)
        let word = Bounds(x: 10, y: -882, width: 40, height: 20)
        let local = localRect(appKitRect(word, mainScreenHeight: 1080), in: above)
        XCTAssertEqual(local, CGRect(x: 10, y: 862, width: 40, height: 20))  // 982 − 100 − 20
    }

    func testPlacesARectInAScreenLeftOfTheMain() {
        let left = CGRect(x: -1512, y: 0, width: 1512, height: 982)
        let word = Bounds(x: -1500, y: 1080 - 982 + 30, width: 40, height: 20)  // 30 pt below that screen's top
        let local = localRect(appKitRect(word, mainScreenHeight: 1080), in: left)
        XCTAssertEqual(local, CGRect(x: 12, y: 932, width: 40, height: 20))  // 982 − 30 − 20
    }
}

/// A word's rectangle, 16 pt tall unless said otherwise.
private func word(_ x: Double, _ y: Double, width: Double = 30, height: Double = 16) -> Bounds {
    Bounds(x: x, y: y, width: width, height: height)
}

final class LineBandsTests: XCTestCase {
    func testOneBandPerLine() {
        let words = [word(100, 50), word(140, 50), word(180, 51), word(100, 70), word(140, 70), word(100, 90)]
        XCTAssertEqual(lineBands(words), [
            Bounds(x: 100, y: 50, width: 110, height: 17),
            Bounds(x: 100, y: 70, width: 70, height: 16),
            Bounds(x: 100, y: 90, width: 30, height: 16),
        ])
    }

    func testAWordWrappedOntoTwoLinesIsLeftWhole() {
        // Its rectangle covers the end of one line and the start of the next.
        let wrapped = Bounds(x: 100, y: 50, width: 300, height: 36)
        let words = [word(100, 50), word(140, 50), wrapped, word(140, 70)]
        XCTAssertEqual(lineBands(words), [Bounds(x: 100, y: 50, width: 70, height: 16), wrapped, Bounds(x: 140, y: 70, width: 30, height: 16)])
    }

    func testOneLineIsOneBand() {
        XCTAssertEqual(lineBands([word(100, 50), word(140, 50)]), [Bounds(x: 100, y: 50, width: 70, height: 16)])
    }

    func testNoWordsNoBands() {
        XCTAssertEqual(lineBands([]), [])
    }
}

final class WindowsAboveTests: XCTestCase {
    let app: Int32 = 10, voisynk: Int32 = 99, other: Int32 = 20
    let frame = Bounds(x: 0, y: 25, width: 800, height: 600)

    func testWindowsInFrontOfTheAppsWindow() {
        let dialog = Bounds(x: 100, y: 100, width: 300, height: 200)
        let settings = Bounds(x: 300, y: 200, width: 600, height: 400)
        let windows = [
            WindowInfo(pid: 0, bounds: Bounds(x: 0, y: 0, width: 1440, height: 25), layer: 25, alpha: 1),  // the menu bar
            WindowInfo(pid: voisynk, bounds: Bounds(x: 500, y: 500, width: 420, height: 60), layer: 25, alpha: 1),
            WindowInfo(pid: voisynk, bounds: settings, layer: 0, alpha: 1),
            WindowInfo(pid: other, bounds: Bounds(x: 0, y: 0, width: 1440, height: 900), layer: 0, alpha: 0),  // see-through
            WindowInfo(pid: other, bounds: dialog, layer: 0, alpha: 1),
            WindowInfo(pid: app, bounds: Bounds(x: 0.4, y: 25, width: 800, height: 600.5), layer: 0, alpha: 1),
            WindowInfo(pid: other, bounds: Bounds(x: 0, y: 0, width: 900, height: 700), layer: 0, alpha: 1),  // behind
        ]
        XCTAssertEqual(windowsAbove(windows, appPID: app, appWindow: frame, ownPID: voisynk), [settings, dialog])
    }

    func testVoisynksFloatingPanelDoesNotCover() {
        let panel = Bounds(x: 500, y: 500, width: 420, height: 60)
        let windows = [
            WindowInfo(pid: voisynk, bounds: panel, layer: 25, alpha: 1),
            WindowInfo(pid: app, bounds: Bounds(x: 0.4, y: 25, width: 800, height: 600.5), layer: 0, alpha: 1),
        ]
        XCTAssertEqual(windowsAbove(windows, appPID: app, appWindow: frame, ownPID: voisynk), [])
    }

    func testAFloatingAppWindowIsFoundAndOnlyItsLayerCovers() {
        // A note set to float on top is in a higher layer than ordinary windows.
        let note = Bounds(x: 200, y: 200, width: 300, height: 300)
        let ahead = Bounds(x: 250, y: 250, width: 100, height: 100)
        let windows = [
            WindowInfo(pid: 0, bounds: Bounds(x: 0, y: 0, width: 1440, height: 25), layer: 25, alpha: 1),  // the menu bar
            WindowInfo(pid: other, bounds: ahead, layer: 3, alpha: 1),
            WindowInfo(pid: app, bounds: note, layer: 3, alpha: 1),
        ]
        XCTAssertEqual(windowsAbove(windows, appPID: app, appWindow: note, ownPID: voisynk), [ahead])
    }

    func testAnAppWindowNotOnScreenHasNone() {
        let windows = [WindowInfo(pid: other, bounds: frame, layer: 0, alpha: 1)]
        XCTAssertNil(windowsAbove(windows, appPID: app, appWindow: frame, ownPID: voisynk))
    }

    func testTwoWindowsOfTheAppWithTheSameFrameAreToldApartByNumber() {
        // Two VS Code windows, both maximised, and the user switched to the other one.
        let windows = [
            WindowInfo(pid: app, bounds: frame, layer: 0, alpha: 1, number: 2),
            WindowInfo(pid: app, bounds: frame, layer: 0, alpha: 1, number: 1),
        ]
        XCTAssertEqual(windowsAbove(windows, appPID: app, appWindow: frame, appWindowNumber: 1, ownPID: voisynk), [frame])
        XCTAssertEqual(windowsAbove(windows, appPID: app, appWindow: frame, ownPID: voisynk), [])  // by frame: the front one
        // The text's window in another Space (full screen): not on screen.
        XCTAssertNil(windowsAbove([windows[0]], appPID: app, appWindow: frame, appWindowNumber: 1, ownPID: voisynk))
    }
}

final class CoveredByOwnWindowTests: XCTestCase {
    let app: Int32 = 10, voisynk: Int32 = 99, session: Int32 = 98, other: Int32 = 20
    let point = CGPoint(x: 400, y: 300)
    let settings = Bounds(x: 300, y: 200, width: 600, height: 400)
    let chrome = Bounds(x: 0, y: 25, width: 800, height: 600)
    /// The session's own layer, over every screen: never counts.
    var layer: WindowInfo { WindowInfo(pid: session, bounds: Bounds(x: 0, y: 0, width: 1440, height: 900), layer: 0, alpha: 1) }

    func testSettingsInFrontOfTheAppCovers() {
        let windows = [
            layer,
            WindowInfo(pid: voisynk, bounds: settings, layer: 0, alpha: 1),
            WindowInfo(pid: app, bounds: chrome, layer: 0, alpha: 1),
        ]
        XCTAssertTrue(coveredByOwnWindow(point, windows: windows, ownPID: voisynk, sessionPID: session))
    }

    func testSettingsBehindTheAppDoesNot() {
        // Setup open, then the user clicked Chrome to the front and picked text where Chrome overlaps setup.
        let windows = [
            layer,
            WindowInfo(pid: app, bounds: chrome, layer: 0, alpha: 1),
            WindowInfo(pid: voisynk, bounds: settings, layer: 0, alpha: 1),
        ]
        XCTAssertFalse(coveredByOwnWindow(point, windows: windows, ownPID: voisynk, sessionPID: session))
    }

    func testNothingAtThePointDoesNot() {
        let windows = [
            layer,
            WindowInfo(pid: voisynk, bounds: Bounds(x: 1000, y: 600, width: 200, height: 100), layer: 0, alpha: 1),
        ]
        XCTAssertFalse(coveredByOwnWindow(point, windows: windows, ownPID: voisynk, sessionPID: session))
    }

    func testVoisynksFloatingPanelDoesNot() {
        let windows = [
            WindowInfo(pid: voisynk, bounds: Bounds(x: 200, y: 280, width: 420, height: 60), layer: 25, alpha: 1),
            WindowInfo(pid: app, bounds: chrome, layer: 0, alpha: 1),
        ]
        XCTAssertFalse(coveredByOwnWindow(point, windows: windows, ownPID: voisynk, sessionPID: session))
    }

    func testASeeThroughWindowIsLookedThrough() {
        let windows = [
            WindowInfo(pid: other, bounds: Bounds(x: 0, y: 0, width: 1440, height: 900), layer: 0, alpha: 0),
            WindowInfo(pid: voisynk, bounds: settings, layer: 0, alpha: 1),
            WindowInfo(pid: app, bounds: chrome, layer: 0, alpha: 1),
        ]
        XCTAssertTrue(coveredByOwnWindow(point, windows: windows, ownPID: voisynk, sessionPID: session))
    }
}

final class OnScreenTests: XCTestCase {
    let screens = [Bounds(x: 0, y: 0, width: 1440, height: 900)]
    let window = Bounds(x: 0, y: 25, width: 800, height: 600)

    func testAWordInTheWindowOnAScreenWithNothingAboveIsOnScreen() {
        XCTAssertTrue(isOnScreen(word(100, 100), window: window, screens: screens, above: []))
    }

    func testAWordScrolledOutOfTheWindowIsNot() {
        XCTAssertFalse(isOnScreen(word(100, 700), window: window, screens: screens, above: []))
        XCTAssertTrue(isOnScreen(word(100, 620), window: window, screens: screens, above: []))  // partly inside
    }

    func testAWordOffEveryScreenIsNot() {
        XCTAssertFalse(isOnScreen(word(100, 950), window: nil, screens: screens, above: []))
    }

    func testAWordUnderAnotherWindowIsNot() {
        let over = Bounds(x: 50, y: 50, width: 200, height: 200)
        XCTAssertFalse(isOnScreen(word(100, 100), window: window, screens: screens, above: [over]))
        XCTAssertTrue(isOnScreen(word(400, 100), window: window, screens: screens, above: [over]))
    }

    func testNoAppWindowOnScreenMeansNot() {
        XCTAssertFalse(isOnScreen(word(100, 100), window: window, screens: screens, above: nil))
    }
}

final class ClippedTests: XCTestCase {
    let window = Bounds(x: 0, y: 100, width: 800, height: 600)

    func testRectanglesAreCutToTheWindowAndThoseOutsideDropped() {
        let rects = [word(100, 200), Bounds(x: 100, y: 690, width: 300, height: 20), word(100, 750)]
        XCTAssertEqual(clipped(rects, to: window), [word(100, 200), Bounds(x: 100, y: 690, width: 300, height: 10)])
    }

    func testWithoutAWindowNothingIsCut() {
        XCTAssertEqual(clipped([word(100, 950)], to: nil), [word(100, 950)])
    }
}
