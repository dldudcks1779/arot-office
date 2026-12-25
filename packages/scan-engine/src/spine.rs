//! Model-free book spine detection, automatic single/spread classification, and
//! two-page spread slicing.
//!
//! All pixel scoring runs in deterministic integer arithmetic (`i32`/`i64`/`u64`).

use crate::bitmap::{LumaBitmap, RgbBitmap};
use crate::geometry;
use crate::tuning::{
    LAYOUT_SPREAD_THRESHOLD_MILLI, SPINE_INK_CONTRAST, SPINE_MAX_TILT_MILLI,
    SPINE_MIN_CONFIDENCE_MILLI, SPINE_SEARCH_MAX_MILLI, SPINE_SEARCH_MIN_MILLI,
    SPINE_VERTICAL_BANDS, SPINE_WORK_MAX_LONG_SIDE, SPREAD_MIN_ASPECT_MILLI,
};
use crate::{
    LayoutClassification, PageLayout, PagePart, Point, Quad, ScanError, SpineDetection, SplitLine,
};

#[derive(Debug, Clone, Copy)]
struct BookRegion {
    x0: usize,
    x1: usize,
    y0: usize,
    y1: usize,
}

impl BookRegion {
    fn width(&self) -> usize {
        self.x1.saturating_sub(self.x0)
    }

    fn height(&self) -> usize {
        self.y1.saturating_sub(self.y0)
    }
}

/// Detects the center spine (gutter) of an open two-page book spread.
pub(crate) fn detect_spine_from_rgb(src: &RgbBitmap) -> SpineDetection {
    let work = src.downscale_to_max_long_side(SPINE_WORK_MAX_LONG_SIDE);
    let gray = work.to_luma();
    let (det, _) = analyze_spine_and_region(&gray);
    det
}

/// Classifies an image as a single page or a two-page spread with confidence.
pub(crate) fn classify_layout_from_rgb(src: &RgbBitmap) -> LayoutClassification {
    let work = src.downscale_to_max_long_side(SPINE_WORK_MAX_LONG_SIDE);
    let gray = work.to_luma();
    let (spine, region) = analyze_spine_and_region(&gray);

    let bw = region.width().max(1) as u64;
    let bh = region.height().max(1) as u64;
    let aspect_milli = ((bw * 1000) / bh) as u32;

    let spine_milli = (spine.confidence * 1000.0).round() as i32;
    let mut spread_score: i32 = if spine.found {
        (spine_milli * 650) / 1000
    } else {
        (spine_milli * 250) / 1000
    };

    if aspect_milli >= SPREAD_MIN_ASPECT_MILLI {
        // Landscape book region favors spread (0..+350 as aspect grows from 1.05 to 1.40).
        let bonus = (((aspect_milli - SPREAD_MIN_ASPECT_MILLI) * 350) / 350).min(350) as i32;
        spread_score += 180 + (bonus * 170) / 350;
    } else if aspect_milli < 920 {
        // Clearly portrait book region strongly favors single page.
        spread_score -= 320;
    }

    let spread_clamped = spread_score.clamp(0, 1000) as u32;
    if spread_clamped >= LAYOUT_SPREAD_THRESHOLD_MILLI && spine.found {
        LayoutClassification {
            layout: PageLayout::Spread,
            confidence: (spread_clamped as f64) / 1000.0,
            spine: spine.split,
        }
    } else {
        let single_conf = (1000u32.saturating_sub(spread_clamped)).clamp(500, 1000);
        LayoutClassification {
            layout: PageLayout::Single,
            confidence: (single_conf as f64) / 1000.0,
            spine: None,
        }
    }
}

