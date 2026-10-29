import AppKit
import ApplicationServices
import VoisynkMacCore

// `voisynk-mac highlight`: one reading's in-place highlighting. The desktop app writes lines of JSON to it (the text,
// then each word and sentence); it finds the words in the front app, draws the spoken one over the app's text, follows
// it every 100 ms, and writes back whether the words are placed and on screen. It ends when its input closes.

/// How often the session asks again where the word is.
let followInterval: TimeInterval = 0.1

@MainActor
final class Session {
    private let application: AXUIElement
    private let pid: pid_t
    private var style: HighlightStyle
    private var located: Located?
    private var change: Switch?
    private var word: Span?
    private var sentence: Span?
    /// What the app was last told: nil until the first word is placed.
    private var onScreen: Bool?
    private var lost = false
    private let layer = Layer()

    init(pid: pid_t, style: HighlightStyle) {
        self.application = AXUIElementCreateApplication(pid)
        self.pid = pid
        self.style = style
    }

    /// Find the words and say whether they're placed.
    func start(text: String) {
        let (attempt, change) = locate(application, text: text)
        self.change = change
        switch attempt {
        case let .found(located):
            self.located = located
            say(.placed(way: located.way, words: located.words.count, unmatched: located.unmatched))
        case let .failed(reason):
            say(.notPlaced(reason: reason))
        }
    }

    func receive(_ line: String) {
        do {
            switch try parseInput(line) {
            case .start:
                break  // the text comes once, first
            case let .word(word, sentence):
                self.word = word
                self.sentence = sentence
                follow()
            case let .style(style):
                self.style = style
                follow()
            }
        } catch {
            FileHandle.standardError.write(Data("voisynk-mac highlight: \(error)\n".utf8))
        }
    }

    /// Ask where the word and sentence are now, say when the word comes on or goes off screen, and draw them.
    func follow() {
        guard let located, !lost else { return }
        if NSRunningApplication(processIdentifier: pid)?.isTerminated ?? true {
            return lose("the app quit")
        }
        if isGone(located.element) { return lose("the text is gone") }
        let wordRects = word.map { appRanges(of: $0, words: located.words, ranges: located.ranges) }
            .map { $0.compactMap(located.rectangle) } ?? []
        let sentenceRects = style.sentenceBand ? sentence.map {
            lineBands(appRanges(of: $0, words: located.words, ranges: located.ranges).compactMap(located.rectangle))
        } ?? [] : []
        // A word without a rectangle (unmatched, or no word) keeps the last state.
        if let first = wordRects.first {
            let window = windowBounds(of: located.element)
            let above = window.flatMap {
                windowsAbove(onScreenWindows(), appPID: pid, appWindow: $0, ownPID: getppid())
            }
            let visible = isOnScreen(first, window: window, screens: screenBounds(), above: window == nil ? [] : above)
            if visible != onScreen {
                onScreen = visible
                say(visible ? .onScreen : .offScreen)
            }
        }
        let showing = onScreen == true
        layer.show(word: showing ? wordRects : [], sentence: showing ? sentenceRects : [], style: style)
    }

    private func lose(_ reason: String) {
        lost = true
        layer.clear()
        say(.lost(reason: reason))
    }

    /// The input closed: clear the highlight, put back any switch, and exit.
    func end() -> Never {
        layer.clear()
        if let change { setBack(change, on: application) }
        exit(0)
    }

    private func say(_ output: SessionOutput) {
        print(outputLine(output))
        fflush(stdout)
    }
}

/// Run a session: read the first line, find the words, then follow each word until the input closes.
@MainActor
func runHighlight() throws -> Never {
    guard AXIsProcessTrusted() else { throw Failure.accessibility }
    guard let first = readLine() else { exit(0) }
    guard case let .start(text, style) = try parseInput(first) else {
        throw Failure("The first line must carry the text and the style.")
    }
    guard let app = NSWorkspace.shared.frontmostApplication else { throw Failure("No app is in front.") }
    NSApplication.shared.setActivationPolicy(.accessory)  // windows need the app; no Dock icon, and no focus taken
    // For every element (set on one element, it covers only that one): a hung app must not block a call for ~6 s.
    AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 1.0)
    let session = Session(pid: app.processIdentifier, style: style)
    session.start(text: text)

    // Lines are read on another thread and handled on the main one, where the windows are.
    let reader = Thread {
        let main = CFRunLoopGetMain()
        while let line = readLine() {
            CFRunLoopPerformBlock(main, CFRunLoopMode.commonModes.rawValue) {
                MainActor.assumeIsolated { session.receive(line) }
            }
            CFRunLoopWakeUp(main)
        }
        CFRunLoopPerformBlock(main, CFRunLoopMode.commonModes.rawValue) {
            MainActor.assumeIsolated { () -> Void in session.end() }
        }
        CFRunLoopWakeUp(main)
    }
    reader.start()
    let timer = Timer(timeInterval: followInterval, repeats: true) { _ in
        MainActor.assumeIsolated { session.follow() }
    }
    RunLoop.main.add(timer, forMode: .common)
    while true { RunLoop.main.run(until: .distantFuture) }
}
