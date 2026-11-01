import AppKit
import ApplicationServices
import VoisynkMacCore

// Taking the app's selection away once the words are placed, so its colour doesn't mix with the spoken word's.
// Chrome and VS Code accept a new selection through Accessibility and ignore it, so when that doesn't take, the session
// does what the user would: ← in editable text, else a click at the selection's start.

/// How long an app gets to show a new selection before it's asked back.
let selectionWait: TimeInterval = 0.15

/// Roles a click must not land in: it would do more than move the selection.
let controlRoles: Set<String> = [
    "AXLink", "AXButton", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXMenuButton", "AXMenuItem",
    "AXDisclosureTriangle", "AXTab", "AXSlider", "AXIncrementor", "AXComboBox", "AXTextField",
]

/// The ← key's virtual key code.
let leftArrowKey: CGKeyCode = 123

/// How long to wait for the app to be in front again: Voisynk hands it back when its panel took it.
let frontWait: TimeInterval = 0.5

/// Whether app `pid` is in front, or comes to the front within `seconds`.
@MainActor
func inFront(_ pid: pid_t, within seconds: TimeInterval) -> Bool {
    let deadline = Date(timeIntervalSinceNow: seconds)
    while NSWorkspace.shared.frontmostApplication?.processIdentifier != pid {
        guard Date() < deadline else { return false }
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.02))  // the front app is updated on the run loop
    }
    return true
}

/// Take the selection away: through Accessibility (collapsed to its start), else ← when the focused element is
/// editable, else a click at `start` (the first word's left edge) when `reaches` says it lands on the app's window and
/// it isn't on a link or another control. Each is asked back. Says how it went, for the log.
@MainActor
func deselect(_ application: AXUIElement, pid: pid_t, element: AXUIElement, start: CGPoint?,
              reaches: (CGPoint) -> Bool) -> String {
    guard hasSelection(element) else { return "none to remove" }
    collapse(element)
    guard stillSelected(application, element) else { return "removed" }
    guard inFront(pid, within: frontWait) else {
        return "kept (the app ignored Accessibility, and it's no longer in front)"
    }
    if isEditable(element) {
        press(leftArrowKey)
        return stillSelected(application, element) ? "kept (the app ignored Accessibility and ←)" : "removed with ←"
    }
    guard let start else { return "kept (the app ignored Accessibility, and the first word has no position)" }
    guard reaches(start) else { return "kept (the app ignored Accessibility, and the selection's start is covered)" }
    if let role = control(application, at: start) {
        return "kept (the app ignored Accessibility, and the selection starts in a \(role))"
    }
    click(at: start)
    return stillSelected(application, element) ? "kept (the app ignored Accessibility and a click)"
                                               : "removed with a click"
}

/// Whether the element has text selected.
func hasSelection(_ element: AXUIElement) -> Bool {
    if let value = attribute(element, "AXSelectedTextMarkerRange").0,
       CFGetTypeID(value) == AXTextMarkerRangeGetTypeID() {
        return !(parameterized(element, "AXStringForTextMarkerRange", value) as? String ?? "").isEmpty
    }
    var range = CFRange()
    if let value = attribute(element, kAXSelectedTextRangeAttribute).0, CFGetTypeID(value) == AXValueGetTypeID(),
       AXValueGetValue(value as! AXValue, .cfRange, &range) {
        return range.length > 0
    }
    return !stringAttribute(element, kAXSelectedTextAttribute).isEmpty
}

/// After `selectionWait`, whether the app (its focused element now, which a click can move) still has a selection.
func stillSelected(_ application: AXUIElement, _ element: AXUIElement) -> Bool {
    Thread.sleep(forTimeInterval: selectionWait)
    return hasSelection(focusedElement(of: application) ?? element)
}

/// Collapse the selection to its start through Accessibility: the selected range (AppKit), else the selected text
/// markers (WebKit).
func collapse(_ element: AXUIElement) {
    var selection = CFRange()
    if let value = attribute(element, kAXSelectedTextRangeAttribute).0, CFGetTypeID(value) == AXValueGetTypeID(),
       AXValueGetValue(value as! AXValue, .cfRange, &selection),
       let collapsed = rangeValue(location: selection.location, length: 0),
       AXUIElementSetAttributeValue(element, kAXSelectedTextRangeAttribute as CFString, collapsed) == .success {
        return
    }
    guard let value = attribute(element, "AXSelectedTextMarkerRange").0,
          CFGetTypeID(value) == AXTextMarkerRangeGetTypeID()
    else { return }
    let start = AXTextMarkerRangeCopyStartMarker(value as! AXTextMarkerRange)
    let collapsed = AXTextMarkerRangeCreate(kCFAllocatorDefault, start, start)
    AXUIElementSetAttributeValue(element, "AXSelectedTextMarkerRange" as CFString, collapsed)
}

/// Text the user can type into: a text area or field, or inside editable web content.
func isEditable(_ element: AXUIElement) -> Bool {
    let role = stringAttribute(element, kAXRoleAttribute)
    return role == kAXTextAreaRole || role == kAXTextFieldRole || elementAttribute(element, "AXEditableAncestor") != nil
}

/// The control at `point` (itself, or one of its nearest parents), or "unknown element" when nothing answers there.
func control(_ application: AXUIElement, at point: CGPoint) -> String? {
    var hit: AXUIElement?
    guard AXUIElementCopyElementAtPosition(application, Float(point.x), Float(point.y), &hit) == .success, let hit
    else { return "unknown element" }
    var element: AXUIElement? = hit
    for _ in 0..<8 {
        guard let current = element else { break }
        let role = stringAttribute(current, kAXRoleAttribute)
        if controlRoles.contains(role) { return role.replacingOccurrences(of: "AX", with: "").lowercased() }
        element = elementAttribute(current, kAXParentAttribute)
    }
    return nil
}

/// Press a key with no modifiers, whatever the user is still holding.
func press(_ key: CGKeyCode) {
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: down)
        event?.flags = []
        event?.post(tap: .cghidEventTap)
    }
}

/// Click at `point` with no modifiers, then put the pointer back.
func click(at point: CGPoint) {
    let pointer = CGEvent(source: nil)?.location
    for type in [CGEventType.leftMouseDown, .leftMouseUp] {
        let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: .left)
        event?.flags = []
        event?.post(tap: .cghidEventTap)
    }
    Thread.sleep(forTimeInterval: 0.05)
    if let pointer { CGWarpMouseCursorPosition(pointer) }
}
