// swift-tools-version: 6.0
import PackageDescription

// Built on Lakr233/libghostty-spm (MIT) wrapping ghostty-org/ghostty libghostty (MIT).
let package = Package(
    name: "RoveGhosttyHost",
    platforms: [.macOS(.v14)],
    products: [
        .library(
            name: "RoveGhosttyHost",
            type: .dynamic,
            targets: ["RoveGhosttyHost"]
        ),
    ],
    dependencies: [
        .package(url: "https://github.com/Lakr233/libghostty-spm.git", exact: "2.2.2026111701"),
    ],
    targets: [
        .target(
            name: "RoveGhosttyHost",
            dependencies: [
                .product(name: "GhosttyKit", package: "libghostty-spm"),
            ]
        ),
    ]
)
