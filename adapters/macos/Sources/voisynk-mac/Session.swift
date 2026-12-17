import AppKit
import ApplicationServices
import os
import VoisynkMacCore

// `voisynk-mac highlight`: one reading's in-place highlighting. The desktop app writes lines of JSON to it (the text,
// then each word and sentence); it finds the words in the front app, takes the app's selection away, draws the spoken
// word over the app's text, follows it every 100 ms, and writes back whether the words are placed and on screen, and
// which word the user ⌥-clicked. It ends when its input closes.

/// How often the session asks again where the word is.
let followInterval: TimeInterval = 0.1

/// How long, and how often, a session whose words weren't placed at its start tries again (Chrome may build its tree
/// only some time after the first ask: it placed the text 26 s after being asked on a clean Mac).
let retryFor: TimeInterval = 30
let retryEvery: TimeInterval = 0.5

/// How long the app may stop answering, or the matched word go without a rectangle, before the text counts as lost.
let lossLimit: TimeInterval = 2

/// How often the session asks the app what's at the word to tell its page from another tab's: at most twice a second.
let pageCheckEvery: TimeInterval = 0.5

/// Set by the reading thread when the input closes: the main thread then stops following, and ends.
let inputClosed = OSAllocatedUnfairLock(initialState: false)

/// What runHighlight drives: a selection's session (`Session`) or a screen pick's (`ScreenSession`).
@MainActor
protocol Following: AnyObject, Sendable {
    /// A line from the desktop app, after the first.
    func receive(_ line: String)
    /// Called every `followInterval`.
    func follow()
    /// The input closed, or the session was told to stop.
    func end() -> Never
}

@MainActor
final class Session: Following {
    private let application: AXUIElement
    private let pid: pid_t
    private var style: HighlightStyle
    private var located: Located?
    private var change: Switch?
    /// The reading's text, kept to try again when its words weren't placed at the start.
    private var text = ""
    /// When the session started looking for the words: a late placing says how long after.
    private var startedAt = Date()
    /// Set while the words weren't placed at the start: when to try again, until when.
    private var retry: RetryPlan?
    private var word: Span?
    private var sentence: Span?
    /// What the app was last told: nil until the first word is placed.
    private var onScreen: Bool?
    private var lost = false
    /// The reading's page (a browser tab's web area), set when the words are located; nil outside a web page, where
    /// the tab check doesn't run and `onPage` stays true.
    private var page: AXUIElement?
    /// `page` and its ancestors, found once when it is set.
    private var pageChain: [AXUIElement] = []
    /// The last answer to whether the word is on `page` (another tab's page is not).
    private var onPage = true
    private var pageCheckedAt = Date.distantPast
    private var watch = LossWatch(limit: lossLimit)
    private var followQueued = false
    /// Made on the first drawing, and again when the screens change.
    private var layer: Layer?
    /// Watching for ⌥-clicks on the text, once the words are placed.
    private var clicks: ClickWatch?

    init(pid: pid_t, style: HighlightStyle) {
        self.application = AXUIElementCreateApplication(pid)
        self.pid = pid
        self.style = style
    }

    /// Find the words and say whether they're placed. When they aren't, `follow` keeps trying for `retryFor`.
    func start(text: String) {
        self.text = text
        startedAt = Date()
        guard pid != getppid() else { return say(.notPlaced(reason: "the text is in Voisynk itself")) }
        // A Chromium browser keeps an accepted switch on, so the tries again run with it (it's set back at the end).
        let bundle = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier
        let chromium = bundle.map(chromiumBrowsers.contains) ?? false
        let (attempt, change) = locate(application, text: text, keepsSwitchOn: chromium)
        self.change = change
        switch attempt {
        case let .found(located):
            place(located, after: nil)
        case let .failed(reason):
            retry = RetryPlan(start: Date(), for: retryFor, every: retryEvery)
            say(.notPlacedYet(reason: reason))
        }
    }

    /// The words are found: keep them and their page, take the app's selection away, say they're placed (`after`
    /// seconds in, when placed late), and watch for ⌥-clicks. `located` is kept only after "placed" is said: taking the
    /// selection away can turn the run loop, whose timer then follows, and a late placing's first "onScreen" must not
    /// come before its "placed".
    private func place(_ located: Located, after: Double?) {
        let page = pageOf(located.element)
        self.page = page
        pageChain = page.map { ancestry($0).chain } ?? []
        // The first word's left edge, where a click puts the caret before it.
        let first = located.ranges.lazy.compactMap { $0.flatMap(located.rectangle) }.first(where: isReal)
        let selection = deselect(application, pid: pid, element: located.element,
                                 start: first.map { CGPoint(x: $0.x + 1, y: $0.y + $0.height / 2) },
                                 reaches: { reachesApp($0, element: located.element) })
        if let after {
            say(.placedLate(way: located.way, words: located.words.count, unmatched: located.unmatched,
                            selection: selection, after: after))
        } else {
            say(.placed(way: located.way, words: located.words.count, unmatched: located.unmatched,
                        selection: selection))
        }
        self.located = located
        clicks = ClickWatch.start { [weak self] point in self?.click(at: point) ?? false }
    }

