//! Integration tests invoking the `scan_ffi` C ABI directly from the host,
//! verifying ABI behavior, JSON envelopes, error handling, and buffer ownership.

use ieumoffice_mobile_lib::scan_ffi::{
    IeumScanBuffer, SCAN_LAYOUT_HINT_AUTO, SCAN_LAYOUT_HINT_SINGLE, SCAN_LAYOUT_HINT_SPREAD,
    ieum_scan_check_possible_duplicate, ieum_scan_classify_page_layout_encoded,
    ieum_scan_classify_page_layout_rgb, ieum_scan_compare_page_fingerprints,
    ieum_scan_confirm_page_turn_capture, ieum_scan_detect_live_preview_encoded,
    ieum_scan_detect_live_preview_rgb, ieum_scan_engine_version, ieum_scan_evaluate_page_turn,
    ieum_scan_free_buffer, ieum_scan_page_fingerprint_encoded, ieum_scan_page_fingerprint_rgb,
    ieum_scan_page_turn_after_capture,
};
use scan_engine::{
    DuplicateCheck, LayoutClassification, LiveDetection, LiveGuidance, PageFingerprint, PageLayout,
    PageSettings, PageTurnAction, PageTurnConfirmResult, PageTurnDecision, PageTurnFrameInput,
    PageTurnPhase, PageTurnState, Quality, SourceSettings,
};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
struct FfiEnvelope<T> {
    ok: bool,
    data: Option<T>,
    error: Option<String>,
}

/// Takes ownership of an `IeumScanBuffer` returned by Rust FFI, copies its UTF-8
/// JSON payload into a Rust `String`, and releases the FFI buffer via
/// `ieum_scan_free_buffer`.
fn take_json_and_free(buf: IeumScanBuffer) -> String {
    assert!(!buf.ptr.is_null(), "expected non-null FFI JSON buffer");
    assert!(buf.len > 0, "expected non-empty FFI JSON buffer");
    let bytes = unsafe { std::slice::from_raw_parts(buf.ptr, buf.len) }.to_vec();
    unsafe { ieum_scan_free_buffer(buf) };
    String::from_utf8(bytes).expect("FFI response must be valid UTF-8 JSON")
}

/// Generates a synthetic RGB image of a bright white page with dark horizontal
/// text-like lines centered on a dark desk background.
fn make_single_page_rgb(width: u32, height: u32, text_seed: u32) -> Vec<u8> {
    let mut rgb = vec![24u8; (width * height * 3) as usize];
    let left = width / 6;
    let right = width - width / 6;
    let top = height / 8;
    let bottom = height - height / 8;

    for y in top..bottom {
        for x in left..right {
            let idx = ((y * width + x) * 3) as usize;
            rgb[idx] = 242;
            rgb[idx + 1] = 240;
            rgb[idx + 2] = 234;
        }
    }

    // Draw deterministic dark horizontal text strokes inside the page.
    let mut line_y = top + 18;
    let mut line_idx = 0u32;
    while line_y + 4 < bottom - 12 {
        let row_margin = 14 + ((line_idx.wrapping_mul(17) ^ text_seed) % 24);
        let row_end = right.saturating_sub(14 + ((line_idx.wrapping_mul(11) ^ text_seed) % 30));
        for dy in 0..3 {
            let y = line_y + dy;
            for x in (left + row_margin)..row_end {
                let word_gap = (x + line_idx * 7 + text_seed * 3) % 23;
                if word_gap < 17 {
                    let idx = ((y * width + x) * 3) as usize;
                    rgb[idx] = 32;
                    rgb[idx + 1] = 32;
                    rgb[idx + 2] = 34;
                }
            }
        }
        line_y += 14;
        line_idx += 1;
    }

    rgb
}

