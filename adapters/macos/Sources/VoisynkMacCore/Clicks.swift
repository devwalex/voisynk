import CoreGraphics

// ⌥-clicking a word of the text being read, in the app: the panel reads from there.

/// Whether a click's modifiers make it a seek: ⌥ alone (caps lock aside), so ⌘-, ⇧- and ⌃-clicks stay the app's.
public func isSeekClick(_ flags: CGEventFlags) -> Bool {
    flags.intersection([.maskAlternate, .maskCommand, .maskShift, .maskControl]) == .maskAlternate
}

/// How far either side of a word's rectangle a click still lands on it.
let clickSlack = 2.0

/// The word at `point`, given each word's rectangle in reading order (nil: none): the point's line is found by halving
/// (a word wholly above the point comes before it), then looked along. It asks for a few dozen rectangles, so a click
/// is answered at once. Nil when no word's rectangle holds the point, or when the text isn't in lines top to bottom
/// (columns side by side).
public func wordAt(_ point: CGPoint, count: Int, rect: (Int) -> Bounds?) -> Int? {
    /// The first word at or after `index` with a rectangle.
    func next(_ index: Int) -> (index: Int, rect: CGRect)? {
        for i in index..<count {
            if let bounds = rect(i) { return (i, cgRect(bounds)) }
        }
        return nil
    }
    // The first word that isn't wholly above the point (a word without a rectangle counts as the next one with).
    var low = 0, high = count
    while low < high {
        let middle = (low + high) / 2
        if let found = next(middle), found.rect.maxY <= point.y {
            low = found.index + 1
        } else {
            high = middle
        }
    }
    var index = low
    while let found = next(index), found.rect.minY <= point.y {
        if found.rect.insetBy(dx: -clickSlack, dy: 0).contains(point) { return found.index }
        index = found.index + 1
    }
    return nil
}

/// The process whose window is at `point`, given the on-screen windows front to back: see-through windows and the
/// session's own (`ownPID`) don't count. Nil when there's none.
public func windowOwner(at point: CGPoint, windows: [WindowInfo], ownPID: Int32) -> Int32? {
    windows.first { $0.alpha > 0 && $0.pid != ownPID && cgRect($0.bounds).contains(point) }?.pid
}
