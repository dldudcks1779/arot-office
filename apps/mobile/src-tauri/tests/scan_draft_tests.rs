use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use flate2::{Compression, write::ZlibEncoder};
use ieumoffice_mobile_lib::commands::scan::{
    BatchPageOp, DraftSourceOrigin, MobileScanState, PageFlag, PageSettingsPatch, ScanDraftStore,
    ScanZipPageEntry, export_scan_pages_zip, import_scan_image_impl, save_scan_page_copy,
    share_scan_page,
};
use ieumoffice_mobile_lib::error::MobileErrorCode;
use ieumoffice_mobile_lib::storage::MobileFileService;
use ieumoffice_mobile_lib::storage::home::{ClearStorageKind, HomeService};
use scan_engine::{
    Look, PageLayout, PagePart, Point, Quad, Quality, Rotation90, SourceKind, SourceSettings,
    SplitLine, SpreadOrder,
};
use std::fs;
use std::io::Write;
use std::sync::Arc;
use tauri_plugin_ieum_mobile::fs::HostFileBridge;
use tauri_plugin_ieum_mobile::scan::{HostScanBridge, NativeOcrBox, NativeOcrLine};

/// Builds a valid RGB PNG in memory without external fixtures.
fn make_png(width: u32, height: u32, mut pixel: impl FnMut(u32, u32) -> [u8; 3]) -> Vec<u8> {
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
    fn push_chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        let start = out.len();
        out.extend_from_slice(kind);
        out.extend_from_slice(data);
        let crc = crc32(&out[start..]);
        out.extend_from_slice(&crc.to_be_bytes());
    }

    let mut raw = Vec::with_capacity((height as usize) * (1 + (width as usize) * 3));
    for y in 0..height {
        raw.push(0);
        for x in 0..width {
            let [r, g, b] = pixel(x, y);
            raw.extend_from_slice(&[r, g, b]);
        }
    }
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
    encoder.write_all(&raw).unwrap();
    let compressed = encoder.finish().unwrap();

    let mut png = Vec::new();
    png.extend_from_slice(b"\x89PNG\r\n\x1a\n");
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]);
    push_chunk(&mut png, b"IHDR", &ihdr);
    push_chunk(&mut png, b"IDAT", &compressed);
    push_chunk(&mut png, b"IEND", &[]);
    png
}

/// Generates a real JPEG by passing a synthetic PNG through `scan_engine::render`.
fn make_jpeg(width: u32, height: u32, color: [u8; 3]) -> Vec<u8> {
    let png = make_png(width, height, |_, _| color);
    let out = scan_engine::render(
        &png,
        &SourceSettings::default(),
        &scan_engine::PageSettings {
            look: Look::Clear,
            ..Default::default()
        },
        Quality::Original,
    )
    .unwrap();
    out.bytes
}

#[test]
fn draft_creation_on_first_page_and_full_lifecycle() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().join("app-data");
    let cache = tmp.path().join("cache");
    let store = ScanDraftStore::new(app_data.clone(), None);
    let session_state = MobileScanState::new(cache.join("ieum-tmp/scan"));

    assert!(store.list().unwrap().is_empty());
    let usage = store.storage_usage().unwrap();
    assert_eq!(usage.draft_count, 0);
    assert_eq!(usage.total_bytes, 0);

    // Preparing incoming for a new draft must not create any directory until a file lands.
    let prepared = store.prepare_incoming(None).unwrap();
    assert!(!app_data.join("scan-drafts").join(&prepared.draft_id).exists());
    let empty_ingest = store
        .ingest_incoming(&prepared.draft_id, Some("Empty"), false)
        .unwrap();
    assert!(empty_ingest.draft.is_none());
    assert_eq!(empty_ingest.ingested_sources, 0);
    assert!(!app_data.join("scan-drafts").join(&prepared.draft_id).exists());

    // Import one page into the legacy temp scan session and move it into a new draft.
    let jpg1 = make_jpeg(64, 80, [240, 235, 220]);
    let imported = import_scan_image_impl(
        &session_state,
        None,
        &B64.encode(&jpg1),
        64,
        80,
        String::new(),
    )
    .unwrap();

    let created = store
        .add_from_session(
            &session_state,
            None,
            &imported.session_id,
            &[imported.page.page_id.clone()],
            Some("Invoice 01"),
            false,
        )
        .unwrap();
    assert_eq!(created.draft.format_version, 1);
    assert_eq!(created.draft.name, "Invoice 01");
    assert_eq!(created.draft.sources.len(), 1);
    assert_eq!(created.draft.sources[0].origin, DraftSourceOrigin::DocumentScanner);
    assert_eq!(created.draft.pages.len(), 1);
    assert_eq!(created.added_page_ids.len(), 1);
    let p1 = created.draft.pages[0].id.clone();

    // Default document-scanner page with Quality::Original returns exact passthrough bytes.
    let rendered = store
        .render_page(&created.draft.id, &p1, Quality::Original)
        .unwrap();
    assert!(rendered.diagnostics.passthrough);
    assert_eq!(B64.decode(&rendered.bytes_base64).unwrap(), jpg1);

    // Add a photo to the same draft.
    let png2 = make_png(80, 100, |x, y| {
        if x > 10 && x < 70 && y > 10 && y < 90 {
            [250, 250, 250]
        } else {
            [20, 20, 20]
        }
    });
    let appended = store
        .add_photo(Some(&created.draft.id), &png2, None, false, false)
        .unwrap();
    assert_eq!(appended.draft.pages.len(), 2);
    assert_eq!(appended.draft.sources[1].origin, DraftSourceOrigin::Photo);
    let p2 = appended.added_page_ids[0].clone();

    // Read untouched original source bytes.
    let src2 = store
        .read_source(&created.draft.id, &appended.draft.sources[1].id)
        .unwrap();
    assert_eq!(src2.mime, "image/png");
    assert_eq!(B64.decode(&src2.bytes_base64).unwrap(), png2);

    // Rename, reorder, edit page settings, batch rotate, and generate thumbnail.
    let renamed = store.rename(&created.draft.id, "Receipt Pack").unwrap();
    assert_eq!(renamed.name, "Receipt Pack");

    let reordered = store
        .reorder_pages(&created.draft.id, &[p2.clone(), p1.clone()])
        .unwrap();
    assert_eq!(reordered.pages[0].id, p2);
    assert_eq!(reordered.pages[1].id, p1);

    let quad = Quad {
        top_left: Point::new(0.1, 0.1),
        top_right: Point::new(0.9, 0.1),
        bottom_right: Point::new(0.9, 0.9),
        bottom_left: Point::new(0.1, 0.9),
    };
    let updated_p1 = store
        .update_page_settings(
            &created.draft.id,
            &p1,
            PageSettingsPatch {
                quad: Some(Some(quad)),
                fine_rotation: Some(1.5),
                rotation90: Some(Rotation90::Deg90),
                look: Some(Look::Gray),
                reset: None,
            },
        )
        .unwrap();
    let p1_view = updated_p1.pages.iter().find(|p| p.id == p1).unwrap();
    assert_eq!(p1_view.settings.look, Look::Gray);
    assert_eq!(p1_view.settings.rotation90, Rotation90::Deg90);
    assert_eq!(p1_view.settings.quad, Some(quad));

    // Modified page renders through scan-engine (non-passthrough) and writes cache.
    let rendered_gray = store
        .render_page(&created.draft.id, &p1, Quality::Compact)
        .unwrap();
    assert!(!rendered_gray.diagnostics.passthrough);
    let cache_dir = app_data
        .join("scan-drafts")
        .join(&created.draft.id)
        .join("cache");
    assert!(cache_dir.join(format!("{}.jpg", rendered_gray.cache_key)).exists());

    // Thumbnail renders and caches.
    let thumb = store.thumbnail(&created.draft.id, &p1, Some(128)).unwrap();
    assert!(!thumb.bytes_base64.is_empty());
    assert!(thumb.width <= 128 && thumb.height <= 128);

    // Batch rotate and clear quad.
    let batched = store
        .batch_update_pages(&created.draft.id, &[p1.clone(), p2.clone()], BatchPageOp::RotateCw90)
        .unwrap();
    assert_eq!(
        batched.pages.iter().find(|p| p.id == p1).unwrap().settings.rotation90,
        Rotation90::Deg180
    );
    assert_eq!(
        batched.pages.iter().find(|p| p.id == p2).unwrap().settings.rotation90,
        Rotation90::Deg90
    );

    // Reset page restores defaults (quad = None, rotation = 0, look = Original).
    let reset = store
        .update_page_settings(
            &created.draft.id,
            &p1,
            PageSettingsPatch {
                reset: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
    let p1_reset = reset.pages.iter().find(|p| p.id == p1).unwrap();
    assert_eq!(p1_reset.settings.look, Look::Original);
    assert_eq!(p1_reset.settings.rotation90, Rotation90::Deg0);
    assert_eq!(p1_reset.settings.quad, None);

    // Storage usage reflects the persisted draft; reopening from a fresh store instance works.
    let usage = store.storage_usage().unwrap();
    assert_eq!(usage.draft_count, 1);
    assert!(usage.total_bytes > 0);

    let fresh = ScanDraftStore::new(app_data.clone(), None);
    let listed = fresh.list().unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].name, "Receipt Pack");
    assert_eq!(listed[0].page_count, 2);
    assert!(listed[0].thumb_base64.is_some());

    // Delete single draft and verify cleanup.
    fresh.delete(&created.draft.id).unwrap();
    assert!(fresh.list().unwrap().is_empty());
    assert_eq!(fresh.storage_usage().unwrap().draft_count, 0);
}

