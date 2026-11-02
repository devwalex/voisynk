import AppKit
import VoisynkMacCore

/// One see-through window over each screen that draws the spoken word and its sentence (and, for a screen pick, a frame
/// around its box). It ignores the mouse and shows on every Space and over full-screen apps, like the app's panel.
@MainActor
final class Layer {
    /// The screens' frames when the layer was made: a layer for other screens must be made again.
    let frames = NSScreen.screens.map(\.frame)
    private var windows: [(NSWindow, HighlightView)] = []
    private var shown: (word: [Bounds], sentence: [Bounds], box: Bounds?, style: HighlightStyle?) = ([], [], nil, nil)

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
            let view = HighlightView(frame: NSRect(origin: .zero, size: screen.frame.size))
            window.contentView = view
            window.orderFrontRegardless()
            windows.append((window, view))
        }
    }

    /// Draw the word's rectangles and the sentence's line bands (all in Accessibility's space) in `style`, and a frame
    /// around `box`, if any.
    func show(word: [Bounds], sentence: [Bounds], box: Bounds? = nil, style: HighlightStyle) {
        guard word != shown.word || sentence != shown.sentence || box != shown.box || style != shown.style else { return }
        shown = (word, sentence, box, style)
        let mainHeight = NSScreen.screens.first?.frame.height ?? 0
        for (window, view) in windows {
            let local = { (rect: Bounds) in
                localRect(appKitRect(rect, mainScreenHeight: mainHeight), in: window.frame)
            }
            view.word = word.map(local)
            view.sentence = sentence.map(local)
            view.box = box.map(local)
            view.style = style
            view.needsDisplay = true
        }
    }

    func clear() {
        for (window, _) in windows { window.orderOut(nil) }
        windows = []
    }
}

final class HighlightView: NSView {
    var word: [CGRect] = []
    var sentence: [CGRect] = []
    var box: CGRect?
    var style = HighlightStyle(kind: .fill, color: "#ffe066", sentenceBand: true)

    override func draw(_ dirtyRect: NSRect) {
        let color = nsColor(style.color)
        if let box, box.intersects(bounds) {
            // Just outside the box, so it doesn't cover the text.
            color.withAlphaComponent(0.7).setStroke()
            let path = NSBezierPath(roundedRect: box.insetBy(dx: -4, dy: -4), xRadius: 5, yRadius: 5)
            path.lineWidth = 2
            path.stroke()
        }
        if style.sentenceBand {
            color.withAlphaComponent(0.12).setFill()
            for band in sentence where band.intersects(bounds) { NSBezierPath(rect: band).fill() }
        }
        for rect in word where rect.intersects(bounds) {
            switch style.kind {
            case .fill:
                color.withAlphaComponent(0.45).setFill()
                NSBezierPath(roundedRect: rect.insetBy(dx: -1, dy: -1), xRadius: 3, yRadius: 3).fill()
            case .underline:
                color.setFill()
                // AppKit's y runs up: 2 pt below the word is 2 pt under its minY.
                NSBezierPath(roundedRect: NSRect(x: rect.minX, y: rect.minY - 5, width: rect.width, height: 3),
                             xRadius: 1.5, yRadius: 1.5).fill()
            case .outline:
                color.setStroke()
                let path = NSBezierPath(roundedRect: rect.insetBy(dx: -3, dy: -3), xRadius: 4, yRadius: 4)
                path.lineWidth = 2
                path.stroke()
            }
        }
    }
}

/// "#rrggbb" as a colour; the panel's yellow for anything else.
func nsColor(_ hex: String) -> NSColor {
    guard hex.count == 7, let value = Int(hex.dropFirst(), radix: 16) else {
        return NSColor(srgbRed: 1, green: 0xe0 / 255, blue: 0x66 / 255, alpha: 1)
    }
    return NSColor(srgbRed: CGFloat((value >> 16) & 0xff) / 255, green: CGFloat((value >> 8) & 0xff) / 255,
                   blue: CGFloat(value & 0xff) / 255, alpha: 1)
}
