//! Synthetic integration tests for Phase 2 book scanning capabilities:
//! - Real-time preview page boundary detection (1-2 quads, spine, stability, relative speed)
//! - Book spine detection, spread splitting, and automatic single vs. spread classification
//! - Model-free curved page dewarping (straightness residual check + failure diagnostic)
//! - Edge finger removal (inpainting + text-overlap diagnostic)
//! - Duplicate page detection (same page with shake/lighting vs. different page)
//! - End-to-end determinism and failure fallback semantics

use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::{ExtendedColorType, ImageEncoder, ImageReader, Rgb, RgbImage};
use scan_engine::{
    LiveFrameState, LiveGuidance, LiveLayoutHint, Look, PageFingerprint, PageLayout, PagePart,
    PageSettings, PageTurnAction, PageTurnFrameInput, PageTurnPhase, PageTurnState, Point, Quad,
    Quality, ScanError, SourceKind, SourceSettings, SplitLine, SpreadOrder,
    check_possible_duplicate, classify_page_layout, compare_page_fingerprints,
    confirm_page_turn_capture, detect_live_preview, detect_live_preview_rgb, detect_spine,
    evaluate_page_turn, page_fingerprint, page_fingerprint_rgb, page_turn_after_capture, render,
    thumbnail, tuning,
};
use std::io::Cursor;
use std::time::Instant;

fn encode_png(img: &RgbImage) -> Vec<u8> {
    let mut out = Vec::new();
    PngEncoder::new(&mut out)
        .write_image(
            img.as_raw(),
            img.width(),
            img.height(),
            ExtendedColorType::Rgb8,
        )
        .expect("encode png");
    out
}

fn encode_jpeg(img: &RgbImage, quality: u8) -> Vec<u8> {
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, quality)
        .write_image(
            img.as_raw(),
            img.width(),
            img.height(),
            ExtendedColorType::Rgb8,
        )
        .expect("encode jpeg");
    out
}

fn decode_rgb(bytes: &[u8]) -> RgbImage {
    ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .expect("guess format")
        .decode()
        .expect("decode rgb")
        .into_rgb8()
}

/// Draws synthetic word-like glyphs along a horizontal line at `y_center`.
fn draw_synthetic_text_line(
    img: &mut RgbImage,
    x_start: u32,
    x_end: u32,
    y_center: u32,
    line_height: u32,
    seed: u32,
    ink: Rgb<u8>,
) {
    let w = img.width();
    let h = img.height();
    let half_h = line_height / 2;
    let y0 = y_center.saturating_sub(half_h);
    let y1 = (y_center + half_h).min(h.saturating_sub(1));

    let mut x = x_start;
    let mut word_idx = seed;
    while x + 6 < x_end && x < w {
        word_idx = word_idx.wrapping_mul(1_103_515_245).wrapping_add(12_345);
        let word_len = 14 + ((word_idx >> 16) % 24);
        let gap = 5 + ((word_idx >> 24) % 7);
        let wx_end = (x + word_len).min(x_end).min(w);

        // Draw character-like strokes inside the word.
        let mut cx = x;
        while cx + 2 < wx_end {
            let char_h_trim = if (cx + seed).is_multiple_of(5) { 1 } else { 0 };
            let cy0 = (y0 + char_h_trim).min(y1);
            let cy1 = y1.saturating_sub(char_h_trim).max(cy0);
            for y in cy0..=cy1 {
                for dx in 0..3 {
                    let px = cx + dx;
                    if px < wx_end && (dx != 1 || y == cy0 || y == cy1 || y == y_center) {
                        img.put_pixel(px, y, ink);
                    }
                }
            }
            cx += 4;
        }
        x = wx_end + gap;
    }
}

/// Generates a flat synthetic single page with `num_lines` horizontal text lines.
fn make_flat_text_page(w: u32, h: u32, num_lines: u32, seed: u32) -> RgbImage {
    let mut img = RgbImage::from_pixel(w, h, Rgb([244, 241, 234]));
    let margin_x = w / 9;
    let margin_y = h / 10;
    let usable_h = h.saturating_sub(2 * margin_y);
    let line_h = (h / 42).clamp(6, 14);
    for i in 0..num_lines {
        let y_c = margin_y + (i * usable_h) / num_lines.max(1) + line_h;
        let line_end = if (i + seed).is_multiple_of(5) {
            // Short paragraph-ending line to test varying line lengths.
            w * 2 / 3
        } else {
            w - margin_x
        };
        draw_synthetic_text_line(
            &mut img,
            margin_x,
            line_end,
            y_c,
            line_h,
            seed + i * 17,
            Rgb([28, 28, 32]),
        );
    }
    img
}

/// Applies a known smooth book-page curl vertical displacement `dy(x, y)` plus
/// optional gutter shadow to a flat page, producing a curved synthetic book page.
fn warp_page_with_book_curl(
    flat: &RgbImage,
    curl_fn: impl Fn(f64, f64) -> f64,
    spine_on_left: bool,
) -> RgbImage {
    let w = flat.width();
    let h = flat.height();
    let mut out = RgbImage::from_pixel(w, h, Rgb([240, 237, 230]));
    for y in 0..h {
        let vn = 2.0 * (y as f64 / (h - 1) as f64) - 1.0;
        for x in 0..w {
            let un = 2.0 * (x as f64 / (w - 1) as f64) - 1.0;
            // Forward warp placed flat pixel (x, y_flat) at (x, y_flat + curl(un, vn)),
            // so inverse sampling reads from y_src = y - curl(un, vn).
            let dy = curl_fn(un, vn);
            let sy = y as f64 - dy;
            let px = if sy >= 0.0 && sy <= (h - 1) as f64 {
                let y0 = sy.floor() as u32;
                let y1 = (y0 + 1).min(h - 1);
                let fy = sy - y0 as f64;
                let p0 = flat.get_pixel(x, y0);
                let p1 = flat.get_pixel(x, y1);
                Rgb([
                    ((1.0 - fy) * p0[0] as f64 + fy * p1[0] as f64).round() as u8,
                    ((1.0 - fy) * p0[1] as f64 + fy * p1[1] as f64).round() as u8,
                    ((1.0 - fy) * p0[2] as f64 + fy * p1[2] as f64).round() as u8,
                ])
            } else {
                Rgb([240, 237, 230])
            };

            // Add realistic gutter shading near the spine side.
            let dist_from_spine = if spine_on_left {
                x as f64 / w as f64
            } else {
                (w - 1 - x) as f64 / w as f64
            };
            let shade = if dist_from_spine < 0.22 {
                let t = 1.0 - dist_from_spine / 0.22;
                1.0 - 0.32 * t * t
            } else {
                1.0
            };
            out.put_pixel(
                x,
                y,
                Rgb([
                    (px[0] as f64 * shade).round() as u8,
                    (px[1] as f64 * shade).round() as u8,
                    (px[2] as f64 * shade).round() as u8,
                ]),
            );
        }
    }
    out
}

