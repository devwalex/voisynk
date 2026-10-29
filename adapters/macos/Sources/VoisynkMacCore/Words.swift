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
    /// "exact", "whitespace only" (whitespace, or characters only the app's text has: `isIgnored`) or "different".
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

/// How far ahead in the app's text a pick-up looks, in UTF-16 units.
let pickUpReach = 200
/// How many words of the copy a pick-up may skip.
let pickUpWords = 20

/// Find each word of `copied` in `app` by stepping through both texts together, skipping whitespace on either side,
/// and on the app's side the units an app's text can hold that a copy never has (`isIgnored`). A word's range is in
/// `app`'s UTF-16 units; it's nil when its characters don't line up.
///
/// At a difference the match picks up again: it looks for the next copied word, with the one after it, in the next
/// `pickUpReach` units of the app's text, skipping ahead in the copy a word at a time up to `pickUpWords` words. The
/// words passed over are nil; when nothing ahead lines up, every later word is. A word on its own between two
/// differences stays nil, since a pick-up needs two words. The match reports the first difference.
public func matchWords(copied: String, app: String) -> (match: TextMatch, ranges: [TextRange?]) {
    let left = Array(copied.utf16), right = Array(app.utf16)
    let copiedWords = words(in: copied)
    var appIndex = [Int?](repeating: nil, count: left.count)  // where each copied unit is in `app`

    /// Step through both texts from (i, j) until the copy reaches `end`, noting where each copied unit is when
    /// `record`. True when they line up all the way; false with (i, j) where they part.
    func advance(_ i: inout Int, _ j: inout Int, to end: Int, record: Bool) -> Bool {
        while true {
            while i < end, isWhitespace(left[i]) { i += 1 }
            // An ignored unit is skipped unless the copy has it next (text copied from the web can keep them).
            while j < right.count,
                  isWhitespace(right[j]) || (isIgnored(right[j]) && !(i < end && left[i] == right[j])) {
                j += 1
            }
            if i == end { return true }
            if j == right.count || left[i] != right[j] {
                // Two characters that share a lead surrogate differ in the second half: start the difference at the
                // character, so its offset and context show it whole.
                if record, i > 0, UTF16.isTrailSurrogate(left[i]) {
                    appIndex[i - 1] = nil
                    i -= 1
                    j -= 1
                }
                return false
            }
            if record { appIndex[i] = j }
            i += 1
            j += 1
        }
    }

    /// Where to carry on after a difference at copied unit `i` and app unit `j`, or nil when nothing ahead lines up.
    func pickUp(after i: Int, from j: Int) -> (Int, Int)? {
        // From the word starting at the difference, else the next one: a word the difference fell inside can't match.
        guard let first = copiedWords.firstIndex(where: { $0.range.start >= i }) else { return nil }
        for candidate in first..<min(copiedWords.count, first + pickUpWords + 1) {
            let start = copiedWords[candidate].range.start
            let last = copiedWords[min(candidate + 1, copiedWords.count - 1)].range
            for place in j..<min(right.count, j + pickUpReach)
            where !isWhitespace(right[place]) && !isIgnored(right[place]) {
                var (ti, tj) = (start, place)
                if advance(&ti, &tj, to: last.start + last.length, record: false) { return (start, place) }
            }
        }
        return nil
    }

    var i = 0, j = 0
    var difference: (Int, Int)?
    while true {
        if advance(&i, &j, to: left.count, record: true) {
            // The copy is done: anything left in the app's text but whitespace is a difference.
            while j < right.count, isWhitespace(right[j]) || isIgnored(right[j]) { j += 1 }
            if j < right.count, difference == nil { difference = (i, j) }
            break
        }
        if difference == nil { difference = (i, j) }
        guard let (nextI, nextJ) = pickUp(after: i, from: j) else { break }
        (i, j) = (nextI, nextJ)
    }

    let ranges = copiedWords.map { word -> TextRange? in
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

/// `range` when the app's text there is `word`, else the first of the range shifted by 1, 2 or 3 units either way that
/// is; nil when none is. Mail put every range one character over after a leading tab. A range the app can't be asked
/// about (one running past the end of its text, say) is kept when no shift fits either.
public func shiftedRange(_ range: TextRange, word: String, textAt: (TextRange) -> String?) -> TextRange? {
    let here = textAt(range)
    if let here, sameText(here, word) { return range }
    for shift in [-1, 1, -2, 2, -3, 3] where range.start + shift >= 0 {
        let moved = TextRange(start: range.start + shift, length: range.length)
        if let there = textAt(moved), sameText(there, word) { return moved }
    }
    return here == nil ? range : nil
}

/// The app's text under `span` of the copy: for each matched word the span touches, that word's part of the span, at
/// the same place in the word's app range, or the whole app range when the app's word isn't the same length (an
/// ignored character inside it). `ranges` are `matchWords`' ranges for `words`.
public func appRanges(of span: Span, words: [Word], ranges: [TextRange?]) -> [TextRange] {
    zip(words, ranges).compactMap { word, range in
        guard let range else { return nil }
        let start = max(span.start, word.range.start), end = min(span.end, word.range.start + word.range.length)
        guard start < end else { return nil }
        guard range.length == word.range.length else { return range }
        return TextRange(start: range.start + start - word.range.start, length: end - start)
    }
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

/// Whether a unit of an app's text is one a copy never has: NUL (iTerm2's tab cells), the zero-width space and the
/// object replacement character (Chrome, Obsidian and Slack put them between blocks and for embedded objects).
func isIgnored(_ unit: UInt16) -> Bool {
    unit == 0 || unit == 0x200B || unit == 0xFFFC
}

/// Whether a UTF-16 unit is whitespace (a surrogate half never is).
func isWhitespace(_ unit: UInt16) -> Bool {
    guard let scalar = Unicode.Scalar(unit) else { return false }
    return scalar.properties.isWhitespace
}
