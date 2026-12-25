//! Deterministic perspective rectification and fine rotation.
//!
//! All pixel resampling loops run strictly in integer fixed-point arithmetic.
//! Trigonometric values for fine rotation are computed with a pure-Rust Taylor
//! polynomial over `[-45°, +45°]` (zero platform `libm` dependency).

use crate::bitmap::{RgbBitmap, isqrt_u128};
use crate::{Quad, ScanError};

/// Fixed-point shift for homography matrix coefficients (`2^28`).
const H_SHIFT: u32 = 28;
const H_SCALE: f64 = (1u64 << H_SHIFT) as f64;

/// Fixed-point shift for rotation matrix coefficients (`2^24`).
const ROT_SHIFT: u32 = 24;
const ROT_SCALE: f64 = (1u64 << ROT_SHIFT) as f64;

/// Checks whether a quad is effectively the full `[0, 1] x [0, 1]` frame.
pub(crate) fn is_full_frame_quad(quad: &Quad) -> bool {
    const EPS: f64 = 1e-6;
    let c = quad.corners();
    let full = Quad::full_frame().corners();
    c.iter()
        .zip(full.iter())
        .all(|(a, b)| (a.x - b.x).abs() <= EPS && (a.y - b.y).abs() <= EPS)
}

/// Validates a normalized quad (finite, inside `[0, 1]`, positive area, and strictly convex
/// so bow-tie / self-intersecting, concave, and collinear quads are rejected).
pub(crate) fn validate_quad(quad: &Quad) -> Result<(), ScanError> {
    let c = quad.corners();
    for p in &c {
        if !p.x.is_finite() || !p.y.is_finite() {
            return Err(ScanError::InvalidSetting(
                "quad corner coordinate must be finite".to_string(),
            ));
        }
        if !(0.0..=1.0).contains(&p.x) || !(0.0..=1.0).contains(&p.y) {
            return Err(ScanError::InvalidSetting(
                "quad corner coordinate must be within [0.0, 1.0]".to_string(),
            ));
        }
    }
    // Twice signed area (shoelace formula in image coordinates: y downward -> clockwise is positive).
    let mut area2 = 0.0f64;
    for i in 0..4 {
        let a = c[i];
        let b = c[(i + 1) % 4];
        area2 += a.x * b.y - b.x * a.y;
    }
    if area2.abs() < 1e-5 {
        return Err(ScanError::InvalidSetting(
            "quad area is degenerate".to_string(),
        ));
    }

    // Strict convexity check: all four consecutive edge turns must share the same non-zero sign.
    // This rejects bow-tie (self-intersecting), concave, and 3-collinear-vertex quads.
    let mut crosses = [0.0f64; 4];
    for i in 0..4 {
        let p0 = c[i];
        let p1 = c[(i + 1) % 4];
        let p2 = c[(i + 2) % 4];
        crosses[i] = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x);
    }
    let all_pos = crosses.iter().all(|&v| v > 1e-7);
    let all_neg = crosses.iter().all(|&v| v < -1e-7);
    if !all_pos && !all_neg {
        return Err(ScanError::InvalidSetting(
            "quad must be strictly convex and non-self-intersecting".to_string(),
        ));
    }
    Ok(())
}

