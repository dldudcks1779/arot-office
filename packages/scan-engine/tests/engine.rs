use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::{ColorType, ExtendedColorType, ImageEncoder, ImageReader, Rgb, RgbImage};
use scan_engine::{
    BALANCED_MAX_LONG_SIDE, COMPACT_MAX_LONG_SIDE, Look, PageLayout, PagePart, PageSettings, Point,
    Quad, Quality, Rotation90, SETTINGS_FORMAT_VERSION, ScanError, SourceKind, SourceSettings,
    SplitLine, SpreadOrder, cache_key, detect_document, encode_upright_jpeg, inspect_dimensions,
    render, render_cache_key, thumbnail, validate_page_settings, validate_quad, validate_settings,
    validate_source_settings,
};
use std::io::Cursor;

fn encode_jpeg(img: &RgbImage, quality: u8) -> Vec<u8> {
    let mut out = Vec::new();
    let encoder = JpegEncoder::new_with_quality(&mut out, quality);
    encoder
        .write_image(
            img.as_raw(),
            img.width(),
            img.height(),
            ExtendedColorType::Rgb8,
        )
        .expect("encode test jpeg");
    out
}

fn encode_png(img: &RgbImage) -> Vec<u8> {
    let mut out = Vec::new();
    let encoder = PngEncoder::new(&mut out);
    encoder
        .write_image(
            img.as_raw(),
            img.width(),
            img.height(),
            ExtendedColorType::Rgb8,
        )
        .expect("encode test png");
    out
}

fn decode_rgb(bytes: &[u8]) -> RgbImage {
    ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .expect("guess format")
        .decode()
        .expect("decode output image")
        .into_rgb8()
}

/// Inserts a minimal EXIF APP1 segment specifying a TIFF Orientation tag (1..=8)
/// right after the JPEG SOI marker.
fn inject_exif_orientation(jpeg: &[u8], orientation: u16) -> Vec<u8> {
    assert!(jpeg.len() >= 2 && jpeg[0] == 0xFF && jpeg[1] == 0xD8);
    // Little-endian TIFF with 1 IFD entry: tag 0x0112 (Orientation), type SHORT (3), count 1.
    let mut tiff = Vec::new();
    tiff.extend_from_slice(b"II");
    tiff.extend_from_slice(&42u16.to_le_bytes());
    tiff.extend_from_slice(&8u32.to_le_bytes()); // IFD0 offset
    tiff.extend_from_slice(&1u16.to_le_bytes()); // 1 entry
    tiff.extend_from_slice(&0x0112u16.to_le_bytes()); // Orientation tag
    tiff.extend_from_slice(&3u16.to_le_bytes()); // SHORT
    tiff.extend_from_slice(&1u32.to_le_bytes()); // count = 1
    tiff.extend_from_slice(&orientation.to_le_bytes());
    tiff.extend_from_slice(&0u16.to_le_bytes()); // padding
    tiff.extend_from_slice(&0u32.to_le_bytes()); // next IFD = 0

    let mut payload = Vec::new();
    payload.extend_from_slice(b"Exif\0\0");
    payload.extend_from_slice(&tiff);
    let seg_len = (payload.len() + 2) as u16;

    let mut out = Vec::with_capacity(jpeg.len() + payload.len() + 4);
    out.extend_from_slice(&jpeg[..2]);
    out.push(0xFF);
    out.push(0xE1);
    out.extend_from_slice(&seg_len.to_be_bytes());
    out.extend_from_slice(&payload);
    out.extend_from_slice(&jpeg[2..]);
    out
}

/// Bilinearly projects a flat document image onto a dark background canvas
/// inside the target quadrilateral `[TL, TR, BR, BL]` (in pixel coordinates).
fn warp_doc_onto_desk(
    canvas_w: u32,
    canvas_h: u32,
    doc: &RgbImage,
    dst_quad: [(f64, f64); 4],
    desk_color: Rgb<u8>,
) -> RgbImage {
    let mut canvas = RgbImage::from_pixel(canvas_w, canvas_h, desk_color);

    // Solve homography mapping canvas (x, y) -> doc normalized (u, v) in [0, 1].
    let src_pts = dst_quad;
    let dst_pts = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)];
    let h = solve_homography_test(src_pts, dst_pts);

    for y in 0..canvas_h {
        for x in 0..canvas_w {
            let xf = x as f64 + 0.5;
            let yf = y as f64 + 0.5;
            let w = h[6] * xf + h[7] * yf + 1.0;
            if w.abs() < 1e-9 {
                continue;
            }
            let u = (h[0] * xf + h[1] * yf + h[2]) / w;
            let v = (h[3] * xf + h[4] * yf + h[5]) / w;
            if (0.0..=1.0).contains(&u) && (0.0..=1.0).contains(&v) {
                let dx = ((u * (doc.width() - 1) as f64).round() as u32).min(doc.width() - 1);
                let dy = ((v * (doc.height() - 1) as f64).round() as u32).min(doc.height() - 1);
                canvas.put_pixel(x, y, *doc.get_pixel(dx, dy));
            }
        }
    }
    canvas
}