#[test]
fn draft_locking_prevents_concurrent_open() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let jpg = make_jpeg(48, 48, [200, 200, 200]);
    let created = store.add_photo(None, &jpg, Some("Locked"), false, false).unwrap();

    let first = store.open(&created.draft.id, Some("screen-a"), None).unwrap();
    assert!(store.list().unwrap()[0].is_open);

    // A different owner cannot open the same draft concurrently.
    let conflict = store.open(&created.draft.id, Some("screen-b"), None).unwrap_err();
    assert_eq!(conflict.code, MobileErrorCode::InvalidArgument);
    assert_eq!(conflict.message_key, "mobile.scan.draftAlreadyOpen");

    // Re-opening with the same owner succeeds.
    let same_owner = store.open(&created.draft.id, Some("screen-a"), None).unwrap();
    assert_eq!(same_owner.lock_token, first.lock_token);

    // Closing releases the lock so another caller can open it.
    store.close(&created.draft.id, Some(&first.lock_token), None).unwrap();
    assert!(!store.list().unwrap()[0].is_open);
    let second = store.open(&created.draft.id, Some("screen-b"), None).unwrap();
    assert_ne!(second.lock_token, first.lock_token);
    store.close(&created.draft.id, Some(&second.lock_token), None).unwrap();
}

#[test]
fn hidden_temp_draft_excluded_from_list_and_deleted_on_close_and_startup() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);
    let jpg = make_jpeg(40, 40, [220, 220, 220]);

    // Visible draft.
    let visible = store.add_photo(None, &jpg, Some("Keep Me"), false, false).unwrap();

    // Hidden temp draft #1: deleted immediately on close.
    let temp1 = store.create_temp(Some("Insert Temp"), None, None).unwrap();
    store
        .add_photo(Some(&temp1.draft.id), &jpg, None, true, false)
        .unwrap();
    assert!(app_data.join("scan-drafts").join(&temp1.draft.id).exists());
    assert_eq!(store.list().unwrap().len(), 1);
    assert_eq!(store.storage_usage().unwrap().draft_count, 1);

    store.close(&temp1.draft.id, Some(&temp1.lock_token), None).unwrap();
    assert!(!app_data.join("scan-drafts").join(&temp1.draft.id).exists());

    // Hidden temp draft #2: left unclosed (simulating app crash) -> deleted on next startup.
    let temp2 = store.create_temp(Some("Crash Temp"), None, None).unwrap();
    store
        .add_photo(Some(&temp2.draft.id), &jpg, None, true, false)
        .unwrap();
    assert!(app_data.join("scan-drafts").join(&temp2.draft.id).exists());
    drop(store);

    let restarted = ScanDraftStore::new(app_data.clone(), None);
    assert!(!app_data.join("scan-drafts").join(&temp2.draft.id).exists());
    assert!(app_data.join("scan-drafts").join(&visible.draft.id).exists());
    assert_eq!(restarted.list().unwrap().len(), 1);
    assert_eq!(restarted.list().unwrap()[0].id, visible.draft.id);
}

#[test]
fn incoming_drop_zone_ingests_completed_shots_and_discards_incomplete() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);

    let target = store.prepare_incoming(None).unwrap();
    fs::create_dir_all(&target.incoming_dir).unwrap();

    let shot1 = make_jpeg(80, 60, [245, 245, 240]);
    let shot2 = make_jpeg(60, 80, [235, 240, 245]);

    fs::write(target.incoming_dir.join("cap-001.jpg"), &shot1).unwrap();
    fs::write(
        target.incoming_dir.join("cap-001.meta.json"),
        serde_json::json!({
            "origin": "book-camera",
            "settings": {
                "formatVersion": 1,
                "kind": "book",
                "layout": "spread",
                "split": { "topX": 0.5, "bottomX": 0.5 },
                "finger": true,
                "order": "left-first"
            },
            "possibleDuplicate": false
        })
        .to_string(),
    )
    .unwrap();

    fs::write(target.incoming_dir.join("cap-002.jpg"), &shot2).unwrap();
    fs::write(
        target.incoming_dir.join("cap-002.meta.json"),
        serde_json::json!({
            "origin": "book-camera",
            "settings": {
                "formatVersion": 1,
                "kind": "book",
                "layout": "single",
                "finger": true,
                "order": "left-first"
            },
            "possibleDuplicate": true
        })
        .to_string(),
    )
    .unwrap();

    // Incomplete / half-written files that must be discarded.
    fs::write(target.incoming_dir.join(".cap-003.jpg.tmp"), b"partial").unwrap();
    fs::write(target.incoming_dir.join("cap-004.part"), b"partial").unwrap();
    fs::write(target.incoming_dir.join("cap-005.jpg"), b"\xFF\xD8truncated").unwrap();

    let ingested = store
        .ingest_incoming(&target.draft_id, Some("Book Scan"), false)
        .unwrap();
    assert_eq!(ingested.ingested_sources, 2);
    assert_eq!(ingested.discarded_incomplete, 3);
    let draft = ingested.draft.expect("draft created from incoming shots");
    assert_eq!(draft.sources.len(), 2);
    assert_eq!(draft.pages.len(), 3);
    assert_eq!(draft.pages[0].part, PagePart::Left);
    assert_eq!(draft.pages[1].part, PagePart::Right);
    assert_eq!(draft.pages[0].settings.look, Look::Clear);
    assert_eq!(draft.pages[1].settings.look, Look::Clear);
    assert_eq!(draft.pages[2].part, PagePart::Whole);
    assert_eq!(draft.pages[2].settings.look, Look::Clear);
    assert!(draft.pages[2].flags.contains(&PageFlag::PossibleDuplicate));

    // Incoming folder is clean after ingestion.
    let remaining: Vec<_> = fs::read_dir(&target.incoming_dir).unwrap().collect();
    assert!(remaining.is_empty());

    // Simulate crash before return: completed incoming files without draft.json are recovered on list().
    let target2 = store.prepare_incoming(None).unwrap();
    fs::create_dir_all(&target2.incoming_dir).unwrap();
    fs::write(target2.incoming_dir.join("cap-001.jpg"), &shot1).unwrap();
    let restarted = ScanDraftStore::new(app_data, None);
    let listed = restarted.list().unwrap();
    assert_eq!(listed.len(), 2);
    assert!(listed.iter().any(|d| d.id == target2.draft_id && d.page_count == 1));
}

