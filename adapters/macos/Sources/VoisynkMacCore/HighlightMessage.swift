import Foundation

// The `highlight` session's messages: one JSON object per line, in from the desktop app and out to it.

/// How the spoken word is drawn.
public struct HighlightStyle: Codable, Equatable {
    public enum Kind: String, Codable {
        case fill, underline, outline
    }

    public var kind: Kind
    /// "#rrggbb".
    public var color: String
    /// A faint band over the current sentence's lines.
    public var sentenceBand: Bool

    public init(kind: Kind, color: String, sentenceBand: Bool) {
        self.kind = kind
        self.color = color
        self.sentenceBand = sentenceBand
    }
}

/// Core's `Range`: from `start` up to `end` (not included), in UTF-16 units of the copied text.
public struct Span: Codable, Equatable {
    public var start: Int
    public var end: Int

    public init(start: Int, end: Int) {
        self.start = start
        self.end = end
    }

    public var range: TextRange { TextRange(start: start, length: end - start) }
}

/// A line in.
public enum SessionInput: Equatable {
    /// The first line: the copied text, exactly as the panel reads it, how to draw, and the app it was copied from
    /// (its process id; nil: the app in front).
    case start(text: String, style: HighlightStyle, pid: Int32?)
    /// A screen pick's first line: the picked box, the words text recognition found in it, and how to draw.
    case startScreen(area: Bounds, words: [CapturedWord], style: HighlightStyle)
    /// The current word and sentence; nil hides that part.
    case word(word: Span?, sentence: Span?)
    /// A setting changed during the reading.
    case style(HighlightStyle)
}

/// A line out.
public enum SessionOutput: Equatable {
    /// The words are found. `selection`: how taking the app's selection away went ("removed with ←", "kept (why)"),
    /// so its colour doesn't mix with the word's.
    case placed(way: String, words: Int, unmatched: Int, selection: String)
    /// Placed after the start, `after` seconds in (§10b).
    case placedLate(way: String, words: Int, unmatched: Int, selection: String, after: Double)
    case notPlaced(reason: String)
    /// Not placed at the start; the session keeps trying for `retryFor`.
    case notPlacedYet(reason: String)
    case onScreen
    case offScreen
    case lost(reason: String)
    /// The user ⌥-clicked this word of the copy in the app: the panel reads from there.
    case clicked(word: Span)
    /// An ⌥-click the session left to the app, and why.
    case clickMissed(reason: String)
}

/// An input line's fields; `hasWord` tells `"word": null` (hide the word) from no "word" at all.
private struct InputLine: Decodable {
    var text: String?
    var style: HighlightStyle?
    var pid: Int32?
    var area: Bounds?
    var words: [CapturedWord]?
    var hasWord: Bool
    var word: Span?
    var sentence: Span?

    enum CodingKeys: String, CodingKey {
        case text, style, pid, area, words, word, sentence
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        text = try container.decodeIfPresent(String.self, forKey: .text)
        style = try container.decodeIfPresent(HighlightStyle.self, forKey: .style)
        pid = try container.decodeIfPresent(Int32.self, forKey: .pid)
        area = try container.decodeIfPresent(Bounds.self, forKey: .area)
        words = try container.decodeIfPresent([CapturedWord].self, forKey: .words)
        hasWord = container.contains(.word)
        word = try container.decodeIfPresent(Span.self, forKey: .word)
        sentence = try container.decodeIfPresent(Span.self, forKey: .sentence)
    }
}

/// Read a line in, or throw a `Failure` saying what's wrong with it.
public func parseInput(_ line: String) throws -> SessionInput {
    // The first line holds the whole copied text: an error quotes only its start.
    let quoted = line.count > 80 ? line.prefix(80) + "…" : line
    guard let input = try? JSONDecoder().decode(InputLine.self, from: Data(line.utf8)) else {
        throw Failure("Not a highlight message: \(quoted)")
    }
    for span in [input.word, input.sentence].compactMap({ $0 }) where span.start < 0 || span.end < span.start {
        throw Failure("A range needs 0 ≤ start ≤ end: \(quoted)")
    }
    if let style = input.style, !isColor(style.color) {
        throw Failure("A colour is #rrggbb: \(quoted)")
    }
    if let text = input.text {
        guard let style = input.style else { throw Failure("The first line needs the style too: \(quoted)") }
        return .start(text: text, style: style, pid: input.pid)
    }
    if input.area != nil || input.words != nil {
        guard let area = input.area, let words = input.words, let style = input.style else {
            throw Failure("A screen pick's first line needs the box, its words and the style: \(quoted)")
        }
        guard area.width > 0, area.height > 0 else { throw Failure("The box needs a size: \(quoted)") }
        return .startScreen(area: area, words: words, style: style)
    }
    if input.hasWord { return .word(word: input.word, sentence: input.sentence) }
    if let style = input.style { return .style(style) }
    throw Failure("Not a highlight message: \(quoted)")
}

/// "#" and six ASCII hex digits.
private func isColor(_ text: String) -> Bool {
    text.count == 7 && text.first == "#" && text.dropFirst().allSatisfy { $0.isASCII && $0.isHexDigit }
}

private struct OutputLine: Encodable {
    var state: String
    var way: String?
    var words: Int?
    var unmatched: Int?
    var selection: String?
    var reason: String?
    var word: Span?
    var after: Double?
    var retrying: Bool?
}

/// A line out, as one line of JSON.
public func outputLine(_ output: SessionOutput) -> String {
    switch output {
    case let .placed(way, words, unmatched, selection):
        json(OutputLine(state: "placed", way: way, words: words, unmatched: unmatched, selection: selection))
    case let .placedLate(way, words, unmatched, selection, after):
        json(OutputLine(state: "placed", way: way, words: words, unmatched: unmatched, selection: selection, after: after))
    case let .notPlaced(reason):
        json(OutputLine(state: "notPlaced", reason: reason))
    case let .notPlacedYet(reason):
        json(OutputLine(state: "notPlaced", reason: reason, retrying: true))
    case .onScreen:
        json(OutputLine(state: "onScreen"))
    case .offScreen:
        json(OutputLine(state: "offScreen"))
    case let .lost(reason):
        json(OutputLine(state: "lost", reason: reason))
    case let .clicked(word):
        json(OutputLine(state: "clicked", word: word))
    case let .clickMissed(reason):
        json(OutputLine(state: "clickMissed", reason: reason))
    }
}
