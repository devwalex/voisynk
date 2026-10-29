import AppKit
import ProbeCore
import VoisynkMacCore

/// A rectangle to outline, in Accessibility's space, and its colour.
struct Outline {
    var rect: Bounds
    var color: NSColor
}

/// The colour of each way's outlines.
func color(for way: String) -> NSColor {
    switch way {
    case "plain ranges": .systemGreen
    case "text markers": .systemBlue
    case "text markers, walked": .systemPurple
    case "static text": .systemPink
    default: .systemOrange
    }
}

/// One transparent window over each screen that outlines words. It ignores the mouse and shows on every Space and
/// over full-screen apps, like the app's panel.
@MainActor
final class Overlay {
    private var windows: [(NSWindow, OutlineView)] = []

    init() {
        for screen in NSScreen.screens {
            let window = NSWindow(contentRect: screen.frame, styleMask: .borderless, backing: .buffered, defer: false)
            window.setFrame(screen.frame, display: false)
            window.isOpaque = false
            window.backgroundColor = .clear
            window.hasShadow = false
            window.ignoresMouseEvents = true
            window.level = NSWindow.Level(rawValue: 25)  // the status-window level
            window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
            let view = OutlineView(frame: NSRect(origin: .zero, size: screen.frame.size))
            window.contentView = view
            window.orderFrontRegardless()
            windows.append((window, view))
        }
    }

    func show(_ outlines: [Outline]) {
        let mainHeight = NSScreen.screens.first?.frame.height ?? 0
        for (window, view) in windows {
            view.outlines = outlines.map { (localRect(appKitRect($0.rect, mainScreenHeight: mainHeight), in: window.frame), $0.color) }
            view.needsDisplay = true
        }
    }

    func close() {
        for (window, _) in windows { window.orderOut(nil) }
        windows = []
    }
}

final class OutlineView: NSView {
    var outlines: [(CGRect, NSColor)] = []

    override func draw(_ dirtyRect: NSRect) {
        for (rect, color) in outlines where rect.intersects(bounds) {
            color.setStroke()
            let path = NSBezierPath(rect: rect.insetBy(dx: 0.5, dy: 0.5))
            path.lineWidth = 1
            path.stroke()
        }
    }
}

/// Run the main run loop for `seconds`, so the overlay draws, without leaving the main thread.
@MainActor
func pump(_ seconds: Double) {
    RunLoop.current.run(until: Date(timeIntervalSinceNow: seconds))
}

/// The outlines for each way's rectangles.
func outlines(_ ways: [(String, [Bounds?])]) -> [Outline] {
    ways.flatMap { way, rects in rects.compactMap { $0 }.map { Outline(rect: $0, color: color(for: way)) } }
}

/// Every screen's frame in Accessibility's space, for the rectangle checks.
@MainActor
func screenBounds() -> [Bounds] {
    let mainHeight = NSScreen.screens.first?.frame.height ?? 0
    return NSScreen.screens.map { accessibilityBounds(of: $0.frame, mainScreenHeight: mainHeight) }
}