fn solve_homography_test(src: [(f64, f64); 4], dst: [(f64, f64); 4]) -> [f64; 8] {
    let mut a = [[0.0f64; 9]; 8];
    for i in 0..4 {
        let (x, y) = src[i];
        let (u, v) = dst[i];
        a[2 * i] = [x, y, 1.0, 0.0, 0.0, 0.0, -u * x, -u * y, u];
        a[2 * i + 1] = [0.0, 0.0, 0.0, x, y, 1.0, -v * x, -v * y, v];
    }
    for col in 0..8 {
        let mut pivot = col;
        for row in (col + 1)..8 {
            if a[row][col].abs() > a[pivot][col].abs() {
                pivot = row;
            }
        }
        a.swap(col, pivot);
        let div = a[col][col];
        for entry in a[col].iter_mut().skip(col) {
            *entry /= div;
        }
        let pivot_row = a[col];
        for (row, r_vals) in a.iter_mut().enumerate() {
            if row == col {
                continue;
            }
            let factor = r_vals[col];
            for c in col..9 {
                r_vals[c] -= factor * pivot_row[c];
            }
        }
    }
    let mut out = [0.0; 8];
    for i in 0..8 {
        out[i] = a[i][8];
    }
    out
}

/// Builds a synthetic white page with dark horizontal text-like bands and
/// four colored corner markers so perspective unwarping can be verified.
fn make_synthetic_page(w: u32, h: u32) -> RgbImage {
    let mut img = RgbImage::from_pixel(w, h, Rgb([244, 242, 238]));
    // Draw simulated dark text lines in the interior.
    for line_idx in 0..10 {
        let y0 = h / 8 + line_idx * (h * 3 / 4) / 10;
        for dy in 0..6u32 {
            let y = (y0 + dy).min(h - 1);
            for x in (w / 10)..(w * 9 / 10) {
                if (x / 18) % 5 != 4 {
                    img.put_pixel(x, y, Rgb([28, 28, 30]));
                }
            }
        }
    }
    // Distinct corner blocks (inside page margins) for verifying corner alignment.
    let s = (w.min(h) / 12).max(8);
    let paint = |img: &mut RgbImage, x0: u32, y0: u32, color: Rgb<u8>| {
        for y in y0..(y0 + s).min(h) {
            for x in x0..(x0 + s).min(w) {
                img.put_pixel(x, y, color);
            }
        }
    };
    paint(&mut img, 4, 4, Rgb([220, 30, 30])); // top-left red
    paint(&mut img, w - s - 4, 4, Rgb([30, 190, 40])); // top-right green
    paint(&mut img, w - s - 4, h - s - 4, Rgb([30, 60, 220])); // bottom-right blue
    paint(&mut img, 4, h - s - 4, Rgb([220, 180, 20])); // bottom-left yellow
    img
}

/// Builds a page with a strong left-to-right shadow gradient and dark text rows.
fn make_shadowed_text_page(w: u32, h: u32) -> RgbImage {
    let mut img = RgbImage::new(w, h);
    for y in 0..h {
        for x in 0..w {
            // Left side bright (~235), right side shadowed (~115).
            let paper = (235.0 - 120.0 * (x as f64 / w as f64)).round() as u8;
            img.put_pixel(
                x,
                y,
                Rgb([paper, paper.saturating_sub(2), paper.saturating_sub(5)]),
            );
        }
    }
    // Add crisp dark text bands across both bright and shadowed halves.
    for row in 0..8 {
        let y0 = 30 + row * ((h - 60) / 8);
        for dy in 0..4u32 {
            let y = (y0 + dy).min(h - 1);
            for x in 20..(w - 20) {
                if (x / 10) % 4 != 3 {
                    let bg = img.get_pixel(x, y)[0] as u32;
                    let ink = ((bg * 15) / 100) as u8;
                    img.put_pixel(x, y, Rgb([ink, ink, ink]));
                }
            }
        }
    }
    img
}

