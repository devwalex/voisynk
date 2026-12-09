import CoreGraphics
import CoreText
import Foundation

/// The sentence check-recognition has Vision read: black on white, drawn here so the check needs no screen capture.
public let sampleSentence = "The quick brown fox jumps over the lazy dog"

/// `sampleSentence` in 48 pt system font, black on white, 1200×160 px, drawn with CoreGraphics and CoreText (no window).
public func sampleTextImage() -> CGImage {
    let width = 1200, height = 160
    let context = CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    let font = CTFontCreateUIFontForLanguage(.system, 48, nil)!
    let attributes: [CFString: Any] = [
        kCTFontAttributeName: font,
        kCTForegroundColorAttributeName: CGColor(red: 0, green: 0, blue: 0, alpha: 1),
    ]
    let line = CTLineCreateWithAttributedString(NSAttributedString(string: sampleSentence, attributes: attributes as [NSAttributedString.Key: Any]))
    context.textPosition = CGPoint(x: 40, y: 55)
    CTLineDraw(line, context)
    return context.makeImage()!
}
