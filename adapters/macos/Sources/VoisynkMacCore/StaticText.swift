import Foundation

/// Where the copied text starts in `text` (an app's static texts joined end to end), skipping whitespace on either
/// side, and in `text` the units only an app's text has (`isIgnored`) unless the copy has them too: the first place
/// from `hint` on where its first 32 non-whitespace characters line up, else the first before `hint`. The range ends
/// at the copy's last character; at a difference it runs on past the copy's length, so `matchWords` shows where they
/// part. Nil when the copy isn't there.
public func findSelection(_ copied: String, in text: String, near hint: Int) -> TextRange? {
    let wanted = copied.utf16.filter { !isWhitespace($0) }
    guard !wanted.isEmpty else { return nil }
    let units = Array(text.utf16)
    let prefix = min(32, wanted.count)
    /// Whether `text`'s unit at `j` is passed over before comparing it with the copy's `unit`.
    func skipped(_ j: Int, before unit: UInt16) -> Bool {
        isWhitespace(units[j]) || (isIgnored(units[j]) && units[j] != unit)
    }
    func starts(at index: Int) -> Bool {
        guard !skipped(index, before: wanted[0]) else { return false }
        var j = index
        for n in 0..<prefix {
            while j < units.count, skipped(j, before: wanted[n]) { j += 1 }
            guard j < units.count, units[j] == wanted[n] else { return false }
            j += 1
        }
        return true
    }
    let hint = min(max(0, hint), units.count)
    guard let start = (hint..<units.count).first(where: starts) ?? (0..<hint).first(where: starts) else { return nil }

    var j = start
    for unit in wanted {
        while j < units.count, skipped(j, before: unit) { j += 1 }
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

/// A static text found by `collectStaticTexts`: the element and its text.
public struct FoundText<Element> {
    public var element: Element
    public var text: String
}

/// What `collectStaticTexts` found: the static texts in order, how many elements it looked at, and whether it stopped
/// because time was up.
public struct StaticTexts<Element> {
    public var texts: [FoundText<Element>]
    public var visited: Int
    public var stopped: Bool
}

/// The static texts under `root` in order (`text` gives a static text's text, nil for any other element), without
/// looking inside one. Before each element it asks `timeUp`, and stops once that says so, keeping what it found.
public func collectStaticTexts<Element>(from root: Element, children: (Element) -> [Element],
                                        text: (Element) -> String?, timeUp: () -> Bool) -> StaticTexts<Element> {
    var found = StaticTexts<Element>(texts: [], visited: 0, stopped: false)
    func look(_ element: Element) {
        guard !found.stopped else { return }
        if timeUp() {
            found.stopped = true
            return
        }
        found.visited += 1
        if let value = text(element) {
            found.texts.append(FoundText(element: element, text: value))
            return
        }
        children(element).forEach(look)
    }
    look(root)
    return found
}