#[test]
fn settings_json_roundtrip_and_validation() {
    let src = SourceSettings {
        format_version: SETTINGS_FORMAT_VERSION,
        kind: SourceKind::Book,
        layout: PageLayout::Spread,
        split: Some(SplitLine {
            top_x: 0.48,
            bottom_x: 0.52,
        }),
        finger: true,
        order: SpreadOrder::RightFirst,
    };
    let src_json = serde_json::to_string(&src).expect("serialize source settings");
    assert!(src_json.contains("\"formatVersion\":1"));
    assert!(src_json.contains("\"kind\":\"book\""));
    assert!(src_json.contains("\"layout\":\"spread\""));
    assert!(src_json.contains("\"order\":\"right-first\""));
    let src_back: SourceSettings = serde_json::from_str(&src_json).expect("deserialize source");
    assert_eq!(src_back, src);

    let page = PageSettings {
        format_version: SETTINGS_FORMAT_VERSION,
        part: PagePart::Left,
        quad: Some(Quad {
            top_left: Point::new(0.1, 0.12),
            top_right: Point::new(0.9, 0.1),
            bottom_right: Point::new(0.92, 0.88),
            bottom_left: Point::new(0.08, 0.9),
        }),
        fine_rotation: -3.5,
        rotation90: Rotation90::Deg90,
        look: Look::Clear,
    };
    let page_json = serde_json::to_string(&page).expect("serialize page settings");
    assert!(page_json.contains("\"formatVersion\":1"));
    assert!(page_json.contains("\"part\":\"left\""));
    assert!(page_json.contains("\"rotation90\":90"));
    assert!(page_json.contains("\"look\":\"clear\""));
    let page_back: PageSettings = serde_json::from_str(&page_json).expect("deserialize page");
    assert_eq!(page_back, page);

    // Invalid rotation90 must fail deserialization.
    let bad_rot = r#"{"formatVersion":1,"rotation90":45}"#;
    assert!(serde_json::from_str::<PageSettings>(bad_rot).is_err());

    // Unsupported formatVersion and out-of-range fineRotation must fail render.
    let dummy = encode_jpeg(&RgbImage::from_pixel(32, 32, Rgb([200, 200, 200])), 85);
    let bad_ver = SourceSettings {
        format_version: 99,
        ..SourceSettings::default()
    };
    assert!(matches!(
        render(
            &dummy,
            &bad_ver,
            &PageSettings::default(),
            Quality::Original
        ),
        Err(ScanError::UnsupportedFormatVersion(99))
    ));

    let bad_angle = PageSettings {
        fine_rotation: 60.0,
        ..PageSettings::default()
    };
    assert!(matches!(
        render(
            &dummy,
            &SourceSettings::default(),
            &bad_angle,
            Quality::Original
        ),
        Err(ScanError::InvalidSetting(_))
    ));
}

#[test]
fn default_settings_pass_through_exact_original_bytes() {
    let img = make_synthetic_page(120, 160);
    let jpeg = encode_jpeg(&img, 88);
    let png = encode_png(&img);

    let out_jpg = render(
        &jpeg,
        &SourceSettings::default(),
        &PageSettings::default(),
        Quality::Original,
    )
    .expect("default jpeg passthrough");
    assert_eq!(out_jpg.bytes, jpeg);
    assert!(out_jpg.diagnostics.passthrough);
    assert_eq!(out_jpg.diagnostics.width, 120);
    assert_eq!(out_jpg.diagnostics.height, 160);
    assert!(!out_jpg.diagnostics.dewarp_failed);
    assert!(!out_jpg.diagnostics.split_failed);
    assert!(!out_jpg.diagnostics.finger_over_text);

    let out_png = render(
        &png,
        &SourceSettings::default(),
        &PageSettings::default(),
        Quality::Original,
    )
    .expect("default png passthrough");
    assert_eq!(out_png.bytes, png);
    assert!(out_png.diagnostics.passthrough);

    // Corrupt bytes must fail even with default settings.
    assert!(
        render(
            b"not an image",
            &SourceSettings::default(),
            &PageSettings::default(),
            Quality::Original
        )
        .is_err()
    );
}

#[test]
fn phase2_fields_accepted_without_false_failure_diagnostics() {
    let img = make_synthetic_page(160, 120);
    let jpeg = encode_jpeg(&img, 90);
    let src = SourceSettings {
        kind: SourceKind::Book,
        layout: PageLayout::Spread,
        split: Some(SplitLine::vertical(0.5)),
        finger: true,
        order: SpreadOrder::RightFirst,
        ..SourceSettings::default()
    };
    let page = PageSettings {
        part: PagePart::Left,
        look: Look::Clear,
        ..PageSettings::default()
    };
    let out = render(&jpeg, &src, &page, Quality::Original).expect("phase2 fields accepted");
    assert!(!out.bytes.is_empty());
    assert!(!out.diagnostics.dewarp_failed);
    assert!(!out.diagnostics.split_failed);
    assert!(!out.diagnostics.finger_over_text);
    assert!(!out.diagnostics.possible_duplicate);
}

