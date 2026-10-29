// probe: measures, app by app, whether Voisynk can highlight each word on the original text.
// See docs/superpowers/specs/2026-10-28-in-place-highlight-probe-design.md.
//   probe words [--delay 3] [--follow 10]      every word's rectangle in the selection, outlined
//   probe ocr [--delay 3] [--rect x,y,w,h]     Vision's box for each word, in the front window or the rect
// Each run writes a report to reports/ in the current directory, after asking whether the outlines were right.
// Exit codes: 0 success; 2 a permission is missing; 1 any other failure.
import AppKit
import VoisynkMacCore

let usage = "Usage: probe words [--delay 3] [--follow 10] | ocr [--delay 3] [--rect x,y,width,height]"

/// The value after `flag`, if it's there.
func option(_ flag: String, in arguments: [String]) -> String? {
    guard let index = arguments.firstIndex(of: flag), index + 1 < arguments.count else { return nil }
    return arguments[index + 1]
}

/// A number of seconds above 0 after `flag`, or `fallback` when the flag is absent.
func seconds(_ flag: String, in arguments: [String], fallback: Double?) throws -> Double? {
    guard arguments.contains(flag) else { return fallback }
    guard let value = option(flag, in: arguments).flatMap(Double.init), value > 0, value.isFinite else {
        throw Failure("\(flag) needs a number of seconds above 0.")
    }
    return value
}

let arguments = Array(CommandLine.arguments.dropFirst())
NSApplication.shared.setActivationPolicy(.accessory)  // no Dock icon, and the app in front keeps the focus
// For every element (set on one element, it covers only that one): a hung app must not block a call for ~6 s.
AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 1.0)
do {
    let delay = try seconds("--delay", in: arguments, fallback: 3) ?? 3
    let file: URL
    switch arguments.first {
    case "words":
        file = try runWords(delay: delay, follow: try seconds("--follow", in: arguments, fallback: nil))
    case "ocr":
        if arguments.contains("--rect"), option("--rect", in: arguments) == nil {
            throw Failure("--rect needs x,y,width,height.")
        }
        file = try await runOCR(delay: delay, rect: try option("--rect", in: arguments).map(parseRect))
    default:
        throw Failure(usage)
    }
    print("Report: \(file.path)")
} catch let failure as Failure {
    FileHandle.standardError.write(Data((failure.error + "\n").utf8))
    exit(failure.exitCode)
} catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(1)
}
