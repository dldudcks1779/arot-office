//! Model-free curved book page dewarping via text-line tracing and smooth 2D
//! polynomial surface fitting.
//!
//! References:
//! - H. Cao, X. Ding, and C. Liu, "A Cylindrical Surface Model to Rectify the
//!   Bound Document Image", ICCV 2003.
//! - B. Fu, M. Wu, R. Li, W. Li, Z. Xu, and C. Yang, "A Model-Based Book
//!   Dewarping Method Using Text Line Detection", CBDAR 2007.
//! - G. Meng, C. Pan, N. Zheng, C. Sun, and S. Xiang, "Metric Rectification of
//!   Curved Document Images", IEEE TPAMI 34(4), 2012.
//!
//! Pipeline:
//! 1. Downscale to working resolution (`<= 640px`), apply integer Sauvola
//!    binarization, and filter out large non-text blocks and noise speckles.
//! 2. Slice ink into vertical strips and chain strip centroids left-to-right
//!    with local slope prediction to extract curved horizontal text lines.
//! 3. Fit a smooth 2D bivariate vertical displacement surface (quartic in `u`,
//!    linear in `v`, 8 parameters) using exact within-line demeaning and
//!    iteratively reweighted least squares (IRLS) with mild ridge regularization.
//! 4. Quantize the fitted polynomial coefficients to fixed-point integers (`Q16`)
//!    and resample the full-resolution page strictly in integer arithmetic.

use crate::bitmap::RgbBitmap;
use crate::looks::binarize_sauvola_mask;
use crate::tuning::{
    DEWARP_FLAT_EPSILON_PX, DEWARP_MAX_DISPLACEMENT_RATIO, DEWARP_MAX_GAP_STRIPS,
    DEWARP_MIN_LINE_SAMPLES, DEWARP_MIN_LINE_SPAN_MILLI, DEWARP_MIN_TEXT_LINES, DEWARP_NUM_STRIPS,
    DEWARP_WORK_MAX_LONG_SIDE,
};

#[derive(Debug, Clone)]
struct StripNode {
    cx_q4: i32,
    cy_q4: i32,
    height: i32,
}

#[derive(Debug, Clone)]
struct LineTrack {
    /// `(strip_idx, cx_q4, cy_q4)`
    pts: Vec<(usize, i32, i32)>,
    mean_h: i32,
}

/// Attempts to dewarp a curved book page.
///
/// Returns `(result_bitmap, dewarp_failed)`:
/// - On success: `(rectified_or_flat_bitmap, false)`.
/// - When too few text lines are found or the fitted surface is invalid:
///   returns `(src.clone(), true)` so perspective-only fallback applies cleanly.
pub(crate) fn dewarp_book_page(src: &RgbBitmap) -> (RgbBitmap, bool) {
    if src.width < 32 || src.height < 32 {
        return (src.clone(), true);
    }

    let work_rgb = src.downscale_to_max_long_side(DEWARP_WORK_MAX_LONG_SIDE);
    let gray = work_rgb.to_luma();
    let w = gray.width as usize;
    let h = gray.height as usize;
    if w < 32 || h < 32 {
        return (src.clone(), true);
    }

    let mut ink = binarize_sauvola_mask(&gray);
    clean_text_ink_mask(&mut ink, w, h);

    let tracks = trace_curved_text_lines(&ink, w, h);
    if tracks.len() < DEWARP_MIN_TEXT_LINES {
        return (src.clone(), true);
    }

    let Some(surface) = fit_displacement_surface(&tracks, w, h) else {
        return (src.clone(), true);
    };

    if surface.max_abs_dy_work < DEWARP_FLAT_EPSILON_PX {
        // Page is already flat; skip resampling to avoid unnecessary interpolation blur.
        return (src.clone(), false);
    }

    let rectified = resample_vertical_surface(src, &surface);
    (rectified, false)
}

