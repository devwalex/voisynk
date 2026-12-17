// voisynk-mac: the desktop app's macOS helper. Each command but highlight and check-recognition prints one line of JSON
// and exits:
//   voisynk-mac selection                          the frontmost app's selected text, and where it is
//   voisynk-mac capture-text --rect x,y,w,h [--fast]
//                                                  the text recognised in that part of the screen (on-device); with
//                                                  --fast, the fast pass only (the app asks for it when a pick's wait
//                                                  for warm-recognition ran out)
//   voisynk-mac recognize --rect x,y,w,h [--fast]  the text recognised in the PNG picture on stdin, of that part of the
//                                                  screen: capture-text's accurate pass, run as a child it can kill
//   voisynk-mac check-recognition [--mode <name>]  how long each of Apple's recognisers takes to read a sample
//                                                  sentence, as plain lines (for finding why recognition sticks); each
//                                                  mode runs in a child of its own, which --mode is
//   voisynk-mac warm-recognition                   readies the accurate pass by running it on a sample sentence, and
//                                                  says how long that took (the app runs it at launch)
//   voisynk-mac permissions                        whether Accessibility and Screen Recording are granted
//   voisynk-mac highlight                          one reading's in-place highlighting, lines of JSON both ways until
//                                                  its input closes (Session.swift)
//   voisynk-mac wake-browsers                      asks each Chromium browser that comes to the front for its focused
//                                                  element, so it builds the Accessibility tree before the first
//                                                  reading; one line of JSON each; runs until its input closes
//   voisynk-mac run-disclaimed <program> [args…]   becomes <program>, without Voisynk's permissions (the app starts
//                                                  the engine's Python and uv this way)
// Exit codes: 0 success; 2 a permission is missing ({"error", "code"}); 1 any other failure ({"error"}).
import AppKit
import ApplicationServices
import Carbon.HIToolbox
import ScreenCaptureKit
import Vision
import VisionKit
import VoisynkMacCore

@main
struct VoisynkMac {
    static func main() async {
        let args = Array(CommandLine.arguments.dropFirst())
        do {
            switch args.first {
            case "selection":
                print(json(try selection()))
            case "capture-text":
                guard (3...4).contains(args.count), args[1] == "--rect", args.count == 3 || args[3] == "--fast" else {
                    throw Failure("Usage: voisynk-mac capture-text --rect x,y,width,height [--fast]")
                }
                print(json(try await captureText(in: parseRect(args[2]), fast: args.count == 4)))
            case "recognize":
                guard (3...4).contains(args.count), args[1] == "--rect", args.count == 3 || args[3] == "--fast" else {
                    throw Failure("Usage: voisynk-mac recognize --rect x,y,width,height [--fast] < picture.png")
                }
                print(json(try recognize(in: parseRect(args[2]), fast: args.count == 4)))
            case "check-recognition":
                if args.count == 3, args[1] == "--mode" {
                    await checkRecognition(mode: args[2])
                } else {
                    guard args.count == 1 else {
                        throw Failure("Usage: voisynk-mac check-recognition [--mode <name>]")
                    }
                    checkRecognition()
                }
            case "warm-recognition":
                guard args.count == 1 else {
                    throw Failure("Usage: voisynk-mac warm-recognition")
                }
                print(json(try warmRecognition()))
            case "permissions":
                print(json(PermissionsResult(
                    accessibility: AXIsProcessTrusted(), screenRecording: CGPreflightScreenCaptureAccess())))
            case "highlight":
                try runHighlight()
            case "wake-browsers":
                try runWakeBrowsers()
            case "run-disclaimed":
                do {
                    try runDisclaimed(Array(args.dropFirst()))
                } catch let failure as Failure {
                    // Not JSON on stdout: that's the program's own output (the engine's log), which the app reads.
                    FileHandle.standardError.write(Data("voisynk-mac: \(failure.error)\n".utf8))
                    exit(127)
                }
            default:
                throw Failure(
                    "Usage: voisynk-mac selection | capture-text --rect x,y,width,height [--fast]"
                    + " | recognize --rect x,y,width,height [--fast] | check-recognition [--mode <name>] | warm-recognition"
                    + " | permissions | highlight | wake-browsers"
                    + " | run-disclaimed /path/to/program [arguments…]")
            }
        } catch let failure as Failure {
            print(json(failure))
            exit(failure.exitCode)
        } catch {
            print(json(Failure(error.localizedDescription)))
            exit(1)
        }
    }
}

