import CoreGraphics

/// What ScreenCaptureKit is asked for to picture `box` (global points, top-left origin) on `display` (its frame in the
/// same space): the box in the display's own space, cut to it, and the picture's size in pixels at the display's
/// `scale`. Nil when the box isn't on the display.
public func captureGeometry(box: CGRect, display: CGRect, scale: Double) -> (sourceRect: CGRect, width: Int, height: Int)? {
    let visible = box.intersection(display)
    guard !visible.isNull, visible.width >= 1, visible.height >= 1 else { return nil }
    let source = visible.offsetBy(dx: -display.minX, dy: -display.minY)
    return (source, Int((source.width * scale).rounded()), Int((source.height * scale).rounded()))
}