/// Generates a synthetic open two-page book spread on a dark desk background,
/// with a tilted spine gutter at `(spine_top_x, spine_bottom_x)` in `[0, 1]`.
fn make_synthetic_book_spread(
    canvas_w: u32,
    canvas_h: u32,
    book_margin_x: u32,
    book_margin_y: u32,
    spine_top_x: f64,
    spine_bottom_x: f64,
) -> RgbImage {
    let mut img = RgbImage::from_pixel(canvas_w, canvas_h, Rgb([34, 38, 44]));
    let bx0 = book_margin_x;
    let bx1 = canvas_w - book_margin_x;
    let by0 = book_margin_y;
    let by1 = canvas_h - book_margin_y;
    let book_h = by1 - by0;

    // Fill open book paper with spine gutter shading valley.
    for y in by0..by1 {
        let t_y = (y - by0) as f64 / book_h.max(1) as f64;
        let sx = (spine_top_x * (1.0 - t_y) + spine_bottom_x * t_y) * canvas_w as f64;
        for x in bx0..bx1 {
            let dist = (x as f64 - sx).abs();
            let gutter_w = (canvas_w as f64 * 0.055).max(8.0);
            let shade = if dist < gutter_w {
                let g = 1.0 - dist / gutter_w;
                1.0 - 0.52 * g * g
            } else {
                1.0
            };
            let base_r = (242.0 * shade).round() as u8;
            let base_g = (239.0 * shade).round() as u8;
            let base_b = (232.0 * shade).round() as u8;
            img.put_pixel(x, y, Rgb([base_r, base_g, base_b]));
        }
    }

    // Draw distinct text columns on left page and right page (clean gutter gap at spine).
    let num_lines = 10u32;
    let line_h = (book_h / 36).clamp(5, 11);
    let pad_y = book_h / 10;
    let usable_h = book_h - 2 * pad_y;
    let gutter_margin = (canvas_w as f64 * 0.06).max(10.0) as u32;
    let outer_margin = (canvas_w as f64 * 0.05).max(10.0) as u32;

    for i in 0..num_lines {
        let yc = by0 + pad_y + (i * usable_h) / num_lines + line_h / 2;
        let t_y = (yc - by0) as f64 / book_h.max(1) as f64;
        let sx = ((spine_top_x * (1.0 - t_y) + spine_bottom_x * t_y) * canvas_w as f64) as u32;

        // Left page text line.
        let lx0 = bx0 + outer_margin;
        let lx1 = sx.saturating_sub(gutter_margin);
        if lx1 > lx0 + 20 {
            draw_synthetic_text_line(
                &mut img,
                lx0,
                lx1,
                yc,
                line_h,
                100 + i * 13,
                Rgb([26, 26, 30]),
            );
        }
        // Right page text line.
        let rx0 = sx + gutter_margin;
        let rx1 = bx1.saturating_sub(outer_margin);
        if rx1 > rx0 + 20 {
            draw_synthetic_text_line(
                &mut img,
                rx0,
                rx1,
                yc,
                line_h,
                500 + i * 19,
                Rgb([26, 26, 30]),
            );
        }
    }

    img
}

/// Generates a synthetic portrait single book page on a dark desk background.
fn make_synthetic_single_book_on_desk(canvas_w: u32, canvas_h: u32) -> RgbImage {
    let mut img = RgbImage::from_pixel(canvas_w, canvas_h, Rgb([32, 36, 42]));
    let mx = canvas_w / 7;
    let my = canvas_h / 12;
    let page = make_flat_text_page(canvas_w - 2 * mx, canvas_h - 2 * my, 12, 42);
    for y in 0..page.height() {
        for x in 0..page.width() {
            img.put_pixel(mx + x, my + y, *page.get_pixel(x, y));
        }
    }
    img
}

/// Paints a realistic skin-colored thumb ellipse entering from the left edge of `img`.
fn paint_thumb_on_left_edge(img: &mut RgbImage, center_y: u32, reach_x: u32, radius_y: u32) {
    let w = img.width();
    let h = img.height();
    let rx = reach_x.max(1) as f64;
    let ry = radius_y.max(1) as f64;
    for y in 0..h {
        let dy = (y as f64 - center_y as f64) / ry;
        if dy.abs() > 1.0 {
            continue;
        }
        for x in 0..w.min(reach_x + 2) {
            let dx = x as f64 / rx;
            let r2 = dx * dx + dy * dy;
            if r2 <= 1.0 {
                // Subtle realistic skin shading from knuckle to fingertip.
                let shade = 1.0 - 0.14 * r2;
                let r = (206.0 * shade).round() as u8;
                let g = (152.0 * shade).round() as u8;
                let b = (122.0 * shade).round() as u8;
                img.put_pixel(x, y, Rgb([r, g, b]));
            }
        }
    }
}