#[test]
fn exif_orientation_is_applied_before_processing() {
    // Raw buffer is 120x80 (landscape) with red block at top-left (0..30, 0..30).
    let mut raw = RgbImage::from_pixel(120, 80, Rgb([240, 240, 240]));
    for y in 0..30 {
        for x in 0..30 {
            raw.put_pixel(x, y, Rgb([230, 20, 20]));
        }
    }
    let jpeg = inject_exif_orientation(&encode_jpeg(&raw, 95), 6); // Orientation 6 = 90 deg CW

    // Force processing (Quality::Balanced or Look::Original + rotation0 -> use Balanced so passthrough does not skip EXIF).
    let out = render(
        &jpeg,
        &SourceSettings::default(),
        &PageSettings::default(),
        Quality::Balanced,
    )
    .expect("render exif oriented");
    let decoded = decode_rgb(&out.bytes);
    // After 90 deg CW, dimensions swap from 120x80 to 80x120.
    assert_eq!(decoded.dimensions(), (80, 120));
    assert_eq!((out.diagnostics.width, out.diagnostics.height), (80, 120));
    // Former top-left red block moves to top-right (x near 65, y near 15).
    let tr = decoded.get_pixel(65, 15);
    assert!(
        tr[0] > 180 && tr[1] < 70 && tr[2] < 70,
        "expected red at top-right, got {:?}",
        tr
    );
    let tl = decoded.get_pixel(15, 15);
    assert!(
        tl[0] > 200 && tl[1] > 200 && tl[2] > 200,
        "expected white at top-left, got {:?}",
        tl
    );
}

#[test]
fn perspective_correction_unwarps_skewed_document_quad() {
    let doc = make_synthetic_page(240, 320);
    let canvas_w = 500;
    let canvas_h = 500;
    let corners_px = [
        (110.0, 70.0),  // TL
        (385.0, 95.0),  // TR
        (430.0, 425.0), // BR
        (75.0, 405.0),  // BL
    ];
    let warped = warp_doc_onto_desk(canvas_w, canvas_h, &doc, corners_px, Rgb([25, 30, 35]));
    let bytes = encode_png(&warped);

    let quad = Quad {
        top_left: Point::new(
            corners_px[0].0 / canvas_w as f64,
            corners_px[0].1 / canvas_h as f64,
        ),
        top_right: Point::new(
            corners_px[1].0 / canvas_w as f64,
            corners_px[1].1 / canvas_h as f64,
        ),
        bottom_right: Point::new(
            corners_px[2].0 / canvas_w as f64,
            corners_px[2].1 / canvas_h as f64,
        ),
        bottom_left: Point::new(
            corners_px[3].0 / canvas_w as f64,
            corners_px[3].1 / canvas_h as f64,
        ),
    };
    let page = PageSettings {
        quad: Some(quad),
        ..PageSettings::default()
    };

    let out = render(&bytes, &SourceSettings::default(), &page, Quality::Original)
        .expect("perspective warp render");
    let decoded = decode_rgb(&out.bytes);
    let (w, h) = decoded.dimensions();
    assert!(
        w >= 250 && h >= 300,
        "unexpected rectified dimensions {w}x{h}"
    );

    // Verify all four colored corner fiducials landed back in their corners.
    let tl = decoded.get_pixel(12, 12);
    let tr = decoded.get_pixel(w - 13, 12);
    let br = decoded.get_pixel(w - 13, h - 13);
    let bl = decoded.get_pixel(12, h - 13);
    assert!(
        tl[0] > 160 && tl[1] < 90 && tl[2] < 90,
        "TL should be red, got {:?}",
        tl
    );
    assert!(
        tr[1] > 140 && tr[0] < 90,
        "TR should be green, got {:?}",
        tr
    );
    assert!(br[2] > 160 && br[0] < 90, "BR should be blue, got {:?}", br);
    assert!(
        bl[0] > 160 && bl[1] > 130 && bl[2] < 90,
        "BL should be yellow, got {:?}",
        bl
    );
}