/// Generates a synthetic RGB image of an open two-page spread with a darker
/// vertical spine gutter down the center and text lines on both halves.
fn make_spread_rgb(width: u32, height: u32) -> Vec<u8> {
    let mut rgb = vec![20u8; (width * height * 3) as usize];
    let left = width / 12;
    let right = width - width / 12;
    let top = height / 8;
    let bottom = height - height / 8;
    let center = width / 2;

    for y in top..bottom {
        for x in left..right {
            let dist = x.abs_diff(center) as i32;
            let shade = if dist < 12 {
                // Simulate darker spine shadow along the center fold.
                (110 + dist * 10).min(242) as u8
            } else {
                242
            };
            let idx = ((y * width + x) * 3) as usize;
            rgb[idx] = shade;
            rgb[idx + 1] = shade.saturating_sub(2);
            rgb[idx + 2] = shade.saturating_sub(6);
        }
    }

    let mut line_y = top + 16;
    while line_y + 3 < bottom - 12 {
        for &(seg_start, seg_end) in &[
            (left + 14, center.saturating_sub(18)),
            (center + 18, right.saturating_sub(14)),
        ] {
            for dy in 0..2 {
                for x in seg_start..seg_end {
                    if (x + line_y) % 19 < 14 {
                        let idx = (((line_y + dy) * width + x) * 3) as usize;
                        rgb[idx] = 30;
                        rgb[idx + 1] = 30;
                        rgb[idx + 2] = 32;
                    }
                }
            }
        }
        line_y += 12;
    }

    rgb
}

fn encode_rgb_as_jpeg(rgb: &[u8], width: u32, height: u32) -> Vec<u8> {
    // Build a valid minimal uncompressed PNG (stored deflate block) and pass it
    // through `scan_engine::render` with `Quality::Balanced` so we reuse the
    // engine's own JPEG encoder without adding test-only image crates.
    let mut raw = Vec::with_capacity(((width * 3 + 1) * height) as usize);
    for y in 0..height {
        raw.push(0u8); // filter type None
        let start = (y * width * 3) as usize;
        raw.extend_from_slice(&rgb[start..start + (width * 3) as usize]);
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
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]); // 8-bit RGB
    push_chunk(&mut png, b"IHDR", &ihdr);
    push_chunk(&mut png, b"IDAT", &compressed);
    push_chunk(&mut png, b"IEND", &[]);

    scan_engine::render(
        &png,
        &SourceSettings::default(),
        &PageSettings::default(),
        Quality::Balanced,
    )
    .expect("scan_engine::render should encode synthetic PNG to JPEG")
    .bytes
}

#[test]
fn c_abi_engine_version_matches_scan_engine() {
    let version = ieum_scan_engine_version();
    assert_eq!(version, scan_engine::SETTINGS_FORMAT_VERSION);
    assert!(version >= 1);
}

#[test]
fn c_abi_free_buffer_ignores_null_and_zero_length() {
    unsafe {
        ieum_scan_free_buffer(IeumScanBuffer {
            ptr: std::ptr::null_mut(),
            len: 0,
        });
        ieum_scan_free_buffer(IeumScanBuffer {
            ptr: std::ptr::null_mut(),
            len: 42,
        });
    }
}

#[test]
fn c_abi_detect_live_preview_rgb_roundtrip_and_temporal_stability() {
    let width = 320;
    let height = 240;
    let rgb = make_single_page_rgb(width, height, 1);

    let first_buf = unsafe {
        ieum_scan_detect_live_preview_rgb(
            rgb.as_ptr(),
            rgb.len(),
            width,
            height,
            SCAN_LAYOUT_HINT_SINGLE,
            std::ptr::null(),
            0,
        )
    };
    let first_json = take_json_and_free(first_buf);
    let first_env: FfiEnvelope<LiveDetection> = serde_json::from_str(&first_json).unwrap();
    assert!(first_env.ok, "unexpected error: {:?}", first_env.error);
    let first = first_env.data.expect("data present");
    assert!(!first.pages.is_empty(), "expected at least one detected page");

    // Feed frameState from the first call into a second identical frame.
    let prev_json = serde_json::to_vec(&first.frame_state).unwrap();
    let second_buf = unsafe {
        ieum_scan_detect_live_preview_rgb(
            rgb.as_ptr(),
            rgb.len(),
            width,
            height,
            SCAN_LAYOUT_HINT_SINGLE,
            prev_json.as_ptr(),
            prev_json.len(),
        )
    };
    let second_json = take_json_and_free(second_buf);
    let second_env: FfiEnvelope<LiveDetection> = serde_json::from_str(&second_json).unwrap();
    assert!(second_env.ok, "unexpected error: {:?}", second_env.error);
    let second = second_env.data.expect("data present");
    assert!(
        second.stability >= 0.9,
        "identical consecutive frame should have high stability, got {}",
        second.stability
    );
    assert!(
        second.scene_change <= 0.05,
        "identical consecutive frame should have near-zero scene change, got {}",
        second.scene_change
    );
}