#[test]
fn ocr_cache_uses_engine_key_and_invalidates_on_page_edit() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let scan_bridge = HostScanBridge::new();
    let jpg = make_jpeg(64, 80, [255, 255, 255]);

    let created = store.add_photo(None, &jpg, Some("OCR Test"), false, false).unwrap();
    let draft_id = &created.draft.id;
    let page_id = &created.draft.pages[0].id;
    let expected_key = scan_engine::cache_key(
        &created.draft.sources[0].sha256,
        &created.draft.sources[0].settings,
        &created.draft.pages[0].settings,
    );

    let miss = store.read_ocr(draft_id, page_id).unwrap();
    assert!(!miss.hit);
    assert_eq!(miss.cache_key, expected_key);
    assert!(miss.lines.is_none());

    let line1 = NativeOcrLine {
        text: "Hello Scan".into(),
        box_rect: NativeOcrBox {
            x0: 0.1,
            y0: 0.7,
            x1: 0.5,
            y1: 0.8,
        },
        confidence: Some(0.96),
    };
    scan_bridge.push_ocr_result(Ok(vec![line1.clone()]));
    let first_ocr = store
        .recognize_page(draft_id, page_id, &scan_bridge, &["en-US".into()])
        .unwrap();
    assert!(!first_ocr.cached);
    assert_eq!(first_ocr.cache_key, expected_key);
    assert_eq!(first_ocr.lines, vec![line1.clone()]);
    assert_eq!(scan_bridge.recorded_ocr_calls().len(), 1);

    // Second call hits cache without invoking native OCR again.
    let second_ocr = store
        .recognize_page(draft_id, page_id, &scan_bridge, &["en-US".into()])
        .unwrap();
    assert!(second_ocr.cached);
    assert_eq!(second_ocr.lines, vec![line1.clone()]);
    assert_eq!(scan_bridge.recorded_ocr_calls().len(), 1);

    // Changing page look changes the cache key and invalidates OCR.
    store
        .update_page_settings(
            draft_id,
            page_id,
            PageSettingsPatch {
                look: Some(Look::Bw),
                ..Default::default()
            },
        )
        .unwrap();
    let after_edit = store.read_ocr(draft_id, page_id).unwrap();
    assert!(!after_edit.hit);
    assert_ne!(after_edit.cache_key, expected_key);

    // Direct write_ocr persists under the new key.
    let line2 = NativeOcrLine {
        text: "Updated".into(),
        ..line1
    };
    let written = store
        .write_ocr(draft_id, page_id, &[line2.clone()])
        .unwrap();
    assert_eq!(written.cache_key, after_edit.cache_key);
    let hit_again = store.read_ocr(draft_id, page_id).unwrap();
    assert!(hit_again.hit);
    assert_eq!(hit_again.lines.unwrap(), vec![line2]);
}

#[test]
fn source_settings_change_rebuilds_pages_and_cleans_dropped_ocr() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);
    let jpg = make_jpeg(100, 60, [250, 250, 250]);

    let created = store.add_photo(None, &jpg, Some("Book Switch"), false, false).unwrap();
    let draft_id = created.draft.id.clone();
    let source_id = created.draft.sources[0].id.clone();
    let p0 = created.draft.pages[0].id.clone();

    // Rotate page 90 deg before switching from Document/Single -> Book/Spread.
    store
        .update_page_settings(
            &draft_id,
            &p0,
            PageSettingsPatch {
                rotation90: Some(Rotation90::Deg90),
                ..Default::default()
            },
        )
        .unwrap();

    let spread = store
        .update_source_settings(
            &draft_id,
            &source_id,
            SourceSettings {
                kind: SourceKind::Book,
                layout: PageLayout::Spread,
                split: Some(SplitLine::vertical(0.5)),
                finger: true,
                order: SpreadOrder::LeftFirst,
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(spread.pages.len(), 2);
    assert_eq!(spread.pages[0].part, PagePart::Left);
    assert_eq!(spread.pages[1].part, PagePart::Right);
    // Switching Document -> Book adopts Clear look while keeping rotation on the existing page.
    assert_eq!(spread.pages[0].settings.rotation90, Rotation90::Deg90);
    assert_eq!(spread.pages[0].settings.look, Look::Clear);
    assert_eq!(spread.pages[1].settings.look, Look::Clear);

    // Left and right pages of the same source get distinct OCR cache keys.
    let sample_line = NativeOcrLine {
        text: "page".into(),
        box_rect: NativeOcrBox {
            x0: 0.1,
            y0: 0.1,
            x1: 0.4,
            y1: 0.2,
        },
        confidence: None,
    };
    let w_left = store
        .write_ocr(&draft_id, &spread.pages[0].id, &[sample_line.clone()])
        .unwrap();
    let w_right = store
        .write_ocr(&draft_id, &spread.pages[1].id, &[sample_line])
        .unwrap();
    assert_ne!(w_left.cache_key, w_right.cache_key);

    let ocr_dir = app_data.join("scan-drafts").join(&draft_id).join("ocr");
    assert_eq!(fs::read_dir(&ocr_dir).unwrap().count(), 2);

    // Changing spread order swaps page order.
    let swapped = store
        .update_source_settings(
            &draft_id,
            &source_id,
            SourceSettings {
                kind: SourceKind::Book,
                layout: PageLayout::Spread,
                split: Some(SplitLine::vertical(0.5)),
                finger: true,
                order: SpreadOrder::RightFirst,
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(swapped.pages[0].part, PagePart::Right);
    assert_eq!(swapped.pages[1].part, PagePart::Left);

    // Reducing layout Spread -> Single drops the extra page and cleans up stale OCR files.
    let single = store
        .update_source_settings(
            &draft_id,
            &source_id,
            SourceSettings {
                kind: SourceKind::Book,
                layout: PageLayout::Single,
                split: None,
                finger: false,
                order: SpreadOrder::LeftFirst,
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(single.pages.len(), 1);
    assert_eq!(single.pages[0].part, PagePart::Whole);
    assert_eq!(fs::read_dir(&ocr_dir).unwrap().count(), 0);
}

#[test]
fn exported_badge_clears_on_edit_and_recent_names_keep_latest_five() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let jpg = make_jpeg(40, 40, [210, 210, 210]);
    let created = store.add_photo(None, &jpg, Some("Quiz 1"), false, false).unwrap();
    assert!(created.draft.exported_at.is_none());

    let exported = store
        .mark_exported(&created.draft.id, Some("Math Worksheet 1"))
        .unwrap();
    assert!(exported.exported_at.is_some());

    // Any edit clears exported_at.
    let edited = store.rename(&created.draft.id, "Quiz 2").unwrap();
    assert!(edited.exported_at.is_none());

    // Record 6 more names (total 7) -> keeps latest 5, deduplicates on re-record.
    for name in ["A", "B", "C", "D", "E", "F"] {
        store.record_recent_name(name).unwrap();
    }
    assert_eq!(
        store.recent_names().unwrap(),
        vec!["F", "E", "D", "C", "B"]
    );
    store.record_recent_name("C").unwrap();
    assert_eq!(
        store.recent_names().unwrap(),
        vec!["C", "F", "E", "D", "B"]
    );

    // delete_all removes drafts but preserves recent export names.
    let del = store.delete_all().unwrap();
    assert_eq!(del.deleted_count, 1);
    assert!(del.freed_bytes > 0);
    assert_eq!(
        store.recent_names().unwrap(),
        vec!["C", "F", "E", "D", "B"]
    );
}

#[test]
fn handles_unknown_format_version_missing_source_and_corrupt_json() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);
    let jpg = make_jpeg(48, 48, [230, 230, 230]);

    // 1. Unknown formatVersion is refused on open and flagged in list.
    let future_dir = app_data.join("scan-drafts").join("future-draft");
    fs::create_dir_all(&future_dir).unwrap();
    fs::write(
        future_dir.join("draft.json"),
        r#"{"formatVersion":99,"name":"Future","createdAt":1,"updatedAt":2,"hidden":false,"sources":[],"pages":[]}"#,
    )
    .unwrap();
    let err = store.open("future-draft", None, None).unwrap_err();
    assert_eq!(err.message_key, "mobile.scan.draftUnsupportedVersion");

    // 2. Missing source file for one page lets open succeed with damaged flag and allows deleting it.
    let c = store.add_photo(None, &jpg, Some("Two Pages"), false, false).unwrap();
    let c2 = store
        .add_photo(Some(&c.draft.id), &jpg, None, false, false)
        .unwrap();
    let broken_source_file = c2.draft.sources[1].file.clone();
    let broken_page_id = c2.draft.pages[1].id.clone();
    let healthy_page_id = c2.draft.pages[0].id.clone();
    fs::remove_file(
        app_data
            .join("scan-drafts")
            .join(&c.draft.id)
            .join("sources")
            .join(&broken_source_file),
    )
    .unwrap();

    let opened = store.open(&c.draft.id, None, None).unwrap();
    assert!(opened.draft.has_damaged_pages);
    assert_eq!(opened.draft.damaged_page_ids, vec![broken_page_id.clone()]);
    assert!(!opened.draft.pages[0].damaged);
    assert!(opened.draft.pages[1].damaged);

    // Healthy page still renders; broken page fails with CorruptContainer.
    assert!(store.render_page(&c.draft.id, &healthy_page_id, Quality::Original).is_ok());
    let render_err = store
        .render_page(&c.draft.id, &broken_page_id, Quality::Original)
        .unwrap_err();
    assert_eq!(render_err.code, MobileErrorCode::CorruptContainer);

    // Deleting the damaged page clears has_damaged_pages.
    let cleaned = store.delete_pages(&c.draft.id, &[broken_page_id]).unwrap();
    assert!(!cleaned.has_damaged_pages);
    assert_eq!(cleaned.pages.len(), 1);
    store.close(&c.draft.id, Some(&opened.lock_token), None).unwrap();

    // 3. Unparseable draft.json with no salvageable images fails with CorruptContainer.
    let broken_dir = app_data.join("scan-drafts").join("corrupt-empty");
    fs::create_dir_all(&broken_dir).unwrap();
    fs::write(broken_dir.join("draft.json"), "{ not valid json").unwrap();
    let corrupt_err = store.open("corrupt-empty", None, None).unwrap_err();
    assert_eq!(corrupt_err.code, MobileErrorCode::CorruptContainer);
    assert_eq!(corrupt_err.message_key, "mobile.scan.draftCorrupt");

    // 4. Unparseable draft.json WITH a valid image in sources/ salvages the readable page.
    let salvage_dir = app_data.join("scan-drafts").join("corrupt-salvage");
    fs::create_dir_all(salvage_dir.join("sources")).unwrap();
    fs::write(salvage_dir.join("draft.json"), "{ broken").unwrap();
    fs::write(salvage_dir.join("sources").join("src-1.jpg"), &jpg).unwrap();
    let salvaged = store.open("corrupt-salvage", None, None).unwrap();
    assert!(!salvaged.draft.has_damaged_pages);
    assert!(salvaged.draft.damaged_page_ids.is_empty());
    assert_eq!(salvaged.draft.pages.len(), 1);
    assert!(!salvaged.draft.pages[0].damaged);
    store.close("corrupt-salvage", Some(&salvaged.lock_token), None).unwrap();

    // List contains all drafts with accurate unsupported/damaged flags.
    let listed = store.list().unwrap();
    assert!(listed.iter().any(|d| d.id == "future-draft" && d.unsupported_version));
    assert!(listed.iter().any(|d| d.id == "corrupt-empty" && d.damaged));
}

#[test]
fn startup_ieum_tmp_cleanup_preserves_drafts_and_marks_ios_backup_exclusion() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().join("app-data");
    let cache_dir = tmp.path().join("cache");
    let bridge = Arc::new(HostFileBridge::new());
    bridge.set_cache_dir(cache_dir.clone());

    let store = ScanDraftStore::new(app_data.clone(), Some(bridge.as_ref()));
    let drafts_root = app_data.join("scan-drafts");
    assert!(
        bridge.backup_excluded_paths().contains(&drafts_root),
        "scan-drafts directory must be excluded from iOS backup"
    );

    let jpg = make_jpeg(48, 48, [220, 225, 230]);
    let created = store.add_photo(None, &jpg, Some("Survives Temp Wipe"), false, false).unwrap();
    let incoming_file = drafts_root
        .join(&created.draft.id)
        .join("incoming")
        .join("pending.jpg");
    fs::create_dir_all(incoming_file.parent().unwrap()).unwrap();
    fs::write(&incoming_file, &jpg).unwrap();

    // Put a stale file inside <cache>/ieum-tmp/scan so we see temp cleanup actually ran.
    let stale_temp = cache_dir.join("ieum-tmp/scan/old-session/page-001.jpg");
    fs::create_dir_all(stale_temp.parent().unwrap()).unwrap();
    fs::write(&stale_temp, b"stale").unwrap();

    // Run both MobileScanState startup cleanup and HomeService temp cleanup.
    let _scan_state = MobileScanState::for_bridge(bridge.as_ref());
    assert!(!stale_temp.exists(), "ieum-tmp/scan must be wiped on startup");

    let file_service = Arc::new(MobileFileService::new(app_data.clone(), bridge.clone()).unwrap());
    let home = HomeService::new(file_service, "0.1.0").unwrap();
    let _ = home.clear_storage(ClearStorageKind::Temp, None).unwrap();

    // Draft, its source files, and its incoming files remain intact.
    assert!(drafts_root.join(&created.draft.id).join("draft.json").exists());
    assert!(incoming_file.exists());
    let listed = store.list().unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, created.draft.id);

    // delete_all removes draft subfolders while keeping scan-drafts/ root (preserving backup mark).
    store.delete_all().unwrap();
    assert!(drafts_root.is_dir());
}

