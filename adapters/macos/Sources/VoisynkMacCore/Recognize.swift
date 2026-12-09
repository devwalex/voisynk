import CoreGraphics
import Vision

/// The text Vision recognises in `image` (on-device; accurate with language correction unless told otherwise), in reading order, and each
/// word's place in it and on the screen: `image` is a capture of `area` (screen points; by default the unit square, so
/// rectangles are the image's own top-left fractions).
public func recognizeText(
    in image: CGImage, area: Bounds = Bounds(x: 0, y: 0, width: 1, height: 1),
    level: VNRequestTextRecognitionLevel = .accurate, correction: Bool = true
) throws -> CaptureResult {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = level
    request.usesLanguageCorrection = correction
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])

    let candidates = (request.results ?? []).compactMap { observation -> (VNRecognizedText, CGRect)? in
        observation.topCandidates(1).first.map { ($0, observation.boundingBox) }
    }
    // Vision's boxes are normalised with a bottom-left origin; flip them to top-left.
    let boxes = candidates.map { candidate, box in
        TextBox(text: candidate.string, x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height)
    }
    let ordered = readingOrder(boxes)
    let words = ordered.words.compactMap { word -> CapturedWord? in
        let rects = word.parts.compactMap { part -> Bounds? in
            let candidate = candidates[part.box].0
            let string = candidate.string
            let range = String.Index(utf16Offset: part.start, in: string)..<String.Index(utf16Offset: part.end, in: string)
            guard let box = try? candidate.boundingBox(for: range)?.boundingBox else { return nil }
            return screenRect(box, in: area)
        }
        // A word Vision gives no rectangle for is left out: it just isn't highlighted.
        return rects.isEmpty ? nil : CapturedWord(start: word.start, end: word.end, rects: rects)
    }
    return CaptureResult(text: ordered.text, lines: ordered.lines, words: words)
}
