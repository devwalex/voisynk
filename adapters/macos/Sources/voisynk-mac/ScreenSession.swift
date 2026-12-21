import AppKit
import ScreenCaptureKit
import VoisynkMacCore

// A screen pick's session: its words' rectangles come from the capture's text recognition, so it draws the spoken word
// and sentence on them, takes ⌥-clicks on them, and watches the box. Nothing can follow the words there, so anything
// changing under the box (a scroll, a window moving or coming over it) ends the highlight, and the panel opens in full.

/// How often the box is captured again and compared with the first capture.
let watchInterval: TimeInterval = 0.5

@MainActor
final class ScreenSession: Following {
    private let area: Bounds
    private let words: [CapturedWord]
    private var style: HighlightStyle
    private var word: Span?
    private var sentence: Span?
    private var lost = false
    private var watch = BoxWatch()
    private var lastWatch = Date.distantPast
    private var capturing = false
    /// Made on the first drawing, and again when the screens change.
    private var layer: Layer?
    /// How many layers have been made: a capture started before the current one is thrown away.
    private var layerCount = 0
    private var clicks: ClickWatch?

    init(area: Bounds, words: [CapturedWord], style: HighlightStyle) {
        self.area = area
        self.words = words
        self.style = style
    }

    /// Say the words are placed (they're where recognition saw them) and on screen, and start watching.
    func start() {
        say(.placed(way: "text recognition", words: words.count, unmatched: 0, selection: ""))
        say(.onScreen)
        draw()  // the box's frame, before any word: it shows what has to stay still
        clicks = ClickWatch.start { [weak self] point in self?.click(at: point) ?? false }
        watchBox()
    }

    func receive(_ line: String) {
        do {
            switch try parseInput(line) {
            case .start, .startScreen:
                break  // the first line comes once, first
            case let .word(word, sentence):
                self.word = word
                self.sentence = sentence
                draw()
            case let .style(style):
                self.style = style
                draw()
            }
        } catch {
            FileHandle.standardError.write(Data("voisynk-mac highlight: \(error)\n".utf8))
        }
    }

    /// Every `followInterval`: once `watchInterval` has passed, capture the box again, or, if the last capture hasn't
    /// come back, count it as failing.
    func follow() {
        guard !lost, Date().timeIntervalSince(lastWatch) >= watchInterval else { return }
        if capturing {
            // The last capture hasn't come back: it counts as failing, so a capture that hangs still ends the
            // highlight.
            lastWatch = Date()
            if let reason = watch.check(nil, now: Date()) { lose(reason) }
        } else {
            watchBox()
        }
    }

    /// Draw the spoken word and its sentence's line bands, cut to the box and left out where Voisynk's own windows cover
    /// them, and the frame around the box.
    private func draw() {
        guard !lost else { return }
        let wordRects = word.map { rects(overlapping: $0, in: words) } ?? []
        let bands = style.sentenceBand ? sentence.map { lineBands(rects(overlapping: $0, in: words)) } ?? [] : []
        if layer?.frames != NSScreen.screens.map(\.frame) {
            layer?.clear()
            layer = Layer()
            layerCount += 1
        }
        // Voisynk's Settings or setup in front of the words covers them as any window would (not when it's behind the
        // app there); the box frame stays.
        let windows = onScreenWindows()
        func uncovered(_ rects: [Bounds]) -> [Bounds] {
            rects.filter { r in
                !coveredByOwnWindow(CGPoint(x: r.x + r.width / 2, y: r.y + r.height / 2), windows: windows,
                                    ownPID: getppid(), sessionPID: getpid())
            }
        }
        layer?.show(word: uncovered(clipped(wordRects, to: area)), sentence: uncovered(clipped(bands, to: area)), box: area,
                    style: style)
    }

    /// Capture the box (on another thread: this one runs its own run loop) and check it on this one.
    private func watchBox() {
        guard !capturing, !lost else { return }
        capturing = true
        lastWatch = Date()
        let area = area
        let count = layerCount
        Task.detached {
            let picture = await capturePicture(of: area)
            onMain { [weak self] in self?.checked(picture, count) }
        }
    }

    /// `count`: the layers made when the capture started.
    private func checked(_ picture: Greyscale?, _ count: Int) {
        capturing = false
        guard !lost else { return }
        // A layer made since: the capture's window list was taken before its windows existed, so it couldn't leave
        // them out. It's thrown away, and the box is captured again on the next tick.
        guard count == layerCount else {
            lastWatch = .distantPast
            return
        }
        if let reason = watch.check(picture, now: Date()) { lose(reason) }
    }

    /// An ⌥-click at `point`: on a word in the box, it's said to the panel (which reads from there) and taken from the
    /// app. Elsewhere in the box it's said as missed and goes on to the app; outside the box it just goes on.
    private func click(at point: CGPoint) -> Bool {
        guard !lost, cgRect(area).contains(point) else { return false }
        guard let index = wordContaining(point, in: words) else {
            say(.clickMissed(reason: "no word of the text there"))
            return false
        }
        say(.clicked(word: Span(start: words[index].start, end: words[index].end)))
        return true
    }

    private func lose(_ reason: String) {
        lost = true
        clicks?.stop()
        clicks = nil
        layer?.clear()
        layer = nil
        say(.lost(reason: reason))
    }

    /// The input closed, or the session was told to stop: clear the highlight and exit.
    func end() -> Never {
        clicks?.stop()
        layer?.clear()
        exit(0)
    }

    private func say(_ output: SessionOutput) {
        print(outputLine(output))
        fflush(stdout)
    }
}

/// The box, captured without Voisynk's own windows (its panel, and this session's highlight) or the pointer, as a small
/// greyscale picture; nil when it can't be captured (the screen locked, the box's display gone).
func capturePicture(of area: Bounds) async -> Greyscale? {
    guard let content = try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    else { return nil }
    let box = cgRect(area)
    guard let display = content.displays.first(where: { $0.frame.contains(CGPoint(x: box.midX, y: box.midY)) })
    else { return nil }
    let voisynk: Set<pid_t> = [getpid(), getppid()]
    let ours = content.windows.filter { window in window.owningApplication.map { voisynk.contains($0.processID) } ?? false }
    let configuration = SCStreamConfiguration()
    configuration.sourceRect = box.offsetBy(dx: -display.frame.minX, dy: -display.frame.minY)
    configuration.width = pictureWidth
    configuration.height = max(1, Int((Double(pictureWidth) * area.height / area.width).rounded()))
    configuration.showsCursor = false
    let filter = SCContentFilter(display: display, excludingWindows: ours)
    guard let image = try? await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration)
    else { return nil }
    return greyscale(image)
}
