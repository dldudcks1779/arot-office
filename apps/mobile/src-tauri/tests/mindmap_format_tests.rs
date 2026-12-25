use ieumoffice_mobile_lib::storage::home::known_format;
use ieumoffice_mobile_lib::storage::thumbnails::{ThumbnailPayload, extract_thumbnail_from_bytes};
use ieumoffice_mobile_lib::storage::{MobileDocFormat, MobileFileService};
use std::io::{Cursor, Write};
use std::sync::Arc;
use tauri_plugin_ieum_mobile::fs::{HostFileBridge, MockPickedDoc};

fn sample_png_2x2() -> Vec<u8> {
    // Minimal 2x2 PNG header+data accepted by `detect_image_mime` (width/height > 1).
    let mut png = vec![0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    png.extend_from_slice(&13u32.to_be_bytes());
    png.extend_from_slice(b"IHDR");
    png.extend_from_slice(&2u32.to_be_bytes());
    png.extend_from_slice(&2u32.to_be_bytes());
    png.extend_from_slice(&[8, 6, 0, 0, 0, 0, 0, 0, 0]);
    png
}

fn build_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut cursor = Cursor::new(Vec::new());
    {
        let mut writer = zip::ZipWriter::new(&mut cursor);
        let options = zip::write::SimpleFileOptions::default();
        for (name, data) in entries {
            writer.start_file(*name, options).unwrap();
            writer.write_all(data).unwrap();
        }
        writer.finish().unwrap();
    }
    cursor.into_inner()
}

#[test]
fn xmind_format_roundtrips_ext_mime_serde_and_home_known_format() {
    assert_eq!(MobileDocFormat::Xmind.ext(), "xmind");
    assert_eq!(
        MobileDocFormat::Xmind.mime(),
        "application/vnd.xmind.workbook"
    );
    assert!(!MobileDocFormat::Xmind.is_hwp_family());
    assert_eq!(
        MobileDocFormat::from_known_name("map.xmind"),
        Some(MobileDocFormat::Xmind)
    );
    assert_eq!(
        MobileDocFormat::from_known_name("MAP.XMIND"),
        Some(MobileDocFormat::Xmind)
    );
    assert_eq!(known_format("plan.xmind"), Some(MobileDocFormat::Xmind));
    assert_eq!(known_format("legacy.mm"), None);

    let json = serde_json::to_string(&MobileDocFormat::Xmind).unwrap();
    assert_eq!(json, "\"xmind\"");
    let parsed: MobileDocFormat = serde_json::from_str(&json).unwrap();
    assert_eq!(parsed, MobileDocFormat::Xmind);
}

#[test]
fn xmind_open_gate_and_untitled_session() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = Arc::new(HostFileBridge::new());
    let svc = MobileFileService::new(tmp.path().to_path_buf(), bridge.clone()).unwrap();

    svc.set_openable_formats(&["xmind".into()]);
    bridge.set_next_pick_open(MockPickedDoc {
        uri: "content://docs/roadmap.xmind".into(),
        name: "roadmap.xmind".into(),
        bytes: b"PK".to_vec(),
        writable: true,
        ephemeral: false,
    });
    let session = svc.pick_open_file(&["xmind".into()]).unwrap();
    assert_eq!(session.format, MobileDocFormat::Xmind);
    assert_eq!(session.ext, "xmind");

    let untitled = svc.create_untitled_session(MobileDocFormat::Xmind).unwrap();
    assert_eq!(untitled.format, MobileDocFormat::Xmind);
    assert_eq!(untitled.name, "Untitled.xmind");
}

#[test]
fn xmind_thumbnail_extracts_preview_and_refuses_encrypted() {
    let png = sample_png_2x2();
    let plain = build_zip(&[
        ("manifest.json", br#"{"file-entries":{"content.json":{}}}"#),
        ("Thumbnails/thumbnail.png", &png),
    ]);
    match extract_thumbnail_from_bytes(Some(MobileDocFormat::Xmind), false, &plain) {
        ThumbnailPayload::Image { mime, .. } => assert_eq!(mime, "image/png"),
        other => panic!("expected xmind png thumbnail, got {other:?}"),
    }

    let encrypted = build_zip(&[
        (
            "manifest.json",
            br#"{"file-entries":{"content.json":{"encryption-data":{"algorithm-name":"AES"}}}}"#,
        ),
        ("Thumbnails/thumbnail.png", &png),
    ]);
    assert_eq!(
        extract_thumbnail_from_bytes(Some(MobileDocFormat::Xmind), false, &encrypted),
        ThumbnailPayload::None
    );

    let without_thumb = build_zip(&[("manifest.json", br#"{"file-entries":{}}"#)]);
    assert_eq!(
        extract_thumbnail_from_bytes(Some(MobileDocFormat::Xmind), false, &without_thumb),
        ThumbnailPayload::None
    );

    assert_eq!(
        extract_thumbnail_from_bytes(Some(MobileDocFormat::Xmind), false, b"not-a-zip"),
        ThumbnailPayload::None
    );
}
