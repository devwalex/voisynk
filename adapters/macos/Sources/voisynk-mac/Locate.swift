import AppKit
import ApplicationServices
import VoisynkMacCore

// Finding the copied words in the app's text, once at the start of a session: plain ranges, then text markers by
// index, then static text (experiments/in-place-highlight/FINDINGS.md). The first way that places at least half the
// words is used for the whole reading.

/// The copy's words, found in the app's text one way, ready to be asked for their rectangles.
struct Located {
    var way: String
    /// The focused element: the session watches it to tell when the text is gone, and its window.
    var element: AXUIElement
    var words: [Word]
    /// Each word's range in the app's text (nil: not matched), in the way's own offsets.
    var ranges: [VoisynkMacCore.TextRange?]
    /// The rectangle of a range of the app's text, nil when the app gives none.
    var rectangle: (VoisynkMacCore.TextRange) -> Bounds?

    var unmatched: Int { ranges.filter { $0 == nil }.count }
}

/// One way's result: the words found, or why not.
enum Attempt {
    case found(Located)
    case failed(String)
}

/// How long static text may look through the app's elements.
let staticTextTime: TimeInterval = 1

/// Plain ranges: `AXSelectedTextRange`, the app's text from `AXStringForRange` (or `AXSelectedText` when it's as long
/// as the range), and `AXBoundsForRange` for each range.
func plainRanges(_ element: AXUIElement, text: String) -> Attempt {
    var selection = CFRange()
    guard let value = attribute(element, kAXSelectedTextRangeAttribute).0, CFGetTypeID(value) == AXValueGetTypeID(),
          AXValueGetValue(value as! AXValue, .cfRange, &selection)
    else { return .failed("plain ranges: no selected range") }
    var appText = parameterized(element, kAXStringForRangeParameterizedAttribute, value) as? String ?? ""
    if appText.isEmpty {
        let selected = stringAttribute(element, kAXSelectedTextAttribute)
        if selected.utf16.count == selection.length { appText = selected }
    }
    guard !appText.isEmpty else { return .failed("plain ranges: no text") }
    let start = selection.location
    return .found(Located(
        way: "plain ranges", element: element, words: words(in: text),
        ranges: matchWords(copied: text, app: appText).ranges,
        rectangle: { range in
            rangeValue(location: start + range.start, length: range.length)
                .flatMap { bounds(from: parameterized(element, kAXBoundsForRangeParameterizedAttribute, $0)) }
        }))
}

/// Text markers by index: `AXSelectedTextMarkerRange`, `AXStringForTextMarkerRange`, `AXTextMarkerForIndex` and
/// `AXBoundsForTextMarkerRange`. Each word's range is asked back for its text, and shifted onto its word when it's a
/// little off (Mail); a word it can't be shifted onto is left unmatched.
func textMarkers(_ element: AXUIElement, text: String) -> Attempt {
    guard let value = attribute(element, "AXSelectedTextMarkerRange").0,
          CFGetTypeID(value) == AXTextMarkerRangeGetTypeID()
    else { return .failed("text markers: no selected marker range") }
    let selection = value as! AXTextMarkerRange
    guard let appText = parameterized(element, "AXStringForTextMarkerRange", selection) as? String, !appText.isEmpty
    else { return .failed("text markers: no text") }
    guard let startIndex = (parameterized(element, "AXIndexForTextMarker", AXTextMarkerRangeCopyStartMarker(selection))
        as? NSNumber)?.intValue
    else { return .failed("text markers: no index") }
    func marker(_ offset: Int) -> AXTextMarker? {
        guard let value = parameterized(element, "AXTextMarkerForIndex", NSNumber(value: startIndex + offset)),
              CFGetTypeID(value) == AXTextMarkerGetTypeID()
        else { return nil }
        return (value as! AXTextMarker)
    }
    func markerRange(_ range: VoisynkMacCore.TextRange) -> AXTextMarkerRange? {
        guard let from = marker(range.start), let to = marker(range.start + range.length) else { return nil }
        return AXTextMarkerRangeCreate(kCFAllocatorDefault, from, to)
    }
    guard marker(0) != nil else { return .failed("text markers: no marker for an index") }
    let copiedWords = words(in: text)
    let ranges = zip(copiedWords, matchWords(copied: text, app: appText).ranges).map { word, range in
        range.flatMap { range in
            shiftedRange(range, word: word.text, textAt: { markerRange($0).flatMap {
                parameterized(element, "AXStringForTextMarkerRange", $0) as? String
            } })
        }
    }
    return .found(Located(
        way: "text markers", element: element, words: copiedWords, ranges: ranges,
        rectangle: { range in
            markerRange(range).flatMap { bounds(from: parameterized(element, "AXBoundsForTextMarkerRange", $0)) }
        }))
}

