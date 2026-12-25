//! Illumination-invariant, hand-shake-tolerant duplicate page detection.
//!
//! Builds a compact local-contrast normalized 32x32 luma fingerprint and
//! compares two fingerprints using integer normalized cross-correlation (NCC)
//! over small translational shifts (`±DUPLICATE_MAX_SHIFT`).

use crate::bitmap::{RgbBitmap, isqrt_u128};
use crate::tuning::{
    DUPLICATE_GRID_SIZE, DUPLICATE_MAX_SHIFT, DUPLICATE_SIMILARITY_THRESHOLD_MILLI,
};
use crate::{DuplicateCheck, PageFingerprint};

/// Finds the page interior bounds `[x0..x1, y0..y1]` by trimming any uniform dark
/// desk border surrounding bright paper so stationary desk edges do not dominate
/// page-to-page similarity. Falls back to a 4% margin when no dark border is present.
fn find_fingerprint_bounds(gray: &crate::bitmap::LumaBitmap) -> (usize, usize, usize, usize) {
    let sw = gray.width as usize;
    let sh = gray.height as usize;
    let default_bx = if sw >= 64 { sw * 4 / 100 } else { 0 };
    let default_by = if sh >= 64 { sh * 4 / 100 } else { 0 };
    if sw < 64 || sh < 64 {
        return (
            default_bx,
            sw.saturating_sub(default_bx).max(default_bx + 1).min(sw),
            default_by,
            sh.saturating_sub(default_by).max(default_by + 1).min(sh),
        );
    }

    // Estimate bright paper luma from the 75th percentile of the central 50% region.
    let mut hist = [0u32; 256];
    let mut total = 0u32;
    for y in (sh / 4)..(sh * 3 / 4) {
        let row = y * sw;
        for x in (sw / 4)..(sw * 3 / 4) {
            hist[usize::from(gray.data[row + x])] += 1;
            total += 1;
        }
    }
    let target = (total * 3) / 4;
    let mut acc = 0u32;
    let mut paper_luma = 0u32;
    for (v, &c) in hist.iter().enumerate() {
        acc += c;
        if acc >= target {
            paper_luma = v as u32;
            break;
        }
    }

    if paper_luma < 120 {
        return (default_bx, sw - default_bx, default_by, sh - default_by);
    }
    let desk_thresh = paper_luma.saturating_sub(60);
    let max_trim_x = sw / 4;
    let max_trim_y = sh / 4;
    let extra_x = (sw * 3 / 100).max(2);
    let extra_y = (sh * 3 / 100).max(2);

    let row_center_mean = |y: usize| -> u32 {
        let row = y * sw;
        let x_start = sw / 4;
        let x_end = (sw * 3 / 4).max(x_start + 1);
        let mut sum = 0u64;
        for x in x_start..x_end {
            sum += u64::from(gray.data[row + x]);
        }
        (sum / ((x_end - x_start) as u64)) as u32
    };

    let col_center_mean = |x: usize| -> u32 {
        let y_start = sh / 4;
        let y_end = (sh * 3 / 4).max(y_start + 1);
        let mut sum = 0u64;
        for y in y_start..y_end {
            sum += u64::from(gray.data[y * sw + x]);
        }
        (sum / ((y_end - y_start) as u64)) as u32
    };

    let mut top_desk = 0usize;
    while top_desk < max_trim_y && row_center_mean(top_desk) < desk_thresh {
        top_desk += 1;
    }
    let mut bottom_desk = 0usize;
    while bottom_desk < max_trim_y && row_center_mean(sh - 1 - bottom_desk) < desk_thresh {
        bottom_desk += 1;
    }
    let mut left_desk = 0usize;
    while left_desk < max_trim_x && col_center_mean(left_desk) < desk_thresh {
        left_desk += 1;
    }
    let mut right_desk = 0usize;
    while right_desk < max_trim_x && col_center_mean(sw - 1 - right_desk) < desk_thresh {
        right_desk += 1;
    }

    let x0 = if left_desk > 0 {
        (left_desk + extra_x).min(sw * 3 / 10)
    } else {
        default_bx
    };
    let x1 = sw.saturating_sub(if right_desk > 0 {
        (right_desk + extra_x).min(sw * 3 / 10)
    } else {
        default_bx
    });
    let y0 = if top_desk > 0 {
        (top_desk + extra_y).min(sh * 3 / 10)
    } else {
        default_by
    };
    let y1 = sh.saturating_sub(if bottom_desk > 0 {
        (bottom_desk + extra_y).min(sh * 3 / 10)
    } else {
        default_by
    });

    if x1 <= x0 + sw / 3 || y1 <= y0 + sh / 3 {
        return (default_bx, sw - default_bx, default_by, sh - default_by);
    }
    (x0, x1, y0, y1)
}

