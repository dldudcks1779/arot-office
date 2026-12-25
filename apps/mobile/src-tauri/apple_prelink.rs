//! Links a Rust library that must survive its own panics into the iPhone app.
//! Compiled into the build scripts of the app (`src/sheets/engine_build.rs`) and
//! of its plugin (`voice_libraries.rs` there), not into the app itself.
//!
//! The app's release build aborts on a panic. A library that must not is built on
//! its own as a `staticlib`, which brings its own copy of Rust's std, and becomes
//! one object here (`ld -r`) that shows only its C functions, so that its std and
//! the app's do not clash.
//!
//! One more symbol stays visible: `rust_eh_personality`, the function the system
//! asks about every Rust frame while a panic unwinds. An app or a dynamic library
//! may hold at most three such functions, or the linker stops with "Too many
//! personality routines for compact unwind to encode". Objective-C and C++ take
//! one each, so all Rust in the app has to share the third. Here it becomes a weak
//! definition, and the final link keeps the app's and drops this one. That is safe:
//! the function holds no state, and it is the same one, since cargo hands its
//! compiler (`RUSTC`) down to the builds a build script starts. What it reads, the
//! exception tables, have a format that LLVM and not Rust defines.
//!
//! `ios-unwind-check` runs all of it as the app links it.

use std::env;
use std::fs;
use std::path::Path;
use std::process::Command;

const PERSONALITY: &str = "_rust_eh_personality";

/// Makes `<out>/lib<name>.a` of `staticlib`, showing nothing but `functions`.
/// Needs Xcode, as any build for the iPhone does.
pub fn prelink(staticlib: &Path, name: &str, functions: &[&str], out: &Path, target: &str) {
    let (sdk, platform, oldest, variable) =
        if target.ends_with("-ios-sim") || target.starts_with("x86_64-apple-ios") {
            (
                "iphonesimulator",
                "ios-simulator",
                "15.0",
                "IPHONEOS_DEPLOYMENT_TARGET",
            )
        } else if target.contains("-apple-ios") {
            ("iphoneos", "ios", "15.0", "IPHONEOS_DEPLOYMENT_TARGET")
        } else {
            ("macosx", "macos", "11.0", "MACOSX_DEPLOYMENT_TARGET")
        };
    let arch = if target.starts_with("aarch64") {
        "arm64"
    } else {
        "x86_64"
    };
    let oldest = env::var(variable)
        .ok()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| oldest.to_owned());
    let newest = Command::new("xcrun")
        .args(["--sdk", sdk, "--show-sdk-version"])
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| oldest.clone());

    let list = out.join(format!("{name}.exports"));
    let mut names: String = functions.iter().map(|f| format!("_{f}\n")).collect();
    names.push_str(PERSONALITY);
    names.push('\n');
    fs::write(&list, names).expect("write the list of functions");
    let object = out.join(format!("{name}.o"));
    let mut ld = Command::new("xcrun");
    ld.args(["-sdk", sdk, "ld", "-r", "-arch", arch])
        .args(["-platform_version", platform, &oldest, &newest])
        .arg("-exported_symbols_list")
        .arg(&list)
        .arg("-o")
        .arg(&object);
    for function in functions {
        ld.arg("-u").arg(format!("_{function}"));
    }
    run(ld.arg(staticlib), &format!("xcrun ld -r ({name})"));

    let mut bytes = fs::read(&object).expect("read the prelinked object");
    weaken(&mut bytes, PERSONALITY).unwrap_or_else(|why| panic!("{name}: {why}"));
    fs::write(&object, bytes).expect("write the prelinked object");

    let archive = out.join(format!("lib{name}.a"));
    let _ = fs::remove_file(&archive);
    let mut libtool = Command::new("xcrun");
    libtool
        .args(["-sdk", sdk, "libtool", "-static", "-o"])
        .arg(&archive)
        .arg(&object);
    run(&mut libtool, &format!("xcrun libtool ({name})"));
}

fn run(command: &mut Command, what: &str) {
    let status = command
        .status()
        .unwrap_or_else(|error| panic!("could not start {what}: {error}"));
    assert!(status.success(), "{what} failed ({status})");
}

/// Marks a function that a 64-bit Mach-O object defines and shows as a weak
/// definition: one bit in its entry of the symbol table. rustc's own `rust-objcopy`
/// has an option for it, but on a Mac it does not start (it does not find LLVM), and
/// Xcode has no tool for it.
pub fn weaken(object: &mut [u8], symbol: &str) -> Result<(), String> {
    // <mach-o/loader.h> and <mach-o/nlist.h>
    const MH_MAGIC_64: u32 = 0xfeed_facf;
    const MH_OBJECT: u32 = 1;
    const LC_SYMTAB: u32 = 2;
    const N_STAB: u8 = 0xe0;
    /// Defined in a section, and seen by other objects.
    const N_SECT_AND_EXT: u8 = 0x0e | 0x01;
    const N_WEAK_DEF: u16 = 0x80;

    let cut = || "the object ends too early".to_owned();
    let word = |object: &[u8], at: usize| {
        let bytes = object.get(at..at + 4).ok_or_else(cut)?;
        Ok::<u32, String>(u32::from_le_bytes(bytes.try_into().expect("four bytes")))
    };
    if word(object, 0)? != MH_MAGIC_64 || word(object, 12)? != MH_OBJECT {
        return Err("not a 64-bit Mach-O object".to_owned());
    }
    let mut found = Vec::new();
    let mut command = 32;
    for _ in 0..word(object, 16)? {
        if word(object, command)? == LC_SYMTAB {
            let symbols = word(object, command + 8)? as usize;
            let count = word(object, command + 12)? as usize;
            let names = word(object, command + 16)? as usize;
            for entry in (0..count).map(|i| symbols + 16 * i) {
                let name = names + word(object, entry)? as usize;
                let kind = *object.get(entry + 4).ok_or_else(cut)?;
                let rest = object.get(name..).ok_or_else(cut)?;
                let same = rest.strip_prefix(symbol.as_bytes());
                // Debugging entries (stabs) carry the same name.
                if kind & N_STAB == 0 && same.is_some_and(|rest| rest.first() == Some(&0)) {
                    found.push((entry, kind));
                }
            }
        }
        command += word(object, command + 4)? as usize;
    }
    let [(entry, N_SECT_AND_EXT)] = found[..] else {
        return Err(format!("{symbol} is not defined once and shown: {found:?}"));
    };
    let flags = object.get_mut(entry + 6..entry + 8).ok_or_else(cut)?;
    let weak = u16::from_le_bytes([flags[0], flags[1]]) | N_WEAK_DEF;
    flags.copy_from_slice(&weak.to_le_bytes());
    Ok(())
}
