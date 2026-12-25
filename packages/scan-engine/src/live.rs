//! Real-time preview page boundary, spine, stability, and capture guidance
//! detection for the book camera viewfinder.
//!
//! Designed to run at preview resolution (internal working size <= 192 px long
//! side) using strictly deterministic integer arithmetic.

use crate::bitmap::RgbBitmap;
use crate::detect::detect_document_from_rgb_with_work_size;
use crate::spine::{classify_layout_from_rgb, detect_spine_from_rgb, split_quad_along_line};
use crate::tuning::{
    LIVE_READY_STABILITY_THRESHOLD, LIVE_STABILITY_MAX_MOTION_MILLI,
    LIVE_STABILITY_MAX_SCENE_MILLI, LIVE_STATE_GRID_SIZE, LIVE_TOO_CLOSE_AREA_PCT,
    LIVE_TOO_FAR_AREA_PCT, LIVE_WORK_MAX_LONG_SIDE,
};
use crate::{
    LiveDetection, LiveFrameState, LiveGuidance, LiveLayoutHint, PageLayout, Quad, SplitLine,
};

pub(crate) fn detect_live_from_rgb(
    src: &RgbBitmap,
    layout_hint: LiveLayoutHint,
    prev_frame: Option<&LiveFrameState>,
) -> LiveDetection {
    let work = src.downscale_to_max_long_side(LIVE_WORK_MAX_LONG_SIDE);
    let doc = detect_document_from_rgb_with_work_size(&work, LIVE_WORK_MAX_LONG_SIDE);

    let (detected_layout, spine, pages, confidence) = match layout_hint {
        LiveLayoutHint::Single => {
            let pages = if doc.found {
                vec![doc.quad]
            } else {
                Vec::new()
            };
            (PageLayout::Single, None, pages, doc.confidence)
        }
        LiveLayoutHint::Spread => {
            let sp = detect_spine_from_rgb(&work);
            let outer = if doc.found {
                Some(doc.quad)
            } else if sp.found {
                Some(Quad::full_frame())
            } else {
                None
            };
            if let Some(outer_q) = outer {
                let split_line = sp.split.unwrap_or_else(|| center_split_of_quad(&outer_q));
                let (lq, rq) = split_quad_along_line(&outer_q, split_line);
                let conf = if doc.found && sp.found {
                    ((doc.confidence * 0.5 + sp.confidence * 0.5) * 1000.0).round() / 1000.0
                } else {
                    doc.confidence.max(sp.confidence)
                };
                (PageLayout::Spread, Some(split_line), vec![lq, rq], conf)
            } else {
                (PageLayout::Spread, None, Vec::new(), 0.0)
            }
        }
        LiveLayoutHint::Auto => {
            let cls = classify_layout_from_rgb(&work);
            if cls.layout == PageLayout::Spread {
                let outer_q = if doc.found {
                    doc.quad
                } else {
                    Quad::full_frame()
                };
                let split_line = cls.spine.unwrap_or_else(|| center_split_of_quad(&outer_q));
                let (lq, rq) = split_quad_along_line(&outer_q, split_line);
                let conf = if doc.found {
                    ((doc.confidence * 0.45 + cls.confidence * 0.55) * 1000.0).round() / 1000.0
                } else {
                    cls.confidence
                };
                (PageLayout::Spread, Some(split_line), vec![lq, rq], conf)
            } else {
                let pages = if doc.found {
                    vec![doc.quad]
                } else {
                    Vec::new()
                };
                let conf = if doc.found { doc.confidence } else { 0.0 };
                (PageLayout::Single, None, pages, conf)
            }
        }
    };

    let thumb = build_state_thumbnail(&work);
    let frame_state = LiveFrameState {
        grid_size: LIVE_STATE_GRID_SIZE,
        luma_grid: thumb,
        pages: pages.clone(),
    };

    let (stability, scene_change) = match prev_frame {
        Some(prev) => compute_temporal_metrics(&frame_state, prev),
        None => (0.0, 0.0),
    };

    let guidance = compute_guidance(&pages, doc.found, prev_frame.is_some(), stability);

    LiveDetection {
        pages,
        spine,
        detected_layout,
        confidence,
        stability,
        scene_change,
        guidance,
        frame_state,
    }
}

fn center_split_of_quad(q: &Quad) -> SplitLine {
    let top_x = (0.5 * (q.top_left.x + q.top_right.x) * 1_000_000.0).round() / 1_000_000.0;
    let bot_x = (0.5 * (q.bottom_left.x + q.bottom_right.x) * 1_000_000.0).round() / 1_000_000.0;
    SplitLine {
        top_x: top_x.clamp(0.05, 0.95),
        bottom_x: bot_x.clamp(0.05, 0.95),
    }
}