// MARK: - selection

/// The selected text, from the app's own copy (⌘C, clipboard restored): it keeps the line breaks between
/// paragraphs and list items, which some apps' Accessibility text runs together ("perception.The three steps").
/// Accessibility gives where the selection is, and the text when copying gives nothing.
func selection() throws -> SelectionResult {
    guard AXIsProcessTrusted() else { throw Failure.accessibility }
    let app = NSWorkspace.shared.frontmostApplication
    let name = app?.localizedName ?? ""
    let accessible = app.flatMap { selectedText(pid: $0.processIdentifier) }
    let bounds = accessible?.0.isEmpty == false ? accessible?.1 : nil
    let selected = accessible?.0
    let copied = shouldCopy(app: app?.bundleIdentifier, selected: selected)
        ? copySelection(waitingUpTo: copyWait(selected: selected)) : ""
    if !copied.isEmpty {
        return SelectionResult(text: copied, bounds: bounds, app: name, pid: app?.processIdentifier, method: "copy")
    }
    return SelectionResult(text: accessible?.0 ?? "", bounds: bounds, app: name, pid: app?.processIdentifier,
                           method: "accessibility")
}

/// The focused element's selected text and its bounds, through the Accessibility interface.
func selectedText(pid: pid_t) -> (String, Bounds?)? {
    let application = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(application, 1.0)  // a hung app must not block the helper for ~6 s
    var focused: CFTypeRef?
    guard AXUIElementCopyAttributeValue(application, kAXFocusedUIElementAttribute as CFString, &focused) == .success,
          let element = focused, CFGetTypeID(element) == AXUIElementGetTypeID()
    else { return nil }
    let focusedElement = element as! AXUIElement
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(focusedElement, kAXSelectedTextAttribute as CFString, &value) == .success,
          let text = value as? String
    else { return nil }

    var bounds: Bounds?
    var range: CFTypeRef?
    if AXUIElementCopyAttributeValue(focusedElement, kAXSelectedTextRangeAttribute as CFString, &range) == .success,
       let range {
        var rectValue: CFTypeRef?
        if AXUIElementCopyParameterizedAttributeValue(
            focusedElement, kAXBoundsForRangeParameterizedAttribute as CFString, range, &rectValue) == .success,
           let rectValue, CFGetTypeID(rectValue) == AXValueGetTypeID() {
            var rect = CGRect.zero
            if AXValueGetValue(rectValue as! AXValue, .cgRect, &rect), rect.width > 0, rect.height > 0 {
                bounds = Bounds(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height)
            }
        }
    }
    return (text, bounds)
}

/// How often to check the clipboard while waiting.
let copyPollInterval: TimeInterval = 0.02

/// Copy the selection with ⌘C and read it, then put the clipboard back as it was (`putBack`). "" when nothing was
/// copied.
func copySelection(waitingUpTo wait: TimeInterval) -> String {
    let pasteboard = NSPasteboard.general
    let saved = snapshot(pasteboard)
    let before = pasteboard.changeCount

    let source = CGEventSource(stateID: .combinedSessionState)
    let keyC = CGKeyCode(copyKey(typing: keysTypedWithCommand()))
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: source, virtualKey: keyC, keyDown: down)
        event?.flags = .maskCommand
        event?.post(tap: .cghidEventTap)
    }
    let deadline = Date().addingTimeInterval(wait)
    while pasteboard.changeCount == before, Date() < deadline {
        Thread.sleep(forTimeInterval: copyPollInterval)
    }
    guard pasteboard.changeCount != before else { return "" }
    // The app may clear the clipboard before it writes to it, so keep trying until the text is there.
    var text = pasteboard.string(forType: .string)
    while text == nil, Date() < deadline {
        Thread.sleep(forTimeInterval: copyPollInterval)
        text = pasteboard.string(forType: .string)
    }

    restore(putBack(saved), to: pasteboard)
    return text ?? ""
}

