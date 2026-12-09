import Foundation

/// A rectangle in global screen points, top-left origin (the same space as Accessibility and Tauri).
public struct Bounds: Codable, Equatable, Sendable {
    public var x: Double
    public var y: Double
    public var width: Double
    public var height: Double

    public init(x: Double, y: Double, width: Double, height: Double) {
        self.x = x
        self.y = y
        self.width = width
        self.height = height
    }
}

/// What `selection` prints.
public struct SelectionResult: Codable, Equatable {
    public var text: String
    public var bounds: Bounds?
    public var app: String
    /// The app's process id: its highlight session works in that app, whichever app is in front by then.
    public var pid: Int32?
    /// "copy" (the app's own ⌘C copy, the usual way) or "accessibility" (when copying gave nothing).
    public var method: String

    public init(text: String, bounds: Bounds?, app: String, pid: Int32?, method: String) {
        self.text = text
        self.bounds = bounds
        self.app = app
        self.pid = pid
        self.method = method
    }

    // Always write "bounds" and "pid", as null when there's none.
    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(text, forKey: .text)
        try container.encode(bounds, forKey: .bounds)
        try container.encode(app, forKey: .app)
        try container.encode(pid, forKey: .pid)
        try container.encode(method, forKey: .method)
    }
}

/// What `capture-text` prints.
public struct CaptureResult: Codable, Equatable {
    public var text: String
    public var lines: Int
    /// Each word of `text` and where it is on the screen, for highlighting it there.
    public var words: [CapturedWord]
    /// The accurate pass got stuck or failed and the fast one answered: the app then asks for fast for the rest of its
    /// session, so only its first pick waits for the accurate pass.
    public var fellBack: Bool

    public init(text: String, lines: Int, words: [CapturedWord], fellBack: Bool = false) {
        self.text = text
        self.lines = lines
        self.words = words
        self.fellBack = fellBack
    }

    private enum CodingKeys: String, CodingKey {
        case text, lines, words, fellBack
    }

    // "fellBack" may be missing (the recognize child doesn't know whether it was a fallback): it's then false.
    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        text = try container.decode(String.self, forKey: .text)
        lines = try container.decode(Int.self, forKey: .lines)
        words = try container.decode([CapturedWord].self, forKey: .words)
        fellBack = try container.decodeIfPresent(Bool.self, forKey: .fellBack) ?? false
    }
}

/// A word of a capture's text: its start and end in the text (UTF-16 units, as Core's ranges are) and its rectangles
/// on the screen (two for a word rejoined across a hyphen at a line end).
public struct CapturedWord: Codable, Equatable, Sendable {
    public var start: Int
    public var end: Int
    public var rects: [Bounds]

    public init(start: Int, end: Int, rects: [Bounds]) {
        self.start = start
        self.end = end
        self.rects = rects
    }
}

/// What `permissions` prints.
public struct PermissionsResult: Codable, Equatable {
    public var accessibility: Bool
    public var screenRecording: Bool

    public init(accessibility: Bool, screenRecording: Bool) {
        self.accessibility = accessibility
        self.screenRecording = screenRecording
    }
}

/// What `warm-recognition` prints: how long the accurate pass took on the sample sentence. The first time on a
/// Mac, macOS prepares the accurate model, which can take minutes; after that it answers in well under a second.
public struct WarmResult: Codable, Equatable {
    public var seconds: Double

    public init(seconds: Double) {
        self.seconds = seconds
    }
}

/// A failure: exit code 2 with `code` set when a permission is missing, else exit code 1.
public struct Failure: Error, Codable, Equatable {
    public var error: String
    /// "accessibility" or "screen-recording" when that permission is missing.
    public var code: String?

    public init(_ error: String, code: String? = nil) {
        self.error = error
        self.code = code
    }

    public var exitCode: Int32 { code == nil ? 1 : 2 }

    public static let accessibility = Failure(
        "Voisynk needs Accessibility permission to read selected text.", code: "accessibility")
    public static let screenRecording = Failure(
        "Voisynk needs Screen Recording permission to read text from the screen.", code: "screen-recording")
}

/// One line of JSON, keys sorted.
public func json<T: Encodable>(_ value: T) -> String {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
    let data = (try? encoder.encode(value)) ?? Data(#"{"error":"Could not encode the result."}"#.utf8)
    return String(decoding: data, as: UTF8.self)
}

/// Parse `--rect x,y,width,height` (points, top-left origin); width and height must be above 0.
public func parseRect(_ value: String) throws -> Bounds {
    let parts = value.split(separator: ",").map { Double($0.trimmingCharacters(in: .whitespaces)) }
    guard parts.count == 4, let x = parts[0], let y = parts[1], let width = parts[2], let height = parts[3],
          width > 0, height > 0, [x, y, width, height].allSatisfy(\.isFinite)
    else {
        throw Failure("--rect must be x,y,width,height in points, with a width and height above 0.")
    }
    return Bounds(x: x, y: y, width: width, height: height)
}
