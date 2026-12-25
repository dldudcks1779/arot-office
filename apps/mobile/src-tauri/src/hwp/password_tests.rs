//! Samples (`tests/fixtures/hwp-password/`, made by `make-fixtures.ts` there):
//! - `*.app-locked.*`: locked by the desktop editor's envelope code, password `비밀 1234`.
//! - `*.engine-locked.*`: saved with a password by the bundled rhwp engine, password `secret key`.
//! The plain originals are `apps/hwp/tests/fixtures/memo.hwpx` and `nested-form.hwp`.
//!
//! Set `IEUM_HWP_PASSWORD_OUT` to a folder to also write the files this code locks, so the
//! desktop code and the engine can be shown to open them.

use super::*;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

const APP_PASSWORD: &str = "비밀 1234";
const ENGINE_PASSWORD: &str = "secret key";

fn sample(name: &str) -> Vec<u8> {
    std::fs::read(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/hwp-password")
            .join(name),
    )
    .unwrap()
}

fn original(name: &str) -> Vec<u8> {
    std::fs::read(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../hwp/tests/fixtures")
            .join(name),
    )
    .unwrap()
}

fn password(text: &str) -> HwpPassword {
    HwpPassword::new(text.to_string())
}

fn write_out(name: &str, bytes: &[u8]) {
    if let Ok(dir) = std::env::var("IEUM_HWP_PASSWORD_OUT") {
        let dir = PathBuf::from(dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(name), bytes).unwrap();
    }
}

/// Every part except the manifest, uncompressed.
fn zip_parts(bytes: &[u8]) -> BTreeMap<String, Vec<u8>> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
    let mut out = BTreeMap::new();
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).unwrap();
        if entry.is_dir() || entry.name() == MANIFEST {
            continue;
        }
        let mut data = Vec::new();
        entry.read_to_end(&mut data).unwrap();
        out.insert(entry.name().to_string(), data);
    }
    out
}

/// Every stream of an HWP 5 container.
fn streams(bytes: &[u8]) -> BTreeMap<String, Vec<u8>> {
    let mut comp = cfb::CompoundFile::open(Cursor::new(bytes)).unwrap();
    let paths: Vec<String> = comp
        .walk()
        .filter(|e| e.is_stream())
        .map(|e| normalized(&e).unwrap())
        .filter(|path| !is_library_marker(path))
        .collect();
    paths
        .into_iter()
        .map(|path| {
            let mut data = Vec::new();
            comp.open_stream(&path)
                .unwrap()
                .read_to_end(&mut data)
                .unwrap();
            (path, data)
        })
        .collect()
}

#[test]
fn hwpx_kinds() {
    let hwpx = MobileDocFormat::Hwpx;
    assert_eq!(
        hwp_password_kind(&original("memo.hwpx"), hwpx),
        HwpPasswordKind::Plain
    );
    for name in ["memo.app-locked.hwpx", "memo.engine-locked.hwpx"] {
        assert_eq!(
            hwp_password_kind(&sample(name), hwpx),
            HwpPasswordKind::Protected,
            "{name}"
        );
    }
}

#[test]
fn hwpx_opens_what_the_desktop_editor_locked() {
    let hwpx = MobileDocFormat::Hwpx;
    let plain = original("memo.hwpx");
    let locked = sample("memo.app-locked.hwpx");
    assert_eq!(
        unlock_hwp(&locked, hwpx, &password("wrong")),
        Err(HwpPasswordError::WrongPassword)
    );
    let unlocked = unlock_hwp(&locked, hwpx, &password(APP_PASSWORD)).unwrap();
    assert_eq!(hwp_password_kind(&unlocked, hwpx), HwpPasswordKind::Plain);
    assert_eq!(zip_parts(&unlocked), zip_parts(&plain));
}

#[test]
fn hwpx_opens_what_the_engine_locked() {
    let hwpx = MobileDocFormat::Hwpx;
    let locked = sample("memo.engine-locked.hwpx");
    assert_eq!(
        unlock_hwp(&locked, hwpx, &password(APP_PASSWORD)),
        Err(HwpPasswordError::WrongPassword)
    );
    let unlocked = unlock_hwp(&locked, hwpx, &password(ENGINE_PASSWORD)).unwrap();
    assert_eq!(hwp_password_kind(&unlocked, hwpx), HwpPasswordKind::Plain);
    let parts = zip_parts(&unlocked);
    let section = String::from_utf8(parts["Contents/section0.xml"].clone()).unwrap();
    assert!(section.contains("<hp:t"), "section text is readable");
}

#[test]
fn hwpx_lock_round_trip_keeps_parts_and_package_layout() {
    let hwpx = MobileDocFormat::Hwpx;
    let plain = original("memo.hwpx");
    let locked = lock_hwp(&plain, hwpx, &password(APP_PASSWORD)).unwrap();
    write_out("memo.rust-locked.hwpx", &locked);
    assert_eq!(hwp_password_kind(&locked, hwpx), HwpPasswordKind::Protected);
    // mimetype stays the first entry and is stored, as packages need
    assert_eq!(&locked[30..38], b"mimetype");
    assert_eq!(u16::from_le_bytes([locked[8], locked[9]]), 0);
    // already locked: refused rather than locked twice
    assert_eq!(
        lock_hwp(&locked, hwpx, &password(APP_PASSWORD)),
        Err(HwpPasswordError::Unsupported)
    );
    assert_eq!(
        unlock_hwp(&locked, hwpx, &password("wrong")),
        Err(HwpPasswordError::WrongPassword)
    );
    let unlocked = unlock_hwp(&locked, hwpx, &password(APP_PASSWORD)).unwrap();
    assert_eq!(zip_parts(&unlocked), zip_parts(&plain));
    // unlocking a plain package is not something to do quietly
    assert_eq!(
        unlock_hwp(&plain, hwpx, &password(APP_PASSWORD)),
        Err(HwpPasswordError::Unsupported)
    );
}