/// Measures the vertical straightness residual (RMS deviation from a fitted straight
/// line per text band, in pixels) across horizontal strips of a rendered page.
fn measure_text_line_straightness_rms(img: &RgbImage, expected_lines: usize) -> f64 {
    let w = img.width() as usize;
    let h = img.height() as usize;
    // Sample across the text block width (margin is w/9).
    let x_lo = w / 8;
    let x_hi = w * 7 / 8;
    let strips = 20usize;
    let strip_w = ((x_hi - x_lo) / strips).max(1);

    // Collect vertical centers of ink clusters in each strip.
    let mut strip_ys: Vec<Vec<(f64, f64)>> = Vec::with_capacity(strips);
    for s in 0..strips {
        let sx0 = x_lo + s * strip_w;
        let sx1 = (sx0 + strip_w).min(x_hi);
        let cx = (sx0 + sx1) as f64 * 0.5;
        let mut row_dark = vec![false; h];
        for (y, is_dark) in row_dark.iter_mut().enumerate() {
            let mut dark_px = 0usize;
            for x in sx0..sx1 {
                let p = img.get_pixel(x as u32, y as u32);
                let luma =
                    (u32::from(p[0]) * 30 + u32::from(p[1]) * 59 + u32::from(p[2]) * 11) / 100;
                if luma < 140 {
                    dark_px += 1;
                }
            }
            if dark_px >= 2 {
                *is_dark = true;
            }
        }
        let mut centers = Vec::new();
        let mut y = 0usize;
        while y < h {
            if !row_dark[y] {
                y += 1;
                continue;
            }
            let y0 = y;
            while y < h && row_dark[y] {
                y += 1;
            }
            let y1 = y - 1;
            if y1 - y0 >= 2 && y1 - y0 <= h / 12 {
                centers.push((cx, (y0 + y1) as f64 * 0.5));
            }
        }
        strip_ys.push(centers);
    }

    // Track lines greedily across strips and measure straight-line fit RMS per line.
    let mut tracks: Vec<Vec<(f64, f64)>> = Vec::new();
    for pts in strip_ys {
        for (cx, cy) in pts {
            let mut best_t = None;
            let mut best_dy = 14.0f64;
            for (ti, tr) in tracks.iter().enumerate() {
                let last = tr[tr.len() - 1];
                let dy = (cy - last.1).abs();
                if dy < best_dy && cx > last.0 {
                    best_dy = dy;
                    best_t = Some(ti);
                }
            }
            if let Some(ti) = best_t {
                tracks[ti].push((cx, cy));
            } else {
                tracks.push(vec![(cx, cy)]);
            }
        }
    }

    let mut line_rms = Vec::new();
    for tr in tracks {
        if tr.len() < 8 {
            continue;
        }
        let n = tr.len() as f64;
        let mx = tr.iter().map(|p| p.0).sum::<f64>() / n;
        let my = tr.iter().map(|p| p.1).sum::<f64>() / n;
        let mut num = 0.0;
        let mut den = 0.0;
        for &(x, y) in &tr {
            num += (x - mx) * (y - my);
            den += (x - mx) * (x - mx);
        }
        let slope = if den > 1e-9 { num / den } else { 0.0 };
        let intercept = my - slope * mx;
        let mse = tr
            .iter()
            .map(|&(x, y)| {
                let err = y - (slope * x + intercept);
                err * err
            })
            .sum::<f64>()
            / n;
        line_rms.push(mse.sqrt());
    }

    assert!(
        line_rms.len() >= expected_lines,
        "expected at least {expected_lines} measurable text lines, found {}",
        line_rms.len()
    );
    line_rms.iter().sum::<f64>() / line_rms.len() as f64
}

#[test]
fn dewarp_straightens_curved_book_page_below_residual_threshold() {
    let flat = make_flat_text_page(560, 740, 12, 7);
    // Strong realistic book arch + spine curl + top-to-bottom perspective variation.
    let curved = warp_page_with_book_curl(
        &flat,
        |u, v| {
            let spine_t = ((1.0 - u) * 0.5).clamp(0.0, 1.0); // 1 at left spine, 0 at right edge
            let arch = -22.0 * (1.0 - u * u);
            let spine_curl = 34.0 * spine_t * spine_t * spine_t;
            let persp_curl = 12.0 * v * spine_t * spine_t;
            arch + spine_curl + persp_curl
        },
        true,
    );

    let curved_rms = measure_text_line_straightness_rms(&curved, 8);
    assert!(
        curved_rms > 4.0,
        "synthetic curved input should have noticeable curvature, got RMS {curved_rms:.2}"
    );

    let bytes = encode_png(&curved);
    let src = SourceSettings {
        kind: SourceKind::Book,
        layout: PageLayout::Single,
        ..SourceSettings::default()
    };
    let page = PageSettings {
        look: Look::Original,
        ..PageSettings::default()
    };

    let out = render(&bytes, &src, &page, Quality::Original).expect("dewarp render");
    assert!(
        !out.diagnostics.dewarp_failed,
        "dewarp should succeed on curved text page"
    );
    assert!(!out.diagnostics.split_failed);
    assert!(!out.diagnostics.finger_over_text);

    let rectified = decode_rgb(&out.bytes);
    let rectified_rms = measure_text_line_straightness_rms(&rectified, 8);
    assert!(
        rectified_rms < tuning::DEWARP_STRAIGHTNESS_TARGET_PX,
        "dewarped lines should be straight below {:.2}px RMS: curved={curved_rms:.2}px -> rectified={rectified_rms:.2}px",
        tuning::DEWARP_STRAIGHTNESS_TARGET_PX
    );
    assert!(
        rectified_rms < curved_rms * 0.45,
        "dewarping must substantially reduce curvature: curved={curved_rms:.2}px -> rectified={rectified_rms:.2}px"
    );
}

#[test]
fn dewarp_fails_gracefully_on_blank_or_textless_page_with_diagnostic() {
    // Blank cream paper with perspective quad: no text lines -> perspective only + dewarp_failed.
    let mut canvas = RgbImage::from_pixel(400, 500, Rgb([30, 35, 40]));
    for y in 60..440 {
        for x in 50..350 {
            canvas.put_pixel(x, y, Rgb([242, 240, 234]));
        }
    }
    let bytes = encode_png(&canvas);
    let src = SourceSettings {
        kind: SourceKind::Book,
        layout: PageLayout::Single,
        ..SourceSettings::default()
    };
    let page = PageSettings {
        quad: Some(Quad {
            top_left: Point::new(50.0 / 400.0, 60.0 / 500.0),
            top_right: Point::new(350.0 / 400.0, 60.0 / 500.0),
            bottom_right: Point::new(350.0 / 400.0, 440.0 / 500.0),
            bottom_left: Point::new(50.0 / 400.0, 440.0 / 500.0),
        }),
        ..PageSettings::default()
    };

    let out = render(&bytes, &src, &page, Quality::Original).expect("fallback render");
    assert!(
        out.diagnostics.dewarp_failed,
        "textless book page must set dewarp_failed = true"
    );
    // Perspective crop should still have run (300x380 roughly).
    assert!(
        out.diagnostics.width >= 290 && out.diagnostics.width <= 310,
        "perspective crop must still apply when dewarp fails, got {}x{}",
        out.diagnostics.width,
        out.diagnostics.height
    );
}