#[test]
fn c_abi_detect_live_preview_encoded_and_error_envelopes() {
    let width = 320;
    let height = 240;
    let rgb = make_single_page_rgb(width, height, 7);
    let jpeg = encode_rgb_as_jpeg(&rgb, width, height);

    let ok_buf = unsafe {
        ieum_scan_detect_live_preview_encoded(
            jpeg.as_ptr(),
            jpeg.len(),
            SCAN_LAYOUT_HINT_AUTO,
            std::ptr::null(),
            0,
        )
    };
    let ok_env: FfiEnvelope<LiveDetection> =
        serde_json::from_str(&take_json_and_free(ok_buf)).unwrap();
    assert!(ok_env.ok, "encoded preview failed: {:?}", ok_env.error);
    assert!(ok_env.data.is_some());

    // Invalid layout hint produces an error envelope instead of panicking.
    let bad_hint_buf = unsafe {
        ieum_scan_detect_live_preview_rgb(
            rgb.as_ptr(),
            rgb.len(),
            width,
            height,
            99,
            std::ptr::null(),
            0,
        )
    };
    let bad_hint: FfiEnvelope<LiveDetection> =
        serde_json::from_str(&take_json_and_free(bad_hint_buf)).unwrap();
    assert!(!bad_hint.ok);
    assert!(bad_hint.error.unwrap_or_default().contains("layout"));

    // Null input pointer returns an error envelope.
    let null_buf = unsafe {
        ieum_scan_detect_live_preview_rgb(
            std::ptr::null(),
            10,
            width,
            height,
            SCAN_LAYOUT_HINT_SPREAD,
            std::ptr::null(),
            0,
        )
    };
    let null_env: FfiEnvelope<LiveDetection> =
        serde_json::from_str(&take_json_and_free(null_buf)).unwrap();
    assert!(!null_env.ok);
    assert!(null_env.error.is_some());

    // Malformed previous state JSON returns an error envelope.
    let bad_prev = b"{not-json";
    let bad_prev_buf = unsafe {
        ieum_scan_detect_live_preview_rgb(
            rgb.as_ptr(),
            rgb.len(),
            width,
            height,
            SCAN_LAYOUT_HINT_AUTO,
            bad_prev.as_ptr(),
            bad_prev.len(),
        )
    };
    let bad_prev_env: FfiEnvelope<LiveDetection> =
        serde_json::from_str(&take_json_and_free(bad_prev_buf)).unwrap();
    assert!(!bad_prev_env.ok);
}