/// Removes outer border fringes, tiny speckles, and huge non-text dark regions
/// (photos, frames, dark desk margins) from the Sauvola ink mask.
fn clean_text_ink_mask(ink: &mut [bool], w: usize, h: usize) {
    let bx = (w * 2 / 100).max(1);
    let by = (h * 2 / 100).max(1);
    for y in 0..h {
        for x in 0..w {
            if x < bx || x + bx >= w || y < by || y + by >= h {
                ink[y * w + x] = false;
            }
        }
    }

    let mut visited = vec![false; w * h];
    let mut stack = Vec::new();
    let mut comp = Vec::new();
    let max_comp_h = (h / 9).max(14);
    let max_comp_area = (w * h) / 16;

    for sy in 0..h {
        for sx in 0..w {
            let start = sy * w + sx;
            if !ink[start] || visited[start] {
                continue;
            }
            visited[start] = true;
            stack.clear();
            comp.clear();
            stack.push((sx, sy));

            let mut min_x = sx;
            let mut max_x = sx;
            let mut min_y = sy;
            let mut max_y = sy;

            while let Some((x, y)) = stack.pop() {
                comp.push(y * w + x);
                min_x = min_x.min(x);
                max_x = max_x.max(x);
                min_y = min_y.min(y);
                max_y = max_y.max(y);

                for dy in -1i32..=1 {
                    for dx in -1i32..=1 {
                        if dx == 0 && dy == 0 {
                            continue;
                        }
                        let nx = x as i32 + dx;
                        let ny = y as i32 + dy;
                        if nx < 0 || ny < 0 || nx >= w as i32 || ny >= h as i32 {
                            continue;
                        }
                        let ni = ny as usize * w + nx as usize;
                        if ink[ni] && !visited[ni] {
                            visited[ni] = true;
                            stack.push((nx as usize, ny as usize));
                        }
                    }
                }
            }

            let ch = max_y - min_y + 1;
            let cw = max_x - min_x + 1;
            let area = comp.len();
            let is_speckle = area <= 2;
            let is_giant_block = area > max_comp_area || (ch > max_comp_h && cw > max_comp_h / 2);
            if is_speckle || is_giant_block {
                for idx in &comp {
                    ink[*idx] = false;
                }
            }
        }
    }
}