/// Estimates the bright paper bounding box inside `gray` (removing dark desk margins
/// if present; otherwise returning the full frame).
fn estimate_book_region(gray: &LumaBitmap) -> BookRegion {
    let w = gray.width as usize;
    let h = gray.height as usize;
    let full = BookRegion {
        x0: 0,
        x1: w,
        y0: 0,
        y1: h,
    };
    if w < 24 || h < 24 {
        return full;
    }

    // Compare border mean luminance against interior mean luminance.
    let mut border_sum = 0u64;
    let mut border_cnt = 0u64;
    let pad_x = (w / 25).max(2);
    let pad_y = (h / 25).max(2);
    for y in 0..h {
        for x in 0..w {
            if x < pad_x || x + pad_x >= w || y < pad_y || y + pad_y >= h {
                border_sum += u64::from(gray.data[y * w + x]);
                border_cnt += 1;
            }
        }
    }
    let border_mean = (border_sum / border_cnt.max(1)) as i32;

    let mut inner_sum = 0u64;
    let mut inner_cnt = 0u64;
    for y in (h / 5)..(h * 4 / 5) {
        for x in (w / 5)..(w * 4 / 5) {
            inner_sum += u64::from(gray.data[y * w + x]);
            inner_cnt += 1;
        }
    }
    let inner_mean = (inner_sum / inner_cnt.max(1)) as i32;

    // If border is not significantly darker than interior, book fills the frame.
    if inner_mean - border_mean < 35 {
        return full;
    }

    let thresh = ((border_mean + inner_mean) / 2) as u8;
    let mut x0 = w;
    let mut x1 = 0usize;
    for x in 0..w {
        let mut bright = 0usize;
        for y in 0..h {
            if gray.data[y * w + x] > thresh {
                bright += 1;
            }
        }
        if bright * 4 >= h {
            if x < x0 {
                x0 = x;
            }
            if x + 1 > x1 {
                x1 = x + 1;
            }
        }
    }

    let mut y0 = h;
    let mut y1 = 0usize;
    for y in 0..h {
        let mut bright = 0usize;
        for x in 0..w {
            if gray.data[y * w + x] > thresh {
                bright += 1;
            }
        }
        if bright * 4 >= w {
            if y < y0 {
                y0 = y;
            }
            if y + 1 > y1 {
                y1 = y + 1;
            }
        }
    }

    if x1 <= x0 + 20 || y1 <= y0 + 20 {
        return full;
    }
    BookRegion { x0, x1, y0, y1 }
}

