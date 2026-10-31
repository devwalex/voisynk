import AppKit
import ApplicationServices
import ProbeCore
import ScreenCaptureKit
import Vision
import VoisynkMacCore

/// `probe ocr`: Vision's box for each word in `rect`, or in the front app's focused window when there's no `rect`.
@MainActor
func runOCR(delay: Double, rect: Bounds?) async throws -> URL {
    guard CGPreflightScreenCaptureAccess() else {
        _ = CGRequestScreenCaptureAccess()  // shows macOS's prompt the first time
        throw Failure.terminalScreenRecording
    }
    if rect == nil, !AXIsProcessTrusted() { throw Failure.terminalAccessibility }
    print("Switch to the app to read. Capturing in \(String(format: "%g", delay)) s…")
    pump(delay)

    guard let app = NSWorkspace.shared.frontmostApplication else { throw Failure("No app is in front.") }
    let date = Date()
    let application = AXUIElementCreateApplication(app.processIdentifier)
    let element = focusedElement(of: application)
    let window = focusedWindowBounds(of: application)
    guard let wanted = rect ?? window else {
        throw Failure("\(app.localizedName ?? "The app in front") reports no window: use --rect.")
    }
    guard let area = visiblePart(of: wanted, screens: screenBounds()) else {
        throw Failure("That area isn't on a screen.")
    }

    let image: CGImage
    do {
        image = try await SCScreenshotManager.captureImage(
            in: CGRect(x: area.x, y: area.y, width: area.width, height: area.height))
    } catch let error as SCStreamError where error.code == .userDeclined {
        throw Failure.terminalScreenRecording
    }

    var way = WayReport(name: "ocr", result: "works")
    let recognizeStart = DispatchTime.now().uptimeNanoseconds
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
    way.setupMs = milliseconds(since: recognizeStart)

    // Each line's words, with their boxes; the report's text is the lines joined with "\n".
    var text = ""
    var entries: [WordEntry] = []
    var times: [Double] = []
    for observation in request.results ?? [] {
        guard let candidate = observation.topCandidates(1).first else { continue }
        if !text.isEmpty { text += "\n" }
        let base = text.utf16.count
        let line = candidate.string
        for word in VoisynkMacCore.words(in: line) {
            let utf16 = line.utf16
            let lower = utf16.index(utf16.startIndex, offsetBy: word.range.start)
            let upper = utf16.index(lower, offsetBy: word.range.length)
            let start = DispatchTime.now().uptimeNanoseconds
            let box = try? candidate.boundingBox(for: lower..<upper)?.boundingBox
            times.append(milliseconds(since: start))
            // Vision's boxes are normalised with a bottom-left origin; turn them into screen points.
            let rect = box.map {
                Bounds(x: area.x + $0.minX * area.width, y: area.y + (1 - $0.maxY) * area.height,
                       width: $0.width * area.width, height: $0.height * area.height)
            }
            let range = VoisynkMacCore.TextRange(start: base + word.range.start, length: word.range.length)
            entries.append(WordEntry(text: word.text, copiedRange: range, appRange: nil, rect: rect))
        }
        text += line
    }
    way.words = entries
    // Against the window only when it's what was captured.
    way.checks = checkRects(entries.map(\.rect), screens: screenBounds(), window: rect == nil ? window : nil)
    way.timing = timingFigures(milliseconds: times)
    if !entries.contains(where: { $0.rect != nil }) {
        way.result = "fails"
        way.error = entries.isEmpty ? "no text found" : "no word boxes"
    }

    let report = ProbeReport(kind: "ocr", date: reportDate(date), app: appInfo(app, element: element),
                             switchUsed: "none", text: text, ways: [way])
    printSummary(way)
    let overlay = Overlay()
    overlay.show(outlines([(way.name, entries.map(\.rect))]))
    pump(5)
    overlay.close()
    pump(0.05)
    return try save(report, date: date, appName: app.localizedName ?? "")
}
