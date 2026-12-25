//! Deterministic document appearance presets (`Original`, `Clear`, `Gray`, `Bw`).
//!
//! All look filters run in pure integer arithmetic (`u32`/`u64`/`i32`) so output
//! pixels are bit-exact across x86_64, ARM64, and wasm32.

use crate::bitmap::{LumaBitmap, RgbBitmap, isqrt_u64, rgb_to_luma_rec601};

/// Output pixel buffer after applying a [`crate::Look`] preset.
pub(crate) enum ProcessedPixels {
    Rgb(RgbBitmap),
    Luma(LumaBitmap),
}

impl ProcessedPixels {
    pub fn dimensions(&self) -> (u32, u32) {
        match self {
            Self::Rgb(b) => (b.width, b.height),
            Self::Luma(b) => (b.width, b.height),
        }
    }

    pub fn downscale_to_max_long_side(self, max_long_side: u32) -> Self {
        match self {
            Self::Rgb(b) => Self::Rgb(b.downscale_to_max_long_side(max_long_side)),
            Self::Luma(b) => Self::Luma(b.downscale_to_max_long_side(max_long_side)),
        }
    }
}

/// Applies the `Gray` preset: Rec.601 luminance in pure integer arithmetic.
pub(crate) fn apply_gray(src: &RgbBitmap) -> LumaBitmap {
    src.to_luma()
}

/// Applies the `Clear` preset:
/// 1. Estimates smooth local paper illumination on a coarse grid (block high-percentile
///    followed by two-pass separable box blur).
/// 2. Divides each channel by its local background illumination to flatten shadows
///    and uneven lighting while preserving ink colors.
/// 3. Applies a clean paper white-point & dark-ink contrast LUT and subtle text
///    edge sharpening on non-background pixels.
pub(crate) fn apply_clear(src: &RgbBitmap) -> RgbBitmap {
    let bg = estimate_illumination(src);
    let w = src.width as usize;
    let h = src.height as usize;

    // Precompute deterministic document contrast LUT (tunable, spec §14):
    // - values >= 232 snap cleanly to pure white (255) to remove faint paper grain
    // - values <= 28 deepen toward black ink
    // - midtones follow a smooth S-curve preserving colored highlights/stamps.
    let mut lut = [0u8; 256];
    for (v, slot) in lut.iter_mut().enumerate() {
        *slot = clear_tone_curve(v as u32);
    }

    let mut norm = vec![0u8; w * h * 3];
    for y in 0..h {
        let by_q8 = map_coord_q8(y, h, bg.height as usize);
        for x in 0..w {
            let bx_q8 = map_coord_q8(x, w, bg.width as usize);
            let b_rgb = bg.sample_bilinear_q8(bx_q8, by_q8);
            let idx = (y * w + x) * 3;
            for c in 0..3 {
                let s = u32::from(src.data[idx + c]);
                let b = u32::from(b_rgb[c]).max(24);
                let divided = ((s * 255 + b / 2) / b).min(255);
                norm[idx + c] = lut[divided as usize];
            }
        }
    }

    // Mild luminance unsharp mask on pixels darker than pure paper so text strokes
    // stay sharp without amplifying white-paper noise.
    if w < 3 || h < 3 {
        return RgbBitmap {
            width: src.width,
            height: src.height,
            data: norm,
        };
    }

    let mut out = norm.clone();
    for y in 1..(h - 1) {
        for x in 1..(w - 1) {
            let idx = (y * w + x) * 3;
            let lum_c = rgb_to_luma_rec601(norm[idx], norm[idx + 1], norm[idx + 2]);
            if lum_c >= 242 {
                continue;
            }
            // 3x3 average of luminance (integer).
            let mut sum = 0i32;
            for dy in [y - 1, y, y + 1] {
                for dx in [x - 1, x, x + 1] {
                    let ni = (dy * w + dx) * 3;
                    sum += i32::from(rgb_to_luma_rec601(norm[ni], norm[ni + 1], norm[ni + 2]));
                }
            }
            let avg = (sum + 4) / 9;
            // Weight 0.25 (`>> 2`) adds crispness without ringing halos.
            let delta = (i32::from(lum_c) - avg) / 4;
            if delta == 0 {
                continue;
            }
            for c in 0..3 {
                out[idx + c] = (i32::from(norm[idx + c]) + delta).clamp(0, 255) as u8;
            }
        }
    }

    RgbBitmap {
        width: src.width,
        height: src.height,
        data: out,
    }
}