fn analyze_spine_and_region(gray: &LumaBitmap) -> (SpineDetection, BookRegion) {
    let w = gray.width as usize;
    let h = gray.height as usize;
    let region = estimate_book_region(gray);
    let bw = region.width();
    let bh = region.height();

    if bw < 32 || bh < 32 {
        return (
            SpineDetection {
                split: None,
                confidence: 0.0,
                found: false,
            },
            region,
        );
    }

    // 1. Compute horizontal 1D moving-average illumination profile per row and
    //    high-pass sharp ink indicator per pixel inside the book region.
    let smooth_r = (bw / 22).clamp(3, 16);
    let mut smooth = vec![0u8; bw * bh];
    let mut ink = vec![0u8; bw * bh];
    let mut row_prefix = vec![0u32; bw + 1];

    for ry in 0..bh {
        let sy = region.y0 + ry;
        let src_row = &gray.data[sy * w + region.x0..sy * w + region.x1];
        row_prefix[0] = 0;
        for rx in 0..bw {
            row_prefix[rx + 1] = row_prefix[rx] + u32::from(src_row[rx]);
        }
        for rx in 0..bw {
            let lo = rx.saturating_sub(smooth_r);
            let hi = (rx + smooth_r).min(bw - 1);
            let cnt = (hi - lo + 1) as u32;
            let avg = ((row_prefix[hi + 1] - row_prefix[lo] + cnt / 2) / cnt) as u8;
            smooth[ry * bw + rx] = avg;
            // High-pass dark stroke: pixel is much darker than immediate horizontal neighborhood.
            if i32::from(avg) - i32::from(src_row[rx]) >= SPINE_INK_CONTRAST {
                ink[ry * bw + rx] = 1;
            }
        }
    }

    // 2. Aggregate smooth illumination and ink counts into `SPINE_VERTICAL_BANDS`
    //    horizontal bands (skipping outer 6% top/bottom book edge margins).
    let bands = SPINE_VERTICAL_BANDS;
    let y_pad = (bh * 6 / 100).max(1);
    let y_span = bh.saturating_sub(2 * y_pad).max(bands);
    let mut band_luma = vec![0i32; bands * bw];
    let mut band_ink = vec![0i32; bands * bw];
    let mut band_cy = vec![0usize; bands];

    for b in 0..bands {
        let by0 = y_pad + (b * y_span) / bands;
        let by1 = (y_pad + ((b + 1) * y_span) / bands).max(by0 + 1).min(bh);
        let rows = (by1 - by0) as i32;
        band_cy[b] = (by0 + by1) / 2;
        for rx in 0..bw {
            let mut l_sum = 0i32;
            let mut i_sum = 0i32;
            for ry in by0..by1 {
                let idx = ry * bw + rx;
                l_sum += i32::from(smooth[idx]);
                i_sum += i32::from(ink[idx]);
            }
            band_luma[b * bw + rx] = (l_sum + rows / 2) / rows;
            // Ink density scaled to 0..1000 per band column.
            band_ink[b * bw + rx] = (i_sum * 1000) / rows;
        }
    }

    // Measure average ink density in left and right halves to know whether the book has text.
    let mut left_ink_sum = 0i64;
    let mut left_ink_cnt = 0i64;
    let mut right_ink_sum = 0i64;
    let mut right_ink_cnt = 0i64;
    let x_l0 = bw * 12 / 100;
    let x_l1 = bw * 40 / 100;
    let x_r0 = bw * 60 / 100;
    let x_r1 = bw * 88 / 100;
    for b in 0..bands {
        for rx in x_l0..x_l1 {
            left_ink_sum += i64::from(band_ink[b * bw + rx]);
            left_ink_cnt += 1;
        }
        for rx in x_r0..x_r1 {
            right_ink_sum += i64::from(band_ink[b * bw + rx]);
            right_ink_cnt += 1;
        }
    }
    let left_ink_avg = (left_ink_sum / left_ink_cnt.max(1)) as i32;
    let right_ink_avg = (right_ink_sum / right_ink_cnt.max(1)) as i32;
    let sides_ink_min = left_ink_avg.min(right_ink_avg);
    let sides_ink_avg = (left_ink_avg + right_ink_avg) / 2;

    // 3. Evaluate candidate lines parameterized by (mid_x, tilt) in book coordinates.
    let min_x = (bw * SPINE_SEARCH_MIN_MILLI) / 1000;
    let max_x = ((bw * SPINE_SEARCH_MAX_MILLI) / 1000).max(min_x + 1);
    let max_tilt = ((bw * SPINE_MAX_TILT_MILLI) / 1000) as i32;
    let flank_near = (bw * 6 / 100).max(4);
    let flank_far = (bw * 13 / 100).max(flank_near + 3);
    let gutter_half = (bw * 2 / 100).max(2);

    let eval_candidate = |mid_x: i32, tilt: i32| -> (i32, i32, i32, i32) {
        let mut valley_sum = 0i32;
        let mut valley_hits = 0i32;
        let mut gutter_ink_sum = 0i32;
        let mut valid_bands = 0i32;

        for (b, &cy) in band_cy.iter().enumerate() {
            // t_q10 in [-512, +512] from top to bottom of book region.
            let t_q10 = ((cy as i32 * 1024) / bh as i32) - 512;
            let cx = mid_x + (tilt * t_q10) / 1024;
            if cx < flank_far as i32 || cx + flank_far as i32 >= bw as i32 {
                continue;
            }
            let cxu = cx as usize;
            let row_l = &band_luma[b * bw..(b + 1) * bw];
            let row_i = &band_ink[b * bw..(b + 1) * bw];

            // Center valley luma (min in ±1px around line).
            let c_luma = row_l[cxu.saturating_sub(1)]
                .min(row_l[cxu])
                .min(row_l[(cxu + 1).min(bw - 1)]);

            // Mean of left & right flanking strips at [flank_near..flank_far].
            let mut l_sum = 0i32;
            let mut r_sum = 0i32;
            let span = (flank_far - flank_near + 1) as i32;
            for d in flank_near..=flank_far {
                l_sum += row_l[cxu - d];
                r_sum += row_l[cxu + d];
            }
            let l_flank = l_sum / span;
            let r_flank = r_sum / span;
            // Require valley to be darker than BOTH flanking sides (min_flank - center).
            let dip = l_flank.min(r_flank) - c_luma;
            if dip > 0 {
                valley_sum += dip;
                if dip >= 10 {
                    valley_hits += 1;
                }
            }

            // Ink density inside the narrow gutter strip.
            let g0 = cxu.saturating_sub(gutter_half);
            let g1 = (cxu + gutter_half).min(bw - 1);
            let mut g_ink = 0i32;
            for &iv in &row_i[g0..=g1] {
                g_ink += iv;
            }
            gutter_ink_sum += g_ink / (g1 - g0 + 1) as i32;
            valid_bands += 1;
        }

        if valid_bands < (bands as i32) / 2 {
            return (0, 0, 0, 1000);
        }

        let avg_dip = valley_sum / valid_bands; // typical strong spine: 25..100
        let consistency = (valley_hits * 1000) / valid_bands; // 0..1000
        let avg_gutter_ink = gutter_ink_sum / valid_bands;

        // Valley confidence (0..1000): depth * consistency.
        let depth_norm = ((avg_dip * 1000) / 55).clamp(0, 1000);
        let valley_score = (depth_norm * consistency) / 1000;

        // Gutter text-gap score (0..1000): high when both pages have text AND the gutter is clear.
        let gap_score = if sides_ink_min >= 18 {
            let ratio_milli = (avg_gutter_ink * 1000) / sides_ink_avg.max(1);
            (1000 - ratio_milli * 2).clamp(0, 1000)
        } else {
            0
        };

        // Combined candidate score:
        // - Valley is primary indicator of a physical book spine.
        // - Clean inter-column text gap reinforces it; heavy ink crossing the line penalizes it.
        let mut score = if sides_ink_min >= 18 {
            (valley_score * 65 + gap_score * 35) / 100
        } else {
            valley_score
        };

        // Strong penalty if dense text runs continuously across the candidate line.
        if sides_ink_avg >= 20 && avg_gutter_ink * 100 >= sides_ink_avg * 45 {
            score = (score * 25) / 100;
        }

        // Mild center prior (real spines are near the middle of the book region).
        let center_dist = (mid_x - (bw as i32) / 2).abs();
        let center_pen = (center_dist * 120) / (bw as i32).max(1);
        score = (score - center_pen).max(0);

        (score, valley_score, gap_score, avg_gutter_ink)
    };

    // Coarse search (step 2px).
    let mut best_score = 0i32;
    let mut best_mid = (bw / 2) as i32;
    let mut best_tilt = 0i32;

    let mut mx = min_x as i32;
    while mx <= max_x as i32 {
        let mut tilt = -max_tilt;
        while tilt <= max_tilt {
            let (sc, _, _, _) = eval_candidate(mx, tilt);
            if sc > best_score {
                best_score = sc;
                best_mid = mx;
                best_tilt = tilt;
            }
            tilt += 2;
        }
        mx += 2;
    }

    // Fine refinement (step 1px around coarse optimum).
    let r_mid0 = (best_mid - 3).max(min_x as i32);
    let r_mid1 = (best_mid + 3).min(max_x as i32);
    let r_tilt0 = (best_tilt - 3).max(-max_tilt);
    let r_tilt1 = (best_tilt + 3).min(max_tilt);
    let mut best_valley = 0i32;
    let mut best_gap = 0i32;

    for fm in r_mid0..=r_mid1 {
        for ft in r_tilt0..=r_tilt1 {
            let (sc, vs, gs, _) = eval_candidate(fm, ft);
            if sc > best_score || (sc == best_score && vs > best_valley) {
                best_score = sc;
                best_mid = fm;
                best_tilt = ft;
                best_valley = vs;
                best_gap = gs;
            }
        }
    }

    // Require either a clear spine shading valley OR a very strong two-column gap on a landscape book.
    let aspect_milli = ((bw as u64 * 1000) / bh.max(1) as u64) as u32;
    let has_physical_cue =
        best_valley >= 240 || (best_gap >= 750 && aspect_milli >= SPREAD_MIN_ASPECT_MILLI);

    let conf_milli = (best_score as u32).min(1000);
    if !has_physical_cue || conf_milli < SPINE_MIN_CONFIDENCE_MILLI {
        return (
            SpineDetection {
                split: None,
                confidence: (conf_milli as f64) / 1000.0,
                found: false,
            },
            region,
        );
    }

    // Convert book-region line (at y0 and y1) to normalized full-image coordinates [0..1],
    // linearly extrapolated to full image height [0, h-1].
    let top_in_book = (region.x0 as f64) + (best_mid as f64 - 0.5 * best_tilt as f64) + 0.5;
    let bot_in_book = (region.x0 as f64) + (best_mid as f64 + 0.5 * best_tilt as f64) + 0.5;
    let y0_f = region.y0 as f64 + 0.5;
    let y1_f = (region.y1.saturating_sub(1)) as f64 + 0.5;
    let slope_x_per_y = if (y1_f - y0_f).abs() > 1.0 {
        (bot_in_book - top_in_book) / (y1_f - y0_f)
    } else {
        0.0
    };

    let full_top_x = (top_in_book + slope_x_per_y * (0.0 - y0_f)) / (w as f64);
    let full_bot_x = (top_in_book + slope_x_per_y * ((h as f64) - y0_f)) / (w as f64);

    let quant = |v: f64| -> f64 {
        let clamped = v.clamp(0.05, 0.95);
        (clamped * 1_000_000.0).round() / 1_000_000.0
    };

    let split = SplitLine {
        top_x: quant(full_top_x),
        bottom_x: quant(full_bot_x),
    };

    (
        SpineDetection {
            split: Some(split),
            confidence: (conf_milli as f64) / 1000.0,
            found: true,
        },
        region,
    )
}

