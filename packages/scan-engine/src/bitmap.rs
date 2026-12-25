//! Deterministic integer bitmap containers and low-level pixel primitives.

use crate::Rotation90;
use image::metadata::Orientation;

/// Packed 8-bit RGB image (`3 * width * height` bytes).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RgbBitmap {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

/// Packed 8-bit grayscale image (`width * height` bytes).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LumaBitmap {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

/// Exact integer square root (floor) on `u128`. Deterministic across all platforms.
pub(crate) fn isqrt_u128(n: u128) -> u128 {
    if n < 2 {
        return n;
    }
    let shift = (128 - n.leading_zeros()).div_ceil(2);
    let mut x = 1u128 << shift;
    loop {
        let next = (x + n / x) >> 1;
        if next >= x {
            return x;
        }
        x = next;
    }
}

/// Exact integer square root (floor) on `u64`.
pub(crate) fn isqrt_u64(n: u64) -> u64 {
    isqrt_u128(n as u128) as u64
}

/// Rec.601 luminance using 16-bit fixed-point weights (`19595 + 38470 + 7471 = 65536`).
#[inline]
pub(crate) fn rgb_to_luma_rec601(r: u8, g: u8, b: u8) -> u8 {
    ((19_595u32 * u32::from(r) + 38_470u32 * u32::from(g) + 7_471u32 * u32::from(b) + 32_768) >> 16)
        as u8
}

impl RgbBitmap {
    pub fn new_filled(width: u32, height: u32, rgb: [u8; 3]) -> Self {
        let count = width as usize * height as usize;
        let mut data = Vec::with_capacity(count * 3);
        for _ in 0..count {
            data.extend_from_slice(&rgb);
        }
        Self {
            width,
            height,
            data,
        }
    }

    #[inline]
    pub fn pixel(&self, x: u32, y: u32) -> [u8; 3] {
        let idx = (y as usize * self.width as usize + x as usize) * 3;
        [self.data[idx], self.data[idx + 1], self.data[idx + 2]]
    }

    #[inline]
    pub fn set_pixel(&mut self, x: u32, y: u32, rgb: [u8; 3]) {
        let idx = (y as usize * self.width as usize + x as usize) * 3;
        self.data[idx] = rgb[0];
        self.data[idx + 1] = rgb[1];
        self.data[idx + 2] = rgb[2];
    }

    /// Bilinear sample at Q8 fixed-point coordinates (`1.0 == 256`), clamped to edges.
    #[inline]
    pub fn sample_bilinear_q8(&self, x_q8: i64, y_q8: i64) -> [u8; 3] {
        let max_x = (self.width as i64 - 1) * 256;
        let max_y = (self.height as i64 - 1) * 256;
        let cx = x_q8.clamp(0, max_x);
        let cy = y_q8.clamp(0, max_y);

        let x0 = (cx >> 8) as u32;
        let y0 = (cy >> 8) as u32;
        let x1 = (x0 + 1).min(self.width - 1);
        let y1 = (y0 + 1).min(self.height - 1);

        let fx = (cx & 255) as u32;
        let fy = (cy & 255) as u32;
        let inv_x = 256 - fx;
        let inv_y = 256 - fy;

        let w00 = inv_x * inv_y;
        let w10 = fx * inv_y;
        let w01 = inv_x * fy;
        let w11 = fx * fy;

        let p00 = self.pixel(x0, y0);
        let p10 = self.pixel(x1, y0);
        let p01 = self.pixel(x0, y1);
        let p11 = self.pixel(x1, y1);

        let mut out = [0u8; 3];
        for c in 0..3 {
            let acc = u32::from(p00[c]) * w00
                + u32::from(p10[c]) * w10
                + u32::from(p01[c]) * w01
                + u32::from(p11[c]) * w11
                + 32_768;
            out[c] = (acc >> 16) as u8;
        }
        out
    }

    /// Exact integer pixel permutation for EXIF orientation tags.
    pub fn apply_orientation(&self, orientation: Orientation) -> Self {
        let (w, h) = (self.width, self.height);
        match orientation {
            Orientation::NoTransforms => self.clone(),
            Orientation::FlipHorizontal => {
                let mut out = vec![0u8; self.data.len()];
                for y in 0..h {
                    for x in 0..w {
                        copy_rgb((&self.data, w, x, y), (&mut out, w, w - 1 - x, y));
                    }
                }
                Self {
                    width: w,
                    height: h,
                    data: out,
                }
            }
            Orientation::Rotate180 => self.rotate90(Rotation90::Deg180),
            Orientation::FlipVertical => {
                let mut out = vec![0u8; self.data.len()];
                for y in 0..h {
                    for x in 0..w {
                        copy_rgb((&self.data, w, x, y), (&mut out, w, x, h - 1 - y));
                    }
                }
                Self {
                    width: w,
                    height: h,
                    data: out,
                }
            }
            Orientation::Rotate90FlipH => {
                let mut out = vec![0u8; self.data.len()];
                // Transpose: (x, y) -> (y, x)
                for y in 0..h {
                    for x in 0..w {
                        copy_rgb((&self.data, w, x, y), (&mut out, h, y, x));
                    }
                }
                Self {
                    width: h,
                    height: w,
                    data: out,
                }
            }
            Orientation::Rotate90 => self.rotate90(Rotation90::Deg90),
            Orientation::Rotate270FlipH => {
                let mut out = vec![0u8; self.data.len()];
                // Transverse: (x, y) -> (h - 1 - y, w - 1 - x)
                for y in 0..h {
                    for x in 0..w {
                        copy_rgb((&self.data, w, x, y), (&mut out, h, h - 1 - y, w - 1 - x));
                    }
                }
                Self {
                    width: h,
                    height: w,
                    data: out,
                }
            }
            Orientation::Rotate270 => self.rotate90(Rotation90::Deg270),
        }
    }