/// What each key of the current keyboard layout types with ⌘ held; empty when the layout can't be read.
func keysTypedWithCommand() -> [UInt16: String] {
    guard let source = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(),
          let property = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData)
    else { return [:] }
    let layoutData = Unmanaged<CFData>.fromOpaque(property).takeUnretainedValue() as Data
    let commandHeld = UInt32((cmdKey >> 8) & 0xFF)
    var typed: [UInt16: String] = [:]
    layoutData.withUnsafeBytes { bytes in
        guard let layout = bytes.bindMemory(to: UCKeyboardLayout.self).baseAddress else { return }
        for code in UInt16(0)..<128 {
            var deadKeys: UInt32 = 0
            var characters = [UniChar](repeating: 0, count: 4)
            var length = 0
            let status = UCKeyTranslate(
                layout, code, UInt16(kUCKeyActionDown), commandHeld, UInt32(LMGetKbdType()),
                OptionBits(kUCKeyTranslateNoDeadKeysMask), &deadKeys, characters.count, &length, &characters)
            if status == noErr, length > 0 { typed[code] = String(utf16CodeUnits: characters, count: length) }
        }
    }
    return typed
}

// MARK: - capture-text

/// One progress line on stderr; stdout stays only the JSON answer.
func say(_ line: String) {
    FileHandle.standardError.write(Data((line + "\n").utf8))
}

/// One recognition attempt with a time budget: the result, or nil if Vision hadn't answered in `budget` seconds. Says
/// the step and its time on stderr (never the text).
func recognise(
    _ image: CGImage, in rect: Bounds, level: VNRequestTextRecognitionLevel, correction: Bool, budget: TimeInterval
) throws -> CaptureResult? {
    let mode = level == .fast ? "fast" : "accurate"
    say(CaptureProgress.recognising(mode: mode))
    let started = Date()
    guard let outcome = within(budget, { try recognizeText(in: image, area: rect, level: level, correction: correction) })
    else { return nil }
    let result = try outcome.get()
    say(CaptureProgress.recognised(lines: result.lines, seconds: Date().timeIntervalSince(started), mode: mode))
    return result
}

/// The accurate pass's budget: then the child is killed and the fast pass gets `fastBudget`. Both end inside the app's
/// 15 s limit, so the helper can say what stuck.
let accurateBudget: TimeInterval = 5
let fastBudget: TimeInterval = 8

/// The picture of `area` without Voisynk's own windows (the app's Settings, setup and panel, and this helper's picker)
/// or the pointer: what's under them is pictured instead, so a pick reads the page even with Settings in front of it.
/// A reading's highlight is drawn by another helper process and isn't left out: it's ended before the picker opens.
func captureWithoutVoisynk(_ area: CGRect) async throws -> CGImage {
    let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    guard let display = content.displays.first(where: { $0.frame.contains(CGPoint(x: area.midX, y: area.midY)) }) else {
        throw Failure("The picked area isn't on a display")
    }
    let scale = CGDisplayCopyDisplayMode(display.displayID).map { Double($0.pixelWidth) / Double($0.width) } ?? 1
    guard let geometry = captureGeometry(box: area, display: display.frame, scale: scale) else {
        throw Failure("The picked area isn't on a display")
    }
    let voisynk: Set<pid_t> = [getpid(), getppid()]
    let ours = content.windows.filter { window in window.owningApplication.map { voisynk.contains($0.processID) } ?? false }
    let configuration = SCStreamConfiguration()
    configuration.sourceRect = geometry.sourceRect
    configuration.width = geometry.width
    configuration.height = geometry.height
    configuration.showsCursor = false
    let filter = SCContentFilter(display: display, excludingWindows: ours)
    return try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration)
}