/// Static text: the `AXStaticText` elements under the nearest element holding both ends of the selection (or under
/// the focused element when the app has no text markers), their values joined, the copy found in them, and
/// `AXBoundsForRange` on each word's part of each static text it's in. It looks for up to `staticTextTime`.
func staticText(_ element: AXUIElement, text: String) -> Attempt {
    var root = element
    var first: AXUIElement?
    if let value = attribute(element, "AXSelectedTextMarkerRange").0,
       CFGetTypeID(value) == AXTextMarkerRangeGetTypeID() {
        let selection = value as! AXTextMarkerRange
        func holder(of marker: AXTextMarker) -> AXUIElement? {
            guard let value = parameterized(element, "AXUIElementForTextMarker", marker),
                  CFGetTypeID(value) == AXUIElementGetTypeID()
            else { return nil }
            return (value as! AXUIElement)
        }
        first = holder(of: AXTextMarkerRangeCopyStartMarker(selection))
        if let first, let last = holder(of: AXTextMarkerRangeCopyEndMarker(selection)),
           let common = commonAncestor(ancestors(of: first), ancestors(of: last), same: { CFEqual($0, $1) }) {
            root = common
        }
    }
    let deadline = Date(timeIntervalSinceNow: staticTextTime)
    let found = collectStaticTexts(
        from: root, children: { attribute($0, kAXChildrenAttribute).0 as? [AXUIElement] ?? [] },
        text: { element in
            guard stringAttribute(element, kAXRoleAttribute) == kAXStaticTextRole else { return nil }
            return stringAttribute(element, kAXValueAttribute)
        },
        timeUp: { Date() >= deadline })
    guard !found.texts.isEmpty else { return .failed("static text: none") }
    let lengths = found.texts.map(\.text.utf16.count)
    let joined = Array(found.texts.map(\.text).joined().utf16)
    var hint = 0
    if let first, let index = found.texts.firstIndex(where: { CFEqual($0.element, first) }) {
        hint = lengths[..<index].reduce(0, +)
    }
    guard let place = findSelection(text, in: String(decoding: joined, as: UTF16.self), near: hint) else {
        return .failed(found.stopped ? "static text: the selection isn't in the first second's elements"
                                     : "static text: the selection isn't in the text")
    }
    let appText = String(decoding: joined[place.start..<(place.start + place.length)], as: UTF16.self)
    let ranges = matchWords(copied: text, app: appText).ranges.map { range in
        range.map { VoisynkMacCore.TextRange(start: place.start + $0.start, length: $0.length) }
    }
    let elements = found.texts.map(\.element)
    return .found(Located(
        way: "static text", element: element, words: words(in: text), ranges: ranges,
        rectangle: { range in
            // A word can run across an inline element's edge: one rectangle over its parts.
            let rects = pieces(of: range, lengths: lengths).compactMap { piece in
                rangeValue(location: piece.range.start, length: piece.range.length).flatMap {
                    bounds(from: parameterized(elements[piece.index], kAXBoundsForRangeParameterizedAttribute, $0))
                }
            }
            guard let firstRect = rects.first else { return nil }
            let whole = rects.dropFirst().reduce(cgRect(firstRect)) { $0.union(cgRect($1)) }
            return Bounds(x: whole.minX, y: whole.minY, width: whole.width, height: whole.height)
        }))
}

/// An element and its parents, up to the top.
func ancestors(of element: AXUIElement) -> [AXUIElement] {
    var chain = [element]
    while chain.count < 500, let parent = elementAttribute(chain[chain.count - 1], kAXParentAttribute) {
        chain.append(parent)
    }
    return chain
}

/// The three ways in order: the first that places at least half the words with a rectangle above 0×0, or why none
/// did. Each way's rectangles are asked for once.
func findWords(_ element: AXUIElement, text: String) -> Attempt {
    var reasons: [String] = []
    for way in [plainRanges, textMarkers, staticText] {
        switch way(element, text) {
        case let .found(located):
            let rects = located.ranges.map { $0.flatMap(located.rectangle) }
            if placesWords(rects, rangeTextMismatches: 0) { return .found(located) }
            let why = rects.contains { $0 != nil } ? "fewer than half the words placed (0×0 or none)" : "no rectangles"
            reasons.append("\(located.way): \(why)")
        case let .failed(reason):
            reasons.append(reason)
        }
    }
    return .failed(reasons.joined(separator: "; "))
}