#[test]
fn thumbnail_returns_diagnostics_persists_flags_and_preserves_possible_duplicate() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);

    // A blank flat white image has no text lines and no spine shadow, so in Book + Spread
    // without a manual split line `scan_engine::thumbnail` emits `dewarp_failed` & `split_failed`.
    let blank_jpg = make_jpeg(160, 120, [245, 245, 245]);
    let target = store.prepare_incoming(None).unwrap();
    fs::create_dir_all(&target.incoming_dir).unwrap();
    fs::write(target.incoming_dir.join("cap-001.jpg"), &blank_jpg).unwrap();
    fs::write(
        target.incoming_dir.join("cap-001.meta.json"),
        serde_json::json!({
            "origin": "book-camera",
            "settings": {
                "formatVersion": 1,
                "kind": "book",
                "layout": "spread",
                "finger": true,
                "order": "left-first"
            },
            "possibleDuplicate": true
        })
        .to_string(),
    )
    .unwrap();

    let ingested = store
        .ingest_incoming(&target.draft_id, Some("Book Flags"), false)
        .unwrap();
    let draft = ingested.draft.unwrap();
    let p0_id = draft.pages[0].id.clone();
    let src_id = draft.sources[0].id.clone();
    // Blank spread image fails spine detection on ingest -> falls back to 1 Single page with SplitFailed + PossibleDuplicate.
    assert_eq!(draft.pages.len(), 1);
    assert_eq!(draft.sources[0].settings.layout, PageLayout::Single);
    assert!(draft.sources[0].diagnostics.split_failed);
    assert!(draft.pages[0].flags.contains(&PageFlag::SplitFailed));
    assert!(draft.pages[0].flags.contains(&PageFlag::PossibleDuplicate));

    // Mark exported first so we also verify thumbnail flag hydration does not wipe exported_at.
    let exported = store.mark_exported(&draft.id, Some("Book Flags")).unwrap();
    assert!(exported.exported_at.is_some());

    // Calling thumbnail computes engine diagnostics in one pass and persists flags to draft.json.
    let thumb = store.thumbnail(&draft.id, &p0_id, Some(200)).unwrap();
    assert!(thumb.diagnostics.dewarp_failed);
    assert!(thumb.diagnostics.split_failed);
    assert!(thumb.flags.contains(&PageFlag::DewarpFailed));
    assert!(thumb.flags.contains(&PageFlag::SplitFailed));
    assert!(thumb.flags.contains(&PageFlag::PossibleDuplicate));

    // Reopening from a fresh store instance reads the persisted flags straight from draft.json.
    let fresh = ScanDraftStore::new(app_data, None);
    let reopened = fresh.open(&draft.id, None, None).unwrap();
    assert!(reopened.draft.exported_at.is_some());
    assert!(reopened.draft.pages[0].flags.contains(&PageFlag::DewarpFailed));
    assert!(reopened.draft.pages[0].flags.contains(&PageFlag::SplitFailed));
    assert!(
        reopened.draft.pages[0]
            .flags
            .contains(&PageFlag::PossibleDuplicate)
    );
    fresh
        .close(&draft.id, Some(&reopened.lock_token), None)
        .unwrap();

    // Switching back to Document + Single clears dewarp/split flags while preserving PossibleDuplicate.
    fresh
        .update_source_settings(
            &draft.id,
            &src_id,
            SourceSettings {
                kind: SourceKind::Document,
                layout: PageLayout::Single,
                split: None,
                finger: false,
                order: SpreadOrder::LeftFirst,
                ..Default::default()
            },
        )
        .unwrap();
    let thumb_doc = fresh.thumbnail(&draft.id, &p0_id, Some(200)).unwrap();
    assert!(!thumb_doc.diagnostics.dewarp_failed);
    assert!(!thumb_doc.diagnostics.split_failed);
    assert!(!thumb_doc.flags.contains(&PageFlag::DewarpFailed));
    assert!(!thumb_doc.flags.contains(&PageFlag::SplitFailed));
    assert!(thumb_doc.flags.contains(&PageFlag::PossibleDuplicate));
}