func captureText(in rect: Bounds, fast: Bool) async throws -> CaptureResult {
    guard CGPreflightScreenCaptureAccess() else {
        _ = CGRequestScreenCaptureAccess()  // shows macOS's prompt the first time
        throw Failure.screenRecording
    }
    let area = CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height)
    do {
        // Each step says so on stderr (sizes and seconds only): if the app has to stop this helper, its log shows which
        // step it was waiting on.
        say(CaptureProgress.taking(width: rect.width, height: rect.height))
        let pictureStarted = Date()
        let image = try await captureWithoutVoisynk(area)
        say(CaptureProgress.took(
            seconds: Date().timeIntervalSince(pictureStarted), pixelsWide: image.width, pixelsHigh: image.height))
        // Asked for (the accurate pass wasn't ready after the pick's wait for the warm-up), so it isn't a fallback.
        if fast { return try recogniseFast(image, in: rect, afterAccurate: false) }
        // On macOS 27 the accurate pass has been seen never to return, and a stuck one holds up every later request in
        // the same process, the fast one too. So it runs in a child that is killed after `accurateBudget`, and the fast
        // pass then runs here, with Vision untouched.
        switch accurateInChild(image, in: rect) {
        case .answered(let result):
            return result
        case .timedOut:
            say(CaptureProgress.fallingBack(after: Int(accurateBudget)))
        case .failed(let reason):
            say(CaptureProgress.accurateFailed(reason: reason))
        }
        var result = try recogniseFast(image, in: rect, afterAccurate: true)
        result.fellBack = true
        return result
    } catch let error as SCStreamError where error.code == .userDeclined {
        throw Failure.screenRecording
    }
}

/// The fast pass without language correction, here, within `fastBudget`. `afterAccurate`: the accurate pass was tried
/// first, which the failure then says.
func recogniseFast(_ image: CGImage, in rect: Bounds, afterAccurate: Bool) throws -> CaptureResult {
    guard let fast = try recognise(image, in: rect, level: .fast, correction: false, budget: fastBudget) else {
        throw Failure(afterAccurate
            ? "Text recognition didn't finish: accurate in \(Int(accurateBudget)) s, fast in \(Int(fastBudget)) s"
            : "Text recognition didn't finish: fast in \(Int(fastBudget)) s")
    }
    return fast
}

/// How the accurate pass in a child ended. A failure's reason is one of the short phrases here, never what it read.
enum ChildOutcome {
    case answered(CaptureResult)
    case timedOut
    case failed(String)
}

/// The accurate pass, with language correction, in `voisynk-mac recognize`: the picture goes to it as PNG on its stdin
/// (no file: it holds what's on the screen), and its answer is read from its stdout.
func accurateInChild(_ image: CGImage, in rect: Bounds) -> ChildOutcome {
    guard let png = pngData(image) else { return .failed("the picture couldn't be passed on") }
    guard let executable = ownExecutable() else { return .failed("the helper couldn't find itself") }
    say(CaptureProgress.recognising(mode: "accurate"))
    let started = Date()
    let arguments = ["recognize", "--rect", "\(rect.x),\(rect.y),\(rect.width),\(rect.height)"]
    let answer: (status: Int32, stdout: Data)?
    do {
        answer = try runChild(executable, arguments, input: png, within: accurateBudget)
    } catch {
        return .failed("it couldn't start")
    }
    guard let answer else { return .timedOut }
    guard answer.status == 0 else { return .failed("it ended with status \(answer.status)") }
    guard let result = try? JSONDecoder().decode(CaptureResult.self, from: answer.stdout) else {
        return .failed("its answer couldn't be read")
    }
    say(CaptureProgress.recognised(lines: result.lines, seconds: Date().timeIntervalSince(started), mode: "accurate"))
    return .answered(result)
}

/// recognize: the picture on stdin (PNG), recognised here, with no budget: capture-text, which started this child,
/// kills it if it sticks.
func recognize(in rect: Bounds, fast: Bool) throws -> CaptureResult {
    guard let picture = image(fromPNG: FileHandle.standardInput.readDataToEndOfFile()) else {
        throw Failure("The picture on stdin couldn't be read.")
    }
    return fast
        ? try recognizeText(in: picture, area: rect, level: .fast, correction: false)
        : try recognizeText(in: picture, area: rect)
}

// MARK: - warm-recognition