#[test]
fn detect_document_finds_perspective_quad_within_tolerance() {
    let doc = make_synthetic_page(260, 340);
    let canvas_w = 600;
    let canvas_h = 600;
    let corners_px = [
        (135.0, 90.0),  // TL
        (455.0, 115.0), // TR
        (495.0, 505.0), // BR
        (95.0, 480.0),  // BL
    ];
    let warped = warp_doc_onto_desk(canvas_w, canvas_h, &doc, corners_px, Rgb([35, 38, 42]));
    let bytes = encode_jpeg(&warped, 90);

    let det = detect_document(&bytes).expect("detect document");
    assert!(det.found, "expected document boundary to be found");
    assert!(
        det.confidence > 0.45,
        "expected decent confidence, got {}",
        det.confidence
    );

    let expected = [
        Point::new(
            corners_px[0].0 / canvas_w as f64,
            corners_px[0].1 / canvas_h as f64,
        ),
        Point::new(
            corners_px[1].0 / canvas_w as f64,
            corners_px[1].1 / canvas_h as f64,
        ),
        Point::new(
            corners_px[2].0 / canvas_w as f64,
            corners_px[2].1 / canvas_h as f64,
        ),
        Point::new(
            corners_px[3].0 / canvas_w as f64,
            corners_px[3].1 / canvas_h as f64,
        ),
    ];
    let got = det.quad.corners();
    for (idx, (g, e)) in got.iter().zip(expected.iter()).enumerate() {
        let dist = ((g.x - e.x).powi(2) + (g.y - e.y).powi(2)).sqrt();
        assert!(
            dist < 0.045,
            "corner {idx} too far from ground truth: got ({:.3}, {:.3}), expected ({:.3}, {:.3}), dist={:.4}",
            g.x,
            g.y,
            e.x,
            e.y,
            dist
        );
    }

    // Blank image should fall back cleanly with found = false.
    let blank = encode_png(&RgbImage::from_pixel(300, 400, Rgb([220, 220, 220])));
    let blank_det = detect_document(&blank).expect("detect blank");
    assert!(!blank_det.found);
    assert_eq!(blank_det.quad, Quad::full_frame());
    assert_eq!(blank_det.confidence, 0.0);
}

#[test]
fn rotations_90_and_fine_work_correctly() {
    let mut raw = RgbImage::from_pixel(180, 120, Rgb([245, 245, 245]));
    for y in 0..40 {
        for x in 0..40 {
            raw.put_pixel(x, y, Rgb([20, 20, 20]));
        }
    }
    let bytes = encode_png(&raw);

    let r90 = decode_rgb(
        &render(
            &bytes,
            &SourceSettings::default(),
            &PageSettings {
                rotation90: Rotation90::Deg90,
                ..PageSettings::default()
            },
            Quality::Original,
        )
        .expect("rot90")
        .bytes,
    );
    assert_eq!(r90.dimensions(), (120, 180));
    assert!(
        r90.get_pixel(100, 20)[0] < 50,
        "dark square should be at top-right"
    );

    let r180 = decode_rgb(
        &render(
            &bytes,
            &SourceSettings::default(),
            &PageSettings {
                rotation90: Rotation90::Deg180,
                ..PageSettings::default()
            },
            Quality::Original,
        )
        .expect("rot180")
        .bytes,
    );
    assert_eq!(r180.dimensions(), (180, 120));
    assert!(
        r180.get_pixel(160, 100)[0] < 50,
        "dark square should be at bottom-right"
    );

    let r270 = decode_rgb(
        &render(
            &bytes,
            &SourceSettings::default(),
            &PageSettings {
                rotation90: Rotation90::Deg270,
                ..PageSettings::default()
            },
            Quality::Original,
        )
        .expect("rot270")
        .bytes,
    );
    assert_eq!(r270.dimensions(), (120, 180));
    assert!(
        r270.get_pixel(20, 160)[0] < 50,
        "dark square should be at bottom-left"
    );

    // Fine rotation expands bounding box and fills outside areas with white.
    let fine = decode_rgb(
        &render(
            &bytes,
            &SourceSettings::default(),
            &PageSettings {
                fine_rotation: 10.0,
                ..PageSettings::default()
            },
            Quality::Original,
        )
        .expect("fine rotation")
        .bytes,
    );
    assert!(fine.width() > 180 && fine.height() > 120);
    let corner = fine.get_pixel(2, 2);
    assert!(
        corner[0] > 235 && corner[1] > 235 && corner[2] > 235,
        "outer corner should be white paper"
    );
}

