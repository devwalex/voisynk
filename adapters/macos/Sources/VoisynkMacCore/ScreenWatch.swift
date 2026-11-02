import CoreGraphics
import Foundation

// Watching a screen pick's box: nothing can follow its words, so any change under it (a scroll, a window moving or
// coming over it) ends the highlight. The box is captured again every half second, small and grey, and compared with
// the first capture.

/// A small greyscale picture: `width` × `height` bytes, row by row from the top.
public struct Greyscale: Equatable, Sendable {
    public var width: Int
    public var height: Int
    public var pixels: [UInt8]

    public init(width: Int, height: Int, pixels: [UInt8]) {
        self.width = width
        self.height = height
        self.pixels = pixels
    }
}

/// How wide the box's pictures are.
public let pictureWidth = 160

/// How far a pixel's grey may move (of 255) before it counts as changed: about a tenth.
let changedLevel = 24

/// The share of the pixels that may change before the box counts as changed: a blinking cursor or a hover stays under
/// it, a scroll of a line or a window over the box goes over it.
let changedShare = 0.01

/// How long the box may go without a capture before the highlight stops.
let unseenLimit: TimeInterval = 2

/// `image` as a greyscale picture of the same size.
public func greyscale(_ image: CGImage) -> Greyscale? {
    let width = image.width, height = image.height
    var pixels = [UInt8](repeating: 0, count: width * height)
    let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
        guard let context = CGContext(
            data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width,
            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
        else { return false }
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        return true
    }
    return drawn ? Greyscale(width: width, height: height, pixels: pixels) : nil
}

/// Whether `picture` differs from `reference`: more than `changedShare` of its pixels moved by more than
/// `changedLevel`, or it's another size.
public func hasChanged(from reference: Greyscale, to picture: Greyscale) -> Bool {
    guard reference.width == picture.width, reference.height == picture.height,
          reference.pixels.count == picture.pixels.count
    else { return true }
    let changed = zip(reference.pixels, picture.pixels).reduce(0) { count, pair in
        abs(Int(pair.0) - Int(pair.1)) > changedLevel ? count + 1 : count
    }
    return Double(changed) > changedShare * Double(reference.pixels.count)
}

/// The box's watch: the first picture is the reference, and each later one is compared with it.
public struct BoxWatch {
    public private(set) var reference: Greyscale?
    /// Since when captures have failed (or none has been taken yet).
    private var unseenSince: Date?

    public init() {}

    /// After a capture at `now` (nil: it failed), why the highlight must stop, or nil.
    public mutating func check(_ picture: Greyscale?, now: Date) -> String? {
        guard let picture else {
            let since = unseenSince ?? now
            unseenSince = since
            return now.timeIntervalSince(since) >= unseenLimit ? "the screen can't be seen" : nil
        }
        unseenSince = nil
        guard let reference else {
            reference = picture
            return nil
        }
        return hasChanged(from: reference, to: picture) ? "what's under the box changed" : nil
    }
}