/// Rectifies the quadrilateral region `quad` (normalized `[0, 1]`) into a flat rectangle.
pub(crate) fn warp_perspective(src: &RgbBitmap, quad: &Quad) -> Result<RgbBitmap, ScanError> {
    if is_full_frame_quad(quad) {
        return Ok(src.clone());
    }
    validate_quad(quad)?;

    let w_f = f64::from(src.width);
    let h_f = f64::from(src.height);

    // Map normalized corners to pixel space, quantized to 1/256 px so inputs are canonical.
    let mut pts_q8 = [(0i64, 0i64); 4];
    for (i, p) in quad.corners().iter().enumerate() {
        let px = ((p.x * (w_f - 1.0)) * 256.0).round() as i64;
        let py = ((p.y * (h_f - 1.0)) * 256.0).round() as i64;
        pts_q8[i] = (
            px.clamp(0, (i64::from(src.width) - 1) * 256),
            py.clamp(0, (i64::from(src.height) - 1) * 256),
        );
    }

    let dist_px = |a: (i64, i64), b: (i64, i64)| -> u32 {
        let dx = (a.0 - b.0).unsigned_abs() as u128;
        let dy = (a.1 - b.1).unsigned_abs() as u128;
        let d_q8 = isqrt_u128(dx * dx + dy * dy);
        ((d_q8 + 128) >> 8).max(1) as u32
    };

    let top_len = dist_px(pts_q8[0], pts_q8[1]);
    let bot_len = dist_px(pts_q8[3], pts_q8[2]);
    let left_len = dist_px(pts_q8[0], pts_q8[3]);
    let right_len = dist_px(pts_q8[1], pts_q8[2]);

    let dst_w = top_len.max(bot_len).max(1);
    let dst_h = left_len.max(right_len).max(1);
    if dst_w > 20_000 || dst_h > 20_000 || u64::from(dst_w) * u64::from(dst_h) > 100_000_000 {
        return Err(ScanError::TooLarge {
            width: dst_w,
            height: dst_h,
        });
    }

    // Solve homography mapping destination (u, v) in [0..dst_w-1, 0..dst_h-1] -> source pixel (x, y).
    let dst_corners = [
        (0.0, 0.0),
        (f64::from(dst_w.saturating_sub(1)), 0.0),
        (
            f64::from(dst_w.saturating_sub(1)),
            f64::from(dst_h.saturating_sub(1)),
        ),
        (0.0, f64::from(dst_h.saturating_sub(1))),
    ];
    let src_corners = [
        (pts_q8[0].0 as f64 / 256.0, pts_q8[0].1 as f64 / 256.0),
        (pts_q8[1].0 as f64 / 256.0, pts_q8[1].1 as f64 / 256.0),
        (pts_q8[2].0 as f64 / 256.0, pts_q8[2].1 as f64 / 256.0),
        (pts_q8[3].0 as f64 / 256.0, pts_q8[3].1 as f64 / 256.0),
    ];

    let h_f64 = solve_homography(dst_corners, src_corners).ok_or_else(|| {
        ScanError::InvalidSetting("quad corners are collinear or singular".to_string())
    })?;
    if !h_f64.iter().all(|v| v.is_finite() && v.abs() <= 1e9) {
        return Err(ScanError::InvalidSetting(
            "quad homography is ill-conditioned".to_string(),
        ));
    }

    // Quantize 3x3 homography to i128 fixed-point (Q28) before entering the pixel loop.
    let h: [i128; 9] = [
        (h_f64[0] * H_SCALE).round() as i128,
        (h_f64[1] * H_SCALE).round() as i128,
        (h_f64[2] * H_SCALE).round() as i128,
        (h_f64[3] * H_SCALE).round() as i128,
        (h_f64[4] * H_SCALE).round() as i128,
        (h_f64[5] * H_SCALE).round() as i128,
        (h_f64[6] * H_SCALE).round() as i128,
        (h_f64[7] * H_SCALE).round() as i128,
        1i128 << H_SHIFT,
    ];

    let mut out = RgbBitmap::new_filled(dst_w, dst_h, [255, 255, 255]);
    for v in 0..dst_h {
        let vi = i128::from(v);
        let row_x = h[1] * vi + h[2];
        let row_y = h[4] * vi + h[5];
        let row_w = h[7] * vi + h[8];
        for u in 0..dst_w {
            let ui = i128::from(u);
            let den = h[6] * ui + row_w;
            if den == 0 {
                continue;
            }
            let num_x = (h[0] * ui + row_x) << 8;
            let num_y = (h[3] * ui + row_y) << 8;
            let sx_q8 = div_round_i128(num_x, den) as i64;
            let sy_q8 = div_round_i128(num_y, den) as i64;
            out.set_pixel(u, v, src.sample_bilinear_q8(sx_q8, sy_q8));
        }
    }
    Ok(out)
}

