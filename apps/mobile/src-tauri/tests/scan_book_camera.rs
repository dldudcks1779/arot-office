//! Integration tests for `mobile_scan_book_camera_launch` wired to `ScanDraftStore`.

use ieumoffice_mobile_lib::commands::scan::{
    SCAN_DRAFTS_DIR_NAME, ScanDraftStore, launch_book_camera_impl,
};
use ieumoffice_mobile_lib::error::MobileErrorCode;
use scan_engine::{PageSettings, Quality, SourceSettings};
use tauri_plugin_ieum_mobile::scan::{
    BookCameraCaptureMode, BookCameraLayout, BookCameraSettings, BookSpreadOrder, HostScanBridge,
    MockBookCameraOutcome, NativeScanError, NativeScanErrorKind,
};

fn tiny_jpeg_bytes() -> Vec<u8> {
    let width = 32u32;
    let height = 32u32;
    let mut raw = Vec::with_capacity(((width * 3 + 1) * height) as usize);
    for _y in 0..height {
        raw.push(0u8);
        raw.extend(std::iter::repeat_n(220u8, (width * 3) as usize));
    }
    let mut encoder = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::fast());
    std::io::Write::write_all(&mut encoder, &raw).unwrap();
    let compressed = encoder.finish().unwrap();

    fn crc32(data: &[u8]) -> u32 {
        let mut crc = 0xFFFF_FFFFu32;
        for &b in data {
            crc ^= u32::from(b);
            for _ in 0..8 {
                let mask = (crc & 1).wrapping_neg();
                crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
            }
        }
        !crc
    }

    fn push_chunk(out: &mut Vec<u8>, tag: &[u8; 4], body: &[u8]) {
        out.extend_from_slice(&(body.len() as u32).to_be_bytes());
        let start = out.len();
        out.extend_from_slice(tag);
        out.extend_from_slice(body);
        let crc = crc32(&out[start..]);
        out.extend_from_slice(&crc.to_be_bytes());
    }

    let mut png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]);
    push_chunk(&mut png, b"IHDR", &ihdr);
    push_chunk(&mut png, b"IDAT", &compressed);
    push_chunk(&mut png, b"IEND", &[]);

    scan_engine::render(
        &png,
        &SourceSettings::default(),
        &PageSettings::default(),
        Quality::Balanced,
    )
    .unwrap()
    .bytes
}

#[test]
fn book_camera_launch_uses_draft_store_incoming_and_ingests_captured_pages() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let bridge = HostScanBridge::new();
    let jpeg = tiny_jpeg_bytes();
    bridge.push_book_camera_result(Ok(MockBookCameraOutcome {
        captured_count: 1,
        cancelled: false,
        files: vec![("shot-001.jpg".into(), jpeg)],
    }));

    let result = launch_book_camera_impl(&store, &bridge, None, None).unwrap();
    assert!(!result.draft_id.is_empty());
    assert_eq!(result.captured_count, 1);
    assert!(!result.cancelled);

    let calls = bridge.recorded_book_camera_calls();
    assert_eq!(calls.len(), 1);
    assert_eq!(calls[0].draft_id, result.draft_id);
    assert_eq!(
        calls[0].incoming_dir,
        tmp.path()
            .join(SCAN_DRAFTS_DIR_NAME)
            .join(&result.draft_id)
            .join("incoming")
    );
    assert_eq!(calls[0].settings, BookCameraSettings::default());
    assert!(calls[0].incoming_dir.join("shot-001.jpg").is_file());

    // Handing the returned draft_id to the draft store's ingest_incoming imports the captured original.
    let ingested = store.ingest_incoming(&result.draft_id, None, false).unwrap();
    assert_eq!(ingested.ingested_sources, 1);
    assert_eq!(ingested.added_page_ids.len(), 1);
    assert_eq!(store.list().unwrap().len(), 1);
}

#[test]
fn book_camera_launch_with_zero_captures_does_not_create_empty_draft() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let bridge = HostScanBridge::new();
    bridge.push_book_camera_result(Ok(MockBookCameraOutcome {
        captured_count: 0,
        cancelled: true,
        files: Vec::new(),
    }));

    let result = launch_book_camera_impl(&store, &bridge, None, None).unwrap();
    assert_eq!(result.captured_count, 0);
    assert!(result.cancelled);

    let draft_dir = tmp.path().join(SCAN_DRAFTS_DIR_NAME).join(&result.draft_id);
    assert!(
        !draft_dir.exists(),
        "cancelling with zero captures must not create an empty draft directory"
    );
    assert!(store.list().unwrap().is_empty());
}