    /// Exact integer clockwise 90-degree rotation.
    pub fn rotate90(&self, rot: Rotation90) -> Self {
        let (w, h) = (self.width, self.height);
        match rot {
            Rotation90::Deg0 => self.clone(),
            Rotation90::Deg90 => {
                let mut out = vec![0u8; self.data.len()];
                for y in 0..h {
                    for x in 0..w {
                        copy_rgb((&self.data, w, x, y), (&mut out, h, h - 1 - y, x));
                    }
                }
                Self {
                    width: h,
                    height: w,
                    data: out,
                }
            }
            Rotation90::Deg180 => {
                let mut out = vec![0u8; self.data.len()];
                for y in 0..h {
                    for x in 0..w {
                        copy_rgb((&self.data, w, x, y), (&mut out, w, w - 1 - x, h - 1 - y));
                    }
                }
                Self {
                    width: w,
                    height: h,
                    data: out,
                }
            }
            Rotation90::Deg270 => {
                let mut out = vec![0u8; self.data.len()];
                for y in 0..h {
                    for x in 0..w {
                        copy_rgb((&self.data, w, x, y), (&mut out, h, y, w - 1 - x));
                    }
                }
                Self {
                    width: h,
                    height: w,
                    data: out,
                }
            }
        }
    }

    /// Converts RGB to Rec.601 grayscale using exact 16-bit integer weights.
    pub fn to_luma(&self) -> LumaBitmap {
        let count = self.width as usize * self.height as usize;
        let mut data = Vec::with_capacity(count);
        for chunk in self.data.as_chunks::<3>().0 {
            data.push(rgb_to_luma_rec601(chunk[0], chunk[1], chunk[2]));
        }
        LumaBitmap {
            width: self.width,
            height: self.height,
            data,
        }
    }

    /// Downscales so `max(width, height) <= max_long_side` using exact integer area averaging.
    /// Never upscales smaller images.
    pub fn downscale_to_max_long_side(&self, max_long_side: u32) -> Self {
        let Some((dst_w, dst_h)) = target_size_no_upscale(self.width, self.height, max_long_side)
        else {
            return self.clone();
        };
        downscale_area_rgb(self, dst_w, dst_h)
    }
}

impl LumaBitmap {
    /// Downscales so `max(width, height) <= max_long_side` using exact integer area averaging.
    /// Never upscales smaller images.
    pub fn downscale_to_max_long_side(&self, max_long_side: u32) -> Self {
        let Some((dst_w, dst_h)) = target_size_no_upscale(self.width, self.height, max_long_side)
        else {
            return self.clone();
        };
        downscale_area_luma(self, dst_w, dst_h)
    }
}

#[inline]
fn copy_rgb(src: (&[u8], u32, u32, u32), dst: (&mut [u8], u32, u32, u32)) {
    let (src_buf, src_w, sx, sy) = src;
    let (dst_buf, dst_w, dx, dy) = dst;
    let si = (sy as usize * src_w as usize + sx as usize) * 3;
    let di = (dy as usize * dst_w as usize + dx as usize) * 3;
    dst_buf[di] = src_buf[si];
    dst_buf[di + 1] = src_buf[si + 1];
    dst_buf[di + 2] = src_buf[si + 2];
}

/// Returns `Some((dst_w, dst_h))` if downscaling is needed, or `None` if already within limit.
pub(crate) fn target_size_no_upscale(w: u32, h: u32, max_long_side: u32) -> Option<(u32, u32)> {
    let limit = max_long_side.max(1);
    let long = w.max(h);
    if long <= limit {
        return None;
    }
    let (dst_w, dst_h) = if w >= h {
        let nh =
            ((u64::from(h) * u64::from(limit) + u64::from(w) / 2) / u64::from(w)).max(1) as u32;
        (limit, nh)
    } else {
        let nw =
            ((u64::from(w) * u64::from(limit) + u64::from(h) / 2) / u64::from(h)).max(1) as u32;
        (nw, limit)
    };
    Some((dst_w, dst_h))
}