#[test]
fn looks_produce_expected_luminance_shadow_removal_and_binarization() {
    // 1. Gray (Rec.601) check on primary color patches.
    let mut rgb_patches = RgbImage::new(150, 50);
    for y in 0..50 {
        for x in 0..50 {
            rgb_patches.put_pixel(x, y, Rgb([255, 0, 0]));
        }
        for x in 50..100 {
            rgb_patches.put_pixel(x, y, Rgb([0, 255, 0]));
        }
        for x in 100..150 {
            rgb_patches.put_pixel(x, y, Rgb([0, 0, 255]));
        }
    }
    let gray_out = render(
        &encode_png(&rgb_patches),
        &SourceSettings::default(),
        &PageSettings {
            look: Look::Gray,
            ..PageSettings::default()
        },
        Quality::Original,
    )
    .expect("gray look");
    // Verify encoded JPEG is single-channel grayscale (L8).
    let gray_reader = ImageReader::new(Cursor::new(&gray_out.bytes))
        .with_guessed_format()
        .expect("guess gray")
        .decode()
        .expect("decode gray");
    assert_eq!(gray_reader.color(), ColorType::L8);
    let gray_rgb = gray_reader.into_rgb8();
    let r_luma = gray_rgb.get_pixel(25, 25)[0] as i32;
    let g_luma = gray_rgb.get_pixel(75, 25)[0] as i32;
    let b_luma = gray_rgb.get_pixel(125, 25)[0] as i32;
    assert!(
        (r_luma - 76).abs() <= 4,
        "red Rec.601 luma expected ~76, got {r_luma}"
    );
    assert!(
        (g_luma - 150).abs() <= 4,
        "green Rec.601 luma expected ~150, got {g_luma}"
    );
    assert!(
        (b_luma - 29).abs() <= 4,
        "blue Rec.601 luma expected ~29, got {b_luma}"
    );

    // 2. Clear look removes shadow gradient while preserving dark text contrast.
    let shadowed = make_shadowed_text_page(320, 240);
    let shadowed_png = encode_png(&shadowed);
    let clear_img = decode_rgb(
        &render(
            &shadowed_png,
            &SourceSettings::default(),
            &PageSettings {
                look: Look::Clear,
                ..PageSettings::default()
            },
            Quality::Original,
        )
        .expect("clear look")
        .bytes,
    );
    // Sample paper background on left and right halves (away from text rows).
    let left_bg = clear_img.get_pixel(40, 12)[0];
    let right_bg = clear_img.get_pixel(280, 12)[0];
    assert!(
        left_bg >= 220 && right_bg >= 210,
        "both halves should be clean bright paper: left={left_bg}, right={right_bg}"
    );
    assert!(
        (left_bg as i32 - right_bg as i32).abs() <= 25,
        "shadow gradient should be leveled: left={left_bg}, right={right_bg}"
    );
    // Sample dark text ink on shadowed right half (row 0 starts at y=30, x=240..248 is ink).
    let right_ink = clear_img.get_pixel(244, 32)[0];
    assert!(
        right_ink < 95,
        "text ink on shadowed side should stay dark: got {right_ink}"
    );

    // 3. Bw look produces strongly bimodal black/white output even under shadow.
    let bw_out = render(
        &shadowed_png,
        &SourceSettings::default(),
        &PageSettings {
            look: Look::Bw,
            ..PageSettings::default()
        },
        Quality::Original,
    )
    .expect("bw look");
    let bw_img = decode_rgb(&bw_out.bytes);
    let mut near_extreme = 0usize;
    let mut dark_count = 0usize;
    let mut bright_count = 0usize;
    let total = (bw_img.width() * bw_img.height()) as usize;
    for p in bw_img.pixels() {
        let v = p[0];
        if v <= 35 {
            near_extreme += 1;
            dark_count += 1;
        } else if v >= 220 {
            near_extreme += 1;
            bright_count += 1;
        }
    }
    let bimodal_ratio = near_extreme as f64 / total as f64;
    assert!(
        bimodal_ratio > 0.85,
        "expected strongly bimodal B/W histogram, got {:.3}",
        bimodal_ratio
    );
    assert!(
        dark_count > 500 && bright_count > total / 2,
        "expected both black text and white paper"
    );
}

#[test]
fn quality_presets_resize_correctly_and_never_upscale() {
    // Large 3000x2000 image -> Balanced = 2400x1600, Compact = 1600x1067.
    let mut large = RgbImage::from_pixel(3000, 2000, Rgb([230, 230, 230]));
    for y in (100..1900).step_by(80) {
        for x in 100..2900 {
            large.put_pixel(x, y, Rgb([40, 40, 40]));
        }
    }
    let large_jpg = encode_jpeg(&large, 92);

    let balanced = render(
        &large_jpg,
        &SourceSettings::default(),
        &PageSettings::default(),
        Quality::Balanced,
    )
    .expect("balanced");
    assert_eq!(
        (balanced.diagnostics.width, balanced.diagnostics.height),
        (BALANCED_MAX_LONG_SIDE, 1600)
    );

    let compact = render(
        &large_jpg,
        &SourceSettings::default(),
        &PageSettings::default(),
        Quality::Compact,
    )
    .expect("compact");
    assert_eq!(
        (compact.diagnostics.width, compact.diagnostics.height),
        (COMPACT_MAX_LONG_SIDE, 1067)
    );
    assert!(compact.bytes.len() < balanced.bytes.len());

    // Small 600x400 image must never be upscaled.
    let small = encode_jpeg(&RgbImage::from_pixel(600, 400, Rgb([210, 210, 210])), 90);
    let small_bal = render(
        &small,
        &SourceSettings::default(),
        &PageSettings::default(),
        Quality::Balanced,
    )
    .expect("small balanced");
    assert_eq!(
        (small_bal.diagnostics.width, small_bal.diagnostics.height),
        (600, 400)
    );

    // Thumbnail scales down larger images and never upscales smaller ones.
    let thumb = thumbnail(
        &small,
        &SourceSettings::default(),
        &PageSettings::default(),
        200,
    )
    .expect("thumb downscale");
    assert_eq!(
        (thumb.diagnostics.width, thumb.diagnostics.height),
        (200, 133)
    );

    let thumb_small = thumbnail(
        &small,
        &SourceSettings::default(),
        &PageSettings::default(),
        1000,
    )
    .expect("thumb no upscale");
    assert_eq!(
        (
            thumb_small.diagnostics.width,
            thumb_small.diagnostics.height
        ),
        (600, 400)
    );
}