/// Generates a synthetic open book spread with a clear dark vertical spine gutter so
/// `scan_engine::detect_spine` succeeds.
fn make_detectable_spread_png(w: u32, h: u32) -> Vec<u8> {
    let center = w / 2;
    let bx0 = w / 16;
    let bx1 = w - bx0;
    let by0 = h / 12;
    let by1 = h - by0;
    make_png(w, h, |x, y| {
        if x < bx0 || x >= bx1 || y < by0 || y >= by1 {
            return [32, 36, 42];
        }
        let dist = x.abs_diff(center) as i32;
        let gutter = (w as i32 / 18).max(8);
        if dist < gutter {
            let shade = (110 + (dist * 130) / gutter).min(242) as u8;
            return [shade, shade.saturating_sub(2), shade.saturating_sub(4)];
        }
        [242, 240, 236]
    })
}

#[test]
fn spread_without_split_detects_spine_or_falls_back_to_single_on_ingest_and_update() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);

    // 1. Ingest with Spread + split=None on an image with a detectable spine -> saves split & creates 2 pages.
    let spread_png = make_detectable_spread_png(480, 320);
    let target = store.prepare_incoming(None).unwrap();
    fs::create_dir_all(&target.incoming_dir).unwrap();
    fs::write(target.incoming_dir.join("shot-1.png"), &spread_png).unwrap();
    fs::write(
        target.incoming_dir.join("shot-1.meta.json"),
        serde_json::json!({
            "origin": "book-camera",
            "settings": {
                "formatVersion": 1,
                "kind": "book",
                "layout": "spread",
                "split": null,
                "finger": true,
                "order": "left-first"
            },
            "possibleDuplicate": false
        })
        .to_string(),
    )
    .unwrap();
    let ok_ingest = store
        .ingest_incoming(&target.draft_id, Some("Detectable Spread"), false)
        .unwrap()
        .draft
        .unwrap();
    assert_eq!(ok_ingest.pages.len(), 2);
    assert_eq!(ok_ingest.sources[0].settings.layout, PageLayout::Spread);
    assert!(ok_ingest.sources[0].settings.split.is_some());
    assert!(!ok_ingest.sources[0].diagnostics.split_failed);

    // 2. update_source_settings with Spread + split=None on a blank image (no spine) -> falls back to Single + SplitFailed.
    let blank_jpg = make_jpeg(160, 120, [240, 240, 240]);
    let created = store
        .add_photo(None, &blank_jpg, Some("No Spine"), false, false)
        .unwrap();
    let draft_id = created.draft.id;
    let src_id = created.draft.sources[0].id.clone();

    let updated = store
        .update_source_settings(
            &draft_id,
            &src_id,
            SourceSettings {
                kind: SourceKind::Book,
                layout: PageLayout::Spread,
                split: None,
                finger: false,
                order: SpreadOrder::LeftFirst,
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(updated.pages.len(), 1);
    assert_eq!(updated.pages[0].part, PagePart::Whole);
    assert_eq!(updated.sources[0].settings.layout, PageLayout::Single);
    assert!(updated.sources[0].settings.split.is_none());
    assert!(updated.sources[0].diagnostics.split_failed);
    assert!(updated.pages[0].flags.contains(&PageFlag::SplitFailed));
}

#[test]
fn salvaged_corrupt_draft_persists_backup_and_supports_render_update_delete() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);
    let jpg1 = make_jpeg(64, 80, [220, 225, 230]);
    let jpg2 = make_jpeg(64, 80, [210, 215, 220]);

    let salvage_dir = app_data.join("scan-drafts").join("corrupt-usable");
    fs::create_dir_all(salvage_dir.join("sources")).unwrap();
    fs::write(salvage_dir.join("draft.json"), "{ corrupted payload").unwrap();
    fs::write(salvage_dir.join("sources").join("src-1.jpg"), &jpg1).unwrap();
    fs::write(salvage_dir.join("sources").join("src-2.jpg"), &jpg2).unwrap();

    let first_open = store.open("corrupt-usable", Some("owner-1"), None).unwrap();
    assert!(!first_open.draft.has_damaged_pages);
    assert!(first_open.draft.damaged_page_ids.is_empty());
    assert_eq!(first_open.draft.pages.len(), 2);
    let p1 = first_open.draft.pages[0].id.clone();
    let p2 = first_open.draft.pages[1].id.clone();

    // Original corrupt draft.json is backed up as draft.json.corrupt, and draft.json is rewritten validly.
    let backup = fs::read_to_string(salvage_dir.join("draft.json.corrupt")).unwrap();
    assert_eq!(backup, "{ corrupted payload");

    // Reopening returns identical stable page IDs.
    store
        .close("corrupt-usable", Some(&first_open.lock_token), None)
        .unwrap();
    let second_open = store.open("corrupt-usable", Some("owner-1"), None).unwrap();
    assert_eq!(second_open.draft.pages[0].id, p1);
    assert_eq!(second_open.draft.pages[1].id, p2);

    // Render, update, and delete all succeed on the salvaged draft.
    let rendered = store
        .render_page("corrupt-usable", &p1, Quality::Original)
        .unwrap();
    assert!(!rendered.bytes_base64.is_empty());

    let updated = store
        .update_page_settings(
            "corrupt-usable",
            &p1,
            PageSettingsPatch {
                look: Some(Look::Gray),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(updated.pages[0].settings.look, Look::Gray);

    let after_del = store.delete_pages("corrupt-usable", &[p2]).unwrap();
    assert_eq!(after_del.pages.len(), 1);
    assert_eq!(after_del.pages[0].id, p1);
    store
        .close("corrupt-usable", Some(&second_open.lock_token), None)
        .unwrap();
}

#[test]
fn metadata_health_defers_decode_until_render_and_flags_empty_or_missing() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);
    let jpg = make_jpeg(64, 80, [230, 230, 230]);

    let created = store
        .add_photo(None, &jpg, Some("Lazy Decode"), false, false)
        .unwrap();
    let draft_id = created.draft.id.clone();
    let page_id = created.draft.pages[0].id.clone();
    let src_file = app_data
        .join("scan-drafts")
        .join(&draft_id)
        .join("sources")
        .join(&created.draft.sources[0].file);

    // Overwrite source with non-empty garbage bytes: metadata still sees size > 0 and stored dims,
    // deferring full decode until render_page().
    fs::write(&src_file, b"not-a-valid-image-but-non-empty").unwrap();
    let listed = store.list().unwrap();
    assert_eq!(listed.len(), 1);
    assert!(!listed[0].damaged);

    let opened = store.open(&draft_id, None, None).unwrap();
    assert!(!opened.draft.has_damaged_pages);
    assert_eq!(opened.draft.pages[0].width, 64);
    assert_eq!(opened.draft.pages[0].height, 80);

    // Render catches the corrupt content.
    let render_err = store
        .render_page(&draft_id, &page_id, Quality::Original)
        .unwrap_err();
    assert_eq!(render_err.code, MobileErrorCode::InvalidArgument);

    // Truncating to 0 bytes IS flagged damaged by metadata check immediately.
    fs::write(&src_file, b"").unwrap();
    let listed_empty = store.list().unwrap();
    assert!(listed_empty[0].damaged);
    store
        .close(&draft_id, Some(&opened.lock_token), None)
        .unwrap();
}

