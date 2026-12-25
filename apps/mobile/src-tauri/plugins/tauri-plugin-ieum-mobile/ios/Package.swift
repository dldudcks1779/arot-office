// swift-tools-version:5.9
import PackageDescription

// The plugin's build.rs says whether this build has voice notes. Without them nothing here touches
// the microphone: Apple asks every app that could for a reason in its Info.plist.
let voice = Context.environment["IEUM_VOICE"] == "1"

let package = Package(
    name: "tauri-plugin-ieum-mobile",
    platforms: [
        .iOS(.v15),
    ],
    products: [
        .library(
            name: "tauri-plugin-ieum-mobile",
            type: .static,
            targets: ["tauri-plugin-ieum-mobile"]
        ),
    ],
    dependencies: [
        .package(name: "Tauri", path: "../.tauri/tauri-api"),
    ],
    targets: [
        .target(
            name: "CIeumScanEngine",
            path: "CSources/CIeumScanEngine",
            publicHeadersPath: "include"
        ),
        .target(
            name: "tauri-plugin-ieum-mobile",
            dependencies: [
                .byName(name: "Tauri"),
                "CIeumScanEngine",
            ] + (voice ? [.byName(name: "IeumVoice")] : []),
            path: "Sources",
            swiftSettings: voice ? [.define("IEUM_VOICE")] : []
        ),
    ] + (voice ? [
        .target(name: "CIeumVoice", path: "Voice/Sources/CIeumVoice"),
        .target(name: "IeumVoice", dependencies: ["CIeumVoice"], path: "Voice/Sources/IeumVoice"),
    ] : [])
)