    /// Try once more to place the words (every `retryEvery`, until `retryFor`, as `RetryPlan` says): no new switches,
    /// just the focused element (a Chromium browser's switch, kept on at the start, stays on). Voisynk in front (its
    /// panel showing) only waits: it hands the front back.
    private func retryPlacing() {
        guard var plan = retry else { return }
        let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
        let step = plan.next(now: Date(), appInFront: front == pid, voisynkInFront: front == getppid())
        retry = plan
        switch step {
        case .wait:
            return
        case let .stop(reason):
            retry = nil
            say(.notPlaced(reason: reason))
        case .tryNow:
            guard let element = focusedElement(of: application),
                  case let .found(found) = findWords(element, text: text) else { return }
            retry = nil
            place(found, after: Date().timeIntervalSince(startedAt))
        }
    }

    func receive(_ line: String) {
        do {
            switch try parseInput(line) {
            case .start, .startScreen:
                break  // the first line comes once, first
            case let .word(word, sentence):
                self.word = word
                self.sentence = sentence
                queueFollow()
            case let .style(style):
                self.style = style
                queueFollow()
            }
        } catch {
            FileHandle.standardError.write(Data("voisynk-mac highlight: \(error)\n".utf8))
        }
    }

    /// Follow once in this turn of the run loop, however many lines arrived in it.
    private func queueFollow() {
        guard !followQueued else { return }
        followQueued = true
        onMain {
            self.followQueued = false
            self.follow()
        }
    }

    /// Ask where the word and sentence are now, say when the word comes on or goes off screen, and draw them, cut to
    /// the app's window.
    func follow() {
        guard !lost, !inputClosed.withLock({ $0 }) else { return }
        guard let located else { return retryPlacing() }
        guard kill(pid, 0) == 0 || errno == EPERM else { return lose("the app quit") }
        switch liveness(located.element) {
        case .gone:
            return lose("the text is gone")
        case .notAnswering:
            if let reason = watch.check(answering: false, wordWithoutRectangle: false, now: Date()) { lose(reason) }
            return
        case .alive:
            break
        }
        let wordRanges = word.map { appRanges(of: $0, words: located.words, ranges: located.ranges) } ?? []
        let wordRects = wordRanges.compactMap(located.rectangle).filter(isReal)
        if let reason = watch.check(answering: true, wordWithoutRectangle: !wordRanges.isEmpty && wordRects.isEmpty,
                                    now: Date()) {
            return lose(reason)
        }
        let window = windowBounds(of: located.element)
        // A word without a rectangle (unmatched, or no word) keeps the last state.
        if let first = wordRects.first {
            // On another tab the page is still alive and still gives rectangles: ask the app what's at the word, and
            // count it off screen when that isn't this reading's page. No answer keeps the last one. Only on a web
            // page (`page` is nil elsewhere): some native apps answer with a sibling view of the text.
            if let page, Date().timeIntervalSince(pageCheckedAt) >= pageCheckEvery {
                pageCheckedAt = Date()
                if let hit = element(at: CGPoint(x: first.x + first.width / 2, y: first.y + first.height / 2),
                                     in: application) {
                    // A chain cut short, or a failed ask, is no answer. It ends at the page, when it's on it.
                    let hits = ancestry(hit, stopAt: page)
                    if hits.complete {
                        onPage = isOnPage(page, pageChain: pageChain, hitChain: hits.chain, same: { CFEqual($0, $1) })
                    }
                }
            }
            let others = onScreenWindows().filter { $0.pid != getpid() }  // not this session's own layer
            let number = windowNumber(of: located.element)
            let above = window.flatMap {
                windowsAbove(others, appPID: pid, appWindow: $0, appWindowNumber: number, ownPID: getppid())
            }
            let visible = onPage && isOnScreen(first, window: window, screens: screenBounds(), above: window == nil ? [] : above)
            if visible != onScreen {
                onScreen = visible
                say(visible ? .onScreen : .offScreen)
            }
        }
        guard onScreen == true else { return layer?.show(word: [], sentence: [], style: style) ?? () }
        let bands = style.sentenceBand ? sentence.map {
            lineBands(appRanges(of: $0, words: located.words, ranges: located.ranges).compactMap(located.rectangle)
                .filter(isReal))
        } ?? [] : []
        draw(word: clipped(wordRects, to: window), sentence: clipped(bands, to: window))
    }

