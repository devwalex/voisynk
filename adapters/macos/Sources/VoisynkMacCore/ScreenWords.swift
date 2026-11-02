import CoreGraphics

// A screen pick's words: where text recognition saw them, used to highlight the spoken word on the screen.

/// A rectangle Vision gives (normalised to the captured image, origin at the bottom left) in screen points, given the
/// captured `area`.
public func screenRect(_ normalized: CGRect, in area: Bounds) -> Bounds {
    Bounds(x: area.x + normalized.minX * area.width, y: area.y + (1 - normalized.maxY) * area.height,
           width: normalized.width * area.width, height: normalized.height * area.height)
}

/// The rectangles of the words `span` overlaps: the reader's word can differ a little from recognition's ("world" of
/// "world,"), and still lands on its box.
public func rects(overlapping span: Span, in words: [CapturedWord]) -> [Bounds] {
    words.filter { $0.start < span.end && $0.end > span.start }.flatMap(\.rects)
}

/// The index of the word with a rectangle at `point` (within `clickSlack` either side), if any.
public func wordContaining(_ point: CGPoint, in words: [CapturedWord]) -> Int? {
    words.firstIndex { word in word.rects.contains { cgRect($0).insetBy(dx: -clickSlack, dy: 0).contains(point) } }
}
