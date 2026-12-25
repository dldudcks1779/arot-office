//! Links the three libraries with the code that links them into the app, each with
//! its `test-panic` feature, and the app's one Objective-C function that catches.

use std::path::Path;
use std::process::Command;

#[allow(dead_code)]
#[path = "../src/sheets/engine_build.rs"]
mod engine_build;
#[allow(dead_code)]
#[path = "../plugins/tauri-plugin-ieum-mobile/voice_libraries.rs"]
mod voice_libraries;

use voice_libraries::{HEAR, VOICE, ios_library, var};

fn main() {
    assert_eq!(var("CARGO_CFG_TARGET_OS"), "ios", "see check.sh");
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let plugin = app.join("plugins/tauri-plugin-ieum-mobile");
    engine_build::build_and_link_for(&app, true);
    for library in [&VOICE, &HEAR] {
        ios_library(library, &plugin, &["test-panic"]);
    }

    let source = plugin.join("ios/Voice/Sources/CIeumVoice/ieum_catch.m");
    println!("cargo:rerun-if-changed={}", source.display());
    let simulator = var("TARGET").ends_with("-sim") || var("CARGO_CFG_TARGET_ARCH") == "x86_64";
    let (sdk, suffix) = if simulator {
        ("iphonesimulator", "-simulator")
    } else {
        ("iphoneos", "")
    };
    let arch = var("CARGO_CFG_TARGET_ARCH").replace("aarch64", "arm64");
    let out = var("OUT_DIR");
    let object = format!("{out}/ieum_catch.o");
    let tool = |tool: &str, args: &[&str]| {
        let mut command = Command::new("xcrun");
        command.args(["-sdk", sdk, tool]).args(args);
        assert!(command.status().expect("start xcrun").success(), "{tool}");
    };
    let include = plugin.join("ios/Voice/Sources/CIeumVoice/include");
    tool(
        "clang",
        &[
            "-target",
            &format!("{arch}-apple-ios15.0{suffix}"),
            "-fobjc-arc",
            "-I",
            include.to_str().expect("a plain path"),
            "-c",
            source.to_str().expect("a plain path"),
            "-o",
            &object,
        ],
    );
    let archive = format!("{out}/libieum_catch.a");
    tool("libtool", &["-static", "-o", &archive, &object]);
    println!("cargo:rustc-link-lib=static=ieum_catch");
    // As ios/Voice/Package.swift.
    println!("cargo:rustc-link-lib=c++");
    for framework in ["Foundation", "Accelerate", "AudioToolbox"] {
        println!("cargo:rustc-link-lib=framework={framework}");
    }
}
