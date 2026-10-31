import Foundation
import VoisynkMacCore

/// One run's report, written to `reports/` as pretty-printed JSON.
public struct ProbeReport: Codable, Equatable {
    /// "words", "follow" or "ocr".
    public var kind: String
    /// When the run started, as yyyy-MM-dd HH:mm:ss local time.
    public var date: String
    public var app: AppInfo
    /// "none", "AXManualAccessibility" or "AXEnhancedUserInterface": the switch that got the app's text. With "none",
    /// the ways are from the run before any switch.
    public var switchUsed: String
    /// The switches set on the app, in order, because no way got its text without them.
    public var switchesTried: [String] = []
    /// The copied text (or, for OCR, the recognised text) that the words come from.
    public var text: String
    public var ways: [WayReport]
    public var follow: FollowStats?
    /// The user's answer to "Were the outlines on the words?": "y", "n" or "partly".
    public var answer: String?
    public var note: String?

    public init(kind: String, date: String, app: AppInfo, switchUsed: String, text: String, ways: [WayReport]) {
        self.kind = kind
        self.date = date
        self.app = app
        self.switchUsed = switchUsed
        self.text = text
        self.ways = ways
    }
}

public struct AppInfo: Codable, Equatable {
    public var name: String
    public var bundleID: String
    public var version: String
    /// The focused element's role and subrole, as Accessibility gives them.
    public var role: String
    public var subrole: String

    public init(name: String, bundleID: String, version: String, role: String, subrole: String) {
        self.name = name
        self.bundleID = bundleID
        self.version = version
        self.role = role
        self.subrole = subrole
    }
}

/// One way of getting positions: "plain ranges", "text markers" or "ocr".
public struct WayReport: Codable, Equatable {
    public var name: String
    /// "works" (text and at least one rectangle), "fails" (a call failed: see `error`) or "not supported".
    public var result: String
    public var error: String?
    /// The attribute that gave the app's text for the selection.
    public var textFrom: String?
    /// For text markers: how each word's marker range was made, "AXTextMarkerForIndex" or "walked". Their time is in
    /// `timing` for "AXTextMarkerForIndex" (two calls a word), and in `setupMs` for "walked".
    public var wordRanges: String?
    /// Words whose range, asked back for its text, isn't that word (whitespace aside): their rectangles are on other
    /// characters, however believable. A range the app gives no text for isn't counted; nil when the app's text came
    /// from `AXSelectedText`.
    public var rangeTextMismatches: Int?
    /// Time spent before asking for any word's rectangle: walking the text markers, or Vision's recognition.
    public var setupMs: Double?
    public var textMatch: TextMatch?
    public var unmatchedWords = 0
    public var checks: RectChecks?
    public var timing: TimingFigures?
    public var words: [WordEntry] = []

    public init(name: String, result: String, error: String? = nil) {
        self.name = name
        self.result = result
        self.error = error
    }
}

public struct WordEntry: Codable, Equatable {
    public var text: String
    /// Where the word is in the report's `text`.
    public var copiedRange: VoisynkMacCore.TextRange
    /// Where it is in the app's text (Accessibility's offsets); nil when it didn't match.
    public var appRange: VoisynkMacCore.TextRange?
    public var rect: Bounds?

    public init(text: String, copiedRange: VoisynkMacCore.TextRange, appRange: VoisynkMacCore.TextRange?, rect: Bounds?) {
        self.text = text
        self.copiedRange = copiedRange
        self.appRange = appRange
        self.rect = rect
    }
}

/// What `--follow` saw while the user scrolled, resized or moved the window.
public struct FollowStats: Codable, Equatable {
    public var seconds: Double
    public var polls: Int
    /// Each way that got the app's text.
    public var ways: [FollowWay]

    public init(seconds: Double, polls: Int, ways: [FollowWay]) {
        self.seconds = seconds
        self.polls = polls
        self.ways = ways
    }
}

public struct FollowWay: Codable, Equatable {
    public var name: String
    /// Polls in which any word's rectangle was different from the poll before.
    public var pollsWithChanges = 0
    /// The longest this way took in one poll, asking for every word's rectangle.
    public var longestPollMs = 0.0

    public init(name: String) {
        self.name = name
    }
}

/// `<app>-<kind>-<yyyy-mm-dd-hhmmss>.json`, the app's name in lowercase with runs of other characters as "-".
public func reportFileName(app: String, kind: String, date: Date, timeZone: TimeZone = .current) -> String {
    let slug = app.lowercased().replacingOccurrences(of: "[^a-z0-9]+", with: "-", options: .regularExpression)
        .trimmingCharacters(in: CharacterSet(charactersIn: "-"))
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = timeZone
    formatter.dateFormat = "yyyy-MM-dd-HHmmss"
    return "\(slug.isEmpty ? "app" : slug)-\(kind)-\(formatter.string(from: date)).json"
}

/// The report as pretty-printed JSON, keys sorted.
public func reportJSON(_ report: ProbeReport) throws -> Data {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
    return try encoder.encode(report)
}