#[test]
fn book_camera_launch_forwards_existing_draft_id_and_settings() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let existing = store
        .add_photo(None, &tiny_jpeg_bytes(), Some("Book"), false, false)
        .unwrap();
    let existing_id = existing.draft.id;

    let bridge = HostScanBridge::new();
    bridge.push_book_camera_result(Ok(MockBookCameraOutcome {
        captured_count: 2,
        cancelled: false,
        files: Vec::new(),
    }));

    let custom = BookCameraSettings {
        layout: BookCameraLayout::Single,
        capture_mode: BookCameraCaptureMode::Manual,
        interval_sec: 10,
        finger_removal: false,
        spread_order: BookSpreadOrder::RightFirst,
        flash: true,
    };

    let result =
        launch_book_camera_impl(&store, &bridge, Some(&existing_id), Some(custom.clone())).unwrap();
    assert_eq!(result.draft_id, existing_id);
    assert_eq!(result.captured_count, 2);

    let calls = bridge.recorded_book_camera_calls();
    assert_eq!(calls.len(), 1);
    assert_eq!(calls[0].draft_id, existing_id);
    assert_eq!(calls[0].settings, custom);
}

#[test]
fn book_camera_launch_rejects_unknown_or_invalid_draft_id_and_zero_interval() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let bridge = HostScanBridge::new();

    for bad_id in ["../escape", "a/b", "a\\b", "", "does-not-exist"] {
        let err = launch_book_camera_impl(&store, &bridge, Some(bad_id), None).unwrap_err();
        assert_eq!(err.code, MobileErrorCode::InvalidArgument, "id {bad_id:?}");
    }

    let bad_settings = BookCameraSettings {
        interval_sec: 0,
        ..BookCameraSettings::default()
    };
    let err = launch_book_camera_impl(&store, &bridge, None, Some(bad_settings)).unwrap_err();
    assert_eq!(err.code, MobileErrorCode::InvalidArgument);
    assert!(bridge.recorded_book_camera_calls().is_empty());
}

#[test]
fn book_camera_launch_maps_native_errors() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let bridge = HostScanBridge::new();
    bridge.push_book_camera_result(Err(NativeScanError::new(
        NativeScanErrorKind::PermissionDenied,
        "camera denied",
    )));

    let err = launch_book_camera_impl(&store, &bridge, None, None).unwrap_err();
    assert_eq!(err.code, MobileErrorCode::PermissionDenied);
    assert_eq!(err.message_key, "mobile.scan.permissionDenied");
}

#[test]
fn book_camera_sidecar_meta_json_format_ingests_auto_layout_and_duplicate_flag() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let bridge = HostScanBridge::new();
    let jpeg = tiny_jpeg_bytes();

    // Matches the exact JSON emitted by Android CaptureMetadataBuilder.buildSidecarJson().
    let spread_meta = br#"{"origin":"book-camera","settings":{"formatVersion":1,"kind":"book","layout":"spread","split":{"topX":0.49,"bottomX":0.51},"finger":true,"order":"right-first"},"possibleDuplicate":false}"#.to_vec();
    let single_dup_meta = br#"{"origin":"book-camera","settings":{"formatVersion":1,"kind":"book","layout":"single","split":null,"finger":false,"order":"left-first"},"possibleDuplicate":true}"#.to_vec();

    bridge.push_book_camera_result(Ok(MockBookCameraOutcome {
        captured_count: 2,
        cancelled: false,
        files: vec![
            ("shot-0001.meta.json".into(), spread_meta),
            ("shot-0001.jpg".into(), jpeg.clone()),
            ("shot-0002.meta.json".into(), single_dup_meta),
            ("shot-0002.jpg".into(), jpeg),
            // Leftover incomplete temp file from a simulated mid-capture crash must be discarded.
            (".shot-0003.jpg.tmp".into(), vec![0xFF, 0xD8]),
        ],
    }));

    let launched = launch_book_camera_impl(&store, &bridge, None, None).unwrap();
    let ingested = store.ingest_incoming(&launched.draft_id, Some("Book"), false).unwrap();
    assert_eq!(ingested.ingested_sources, 2);
    assert_eq!(ingested.discarded_incomplete, 1);

    let draft = ingested.draft.expect("draft should be created");
    assert_eq!(draft.sources.len(), 2);
    // First source: spread with right-first order -> 2 pages (right, then left), no duplicate flag.
    assert_eq!(draft.sources[0].settings.kind, scan_engine::SourceKind::Book);
    assert_eq!(draft.sources[0].settings.layout, scan_engine::PageLayout::Spread);
    assert_eq!(draft.sources[0].settings.order, scan_engine::SpreadOrder::RightFirst);
    assert!(draft.sources[0].settings.finger);
    assert_eq!(draft.sources[0].settings.split.unwrap().top_x, 0.49);
    // Second source: single page with finger=false and possibleDuplicate=true -> 1 page with PossibleDuplicate flag.
    assert_eq!(draft.sources[1].settings.layout, scan_engine::PageLayout::Single);
    assert!(!draft.sources[1].settings.finger);
    assert!(draft.sources[1].diagnostics.possible_duplicate);

    assert_eq!(draft.pages.len(), 3);
    assert_eq!(draft.pages[0].part, scan_engine::PagePart::Right);
    assert_eq!(draft.pages[1].part, scan_engine::PagePart::Left);
    assert_eq!(draft.pages[2].part, scan_engine::PagePart::Whole);
    assert_eq!(draft.pages[0].settings.look, scan_engine::Look::Clear);
    assert!(draft.pages[0].flags.is_empty());
    assert_eq!(draft.pages[2].flags, vec![ieumoffice_mobile_lib::commands::scan::PageFlag::PossibleDuplicate]);
}
