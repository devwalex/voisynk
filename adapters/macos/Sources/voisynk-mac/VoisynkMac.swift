// voisynk-mac: the desktop app's macOS helper. Each command but highlight prints one line of JSON and exits:
//   voisynk-mac selection                          the frontmost app's selected text, and where it is
//   voisynk-mac capture-text --rect x,y,w,h        the text recognised in that part of the screen (on-device)
//   voisynk-mac permissions                        whether Accessibility and Screen Recording are granted
//   voisynk-mac highlight                          one reading's in-place highlighting, lines of JSON both ways until
//                                                  its input closes (Session.swift)
// Exit codes: 0 success; 2 a permission is missing ({"error", "code"}); 1 any other failure ({"error"}).
import AppKit
import ApplicationServices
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
            default:
                throw Failure(
                    "Usage: voisynk-mac selection | capture-text --rect x,y,width,height | permissions | highlight")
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
    // Accessibility saw a selection, so a copy is coming: give a slow app longer to answer.
    let wait = accessible?.0.isEmpty == false ? expectedCopyWait : unexpectedCopyWait
    let copied = copySelection(waitingUpTo: wait)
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

/// How long to wait for the app's copy when Accessibility reported a selection (a copy is expected).
let expectedCopyWait: TimeInterval = 1.5
/// How long to wait when Accessibility saw no selection (the copy may never come).
let unexpectedCopyWait: TimeInterval = 0.5
/// How often to check the clipboard while waiting.
let copyPollInterval: TimeInterval = 0.02

/// Copy the selection with ⌘C and read it, then put the clipboard back exactly as it was. "" when nothing was copied.
func copySelection(waitingUpTo wait: TimeInterval) -> String {
    let pasteboard = NSPasteboard.general
    let saved = snapshot(pasteboard)
    let before = pasteboard.changeCount

    let source = CGEventSource(stateID: .combinedSessionState)
    let keyC: CGKeyCode = 8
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

    restore(saved, to: pasteboard)
    return text ?? ""
}

// MARK: - capture-text

func captureText(in rect: Bounds) async throws -> CaptureResult {
    guard CGPreflightScreenCaptureAccess() else {
        _ = CGRequestScreenCaptureAccess()  // shows macOS's prompt the first time
        throw Failure.screenRecording
    }
    let area = CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height)
    do {
        return try recognizeText(in: try await SCScreenshotManager.captureImage(in: area), area: rect)
    } catch let error as SCStreamError where error.code == .userDeclined {
        throw Failure.screenRecording
    }
}