#[test]
fn spine_detection_and_spread_splitting_locate_and_slice_accurately() {
    let expected_top = 0.48;
    let expected_bot = 0.52;
    let spread = make_synthetic_book_spread(800, 560, 40, 40, expected_top, expected_bot);
    let bytes = encode_jpeg(&spread, 92);

    let spine = detect_spine(&bytes).expect("detect spine");
    assert!(spine.found, "expected spine to be detected in open spread");
    assert!(
        spine.confidence >= 0.45,
        "expected strong spine confidence, got {:.3}",
        spine.confidence
    );
    let line = spine.split.expect("split line present");
    let mid_expected = 0.5 * (expected_top + expected_bot);
    let mid_got = 0.5 * (line.top_x + line.bottom_x);
    assert!(
        (mid_got - mid_expected).abs() < 0.04,
        "spine midpoint error too large: got ({:.3}, {:.3}), expected ({:.3}, {:.3})",
        line.top_x,
        line.bottom_x,
        expected_top,
        expected_bot
    );
    assert!(
        (line.top_x - expected_top).abs() < 0.06 && (line.bottom_x - expected_bot).abs() < 0.06,
        "spine endpoints drifted too far: got ({:.3}, {:.3}), expected ({:.3}, {:.3})",
        line.top_x,
        line.bottom_x,
        expected_top,
        expected_bot
    );

    // Render left and right halves via automatic spine split (source.split = None).
    let src = SourceSettings {
        kind: SourceKind::Book,
        layout: PageLayout::Spread,
        split: None,
        ..SourceSettings::default()
    };
    let left_out = render(
        &bytes,
        &src,
        &PageSettings {
            part: PagePart::Left,
            ..PageSettings::default()
        },
        Quality::Original,
    )
    .expect("render left half");
    let right_out = render(
        &bytes,
        &src,
        &PageSettings {
            part: PagePart::Right,
            ..PageSettings::default()
        },
        Quality::Original,
    )
    .expect("render right half");

    assert!(!left_out.diagnostics.split_failed);
    assert!(!right_out.diagnostics.split_failed);
    assert!(
        left_out.diagnostics.width < 460 && left_out.diagnostics.width > 340,
        "left page width should be ~half spread, got {}",
        left_out.diagnostics.width
    );
    assert!(
        right_out.diagnostics.width < 460 && right_out.diagnostics.width > 340,
        "right page width should be ~half spread, got {}",
        right_out.diagnostics.width
    );
    assert_ne!(
        left_out.bytes, right_out.bytes,
        "left and right pages must differ"
    );

    // Explicit user-adjusted split line override slices at the exact requested ratio.
    let manual_src = SourceSettings {
        kind: SourceKind::Book,
        layout: PageLayout::Spread,
        split: Some(SplitLine::vertical(0.40)),
        ..SourceSettings::default()
    };
    let manual_left = render(
        &bytes,
        &manual_src,
        &PageSettings {
            part: PagePart::Left,
            ..PageSettings::default()
        },
        Quality::Original,
    )
    .expect("manual split left");
    assert!(!manual_left.diagnostics.split_failed);
    assert_eq!(manual_left.diagnostics.width, 320);
}

#[test]
fn spread_split_failure_keeps_single_whole_page_and_sets_diagnostic() {
    // A uniform single portrait page with continuous text across the center has no spine.
    let single = make_flat_text_page(420, 600, 12, 99);
    let bytes = encode_png(&single);
    let src = SourceSettings {
        kind: SourceKind::Book,
        layout: PageLayout::Spread,
        split: None,
        ..SourceSettings::default()
    };
    let page = PageSettings {
        part: PagePart::Left,
        ..PageSettings::default()
    };

    let out = render(&bytes, &src, &page, Quality::Original).expect("split failure fallback");
    assert!(
        out.diagnostics.split_failed,
        "spread render with no detectable spine must set split_failed = true"
    );
    // Must stay as a whole single page (not cropped to half width).
    assert_eq!(
        out.diagnostics.width, 420,
        "when splitting fails, page must remain unsplit"
    );
}

#[test]
fn classify_page_layout_distinguishes_single_and_spread() {
    let spread = make_synthetic_book_spread(800, 560, 40, 35, 0.50, 0.50);
    let spread_cls = classify_page_layout(&encode_jpeg(&spread, 90)).expect("classify spread");
    assert_eq!(
        spread_cls.layout,
        PageLayout::Spread,
        "expected spread classification, got {:?}",
        spread_cls
    );
    assert!(spread_cls.confidence >= 0.5);
    assert!(spread_cls.spine.is_some());

    let single_desk = make_synthetic_single_book_on_desk(520, 720);
    let single_cls = classify_page_layout(&encode_jpeg(&single_desk, 90)).expect("classify single");
    assert_eq!(
        single_cls.layout,
        PageLayout::Single,
        "expected single classification, got {:?}",
        single_cls
    );
    assert!(single_cls.confidence >= 0.5);
}

#[test]
fn finger_removal_inpaints_margin_finger_and_flags_text_overlap() {
    // Case 1: Finger strictly on left white margin (does NOT overlap text).
    let mut margin_page = make_flat_text_page(480, 640, 10, 31);
    // Text starts at x = 480 / 9 = 53. Keep thumb strictly within x <= 38.
    paint_thumb_on_left_edge(&mut margin_page, 320, 36, 48);

    // Sanity check: thumb pixel is skin-colored before processing.
    let before = margin_page.get_pixel(14, 320);
    assert!(before[0] > 170 && before[0] > before[2] + 40);

    let src = SourceSettings {
        kind: SourceKind::Book,
        layout: PageLayout::Single,
        finger: true,
        ..SourceSettings::default()
    };
    let page = PageSettings::default();

    let clean_out = render(&encode_png(&margin_page), &src, &page, Quality::Original)
        .expect("margin finger render");
    assert!(
        !clean_out.diagnostics.finger_over_text,
        "margin-only finger must not flag finger_over_text"
    );
    let clean_img = decode_rgb(&clean_out.bytes);
    let after = clean_img.get_pixel(14, 320);
    // Replaced with surrounding paper color (~[244, 241, 234], low R-B chroma).
    assert!(
        after[0] > 215
            && after[1] > 210
            && after[2] > 200
            && (after[0] as i32 - after[2] as i32).abs() < 25,
        "margin finger pixel should be filled with paper color, got {:?}",
        after
    );

    // Case 2: Finger intrudes deeply over text lines -> still inpainted + finger_over_text = true.
    let mut overlap_page = make_flat_text_page(480, 640, 10, 31);
    paint_thumb_on_left_edge(&mut overlap_page, 320, 125, 58);

    let overlap_out = render(&encode_png(&overlap_page), &src, &page, Quality::Original)
        .expect("overlap finger render");
    assert!(
        overlap_out.diagnostics.finger_over_text,
        "finger overlapping text must set finger_over_text = true"
    );
    let overlap_img = decode_rgb(&overlap_out.bytes);
    let filled = overlap_img.get_pixel(20, 320);
    assert!(
        filled[0] > 210 && filled[1] > 205 && filled[2] > 195,
        "skin region should still be inpainted even when flagging overlap, got {:?}",
        filled
    );
}