#[test]
fn adopt_session_clears_stale_locks_and_close_requires_matching_token() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);
    let jpg = make_jpeg(48, 48, [215, 215, 215]);
    let created = store
        .add_photo(None, &jpg, Some("Session Lock"), false, false)
        .unwrap();

    // Open in renderer session "nonce-1".
    let open1 = store
        .open(&created.draft.id, Some("flow-1"), Some("nonce-1"))
        .unwrap();

    // Close without token or with wrong token or wrong session must fail and keep lock intact.
    assert_eq!(
        store.close(&created.draft.id, None, None).unwrap_err().message_key,
        "mobile.scan.invalidLockToken"
    );
    assert_eq!(
        store
            .close(&created.draft.id, Some("wrong-token"), Some("nonce-1"))
            .unwrap_err()
            .message_key,
        "mobile.scan.invalidLockToken"
    );
    assert_eq!(
        store
            .close(&created.draft.id, Some(&open1.lock_token), Some("nonce-2"))
            .unwrap_err()
            .message_key,
        "mobile.scan.invalidLockToken"
    );
    assert!(store.list().unwrap()[0].is_open);

    // Also open a hidden temp draft in "nonce-1" and ensure wrong-token close does not delete it.
    let temp = store
        .create_temp(Some("Temp"), Some("flow-2"), Some("nonce-1"))
        .unwrap();
    assert!(store.close(&temp.draft.id, None, None).is_err());
    assert!(app_data.join("scan-drafts").join(&temp.draft.id).exists());

    // Simulate renderer reload adopting "nonce-2": stale "nonce-1" locks are released and temp draft cleaned up.
    let adopted = store.adopt_session("nonce-2").unwrap();
    assert_eq!(adopted.released_count, 2);
    assert!(!store.list().unwrap()[0].is_open);
    assert!(!app_data.join("scan-drafts").join(&temp.draft.id).exists());

    // Now session "nonce-2" can open the draft, and a repeated adopt("nonce-2") keeps its lock.
    let open2 = store
        .open(&created.draft.id, Some("flow-1"), Some("nonce-2"))
        .unwrap();
    let keep = store.adopt_session("nonce-2").unwrap();
    assert_eq!(keep.released_count, 0);
    assert!(store.list().unwrap()[0].is_open);

    // Matching token + session closes cleanly.
    store
        .close(&created.draft.id, Some(&open2.lock_token), Some("nonce-2"))
        .unwrap();
    assert!(!store.list().unwrap()[0].is_open);
}

#[test]
fn editing_page_prunes_stale_render_and_thumbnail_cache_files() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);
    let jpg = make_jpeg(80, 100, [235, 235, 235]);

    let created = store
        .add_photo(None, &jpg, Some("Cache Prune"), false, false)
        .unwrap();
    let draft_id = created.draft.id;
    let page_id = created.draft.pages[0].id.clone();
    let cache_dir = app_data.join("scan-drafts").join(&draft_id).join("cache");

    // Generate both a full render (non-passthrough Balanced) and a thumbnail.
    let r1 = store
        .render_page(&draft_id, &page_id, Quality::Balanced)
        .unwrap();
    let _t1 = store.thumbnail(&draft_id, &page_id, Some(160)).unwrap();
    let old_render_file = cache_dir.join(format!("{}.jpg", r1.cache_key));
    assert!(old_render_file.exists());
    let before_count = fs::read_dir(&cache_dir).unwrap().count();
    assert!(before_count >= 4, "expected render + thumb + diag files");

    // Change page look -> previous render and thumb cache files are pruned.
    store
        .update_page_settings(
            &draft_id,
            &page_id,
            PageSettingsPatch {
                look: Some(Look::Gray),
                ..Default::default()
            },
        )
        .unwrap();
    assert!(
        !old_render_file.exists(),
        "stale render cache must be removed on page edit"
    );
    assert_eq!(
        fs::read_dir(&cache_dir).unwrap().count(),
        0,
        "all obsolete cache files for the edited page must be removed"
    );
}

#[test]
fn incoming_files_are_sorted_by_numeric_order() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let target = store.prepare_incoming(None).unwrap();
    fs::create_dir_all(&target.incoming_dir).unwrap();

    // Distinct widths so we can verify exact ingestion order.
    let img_2 = make_jpeg(40, 60, [200, 200, 200]);
    let img_10 = make_jpeg(50, 60, [205, 205, 205]);
    let img_9999 = make_jpeg(60, 60, [210, 210, 210]);
    let img_10000 = make_jpeg(70, 60, [215, 215, 215]);

    fs::write(target.incoming_dir.join("shot-10000.jpg"), &img_10000).unwrap();
    fs::write(target.incoming_dir.join("shot-9999.jpg"), &img_9999).unwrap();
    fs::write(target.incoming_dir.join("shot-10.jpg"), &img_10).unwrap();
    fs::write(target.incoming_dir.join("shot-2.jpg"), &img_2).unwrap();

    let draft = store
        .ingest_incoming(&target.draft_id, Some("Ordered"), false)
        .unwrap()
        .draft
        .unwrap();
    let widths: Vec<u32> = draft.pages.iter().map(|p| p.width).collect();
    assert_eq!(widths, vec![40, 50, 60, 70]);
}

#[test]
fn update_page_settings_rejects_bowtie_quad_via_shared_engine_validator() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let jpg = make_jpeg(80, 100, [230, 230, 230]);
    let created = store
        .add_photo(None, &jpg, Some("Bowtie"), false, false)
        .unwrap();

    let bowtie = Quad {
        top_left: Point::new(0.1, 0.1),
        top_right: Point::new(0.9, 0.8),
        bottom_right: Point::new(0.9, 0.1),
        bottom_left: Point::new(0.1, 0.5),
    };
    let err = store
        .update_page_settings(
            &created.draft.id,
            &created.draft.pages[0].id,
            PageSettingsPatch {
                quad: Some(Some(bowtie)),
                ..Default::default()
            },
        )
        .unwrap_err();
    assert_eq!(err.code, MobileErrorCode::InvalidArgument);
    assert_eq!(err.message_key, "mobile.scan.invalidSetting");
}

#[test]
fn list_does_not_ingest_active_incoming_or_delete_camera_tmp_files() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let target = store.prepare_incoming(None).unwrap();
    fs::create_dir_all(&target.incoming_dir).unwrap();

    let tmp_shot = target.incoming_dir.join(".shot-0001.jpg.tmp");
    fs::write(&tmp_shot, b"camera-writing-in-progress").unwrap();

    // list() while camera is writing must leave the incoming dir and .tmp file untouched.
    let listed = store.list().unwrap();
    assert!(listed.is_empty());
    assert!(
        tmp_shot.exists(),
        "list() must never delete an active camera .tmp file"
    );
    assert!(target.incoming_dir.is_dir());
}

#[test]
fn deleting_last_page_removes_draft_and_startup_cleans_zero_page_drafts() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);
    let jpg = make_jpeg(48, 48, [225, 225, 225]);

    let created = store
        .add_photo(None, &jpg, Some("One Page"), false, false)
        .unwrap();
    let draft_id = created.draft.id.clone();
    let page_id = created.draft.pages[0].id.clone();
    let _opened = store.open(&draft_id, Some("flow"), Some("s1")).unwrap();

    let res = store.delete_pages(&draft_id, &[page_id]).unwrap();
    assert!(res.draft_deleted);
    assert!(res.pages.is_empty());
    assert!(!app_data.join("scan-drafts").join(&draft_id).exists());
    assert!(store.list().unwrap().is_empty());

    // Pre-existing 0-page valid draft is hidden from list() and swept on startup,
    // while unsupported-version drafts are preserved.
    let zero_dir = app_data.join("scan-drafts").join("zero-page-draft");
    fs::create_dir_all(&zero_dir).unwrap();
    fs::write(
        zero_dir.join("draft.json"),
        r#"{"formatVersion":1,"name":"Empty","createdAt":1,"updatedAt":2,"hidden":false,"sources":[],"pages":[]}"#,
    )
    .unwrap();
    let future_dir = app_data.join("scan-drafts").join("future-keep");
    fs::create_dir_all(&future_dir).unwrap();
    fs::write(
        future_dir.join("draft.json"),
        r#"{"formatVersion":99,"name":"Future","createdAt":1,"updatedAt":2,"hidden":false,"sources":[],"pages":[]}"#,
    )
    .unwrap();

    let listed = store.list().unwrap();
    assert!(!listed.iter().any(|d| d.id == "zero-page-draft"));
    assert!(listed.iter().any(|d| d.id == "future-keep"));

    let restarted = ScanDraftStore::new(app_data, None);
    assert!(!zero_dir.exists(), "startup must sweep 0-page valid drafts");
    assert!(
        future_dir.exists(),
        "startup must not sweep unknown-version drafts"
    );
    assert_eq!(restarted.list().unwrap().len(), 1);
}

