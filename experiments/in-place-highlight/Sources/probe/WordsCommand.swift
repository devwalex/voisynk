import AppKit
import ApplicationServices
import ProbeCore
import VoisynkMacCore

/// The switches that make Chromium build its Accessibility tree: Electron's first (no side effects), then Chrome's.
let switches = ["AXManualAccessibility", "AXEnhancedUserInterface"]

/// `probe words`: every word's rectangle in every way the app supports, outlined; with `follow`, asked again every
/// 100 ms for that many seconds.
@MainActor
func runWords(delay: Double, follow: Double?) throws -> URL {
    guard AXIsProcessTrusted() else { throw Failure.terminalAccessibility }
    print("Select text, then switch to its app. Reading the selection in \(String(format: "%g", delay)) s…")
    pump(delay)

    guard let app = NSWorkspace.shared.frontmostApplication else { throw Failure("No app is in front.") }
    let date = Date()
    let application = AXUIElementCreateApplication(app.processIdentifier)

    var text = copySelection(waitingUpTo: 1.5)
    if text.isEmpty, let element = focusedElement(of: application) {
        text = stringAttribute(element, kAXSelectedTextAttribute)
    }
    guard !text.isEmpty else { throw Failure("Nothing selected.") }

    let screens = screenBounds()
    func locate() -> (AXUIElement?, [Located]) {
        guard let element = focusedElement(of: application) else {
            let none = ["plain ranges", "text markers", "static text"].map {
                Located(report: WayReport(name: $0, result: "fails", error: "the app reports no focused element"),
                        rectangles: { [] }, hasText: false)
            }
            return (nil, none)
        }
        let window = windowBounds(of: element)
        let markers = textMarkers(element, text: text, screens: screens, window: window)
        var ways = [plainRanges(element, text: text, screens: screens, window: window), markers]
        // Chromium's indexed markers land on the whole element: walking them shows whether that's the index's fault.
        if markers.hasText, markers.report.wordRanges == "AXTextMarkerForIndex" {
            ways.append(textMarkers(element, text: text, screens: screens, window: window, walk: true))
        }
        ways.append(staticText(element, text: text, screens: screens, window: window))
        return (element, ways)
    }
    var (element, ways) = locate()
    // A switch set on the app goes back to its old value as soon as it's not needed: when it didn't help, when the
    // outlines are gone, on Ctrl-C while the probe waits (the tree, the outlines), and on any error.
    var switchUsed = "none", switchesTried: [String] = [], switchWas = false, switchOn = false
    func switchBack() {
        if switchOn { setSwitch(application, switchUsed, on: switchWas) }
        switchOn = false
    }
    defer { switchBack() }
    let interrupt = onInterrupt(switchBack)
    // A switch when no way puts the words in place: no text, or Chromium's tree without its layout (Brave gave the
    // right text with every rectangle 0×0).
    if !ways.contains(where: \.placesWords) {
        let withoutSwitch = (element, ways)
        for name in switches {
            let was = attribute(application, name).0 as? Bool ?? false
            guard setSwitch(application, name, on: true) else { continue }
            (switchUsed, switchWas, switchOn) = (name, was, true)
            switchesTried.append(name)
            // Chromium builds its tree in the background: ask again for up to 3 s before deciding it didn't help.
            let deadline = Date(timeIntervalSinceNow: switchWait)
            repeat {
                pump(0.25)
                (element, ways) = locate()
            } while !ways.contains(where: \.placesWords) && Date() < deadline
            if ways.contains(where: \.placesWords) { break }
            switchBack()
            switchUsed = "none"
        }
        if switchUsed == "none" { (element, ways) = withoutSwitch }
    }

    var report = ProbeReport(
        kind: follow == nil ? "words" : "follow", date: reportDate(date), app: appInfo(app, element: element),
        switchUsed: switchUsed, text: text, ways: ways.map(\.report))
    report.switchesTried = switchesTried
    for way in report.ways { printSummary(way) }

    let overlay = Overlay()
    var current = ways.map { ($0.report.name, $0.report.words.map(\.rect)) }
    overlay.show(outlines(current))
    if let follow {
        print("Following for \(String(format: "%g", follow)) s: scroll, resize or move the window.")
        var stats = FollowStats(seconds: follow, polls: 0, ways: ways.filter(\.hasText).map { FollowWay(name: $0.report.name) })
        let end = Date(timeIntervalSinceNow: follow)
        while Date() < end {
            let start = DispatchTime.now().uptimeNanoseconds
            var changed = false
            for (index, way) in ways.enumerated() where way.hasText {
                let begin = DispatchTime.now().uptimeNanoseconds
                let rects = way.rectangles()
                let took = milliseconds(since: begin)
                guard let entry = stats.ways.firstIndex(where: { $0.name == way.report.name }) else { continue }
                stats.ways[entry].longestPollMs = max(stats.ways[entry].longestPollMs, took)
                if rects != current[index].1 {
                    stats.ways[entry].pollsWithChanges += 1
                    current[index].1 = rects
                    changed = true
                }
            }
            stats.polls += 1
            if changed { overlay.show(outlines(current)) }
            pump(max(0.001, 0.1 - milliseconds(since: start) / 1000))
        }
        report.follow = stats
        print("\(stats.polls) polls.")
        for way in stats.ways {
            print("\(way.name): \(way.pollsWithChanges) with changes, the longest \(format(way.longestPollMs)) ms.")
        }
    } else {
        pump(5)
    }
    overlay.close()
    switchBack()
    interrupt.cancel()
    signal(SIGINT, SIG_DFL)
    pump(0.05)  // let the overlay disappear before the question
    return try save(report, date: date, appName: app.localizedName ?? "")
}

