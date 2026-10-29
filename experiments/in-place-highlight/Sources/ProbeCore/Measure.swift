import CoreGraphics
import VoisynkMacCore

/// How many words' rectangles fail each check. A word can fail several.
public struct RectChecks: Codable, Equatable {
    public var words: Int
    /// No rectangle at all (the call failed, or the word didn't match the app's text).
    public var missing = 0
    /// Zero in width or height.
    public var zero = 0
    /// Its middle isn't on any screen.
    public var offScreen = 0
    /// Not inside the app's focused window (1 pt of slack).
    public var outsideWindow = 0
    /// Exactly the same as another word's rectangle: the app gave the line's or the element's instead.
    public var shared = 0
    /// Under 0.5 × or over 3 × the median height.
    public var implausibleHeight = 0
    /// Over 1.5 × and up to 3 × the median height: probably a word wrapped onto two lines.
    public var wrapped = 0

    public init(words: Int) {
        self.words = words
    }
}

/// Check each word's rectangle. `screens` and `window` are in Accessibility's space (global points, top-left).
public func checkRects(_ rects: [Bounds?], screens: [Bounds], window: Bounds?) -> RectChecks {
    var checks = RectChecks(words: rects.count)
    let present = rects.compactMap { $0 }.filter { $0.width > 0 && $0.height > 0 }
    let heights = present.map(\.height).sorted()
    // The lower middle: wrapped words and element-sized rectangles only ever make heights larger.
    let median = heights.isEmpty ? 0 : heights[(heights.count - 1) / 2]
    for rect in rects {
        guard let rect else {
            checks.missing += 1
            continue
        }
        guard rect.width > 0, rect.height > 0 else {
            checks.zero += 1
            continue
        }
        let middle = CGPoint(x: rect.x + rect.width / 2, y: rect.y + rect.height / 2)
        if !screens.contains(where: { cgRect($0).contains(middle) }) { checks.offScreen += 1 }
        if let window, !cgRect(window).insetBy(dx: -1, dy: -1).contains(cgRect(rect)) { checks.outsideWindow += 1 }
        if present.filter({ $0 == rect }).count > 1 { checks.shared += 1 }
        if rect.height < 0.5 * median || rect.height > 3 * median { checks.implausibleHeight += 1 }
        if rect.height > 1.5 * median, rect.height <= 3 * median { checks.wrapped += 1 }
    }
    return checks
}

func cgRect(_ bounds: Bounds) -> CGRect {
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

/// An AppKit screen frame in Accessibility's space, for the rectangle checks.
public func accessibilityBounds(of frame: CGRect, mainScreenHeight: Double) -> Bounds {
    Bounds(x: frame.minX, y: mainScreenHeight - frame.maxY, width: frame.width, height: frame.height)
}

/// The part of `area` on the screen that holds its middle, all in Accessibility's space; nil when its middle is on no
/// screen. A capture can't show what's off every screen, and Vision's boxes are placed by the area captured.
public func visiblePart(of area: Bounds, screens: [Bounds]) -> Bounds? {
    let middle = CGPoint(x: area.x + area.width / 2, y: area.y + area.height / 2)
    guard let screen = screens.first(where: { cgRect($0).contains(middle) }) else { return nil }
    let part = cgRect(area).intersection(cgRect(screen))
    return Bounds(x: part.minX, y: part.minY, width: part.width, height: part.height)
}

/// How long the calls took.
public struct TimingFigures: Codable, Equatable {
    public var count: Int
    public var medianMs: Double
    /// The 95th percentile, by nearest rank.
    public var p95Ms: Double
    public var totalMs: Double

    public init(count: Int, medianMs: Double, p95Ms: Double, totalMs: Double) {
        self.count = count
        self.medianMs = medianMs
        self.p95Ms = p95Ms
        self.totalMs = totalMs
    }
}

/// The figures for some calls' times, in milliseconds; nil for none.
public func timingFigures(milliseconds: [Double]) -> TimingFigures? {
    guard !milliseconds.isEmpty else { return nil }
    let sorted = milliseconds.sorted()
    let middle = sorted.count / 2
    let median = sorted.count % 2 == 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
    let rank = Int((0.95 * Double(sorted.count)).rounded(.up))
    return TimingFigures(count: sorted.count, medianMs: median, p95Ms: sorted[rank - 1],
                         totalMs: sorted.reduce(0, +))
}

/// Whether a way puts the words in place: at least half of them have a rectangle above 0×0 that isn't on other text
/// (`rangeTextMismatches` of them are). Chromium can give the right text with every rectangle 0×0, or one rectangle
/// for every word.
public func placesWords(_ rects: [Bounds?], rangeTextMismatches: Int?) -> Bool {
    let real = rects.filter { rect in rect.map { $0.width > 0 && $0.height > 0 } ?? false }.count
    return real > 0 && 2 * (real - (rangeTextMismatches ?? 0)) >= rects.count
}
