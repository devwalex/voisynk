import Foundation

/// capture-text's progress, for stderr: sizes and seconds only, never the text (the app adds the last lines to the log
/// when it stops a helper that didn't answer, so the log says which step it waited on).
public enum CaptureProgress {
    public static func taking(width: Double, height: Double) -> String {
        "capture-text: taking the picture (\(Int(width.rounded()))×\(Int(height.rounded())) pt)"
    }

    public static func took(seconds: Double, pixelsWide: Int, pixelsHigh: Int) -> String {
        "capture-text: took the picture in \(twoDecimals(seconds)) s (\(pixelsWide)×\(pixelsHigh) px)"
    }

    public static func recognising(mode: String) -> String {
        "capture-text: recognising the text (\(mode))"
    }

    public static func fallingBack(after seconds: Int) -> String {
        "capture-text: accurate didn't finish in \(seconds) s, trying fast"
    }

    /// `reason` is one of capture-text's own short phrases (how the child ended), never anything it read.
    public static func accurateFailed(reason: String) -> String {
        "capture-text: accurate failed (\(reason)), trying fast"
    }

    public static func recognised(lines: Int, seconds: Double, mode: String) -> String {
        "capture-text: recognised \(lines) \(lines == 1 ? "line" : "lines") in \(twoDecimals(seconds)) s (\(mode))"
    }

    private static func twoDecimals(_ seconds: Double) -> String {
        String(format: "%.2f", seconds)
    }
}
