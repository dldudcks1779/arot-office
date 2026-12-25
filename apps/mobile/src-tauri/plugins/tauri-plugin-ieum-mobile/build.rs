use std::env;
use std::fs;
use std::path::{Path, PathBuf};

mod voice_libraries;

use voice_libraries::{HEAR, VOICE, android_library, ios_library, var};

const COMMANDS: &[&str] = &[];

fn main() {
    println!("cargo::rustc-check-cfg=cfg(ieum_voice)");
    let os = var("CARGO_CFG_TARGET_OS");
    let switch = PathBuf::from(var("CARGO_MANIFEST_DIR")).join("../../../voice-release.json");
    println!("cargo:rerun-if-changed={}", switch.display());
    // Debug builds have voice notes, and release builds once the switch says so.
    let voice = var("PROFILE") == "debug" || released(&switch);
    if os == "ios" {
        // ios/Package.swift reads it.
        // SAFETY: nothing else runs in this program yet.
        unsafe { env::set_var("IEUM_VOICE", if voice { "1" } else { "0" }) };
    }
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .ios_path("ios")
        .build();
    match os.as_str() {
        "android" => {
            android_library(&VOICE, voice);
            // The engine is not for 32-bit phones; they cannot write notes down.
            let wide = var("CARGO_CFG_TARGET_POINTER_WIDTH") == "64";
            android_library(&HEAR, voice && wide);
        }
        "ios" if voice => {
            println!("cargo::rustc-cfg=ieum_voice");
            for library in [&VOICE, &HEAR] {
                ios_library(library, &PathBuf::from(var("CARGO_MANIFEST_DIR")), &[]);
            }
        }
        _ => {}
    }
}

fn released(switch: &Path) -> bool {
    let text = fs::read_to_string(switch).expect("read voice-release.json");
    let words: String = text.split_whitespace().collect();
    words.contains("\"released\":true")
}