#[test]
fn determinism_same_inputs_produce_identical_bytes() {
    let page_img = make_shadowed_text_page(320, 240);
    let bytes = encode_jpeg(&page_img, 90);
    let src = SourceSettings::default();
    let page = PageSettings {
        quad: Some(Quad {
            top_left: Point::new(0.05, 0.06),
            top_right: Point::new(0.94, 0.04),
            bottom_right: Point::new(0.96, 0.95),
            bottom_left: Point::new(0.04, 0.93),
        }),
        fine_rotation: 2.5,
        rotation90: Rotation90::Deg90,
        look: Look::Clear,
        ..PageSettings::default()
    };

    for look in [Look::Original, Look::Clear, Look::Gray, Look::Bw] {
        let mut p = page.clone();
        p.look = look;
        let a = render(&bytes, &src, &p, Quality::Balanced).expect("run 1");
        let b = render(&bytes, &src, &p, Quality::Balanced).expect("run 2");
        assert_eq!(
            a.bytes, b.bytes,
            "non-deterministic output for look {:?}",
            look
        );
        assert_eq!(a.diagnostics, b.diagnostics);
    }

    let d1 = detect_document(&bytes).expect("det 1");
    let d2 = detect_document(&bytes).expect("det 2");
    assert_eq!(d1, d2);
}

#[test]
fn cache_key_sensitivity_and_canonicalization() {
    let hash_lower = "a".repeat(64);
    let hash_upper = "A".repeat(64);
    let src = SourceSettings::default();
    let page = PageSettings::default();

    let k1 = cache_key(&hash_lower, &src, &page);
    let k2 = cache_key(&hash_upper, &src, &page);
    assert_eq!(k1.len(), 64);
    assert!(
        k1.chars()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
    );
    assert_eq!(k1, k2, "sha256 hex case should canonicalize");

    // -0.0 and +0.0 fine_rotation must yield identical cache keys.
    let mut neg_zero = page.clone();
    neg_zero.fine_rotation = -0.0;
    assert_eq!(k1, cache_key(&hash_lower, &src, &neg_zero));

    // Distinct settings must yield distinct cache keys.
    let mut left = page.clone();
    left.part = PagePart::Left;
    let mut right = page.clone();
    right.part = PagePart::Right;
    assert_ne!(
        cache_key(&hash_lower, &src, &left),
        cache_key(&hash_lower, &src, &right)
    );

    let mut clear_page = page.clone();
    clear_page.look = Look::Clear;
    assert_ne!(k1, cache_key(&hash_lower, &src, &clear_page));

    let mut rot_page = page.clone();
    rot_page.rotation90 = Rotation90::Deg90;
    assert_ne!(k1, cache_key(&hash_lower, &src, &rot_page));

    let mut book_src = src.clone();
    book_src.kind = SourceKind::Book;
    assert_ne!(k1, cache_key(&hash_lower, &book_src, &page));

    // render_cache_key distinguishes quality presets.
    assert_ne!(
        render_cache_key(&hash_lower, &src, &page, Quality::Balanced),
        render_cache_key(&hash_lower, &src, &page, Quality::Compact),
    );
}

