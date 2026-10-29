import Foundation

/// Where the copied text starts in `text` (an app's static texts joined end to end), skipping whitespace on either
/// side: the first place from `hint` on where its first 32 non-whitespace characters line up, else the first before
/// `hint`. The range ends at the copy's last character; at a difference it runs on past the copy's length, so
/// `matchWords` shows where they part. Nil when the copy isn't there.
public func findSelection(_ copied: String, in text: String, near hint: Int) -> TextRange? {
    let wanted = copied.utf16.filter { !isWhitespace($0) }
    guard !wanted.isEmpty else { return nil }
    let units = Array(text.utf16)
    let prefix = min(32, wanted.count)
    func starts(at index: Int) -> Bool {
        guard !isWhitespace(units[index]) else { return false }
        var j = index
        for n in 0..<prefix {
            while j < units.count, isWhitespace(units[j]) { j += 1 }
            guard j < units.count, units[j] == wanted[n] else { return false }
            j += 1
        }
        return true
    }
    let hint = min(max(0, hint), units.count)
    guard let start = (hint..<units.count).first(where: starts) ?? (0..<hint).first(where: starts) else { return nil }

    var j = start
    for unit in wanted {
        while j < units.count, isWhitespace(units[j]) { j += 1 }
        guard j < units.count, units[j] == unit else {
            return TextRange(start: start, length: min(units.count, start + copied.utf16.count + 64) - start)
        }
        j += 1
    }
    return TextRange(start: start, length: j - start)
}

/// A part of a range that falls in one static text: which one, and the range within it.
public struct Piece: Equatable {
    public var index: Int
    public var range: TextRange

    public init(index: Int, range: TextRange) {
        self.index = index
        self.range = range
    }
}

/// Cut a range of the joined text into the parts in each static text, given their lengths in order.
public func pieces(of range: TextRange, lengths: [Int]) -> [Piece] {
    var found: [Piece] = []
    var start = 0
    let end = range.start + range.length
    for (index, length) in lengths.enumerated() {
        let lower = max(range.start, start), upper = min(end, start + length)
        if lower < upper {
            found.append(Piece(index: index, range: TextRange(start: lower - start, length: upper - lower)))
        }
        start += length
    }
    return found
}

/// The first element of `b`'s chain that's also in `a`'s, each chain running from an element up to the root: the
/// nearest element holding both. Nil when they share none.
public func commonAncestor<Element>(_ a: [Element], _ b: [Element], same: (Element, Element) -> Bool) -> Element? {
    b.first { element in a.contains { same($0, element) } }
}
