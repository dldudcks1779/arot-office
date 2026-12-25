use std::path::Path;
use std::{env, fs, io};

fn main() -> io::Result<()> {
    println!("cargo:rerun-if-changed=build.rs");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("android") {
        return Ok(());
    }
    // Android 15 devices with 16 KB pages refuse anything less.
    println!("cargo:rustc-cdylib-link-arg=-Wl,-z,max-page-size=16384");
    // The engine's crate asks every Unix but Apple's for `-lstdc++ -lpthread`. Android has neither:
    // its threads are in libc, and its C++ runtime is libc++. Linker scripts under those names, found
    // before the NDK's own folders, put the static libc++ into this library.
    let out = env::var_os("OUT_DIR").ok_or(io::ErrorKind::NotFound)?;
    let dir = Path::new(&out).join("android-libs");
    fs::create_dir_all(&dir)?;
    for (name, script) in [
        ("libstdc++.a", "INPUT(-lc++_static -lc++abi)\n"),
        ("libpthread.a", "INPUT(-lc)\n"),
    ] {
        fs::write(dir.join(name), script)?;
    }
    println!("cargo:rustc-link-search=native={}", dir.display());
    Ok(())
}