/// A Chromium switch the session set on the app, to put back when it ends.
struct Switch {
    var name: String
    var was: Bool
}

/// The switches that make Chromium build its Accessibility tree: Electron's first (no side effects), then Chrome's.
let switches = ["AXManualAccessibility", "AXEnhancedUserInterface"]

/// How long to wait for the app to build its tree after a switch.
let switchWait: TimeInterval = 3

/// Find the words in the front app's focused element, setting a Chromium switch when no way places them (or when the
/// app reports no focused element: an Electron app may have none until its tree is built), asked again every 0.25 s
/// for up to 3 s. A switch that doesn't help is set back at once; the one that helps is returned, to be set back when
/// the session ends. The reason for not placing them says what each switch did.
@MainActor
func locate(_ application: AXUIElement, text: String) -> (Attempt, Switch?) {
    func attempt() -> Attempt {
        guard let element = focusedElement(of: application) else {
            return .failed("the app reports no focused element")
        }
        return findWords(element, text: text)
    }
    var first = attempt()
    if case .failed = first, focusedElement(of: application) == nil {
        Thread.sleep(forTimeInterval: 0.3)  // five apps in the probe needed a second ask
        first = attempt()
    }
    guard case let .failed(reason) = first else { return (first, nil) }
    var tried: [String] = []
    for name in switches {
        let was = attribute(application, name).0 as? Bool ?? false
        guard AXUIElementSetAttributeValue(application, name as CFString, kCFBooleanTrue) == .success else {
            tried.append("\(name) refused")
            continue
        }
        let deadline = Date(timeIntervalSinceNow: switchWait)
        repeat {
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.25))
            if case let .found(located) = attempt() { return (.found(located), Switch(name: name, was: was)) }
        } while Date() < deadline
        AXUIElementSetAttributeValue(application, name as CFString, was ? kCFBooleanTrue : kCFBooleanFalse)
        tried.append("\(name) didn't help")
    }
    return (.failed(([reason] + tried).joined(separator: "; ")), nil)
}

/// Put a switch back as it was.
func setBack(_ change: Switch, on application: AXUIElement) {
    AXUIElementSetAttributeValue(application, change.name as CFString, change.was ? kCFBooleanTrue : kCFBooleanFalse)
}

/// Take the app's selection away (collapsed to its start), so its colour doesn't mix with the spoken word's: through
/// the selected range (AppKit), else the selected text markers (WebKit, Chromium). Asked back, so an app that says yes
/// but keeps the selection isn't counted. Whether the selection is gone.
func deselect(_ element: AXUIElement) -> Bool {
    var selection = CFRange()
    if let value = attribute(element, kAXSelectedTextRangeAttribute).0, CFGetTypeID(value) == AXValueGetTypeID(),
       AXValueGetValue(value as! AXValue, .cfRange, &selection), selection.length > 0,
       let collapsed = rangeValue(location: selection.location, length: 0),
       AXUIElementSetAttributeValue(element, kAXSelectedTextRangeAttribute as CFString, collapsed) == .success,
       let after = attribute(element, kAXSelectedTextRangeAttribute).0, CFGetTypeID(after) == AXValueGetTypeID(),
       AXValueGetValue(after as! AXValue, .cfRange, &selection), selection.length == 0 {
        return true
    }
    guard let value = attribute(element, "AXSelectedTextMarkerRange").0,
          CFGetTypeID(value) == AXTextMarkerRangeGetTypeID()
    else { return false }
    let start = AXTextMarkerRangeCopyStartMarker(value as! AXTextMarkerRange)
    let collapsed = AXTextMarkerRangeCreate(kCFAllocatorDefault, start, start)
    guard AXUIElementSetAttributeValue(element, "AXSelectedTextMarkerRange" as CFString, collapsed) == .success
    else { return false }
    guard let after = attribute(element, "AXSelectedTextMarkerRange").0,
          CFGetTypeID(after) == AXTextMarkerRangeGetTypeID()
    else { return true }  // no selection at all
    let text = parameterized(element, "AXStringForTextMarkerRange", after) as? String ?? ""
    return text.isEmpty
}