#[test]
fn hwp5_kinds() {
    let hwp = MobileDocFormat::Hwp;
    assert_eq!(
        hwp_password_kind(&original("nested-form.hwp"), hwp),
        HwpPasswordKind::Plain
    );
    for name in [
        "nested-form.app-locked.hwp",
        "nested-form.engine-locked.hwp",
    ] {
        assert_eq!(
            hwp_password_kind(&sample(name), hwp),
            HwpPasswordKind::Protected,
            "{name}"
        );
    }
}

#[test]
fn hwp5_opens_what_the_desktop_editor_locked() {
    let hwp = MobileDocFormat::Hwp;
    let plain = original("nested-form.hwp");
    let locked = sample("nested-form.app-locked.hwp");
    assert_eq!(
        unlock_hwp(&locked, hwp, &password("wrong")),
        Err(HwpPasswordError::WrongPassword)
    );
    let unlocked = unlock_hwp(&locked, hwp, &password(APP_PASSWORD)).unwrap();
    assert_eq!(hwp_password_kind(&unlocked, hwp), HwpPasswordKind::Plain);
    assert_eq!(streams(&unlocked), streams(&plain));
}

#[test]
fn hwp5_opens_what_the_engine_locked() {
    let hwp = MobileDocFormat::Hwp;
    let locked = sample("nested-form.engine-locked.hwp");
    let unlocked = unlock_hwp(&locked, hwp, &password(ENGINE_PASSWORD)).unwrap();
    assert_eq!(hwp_password_kind(&unlocked, hwp), HwpPasswordKind::Plain);
    let info = hwp5_wasm::inspect_hwp5_inner(&unlocked);
    assert!(info.valid && !info.encrypted && info.sections > 0);
    let doc_info = hwp5_wasm::read_stream_inner(&unlocked, "/DocInfo", info.compressed).unwrap();
    assert!(hwp5_wasm::parse_records_inner(&doc_info).is_some());
}

#[test]
fn hwp5_legacy_des_key_matches_external_vectors() {
    assert_eq!(
        *hwp5_legacy_des_key("12345"),
        [0xc4, 0x34, 0xb2, 0x00, 0x06, 0x30, 0x00, 0xd0]
    );
    assert_eq!(
        *hwp5_legacy_des_key("helloworld"),
        [0xa6, 0xde, 0x7c, 0x7a, 0xda, 0x5c, 0xf6, 0x62]
    );
    assert_eq!(*hwp5_legacy_des_key(""), [0; 8]);
}

#[test]
fn hwp5_opens_legacy_encrypt_version_0_des_as_read_only() {
    let hwp = MobileDocFormat::Hwp;
    let locked = original("password/synthetic-password-v0.hwp");
    assert_eq!(hwp_password_kind(&locked, hwp), HwpPasswordKind::Protected);
    assert_eq!(
        unlock_hwp(&locked, hwp, &password("wrong")),
        Err(HwpPasswordError::WrongPassword)
    );
    let unlocked = unlock_hwp(&locked, hwp, &password("12345")).unwrap();
    assert_eq!(hwp_password_kind(&unlocked, hwp), HwpPasswordKind::Plain);
    let info = hwp5_wasm::inspect_hwp5_inner(&unlocked);
    assert!(info.valid && !info.encrypted && info.sections > 0);
    let doc_info = hwp5_wasm::read_stream_inner(&unlocked, "/DocInfo", info.compressed).unwrap();
    assert!(hwp5_wasm::parse_records_inner(&doc_info).is_some());

    // Locking again writes the current AES envelope (EncryptVersion 4).
    let relocked = lock_hwp(&unlocked, hwp, &password("12345")).unwrap();
    assert_eq!(
        hwp_password_kind(&relocked, hwp),
        HwpPasswordKind::Protected
    );
    let mut comp = cfb::CompoundFile::open(Cursor::new(&relocked)).unwrap();
    let mut header = Vec::new();
    comp.open_stream(HEADER_PATH)
        .unwrap()
        .read_to_end(&mut header)
        .unwrap();
    assert_eq!(
        u32_at(&header, HEADER_ENCRYPT_VERSION),
        Some(ENCRYPT_VERSION)
    );
    let reopened = unlock_hwp(&relocked, hwp, &password("12345")).unwrap();
    assert_eq!(hwp_password_kind(&reopened, hwp), HwpPasswordKind::Plain);
}

#[test]
fn hwp5_lock_round_trip_keeps_every_stream() {
    let hwp = MobileDocFormat::Hwp;
    for name in [
        "nested-form.hwp",
        "memo-short-header-tail.hwp",
        "master-page-duplex-even-odd.hwp",
    ] {
        let plain = original(name);
        let locked = lock_hwp(&plain, hwp, &password(APP_PASSWORD)).unwrap();
        write_out(&name.replace(".hwp", ".rust-locked.hwp"), &locked);
        assert_eq!(
            hwp_password_kind(&locked, hwp),
            HwpPasswordKind::Protected,
            "{name}"
        );
        assert_ne!(streams(&locked), streams(&plain), "{name}");
        assert_eq!(
            unlock_hwp(&locked, hwp, &password("wrong")),
            Err(HwpPasswordError::WrongPassword),
            "{name}"
        );
        let unlocked = unlock_hwp(&locked, hwp, &password(APP_PASSWORD)).unwrap();
        assert_eq!(streams(&unlocked), streams(&plain), "{name}");
    }
}

#[test]
fn password_text_is_not_printed() {
    assert_eq!(format!("{:?}", password("hunter2")), "HwpPassword(..)");
}