/// Builds a fixed `LIVE_STATE_GRID_SIZE x LIVE_STATE_GRID_SIZE` luma grid using
/// exact integer block averaging.
fn build_state_thumbnail(src: &RgbBitmap) -> Vec<u8> {
    let gray = src.to_luma();
    let sw = gray.width as usize;
    let sh = gray.height as usize;
    let g = LIVE_STATE_GRID_SIZE as usize;
    let mut out = vec![0u8; g * g];

    for gy in 0..g {
        let y0 = (gy * sh) / g;
        let y1 = (((gy + 1) * sh) / g).max(y0 + 1).min(sh);
        for gx in 0..g {
            let x0 = (gx * sw) / g;
            let x1 = (((gx + 1) * sw) / g).max(x0 + 1).min(sw);
            let mut sum = 0u64;
            let mut cnt = 0u64;
            for y in y0..y1 {
                let row = y * sw;
                for x in x0..x1 {
                    sum += u64::from(gray.data[row + x]);
                    cnt += 1;
                }
            }
            out[gy * g + gx] = ((sum + cnt / 2) / cnt.max(1)) as u8;
        }
    }
    out
}

fn compute_temporal_metrics(curr: &LiveFrameState, prev: &LiveFrameState) -> (f64, f64) {
    // Illumination-invariant mean absolute difference on the compact luma grid.
    let scene_milli = if curr.luma_grid.len() == prev.luma_grid.len() && !curr.luma_grid.is_empty()
    {
        let n = curr.luma_grid.len() as i64;
        let mean_c = curr.luma_grid.iter().map(|&v| i64::from(v)).sum::<i64>() / n;
        let mean_p = prev.luma_grid.iter().map(|&v| i64::from(v)).sum::<i64>() / n;
        let mut mad = 0i64;
        for (&vc, &vp) in curr.luma_grid.iter().zip(prev.luma_grid.iter()) {
            let dc = i64::from(vc) - mean_c;
            let dp = i64::from(vp) - mean_p;
            mad += (dc - dp).abs();
        }
        // Normalize: average centered pixel difference of 80 luma levels -> 1.0 scene change.
        ((mad * 1000) / (n * 80)).clamp(0, 1000) as u32
    } else {
        1000
    };

    // Maximum normalized corner displacement across detected pages.
    let motion_milli = if !curr.pages.is_empty() && curr.pages.len() == prev.pages.len() {
        let mut max_d_milli = 0u32;
        for (qa, qb) in curr.pages.iter().zip(prev.pages.iter()) {
            for (pa, pb) in qa.corners().iter().zip(qb.corners().iter()) {
                let d = if !pa.x.is_finite()
                    || !pa.y.is_finite()
                    || !pb.x.is_finite()
                    || !pb.y.is_finite()
                {
                    1000u32
                } else {
                    let dx_f = ((pa.x - pb.x).abs() * 1000.0).min(1000.0);
                    let dy_f = ((pa.y - pb.y).abs() * 1000.0).min(1000.0);
                    // Chebyshev upper bound keeps it pure integer and bounded in [0, 1000].
                    (dx_f.round() as u32).max(dy_f.round() as u32)
                };
                if d > max_d_milli {
                    max_d_milli = d;
                }
            }
        }
        max_d_milli
    } else {
        1000
    };

    let motion_penalty = ((u64::from(motion_milli) * 1000)
        / u64::from(LIVE_STABILITY_MAX_MOTION_MILLI.max(1)))
    .min(1000) as u32;
    let scene_penalty = ((u64::from(scene_milli) * 1000)
        / u64::from(LIVE_STABILITY_MAX_SCENE_MILLI.max(1)))
    .min(1000) as u32;
    let stability_milli = 1000u32.saturating_sub(motion_penalty.max(scene_penalty));

    (
        (stability_milli as f64) / 1000.0,
        (scene_milli as f64) / 1000.0,
    )
}

fn quad_area_pct(q: &Quad) -> u32 {
    let c = q.corners();
    let mut area2 = 0.0f64;
    for i in 0..4 {
        let a = c[i];
        let b = c[(i + 1) % 4];
        area2 += a.x * b.y - b.x * a.y;
    }
    if !area2.is_finite() {
        return 0;
    }
    ((area2.abs() * 0.5 * 100.0).round() as u32).min(100)
}

fn compute_guidance(
    pages: &[Quad],
    outer_found: bool,
    has_prev: bool,
    stability: f64,
) -> LiveGuidance {
    if pages.is_empty() {
        return LiveGuidance::NoPage;
    }
    let total_area_pct: u32 = pages.iter().map(quad_area_pct).sum::<u32>().min(100);
    if outer_found && total_area_pct >= LIVE_TOO_CLOSE_AREA_PCT {
        return LiveGuidance::MoveFarther;
    }
    if total_area_pct <= LIVE_TOO_FAR_AREA_PCT {
        return LiveGuidance::MoveCloser;
    }
    if has_prev && stability < LIVE_READY_STABILITY_THRESHOLD {
        return LiveGuidance::HoldSteady;
    }
    LiveGuidance::Ready
}
