import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// `image` as PNG bytes, for handing a screen picture to a child process through a pipe (never a file: the picture
/// holds what's on the screen). Nil if ImageIO can't encode it.
public func pngData(_ image: CGImage) -> Data? {
    let data = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else {
        return nil
    }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else { return nil }
    return data as Data
}

/// The picture in PNG bytes `data`, or nil if they aren't one.
public func image(fromPNG data: Data) -> CGImage? {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil), CGImageSourceGetCount(source) > 0 else {
        return nil
    }
    return CGImageSourceCreateImageAtIndex(source, 0, nil)
}
