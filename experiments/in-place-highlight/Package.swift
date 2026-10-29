// swift-tools-version:6.0
import PackageDescription

let package = Package(
    name: "in-place-highlight-probe",
    platforms: [.macOS("15.2")],
    dependencies: [.package(path: "../../adapters/macos")],
    targets: [
        // The pure logic, tested without the screen or permissions.
        .target(name: "ProbeCore", dependencies: [.product(name: "VoisynkMacCore", package: "macos")]),
        // The command: Accessibility, ⌘C, Vision, the overlay, the report.
        .executableTarget(
            name: "probe", dependencies: ["ProbeCore", .product(name: "VoisynkMacCore", package: "macos")]),
        .testTarget(name: "ProbeCoreTests", dependencies: ["ProbeCore"]),
    ]
)
