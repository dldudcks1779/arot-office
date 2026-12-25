//! Build-time code that makes the two libraries of voice notes. Compiled into this
//! crate's `build.rs` and into `ios-unwind-check`'s; it is not part of the plugin.

use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[path = "../../apple_prelink.rs"]
mod apple_prelink;

/// One of the two libraries of voice notes. Each is a crate of its own beside this
/// plugin, built with its own profile.
pub struct Library {
    /// The crate's folder here.
    folder: &'static str,
    /// Without `lib` in front.
    name: &'static str,
    /// What Swift calls (`src/c_api.rs`).
    functions: &'static [&'static str],
}

/// The recorder.
pub const VOICE: Library = Library {
    folder: "voice",
    name: "ieum_voice_mobile",
    functions: &[
        "ieum_voice_start",
        "ieum_voice_sound",
        "ieum_voice_event",
        "ieum_voice_next",
        "ieum_voice_status",
        "ieum_voice_forget",
        "ieum_voice_recover",
        "ieum_voice_in_use",
        "ieum_voice_low_at_start",
        "ieum_voice_boot_ms",
        "ieum_voice_free",
        // These are called by the app's Rust (`src/sounds.rs`).
        "ieum_sounds_prepare",
        "ieum_sounds_progress",
        "ieum_sounds_stop",
        "ieum_sounds_recording",
        "ieum_sounds_play",
    ],
};

/// Writes notes down; the speech engine is in it.
pub const HEAR: Library = Library {
    folder: "hear",
    name: "ieum_voice_hear",
    functions: &[
        "ieum_hear_can",
        "ieum_hear_open",
        "ieum_hear_add",
        "ieum_hear_stop",
        "ieum_hear_rest",
        "ieum_hear_next",
        "ieum_hear_now",
        "ieum_hear_accept",
        "ieum_hear_fetch_begins",
        "ieum_hear_remove_models",
        "ieum_hear_free",
    ],
};

/// Builds a library for the Android project to pack (`android/build.gradle.kts`
/// reads the `jniLibs` folders). None is part of the app's own library, because the
/// processes that record and write down must load nothing else of the app.
pub fn android_library(library: &Library, wanted: bool) {
    let target = var("TARGET");
    let abi = match target.as_str() {
        "aarch64-linux-android" => "arm64-v8a",
        "armv7-linux-androideabi" => "armeabi-v7a",
        "x86_64-linux-android" => "x86_64",
        "i686-linux-android" => "x86",
        other => panic!("no Android ABI for {other}"),
    };
    let file = format!("lib{}.so", library.name);
    let plugin = PathBuf::from(var("CARGO_MANIFEST_DIR"));
    let packed = plugin
        .join(library.folder)
        .join("jniLibs")
        .join(abi)
        .join(&file);
    if !wanted {
        // One from an earlier debug build must not slip into this one.
        let _ = fs::remove_file(&packed);
        return;
    }
    let built = build_library(library, &plugin, "cdylib", &[]).join(&file);
    fs::create_dir_all(packed.parent().expect("a folder")).expect("make the jniLibs folder");
    fs::copy(built, packed).expect("copy the library");
}

/// Links a library into the iPhone app. Like the spreadsheet engine it becomes one
/// object with its own copy of Rust's library (`src-tauri/apple_prelink.rs` explains
/// it): the app's aborts on a panic, these must not. `plugin` is this plugin's folder.
pub fn ios_library(library: &Library, plugin: &Path, features: &[&str]) {
    let name = library.name;
    let out = PathBuf::from(var("OUT_DIR"));
    let built = build_library(library, plugin, "staticlib", features);
    let built = built.join(format!("lib{name}.a"));
    apple_prelink::prelink(&built, name, library.functions, &out, &var("TARGET"));
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static={name}");
}

fn ios_version() -> String {
    env::var("IPHONEOS_DEPLOYMENT_TARGET")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| "15.0".to_owned())
}

/// Builds the crate by itself and returns the folder the result lies in.
fn build_library(library: &Library, plugin: &Path, kind: &str, features: &[&str]) -> PathBuf {
    let folder = plugin.join(library.folder);
    let core = plugin.join("../../../../../packages/voice-recorder/native/core");
    for watched in [
        folder.join("src"),
        folder.join("build.rs"),
        folder.join("Cargo.toml"),
        folder.join("Cargo.lock"),
        core.join("src"),
        core.join("Cargo.toml"),
        plugin.join("voice_libraries.rs"),
        plugin.join("../../apple_prelink.rs"),
    ] {
        println!("cargo:rerun-if-changed={}", watched.display());
    }
    let target = var("TARGET");
    let out = PathBuf::from(var("OUT_DIR")).join(library.folder);
    let mut cargo = Command::new(env::var_os("CARGO").unwrap_or_else(|| "cargo".into()));
    cargo
        .current_dir(&folder)
        .args(["rustc", "--lib", "--release", "--locked"])
        .args(["--crate-type", kind, "--target", &target])
        .arg("--target-dir")
        .arg(&out)
        // Nearly twice as fast as the instructions every ARM phone has. A processor without them
        // is turned away before the engine is called (`can_hear`). Other processors ignore it.
        .env(
            "TRANSCRIBE_CMAKE_ARGS",
            "-DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod+fp16",
        );
    if !features.is_empty() {
        cargo.args(["--features", &features.join(",")]);
    }
    // The nested build uses the library's own settings, not the app's.
    for (key, _) in env::vars_os() {
        let Some(key) = key.to_str() else { continue };
        if key == "CARGO_TARGET_DIR"
            || key == "CARGO_ENCODED_RUSTFLAGS"
            || key == "RUSTC_WORKSPACE_WRAPPER"
            || key.starts_with("CARGO_PROFILE_")
            || key.starts_with("CARGO_BUILD_")
            || key.starts_with("CARGO_FEATURE_")
            || key.starts_with("CARGO_CFG_")
            || matches!(
                key,
                "OUT_DIR" | "TARGET" | "HOST" | "PROFILE" | "OPT_LEVEL" | "DEBUG" | "NUM_JOBS"
            )
        {
            cargo.env_remove(key);
        }
    }
    if target.contains("-android") {
        // CMake, which builds libopus and the engine, looks for the NDK under other names than the
        // Tauri CLI gives it.
        println!("cargo:rerun-if-env-changed=NDK_HOME");
        if let Some(ndk) = env::var_os("NDK_HOME") {
            for name in ["ANDROID_NDK_ROOT", "ANDROID_NDK_HOME"] {
                if env::var_os(name).is_none() {
                    cargo.env(name, &ndk);
                }
            }
        }
        cargo.env("ANDROID_PLATFORM", "android-26");
    } else {
        cargo.env("IPHONEOS_DEPLOYMENT_TARGET", ios_version());
    }
    run(&mut cargo, &format!("the {} library build", library.folder));
    out.join(&target).join("release")
}

fn run(command: &mut Command, what: &str) {
    let status = command
        .status()
        .unwrap_or_else(|e| panic!("could not start {what}: {e}"));
    assert!(status.success(), "{what} failed ({status})");
}

pub fn var(key: &str) -> String {
    env::var(key).unwrap_or_else(|_| panic!("{key} is not set"))
}
