import Foundation

/// A range of text in UTF-16 units, as Accessibility (`CFRange`), `NSString` and Core's JavaScript strings count.
public struct TextRange: Codable, Equatable {
    public var start: Int
    public var length: Int

    public init(start: Int, length: Int) {
        self.start = start
        self.length = length
    }
}

/// A word: a run of non-whitespace in the copied text, and where it is in that text.
public struct Word: Equatable {
    public var text: String
    public var range: TextRange

    public init(text: String, range: TextRange) {
        self.text = text
        self.range = range
    }
}

/// How the copied text compares with the app's own text for the selection.
public struct TextMatch: Codable, Equatable {
    /// "exact", "whitespace only" or "different".
    public var kind: String
    /// For "different": the first difference's offset in the copied text, and the text around it in each, with
    /// "|" where they part.
    public var offset: Int?
    public var copied: String?
    public var app: String?

    public init(kind: String, offset: Int? = nil, copied: String? = nil, app: String? = nil) {
        self.kind = kind
        self.offset = offset
        self.copied = copied
        self.app = app
    }
}

/// The words of `text`, in order.
public func words(in text: String) -> [Word] {
    let units = Array(text.utf16)
    var found: [Word] = []
    var start: Int?
    for index in 0...units.count {
        let atWord = index < units.count && !isWhitespace(units[index])
        if atWord, start == nil { start = index }
        if !atWord, let begin = start {
            found.append(Word(text: String(decoding: units[begin..<index], as: UTF16.self),
                              range: TextRange(start: begin, length: index - begin)))
            start = nil
        }
    }
    return found
}

/// Find each word of `copied` in `app` by stepping through both texts together, skipping whitespace on either side.
/// A word's range is in `app`'s UTF-16 units; it's nil when its characters don't line up (from the first
/// difference on, every word is nil).
public func matchWords(copied: String, app: String) -> (match: TextMatch, ranges: [TextRange?]) {
    let left = Array(copied.utf16), right = Array(app.utf16)
    var appIndex = [Int?](repeating: nil, count: left.count)  // where each copied unit is in `app`
    var i = 0, j = 0
    var difference: (Int, Int)?
    while true {
        while i < left.count, isWhitespace(left[i]) { i += 1 }
        while j < right.count, isWhitespace(right[j]) { j += 1 }
        if i == left.count, j == right.count { break }
        if i == left.count || j == right.count || left[i] != right[j] {
            // Two characters that share a lead surrogate differ in the second half: start the difference at the
            // character, so its offset and context show it whole.
            if i < left.count, i > 0, UTF16.isTrailSurrogate(left[i]) {
                appIndex[i - 1] = nil
                i -= 1
                j -= 1
            }
            difference = (i, j)
            break
        }
        appIndex[i] = j
        i += 1
        j += 1
    }

    let ranges = words(in: copied).map { word -> TextRange? in
        let span = word.range.start..<(word.range.start + word.range.length)
        guard let first = appIndex[span.lowerBound], let last = appIndex[span.upperBound - 1],
              span.allSatisfy({ appIndex[$0] != nil })
        else { return nil }
        return TextRange(start: first, length: last - first + 1)
    }

    let match: TextMatch
    if let (i, j) = difference {
        match = TextMatch(kind: "different", offset: i, copied: context(left, at: i), app: context(right, at: j))
    } else if left == right {
        match = TextMatch(kind: "exact")
    } else {
        match = TextMatch(kind: "whitespace only")
    }
    return (match, ranges)
}

/// Whether two texts are the same unit by unit once whitespace is left out: a word's range, asked back for its text.
public func sameText(_ a: String, _ b: String) -> Bool {
    a.utf16.filter { !isWhitespace($0) } == b.utf16.filter { !isWhitespace($0) }
}

/// Up to 12 units each side of `index`, with "|" at `index`.
func context(_ units: [UInt16], at index: Int) -> String {
    let before = Array(units[max(0, index - 12)..<index])
    let after = Array(units[index..<min(units.count, index + 12)])
    return String(decoding: before, as: UTF16.self) + "|" + String(decoding: after, as: UTF16.self)
}

/// Whether a UTF-16 unit is whitespace (a surrogate half never is).
func isWhitespace(_ unit: UInt16) -> Bool {
    guard let scalar = Unicode.Scalar(unit) else { return false }
    return scalar.properties.isWhitespace
}
