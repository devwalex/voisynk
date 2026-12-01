// swift-tools-version:6.0
import PackageDescription

let package = Package(
    name: "voisynk-mac",
    platforms: [.macOS("15.2")],
    products: [
        // For the in-place highlighting probe (experiments/in-place-highlight), which reuses the pure logic.
        .library(name: "VoisynkMacCore", targets: ["VoisynkMacCore"]),
    ],
    targets: [
        // The pure logic, tested without the screen or permissions.
        .target(name: "VoisynkMacCore"),
        // The command-line helper the desktop app runs: selection, capture-text, permissions, highlight, run-disclaimed.
        .executableTarget(name: "voisynk-mac", dependencies: ["VoisynkMacCore"]),
        .testTarget(name: "VoisynkMacCoreTests", dependencies: ["VoisynkMacCore"]),
    ]
)