/// Checks whether `quad` spans across both sides of `split` (meaning it represents
/// the outer two-page spread rather than an already-cropped half page).
pub(crate) fn quad_spans_split(quad: &Quad, split: SplitLine) -> bool {
    let mid = 0.5 * (split.top_x + split.bottom_x);
    let left_x = quad.top_left.x.min(quad.bottom_left.x);
    let right_x = quad.top_right.x.max(quad.bottom_right.x);
    left_x < mid - 0.15 && right_x > mid + 0.15
}

/// Splits an outer spread quadrilateral along `split` into `(left_quad, right_quad)`.
pub(crate) fn split_quad_along_line(outer: &Quad, split: SplitLine) -> (Quad, Quad) {
    let top_span = (outer.top_right.x - outer.top_left.x).abs();
    let bot_span = (outer.bottom_right.x - outer.bottom_left.x).abs();

    let t_top = if top_span > 1e-6 {
        ((split.top_x - outer.top_left.x) / (outer.top_right.x - outer.top_left.x))
            .clamp(0.05, 0.95)
    } else {
        0.5
    };
    let t_bot = if bot_span > 1e-6 {
        ((split.bottom_x - outer.bottom_left.x) / (outer.bottom_right.x - outer.bottom_left.x))
            .clamp(0.05, 0.95)
    } else {
        0.5
    };

    let quant = |v: f64| (v.clamp(0.0, 1.0) * 1_000_000.0).round() / 1_000_000.0;
    let lerp_pt = |a: Point, b: Point, t: f64| {
        Point::new(quant(a.x + (b.x - a.x) * t), quant(a.y + (b.y - a.y) * t))
    };

    let top_mid = lerp_pt(outer.top_left, outer.top_right, t_top);
    let bot_mid = lerp_pt(outer.bottom_left, outer.bottom_right, t_bot);

    let left = Quad {
        top_left: outer.top_left,
        top_right: top_mid,
        bottom_right: bot_mid,
        bottom_left: outer.bottom_left,
    };
    let right = Quad {
        top_left: top_mid,
        top_right: outer.top_right,
        bottom_right: outer.bottom_right,
        bottom_left: bot_mid,
    };
    (left, right)
}

