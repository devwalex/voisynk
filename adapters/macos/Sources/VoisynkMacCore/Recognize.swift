import CoreGraphics
import Vision

/// The text Vision recognises in `image` (on-device, accurate, with language correction), in reading order.
public func recognizeText(in image: CGImage) throws -> CaptureResult {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])

    // Vision's boxes are normalised with a bottom-left origin; flip them to top-left.
    let boxes = (request.results ?? []).compactMap { observation -> TextBox? in
        guard let candidate = observation.topCandidates(1).first else { return nil }
        let box = observation.boundingBox
        return TextBox(text: candidate.string, x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height)
    }
    let ordered = readingOrder(boxes)
    return CaptureResult(text: ordered.text, lines: ordered.lines, words: [])
}