/// Slices the cleaned ink mask into vertical strips and chains strip centroids
/// left-to-right into curved text lines.
fn trace_curved_text_lines(ink: &[bool], w: usize, h: usize) -> Vec<LineTrack> {
    let num_strips = (w / 3).clamp(10, DEWARP_NUM_STRIPS);
    let x_pad = (w * 3 / 100).max(1);
    let usable_w = w.saturating_sub(2 * x_pad).max(num_strips);
    let max_run_h = (h / 10).max(14);
    let min_run_h = 2usize;

    let mut strips: Vec<Vec<StripNode>> = Vec::with_capacity(num_strips);
    let mut row_counts = vec![0u32; h];
    let mut active = vec![false; h];

    for s in 0..num_strips {
        let x0 = x_pad + (s * usable_w) / num_strips;
        let x1 = (x_pad + ((s + 1) * usable_w) / num_strips)
            .max(x0 + 1)
            .min(w);
        let cx_q4 = ((x0 + x1 - 1) as i32) * 8; // mean(x0, x1-1) * 16

        for y in 0..h {
            let row = &ink[y * w + x0..y * w + x1];
            let cnt = row.iter().filter(|&&b| b).count() as u32;
            row_counts[y] = cnt;
            active[y] = cnt >= 1;
        }
        // Bridge 1px vertical gaps inside a character stroke.
        for y in 1..(h - 1) {
            if !active[y] && active[y - 1] && active[y + 1] {
                active[y] = true;
            }
        }

        let mut nodes = Vec::new();
        let mut y = 0usize;
        while y < h {
            if !active[y] {
                y += 1;
                continue;
            }
            let y0 = y;
            while y < h && active[y] {
                y += 1;
            }
            let y1 = y - 1;
            let rh = y1 - y0 + 1;
            if rh < min_run_h || rh > max_run_h {
                continue;
            }
            let mut sum_w = 0u64;
            let mut sum_wy = 0u64;
            for (ry, &rc) in row_counts.iter().enumerate().take(y1 + 1).skip(y0) {
                let wt = u64::from(rc);
                sum_w += wt;
                sum_wy += wt * (ry as u64);
            }
            if sum_w < 2 {
                continue;
            }
            let cy_q4 = ((sum_wy * 16 + sum_w / 2) / sum_w) as i32;
            nodes.push(StripNode {
                cx_q4,
                cy_q4,
                height: rh as i32,
            });
        }
        strips.push(nodes);
    }

    // Greedy 1-to-1 chaining across strips with local slope extrapolation.
    let mut tracks: Vec<LineTrack> = Vec::new();
    let base_jump_q4 = ((h as i32) / 34).clamp(5, 18) * 16;

    for (s, nodes) in strips.iter().enumerate() {
        if nodes.is_empty() {
            continue;
        }

        let mut pairs: Vec<(i32, usize, usize)> = Vec::new();
        for (ti, tr) in tracks.iter().enumerate() {
            let &(last_s, last_x, last_y) = &tr.pts[tr.pts.len() - 1];
            let gap = s.saturating_sub(last_s);
            if gap == 0 || gap > DEWARP_MAX_GAP_STRIPS {
                continue;
            }

            // Estimate local slope (dy / dx in Q8) from last up to 3 points.
            let slope_q8 = if tr.pts.len() >= 2 {
                let back = tr.pts.len().saturating_sub(3);
                let (_, px, py) = tr.pts[back];
                let dx = (last_x - px).max(1);
                (((last_y - py) * 256) / dx).clamp(-108, 108)
            } else {
                0
            };

            for (ni, node) in nodes.iter().enumerate() {
                let dx = node.cx_q4 - last_x;
                if dx <= 0 {
                    continue;
                }
                let pred_y = last_y + (slope_q8 * dx) / 256;
                let dy = (node.cy_q4 - pred_y).abs();
                let max_dy = base_jump_q4 + (gap as i32 - 1) * (base_jump_q4 / 3);
                // Reject extreme height mismatch between consecutive glyphs on the same line.
                let h_ok = node.height <= tr.mean_h * 3 + 4 && tr.mean_h <= node.height * 3 + 4;
                if dy <= max_dy && h_ok {
                    pairs.push((dy, ti, ni));
                }
            }
        }

        pairs.sort_unstable();
        let mut used_track = vec![false; tracks.len()];
        let mut used_node = vec![false; nodes.len()];

        for &(_, ti, ni) in &pairs {
            if used_track[ti] || used_node[ni] {
                continue;
            }
            used_track[ti] = true;
            used_node[ni] = true;
            let node = &nodes[ni];
            let tr = &mut tracks[ti];
            tr.pts.push((s, node.cx_q4, node.cy_q4));
            tr.mean_h = (tr.mean_h * 3 + node.height + 2) / 4;
        }

        for (ni, node) in nodes.iter().enumerate() {
            if !used_node[ni] {
                tracks.push(LineTrack {
                    pts: vec![(s, node.cx_q4, node.cy_q4)],
                    mean_h: node.height,
                });
            }
        }
    }

    let min_span_q4 = ((w as i32 * DEWARP_MIN_LINE_SPAN_MILLI as i32) / 1000) * 16;
    let max_vertical_span_q4 = ((h as i32 * 35) / 100) * 16;

    tracks
        .into_iter()
        .filter(|tr| {
            if tr.pts.len() < DEWARP_MIN_LINE_SAMPLES {
                return false;
            }
            let first_x = tr.pts[0].1;
            let last_x = tr.pts[tr.pts.len() - 1].1;
            if last_x - first_x < min_span_q4 {
                return false;
            }
            let mut min_y = i32::MAX;
            let mut max_y = i32::MIN;
            for &(_, _, y) in &tr.pts {
                min_y = min_y.min(y);
                max_y = max_y.max(y);
            }
            (max_y - min_y) <= max_vertical_span_q4
        })
        .collect()
}

struct FittedSurface {
    /// Polynomial coefficients in normalized height units `dy / (h - 1)` for
    /// basis `[u, u^2, u^3, u^4, v*u, v*u^2, v*u^3, v*u^4]`.
    coeffs_norm: [f64; 8],
    /// Clamped vertical domain `[v_min, v_max]` derived from observed text lines.
    v_min: f64,
    v_max: f64,
    /// Peak absolute vertical displacement in working pixels.
    max_abs_dy_work: f64,
}

#[inline]
fn eval_basis(u: f64, v: f64) -> [f64; 8] {
    let u2 = u * u;
    let u3 = u2 * u;
    let u4 = u2 * u2;
    [u, u2, u3, u4, v * u, v * u2, v * u3, v * u4]
}

