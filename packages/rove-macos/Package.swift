// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "RoveMac",
    defaultLocalization: "en",
    platforms: [.macOS(.v14)],
    dependencies: [
        // Same pin as packages/rove-desktop/macos-ghostty (MIT, wraps libghostty).
        .package(url: "https://github.com/Lakr233/libghostty-spm.git", exact: "2.2.2026111701"),
    ],
    targets: [
        // Everything without AppKit: the wire, the session list, the words. `swift test` covers this one.
        .target(name: "RoveKit", swiftSettings: [.swiftLanguageMode(.v5)]),
        .executableTarget(
            name: "Rove",
            dependencies: ["RoveKit", .product(name: "GhosttyTerminal", package: "libghostty-spm")],
            swiftSettings: [.swiftLanguageMode(.v5)],
            linkerSettings: [.unsafeFlags(["-Xlinker", "-dead_strip"])]
        ),
        .testTarget(name: "RoveKitTests", dependencies: ["RoveKit"], swiftSettings: [.swiftLanguageMode(.v5)]),
    ]
)