#[test]
fn png_transparency_composites_onto_white_and_invalid_inputs_rejected() {
    // Transparent RGBA PNG: left half transparent black, right half opaque blue.
    let mut rgba = image::RgbaImage::new(40, 20);
    for y in 0..20 {
        for x in 0..20 {
            rgba.put_pixel(x, y, image::Rgba([0, 0, 0, 0]));
        }
        for x in 20..40 {
            rgba.put_pixel(x, y, image::Rgba([10, 20, 230, 255]));
        }
    }
    let mut png = Vec::new();
    PngEncoder::new(&mut png)
        .write_image(rgba.as_raw(), 40, 20, ExtendedColorType::Rgba8)
        .expect("encode rgba png");

    // Trigger processing via Quality::Balanced so PNG is composited and JPEG-encoded.
    let out = render(
        &png,
        &SourceSettings::default(),
        &PageSettings::default(),
        Quality::Balanced,
    )
    .expect("render transparent png");
    let decoded = decode_rgb(&out.bytes);
    let left = decoded.get_pixel(8, 10);
    let right = decoded.get_pixel(32, 10);
    assert!(
        left[0] > 240 && left[1] > 240 && left[2] > 240,
        "transparent area must composite onto white, got {:?}",
        left
    );
    assert!(
        right[2] > 180 && right[0] < 60,
        "opaque blue must remain blue, got {:?}",
        right
    );

    // Degenerate collinear quad rejected.
    let bad_quad = PageSettings {
        quad: Some(Quad {
            top_left: Point::new(0.2, 0.2),
            top_right: Point::new(0.5, 0.5),
            bottom_right: Point::new(0.8, 0.8),
            bottom_left: Point::new(0.5, 0.5),
        }),
        ..PageSettings::default()
    };
    assert!(matches!(
        render(
            &png,
            &SourceSettings::default(),
            &bad_quad,
            Quality::Original
        ),
        Err(ScanError::InvalidSetting(_))
    ));

    // Thumbnail with max_long_side == 0 rejected.
    assert!(matches!(
        thumbnail(
            &png,
            &SourceSettings::default(),
            &PageSettings::default(),
            0
        ),
        Err(ScanError::InvalidSetting(_))
    ));
}

#[test]
fn inspect_dimensions_and_encode_upright_jpeg_respect_exif_without_full_copy() {
    let raw = RgbImage::from_pixel(120, 80, Rgb([210, 220, 230]));
    let jpeg_rot = inject_exif_orientation(&encode_jpeg(&raw, 90), 6); // 90 deg CW -> 80x120
    assert_eq!(inspect_dimensions(&jpeg_rot).unwrap(), (80, 120));

    let png = encode_png(&raw);
    assert_eq!(inspect_dimensions(&png).unwrap(), (120, 80));
    assert!(inspect_dimensions(b"not-an-image").is_err());

    let encoded = encode_upright_jpeg(&png, 90).expect("encode upright jpeg");
    assert_eq!(&encoded[..2], &[0xFF, 0xD8]);
    assert_eq!(inspect_dimensions(&encoded).unwrap(), (120, 80));
}

#[test]
fn public_validators_reject_bowtie_and_concave_quads() {
    // Symmetric bow-tie (zero signed area)
    let symmetric_bowtie = Quad {
        top_left: Point::new(0.1, 0.1),
        top_right: Point::new(0.9, 0.9),
        bottom_right: Point::new(0.9, 0.1),
        bottom_left: Point::new(0.1, 0.9),
    };
    assert!(matches!(
        validate_quad(&symmetric_bowtie),
        Err(ScanError::InvalidSetting(_))
    ));

    // Asymmetric bow-tie (non-zero net signed area, self-intersecting edges)
    let asymmetric_bowtie = Quad {
        top_left: Point::new(0.1, 0.1),
        top_right: Point::new(0.9, 0.8),
        bottom_right: Point::new(0.9, 0.1),
        bottom_left: Point::new(0.1, 0.5),
    };
    assert!(matches!(
        validate_quad(&asymmetric_bowtie),
        Err(ScanError::InvalidSetting(_))
    ));

    // Concave dart quad (non-convex reflex vertex)
    let concave_dart = Quad {
        top_left: Point::new(0.1, 0.1),
        top_right: Point::new(0.9, 0.1),
        bottom_right: Point::new(0.4, 0.4),
        bottom_left: Point::new(0.1, 0.9),
    };
    assert!(matches!(
        validate_quad(&concave_dart),
        Err(ScanError::InvalidSetting(_))
    ));

    let valid = Quad {
        top_left: Point::new(0.1, 0.12),
        top_right: Point::new(0.9, 0.1),
        bottom_right: Point::new(0.92, 0.88),
        bottom_left: Point::new(0.08, 0.9),
    };
    assert!(validate_quad(&valid).is_ok());
    assert!(validate_source_settings(&SourceSettings::default()).is_ok());
    assert!(
        validate_page_settings(&PageSettings {
            quad: Some(valid),
            ..PageSettings::default()
        })
        .is_ok()
    );
    assert!(
        validate_settings(
            &SourceSettings::default(),
            &PageSettings {
                quad: Some(asymmetric_bowtie),
                ..PageSettings::default()
            }
        )
        .is_err()
    );
}