#[test]
fn draft_stage_jpeg_output_chains_into_page_save_share_and_zip_export() {
    use std::io::Read;

    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().join("app-data");
    let cache = tmp.path().join("cache");
    let store = ScanDraftStore::new(app_data, None);
    let session_state = MobileScanState::new(cache.join("ieum-tmp/scan"));
    let file_bridge = HostFileBridge::new();

    // Page 1: PNG source (tests PNG -> JPEG transcode on Original quality).
    let png1 = make_png(80, 100, |_, _| [235, 240, 245]);
    // Page 2: JPEG source with Look::Gray edit.
    let jpg2 = make_jpeg(100, 80, [220, 210, 200]);

    let c1 = store
        .add_photo(None, &png1, Some("Export Pack"), false, false)
        .unwrap();
    let draft_id = c1.draft.id;
    let p1 = c1.added_page_ids[0].clone();
    let c2 = store
        .add_photo(Some(&draft_id), &jpg2, None, false, false)
        .unwrap();
    let p2 = c2.added_page_ids[0].clone();
    store
        .update_page_settings(
            &draft_id,
            &p2,
            PageSettingsPatch {
                look: Some(Look::Gray),
                ..Default::default()
            },
        )
        .unwrap();

    // Stage both pages into the same MobileScanState export session.
    let staged1 = store
        .stage_jpeg_output(&session_state, &draft_id, &p1, Quality::Original, None)
        .unwrap();
    assert!(staged1.size_bytes > 0);
    let staged2 = store
        .stage_jpeg_output(
            &session_state,
            &draft_id,
            &p2,
            Quality::Balanced,
            Some(&staged1.session_id),
        )
        .unwrap();
    assert_eq!(staged2.session_id, staged1.session_id);
    assert!(staged2.size_bytes > 0);

    // Individual save and share work on the staged pages.
    let saved_p1 = save_scan_page_copy(
        &session_state,
        &file_bridge,
        &staged1.session_id,
        &staged1.page_id,
        "export-01.jpg",
    )
    .unwrap();
    assert_eq!(saved_p1.name, "export-01.jpg");

    share_scan_page(
        &session_state,
        &file_bridge,
        &staged1.session_id,
        &staged1.page_id,
        "export-01.jpg",
    )
    .unwrap();
    let shared_p1 = file_bridge.last_shared_meta().unwrap();
    assert_eq!(shared_p1.1, "image/jpeg");
    assert_eq!(
        &shared_p1.2[..2],
        &[0xFF, 0xD8],
        "PNG source staged as JPEG must be valid JPEG bytes"
    );

    // ZIP export chains directly on the same session_id + staged page IDs.
    let entries = vec![
        ScanZipPageEntry {
            page_id: staged1.page_id.clone(),
            entry_name: "export-01.jpg".into(),
        },
        ScanZipPageEntry {
            page_id: staged2.page_id.clone(),
            entry_name: "export-02.jpg".into(),
        },
    ];
    export_scan_pages_zip(
        &session_state,
        &file_bridge,
        &staged1.session_id,
        &entries,
        "export.zip",
        "share",
    )
    .unwrap();
    let shared_zip = file_bridge.last_shared_meta().unwrap();
    assert_eq!(shared_zip.0, "export.zip");
    assert_eq!(shared_zip.1, "application/zip");
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(&shared_zip.2)).unwrap();
    assert_eq!(archive.len(), 2);
    let mut buf1 = Vec::new();
    archive.by_name("export-01.jpg").unwrap().read_to_end(&mut buf1).unwrap();
    assert_eq!(&buf1[..2], &[0xFF, 0xD8]);
    let mut buf2 = Vec::new();
    archive.by_name("export-02.jpg").unwrap().read_to_end(&mut buf2).unwrap();
    assert_eq!(&buf2[..2], &[0xFF, 0xD8]);

    session_state.discard_session(&staged1.session_id).unwrap();
}

#[test]
fn concurrent_render_does_not_block_other_draft_operations() {
    let tmp = tempfile::tempdir().unwrap();
    let store = Arc::new(ScanDraftStore::new(tmp.path().to_path_buf(), None));
    let large_png = make_png(1200, 1600, |x, y| {
        let v = if (x + y) % 16 < 4 { 40 } else { 235 };
        [v, v, v]
    });
    let small_jpg = make_jpeg(64, 80, [220, 220, 220]);

    let d1 = store
        .add_photo(None, &large_png, Some("Heavy"), false, false)
        .unwrap();
    let d2 = store
        .add_photo(None, &small_jpg, Some("Quick"), false, false)
        .unwrap();
    let d1_id = d1.draft.id.clone();
    let p1_id = d1.draft.pages[0].id.clone();
    let d2_id = d2.draft.id.clone();
    store
        .update_page_settings(
            &d1_id,
            &p1_id,
            PageSettingsPatch {
                look: Some(Look::Clear),
                ..Default::default()
            },
        )
        .unwrap();

    let s1 = store.clone();
    let handle = std::thread::spawn(move || {
        s1.render_page(&d1_id, &p1_id, Quality::Original).unwrap()
    });

    // While draft 1 renders, draft 2 rename and recent_names succeed concurrently without deadlock.
    let renamed = store.rename(&d2_id, "Quick Renamed").unwrap();
    assert_eq!(renamed.name, "Quick Renamed");
    let recents = store.record_recent_name("Quick Renamed").unwrap();
    assert_eq!(recents, vec!["Quick Renamed"]);

    let rendered = handle.join().unwrap();
    assert!(!rendered.bytes_base64.is_empty());
}

