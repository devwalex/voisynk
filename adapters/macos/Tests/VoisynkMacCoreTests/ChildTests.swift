import Foundation
import XCTest
@testable import VoisynkMacCore

final class ChildTests: XCTestCase {
    func testCatEchoesItsInputBack() throws {
        // More than a pipe holds (64 KB), so neither side can stall on a full pipe.
        let input = Data((0..<300_000).map { UInt8($0 % 251) })
        let answer = try XCTUnwrap(try runChild(URL(fileURLWithPath: "/bin/cat"), [], input: input, within: 5))
        XCTAssertEqual(answer.status, 0)
        XCTAssertEqual(answer.stdout, input)
    }

    func testANonZeroExitGivesThatStatus() throws {
        let answer = try XCTUnwrap(
            try runChild(URL(fileURLWithPath: "/bin/sh"), ["-c", "echo hi; exit 3"], input: Data(), within: 5))
        XCTAssertEqual(answer.status, 3)
        XCTAssertEqual(String(decoding: answer.stdout, as: UTF8.self), "hi\n")
    }

    func testAChildThatIgnoresItsInputStillAnswers() throws {
        // It exits without reading: writing the rest must not stall or kill the caller (no SIGPIPE).
        let answer = try XCTUnwrap(
            try runChild(URL(fileURLWithPath: "/bin/sh"), ["-c", "exit 0"], input: Data(count: 300_000), within: 5))
        XCTAssertEqual(answer.status, 0)
    }

    func testAChildThatOverrunsIsKilledAndGivesNil() throws {
        // The child leaves its pid in a file before it becomes sleep (exec keeps the pid), so the test can see it's gone.
        let pidFile = FileManager.default.temporaryDirectory.appendingPathComponent("voisynk-child-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: pidFile) }
        let started = Date()
        let answer = try runChild(
            URL(fileURLWithPath: "/bin/sh"), ["-c", "echo $$ > \"$0\"; exec /bin/sleep 5", pidFile.path],
            input: Data(), within: 0.3)
        XCTAssertNil(answer)
        XCTAssertLessThan(Date().timeIntervalSince(started), 1.5)
        let pid = try XCTUnwrap(pid_t(String(decoding: try Data(contentsOf: pidFile), as: UTF8.self)
            .trimmingCharacters(in: .whitespacesAndNewlines)))
        XCTAssertEqual(kill(pid, 0), -1, "the child should be gone")
        XCTAssertEqual(errno, ESRCH)
    }

    func testAMissingExecutableThrows() {
        XCTAssertThrowsError(try runChild(URL(fileURLWithPath: "/nowhere/voisynk-mac"), [], input: Data(), within: 1))
    }

    func testFindsItsOwnExecutable() throws {
        let own = try XCTUnwrap(ownExecutable())
        XCTAssertTrue(own.path.hasPrefix("/"))
        XCTAssertTrue(FileManager.default.isExecutableFile(atPath: own.path))
    }
}
