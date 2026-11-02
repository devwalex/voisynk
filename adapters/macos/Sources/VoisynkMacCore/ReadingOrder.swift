import Foundation

/// One piece of recognised text and where it is, in a top-left coordinate space (y grows downwards).
public struct TextBox: Equatable {
    public var text: String
    public var x: Double
    public var y: Double
    public var width: Double
    public var height: Double

    public init(text: String, x: Double, y: Double, width: Double, height: Double) {
        self.text = text
        self.x = x
        self.y = y
        self.width = width
        self.height = height
    }

    var midY: Double { y + height / 2 }
    var bottom: Double { y + height }
}

/// A word of the read text: its start and end in the text (UTF-16 units, as Core's ranges are), and the part of each box
/// it was read from (two parts for a word rejoined across a hyphen at a line end).
public struct OrderedWord: Equatable {
    public var start: Int
    public var end: Int
    public var parts: [BoxPart]
}

/// Part of a box's text: the box's index in the boxes given, and a UTF-16 range of its text.
public struct BoxPart: Equatable {
    public var box: Int
    public var start: Int
    public var end: Int
}

/// The boxes' text in reading order: top to bottom, left to right on each line. Lines of one paragraph are
/// joined with a space (Core treats a line start as a sentence start, so keeping wrapped lines apart would cut
/// sentences), and a word hyphenated at a line end is rejoined. A line that starts a list item ("• ", "- ",
/// "1. ") keeps its own line, so a list reads and shows as a list. A vertical gap larger than 1.2 × the median
/// line height starts a new paragraph, separated by a blank line. With it, each word's place in the text and in its box.
public func readingOrder(_ boxes: [TextBox]) -> (text: String, lines: Int, words: [OrderedWord]) {
    let present = boxes.indices.filter { !boxes[$0].text.trimmingCharacters(in: .whitespaces).isEmpty }
    guard !present.isEmpty else { return ("", 0, []) }

    // Group into lines: a box joins the line whose middle it's level with (within half the smaller height).
    var lines: [[Int]] = []
    for index in present.sorted(by: { boxes[$0].midY < boxes[$1].midY }) {
        let box = boxes[index]
        if let last = lines.last, let reference = last.first.map({ boxes[$0] }),
           abs(box.midY - reference.midY) < min(box.height, reference.height) / 2 {
            lines[lines.count - 1].append(index)
        } else {
            lines.append([index])
        }
    }
    let ordered = lines.map { $0.sorted { boxes[$0].x < boxes[$1].x } }
    let heights = ordered.map { line in line.map { boxes[$0].height }.max() ?? 0 }.sorted()
    let medianHeight = heights[heights.count / 2]

    var text = ""
    var words: [OrderedWord] = []
    var previousBottom: Double?
    for line in ordered {
        let (lineText, lineWords) = joinLine(line, of: boxes)
        let top = line.map { boxes[$0].y }.min() ?? 0
        var rejoined = false
        if let bottom = previousBottom {
            if top - bottom > 1.2 * medianHeight {
                text += "\n\n"
            } else if startsListItem(lineText) {
                text += "\n"
            } else if text.hasSuffix("-"), text.dropLast().last?.isLetter == true, let first = lineText.first, first.isLowercase {
                text.removeLast()  // "exam-" + "ple" → "example"
                rejoined = true
            } else {
                text += " "
            }
        }
        let shift = text.utf16.count
        text += lineText
        var placed = lineWords.map { OrderedWord(start: $0.start + shift, end: $0.end + shift, parts: $0.parts) }
        if rejoined, !placed.isEmpty, !words.isEmpty {
            let rest = placed.removeFirst()
            words[words.count - 1].end = rest.end
            words[words.count - 1].parts += rest.parts
        }
        words += placed
        previousBottom = line.map { boxes[$0].bottom }.max()
    }
    return (text, ordered.count, words)
}

/// A line's boxes, each trimmed, joined with spaces; and its words, placed in that line's text.
private func joinLine(_ line: [Int], of boxes: [TextBox]) -> (String, [OrderedWord]) {
    var text = ""
    var words: [OrderedWord] = []
    for index in line {
        let runs = wordRuns(boxes[index].text)
        guard let lead = runs.first?.start else { continue }
        if !text.isEmpty { text += " " }
        let base = text.utf16.count - lead
        text += boxes[index].text.trimmingCharacters(in: .whitespaces)
        words += runs.map { run in
            OrderedWord(start: base + run.start, end: base + run.end,
                        parts: [BoxPart(box: index, start: run.start, end: run.end)])
        }
    }
    return (text, words)
}

/// The runs of text between spaces (and tabs) in `text`, as UTF-16 ranges.
func wordRuns(_ text: String) -> [(start: Int, end: Int)] {
    var runs: [(start: Int, end: Int)] = []
    var offset = 0
    var start: Int?
    for scalar in text.unicodeScalars {
        if CharacterSet.whitespaces.contains(scalar) {
            if let begun = start { runs.append((begun, offset)) }
            start = nil
        } else if start == nil {
            start = offset
        }
        offset += scalar.utf16.count
    }
    if let begun = start { runs.append((begun, offset)) }
    return runs
}

/// Whether a line starts a list item: a bullet or dash, or a number with "." or ")", then a space.
func startsListItem(_ line: String) -> Bool {
    line.range(of: #"^([•◦▪‣●○■□▸►–*-]|\d{1,3}[.)])\s"#, options: .regularExpression) != nil
}