#[test]
fn live_preview_detects_pages_spine_stability_and_is_faster_than_full_render() {
    let spread = make_synthetic_book_spread(640, 448, 36, 30, 0.50, 0.50);
    let spread_jpg = encode_jpeg(&spread, 85);

    let d1 = detect_live_preview(&spread_jpg, LiveLayoutHint::Auto, None).expect("live frame 1");
    assert_eq!(d1.detected_layout, PageLayout::Spread);
    assert_eq!(
        d1.pages.len(),
        2,
        "spread live detection should return 2 page quads"
    );
    assert!(
        d1.spine.is_some(),
        "spread live detection should include spine"
    );
    assert!(d1.confidence >= 0.45);
    assert_eq!(
        d1.stability, 0.0,
        "first frame without predecessor has stability 0.0"
    );

    // Second identical frame -> high stability, near-zero scene change.
    let d2 = detect_live_preview(&spread_jpg, LiveLayoutHint::Auto, Some(&d1.frame_state))
        .expect("live frame 2");
    assert!(
        d2.stability >= 0.85,
        "steady consecutive frame must report high stability, got {:.3}",
        d2.stability
    );
    assert!(
        d2.scene_change < 0.05,
        "identical frame should have near-zero scene_change, got {:.3}",
        d2.scene_change
    );

    // Dramatically different frame (page turned / blank dark desk) -> low stability, high scene change.
    let turned = make_synthetic_single_book_on_desk(448, 640);
    let d3 = detect_live_preview(
        &encode_jpeg(&turned, 85),
        LiveLayoutHint::Auto,
        Some(&d2.frame_state),
    )
    .expect("live frame 3");
    assert_eq!(d3.detected_layout, PageLayout::Single);
    assert_eq!(d3.pages.len(), 1);
    assert!(
        d3.stability < 0.5,
        "large page change should drop stability, got {:.3}",
        d3.stability
    );
    assert!(
        d3.scene_change > 0.15,
        "page turn should increase scene_change, got {:.3}",
        d3.scene_change
    );

    // Raw RGB entry point matches encoded path cleanly.
    let raw_det = detect_live_preview_rgb(
        spread.as_raw(),
        spread.width(),
        spread.height(),
        LiveLayoutHint::Spread,
        None,
    )
    .expect("live raw rgb");
    assert_eq!(raw_det.pages.len(), 2);
    assert!(raw_det.spine.is_some());

    // Relative speed check: live preview detection on a preview frame must be
    // significantly faster than full-resolution book render on a large capture.
    let large_spread = make_synthetic_book_spread(2000, 1400, 90, 75, 0.50, 0.50);
    let large_jpg = encode_jpeg(&large_spread, 88);
    let full_src = SourceSettings {
        kind: SourceKind::Book,
        layout: PageLayout::Spread,
        finger: true,
        ..SourceSettings::default()
    };
    let full_page = PageSettings {
        part: PagePart::Left,
        look: Look::Clear,
        ..PageSettings::default()
    };

    let t_full_start = Instant::now();
    let _ = render(&large_jpg, &full_src, &full_page, Quality::Original).expect("full book render");
    let full_elapsed = t_full_start.elapsed();

    let t_live_start = Instant::now();
    let _ = detect_live_preview_rgb(
        spread.as_raw(),
        spread.width(),
        spread.height(),
        LiveLayoutHint::Auto,
        Some(&d1.frame_state),
    )
    .expect("live timed");
    let live_elapsed = t_live_start.elapsed();

    assert!(
        live_elapsed * 4 < full_elapsed,
        "live preview ({live_elapsed:?}) should be at least 4x faster than full book render ({full_elapsed:?})"
    );
}

#[test]
fn duplicate_detection_distinguishes_same_page_from_turned_page() {
    let page_a = make_flat_text_page(480, 640, 12, 11);

    // Simulate slight hand shake (shift 4px right, 3px down) and slight exposure shift (+10 brightness).
    let mut page_a_shifted = RgbImage::from_pixel(480, 640, Rgb([250, 247, 240]));
    for y in 3..640 {
        for x in 4..480 {
            let p = page_a.get_pixel(x - 4, y - 3);
            page_a_shifted.put_pixel(
                x,
                y,
                Rgb([
                    p[0].saturating_add(10),
                    p[1].saturating_add(10),
                    p[2].saturating_add(10),
                ]),
            );
        }
    }

    // Distinct second page: different paragraph layout & line count/positions.
    let mut page_b = RgbImage::from_pixel(480, 640, Rgb([244, 241, 234]));
    // Large dark diagram box in top half + sparse lines in bottom half (different page content).
    for y in 70..260 {
        for x in 80..400 {
            if (x / 20 + y / 20) % 2 == 0 {
                page_b.put_pixel(x, y, Rgb([45, 45, 50]));
            }
        }
    }
    for i in 0..5u32 {
        draw_synthetic_text_line(
            &mut page_b,
            60,
            410,
            320 + i * 52,
            10,
            777 + i * 29,
            Rgb([25, 25, 28]),
        );
    }

    let bytes_a = encode_jpeg(&page_a, 88);
    let bytes_a2 = encode_jpeg(&page_a_shifted, 82);
    let bytes_b = encode_jpeg(&page_b, 88);

    let same = check_possible_duplicate(&bytes_a, &bytes_a2).expect("check same");
    assert!(
        same.is_possible_duplicate,
        "slightly shifted same page should be flagged as possible duplicate, similarity={:.3}",
        same.similarity
    );

    let diff = check_possible_duplicate(&bytes_a, &bytes_b).expect("check diff");
    assert!(
        !diff.is_possible_duplicate,
        "different page must not be flagged as duplicate, similarity={:.3}",
        diff.similarity
    );
    assert!(
        same.similarity > diff.similarity + 0.25,
        "same similarity ({:.3}) should be much higher than different ({:.3})",
        same.similarity,
        diff.similarity
    );

    // Fingerprint API must match direct image comparison.
    let fp_a = page_fingerprint(&bytes_a).expect("fp a");
    let fp_b = page_fingerprint(&bytes_b).expect("fp b");
    assert_eq!(compare_page_fingerprints(&fp_a, &fp_b), diff);
}

#[test]
fn book_pipeline_is_strictly_deterministic() {
    let spread = make_synthetic_book_spread(640, 448, 30, 26, 0.49, 0.51);
    let mut with_thumb = spread.clone();
    paint_thumb_on_left_edge(&mut with_thumb, 220, 56, 36);
    let bytes = encode_jpeg(&with_thumb, 90);

    let src = SourceSettings {
        kind: SourceKind::Book,
        layout: PageLayout::Spread,
        split: None,
        finger: true,
        ..SourceSettings::default()
    };
    let page = PageSettings {
        part: PagePart::Left,
        look: Look::Clear,
        ..PageSettings::default()
    };

    let r1 = render(&bytes, &src, &page, Quality::Balanced).expect("book run 1");
    let r2 = render(&bytes, &src, &page, Quality::Balanced).expect("book run 2");
    assert_eq!(
        r1.bytes, r2.bytes,
        "book render output must be bit-identical"
    );
    assert_eq!(r1.diagnostics, r2.diagnostics);

    let l1 = detect_live_preview(&bytes, LiveLayoutHint::Auto, None).expect("live 1");
    let l2 = detect_live_preview(&bytes, LiveLayoutHint::Auto, None).expect("live 2");
    assert_eq!(l1, l2);

    let c1 = classify_page_layout(&bytes).expect("cls 1");
    let c2 = classify_page_layout(&bytes).expect("cls 2");
    assert_eq!(c1, c2);
}

