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
    AXUIElementSetMessagingTimeout(application, 1.0)  // a hung app must not block the probe for ~6 s

    var text = copySelection(waitingUpTo: 1.5)
    if text.isEmpty, let element = focusedElement(of: application) {
        text = stringAttribute(element, kAXSelectedTextAttribute)
    }
    guard !text.isEmpty else { throw Failure("Nothing selected.") }

    let screens = screenBounds()
    func locate() -> (AXUIElement?, [Located]) {
        guard let element = focusedElement(of: application) else { return (nil, []) }
        let window = windowBounds(of: element)
        return (element, [plainRanges(element, text: text, screens: screens, window: window),
                          textMarkers(element, text: text, screens: screens, window: window)])
    }
    var (element, ways) = locate()
    var switchUsed = "none"
    if !ways.contains(where: \.hasText) {
        for name in switches where AXUIElementSetAttributeValue(application, name as CFString, kCFBooleanTrue) == .success {
            pump(0.5)  // let the app build its tree
            (element, ways) = locate()
            if ways.contains(where: \.hasText) {
                switchUsed = name
                break
            }
            AXUIElementSetAttributeValue(application, name as CFString, kCFBooleanFalse)
        }
    }
    defer {
        if switchUsed != "none" { AXUIElementSetAttributeValue(application, switchUsed as CFString, kCFBooleanFalse) }
    }

    var report = ProbeReport(
        kind: follow == nil ? "words" : "follow", date: reportDate(date), app: appInfo(app, element: element),
        switchUsed: switchUsed, text: text, ways: ways.map(\.report))
    for way in report.ways { printSummary(way) }

    let overlay = Overlay()
    var current = ways.map { ($0.report.name, $0.report.words.map(\.rect)) }
    overlay.show(outlines(current))
    if let follow {
        print("Following for \(String(format: "%g", follow)) s: scroll, resize or move the window.")
        var stats = FollowStats(seconds: follow, polls: 0, pollsWithChanges: 0, longestPollMs: 0)
        let end = Date(timeIntervalSinceNow: follow)
        while Date() < end {
            let start = DispatchTime.now().uptimeNanoseconds
            let next = ways.map { ($0.report.name, $0.hasText ? $0.rectangles() : []) }
            let took = milliseconds(since: start)
            stats.polls += 1
            stats.longestPollMs = max(stats.longestPollMs, took)
            if next.map(\.1) != current.map(\.1) {
                stats.pollsWithChanges += 1
                current = next
                overlay.show(outlines(current))
            }
            pump(max(0.001, 0.1 - took / 1000))
        }
        report.follow = stats
        print("\(stats.polls) polls, \(stats.pollsWithChanges) with changes, the longest \(format(stats.longestPollMs)) ms.")
    } else {
        pump(5)
    }
    overlay.close()
    pump(0.05)  // let the overlay disappear before the question
    return try save(report, date: date, appName: app.localizedName ?? "")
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
    var answer = ""
    while !["y", "n", "partly"].contains(answer) {
        print("Were the outlines on the words? y / n / partly: ", terminator: "")
        answer = (readLine() ?? "n").trimmingCharacters(in: .whitespaces).lowercased()
    }
    report.answer = answer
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