/// Computes a compact, deterministic [`PageFingerprint`] from an upright RGB image.
pub(crate) fn compute_fingerprint_from_rgb(src: &RgbBitmap) -> PageFingerprint {
    let g = DUPLICATE_GRID_SIZE as usize;
    let gray = src.to_luma();
    let sw = gray.width as usize;
    let sh = gray.height as usize;

    let (x_start, x_end, y_start, y_end) = find_fingerprint_bounds(&gray);
    let cw = x_end.saturating_sub(x_start).max(1);
    let ch = y_end.saturating_sub(y_start).max(1);

    let mut grid = vec![0u8; g * g];
    for gy in 0..g {
        let y0 = y_start + (gy * ch) / g;
        let y1 = (y_start + ((gy + 1) * ch) / g).max(y0 + 1).min(sh);
        for gx in 0..g {
            let x0 = x_start + (gx * cw) / g;
            let x1 = (x_start + ((gx + 1) * cw) / g).max(x0 + 1).min(sw);
            let mut sum = 0u64;
            let mut cnt = 0u64;
            for y in y0..y1 {
                let row = y * sw;
                for x in x0..x1 {
                    sum += u64::from(gray.data[row + x]);
                    cnt += 1;
                }
            }
            grid[gy * g + gx] = ((sum + cnt / 2) / cnt.max(1)) as u8;
        }
    }

    // Subtract 5x5 local mean so global exposure shifts and smooth lighting gradients cancel out.
    let mut contrast = vec![0i8; g * g];
    for gy in 0..g {
        let y0 = gy.saturating_sub(2);
        let y1 = (gy + 2).min(g - 1);
        for gx in 0..g {
            let x0 = gx.saturating_sub(2);
            let x1 = (gx + 2).min(g - 1);
            let mut sum = 0i32;
            let mut cnt = 0i32;
            for ny in y0..=y1 {
                for nx in x0..=x1 {
                    sum += i32::from(grid[ny * g + nx]);
                    cnt += 1;
                }
            }
            let local_mean = (sum + cnt / 2) / cnt;
            let diff = (i32::from(grid[gy * g + gx]) - local_mean).clamp(-127, 127);
            contrast[gy * g + gx] = diff as i8;
        }
    }

    PageFingerprint {
        grid_size: DUPLICATE_GRID_SIZE,
        contrast_grid: contrast,
    }
}

/// Compares two [`PageFingerprint`] values using integer multi-shift NCC.
pub(crate) fn compare_fingerprints(a: &PageFingerprint, b: &PageFingerprint) -> DuplicateCheck {
    let expected_len = (a.grid_size as usize).checked_mul(a.grid_size as usize);
    if a.grid_size == 0
        || a.grid_size > 256
        || a.grid_size != b.grid_size
        || expected_len != Some(a.contrast_grid.len())
        || b.contrast_grid.len() != a.contrast_grid.len()
    {
        return DuplicateCheck {
            is_possible_duplicate: false,
            similarity: 0.0,
        };
    }

    let g = a.grid_size as i32;
    let mut best_ncc_milli: i64 = 0;

    for dy in -DUPLICATE_MAX_SHIFT..=DUPLICATE_MAX_SHIFT {
        for dx in -DUPLICATE_MAX_SHIFT..=DUPLICATE_MAX_SHIFT {
            let x0 = dx.max(0);
            let x1 = (g + dx).min(g);
            let y0 = dy.max(0);
            let y1 = (g + dy).min(g);
            if x1 <= x0 || y1 <= y0 {
                continue;
            }

            let mut sum_a = 0i64;
            let mut sum_b = 0i64;
            let mut n = 0i64;
            for y in y0..y1 {
                let by = (y - dy) as usize;
                let ay = y as usize;
                for x in x0..x1 {
                    let bx = (x - dx) as usize;
                    let ax = x as usize;
                    sum_a += i64::from(a.contrast_grid[ay * g as usize + ax]);
                    sum_b += i64::from(b.contrast_grid[by * g as usize + bx]);
                    n += 1;
                }
            }
            if n == 0 {
                continue;
            }

            // Integer zero-mean NCC:
            // da = n * va - sum_a, db = n * vb - sum_b
            let mut cov: i128 = 0;
            let mut var_a: u128 = 0;
            let mut var_b: u128 = 0;
            for y in y0..y1 {
                let by = (y - dy) as usize;
                let ay = y as usize;
                for x in x0..x1 {
                    let bx = (x - dx) as usize;
                    let ax = x as usize;
                    let da =
                        i128::from(n * i64::from(a.contrast_grid[ay * g as usize + ax]) - sum_a);
                    let db =
                        i128::from(n * i64::from(b.contrast_grid[by * g as usize + bx]) - sum_b);
                    cov += da * db;
                    var_a += (da * da) as u128;
                    var_b += (db * db) as u128;
                }
            }

            // Threshold for featureless blank pages (variance per pixel < 4 -> var < 4 * n^3).
            let flat_thresh = 4u128 * (n as u128) * (n as u128) * (n as u128);
            let ncc_milli = if var_a < flat_thresh && var_b < flat_thresh {
                1000
            } else if var_a < flat_thresh || var_b < flat_thresh || cov <= 0 {
                0
            } else {
                // Avoid u128 overflow in var_a * var_b by taking sqrt of each separately:
                // sqrt(var_a * var_b) = sqrt(var_a) * sqrt(var_b).
                let sa = isqrt_u128(var_a).max(1);
                let sb = isqrt_u128(var_b).max(1);
                let denom = sa.saturating_mul(sb).max(1);
                (((cov as u128) * 1000) / denom).min(1000) as i64
            };

            if ncc_milli > best_ncc_milli {
                best_ncc_milli = ncc_milli;
            }
        }
    }

    let sim_milli = best_ncc_milli.clamp(0, 1000) as u32;
    DuplicateCheck {
        is_possible_duplicate: sim_milli >= DUPLICATE_SIMILARITY_THRESHOLD_MILLI,
        similarity: (sim_milli as f64) / 1000.0,
    }
}