#[test]
fn spread_split_failure_refuses_duplicate_secondary_half_in_render() {
    let single = make_flat_text_page(420, 600, 12, 99);
    let bytes = encode_png(&single);

    // LeftFirst: Left keeps the whole single page with split_failed = true; Right is rejected.
    let src_lf = SourceSettings {
        kind: SourceKind::Book,
        layout: PageLayout::Spread,
        split: None,
        order: SpreadOrder::LeftFirst,
        ..SourceSettings::default()
    };
    let left_lf = render(
        &bytes,
        &src_lf,
        &PageSettings {
            part: PagePart::Left,
            ..PageSettings::default()
        },
        Quality::Original,
    )
    .expect("primary half falls back to whole page");
    assert!(left_lf.diagnostics.split_failed);
    assert_eq!(left_lf.diagnostics.width, 420);

    let right_lf = render(
        &bytes,
        &src_lf,
        &PageSettings {
            part: PagePart::Right,
            ..PageSettings::default()
        },
        Quality::Original,
    );
    assert!(
        matches!(right_lf, Err(ScanError::SplitFailed)),
        "secondary half must not duplicate the full page on split failure, got {:?}",
        right_lf.map(|r| r.diagnostics)
    );

    // RightFirst: Right is primary (keeps whole page); Left is secondary (rejected).
    let src_rf = SourceSettings {
        order: SpreadOrder::RightFirst,
        ..src_lf
    };
    let right_rf = render(
        &bytes,
        &src_rf,
        &PageSettings {
            part: PagePart::Right,
            ..PageSettings::default()
        },
        Quality::Original,
    )
    .expect("primary half in right-first keeps whole page");
    assert!(right_rf.diagnostics.split_failed);
    assert!(matches!(
        render(
            &bytes,
            &src_rf,
            &PageSettings {
                part: PagePart::Left,
                ..PageSettings::default()
            },
            Quality::Original,
        ),
        Err(ScanError::SplitFailed)
    ));
}

#[test]
fn thumbnail_pre_downscales_while_matching_book_diagnostics() {
    // Large curved book page with a finger overlapping text.
    let flat = make_flat_text_page(1400, 1800, 12, 7);
    let mut curved = warp_page_with_book_curl(
        &flat,
        |u, v| {
            let spine_t = ((1.0 - u) * 0.5).clamp(0.0, 1.0);
            -35.0 * (1.0 - u * u) + 55.0 * spine_t * spine_t * spine_t + 16.0 * v * spine_t * spine_t
        },
        true,
    );
    paint_thumb_on_left_edge(&mut curved, 900, 360, 150);
    let bytes = encode_jpeg(&curved, 88);

    let src = SourceSettings {
        kind: SourceKind::Book,
        layout: PageLayout::Single,
        finger: true,
        ..SourceSettings::default()
    };
    let page = PageSettings {
        look: Look::Clear,
        ..PageSettings::default()
    };

    let full = render(&bytes, &src, &page, Quality::Original).expect("full render");
    let thumb = thumbnail(&bytes, &src, &page, 320).expect("thumb render");
    assert!(thumb.diagnostics.width <= 320 && thumb.diagnostics.height <= 320);
    assert_eq!(thumb.diagnostics.dewarp_failed, full.diagnostics.dewarp_failed);
    assert_eq!(thumb.diagnostics.split_failed, full.diagnostics.split_failed);
    assert_eq!(
        thumb.diagnostics.finger_over_text,
        full.diagnostics.finger_over_text
    );
}

#[test]
fn extreme_dimensions_and_untrusted_inputs_never_panic() {
    // 1. Skinny image (32x4000) downscales below dewarp minimum width -> must not panic.
    let skinny = RgbImage::from_pixel(32, 4000, Rgb([230, 230, 230]));
    let skinny_png = encode_png(&skinny);
    let book_single = SourceSettings {
        kind: SourceKind::Book,
        layout: PageLayout::Single,
        finger: true,
        ..SourceSettings::default()
    };
    let skinny_res = render(
        &skinny_png,
        &book_single,
        &PageSettings::default(),
        Quality::Original,
    )
    .expect("skinny book page must not panic");
    assert!(skinny_res.diagnostics.dewarp_failed);

    // 2. 1-pixel-wide image in spread mode with explicit split must not panic on clamp(1, 0).
    let one_px = RgbImage::from_pixel(1, 40, Rgb([200, 200, 200]));
    let one_px_png = encode_png(&one_px);
    let spread_src = SourceSettings {
        kind: SourceKind::Book,
        layout: PageLayout::Spread,
        split: Some(SplitLine::vertical(0.5)),
        ..SourceSettings::default()
    };
    let _ = render(
        &one_px_png,
        &spread_src,
        &PageSettings {
            part: PagePart::Left,
            ..PageSettings::default()
        },
        Quality::Original,
    );

    // 3. Live preview on tiny 1x1 / 1x64 / 64x1 buffers and extreme prev_frame floats.
    for (w, h) in [(1u32, 1u32), (1, 64), (64, 1), (16, 16)] {
        let rgb = vec![128u8; (w * h * 3) as usize];
        let bad_prev = LiveFrameState {
            grid_size: 16,
            luma_grid: vec![0u8; 256],
            pages: vec![Quad {
                top_left: Point::new(1e20, -1e20),
                top_right: Point::new(f64::NAN, f64::INFINITY),
                bottom_right: Point::new(1e30, 1e30),
                bottom_left: Point::new(0.0, 0.0),
            }],
        };
        let det = detect_live_preview_rgb(&rgb, w, h, LiveLayoutHint::Auto, Some(&bad_prev))
            .expect("tiny live preview must not panic");
        assert!(det.stability.is_finite());
        assert!(det.scene_change.is_finite());
    }

    // 4. Malformed huge grid_size in fingerprint comparison must not overflow or panic.
    let huge_fp = PageFingerprint {
        grid_size: u32::MAX,
        contrast_grid: Vec::new(),
    };
    let cmp = compare_page_fingerprints(&huge_fp, &huge_fp);
    assert!(!cmp.is_possible_duplicate);
    assert_eq!(cmp.similarity, 0.0);
}

