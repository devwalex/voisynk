import XCTest
@testable import VoisynkMacCore

final class DisclaimedTests: XCTestCase {
    func testTakesTheProgramAndItsArguments() throws {
        XCTAssertEqual(try disclaimedCommand(["/env/bin/python", "server.py", "--port", "0"]), ["/env/bin/python", "server.py", "--port", "0"])
        XCTAssertEqual(try disclaimedCommand(["/App/MacOS/uv"]), ["/App/MacOS/uv"])
    }

    func testRefusesNoProgramOrARelativeOne() {
        XCTAssertThrowsError(try disclaimedCommand([]))
        XCTAssertThrowsError(try disclaimedCommand(["python", "server.py"])) // not looked up on PATH
        XCTAssertThrowsError(try disclaimedCommand([""]))
    }
}
