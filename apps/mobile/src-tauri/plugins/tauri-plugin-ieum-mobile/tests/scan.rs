use tauri_plugin_ieum_mobile::scan::{
    BookCameraCaptureMode, BookCameraLaunchRequest, BookCameraLayout, BookCameraSettings,
    BookSpreadOrder, HostScanBridge, MockBookCameraOutcome, MockScannedPage, NativeOcrBox,
    NativeOcrLine, NativeScanBridge, NativeScanError, NativeScanErrorKind, ScanCapability,
    normalize_android_box,
};

#[test]
fn host_scan_bridge_defaults_to_unsupported_desktop() {
    let bridge = HostScanBridge::new();
    let cap = bridge.check_capability().unwrap();
    assert_eq!(cap.platform, "desktop");
    assert!(!cap.scanner_supported);
    assert!(!cap.ocr_supported);
    assert!(!cap.uses_ml_kit);
    assert!(!cap.has_camera);
    assert_eq!(cap.unavailable_reason.as_deref(), Some("unsupportedPlatform"));
}

#[test]
fn scan_capability_serializes_has_camera_and_defaults_false_when_omitted() {
    let cap = ScanCapability {
        platform: "android".into(),
        scanner_supported: false,
        ocr_supported: false,
        korean_ocr_supported: false,
        uses_ml_kit: true,
        has_camera: true,
        unavailable_reason: Some("noGooglePlayServices".into()),
    };
    let json = serde_json::to_value(&cap).unwrap();
    assert_eq!(json["hasCamera"], serde_json::json!(true));

    let legacy: ScanCapability = serde_json::from_str(
        r#"{"platform":"ios","scannerSupported":true,"ocrSupported":true,"koreanOcrSupported":true,"usesMlKit":false}"#,
    )
    .unwrap();
    assert!(!legacy.has_camera);
}