#[test]
fn c_abi_classify_page_layout_rgb_and_encoded() {
    let single_rgb = make_single_page_rgb(240, 320, 3);
    let single_buf = unsafe {
        ieum_scan_classify_page_layout_rgb(single_rgb.as_ptr(), single_rgb.len(), 240, 320)
    };
    let single_env: FfiEnvelope<LayoutClassification> =
        serde_json::from_str(&take_json_and_free(single_buf)).unwrap();
    assert!(single_env.ok, "single classify error: {:?}", single_env.error);
    let single = single_env.data.unwrap();
    assert_eq!(single.layout, PageLayout::Single);

    let spread_rgb = make_spread_rgb(480, 320);
    let spread_jpeg = encode_rgb_as_jpeg(&spread_rgb, 480, 320);
    let spread_buf = unsafe {
        ieum_scan_classify_page_layout_encoded(spread_jpeg.as_ptr(), spread_jpeg.len())
    };
    let spread_env: FfiEnvelope<LayoutClassification> =
        serde_json::from_str(&take_json_and_free(spread_buf)).unwrap();
    assert!(spread_env.ok, "spread classify error: {:?}", spread_env.error);
    let spread = spread_env.data.unwrap();
    assert!((0.0..=1.0).contains(&spread.confidence));
}

#[test]
fn c_abi_fingerprints_and_duplicate_detection() {
    let width = 240;
    let height = 320;
    let page_a_rgb = make_single_page_rgb(width, height, 11);
    let page_b_rgb = make_spread_rgb(width, height);

    let fp_a_buf = unsafe {
        ieum_scan_page_fingerprint_rgb(page_a_rgb.as_ptr(), page_a_rgb.len(), width, height)
    };
    let fp_a_env: FfiEnvelope<PageFingerprint> =
        serde_json::from_str(&take_json_and_free(fp_a_buf)).unwrap();
    assert!(fp_a_env.ok);
    let fp_a = fp_a_env.data.unwrap();

    let page_a_jpeg = encode_rgb_as_jpeg(&page_a_rgb, width, height);
    let fp_a_enc_buf = unsafe {
        ieum_scan_page_fingerprint_encoded(page_a_jpeg.as_ptr(), page_a_jpeg.len())
    };
    let fp_a_enc_env: FfiEnvelope<PageFingerprint> =
        serde_json::from_str(&take_json_and_free(fp_a_enc_buf)).unwrap();
    assert!(fp_a_enc_env.ok);
    let fp_a_enc = fp_a_enc_env.data.unwrap();

    let fp_b_buf = unsafe {
        ieum_scan_page_fingerprint_rgb(page_b_rgb.as_ptr(), page_b_rgb.len(), width, height)
    };
    let fp_b_env: FfiEnvelope<PageFingerprint> =
        serde_json::from_str(&take_json_and_free(fp_b_buf)).unwrap();
    assert!(fp_b_env.ok);
    let fp_b = fp_b_env.data.unwrap();

    let fp_a_json = serde_json::to_vec(&fp_a).unwrap();
    let fp_a_enc_json = serde_json::to_vec(&fp_a_enc).unwrap();
    let fp_b_json = serde_json::to_vec(&fp_b).unwrap();

    let same_buf = unsafe {
        ieum_scan_compare_page_fingerprints(
            fp_a_json.as_ptr(),
            fp_a_json.len(),
            fp_a_enc_json.as_ptr(),
            fp_a_enc_json.len(),
        )
    };
    let same_env: FfiEnvelope<DuplicateCheck> =
        serde_json::from_str(&take_json_and_free(same_buf)).unwrap();
    assert!(same_env.ok);
    assert!(
        same_env.data.unwrap().is_possible_duplicate,
        "RGB and JPEG of the same page must match as possible duplicate"
    );

    let diff_buf = unsafe {
        ieum_scan_compare_page_fingerprints(
            fp_a_json.as_ptr(),
            fp_a_json.len(),
            fp_b_json.as_ptr(),
            fp_b_json.len(),
        )
    };
    let diff_env: FfiEnvelope<DuplicateCheck> =
        serde_json::from_str(&take_json_and_free(diff_buf)).unwrap();
    assert!(diff_env.ok);
    assert!(
        !diff_env.data.unwrap().is_possible_duplicate,
        "distinct pages must not be flagged as duplicates"
    );

    let page_b_jpeg = encode_rgb_as_jpeg(&page_b_rgb, width, height);
    let direct_same_buf = unsafe {
        ieum_scan_check_possible_duplicate(
            page_a_jpeg.as_ptr(),
            page_a_jpeg.len(),
            page_a_jpeg.as_ptr(),
            page_a_jpeg.len(),
        )
    };
    let direct_same: FfiEnvelope<DuplicateCheck> =
        serde_json::from_str(&take_json_and_free(direct_same_buf)).unwrap();
    assert!(direct_same.ok);
    assert!(direct_same.data.unwrap().is_possible_duplicate);

    let direct_diff_buf = unsafe {
        ieum_scan_check_possible_duplicate(
            page_a_jpeg.as_ptr(),
            page_a_jpeg.len(),
            page_b_jpeg.as_ptr(),
            page_b_jpeg.len(),
        )
    };
    let direct_diff: FfiEnvelope<DuplicateCheck> =
        serde_json::from_str(&take_json_and_free(direct_diff_buf)).unwrap();
    assert!(direct_diff.ok);
    assert!(!direct_diff.data.unwrap().is_possible_duplicate);
}