/// Rotates an image clockwise by `millidegrees` (`-45_000..=45_000`), expanding
/// the canvas to contain the full rotated image and filling corners with white paper.
pub(crate) fn rotate_fine(src: &RgbBitmap, millidegrees: i32) -> RgbBitmap {
    if millidegrees == 0 {
        return src.clone();
    }
    let (cos_fp, sin_fp) = sin_cos_q24_from_millideg(millidegrees);
    let abs_cos = cos_fp.unsigned_abs();
    let abs_sin = sin_fp.unsigned_abs();

    let sw = u128::from(src.width);
    let sh = u128::from(src.height);
    let scale = 1u128 << ROT_SHIFT;
    // Ceiling bounding box so no edge pixels are clipped.
    let dst_w = ((sw * abs_cos + sh * abs_sin + scale - 1) >> ROT_SHIFT).max(1) as u32;
    let dst_h = ((sw * abs_sin + sh * abs_cos + scale - 1) >> ROT_SHIFT).max(1) as u32;

    // Centers in half-pixel units (`2 * cx = w - 1`) to avoid half-pixel shift bias.
    let src_cx2 = i128::from(src.width) - 1;
    let src_cy2 = i128::from(src.height) - 1;
    let dst_cx2 = i128::from(dst_w) - 1;
    let dst_cy2 = i128::from(dst_h) - 1;

    let max_sx_q8 = (i64::from(src.width) - 1) * 256;
    let max_sy_q8 = (i64::from(src.height) - 1) * 256;
    let mut out = RgbBitmap::new_filled(dst_w, dst_h, [255, 255, 255]);

    // Inverse clockwise rotation:
    // sx - scx =  (dx - dcx) * cos + (dy - dcy) * sin
    // sy - scy = -(dx - dcx) * sin + (dy - dcy) * cos
    let shift_to_q8 = ROT_SHIFT - 8; // 24 - 8 = 16
    for dy in 0..dst_h {
        let ry2 = 2 * i128::from(dy) - dst_cy2;
        for dx in 0..dst_w {
            let rx2 = 2 * i128::from(dx) - dst_cx2;
            let sx2_fp = rx2 * cos_fp + ry2 * sin_fp;
            let sy2_fp = -rx2 * sin_fp + ry2 * cos_fp;

            // Convert from (2 * coord) * 2^ROT_SHIFT to coord * 2^8: divide by 2^(ROT_SHIFT - 8 + 1).
            let sx_q8 = (div_round_pow2(sx2_fp, shift_to_q8 + 1) + (src_cx2 << 7)) as i64;
            let sy_q8 = (div_round_pow2(sy2_fp, shift_to_q8 + 1) + (src_cy2 << 7)) as i64;

            if sx_q8 >= 0 && sx_q8 <= max_sx_q8 && sy_q8 >= 0 && sy_q8 <= max_sy_q8 {
                out.set_pixel(dx, dy, src.sample_bilinear_q8(sx_q8, sy_q8));
            }
        }
    }
    out
}

/// Pure-Rust deterministic `(cos, sin)` in Q24 fixed-point for `millidegrees` in `[-45_000, 45_000]`.
/// Uses only IEEE-754 `+ - * /` (no platform `libm` calls).
fn sin_cos_q24_from_millideg(millidegrees: i32) -> (i128, i128) {
    // pi / 180_000
    const RAD_PER_MDEG: f64 = core::f64::consts::PI / 180_000.0;
    let x = f64::from(millidegrees) * RAD_PER_MDEG;
    let x2 = x * x;

    // 7-term Maclaurin polynomials: max error over [-pi/4, pi/4] is < 1e-16.
    let sin_x = x
        * (1.0
            - x2 * (1.0 / 6.0
                - x2 * (1.0 / 120.0
                    - x2 * (1.0 / 5_040.0
                        - x2 * (1.0 / 362_880.0
                            - x2 * (1.0 / 39_916_800.0 - x2 * (1.0 / 6_227_020_800.0)))))));
    let cos_x = 1.0
        - x2 * (1.0 / 2.0
            - x2 * (1.0 / 24.0
                - x2 * (1.0 / 720.0
                    - x2 * (1.0 / 40_320.0
                        - x2 * (1.0 / 3_628_800.0 - x2 * (1.0 / 479_001_600.0))))));

    let cos_fp = (cos_x * ROT_SCALE).round() as i128;
    let sin_fp = (sin_x * ROT_SCALE).round() as i128;
    (cos_fp, sin_fp)
}

#[inline]
fn div_round_i128(num: i128, den: i128) -> i128 {
    if den == 0 {
        return 0;
    }
    let (n, d) = if den < 0 {
        (num.saturating_neg(), den.saturating_neg())
    } else {
        (num, den)
    };
    if n >= 0 {
        n.saturating_add(d / 2) / d
    } else {
        n.saturating_sub(d / 2) / d
    }
}

#[inline]
fn div_round_pow2(val: i128, shift: u32) -> i128 {
    let half = 1i128 << (shift - 1);
    if val >= 0 {
        (val + half) >> shift
    } else {
        -((-val + half) >> shift)
    }
}

/// Solves an 8x8 linear system for the projective homography `src -> dst` (`h22 = 1.0`)
/// using Gaussian elimination with partial pivoting (strictly IEEE-754 `+ - * /`).
fn solve_homography(src: [(f64, f64); 4], dst: [(f64, f64); 4]) -> Option<[f64; 8]> {
    let mut a = [[0.0f64; 9]; 8];
    for i in 0..4 {
        let (x, y) = src[i];
        let (u, v) = dst[i];
        a[2 * i] = [x, y, 1.0, 0.0, 0.0, 0.0, -u * x, -u * y, u];
        a[2 * i + 1] = [0.0, 0.0, 0.0, x, y, 1.0, -v * x, -v * y, v];
    }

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
