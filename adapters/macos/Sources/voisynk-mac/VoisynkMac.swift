// voisynk-mac: the desktop app's macOS helper. Each command but highlight prints one line of JSON and exits:
//   voisynk-mac selection                          the frontmost app's selected text, and where it is
//   voisynk-mac capture-text --rect x,y,w,h        the text recognised in that part of the screen (on-device)
//   voisynk-mac permissions                        whether Accessibility and Screen Recording are granted
//   voisynk-mac highlight                          one reading's in-place highlighting, lines of JSON both ways until
//                                                  its input closes (Session.swift)
//   voisynk-mac run-disclaimed <program> [args…]   becomes <program>, without Voisynk's permissions (the app starts
//                                                  the engine's Python and uv this way)
// Exit codes: 0 success; 2 a permission is missing ({"error", "code"}); 1 any other failure ({"error"}).
import AppKit
import ApplicationServices
import Carbon.HIToolbox
import ScreenCaptureKit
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
                guard args.count == 3, args[1] == "--rect" else {
                    throw Failure("Usage: voisynk-mac capture-text --rect x,y,width,height")
                }
                print(json(try await captureText(in: parseRect(args[2]))))
            case "permissions":
                print(json(PermissionsResult(
                    accessibility: AXIsProcessTrusted(), screenRecording: CGPreflightScreenCaptureAccess())))
            case "highlight":
                try runHighlight()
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
                    "Usage: voisynk-mac selection | capture-text --rect x,y,width,height | permissions | highlight"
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

func captureText(in rect: Bounds) async throws -> CaptureResult {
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
        let image = try await SCScreenshotManager.captureImage(in: area)
        say(CaptureProgress.took(
            seconds: Date().timeIntervalSince(pictureStarted), pixelsWide: image.width, pixelsHigh: image.height))
        say(CaptureProgress.recognising)
        let recognitionStarted = Date()
        let result = try recognizeText(in: image, area: rect)
        say(CaptureProgress.recognised(lines: result.lines, seconds: Date().timeIntervalSince(recognitionStarted)))
        return result
    } catch let error as SCStreamError where error.code == .userDeclined {
        throw Failure.screenRecording
    }
}
