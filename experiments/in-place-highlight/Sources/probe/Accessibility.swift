import AppKit
import ApplicationServices
import ProbeCore
import VoisynkMacCore

// MARK: - Calls

/// An attribute's value, or the error.
func attribute(_ element: AXUIElement, _ name: String) -> (CFTypeRef?, AXError) {
    var value: CFTypeRef?
    let error = AXUIElementCopyAttributeValue(element, name as CFString, &value)
    return (error == .success ? value : nil, error)
}

/// A parameterized attribute's value, or the error.
func parameterized(_ element: AXUIElement, _ name: String, _ parameter: CFTypeRef) -> (CFTypeRef?, AXError) {
    var value: CFTypeRef?
    let error = AXUIElementCopyParameterizedAttributeValue(element, name as CFString, parameter, &value)
    return (error == .success ? value : nil, error)
}

func stringAttribute(_ element: AXUIElement, _ name: String) -> String {
    attribute(element, name).0 as? String ?? ""
}

/// The focused element of an app, or nil.
func focusedElement(of application: AXUIElement) -> AXUIElement? {
    guard let value = attribute(application, kAXFocusedUIElementAttribute).0,
          CFGetTypeID(value) == AXUIElementGetTypeID()
    else { return nil }
    return (value as! AXUIElement)
}

/// The frame of the window an element is in, in Accessibility's space.
func windowBounds(of element: AXUIElement) -> Bounds? {
    windowFrame(attribute(element, kAXWindowAttribute).0)
}

/// The frame of an app's focused window, in Accessibility's space.
func focusedWindowBounds(of application: AXUIElement) -> Bounds? {
    windowFrame(attribute(application, kAXFocusedWindowAttribute).0)
}