/// Applies deterministic small exposure, contrast, and sensor noise perturbations
/// to simulate a stationary handheld or mounted camera.
fn perturb_stationary_frame(base: &RgbImage, frame_idx: u32) -> RgbImage {
    let w = base.width();
    let h = base.height();
    let mut out = RgbImage::new(w, h);
    let exposure_shift: i32 = match frame_idx % 5 {
        0 => 0,
        1 => 12,
        2 => -10,
        3 => 8,
        _ => -6,
    };
    let contrast_num: i32 = match frame_idx % 4 {
        0 => 100,
        1 => 106,
        2 => 94,
        _ => 103,
    };
    for y in 0..h {
        for x in 0..w {
            let p = base.get_pixel(x, y);
            let hash = x
                .wrapping_mul(374_761_393)
                .wrapping_add(y.wrapping_mul(668_265_263))
                .wrapping_add(frame_idx.wrapping_mul(2_246_822_519));
            let noise = ((hash >> 24) % 15) as i32 - 7;
            let adjust = |c: u8| -> u8 {
                let v = (((i32::from(c) - 128) * contrast_num) / 100) + 128 + exposure_shift + noise;
                v.clamp(0, 255) as u8
            };
            out.put_pixel(x, y, Rgb([adjust(p[0]), adjust(p[1]), adjust(p[2])]));
        }
    }
    out
}

/// Generates a synthetic book spread with a distinct page layout (e.g. different text
/// blocks and shaded diagram regions) so two pages produce distinct fingerprints.
fn make_distinct_spread(canvas_w: u32, canvas_h: u32, variant: u32) -> RgbImage {
    let mut img = make_synthetic_book_spread(canvas_w, canvas_h, 24, 18, 0.50, 0.50);
    // Clear interior ink and draw variant-specific chapter blocks/illustrations.
    let bx0 = 36u32;
    let bx1 = canvas_w - 36;
    let by0 = 28u32;
    let by1 = canvas_h - 28;
    let mid = canvas_w / 2;
    for y in by0..by1 {
        for x in bx0..bx1 {
            if x.abs_diff(mid) > 10 {
                img.put_pixel(x, y, Rgb([242, 239, 232]));
            }
        }
    }
    if variant == 0 {
        // Page A: dense dark block in upper-left, wide lines in lower-right.
        for y in (by0 + 10)..(by0 + 80) {
            for x in (bx0 + 8)..(mid - 16) {
                if (y - by0) % 10 < 6 {
                    img.put_pixel(x, y, Rgb([26, 26, 30]));
                }
            }
        }
        for y in (by0 + 105)..(by1 - 12) {
            for x in (mid + 16)..(bx1 - 12) {
                if (y - by0) % 9 < 5 {
                    img.put_pixel(x, y, Rgb([26, 26, 30]));
                }
            }
        }
    } else {
        // Page B: figure box in upper-right, dense block in lower-left.
        for y in (by0 + 12)..(by0 + 86) {
            for x in (mid + 18)..(bx1 - 14) {
                img.put_pixel(x, y, Rgb([42, 46, 52]));
            }
        }
        for y in (by0 + 100)..(by1 - 10) {
            for x in (bx0 + 10)..(mid - 18) {
                if (y - by0) % 8 < 5 {
                    img.put_pixel(x, y, Rgb([26, 26, 30]));
                }
            }
        }
    }
    img
}

/// Simulates a hand/page sweeping across the viewfinder during a page turn.
fn make_hand_turning_frame(canvas_w: u32, canvas_h: u32, step: u32) -> RgbImage {
    let mut img = RgbImage::from_pixel(canvas_w, canvas_h, Rgb([40, 44, 50]));
    let sweep_x = ((step + 1) * canvas_w / 5).min(canvas_w - 1);
    for y in 0..canvas_h {
        for x in 0..sweep_x {
            img.put_pixel(x, y, Rgb([175, 138, 114]));
        }
    }
    img
}

fn feed_page_turn_frame(
    state: &mut PageTurnState,
    prev_frame: &mut Option<LiveFrameState>,
    last_captured_fp: &mut Option<PageFingerprint>,
    frame: &RgbImage,
    now: u64,
) -> bool {
    let w = frame.width();
    let h = frame.height();
    let det = detect_live_preview_rgb(
        frame.as_raw(),
        w,
        h,
        LiveLayoutHint::Spread,
        prev_frame.as_ref(),
    )
    .expect("live preview");
    *prev_frame = Some(det.frame_state.clone());

    let decision = evaluate_page_turn(
        state,
        &PageTurnFrameInput {
            has_page: !det.pages.is_empty(),
            guidance: det.guidance,
            stability: det.stability,
            scene_change: det.scene_change,
            now_ms: now,
            has_previous_capture: last_captured_fp.is_some(),
        },
    );
    *state = decision.next_state;

    match decision.action {
        PageTurnAction::None => false,
        PageTurnAction::Capture => {
            let fp = page_fingerprint_rgb(frame.as_raw(), w, h).expect("fingerprint");
            *last_captured_fp = Some(fp);
            *state = page_turn_after_capture(now);
            *prev_frame = None;
            true
        }
        PageTurnAction::CheckDuplicateThenCapture => {
            let fp = page_fingerprint_rgb(frame.as_raw(), w, h).expect("fingerprint");
            let prev_fp = last_captured_fp.as_ref().expect("previous fingerprint");
            let confirm = confirm_page_turn_capture(state, prev_fp, &fp, now);
            *state = confirm.next_state;
            if confirm.should_capture {
                *last_captured_fp = Some(fp);
                *prev_frame = None;
                true
            } else {
                false
            }
        }
    }
}