#[test]
fn c_abi_edge_inputs_return_envelopes_without_panicking() {
    // 1x1 RGB frame with extreme out-of-bounds prevStateJson.
    let tiny = [128u8, 128, 128];
    let huge_prev = br#"{"gridSize":9999,"lumaGrid":[],"pages":[]}"#;
    let buf = unsafe {
        ieum_scan_detect_live_preview_rgb(
            tiny.as_ptr(),
            tiny.len(),
            1,
            1,
            SCAN_LAYOUT_HINT_AUTO,
            huge_prev.as_ptr(),
            huge_prev.len(),
        )
    };
    let env: FfiEnvelope<LiveDetection> = serde_json::from_str(&take_json_and_free(buf)).unwrap();
    assert!(!env.ok, "excessive prevStateJson gridSize must be rejected");

    let valid_tiny_buf = unsafe {
        ieum_scan_detect_live_preview_rgb(
            tiny.as_ptr(),
            tiny.len(),
            1,
            1,
            SCAN_LAYOUT_HINT_AUTO,
            std::ptr::null(),
            0,
        )
    };
    let valid_tiny: FfiEnvelope<LiveDetection> =
        serde_json::from_str(&take_json_and_free(valid_tiny_buf)).unwrap();
    assert!(valid_tiny.ok);

    // Huge gridSize in fingerprint comparison returns cleanly without overflow.
    let huge_fp = br#"{"gridSize":4294967295,"contrastGrid":[]}"#;
    let cmp_buf = unsafe {
        ieum_scan_compare_page_fingerprints(
            huge_fp.as_ptr(),
            huge_fp.len(),
            huge_fp.as_ptr(),
            huge_fp.len(),
        )
    };
    let cmp_env: FfiEnvelope<DuplicateCheck> =
        serde_json::from_str(&take_json_and_free(cmp_buf)).unwrap();
    assert!(cmp_env.ok);
    assert!(!cmp_env.data.unwrap().is_possible_duplicate);
}