/// Pure-integer piecewise document tone curve for `Clear`.
fn clear_tone_curve(v: u32) -> u8 {
    // Black point = 24, white point = 232 (tunable).
    const BLACK_PT: u32 = 24;
    const WHITE_PT: u32 = 232;
    if v <= BLACK_PT {
        // Gentle toe: compress dark ink toward 0 while retaining stroke anti-aliasing.
        return ((v * 14 + BLACK_PT / 2) / BLACK_PT) as u8;
    }
    if v >= WHITE_PT {
        return 255;
    }
    // Stretch [BLACK_PT..WHITE_PT] -> [14..255], then apply mild quadratic contrast.
    let span = WHITE_PT - BLACK_PT;
    let lin = 14 + ((v - BLACK_PT) * 241 + span / 2) / span;
    // Slight dark-text pull below mid-gray, gentle paper lift above 185.
    if lin < 160 {
        let boosted = (lin * lin * 255 / (160 * 160)).min(lin);
        ((lin * 3 + boosted) / 4) as u8
    } else if lin > 195 {
        let t = lin - 195;
        let lifted = 195 + (t * 60 + (60 - t) * t / 3 + 30) / 60;
        lifted.min(255) as u8
    } else {
        lin as u8
    }
}

/// Estimates smooth RGB background illumination on a coarse grid (~96px long side).
fn estimate_illumination(src: &RgbBitmap) -> RgbBitmap {
    let sw = src.width as usize;
    let sh = src.height as usize;
    let long = sw.max(sh);
    // Block size targets ~64-96 blocks along the long side, at least 4px so text strokes
    // do not dominate a block.
    let block = (long / 72).clamp(4, 32);
    let gw = sw.div_ceil(block).max(1);
    let gh = sh.div_ceil(block).max(1);

    let mut coarse = vec![0u8; gw * gh * 3];
    let mut vals_r = Vec::with_capacity(block * block);
    let mut vals_g = Vec::with_capacity(block * block);
    let mut vals_b = Vec::with_capacity(block * block);

    for gy in 0..gh {
        let y0 = gy * block;
        let y1 = (y0 + block).min(sh);
        for gx in 0..gw {
            let x0 = gx * block;
            let x1 = (x0 + block).min(sw);
            vals_r.clear();
            vals_g.clear();
            vals_b.clear();
            // Subsample large blocks by stride 2 to stay fast while deterministic.
            let step = if block >= 16 { 2 } else { 1 };
            let mut y = y0;
            while y < y1 {
                let mut x = x0;
                while x < x1 {
                    let idx = (y * sw + x) * 3;
                    vals_r.push(src.data[idx]);
                    vals_g.push(src.data[idx + 1]);
                    vals_b.push(src.data[idx + 2]);
                    x += step;
                }
                y += step;
            }
            // 88th percentile rejects both dark text strokes and isolated bright specular pixels.
            let ci = (gy * gw + gx) * 3;
            coarse[ci] = percentile_u8(&mut vals_r, 88);
            coarse[ci + 1] = percentile_u8(&mut vals_g, 88);
            coarse[ci + 2] = percentile_u8(&mut vals_b, 88);
        }
    }

    // Two-pass separable box blur (approximates Gaussian smoothing of illumination).
    let radius = (gw.max(gh) / 14).clamp(2, 7);
    let smoothed1 = box_blur_rgb(&coarse, gw, gh, radius);
    let smoothed2 = box_blur_rgb(&smoothed1, gw, gh, radius);

    RgbBitmap {
        width: gw as u32,
        height: gh as u32,
        data: smoothed2,
    }
}

fn percentile_u8(buf: &mut [u8], pct: usize) -> u8 {
    if buf.is_empty() {
        return 255;
    }
    let k = ((buf.len() - 1) * pct) / 100;
    let (_, nth, _) = buf.select_nth_unstable(k);
    *nth
}

fn box_blur_rgb(src: &[u8], w: usize, h: usize, radius: usize) -> Vec<u8> {
    let mut horiz = vec![0u8; w * h * 3];
    for y in 0..h {
        for x in 0..w {
            let x0 = x.saturating_sub(radius);
            let x1 = (x + radius).min(w - 1);
            let count = (x1 - x0 + 1) as u32;
            let (mut r, mut g, mut b) = (0u32, 0u32, 0u32);
            for sx in x0..=x1 {
                let idx = (y * w + sx) * 3;
                r += u32::from(src[idx]);
                g += u32::from(src[idx + 1]);
                b += u32::from(src[idx + 2]);
            }
            let di = (y * w + x) * 3;
            horiz[di] = ((r + count / 2) / count) as u8;
            horiz[di + 1] = ((g + count / 2) / count) as u8;
            horiz[di + 2] = ((b + count / 2) / count) as u8;
        }
    }

    let mut out = vec![0u8; w * h * 3];
    for y in 0..h {
        let y0 = y.saturating_sub(radius);
        let y1 = (y + radius).min(h - 1);
        let count = (y1 - y0 + 1) as u32;
        for x in 0..w {
            let (mut r, mut g, mut b) = (0u32, 0u32, 0u32);
            for sy in y0..=y1 {
                let idx = (sy * w + x) * 3;
                r += u32::from(horiz[idx]);
                g += u32::from(horiz[idx + 1]);
                b += u32::from(horiz[idx + 2]);
            }
            let di = (y * w + x) * 3;
            out[di] = ((r + count / 2) / count) as u8;
            out[di + 1] = ((g + count / 2) / count) as u8;
            out[di + 2] = ((b + count / 2) / count) as u8;
        }
    }
    out
}