#[inline]
fn eval_dy_centered(coeffs: &[f64; 8], u: f64, v_clamped: f64) -> f64 {
    let b = eval_basis(u, v_clamped);
    let raw = coeffs[0] * b[0]
        + coeffs[1] * b[1]
        + coeffs[2] * b[2]
        + coeffs[3] * b[3]
        + coeffs[4] * b[4]
        + coeffs[5] * b[5]
        + coeffs[6] * b[6]
        + coeffs[7] * b[7];
    // Subtract mean over u in [-1, 1] (`mean(u^2) = 1/3`, `mean(u^4) = 1/5`)
    // so every line stays centered around its original vertical position.
    let mean_u =
        (coeffs[1] + coeffs[5] * v_clamped) / 3.0 + (coeffs[3] + coeffs[7] * v_clamped) / 5.0;
    raw - mean_u
}

/// Fits the 8-parameter smooth vertical displacement surface across all tracked
/// text lines via within-line demeaning + 3-pass Huber IRLS.
fn fit_displacement_surface(tracks: &[LineTrack], w: usize, h: usize) -> Option<FittedSurface> {
    let wm1 = (w.saturating_sub(1)).max(1) as f64;
    let hm1 = (h.saturating_sub(1)).max(1) as f64;

    // Precompute normalized coordinates `(u, v_line, y_work)` per track.
    struct TrackData {
        v: f64,
        pts: Vec<(f64, f64)>, // (u, y_work)
    }

    let mut tdata: Vec<TrackData> = Vec::with_capacity(tracks.len());
    let mut v_min_obs = 1.0f64;
    let mut v_max_obs = -1.0f64;

    for tr in tracks {
        let mut sum_y = 0.0f64;
        let mut pts = Vec::with_capacity(tr.pts.len());
        for &(_, x_q4, y_q4) in &tr.pts {
            let x = (x_q4 as f64) / 16.0;
            let y = (y_q4 as f64) / 16.0;
            let u = (2.0 * x / wm1 - 1.0).clamp(-1.0, 1.0);
            sum_y += y;
            pts.push((u, y));
        }
        let mean_y = sum_y / (pts.len() as f64);
        let v = (2.0 * mean_y / hm1 - 1.0).clamp(-1.0, 1.0);
        v_min_obs = v_min_obs.min(v);
        v_max_obs = v_max_obs.max(v);
        tdata.push(TrackData { v, pts });
    }

    let mut weights: Vec<Vec<f64>> = tdata.iter().map(|t| vec![1.0; t.pts.len()]).collect();
    let mut coeffs = [0.0f64; 8];

    // Gentle Tikhonov regularization prevents oscillation at margins or small v-span.
    const RIDGE: [f64; 8] = [1e-4, 2e-4, 6e-4, 1.5e-3, 6e-4, 1.2e-3, 2.5e-3, 4.5e-3];

    for iter in 0..3 {
        let mut mat = [[0.0f64; 9]; 8];
        let mut total_w = 0.0f64;

        for (ti, td) in tdata.iter().enumerate() {
            let mut sum_w = 0.0f64;
            let mut mean_y = 0.0f64;
            let mut mean_phi = [0.0f64; 8];

            for (pi, &(u, y)) in td.pts.iter().enumerate() {
                let wt = weights[ti][pi];
                let phi = eval_basis(u, td.v);
                sum_w += wt;
                mean_y += wt * y;
                for j in 0..8 {
                    mean_phi[j] += wt * phi[j];
                }
            }
            if sum_w < 1e-6 {
                continue;
            }
            total_w += sum_w;
            mean_y /= sum_w;
            for v in &mut mean_phi {
                *v /= sum_w;
            }

            // Within-line demeaned normal equations (eliminates unknown per-line baseline y0_k).
            for (pi, &(u, y)) in td.pts.iter().enumerate() {
                let wt = weights[ti][pi];
                let phi = eval_basis(u, td.v);
                let dy = y - mean_y;
                let mut dphi = [0.0f64; 8];
                for j in 0..8 {
                    dphi[j] = phi[j] - mean_phi[j];
                }
                for r in 0..8 {
                    let w_r = wt * dphi[r];
                    for c in 0..8 {
                        mat[r][c] += w_r * dphi[c];
                    }
                    mat[r][8] += w_r * dy;
                }
            }
        }

        if total_w < 10.0 {
            return None;
        }
        for (i, &lam) in RIDGE.iter().enumerate() {
            mat[i][i] += lam * total_w;
        }

        coeffs = solve_8x8(mat)?;

        // Update Huber IRLS weights for next pass.
        if iter < 2 {
            for (ti, td) in tdata.iter().enumerate() {
                let mut sum_w = 0.0f64;
                let mut mean_res = 0.0f64;
                for (pi, &(u, y)) in td.pts.iter().enumerate() {
                    let phi = eval_basis(u, td.v);
                    let pred = dot8(&coeffs, &phi);
                    let wt = weights[ti][pi];
                    sum_w += wt;
                    mean_res += wt * (y - pred);
                }
                let y0_k = mean_res / sum_w.max(1e-6);
                for (pi, &(u, y)) in td.pts.iter().enumerate() {
                    let phi = eval_basis(u, td.v);
                    let err = (y - (y0_k + dot8(&coeffs, &phi))).abs();
                    weights[ti][pi] = if err <= 2.5 { 1.0 } else { 2.5 / err };
                }
            }
        }
    }

    // Clamp v extrapolation slightly beyond observed text block.
    let v_min = (v_min_obs - 0.15).max(-1.0);
    let v_max = (v_max_obs + 0.15).min(1.0);

    // Validate peak displacement and monotonicity (no surface folding).
    let mut max_abs_dy = 0.0f64;
    let max_allowed = hm1 * DEWARP_MAX_DISPLACEMENT_RATIO;
    for iu in 0..=8 {
        let u = -1.0 + 0.25 * (iu as f64);
        let mut prev_y_src = -1e9f64;
        for iv in 0..=8 {
            let v = -1.0 + 0.25 * (iv as f64);
            let vc = v.clamp(v_min, v_max);
            let dy = eval_dy_centered(&coeffs, u, vc);
            if !dy.is_finite() {
                return None;
            }
            max_abs_dy = max_abs_dy.max(dy.abs());
            if max_abs_dy > max_allowed {
                return None;
            }
            let y_base = (v + 1.0) * 0.5 * hm1;
            let y_src = y_base + dy;
            if iv > 0 && (y_src - prev_y_src) < 0.35 * (0.125 * hm1) {
                return None;
            }
            prev_y_src = y_src;
        }
    }

    // Verify residual quality against raw (unfitted) variance.
    let mut raw_sq = 0.0f64;
    let mut fit_sq = 0.0f64;
    let mut cnt = 0.0f64;
    for (ti, td) in tdata.iter().enumerate() {
        let mut sw = 0.0f64;
        let mut my = 0.0f64;
        let mut my0 = 0.0f64;
        for (pi, &(u, y)) in td.pts.iter().enumerate() {
            let wt = weights[ti][pi];
            let pred = dot8(&coeffs, &eval_basis(u, td.v));
            sw += wt;
            my += wt * y;
            my0 += wt * (y - pred);
        }
        if sw < 1e-6 {
            continue;
        }
        my /= sw;
        my0 /= sw;
        for (pi, &(u, y)) in td.pts.iter().enumerate() {
            let wt = weights[ti][pi];
            let pred = dot8(&coeffs, &eval_basis(u, td.v));
            let er = y - my;
            let ef = y - (my0 + pred);
            raw_sq += wt * er * er;
            fit_sq += wt * ef * ef;
            cnt += wt;
        }
    }
    if cnt > 0.0 {
        let rms_fit = (fit_sq / cnt).sqrt();
        let rms_raw = (raw_sq / cnt).sqrt();
        if rms_fit > rms_raw * 1.15 && rms_fit > 3.5 {
            return None;
        }
    }

    let mut coeffs_norm = [0.0f64; 8];
    for i in 0..8 {
        coeffs_norm[i] = coeffs[i] / hm1;
    }

    Some(FittedSurface {
        coeffs_norm,
        v_min,
        v_max,
        max_abs_dy_work: max_abs_dy,
    })
}

