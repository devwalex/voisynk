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
