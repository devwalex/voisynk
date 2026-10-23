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

/// The boxes' text in reading order: top to bottom, left to right on each line. Lines of one paragraph are
/// joined with a space (Core treats a line start as a sentence start, so keeping wrapped lines apart would cut
/// sentences), and a word hyphenated at a line end is rejoined. A line that starts a list item ("• ", "- ",
/// "1. ") keeps its own line, so a list reads and shows as a list. A vertical gap larger than 1.2 × the median
/// line height starts a new paragraph, separated by a blank line.
public func readingOrder(_ boxes: [TextBox]) -> (text: String, lines: Int) {
    let present = boxes.filter { !$0.text.trimmingCharacters(in: .whitespaces).isEmpty }
    guard !present.isEmpty else { return ("", 0) }

    // Group into lines: a box joins the line whose middle it's level with (within half the smaller height).
    var lines: [[TextBox]] = []
    for box in present.sorted(by: { $0.midY < $1.midY }) {
        if let last = lines.last, let reference = last.first,
           abs(box.midY - reference.midY) < min(box.height, reference.height) / 2 {
            lines[lines.count - 1].append(box)
        } else {
            lines.append([box])
        }
    }
    let ordered = lines.map { $0.sorted { $0.x < $1.x } }
    let heights = ordered.map { line in line.map(\.height).max() ?? 0 }.sorted()
    let medianHeight = heights[heights.count / 2]

    var text = ""
    var previousBottom: Double?
    for line in ordered {
        let lineText = line.map { $0.text.trimmingCharacters(in: .whitespaces) }.joined(separator: " ")
        let top = line.map(\.y).min() ?? 0
        if let bottom = previousBottom {
            if top - bottom > 1.2 * medianHeight {
                text += "\n\n" + lineText
            } else if startsListItem(lineText) {
                text += "\n" + lineText
            } else if text.hasSuffix("-"), text.dropLast().last?.isLetter == true, let first = lineText.first, first.isLowercase {
                text.removeLast()  // "exam-" + "ple" → "example"
                text += lineText
            } else {
                text += " " + lineText
            }
        } else {
            text = lineText
        }
        previousBottom = line.map(\.bottom).max()
    }
    return (text, ordered.count)
}

/// Whether a line starts a list item: a bullet or dash, or a number with "." or ")", then a space.
func startsListItem(_ line: String) -> Bool {
    line.range(of: #"^([•◦▪‣●○■□▸►–*-]|\d{1,3}[.)])\s"#, options: .regularExpression) != nil
}
