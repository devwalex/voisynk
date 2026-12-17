import AppKit
import ApplicationServices
import VoisynkMacCore

// The Accessibility calls the highlight session makes, with their errors.

/// An attribute's value, or the error.
func attribute(_ element: AXUIElement, _ name: String) -> (CFTypeRef?, AXError) {
    var value: CFTypeRef?
    let error = AXUIElementCopyAttributeValue(element, name as CFString, &value)
    return (error == .success ? value : nil, error)
}

/// A parameterized attribute's value, or nil.
func parameterized(_ element: AXUIElement, _ name: String, _ parameter: CFTypeRef) -> CFTypeRef? {
    var value: CFTypeRef?
    let error = AXUIElementCopyParameterizedAttributeValue(element, name as CFString, parameter, &value)
    return error == .success ? value : nil
}

func stringAttribute(_ element: AXUIElement, _ name: String) -> String {
    attribute(element, name).0 as? String ?? ""
}

/// An attribute's value as an element, or nil.
func elementAttribute(_ element: AXUIElement, _ name: String) -> AXUIElement? {
    guard let value = attribute(element, name).0, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}

/// The focused element of an app, or nil.
func focusedElement(of application: AXUIElement) -> AXUIElement? {
    elementAttribute(application, kAXFocusedUIElementAttribute)
}

/// The frame of the window an element is in, in Accessibility's space.
/// The private call window managers use to get an Accessibility window's number: there's no public one.
@_silgen_name("_AXUIElementGetWindow")
private func axWindowNumber(_ element: AXUIElement, _ number: UnsafeMutablePointer<CGWindowID>) -> AXError

/// The window number (`kCGWindowNumber`) of the window holding `element`, or nil: two windows of one app can have the
/// same frame, never the same number.
func windowNumber(of element: AXUIElement) -> UInt32? {
    guard let window = elementAttribute(element, kAXWindowAttribute) else { return nil }
    var number: CGWindowID = 0
    guard axWindowNumber(window, &number) == .success, number != 0 else { return nil }
    return number
}

func windowBounds(of element: AXUIElement) -> Bounds? {
    guard let window = elementAttribute(element, kAXWindowAttribute) else { return nil }
    var position = CGPoint.zero, size = CGSize.zero
    guard let positionValue = attribute(window, kAXPositionAttribute).0,
          let sizeValue = attribute(window, kAXSizeAttribute).0,
          CFGetTypeID(positionValue) == AXValueGetTypeID(), CFGetTypeID(sizeValue) == AXValueGetTypeID(),
          AXValueGetValue(positionValue as! AXValue, .cgPoint, &position),
          AXValueGetValue(sizeValue as! AXValue, .cgSize, &size)
    else { return nil }
    return Bounds(x: position.x, y: position.y, width: size.width, height: size.height)
}

/// An `AXValue` holding a rectangle, as `Bounds`; nil for anything else.
func bounds(from value: CFTypeRef?) -> Bounds? {
    guard let value, CFGetTypeID(value) == AXValueGetTypeID() else { return nil }
    var rect = CGRect.zero
    guard AXValueGetValue(value as! AXValue, .cgRect, &rect) else { return nil }
    return Bounds(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height)
}

/// A range of text as the `AXValue` that plain-range calls take.
func rangeValue(location: Int, length: Int) -> AXValue? {
    var range = CFRange(location: location, length: length)
    return AXValueCreate(.cfRange, &range)
}

/// Whether an element still answers: gone (its window closed, the page went away), not answering (the app hung: a call
/// gives up after the messaging timeout), or alive.
enum Liveness {
    case alive, gone, notAnswering
}

func liveness(_ element: AXUIElement) -> Liveness {
    switch attribute(element, kAXRoleAttribute).1 {
    case .invalidUIElement: .gone
    case .cannotComplete: .notAnswering
    default: .alive
    }
}

/// Every screen's frame in Accessibility's space.
@MainActor
func screenBounds() -> [Bounds] {
    let mainHeight = NSScreen.screens.first?.frame.height ?? 0
    return NSScreen.screens.map { screen in
        Bounds(x: screen.frame.minX, y: mainHeight - screen.frame.maxY, width: screen.frame.width,
               height: screen.frame.height)
    }
}

/// The on-screen windows, front to back.
func onScreenWindows() -> [WindowInfo] {
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
    let windows = list as? [[String: Any]] ?? []
    return windows.compactMap { window in
        guard let pid = window[kCGWindowOwnerPID as String] as? Int32,
              let frame = window[kCGWindowBounds as String] as? NSDictionary,
              let rect = CGRect(dictionaryRepresentation: frame as CFDictionary)
        else { return nil }
        return WindowInfo(pid: pid, bounds: Bounds(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height),
                          layer: window[kCGWindowLayer as String] as? Int ?? 0,
                          alpha: window[kCGWindowAlpha as String] as? Double ?? 1,
                          number: (window[kCGWindowNumber as String] as? NSNumber)?.uint32Value)
    }
}

/// The element and its ancestors, itself first (at most `limit`: a page's tree is deep, but not that deep), up to the
/// top or to `stopAt`, and whether the chain is whole: false when it was cut at `limit`, or an ask for a parent failed
/// (the app didn't answer in time, couldn't complete). Only "no value" or "unsupported" (or no parent) is the top.
func ancestry(_ element: AXUIElement, limit: Int = 80,
              stopAt: AXUIElement? = nil) -> (chain: [AXUIElement], complete: Bool) {
    climb(from: element, limit: limit, stopsAt: { here in stopAt.map { CFEqual(here, $0) } ?? false }) { element in
        let (value, error) = attribute(element, "AXParent")
        switch error {
        case .success:
            guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return .top }
            return .parent(value as! AXUIElement)
        case .noValue, .attributeUnsupported:
            return .top
        default:
            return .noAnswer
        }
    }
}

/// What the app has at `point` (Accessibility's space), or nil when it doesn't say.
func element(at point: CGPoint, in application: AXUIElement) -> AXUIElement? {
    var hit: AXUIElement?
    guard AXUIElementCopyElementAtPosition(application, Float(point.x), Float(point.y), &hit) == .success else { return nil }
    return hit
}

/// The web page `element` belongs to: its nearest web area (a browser tab's page, or a frame in it), or nil outside
/// a web page. Only a web page's tab is checked: some native apps answer "what's here" with a sibling view.
func pageOf(_ element: AXUIElement) -> AXUIElement? {
    let chain = ancestry(element).chain
    let roles = chain.map { stringAttribute($0, "AXRole") }
    let index = pageIndex(roles: roles)
    return roles[index] == "AXWebArea" ? chain[index] : nil
}