/// Pure-integer area-box downscaler for RGB images (`dst_w <= src.width`, `dst_h <= src.height`).
/// Each destination pixel integrates exact fractional overlaps in integer units of `dst_w * dst_h`.
fn downscale_area_rgb(src: &RgbBitmap, dst_w: u32, dst_h: u32) -> RgbBitmap {
    let sw = src.width as usize;
    let sh = src.height as usize;
    let dw = dst_w as usize;
    let dh = dst_h as usize;

    // Horizontal pass into intermediate u32 row buffer (scaled by sw), then vertical pass.
    // Separable exact area integration avoids O(sw*sh) inner-loop overhead and stays exact.
    let mut horiz = vec![0u32; sh * dw * 3];
    for y in 0..sh {
        let src_row = &src.data[y * sw * 3..(y + 1) * sw * 3];
        let dst_row = &mut horiz[y * dw * 3..(y + 1) * dw * 3];
        for dx in 0..dw {
            let x_start = dx * sw;
            let x_end = (dx + 1) * sw;
            let sx0 = x_start / dw;
            let sx1 = (x_end - 1) / dw;

            let mut r = 0u64;
            let mut g = 0u64;
            let mut b = 0u64;
            for sx in sx0..=sx1 {
                let lo = x_start.max(sx * dw);
                let hi = x_end.min((sx + 1) * dw);
                let w = (hi - lo) as u64;
                let si = sx * 3;
                r += u64::from(src_row[si]) * w;
                g += u64::from(src_row[si + 1]) * w;
                b += u64::from(src_row[si + 2]) * w;
            }
            let di = dx * 3;
            let denom = sw as u64;
            dst_row[di] = ((r * 256 + denom / 2) / denom) as u32;
            dst_row[di + 1] = ((g * 256 + denom / 2) / denom) as u32;
            dst_row[di + 2] = ((b * 256 + denom / 2) / denom) as u32;
        }
    }

    let mut out = vec![0u8; dw * dh * 3];
    let denom_y = sh as u64 * 256;
    for dy in 0..dh {
        let y_start = dy * sh;
        let y_end = (dy + 1) * sh;
        let sy0 = y_start / dh;
        let sy1 = (y_end - 1) / dh;

        for dx in 0..dw {
            let mut r = 0u64;
            let mut g = 0u64;
            let mut b = 0u64;
            for sy in sy0..=sy1 {
                let lo = y_start.max(sy * dh);
                let hi = y_end.min((sy + 1) * dh);
                let w = (hi - lo) as u64;
                let si = (sy * dw + dx) * 3;
                r += u64::from(horiz[si]) * w;
                g += u64::from(horiz[si + 1]) * w;
                b += u64::from(horiz[si + 2]) * w;
            }
            let di = (dy * dw + dx) * 3;
            out[di] = (((r + denom_y / 2) / denom_y).min(255)) as u8;
            out[di + 1] = (((g + denom_y / 2) / denom_y).min(255)) as u8;
            out[di + 2] = (((b + denom_y / 2) / denom_y).min(255)) as u8;
        }
    }

    RgbBitmap {
        width: dst_w,
        height: dst_h,
        data: out,
    }
}

/// Pure-integer area-box downscaler for Luma8 images.
fn downscale_area_luma(src: &LumaBitmap, dst_w: u32, dst_h: u32) -> LumaBitmap {
    let sw = src.width as usize;
    let sh = src.height as usize;
    let dw = dst_w as usize;
    let dh = dst_h as usize;

    let mut horiz = vec![0u32; sh * dw];
    for y in 0..sh {
        let src_row = &src.data[y * sw..(y + 1) * sw];
        let dst_row = &mut horiz[y * dw..(y + 1) * dw];
        for (dx, dst_px) in dst_row.iter_mut().enumerate().take(dw) {
            let x_start = dx * sw;
            let x_end = (dx + 1) * sw;
            let sx0 = x_start / dw;
            let sx1 = (x_end - 1) / dw;

            let mut acc = 0u64;
            for (sx, &src_px) in src_row.iter().enumerate().take(sx1 + 1).skip(sx0) {
                let lo = x_start.max(sx * dw);
                let hi = x_end.min((sx + 1) * dw);
                acc += u64::from(src_px) * (hi - lo) as u64;
            }
            let denom = sw as u64;
            *dst_px = ((acc * 256 + denom / 2) / denom) as u32;
        }
    }

    let mut out = vec![0u8; dw * dh];
    let denom_y = sh as u64 * 256;
    for dy in 0..dh {
        let y_start = dy * sh;
        let y_end = (dy + 1) * sh;
        let sy0 = y_start / dh;
        let sy1 = (y_end - 1) / dh;

        for dx in 0..dw {
            let mut acc = 0u64;
            for sy in sy0..=sy1 {
                let lo = y_start.max(sy * dh);
                let hi = y_end.min((sy + 1) * dh);
                acc += u64::from(horiz[sy * dw + dx]) * (hi - lo) as u64;
            }
            out[dy * dw + dx] = (((acc + denom_y / 2) / denom_y).min(255)) as u8;
        }
    }

    LumaBitmap {
        width: dst_w,
        height: dst_h,
        data: out,
    }
}