#[test]
fn c_abi_page_turn_evaluation_and_duplicate_confirmation() {
    let width = 240;
    let height = 320;
    let page_a_rgb = make_single_page_rgb(width, height, 11);
    let page_b_rgb = make_spread_rgb(width, height);

    let fp_a_env: FfiEnvelope<PageFingerprint> = serde_json::from_str(&take_json_and_free(unsafe {
        ieum_scan_page_fingerprint_rgb(page_a_rgb.as_ptr(), page_a_rgb.len(), width, height)
    }))
    .unwrap();
    let fp_b_env: FfiEnvelope<PageFingerprint> = serde_json::from_str(&take_json_and_free(unsafe {
        ieum_scan_page_fingerprint_rgb(page_b_rgb.as_ptr(), page_b_rgb.len(), width, height)
    }))
    .unwrap();
    let fp_a_json = serde_json::to_vec(&fp_a_env.data.unwrap()).unwrap();
    let fp_b_json = serde_json::to_vec(&fp_b_env.data.unwrap()).unwrap();

    // Start from post-capture state after shot 1 at t=1000.
    let after_env: FfiEnvelope<PageTurnState> = serde_json::from_str(&take_json_and_free(
        ieum_scan_page_turn_after_capture(1_000),
    ))
    .unwrap();
    assert!(after_env.ok);
    let mut state = after_env.data.unwrap();
    assert_eq!(state.phase, PageTurnPhase::WaitingForTurn);

    let eval_step = |st: &PageTurnState, input: &PageTurnFrameInput| -> PageTurnDecision {
        let st_json = serde_json::to_vec(st).unwrap();
        let in_json = serde_json::to_vec(input).unwrap();
        let env: FfiEnvelope<PageTurnDecision> =
            serde_json::from_str(&take_json_and_free(unsafe {
                ieum_scan_evaluate_page_turn(
                    st_json.as_ptr(),
                    st_json.len(),
                    in_json.as_ptr(),
                    in_json.len(),
                )
            }))
            .unwrap();
        assert!(env.ok, "evaluate_page_turn error: {:?}", env.error);
        env.data.unwrap()
    };

    // Sustained large motion transitions WaitingForTurn -> TurnDetected.
    let mut now = 4_000u64;
    for _ in 0..4 {
        let dec = eval_step(
            &state,
            &PageTurnFrameInput {
                has_page: false,
                guidance: LiveGuidance::NoPage,
                stability: 0.0,
                scene_change: 0.45,
                now_ms: now,
                has_previous_capture: true,
            },
        );
        state = dec.next_state;
        assert_eq!(dec.action, PageTurnAction::None);
        now += 140;
    }
    assert_eq!(state.phase, PageTurnPhase::TurnDetected);

    // 3 steady frames request pre-capture duplicate confirmation.
    let mut last_action = PageTurnAction::None;
    for _ in 0..3 {
        let dec = eval_step(
            &state,
            &PageTurnFrameInput {
                has_page: true,
                guidance: LiveGuidance::Ready,
                stability: 0.95,
                scene_change: 0.01,
                now_ms: now,
                has_previous_capture: true,
            },
        );
        state = dec.next_state;
        last_action = dec.action;
        now += 140;
    }
    assert_eq!(last_action, PageTurnAction::CheckDuplicateThenCapture);

    // Same page -> suppressed and returned to WaitingForTurn.
    let st_json = serde_json::to_vec(&state).unwrap();
    let same_confirm: FfiEnvelope<PageTurnConfirmResult> =
        serde_json::from_str(&take_json_and_free(unsafe {
            ieum_scan_confirm_page_turn_capture(
                st_json.as_ptr(),
                st_json.len(),
                fp_a_json.as_ptr(),
                fp_a_json.len(),
                fp_a_json.as_ptr(),
                fp_a_json.len(),
                now,
            )
        }))
        .unwrap();
    assert!(same_confirm.ok);
    let same_res = same_confirm.data.unwrap();
    assert!(!same_res.should_capture);
    assert!(same_res.is_duplicate);
    assert_eq!(same_res.next_state.phase, PageTurnPhase::WaitingForTurn);

    // Different page -> approved for capture with cooldown.
    let diff_confirm: FfiEnvelope<PageTurnConfirmResult> =
        serde_json::from_str(&take_json_and_free(unsafe {
            ieum_scan_confirm_page_turn_capture(
                st_json.as_ptr(),
                st_json.len(),
                fp_a_json.as_ptr(),
                fp_a_json.len(),
                fp_b_json.as_ptr(),
                fp_b_json.len(),
                now,
            )
        }))
        .unwrap();
    assert!(diff_confirm.ok);
    let diff_res = diff_confirm.data.unwrap();
    assert!(diff_res.should_capture);
    assert!(!diff_res.is_duplicate);
    assert_eq!(diff_res.next_state.phase, PageTurnPhase::WaitingForTurn);
    assert!(diff_res.next_state.cooldown_until_ms > now);
}