#[inline]
fn map_coord_q8(i: usize, src_len: usize, dst_len: usize) -> i64 {
    if src_len <= 1 || dst_len <= 1 {
        return 0;
    }
    let num = (i as u64) * ((dst_len - 1) as u64) * 256;
    let den = (src_len - 1) as u64;
    ((num + den / 2) / den) as i64
}

/// Applies the `Bw` preset using integer Sauvola adaptive binarization (Sauvola &
/// Pietikainen 2000) backed by 64-bit summed-area tables (`O(W * H)` time).
pub(crate) fn apply_bw(src: &RgbBitmap) -> LumaBitmap {
    let gray = src.to_luma();
    let ink = binarize_sauvola_mask(&gray);
    let data = ink
        .into_iter()
        .map(|is_ink| if is_ink { 0u8 } else { 255u8 })
        .collect();
    LumaBitmap {
        width: gray.width,
        height: gray.height,
        data,
    }
}

/// Computes a deterministic integer Sauvola ink mask (`true` = dark foreground ink)
/// backed by 64-bit integral images. Shared by `Look::Bw` and book text-line tracing.
pub(crate) fn binarize_sauvola_mask(gray: &LumaBitmap) -> Vec<bool> {
    let w = gray.width as usize;
    let h = gray.height as usize;

    // 1-indexed integral images of luminance and squared luminance.
    let stride = w + 1;
    let mut sum = vec![0u64; stride * (h + 1)];
    let mut sum_sq = vec![0u64; stride * (h + 1)];

    for y in 0..h {
        let mut row_s = 0u64;
        let mut row_sq = 0u64;
        let prev_off = y * stride;
        let curr_off = (y + 1) * stride;
        let g_off = y * w;
        for x in 0..w {
            let v = u64::from(gray.data[g_off + x]);
            row_s += v;
            row_sq += v * v;
            sum[curr_off + x + 1] = sum[prev_off + x + 1] + row_s;
            sum_sq[curr_off + x + 1] = sum_sq[prev_off + x + 1] + row_sq;
        }
    }

    // Window radius scales with page size (tunable, spec §14).
    let radius = (w.max(h) / 36).clamp(7, 31);
    // Sauvola parameter k = 0.22 represented as 22 / 100, R = 128 (scaled by 256 -> 32768).
    const K_NUM: i64 = 22;
    const K_DEN: i64 = 100;
    const R_Q8: i64 = 128 * 256;

    let mut out = vec![false; w * h];
    for y in 0..h {
        let y0 = y.saturating_sub(radius);
        let y1 = (y + radius).min(h - 1);
        let top = y0 * stride;
        let bot = (y1 + 1) * stride;
        for x in 0..w {
            let x0 = x.saturating_sub(radius);
            let x1 = (x + radius).min(w - 1);
            let count = ((x1 - x0 + 1) * (y1 - y0 + 1)) as u64;

            let s = sum[bot + x1 + 1] + sum[top + x0] - sum[bot + x0] - sum[top + x1 + 1];
            let sq =
                sum_sq[bot + x1 + 1] + sum_sq[top + x0] - sum_sq[bot + x0] - sum_sq[top + x1 + 1];

            // mean_q8 = mean * 256
            let mean_q8 = (s * 256) / count;
            // var_q16 = E[x^2]*65536 - (E[x]*256)^2
            let e_x2_q16 = (sq * 65_536) / count;
            let var_q16 = e_x2_q16.saturating_sub(mean_q8 * mean_q8);
            let std_q8 = isqrt_u64(var_q16) as i64;

            // T_q8 = mean_q8 * (1 + k * (std_q8 / R_q8 - 1))
            //      = mean_q8 + mean_q8 * K_NUM * (std_q8 - R_Q8) / (K_DEN * R_Q8)
            let mean_i = mean_q8 as i64;
            let adjust = (mean_i * K_NUM * (std_q8 - R_Q8)) / (K_DEN * R_Q8);
            let thresh_q8 = (mean_i + adjust).max(0);

            let v = u64::from(gray.data[y * w + x]);
            let v_q8 = (v * 256) as i64;

            // Solid very-dark fills (where local std is near 0) still stay black.
            out[y * w + x] = v_q8 < thresh_q8 || (v <= 38 && mean_i <= 55 * 256);
        }
    }

    out
}