/// Extracts the requested `part` (`Left` or `Right`) from `src` using `split`
/// (and optional outer `quad`). Uses exact integer crop when the split is strictly
/// vertical on the full frame, and perspective warp otherwise.
pub(crate) fn extract_spread_half(
    src: &RgbBitmap,
    quad: Option<&Quad>,
    split: SplitLine,
    part: PagePart,
) -> Result<RgbBitmap, ScanError> {
    if part == PagePart::Whole {
        return match quad {
            Some(q) => geometry::warp_perspective(src, q),
            None => Ok(src.clone()),
        };
    }

    // If caller already supplied a half-page quad (does not span across the split),
    // respect that explicit crop directly.
    if let Some(q) = quad
        && !quad_spans_split(q, split)
    {
        return geometry::warp_perspective(src, q);
    }

    // Fast exact crop when full frame + vertical split line.
    if quad.is_none() && (split.top_x - split.bottom_x).abs() < 1e-5 {
        if src.width < 2 {
            return Ok(src.clone());
        }
        let sx = ((split.top_x * f64::from(src.width)).round() as u32)
            .clamp(1, src.width - 1);
        let (x0, x1) = match part {
            PagePart::Left => (0, sx),
            PagePart::Right => (sx, src.width),
            PagePart::Whole => (0, src.width),
        };
        let cw = (x1 - x0).max(1);
        let ch = src.height;
        let mut data = Vec::with_capacity(cw as usize * ch as usize * 3);
        for y in 0..ch {
            let row_off = (y as usize * src.width as usize + x0 as usize) * 3;
            data.extend_from_slice(&src.data[row_off..row_off + cw as usize * 3]);
        }
        return Ok(RgbBitmap {
            width: cw,
            height: ch,
            data,
        });
    }

    let base = quad.copied().unwrap_or_else(Quad::full_frame);
    let (left_q, right_q) = split_quad_along_line(&base, split);
    let target_q = match part {
        PagePart::Left => left_q,
        PagePart::Right => right_q,
        PagePart::Whole => base,
    };
    geometry::warp_perspective(src, &target_q)
}