/// A window element's frame, from its position and size.
func windowFrame(_ value: CFTypeRef?) -> Bounds? {
    guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    let window = value as! AXUIElement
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

/// "not supported" for the errors that mean the app doesn't offer this, "fails" for the rest.
func result(for error: AXError) -> String {
    switch error {
    case .attributeUnsupported, .parameterizedAttributeUnsupported, .noValue, .actionUnsupported: "not supported"
    default: "fails"
    }
}

/// An Accessibility error's name, for the report.
func name(_ error: AXError) -> String {
    switch error {
    case .success: "success"
    case .failure: "failure"
    case .illegalArgument: "illegalArgument"
    case .invalidUIElement: "invalidUIElement"
    case .invalidUIElementObserver: "invalidUIElementObserver"
    case .cannotComplete: "cannotComplete"
    case .attributeUnsupported: "attributeUnsupported"
    case .actionUnsupported: "actionUnsupported"
    case .notificationUnsupported: "notificationUnsupported"
    case .notImplemented: "notImplemented"
    case .notificationAlreadyRegistered: "notificationAlreadyRegistered"
    case .notificationNotRegistered: "notificationNotRegistered"
    case .apiDisabled: "apiDisabled"
    case .noValue: "noValue"
    case .parameterizedAttributeUnsupported: "parameterizedAttributeUnsupported"
    case .notEnoughPrecision: "notEnoughPrecision"
    @unknown default: "AXError \(error.rawValue)"
    }
}

/// Milliseconds since `start`.
func milliseconds(since start: UInt64) -> Double {
    Double(DispatchTime.now().uptimeNanoseconds - start) / 1_000_000
}

// MARK: - Ways

/// One way of asking for positions, set up for the current selection.
struct Located {
    var report: WayReport
    /// Asks again for every word's rectangle (nil for a word that didn't match), for `--follow`.
    var rectangles: () -> [Bounds?]
    /// Whether this way got the app's text for the selection.
    var hasText: Bool

    /// Whether this way put the words in place: real rectangles, on their own text.
    var placesWords: Bool {
        VoisynkMacCore.placesWords(report.words.map(\.rect), rangeTextMismatches: report.rangeTextMismatches)
    }
}

/// Fill in a way's words, text match, checks and timing from each word's rectangle.
func finish(_ report: inout WayReport, words: [Word], match: TextMatch, ranges: [VoisynkMacCore.TextRange?], rects: [Bounds?],
            times: [Double], screens: [Bounds], window: Bounds?) {
    report.textMatch = match
    report.unmatchedWords = ranges.filter { $0 == nil }.count
    report.words = zip(words, zip(ranges, rects)).map {
        WordEntry(text: $0.text, copiedRange: $0.range, appRange: $1.0, rect: $1.1)
    }
    report.checks = checkRects(rects, screens: screens, window: window)
    report.timing = timingFigures(milliseconds: times)
}

/// Plain ranges: `AXSelectedTextRange`, `AXStringForRange` and `AXBoundsForRange`.
func plainRanges(_ element: AXUIElement, text: String, screens: [Bounds], window: Bounds?) -> Located {
    var report = WayReport(name: "plain ranges", result: "works")
    let (rangeValue, rangeError) = attribute(element, kAXSelectedTextRangeAttribute)
    var selection = CFRange()
    guard let rangeValue, CFGetTypeID(rangeValue) == AXValueGetTypeID(),
          AXValueGetValue(rangeValue as! AXValue, .cfRange, &selection)
    else {
        report.result = result(for: rangeError)
        report.error = "AXSelectedTextRange: \(name(rangeError))"
        return Located(report: report, rectangles: { [] }, hasText: false)
    }
    let (stringValue, stringError) = parameterized(element, kAXStringForRangeParameterizedAttribute, rangeValue)
    var appText = stringValue as? String ?? ""
    report.textFrom = "AXStringForRange"
    if appText.isEmpty {
        // The selected text instead, but only when it's as long as the range, so the range's offsets fit it.
        let selected = stringAttribute(element, kAXSelectedTextAttribute)
        if selected.utf16.count == selection.length {
            appText = selected
            report.textFrom = "AXSelectedText"
        }
    }
    guard !appText.isEmpty else {
        report.result = result(for: stringError)
        report.error = "AXStringForRange: \(stringError == .success ? "no text" : name(stringError))"
        report.textFrom = nil
        return Located(report: report, rectangles: { [] }, hasText: false)
    }

    let words = VoisynkMacCore.words(in: text)
    let (match, ranges) = matchWords(copied: text, app: appText)
    let absolute = ranges.map { range in
        range.map { CFRange(location: selection.location + $0.start, length: $0.length) }
    }
    // Ask each range back for its text: a range on the wrong characters still gets a believable rectangle.
    if report.textFrom == "AXStringForRange" {
        report.rangeTextMismatches = zip(words, absolute).filter { word, range in
            guard var range, let parameter = AXValueCreate(.cfRange, &range) else { return false }
            let back = parameterized(element, kAXStringForRangeParameterizedAttribute, parameter).0 as? String
            return back.map { !sameText($0, word.text) } ?? false  // a range the app can't be asked about isn't counted
        }.count
    }
    var lastError = AXError.success
    func ask() -> ([Bounds?], [Double]) {
        var rects: [Bounds?] = [], times: [Double] = []
        for range in absolute {
            guard var range, let parameter = AXValueCreate(.cfRange, &range) else {
                rects.append(nil)
                continue
            }
            let start = DispatchTime.now().uptimeNanoseconds
            let (value, error) = parameterized(element, kAXBoundsForRangeParameterizedAttribute, parameter)
            times.append(milliseconds(since: start))
            if error != .success { lastError = error }
            rects.append(bounds(from: value))
        }
        return (rects, times)
    }
    let (rects, times) = ask()
    finish(&report, words: words, match: match, ranges: ranges, rects: rects, times: times, screens: screens,
           window: window)
    if !rects.contains(where: { $0 != nil }) {
        report.result = lastError == .success ? "fails" : result(for: lastError)
        report.error = !absolute.contains(where: { $0 != nil }) ? "no word matched the app's text"
            : "AXBoundsForRange: \(lastError == .success ? "no rectangles" : name(lastError))"
    }
    return Located(report: report, rectangles: { ask().0 }, hasText: true)
}

/// Text markers: `AXSelectedTextMarkerRange`, `AXStringForTextMarkerRange` and `AXBoundsForTextMarkerRange`. Each
/// word's marker range comes from `AXTextMarkerForIndex`, or else from walking the markers one character at a time;
/// with `walk`, always from walking ("text markers, walked"), to compare where the index puts ranges on other text.
func textMarkers(_ element: AXUIElement, text: String, screens: [Bounds], window: Bounds?,
                 walk: Bool = false) -> Located {
    var report = WayReport(name: walk ? "text markers, walked" : "text markers", result: "works")
    let (selectionValue, selectionError) = attribute(element, "AXSelectedTextMarkerRange")
    guard let selectionValue, CFGetTypeID(selectionValue) == AXTextMarkerRangeGetTypeID() else {
        report.result = result(for: selectionError)
        report.error = "AXSelectedTextMarkerRange: \(name(selectionError))"
        return Located(report: report, rectangles: { [] }, hasText: false)
    }
    let selection = selectionValue as! AXTextMarkerRange
    let (stringValue, stringError) = parameterized(element, "AXStringForTextMarkerRange", selection)
    guard let appText = stringValue as? String, !appText.isEmpty else {
        report.result = result(for: stringError)
        report.error = "AXStringForTextMarkerRange: \(stringError == .success ? "no text" : name(stringError))"
        return Located(report: report, rectangles: { [] }, hasText: false)
    }
    report.textFrom = "AXStringForTextMarkerRange"

    let words = VoisynkMacCore.words(in: text)
    let (match, ranges) = matchWords(copied: text, app: appText)
    let start = AXTextMarkerRangeCopyStartMarker(selection)

    // A marker for each offset in the app's text: by index where the app supports it, else by walking.
    var marker: (Int) -> AXTextMarker?
    let startIndex = (parameterized(element, "AXIndexForTextMarker", start).0 as? NSNumber)?.intValue
    let byIndex: (Int) -> AXTextMarker? = { offset in
        guard let startIndex,
              let value = parameterized(element, "AXTextMarkerForIndex", NSNumber(value: startIndex + offset)).0,
              CFGetTypeID(value) == AXTextMarkerGetTypeID()
        else { return nil }
        return (value as! AXTextMarker)
    }
    if !walk, byIndex(0) != nil {
        report.wordRanges = "AXTextMarkerForIndex"
        marker = byIndex
    } else {
        report.wordRanges = "walked"
        let walkStart = DispatchTime.now().uptimeNanoseconds
        var walked: [AXTextMarker] = [start]
        for _ in 0..<appText.utf16.count {
            guard let value = parameterized(element, "AXNextTextMarkerForTextMarker", walked[walked.count - 1]).0,
                  CFGetTypeID(value) == AXTextMarkerGetTypeID()
            else { break }
            walked.append(value as! AXTextMarker)
        }
        report.setupMs = milliseconds(since: walkStart)
        marker = { $0 < walked.count ? walked[$0] : nil }
    }

    var lastError = AXError.success
    var made: [AXTextMarkerRange?] = []  // each word's marker range, made once and asked again by --follow
    var times: [Double] = []
    for range in ranges {
        let begin = DispatchTime.now().uptimeNanoseconds
        guard let range, let from = marker(range.start), let to = marker(range.start + range.length) else {
            made.append(nil)
            continue
        }
        made.append(AXTextMarkerRangeCreate(kCFAllocatorDefault, from, to))
        times.append(milliseconds(since: begin))  // completed below with the rectangle's call
    }
    // Ask each range back for its text: a walk that drifts, or an index counted differently, puts a range on other
    // characters, which still get a believable rectangle.
    report.rangeTextMismatches = zip(words, made).filter { word, range in
        guard let range else { return false }
        let back = parameterized(element, "AXStringForTextMarkerRange", range).0 as? String
        return back.map { !sameText($0, word.text) } ?? false  // a range the app can't be asked about isn't counted
    }.count
    func ask(timing: Bool) -> [Bounds?] {
        var rects: [Bounds?] = []
        var index = 0
        for range in made {
            guard let range else {
                rects.append(nil)
                continue
            }
            let begin = DispatchTime.now().uptimeNanoseconds
            let (value, error) = parameterized(element, "AXBoundsForTextMarkerRange", range)
            if timing { times[index] += milliseconds(since: begin) }
            index += 1
            if error != .success { lastError = error }
            rects.append(bounds(from: value))
        }
        return rects
    }
    let rects = ask(timing: true)
    finish(&report, words: words, match: match, ranges: ranges, rects: rects, times: times, screens: screens,
           window: window)
    if !rects.contains(where: { $0 != nil }) {
        report.result = lastError == .success ? "fails" : result(for: lastError)
        report.error = !ranges.contains(where: { $0 != nil }) ? "no word matched the app's text"
            : !made.contains(where: { $0 != nil }) ? "no marker range could be made"
            : "AXBoundsForTextMarkerRange: \(lastError == .success ? "no rectangles" : name(lastError))"
    }
    return Located(report: report, rectangles: { ask(timing: false) }, hasText: true)
}

/// An element and its parents, up to the top.
func ancestors(of element: AXUIElement) -> [AXUIElement] {
    var chain = [element]
    while chain.count < 500, let parent = attribute(chain[chain.count - 1], kAXParentAttribute).0,
          CFGetTypeID(parent) == AXUIElementGetTypeID() {
        chain.append(parent as! AXUIElement)
    }
    return chain
}

/// How many elements `staticText` looks at before it stops: a long page has thousands, each a call or two.
let staticTextLimit = 5000

/// Static text: the `AXStaticText` elements inside the focused element, their values joined in order, and
/// `AXBoundsForRange` on each word's part of each one. Chromium's page gives no usable ranges of its own.
func staticText(_ element: AXUIElement, text: String, screens: [Bounds], window: Bounds?) -> Located {
    var report = WayReport(name: "static text", result: "works")
    let collectStart = DispatchTime.now().uptimeNanoseconds
    // Look only under the nearest element holding both ends of the selection, when the app says where they are: a
    // long page or conversation has far more static texts than the limit.
    var root = element, rootName = "the focused element"
    var first: AXUIElement?
    if let selection = attribute(element, "AXSelectedTextMarkerRange").0,
       CFGetTypeID(selection) == AXTextMarkerRangeGetTypeID() {
        let range = selection as! AXTextMarkerRange
        func holder(of marker: AXTextMarker) -> AXUIElement? {
            guard let value = parameterized(element, "AXUIElementForTextMarker", marker).0,
                  CFGetTypeID(value) == AXUIElementGetTypeID()
            else { return nil }
            return (value as! AXUIElement)
        }
        first = holder(of: AXTextMarkerRangeCopyStartMarker(range))
        if let first, let last = holder(of: AXTextMarkerRangeCopyEndMarker(range)),
           let common = commonAncestor(ancestors(of: first), ancestors(of: last), same: { CFEqual($0, $1) }) {
            root = common
            rootName = "the selection's common ancestor"
        }
    }
    var texts: [(element: AXUIElement, value: String)] = []
    var visited = 0
    func collect(_ node: AXUIElement) {
        guard visited < staticTextLimit else { return }
        visited += 1
        if stringAttribute(node, kAXRoleAttribute) == kAXStaticTextRole {
            texts.append((node, stringAttribute(node, kAXValueAttribute)))
            return
        }
        (attribute(node, kAXChildrenAttribute).0 as? [AXUIElement])?.forEach(collect)
    }
    collect(root)
    report.setupMs = milliseconds(since: collectStart)
    report.wordRanges = "AXStaticText, \(texts.count) in \(visited) elements under \(rootName)"
        + (visited == staticTextLimit ? ", stopped at the limit" : "")
    guard !texts.isEmpty else {
        report.result = "not supported"
        report.error = "no AXStaticText inside \(rootName)"
        return Located(report: report, rectangles: { [] }, hasText: false)
    }

    let lengths = texts.map(\.value.utf16.count)
    let joined = Array(texts.map(\.value).joined().utf16)
    // Look first from the static text holding the selection's start, when the app says which one that is.
    var hint = 0
    if let first, let index = texts.firstIndex(where: { CFEqual($0.element, first) }) {
        hint = lengths[..<index].reduce(0, +)
    }
    guard let found = findSelection(text, in: String(decoding: joined, as: UTF16.self), near: hint) else {
        report.result = "fails"
        report.error = "the selection isn't in the static text"
        return Located(report: report, rectangles: { [] }, hasText: false)
    }
    report.textFrom = "AXStaticText values"
    let appText = String(decoding: joined[found.start..<(found.start + found.length)], as: UTF16.self)

    let words = VoisynkMacCore.words(in: text)
    let (match, ranges) = matchWords(copied: text, app: appText)
    // Each word's parts, one for each static text it's in (a word can run across an inline element's edge).
    let parts = ranges.map { range in
        range.map { pieces(of: VoisynkMacCore.TextRange(start: found.start + $0.start, length: $0.length), lengths: lengths) }
    }
    func parameter(_ range: VoisynkMacCore.TextRange) -> AXValue? {
        var range = CFRange(location: range.start, length: range.length)
        return AXValueCreate(.cfRange, &range)
    }
    // Ask each word's parts back for their text, as the other ways do.
    report.rangeTextMismatches = zip(words, parts).filter { word, parts in
        guard let parts else { return false }
        var back = ""
        for part in parts {
            guard let value = parameter(part.range),
                  let piece = parameterized(texts[part.index].element, kAXStringForRangeParameterizedAttribute,
                                            value).0 as? String
            else { return false }  // a range the app can't be asked about isn't counted
            back += piece
        }
        return !sameText(back, word.text)
    }.count
    var lastError = AXError.success
    func ask() -> ([Bounds?], [Double]) {
        var rects: [Bounds?] = [], times: [Double] = []
        for parts in parts {
            guard let parts else {
                rects.append(nil)
                continue
            }
            let start = DispatchTime.now().uptimeNanoseconds
            var whole: CGRect?
            for part in parts {
                guard let value = parameter(part.range) else { continue }
                let (rect, error) = parameterized(texts[part.index].element, kAXBoundsForRangeParameterizedAttribute,
                                                  value)
                if error != .success { lastError = error }
                guard let rect = bounds(from: rect) else { continue }
                let next = CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height)
                whole = whole.map { $0.union(next) } ?? next
            }
            times.append(milliseconds(since: start))
            rects.append(whole.map { Bounds(x: $0.minX, y: $0.minY, width: $0.width, height: $0.height) })
        }
        return (rects, times)
    }
    let (rects, times) = ask()
    finish(&report, words: words, match: match, ranges: ranges, rects: rects, times: times, screens: screens,
           window: window)
    if !rects.contains(where: { $0 != nil }) {
        report.result = lastError == .success ? "fails" : result(for: lastError)
        report.error = !ranges.contains(where: { $0 != nil }) ? "no word matched the app's text"
            : "AXBoundsForRange: \(lastError == .success ? "no rectangles" : name(lastError))"
    }
    return Located(report: report, rectangles: { ask().0 }, hasText: true)
}
