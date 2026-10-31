import AppKit
import VoisynkMacCore

// A copy of the helper's ⌘C copy (adapters/macos/Sources/voisynk-mac/VoisynkMac.swift), so the probe reads the
// selection exactly as the app does.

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
