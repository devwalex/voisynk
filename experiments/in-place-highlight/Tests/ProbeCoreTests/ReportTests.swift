import Foundation
import VoisynkMacCore
import XCTest
@testable import ProbeCore

final class ReportTests: XCTestCase {
    func testFileNameHasTheAppTheKindAndTheTime() {
        let date = Date(timeIntervalSince1970: 1_793_196_306)  // 2026-10-28 14:05:06 UTC
        let utc = TimeZone(identifier: "UTC")!
        XCTAssertEqual(reportFileName(app: "Google Chrome", kind: "words", date: date, timeZone: utc),
                       "google-chrome-words-2026-10-28-140506.json")
        XCTAssertEqual(reportFileName(app: "Visual Studio Code", kind: "follow", date: date, timeZone: utc),
                       "visual-studio-code-follow-2026-10-28-140506.json")
        XCTAssertEqual(reportFileName(app: "", kind: "ocr", date: date, timeZone: utc),
                       "app-ocr-2026-10-28-140506.json")
    }

    func testTheReportRoundTripsAndLeavesOutWhatIsMissing() throws {
        var way = WayReport(name: "plain ranges", result: "works")
        way.textMatch = TextMatch(kind: "exact")
        way.words = [WordEntry(text: "Hi", copiedRange: VoisynkMacCore.TextRange(start: 0, length: 2),
                               appRange: VoisynkMacCore.TextRange(start: 10, length: 2), rect: Bounds(x: 1, y: 2, width: 3, height: 4))]
        let report = ProbeReport(
            kind: "words", date: "2026-10-28 14:05:06",
            app: AppInfo(name: "TextEdit", bundleID: "com.apple.TextEdit", version: "1.20", role: "AXTextArea", subrole: ""),
            switchUsed: "none", text: "Hi", ways: [way])

        let data = try reportJSON(report)
        XCTAssertEqual(try JSONDecoder().decode(ProbeReport.self, from: data), report)
        let json = String(decoding: data, as: UTF8.self)
        XCTAssertFalse(json.contains("\"answer\""))  // not answered yet
        XCTAssertFalse(json.contains("\"offset\""))  // an exact match has no difference
        XCTAssertTrue(json.contains("\"switchUsed\" : \"none\""))
    }
}