/// Resamples `src` according to the fitted vertical surface using 100% pure-integer
/// fixed-point (`Q16`) arithmetic in the pixel loop.
fn resample_vertical_surface(src: &RgbBitmap, surface: &FittedSurface) -> RgbBitmap {
    let w = src.width;
    let h = src.height;
    let wm1 = (w.saturating_sub(1)).max(1) as i128;
    let hm1 = (h.saturating_sub(1)).max(1) as i128;
    let hm1_f = hm1 as f64;

    // Quantize normalized coefficients to pixel Q16 (`2^16`) fixed-point once.
    const Q16: f64 = 65_536.0;
    let mut c_q16 = [0i128; 8];
    for (dst, &cn) in c_q16.iter_mut().zip(surface.coeffs_norm.iter()) {
        *dst = (cn * hm1_f * Q16).round() as i128;
    }
    let v_min_q16 = (surface.v_min * Q16).round() as i128;
    let v_max_q16 = (surface.v_max * Q16).round() as i128;

    // Precompute powers of u in Q16 for every column x.
    let mut u1 = vec![0i128; w as usize];
    let mut u2 = vec![0i128; w as usize];
    let mut u3 = vec![0i128; w as usize];
    let mut u4 = vec![0i128; w as usize];
    for x in 0..w {
        let u = (2 * i128::from(x) * 65_536) / wm1 - 65_536;
        let uu = (u * u) >> 16;
        let uuu = (uu * u) >> 16;
        let uuuu = (uu * uu) >> 16;
        let xi = x as usize;
        u1[xi] = u;
        u2[xi] = uu;
        u3[xi] = uuu;
        u4[xi] = uuuu;
    }

    let mut out = RgbBitmap::new_filled(w, h, [255, 255, 255]);
    for y in 0..h {
        let v_raw = (2 * i128::from(y) * 65_536) / hm1 - 65_536;
        let vc = v_raw.clamp(v_min_q16, v_max_q16);

        let r1 = c_q16[0] + ((c_q16[4] * vc) >> 16);
        let r2 = c_q16[1] + ((c_q16[5] * vc) >> 16);
        let r3 = c_q16[2] + ((c_q16[6] * vc) >> 16);
        let r4 = c_q16[3] + ((c_q16[7] * vc) >> 16);
        let row_mean_q16 = r2 / 3 + r4 / 5;

        let base_y_q8 = i64::from(y) * 256;
        for x in 0..w {
            let xi = x as usize;
            let raw_q16 = (r1 * u1[xi] + r2 * u2[xi] + r3 * u3[xi] + r4 * u4[xi]) >> 16;
            let dy_q16 = raw_q16 - row_mean_q16;
            // Convert Q16 -> Q8 with symmetric rounding.
            let dy_q8 = if dy_q16 >= 0 {
                ((dy_q16 + 128) >> 8) as i64
            } else {
                -((-dy_q16 + 128) >> 8) as i64
            };
            let sy_q8 = base_y_q8 + dy_q8;
            let px = src.sample_bilinear_q8(i64::from(x) * 256, sy_q8);
            out.set_pixel(x, y, px);
        }
    }
    out
}