    /// An ⌥-click at `point`: on a word of the text, in the app's own window with nothing over it there, it's said to
    /// the panel (which reads from there) and taken from the app. Anywhere else it goes on to the app.
    private func click(at point: CGPoint) -> Bool {
        guard let located, !lost else { return false }
        guard reachesApp(point, element: located.element) else {
            say(.clickMissed(reason: "not on the text's window, or another window is over it there"))
            return false
        }
        let rect = { (index: Int) in
            located.ranges[index].flatMap(located.rectangle).flatMap { isReal($0) ? $0 : nil }
        }
        guard let index = wordAt(point, count: located.words.count, rect: rect) else {
            say(.clickMissed(reason: "no word of the text there"))
            return false
        }
        let word = located.words[index].range
        say(.clicked(word: Span(start: word.start, end: word.start + word.length)))
        return true
    }

    /// Whether a click at `point` reaches the app's window holding `element`, with no other window over it there.
    private func reachesApp(_ point: CGPoint, element: AXUIElement) -> Bool {
        guard let window = windowBounds(of: element) else { return false }
        return landsOnApp(point, windows: onScreenWindows(), appPID: pid, appWindow: window,
                          appWindowNumber: windowNumber(of: element), ownPID: getpid())
    }

    private func draw(word: [Bounds], sentence: [Bounds]) {
        if layer?.frames != NSScreen.screens.map(\.frame) {
            layer?.clear()
            layer = Layer()
        }
        layer?.show(word: word, sentence: sentence, style: style)
    }

    private func lose(_ reason: String) {
        lost = true
        clicks?.stop()
        clicks = nil
        layer?.clear()
        layer = nil
        say(.lost(reason: reason))
    }

    /// The input closed, or the session was told to stop: clear the highlight, put back any switch, and exit.
    func end() -> Never {
        clicks?.stop()
        layer?.clear()
        if let change { setBack(change, on: application) }
        exit(0)
    }

    private func say(_ output: SessionOutput) {
        print(outputLine(output))
        fflush(stdout)
    }
}

/// A rectangle above 0×0: Chromium gives 0×0 for some words (at one point), which must be neither drawn nor used.
func isReal(_ rect: Bounds) -> Bool {
    rect.width > 0 && rect.height > 0
}

/// Run a session: read the first line, start a selection's or a screen pick's session, then follow each word until the
/// input closes.
@MainActor
func runHighlight() throws -> Never {
    guard AXIsProcessTrusted() else { throw Failure.accessibility }
    // A closed output (Voisynk gone) must not kill the session before it puts a switch back: writes just fail.
    signal(SIGPIPE, SIG_IGN)
    guard let first = readLine() else { exit(0) }
    let session: any Following
    switch try parseInput(first) {
    case let .start(text, style, pid):
        // The app the text was copied from: Voisynk can come to the front as its panel shows (the first reading after
        // launch, while macOS grants launch's activation), and hands the front back.
        guard let pid = pid ?? NSWorkspace.shared.frontmostApplication?.processIdentifier else {
            throw Failure("No app is in front.")
        }
        NSApplication.shared.setActivationPolicy(.accessory)  // windows need the app; no Dock icon, and no focus taken
        // For every element (set on one element, it covers only that one): a hung app must not block a call for ~6 s.
        AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 1.0)
        let selection = Session(pid: pid, style: style)
        selection.start(text: text)
        session = selection
    case let .startScreen(area, words, style):
        NSApplication.shared.setActivationPolicy(.accessory)
        let screen = ScreenSession(area: area, words: words, style: style)
        screen.start()
        session = screen
    case .word, .style:
        throw Failure("The first line must carry the text (or a screen pick's box and words) and the style.")
    }

    // Lines are read on another thread and handled on the main one, where the windows are.
    let reader = Thread {
        while let line = readLine() {
            onMain { session.receive(line) }
        }
        inputClosed.withLock { $0 = true }
        onMain { session.end() }
    }
    reader.start()
    // Told to stop (Voisynk quitting, or killed by a terminal), it still clears up.
    let stops = [SIGTERM, SIGINT].map { number in
        signal(number, SIG_IGN)
        let source = DispatchSource.makeSignalSource(signal: number, queue: .global())
        source.setEventHandler { onMain { session.end() } }
        source.resume()
        return source
    }
    let timer = Timer(timeInterval: followInterval, repeats: true) { _ in
        MainActor.assumeIsolated { session.follow() }
    }
    RunLoop.main.add(timer, forMode: .common)
    withExtendedLifetime(stops) { () -> Never in
        while true { RunLoop.main.run(until: .distantFuture) }
    }
}

/// Run `work` on the main thread, through its run loop: the session's async main spins RunLoop.main itself, inside
/// which the main dispatch queue never runs, so DispatchQueue.main and main-actor tasks would never start.
func onMain(_ work: @escaping @MainActor @Sendable () -> Void) {
    CFRunLoopPerformBlock(CFRunLoopGetMain(), CFRunLoopMode.commonModes.rawValue) { MainActor.assumeIsolated(work) }
    CFRunLoopWakeUp(CFRunLoopGetMain())
}