#[test]
fn host_scan_bridge_writes_pages_and_runs_ocr() {
    let tmp = std::env::temp_dir().join(format!("ieum-scan-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    let bridge = HostScanBridge::new();
    bridge.set_capability(ScanCapability {
        platform: "android".into(),
        scanner_supported: true,
        ocr_supported: true,
        korean_ocr_supported: true,
        uses_ml_kit: true,
        has_camera: true,
        unavailable_reason: None,
    });
    bridge.push_scanner_result(Ok(vec![
        MockScannedPage {
            bytes: vec![0xFF, 0xD8, 0xFF, 0xD9],
            width: 1240,
            height: 1754,
            thumb_base64: "AQID".into(),
        },
        MockScannedPage {
            bytes: vec![0xFF, 0xD8, 0xFF, 0xE0],
            width: 1240,
            height: 1754,
            thumb_base64: "BAUG".into(),
        },
    ]));
    let pages = bridge.launch_scanner(&tmp, 1).unwrap();
    assert_eq!(pages.len(), 2);
    assert_eq!(pages[0].file_name, "page-001.jpg");
    assert_eq!(pages[1].file_name, "page-002.jpg");
    assert_eq!(std::fs::read(tmp.join("page-001.jpg")).unwrap(), vec![0xFF, 0xD8, 0xFF, 0xD9]);

    bridge.push_ocr_result(Ok(vec![NativeOcrLine {
        text: "안녕하세요".into(),
        box_rect: NativeOcrBox {
            x0: 0.1,
            y0: 0.8,
            x1: 0.5,
            y1: 0.9,
        },
        confidence: Some(0.95),
    }]));
    let lines = bridge
        .recognize_text(&tmp.join("page-001.jpg"), &["ko-KR".into(), "en-US".into()])
        .unwrap();
    assert_eq!(lines.len(), 1);
    assert_eq!(lines[0].text, "안녕하세요");
    assert_eq!(
        bridge.recorded_ocr_calls(),
        vec![(
            tmp.join("page-001.jpg").to_string_lossy().to_string(),
            vec!["ko-KR".to_string(), "en-US".to_string()],
        )]
    );

    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn host_scan_bridge_records_preferred_langs_in_order() {
    let tmp = std::env::temp_dir().join(format!("ieum-scan-langs-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).unwrap();
    let img = tmp.join("page-001.jpg");
    std::fs::write(&img, [0xFF, 0xD8, 0xFF, 0xD9]).unwrap();

    let bridge = HostScanBridge::new();
    bridge
        .recognize_text(&img, &["ja-JP".into(), "ko-KR".into(), "en-US".into()])
        .unwrap();
    bridge.recognize_text(&img, &[]).unwrap();

    let recorded = bridge.recorded_ocr_calls();
    assert_eq!(recorded.len(), 2);
    assert_eq!(
        recorded[0].1,
        vec!["ja-JP".to_string(), "ko-KR".to_string(), "en-US".to_string()]
    );
    assert!(recorded[1].1.is_empty());

    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn host_scan_bridge_maps_cancel_permission_and_offline_errors() {
    let tmp = std::env::temp_dir().join(format!("ieum-scan-err-{}", std::process::id()));
    let bridge = HostScanBridge::new();
    bridge.push_scanner_result(Err(NativeScanError::new(
        NativeScanErrorKind::UserCancelled,
        "cancelled",
    )));
    bridge.push_scanner_result(Err(NativeScanError::new(
        NativeScanErrorKind::PermissionDenied,
        "denied",
    )));
    bridge.push_scanner_result(Err(NativeScanError::new(
        NativeScanErrorKind::OfflineModelRequired,
        "offline",
    )));

    assert_eq!(
        bridge.launch_scanner(&tmp, 1).unwrap_err().kind,
        NativeScanErrorKind::UserCancelled
    );
    assert_eq!(
        bridge.launch_scanner(&tmp, 1).unwrap_err().kind,
        NativeScanErrorKind::PermissionDenied
    );
    assert_eq!(
        bridge.launch_scanner(&tmp, 1).unwrap_err().kind,
        NativeScanErrorKind::OfflineModelRequired
    );
}

#[test]
fn normalize_android_box_flips_y_and_clamps() {
    // Top-left box: left=100, top=200, right=500, bottom=300 on 1000x2000 image.
    // Bottom-left normalized: x0=0.1, x1=0.5, y0=1-300/2000=0.85, y1=1-200/2000=0.90.
    let b = normalize_android_box(100.0, 200.0, 500.0, 300.0, 1000.0, 2000.0).unwrap();
    assert!((b.x0 - 0.1).abs() < 1e-9);
    assert!((b.x1 - 0.5).abs() < 1e-9);
    assert!((b.y0 - 0.85).abs() < 1e-9);
    assert!((b.y1 - 0.90).abs() < 1e-9);

    // Clamps out-of-bounds values.
    let clamped = normalize_android_box(-10.0, -5.0, 1200.0, 2100.0, 1000.0, 2000.0).unwrap();
    assert_eq!(clamped.x0, 0.0);
    assert_eq!(clamped.x1, 1.0);
    assert_eq!(clamped.y0, 0.0);
    assert_eq!(clamped.y1, 1.0);

    // Degenerate or zero-size images return None.
    assert!(normalize_android_box(10.0, 10.0, 10.0, 20.0, 100.0, 100.0).is_none());
    assert!(normalize_android_box(10.0, 10.0, 20.0, 20.0, 0.0, 100.0).is_none());
}

#[test]
fn book_camera_settings_defaults_and_json_wire_format_match_spec() {
    let defaults = BookCameraSettings::default();
    assert_eq!(defaults.layout, BookCameraLayout::Spread);
    assert_eq!(defaults.capture_mode, BookCameraCaptureMode::PageTurn);
    assert_eq!(defaults.interval_sec, 5);
    assert!(defaults.finger_removal);
    assert_eq!(defaults.spread_order, BookSpreadOrder::LeftFirst);
    assert!(!defaults.flash);

    let json = serde_json::to_value(&defaults).unwrap();
    assert_eq!(json["layout"], "spread");
    assert_eq!(json["captureMode"], "page-turn");
    assert_eq!(json["intervalSec"], 5);
    assert_eq!(json["fingerRemoval"], true);
    assert_eq!(json["spreadOrder"], "left-first");
    assert_eq!(json["flash"], false);

    let roundtrip: BookCameraSettings = serde_json::from_value(json).unwrap();
    assert_eq!(roundtrip, defaults);
}

#[test]
fn host_scan_bridge_book_camera_defaults_to_unsupported() {
    let tmp = std::env::temp_dir().join(format!("ieum-book-unsup-{}", std::process::id()));
    let bridge = HostScanBridge::new();
    let req = BookCameraLaunchRequest {
        draft_id: "draft-1".into(),
        incoming_dir: tmp.join("incoming"),
        settings: BookCameraSettings::default(),
    };
    let err = bridge.launch_book_camera(&req).unwrap_err();
    assert_eq!(err.kind, NativeScanErrorKind::Unsupported);
    assert_eq!(bridge.recorded_book_camera_calls(), vec![req]);
}

#[test]
fn host_scan_bridge_book_camera_records_request_and_writes_incoming_files() {
    let tmp = std::env::temp_dir().join(format!("ieum-book-ok-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    let incoming_dir = tmp.join("scan-drafts").join("draft-abc").join("incoming");

    let bridge = HostScanBridge::new();
    bridge.push_book_camera_result(Ok(MockBookCameraOutcome {
        captured_count: 2,
        cancelled: false,
        files: vec![
            ("shot-001.jpg".into(), vec![0xFF, 0xD8, 0x01, 0xD9]),
            ("shot-002.jpg".into(), vec![0xFF, 0xD8, 0x02, 0xD9]),
        ],
    }));

    let req = BookCameraLaunchRequest {
        draft_id: "draft-abc".into(),
        incoming_dir: incoming_dir.clone(),
        settings: BookCameraSettings {
            layout: BookCameraLayout::Auto,
            capture_mode: BookCameraCaptureMode::Interval,
            interval_sec: 7,
            finger_removal: false,
            spread_order: BookSpreadOrder::RightFirst,
            flash: true,
        },
    };

    let outcome = bridge.launch_book_camera(&req).unwrap();
    assert_eq!(outcome.captured_count, 2);
    assert!(!outcome.cancelled);
    assert_eq!(
        std::fs::read(incoming_dir.join("shot-001.jpg")).unwrap(),
        vec![0xFF, 0xD8, 0x01, 0xD9]
    );
    assert_eq!(
        std::fs::read(incoming_dir.join("shot-002.jpg")).unwrap(),
        vec![0xFF, 0xD8, 0x02, 0xD9]
    );
    assert_eq!(bridge.recorded_book_camera_calls(), vec![req]);

    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn host_scan_bridge_book_camera_maps_cancel_and_permission_errors() {
    let tmp = std::env::temp_dir().join(format!("ieum-book-err-{}", std::process::id()));
    let bridge = HostScanBridge::new();
    bridge.push_book_camera_result(Err(NativeScanError::new(
        NativeScanErrorKind::PermissionDenied,
        "camera denied",
    )));
    bridge.push_book_camera_result(Ok(MockBookCameraOutcome {
        captured_count: 0,
        cancelled: true,
        files: Vec::new(),
    }));

    let req = BookCameraLaunchRequest {
        draft_id: "draft-err".into(),
        incoming_dir: tmp.join("incoming"),
        settings: BookCameraSettings::default(),
    };
    assert_eq!(
        bridge.launch_book_camera(&req).unwrap_err().kind,
        NativeScanErrorKind::PermissionDenied
    );
    let cancelled = bridge.launch_book_camera(&req).unwrap();
    assert_eq!(cancelled.captured_count, 0);
    assert!(cancelled.cancelled);
    assert!(!req.incoming_dir.exists());
}