#[inline]
fn dot8(a: &[f64; 8], b: &[f64; 8]) -> f64 {
    a[0] * b[0]
        + a[1] * b[1]
        + a[2] * b[2]
        + a[3] * b[3]
        + a[4] * b[4]
        + a[5] * b[5]
        + a[6] * b[6]
        + a[7] * b[7]
}

/// Deterministic 8x8 Gaussian elimination with partial pivoting (strictly IEEE-754 `+ - * /`).
fn solve_8x8(mut a: [[f64; 9]; 8]) -> Option<[f64; 8]> {
    for col in 0..8 {
        let mut pivot = col;
        let mut max_val = a[col][col].abs();
        for (row, r_vals) in a.iter().enumerate().skip(col + 1) {
            let v = r_vals[col].abs();
            if v > max_val {
                max_val = v;
                pivot = row;
            }
        }
        if max_val < 1e-12 || !max_val.is_finite() {
            return None;
        }
        a.swap(col, pivot);

        let inv_pivot = 1.0 / a[col][col];
        for entry in &mut a[col][col..9] {
            *entry *= inv_pivot;
        }
        let pivot_row = a[col];
        for (row, r_vals) in a.iter_mut().enumerate() {
            if row == col {
                continue;
            }
            let factor = r_vals[col];
            if factor == 0.0 {
                continue;
            }
            for c in col..9 {
                r_vals[c] -= factor * pivot_row[c];
            }
        }
    }

    let mut out = [0.0f64; 8];
    for i in 0..8 {
        if !a[i][8].is_finite() {
            return None;
        }
        out[i] = a[i][8];
    }
    Some(out)
}