/// warm-recognition: the accurate pass with correction (a pick's mode) on the sample sentence, here, with no budget.
/// The first time on a Mac, macOS prepares the accurate model, and that seems to progress only while a process keeps
/// waiting; once ready, it stays ready for every process. So the app runs this at launch and lets it take its time
/// (it kills it after 10 minutes), and a pick waits for it. Needs no Screen Recording. The recognised text is
/// dropped: only the time is printed.
func warmRecognition() throws -> WarmResult {
    let started = Date()
    _ = try recognizeText(in: sampleTextImage())
    // To the hundredth: the log shows a tenth at most.
    return WarmResult(seconds: (Date().timeIntervalSince(started) * 100).rounded() / 100)
}

// MARK: - check-recognition

/// check-recognition's modes, in the order it tries them: Vision's request in its fast and accurate levels, the
/// newer Swift Vision request, and VisionKit's Live Text, to learn which of them answers on a Mac where one sticks. The
/// accurate ones, known to stick on macOS 27, come last.
let recognitionModes = [
    "fast", "fast + correction", "RecognizeTextRequest", "Live Text", "accurate", "accurate + correction",
]
let checkBudget: TimeInterval = 20

/// check-recognition: each mode reads a sentence drawn here, in a child of its own (a stuck one can't hold up the
/// next), and the timings go to stdout, so a tester can show which mode sticks on their Mac. Needs no Screen
/// Recording. The sample sentence is the only text printed.
func checkRecognition() {
    print("macOS \(ProcessInfo.processInfo.operatingSystemVersionString)")
    guard let executable = ownExecutable() else {
        print("failed: the helper couldn't find itself")
        return
    }
    for mode in recognitionModes {
        let answer: (status: Int32, stdout: Data)?
        do {
            answer = try runChild(executable, ["check-recognition", "--mode", mode], input: Data(), within: checkBudget)
        } catch {
            print("\(mode): failed: couldn't start (\(error.localizedDescription))")
            continue
        }
        guard let answer else {
            print("\(mode): didn't finish in \(Int(checkBudget)) s")
            continue
        }
        let line = String(decoding: answer.stdout, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        if answer.status == 0, !line.isEmpty {
            print("\(mode): \(line)")
        } else {
            print("\(mode): failed: ended with status \(answer.status)\(line.isEmpty ? "" : ": \(line)")")
        }
    }
}

/// check-recognition --mode: one mode, here, on the sample sentence: "0.21 s, read "…"" or "failed: <error>". It's a
/// child of check-recognition, which kills it if it sticks, so it can simply wait.
func checkRecognition(mode: String) async {
    let image = sampleTextImage()
    let started = Date()
    do {
        let text: String
        switch mode {
        case "fast": text = try recognizeText(in: image, level: .fast, correction: false).text
        case "fast + correction": text = try recognizeText(in: image, level: .fast, correction: true).text
        case "RecognizeTextRequest": text = try await recognizeWithSwiftVision(image)
        case "Live Text": text = try await recognizeWithLiveText(image)
        case "accurate": text = try recognizeText(in: image, level: .accurate, correction: false).text
        case "accurate + correction": text = try recognizeText(in: image, level: .accurate, correction: true).text
        default: throw Failure("no mode \(mode); the modes: \(recognitionModes.joined(separator: ", "))")
        }
        let seconds = String(format: "%.2f", Date().timeIntervalSince(started))
        let oneLine = text.split(whereSeparator: \.isNewline).joined(separator: " ")
        print("\(seconds) s, read \"\(oneLine)\"")
    } catch let failure as Failure {
        print("failed: \(failure.error)")
    } catch {
        print("failed: \(error.localizedDescription)")
    }
}

/// The Vision framework's Swift request (macOS 15), at its accurate level: the top candidate of each observation.
func recognizeWithSwiftVision(_ image: CGImage) async throws -> String {
    var request = RecognizeTextRequest()
    request.recognitionLevel = .accurate
    let observations = try await request.perform(on: image)
    return observations.compactMap { $0.topCandidates(1).first?.string }.joined(separator: " ")
}

/// VisionKit's Live Text, the recogniser behind selecting text in pictures: its transcript.
func recognizeWithLiveText(_ image: CGImage) async throws -> String {
    guard ImageAnalyzer.isSupported else { throw Failure("Live Text isn't supported on this Mac") }
    let analysis = try await ImageAnalyzer().analyze(image, orientation: .up, configuration: .init([.text]))
    return analysis.transcript
}