/// How long to wait for an app to build its Accessibility tree after a switch.
let switchWait: TimeInterval = 3

/// Set a Chromium switch on the app; whether the app accepted it.
@discardableResult
func setSwitch(_ application: AXUIElement, _ name: String, on: Bool) -> Bool {
    AXUIElementSetAttributeValue(application, name as CFString, on ? kCFBooleanTrue : kCFBooleanFalse) == .success
}

/// On Ctrl-C, run `cleanup` and exit. It runs while the main run loop runs (`pump`), which is while the outlines show.
@MainActor
func onInterrupt(_ cleanup: @escaping @MainActor () -> Void) -> DispatchSourceSignal {
    signal(SIGINT, SIG_IGN)
    let source = DispatchSource.makeSignalSource(signal: SIGINT, queue: .main)
    source.setEventHandler {
        MainActor.assumeIsolated { cleanup() }
        exit(130)
    }
    source.resume()
    return source
}

/// The app's name, bundle ID and version, and the focused element's role and subrole.
func appInfo(_ app: NSRunningApplication, element: AXUIElement?) -> AppInfo {
    let version = app.bundleURL.flatMap { Bundle(url: $0)?.infoDictionary?["CFBundleShortVersionString"] as? String }
    return AppInfo(
        name: app.localizedName ?? "", bundleID: app.bundleIdentifier ?? "", version: version ?? "",
        role: element.map { stringAttribute($0, kAXRoleAttribute) } ?? "",
        subrole: element.map { stringAttribute($0, kAXSubroleAttribute) } ?? "")
}

/// One line per way in the terminal.
func printSummary(_ way: WayReport) {
    var line = "\(way.name): \(way.result)"
    if let error = way.error { line += " (\(error))" }
    if let match = way.textMatch { line += ", text \(match.kind)" }
    if let checks = way.checks { line += ", \(checks.words - checks.missing) of \(checks.words) rectangles" }
    if let timing = way.timing { line += ", \(format(timing.medianMs)) ms a word" }
    if let ranges = way.wordRanges { line += ", ranges \(ranges)" }
    if let mismatches = way.rangeTextMismatches, mismatches > 0 { line += ", \(mismatches) ranges on other text" }
    if way.textFrom == "AXSelectedText" { line += ", text from AXSelectedText" }
    print(line)
}

func format(_ milliseconds: Double) -> String {
    String(format: "%.2f", milliseconds)
}

func reportDate(_ date: Date) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd HH:mm:ss"
    return formatter.string(from: date)
}

/// Ask whether the outlines were on the words, then write the report to `reports/` in the current directory.
func save(_ report: ProbeReport, date: Date, appName: String) throws -> URL {
    var report = report
    let answers = ["y", "n", "partly"]
    var answer = ""
    while !answers.contains(answer) {
        print("Were the outlines on the words? y / n / partly: ", terminator: "")
        guard let line = readLine() else { break }  // no input to read (it ended): leave the answer out
        answer = line.trimmingCharacters(in: .whitespaces).lowercased()
    }
    report.answer = answers.contains(answer) ? answer : nil
    print("A note (Return for none): ", terminator: "")
    let note = (readLine() ?? "").trimmingCharacters(in: .whitespaces)
    report.note = note.isEmpty ? nil : note

    let folder = URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent("reports")
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appendingPathComponent(reportFileName(app: appName, kind: report.kind, date: date))
    try reportJSON(report).write(to: file)
    return file
}

extension Failure {
    static let terminalAccessibility = Failure(
        "The terminal app running the probe needs Accessibility: System Settings › Privacy & Security › Accessibility.",
        code: "accessibility")
    static let terminalScreenRecording = Failure(
        "The terminal app running the probe needs Screen Recording: System Settings › Privacy & Security › Screen Recording.",
        code: "screen-recording")
}