#[test]
fn ingest_crash_recovery_preserves_pages_at_every_stage_and_recovers_orphan_sources() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);

    let img1 = make_jpeg(64, 80, [220, 230, 240]);
    let img2 = make_jpeg(72, 90, [210, 220, 230]);
    let img3 = make_jpeg(80, 96, [200, 215, 225]);

    // Stage A: Crash after copying incoming/cap-001.jpg to sources/src-partial.jpg,
    // BEFORE draft.json was written and before incoming/ was cleaned.
    let target_a = store.prepare_incoming(None).unwrap();
    let dir_a = app_data.join("scan-drafts").join(&target_a.draft_id);
    fs::create_dir_all(&target_a.incoming_dir).unwrap();
    fs::create_dir_all(dir_a.join("sources")).unwrap();
    fs::write(target_a.incoming_dir.join("cap-001.jpg"), &img1).unwrap();
    fs::write(
        target_a.incoming_dir.join("cap-001.meta.json"),
        serde_json::json!({
            "origin": "book-camera",
            "settings": {
                "formatVersion": 1,
                "kind": "book",
                "layout": "single",
                "finger": true,
                "order": "left-first"
            },
            "possibleDuplicate": false
        })
        .to_string(),
    )
    .unwrap();
    fs::write(dir_a.join("sources").join("src-partial.jpg"), &img1).unwrap();

    let opened_a = store.open(&target_a.draft_id, None, None).unwrap();
    assert_eq!(
        opened_a.draft.pages.len(),
        1,
        "reopening after crash between copy and draft.json write must not lose or duplicate the shot"
    );
    assert_eq!(opened_a.draft.sources[0].origin, DraftSourceOrigin::BookCamera);
    assert_eq!(opened_a.draft.sources[0].settings.kind, SourceKind::Book);
    assert_eq!(
        fs::read_dir(dir_a.join("sources")).unwrap().count(),
        1,
        "adopted orphan source must not leave a duplicate file in sources/"
    );
    assert_eq!(
        fs::read_dir(&target_a.incoming_dir).unwrap().count(),
        0,
        "incoming/ must be cleaned after recovery"
    );
    store
        .close(&target_a.draft_id, Some(&opened_a.lock_token), None)
        .unwrap();

    // Stage B: Crash AFTER draft.json was written (with pendingIncomingCleanup),
    // BEFORE incoming/cap-002.jpg was removed.
    let created_b = store.add_photo(None, &img1, Some("Crash B"), false, false).unwrap();
    let dir_b = app_data.join("scan-drafts").join(&created_b.draft.id);
    let incoming_b = dir_b.join("incoming");
    fs::create_dir_all(&incoming_b).unwrap();
    fs::write(incoming_b.join("cap-002.jpg"), &img2).unwrap();
    let ingested_b = store
        .ingest_incoming(&created_b.draft.id, None, false)
        .unwrap();
    assert_eq!(ingested_b.draft.as_ref().unwrap().pages.len(), 2);
    // Re-create incoming/cap-002.jpg and record it in pendingIncomingCleanup to simulate
    // a crash right after draft.json committed and before incoming cleanup ran.
    fs::write(incoming_b.join("cap-002.jpg"), &img2).unwrap();
    let mut raw_json: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(dir_b.join("draft.json")).unwrap()).unwrap();
    let img2_sha = ingested_b.draft.as_ref().unwrap().sources[1].sha256.clone();
    raw_json["pendingIncomingCleanup"] = serde_json::json!([
        { "file": "cap-002.jpg", "sha256": img2_sha }
    ]);
    fs::write(
        dir_b.join("draft.json"),
        serde_json::to_vec_pretty(&raw_json).unwrap(),
    )
    .unwrap();

    let opened_b = store.open(&created_b.draft.id, None, None).unwrap();
    assert_eq!(
        opened_b.draft.pages.len(),
        2,
        "reopening after crash between draft.json write and incoming cleanup must not duplicate"
    );
    assert_eq!(fs::read_dir(&incoming_b).unwrap().count(), 0);
    store
        .close(&created_b.draft.id, Some(&opened_b.lock_token), None)
        .unwrap();

    // Stage C: Valid draft.json with 1 page, plus an orphan source file in sources/ not listed
    // in draft.json (incoming/ already empty) -> open() recovers the orphan into draft.json.
    let created_c = store.add_photo(None, &img1, Some("Orphan C"), false, false).unwrap();
    let dir_c = app_data.join("scan-drafts").join(&created_c.draft.id);
    fs::write(dir_c.join("sources").join("src-orphan2.jpg"), &img2).unwrap();

    let opened_c = store.open(&created_c.draft.id, None, None).unwrap();
    assert_eq!(
        opened_c.draft.pages.len(),
        2,
        "orphan file in sources/ must be recovered on open()"
    );
    assert!(
        store
            .render_page(&created_c.draft.id, &opened_c.draft.pages[1].id, Quality::Original)
            .is_ok()
    );
    store
        .close(&created_c.draft.id, Some(&opened_c.lock_token), None)
        .unwrap();

    // Stage D: Missing draft.json, empty incoming/, valid orphan in sources/ -> open() recovers it.
    let dir_d = app_data.join("scan-drafts").join("orphan-no-json");
    fs::create_dir_all(dir_d.join("sources")).unwrap();
    fs::write(dir_d.join("sources").join("src-orphan3.jpg"), &img3).unwrap();
    let opened_d = store.open("orphan-no-json", None, None).unwrap();
    assert_eq!(opened_d.draft.pages.len(), 1);
    assert!(!opened_d.draft.has_damaged_pages);
    store
        .close("orphan-no-json", Some(&opened_d.lock_token), None)
        .unwrap();
}

#[test]
fn delete_and_delete_all_respect_open_locks_and_active_incoming_temp() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);
    let jpg = make_jpeg(48, 48, [220, 220, 220]);

    let d_open = store.add_photo(None, &jpg, Some("Open Draft"), false, false).unwrap();
    let d_cam = store.add_photo(None, &jpg, Some("Camera Draft"), false, false).unwrap();
    let d_idle = store.add_photo(None, &jpg, Some("Idle Draft"), false, false).unwrap();

    // Lock d_open and put an active camera temp file in d_cam/incoming/.
    let opened = store.open(&d_open.draft.id, Some("flow-1"), Some("s1")).unwrap();
    let cam_incoming = app_data
        .join("scan-drafts")
        .join(&d_cam.draft.id)
        .join("incoming");
    fs::create_dir_all(&cam_incoming).unwrap();
    let cam_tmp = cam_incoming.join(".cap-001.jpg.tmp");
    fs::write(&cam_tmp, b"writing-now").unwrap();

    // Single delete refuses both locked and capturing drafts without touching disk.
    let err_open = store.delete(&d_open.draft.id).unwrap_err();
    assert_eq!(err_open.code, MobileErrorCode::InvalidArgument);
    assert_eq!(err_open.message_key, "mobile.scan.draftAlreadyOpen");
    assert!(app_data.join("scan-drafts").join(&d_open.draft.id).exists());

    let err_cam = store.delete(&d_cam.draft.id).unwrap_err();
    assert_eq!(err_cam.code, MobileErrorCode::InvalidArgument);
    assert_eq!(err_cam.message_key, "mobile.scan.draftBusy");
    assert!(cam_tmp.exists());

    // delete_all deletes only the idle draft and reports skipped_count = 2.
    let partial = store.delete_all().unwrap();
    assert_eq!(partial.deleted_count, 1);
    assert!(partial.freed_bytes > 0);
    assert_eq!(partial.skipped_count, 2);
    assert!(!app_data.join("scan-drafts").join(&d_idle.draft.id).exists());
    assert!(app_data.join("scan-drafts").join(&d_open.draft.id).exists());
    assert!(app_data.join("scan-drafts").join(&d_cam.draft.id).exists());

    // Calling delete_all again while both remain busy deletes 0 and skips 2.
    let all_busy = store.delete_all().unwrap();
    assert_eq!(all_busy.deleted_count, 0);
    assert_eq!(all_busy.freed_bytes, 0);
    assert_eq!(all_busy.skipped_count, 2);

    // Releasing the lock and removing the temp file allows deletion.
    store
        .close(&d_open.draft.id, Some(&opened.lock_token), Some("s1"))
        .unwrap();
    fs::remove_file(&cam_tmp).unwrap();

    let final_del = store.delete_all().unwrap();
    assert_eq!(final_del.deleted_count, 2);
    assert_eq!(final_del.skipped_count, 0);
    assert!(store.list().unwrap().is_empty());
}

#[test]
fn salvaged_corrupt_draft_maintains_has_damaged_pages_and_ids_invariant() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);
    let jpg = make_jpeg(64, 80, [225, 225, 225]);

    // Case 1: Corrupt draft.json where ALL source images are readable -> has_damaged_pages=false, damaged_page_ids=[]
    let clean_dir = app_data.join("scan-drafts").join("salvage-clean");
    fs::create_dir_all(clean_dir.join("sources")).unwrap();
    fs::write(clean_dir.join("draft.json"), "{ broken").unwrap();
    fs::write(clean_dir.join("sources").join("src-1.jpg"), &jpg).unwrap();

    let clean = store.open("salvage-clean", None, None).unwrap();
    assert_eq!(clean.draft.pages.len(), 1);
    assert!(!clean.draft.has_damaged_pages);
    assert!(clean.draft.damaged_page_ids.is_empty());
    store
        .close("salvage-clean", Some(&clean.lock_token), None)
        .unwrap();

    // Case 2: Corrupt draft.json with 1 readable image and 1 broken image -> has_damaged_pages=true
    // AND damaged_page_ids contains the broken page's ID.
    let mixed_dir = app_data.join("scan-drafts").join("salvage-mixed");
    fs::create_dir_all(mixed_dir.join("sources")).unwrap();
    fs::write(mixed_dir.join("draft.json"), "{ broken").unwrap();
    fs::write(mixed_dir.join("sources").join("src-1.jpg"), &jpg).unwrap();
    fs::write(mixed_dir.join("sources").join("src-2.jpg"), b"\xFF\xD8corrupt").unwrap();

    let mixed = store.open("salvage-mixed", None, None).unwrap();
    assert_eq!(mixed.draft.pages.len(), 2);
    assert!(mixed.draft.has_damaged_pages);
    assert_eq!(mixed.draft.damaged_page_ids.len(), 1);
    let bad_id = mixed.draft.damaged_page_ids[0].clone();
    assert!(mixed.draft.pages.iter().any(|p| p.id == bad_id && p.damaged));
    assert!(mixed.draft.pages.iter().any(|p| p.id != bad_id && !p.damaged));

    // Deleting the damaged page clears has_damaged_pages and damaged_page_ids.
    let cleaned = store.delete_pages("salvage-mixed", &[bad_id]).unwrap();
    assert!(!cleaned.has_damaged_pages);
    assert!(cleaned.damaged_page_ids.is_empty());
    assert_eq!(cleaned.pages.len(), 1);
    store
        .close("salvage-mixed", Some(&mixed.lock_token), None)
        .unwrap();
}
