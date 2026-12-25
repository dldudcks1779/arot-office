// swift-tools-version:5.9
import PackageDescription

// The iPhone voice recorder on its own, for its tests: `test.sh` puts the Rust libraries into `lib` and
// runs them. The app builds the same two source folders as targets of the package one level up.
let package = Package(
    name: "IeumVoice",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "IeumVoice", targets: ["IeumVoice"])
    ],
    targets: [
        .target(name: "CIeumVoice"),
        .target(name: "IeumVoice", dependencies: ["CIeumVoice"]),
        .testTarget(
            name: "IeumVoiceTests",
            dependencies: ["IeumVoice"],
            linkerSettings: [
                .unsafeFlags(["-L\(Context.packageDirectory)/lib"]),
                .linkedLibrary("ieum_voice_mobile"),
                .linkedLibrary("ieum_voice_hear"),
                .linkedLibrary("c++"),
                .linkedFramework("Accelerate"),
                .linkedFramework("AudioToolbox"),
            ]
        ),
    ]
)