#[test]
fn page_turn_trigger_ignores_stationary_jitter_and_captures_only_on_real_new_page() {
    let w = 320u32;
    let h = 240u32;
    let page_a = make_distinct_spread(w, h, 0);
    let page_b = make_distinct_spread(w, h, 1);

    let mut state = PageTurnState::default();
    let mut prev_frame: Option<LiveFrameState> = None;
    let mut last_captured_fp: Option<PageFingerprint> = None;
    let mut now_ms = 1_000u64;
    let mut captures = 0u32;

    // Verify Page A vs Page B fingerprints are genuinely distinct (not drowned out by desk border).
    let fp_a = page_fingerprint_rgb(page_a.as_raw(), w, h).expect("fp a");
    let fp_b = page_fingerprint_rgb(page_b.as_raw(), w, h).expect("fp b");
    let ab_cmp = compare_page_fingerprints(&fp_a, &fp_b);
    assert!(
        !ab_cmp.is_possible_duplicate,
        "distinct book spreads on a desk must not match as duplicate (similarity={:.3})",
        ab_cmp.similarity
    );

    // 1. Initial steady frames on Page A -> fires exactly 1 initial capture.
    for _ in 0..6 {
        now_ms += 140;
        if feed_page_turn_frame(
            &mut state,
            &mut prev_frame,
            &mut last_captured_fp,
            &page_a,
            now_ms,
        ) {
            captures += 1;
        }
    }
    assert_eq!(captures, 1, "first stable page must trigger exactly one capture");
    assert_eq!(state.phase, PageTurnPhase::WaitingForTurn);

    // 2. Stationary camera for ~12 seconds with continuous brightness/contrast/noise jitter
    //    AND isolated single-frame exposure/focus blips -> must NOT fire any extra captures.
    for i in 0..85u32 {
        now_ms += 140;
        if i == 25 || i == 55 {
            // Single-frame focus/exposure spike (scene_change = 0.16, 1 frame only).
            let decision = evaluate_page_turn(
                &state,
                &PageTurnFrameInput {
                    has_page: true,
                    guidance: LiveGuidance::HoldSteady,
                    stability: 0.45,
                    scene_change: 0.16,
                    now_ms,
                    has_previous_capture: true,
                },
            );
            state = decision.next_state;
            assert_eq!(decision.action, PageTurnAction::None);
            continue;
        }
        let jittered = perturb_stationary_frame(&page_a, i);
        assert!(
            !feed_page_turn_frame(
                &mut state,
                &mut prev_frame,
                &mut last_captured_fp,
                &jittered,
                now_ms
            ),
            "stationary scene with jitter must not auto-capture (frame {i})"
        );
    }
    assert_eq!(captures, 1);

    // 3. Hand waves over Page A for >400ms, then settles back on the SAME Page A ->
    //    pre-capture fingerprint check must suppress capture and return to WaitingForTurn.
    for step in 0..4u32 {
        now_ms += 140;
        let hand = make_hand_turning_frame(w, h, step);
        assert!(!feed_page_turn_frame(
            &mut state,
            &mut prev_frame,
            &mut last_captured_fp,
            &hand,
            now_ms
        ));
    }
    assert_eq!(state.phase, PageTurnPhase::TurnDetected);
    for _ in 0..8 {
        now_ms += 140;
        assert!(
            !feed_page_turn_frame(
                &mut state,
                &mut prev_frame,
                &mut last_captured_fp,
                &page_a,
                now_ms
            ),
            "returning to the same page after a hand pass must be suppressed by duplicate check"
        );
    }
    assert_eq!(captures, 1);
    assert_eq!(state.phase, PageTurnPhase::WaitingForTurn);

    // 4. Real page turn: hand sweeps across for >400ms, then settles on DIFFERENT Page B ->
    //    must capture exactly ONE new shot, then remain quiet on Page B.
    for step in 0..4u32 {
        now_ms += 140;
        let hand = make_hand_turning_frame(w, h, step);
        assert!(!feed_page_turn_frame(
            &mut state,
            &mut prev_frame,
            &mut last_captured_fp,
            &hand,
            now_ms
        ));
    }
    assert_eq!(state.phase, PageTurnPhase::TurnDetected);

    let mut page_b_captures = 0u32;
    for i in 0..35u32 {
        now_ms += 140;
        let frame = if i < 6 {
            page_b.clone()
        } else {
            perturb_stationary_frame(&page_b, i)
        };
        if feed_page_turn_frame(
            &mut state,
            &mut prev_frame,
            &mut last_captured_fp,
            &frame,
            now_ms,
        ) {
            page_b_captures += 1;
            captures += 1;
        }
    }
    assert_eq!(
        page_b_captures, 1,
        "turning to a different page must trigger exactly one capture"
    );
    assert_eq!(captures, 2);
}

#[test]
fn page_turn_trigger_requires_sustained_large_motion_above_tuning_thresholds() {
    let mut state = page_turn_after_capture(1_000);
    let base_now = 1_000 + tuning::PAGE_TURN_CAPTURE_COOLDOWN_MS + 100;

    // Repeated small scene changes below threshold (AE/AF wobble) never leave WaitingForTurn.
    for i in 0..10u64 {
        let dec = evaluate_page_turn(
            &state,
            &PageTurnFrameInput {
                has_page: true,
                guidance: LiveGuidance::HoldSteady,
                stability: 0.60,
                scene_change: tuning::PAGE_TURN_SCENE_CHANGE_THRESHOLD - 0.03,
                now_ms: base_now + i * 140,
                has_previous_capture: true,
            },
        );
        state = dec.next_state;
        assert_eq!(state.phase, PageTurnPhase::WaitingForTurn);
    }

    // Brief 2-frame occlusion (< PAGE_TURN_MIN_MOTION_FRAMES / MIN_MOTION_MS) resets on calm frame.
    for i in 0..2u64 {
        let dec = evaluate_page_turn(
            &state,
            &PageTurnFrameInput {
                has_page: false,
                guidance: LiveGuidance::NoPage,
                stability: 0.0,
                scene_change: 0.40,
                now_ms: base_now + 2_000 + i * 140,
                has_previous_capture: true,
            },
        );
        state = dec.next_state;
        assert_eq!(state.phase, PageTurnPhase::WaitingForTurn);
    }
    // Calm frame resets the streak.
    let calm = evaluate_page_turn(
        &state,
        &PageTurnFrameInput {
            has_page: true,
            guidance: LiveGuidance::Ready,
            stability: 0.95,
            scene_change: 0.02,
            now_ms: base_now + 2_300,
            has_previous_capture: true,
        },
    );
    state = calm.next_state;
    assert_eq!(state.phase, PageTurnPhase::WaitingForTurn);
    assert_eq!(state.turn_motion_frames, 0);
    assert_eq!(state.turn_motion_started_ms, None);

    // Sustained large motion for >= PAGE_TURN_MIN_MOTION_MS and >= PAGE_TURN_MIN_MOTION_FRAMES
    // transitions cleanly into TurnDetected.
    let start = base_now + 3_000;
    for i in 0..4u64 {
        let dec = evaluate_page_turn(
            &state,
            &PageTurnFrameInput {
                has_page: true,
                guidance: LiveGuidance::HoldSteady,
                stability: 0.1,
                scene_change: tuning::PAGE_TURN_SCENE_CHANGE_THRESHOLD + 0.05,
                now_ms: start + i * 140,
                has_previous_capture: true,
            },
        );
        state = dec.next_state;
    }
    assert_eq!(state.phase, PageTurnPhase::TurnDetected);
}
