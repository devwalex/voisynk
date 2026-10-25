// swift-tools-version:6.0
import PackageDescription

let package = Package(
    name: "voisynk-mac",
    platforms: [.macOS("15.2")],
    targets: [
        // The pure logic, tested without the screen or permissions.
        .target(name: "VoisynkMacCore"),
        // The command-line helper the desktop app runs: selection, capture-text, permissions.
        .executableTarget(name: "voisynk-mac", dependencies: ["VoisynkMacCore"]),
        .testTarget(name: "VoisynkMacCoreTests", dependencies: ["VoisynkMacCore"]),
    ]
)
