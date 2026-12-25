fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    // Android 15 devices with 16 KB pages refuse anything less.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
        println!("cargo:rustc-cdylib-link-arg=-Wl,-z,max-page-size=16384");
    }
}
