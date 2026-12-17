import CoreGraphics

// Where words are on screen: the coordinate spaces, and whether a way put the words in place.

/// A `Bounds` as a `CGRect`, in the same space.
public func cgRect(_ bounds: Bounds) -> CGRect {
    CGRect(x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height)
}

/// A rectangle from Accessibility's space (top-left origin at the main screen's top-left) in AppKit's global
/// space (bottom-left origin at the main screen's bottom-left).
public func appKitRect(_ bounds: Bounds, mainScreenHeight: Double) -> CGRect {
    CGRect(x: bounds.x, y: mainScreenHeight - bounds.y - bounds.height, width: bounds.width, height: bounds.height)
}

/// An AppKit global rectangle in the coordinates of a window that covers `screenFrame` exactly.
public func localRect(_ rect: CGRect, in screenFrame: CGRect) -> CGRect {
    rect.offsetBy(dx: -screenFrame.minX, dy: -screenFrame.minY)
}

/// Whether a way puts the words in place: at least half of them have a rectangle above 0×0 that isn't on other text
/// (`rangeTextMismatches` of them are). Chromium can give the right text with every rectangle 0×0, or one rectangle
/// for every word.
public func placesWords(_ rects: [Bounds?], rangeTextMismatches: Int?) -> Bool {
    let real = rects.filter { rect in rect.map { $0.width > 0 && $0.height > 0 } ?? false }.count
    return real > 0 && 2 * (real - (rangeTextMismatches ?? 0)) >= rects.count
}

/// One band per line for a sentence's word rectangles, in reading order: rectangles overlapping by at least half
/// their height are on the same line, and a line's band spans them all. A rectangle taller than 1.5 times the median
/// (a word wrapped onto two lines, whose rectangle covers both) is kept as it is.
public func lineBands(_ rects: [Bounds]) -> [Bounds] {
    guard !rects.isEmpty else { return [] }
    let heights = rects.map(\.height).sorted()
    let median = heights[(heights.count - 1) / 2]
    var bands: [(rect: CGRect, merges: Bool)] = []
    for bounds in rects {
        let rect = cgRect(bounds)
        guard rect.height <= 1.5 * median else {
            bands.append((rect, false))
            continue
        }
        let line = bands.firstIndex { band in
            band.merges && min(band.rect.maxY, rect.maxY) - max(band.rect.minY, rect.minY) >= rect.height / 2
        }
        if let line {
            bands[line].rect = bands[line].rect.union(rect)
        } else {
            bands.append((rect, true))
        }
    }
    return bands.map { Bounds(x: $0.rect.minX, y: $0.rect.minY, width: $0.rect.width, height: $0.rect.height) }
}

/// An on-screen window, as `CGWindowListCopyWindowInfo` describes it.
public struct WindowInfo: Equatable {
    public var pid: Int32
    /// In Accessibility's space (top-left origin), like `kCGWindowBounds`.
    public var bounds: Bounds
    /// 0 for an app's ordinary windows; the menu bar, the Dock and floating panels are higher.
    public var layer: Int
    public var alpha: Double
    /// Its window number (`kCGWindowNumber`), if known: unlike its frame, never shared with another window.
    public var number: UInt32?

    public init(pid: Int32, bounds: Bounds, layer: Int, alpha: Double, number: UInt32? = nil) {
        self.pid = pid
        self.bounds = bounds
        self.layer = layer
        self.alpha = alpha
        self.number = number
    }
}

/// The windows in front of the app's window and in its layer (ordinary windows for an ordinary window, floating ones
/// for a note set to float on top), given the on-screen windows front to back: the app's window is found as
/// `appWindowIndex` finds it. See-through windows don't count. Voisynk's own windows count when they're in the app's
/// layer (Settings, setup); its panel and picker float above it and don't. Nil when the app's window isn't on screen
/// (another Space, minimised).
public func windowsAbove(_ windows: [WindowInfo], appPID: Int32, appWindow: Bounds, appWindowNumber: UInt32? = nil,
                         ownPID: Int32) -> [Bounds]? {
    guard let app = appWindowIndex(windows, appPID: appPID, appWindow: appWindow, number: appWindowNumber)
    else { return nil }
    return windows[..<app]
        .filter { $0.layer == windows[app].layer && $0.alpha > 0 }
        .map(\.bounds)
}

/// Whether one of Voisynk's ordinary windows (Settings, setup) is in front at `point`, given the on-screen windows
/// front to back: the frontmost ordinary window there (layer 0, not see-through, not the session's own layer) is
/// Voisynk's (`ownPID`). It covers a screen pick's words as any window would; behind the app's window it doesn't. Its
/// panel and picker float on a higher layer and don't.
public func coveredByOwnWindow(_ point: CGPoint, windows: [WindowInfo], ownPID: Int32, sessionPID: Int32) -> Bool {
    let front = windows.first { window in
        window.pid != sessionPID && window.layer == 0 && window.alpha > 0 && cgRect(window.bounds).contains(point)
    }
    return front?.pid == ownPID
}

/// Where the app's window is among `windows`: the one with its window `number` when that's known, else the first of
/// its process within 1 pt of `appWindow` (its Accessibility frame), which two windows of one app with the same frame
/// (two maximised VS Code windows) share.
func appWindowIndex(_ windows: [WindowInfo], appPID: Int32, appWindow: Bounds, number: UInt32? = nil) -> Int? {
    if let number { return windows.firstIndex { $0.number == number } }
    func close(_ a: Bounds, _ b: Bounds) -> Bool {
        abs(a.x - b.x) <= 1 && abs(a.y - b.y) <= 1 && abs(a.width - b.width) <= 1 && abs(a.height - b.height) <= 1
    }
    return windows.firstIndex { $0.pid == appPID && close($0.bounds, appWindow) }
}

/// Whether the spoken word can be seen: some of it inside the app's window (when that's known), its middle on a
/// screen and under none of the windows `above` the app's. `above` is nil when the app's window isn't on screen.
public func isOnScreen(_ word: Bounds, window: Bounds?, screens: [Bounds], above: [Bounds]?) -> Bool {
    guard let above else { return false }
    let rect = cgRect(word)
    if let window, !rect.intersects(cgRect(window)) { return false }
    let middle = CGPoint(x: rect.midX, y: rect.midY)
    return screens.contains { cgRect($0).contains(middle) } && !above.contains { cgRect($0).contains(middle) }
}

/// The rectangles cut to the app's window, dropping those wholly outside it, so nothing is drawn over other windows
/// or the Dock; unchanged when the window isn't known.
public func clipped(_ rects: [Bounds], to window: Bounds?) -> [Bounds] {
    guard let window else { return rects }
    return rects.compactMap { rect in
        let part = cgRect(rect).intersection(cgRect(window))
        guard !part.isNull, part.width > 0, part.height > 0 else { return nil }
        return Bounds(x: part.minX, y: part.minY, width: part.width, height: part.height)
    }
}
