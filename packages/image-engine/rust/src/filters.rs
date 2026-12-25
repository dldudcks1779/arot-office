//! Colour and neighbourhood filters. All of them change the bitmap in place.
//!
//! `brightness_contrast`, `hue_saturation`, `mosaic`, `sepia` and `sharpen` follow the arithmetic
//! of ImageFilters.js (MIT, see `NOTICE`); `tests/golden.rs` compares them with what that library returned.

use crate::bitmap::Bitmap;

fn byte(v: f64) -> u8 {
    // `as` saturates, so this is a clamp to 0..=255 followed by a truncation.
    v as u8
}

fn map_channels(b: &mut Bitmap, table: impl Fn(usize, f64) -> f64) {
    let mut lut = [[0u8; 256]; 3];
    for (c, channel) in lut.iter_mut().enumerate() {
        for (i, out) in channel.iter_mut().enumerate() {
            *out = byte(table(c, i as f64) + 0.5);
        }
    }
    for p in b.px.as_chunks_mut::<4>().0.iter_mut() {
        p[0] = lut[0][usize::from(p[0])];
        p[1] = lut[1][usize::from(p[1])];
        p[2] = lut[2][usize::from(p[2])];
    }
}

/// Both from -100 to 100; 0 leaves the picture alone.
pub fn brightness_contrast(b: &mut Bitmap, brightness: f64, contrast: f64) {
    let gain = (brightness + 100.0) / 100.0;
    let slope = (contrast + 100.0) / 100.0;
    map_channels(b, |_, v| (v * gain - 127.5) * slope + 127.5);
}

/// Above 1 brightens the middle tones, below 1 darkens them. Black and white stay.
pub fn gamma(b: &mut Bitmap, value: f64) {
    map_channels(b, |_, v| (v / 255.0).powf(1.0 / value) * 255.0);
}

/// -100 (cooler) to 100 (warmer).
pub fn temperature(b: &mut Bitmap, amount: f64) {
    let shift = amount / 100.0 * 0.3;
    let gain = [1.0 + shift, 1.0, 1.0 - shift];
    map_channels(b, |c, v| v * gain[c]);
}

pub fn invert(b: &mut Bitmap) {
    for p in b.px.as_chunks_mut::<4>().0.iter_mut() {
        p[0] = 255 - p[0];
        p[1] = 255 - p[1];
        p[2] = 255 - p[2];
    }
}

fn luma(p: &[u8]) -> u8 {
    ((u32::from(p[0]) * 299 + u32::from(p[1]) * 587 + u32::from(p[2]) * 114 + 500) / 1000) as u8
}

pub fn grayscale(b: &mut Bitmap) {
    for p in b.px.as_chunks_mut::<4>().0.iter_mut() {
        let v = luma(p);
        p[..3].fill(v);
    }
}

pub fn sepia(b: &mut Bitmap) {
    for p in b.px.as_chunks_mut::<4>().0.iter_mut() {
        let (r, g, bl) = (u32::from(p[0]), u32::from(p[1]), u32::from(p[2]));
        p[0] = ((r * 393 + g * 769 + bl * 189 + 500) / 1000).min(255) as u8;
        p[1] = ((r * 349 + g * 686 + bl * 168 + 500) / 1000).min(255) as u8;
        p[2] = ((r * 272 + g * 534 + bl * 131 + 500) / 1000).min(255) as u8;
    }
}

/// Stretches the tones so that the darkest and brightest half percent reach black and white.
/// One curve for all three channels, so the colours keep their hue.
pub fn auto_levels(b: &mut Bitmap) {
    let mut histogram = [0u64; 256];
    let mut total = 0u64;
    for p in b.px.as_chunks::<4>().0.iter().filter(|p| p[3] > 0) {
        histogram[usize::from(luma(p))] += 1;
        total += 1;
    }
    let skip = total / 200;
    let mut seen = 0;
    let mut passes = |i: &usize| {
        seen += histogram[*i];
        seen > skip
    };
    let Some(low) = (0..256).find(&mut passes) else {
        return;
    };
    seen = 0;
    let passes = |i: &usize| {
        seen += histogram[*i];
        seen > skip
    };
    let Some(high) = (0..256).rev().find(passes) else {
        return;
    };
    if high <= low {
        return;
    }
    let (low, span) = (low as f64, (high - low) as f64);
    map_channels(b, |_, v| (v - low) * 255.0 / span);
}

/// `hue` in degrees (-180 to 180), the other two from -100 to 100. Works on HSL.
pub fn hue_saturation(b: &mut Bitmap, hue: f64, saturation: f64, lightness: f64) {
    // Hue counts in sixths of the circle: 0 red, 2 green, 4 blue.
    let turn = (hue / 60.0) as f32;
    let (gain, light) = (
        1.0 + (saturation / 100.0) as f32,
        (lightness / 100.0) as f32,
    );
    let wrap = |h: f32| {
        if h < 0.0 {
            h + 6.0
        } else if h >= 6.0 {
            h - 6.0
        } else {
            h
        }
    };
    for p in b.px.as_chunks_mut::<4>().0 {
        let [r, g, bl] = [p[0], p[1], p[2]].map(|v| f32::from(v) / 255.0);
        let max = r.max(g).max(bl);
        let min = r.min(g).min(bl);
        let chroma = max - min;
        let mut l = (max + min) / 2.0;
        let (mut h, mut s) = (0.0, 0.0);
        if chroma > 0.0 {
            h = if r == max {
                (g - bl) / chroma
            } else if g == max {
                (bl - r) / chroma + 2.0
            } else {
                (r - g) / chroma + 4.0
            };
            h = wrap(wrap(h) + turn);
            s = chroma / (1.0 - (2.0 * l - 1.0).abs());
        }
        s = (s * gain).min(1.0);
        l += if light > 0.0 {
            (1.0 - l) * light
        } else {
            l * light
        };
        let reach = s * l.min(1.0 - l);
        for (c, shift) in p[..3].iter_mut().zip([0.0, 4.0, 2.0]) {
            let share = ((wrap(h + shift) - 3.0).abs() - 1.0).clamp(0.0, 1.0);
            // Through i32: one instruction in WebAssembly, unlike the saturating cast to u8.
            *c = ((l + reach * (2.0 * share - 1.0)) * 255.0 + 0.5) as i32 as u8;
        }
    }
}

/// Squares of `block` pixels, each filled with its average.
pub fn mosaic(b: &mut Bitmap, block: usize) {
    let block = block.max(1);
    let (width, height) = (b.width, b.height);
    for y0 in (0..height).step_by(block) {
        let y1 = (y0 + block).min(height);
        for x0 in (0..width).step_by(block) {
            let x1 = (x0 + block).min(width);
            let count = ((x1 - x0) * (y1 - y0)) as u64;
            let mut sum = [0u64; 4];
            for y in y0..y1 {
                for p in b.row(y)[x0 * 4..x1 * 4].as_chunks::<4>().0.iter() {
                    for (s, v) in sum.iter_mut().zip(p) {
                        *s += u64::from(*v);
                    }
                }
            }
            let average = sum.map(|s| ((2 * s + count) / (2 * count)) as u8);
            for y in y0..y1 {
                for p in b.row_mut(y)[x0 * 4..x1 * 4]
                    .as_chunks_mut::<4>()
                    .0
                    .iter_mut()
                {
                    p.copy_from_slice(&average);
                }
            }
        }
    }
}

/// `amount` from 0 to 10. Each pixel moves away from the average of its eight neighbours.
pub fn sharpen(b: &mut Bitmap, amount: f64) {
    const ONE: i32 = 1 << 16;
    let gain = (amount * f64::from(ONE) / 16.0).round() as i32;
    let (width, height) = (b.width, b.height);
    let stride = width * 4;
    let mut above = b.row(0).to_vec();
    let mut line = vec![0u8; stride];
    for y in 0..height {
        line.copy_from_slice(b.row(y));
        let (head, tail) = b.px.split_at_mut((y + 1) * stride);
        let out = &mut head[y * stride..];
        let below = if y + 1 < height {
            &tail[..stride]
        } else {
            &line[..]
        };
        for x in 0..width {
            let left = if x == 0 { 0 } else { (x - 1) * 4 };
            let right = if x + 1 == width { x * 4 } else { (x + 1) * 4 };
            let at = x * 4;
            for c in 0..3 {
                let v = |row: &[u8], i: usize| i32::from(row[i + c]);
                let corners = v(&above, left) + v(&above, right) + v(below, left) + v(below, right);
                let sides = v(&above, at) + v(below, at) + v(&line, left) + v(&line, right);
                let center = v(&line, at);
                let delta = 12 * center - corners - 2 * sides;
                let value = (center * ONE + gain * delta + ONE / 2) >> 16;
                out[at + c] = value.clamp(0, 255) as u8;
            }
        }
        std::mem::swap(&mut above, &mut line);
    }
}

/// Three box widths whose passes add up to a Gaussian of this standard deviation.
fn box_radii(sigma: f64) -> [usize; 3] {
    let ideal = (12.0 * sigma * sigma / 3.0 + 1.0).sqrt();
    let mut low = ideal.floor() as i64;
    if low % 2 == 0 {
        low -= 1;
    }
    let low = low.max(1);
    let l = low as f64;
    let small = ((12.0 * sigma * sigma - 3.0 * l * l - 12.0 * l - 9.0) / (-4.0 * l - 4.0)).round();
    std::array::from_fn(|i| {
        let w = if (i as f64) < small { low } else { low + 2 };
        (w as usize - 1) / 2
    })
}

fn premultiply(b: &mut Bitmap) {
    for p in b.px.as_chunks_mut::<4>().0.iter_mut() {
        let a = u32::from(p[3]);
        for c in &mut p[..3] {
            *c = ((u32::from(*c) * a + 127) / 255) as u8;
        }
    }
}

fn unpremultiply(b: &mut Bitmap) {
    let seen = |p: &&mut [u8; 4]| p[3] > 0;
    for p in b.px.as_chunks_mut::<4>().0.iter_mut().filter(seen) {
        let a = u32::from(p[3]);
        for c in &mut p[..3] {
            *c = ((u32::from(*c) * 255 + a / 2) / a).min(255) as u8;
        }
    }
}

/// Rounded division of a window sum by the odd `size`, as one multiplication. Exact while the sum
/// stays below 2^20 and the size below 2^12, which a radius of 500 does not reach.
struct Average {
    half: u32,
    factor: u64,
}

impl Average {
    fn over(radius: usize) -> Self {
        let size = 2 * radius as u64 + 1;
        Self {
            half: radius as u32,
            factor: (1 << 40) / size + 1,
        }
    }

    fn of(&self, sum: u32) -> u8 {
        ((u64::from(sum + self.half) * self.factor) >> 40) as u8
    }
}

fn box_rows(b: &mut Bitmap, radius: usize) {
    let width = b.width;
    let average = Average::over(radius);
    // The row with its first and last pixel repeated, so the window never leaves it.
    let pad = radius + 1;
    let mut line = vec![[0u8; 4]; width + 2 * pad];
    for y in 0..b.height {
        let row = b.row_mut(y).as_chunks_mut::<4>().0;
        line[..pad].fill(row[0]);
        line[pad..pad + width].copy_from_slice(row);
        line[pad + width..].fill(row[width - 1]);
        let mut sum = [0u32; 4];
        for p in &line[1..2 * radius + 2] {
            for (s, v) in sum.iter_mut().zip(p) {
                *s += u32::from(*v);
            }
        }
        let incoming = &line[2 * radius + 2..];
        for ((out, add), sub) in row.iter_mut().zip(incoming).zip(&line[1..]) {
            for c in 0..4 {
                out[c] = average.of(sum[c]);
                sum[c] = sum[c] + u32::from(add[c]) - u32::from(sub[c]);
            }
        }
    }
}

/// Down the columns, but walking row by row. A ring of rows keeps the values already overwritten.
fn box_columns(b: &mut Bitmap, radius: usize) {
    let (stride, height) = (b.width * 4, b.height);
    let average = Average::over(radius);
    let clamp = |y: i64| y.clamp(0, height as i64 - 1) as usize;
    let r = radius as i64;
    let mut sum = vec![0u32; stride];
    for y in -r..=r {
        for (s, v) in sum.iter_mut().zip(b.row(clamp(y))) {
            *s += u32::from(*v);
        }
    }
    let first = b.row(0).to_vec();
    let last = b.row(height - 1).to_vec();
    let ring_len = radius + 1;
    let mut ring = vec![0u8; stride * ring_len];
    for y in 0..height {
        let slot = (y % ring_len) * stride;
        ring[slot..slot + stride].copy_from_slice(b.row(y));
        for (out, s) in b.row_mut(y).iter_mut().zip(&sum) {
            *out = average.of(*s);
        }
        let next = y + radius + 1;
        let incoming = if next < height { b.row(next) } else { &last };
        let outgoing = if y < radius {
            &first[..]
        } else {
            let slot = ((y - radius) % ring_len) * stride;
            &ring[slot..slot + stride]
        };
        for ((s, add), sub) in sum.iter_mut().zip(incoming).zip(outgoing) {
            *s = *s + u32::from(*add) - u32::from(*sub);
        }
    }
}

/// Gaussian blur; `radius` is the standard deviation in pixels.
pub fn blur(b: &mut Bitmap, radius: f64) {
    let see_through = !b.is_opaque();
    if see_through {
        premultiply(b);
    }
    for r in box_radii(radius).into_iter().filter(|r| *r > 0) {
        box_rows(b, r);
        box_columns(b, r);
    }
    if see_through {
        unpremultiply(b);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The average written down plainly, reading past the edge as the edge pixel.
    fn plain_box(b: &Bitmap, radius: usize, dx: i64, dy: i64) -> Bitmap {
        let mut out = b.try_clone().unwrap();
        let (r, size) = (radius as i64, (2 * radius + 1) as u32);
        for y in 0..b.height {
            for x in 0..b.width {
                for c in 0..4 {
                    let sum: u32 = (-r..=r)
                        .map(|i| {
                            let sx = (x as i64 + i * dx).clamp(0, b.width as i64 - 1) as usize;
                            let sy = (y as i64 + i * dy).clamp(0, b.height as i64 - 1) as usize;
                            u32::from(b.row(sy)[sx * 4 + c])
                        })
                        .sum();
                    out.row_mut(y)[x * 4 + c] = ((sum + size / 2) / size) as u8;
                }
            }
        }
        out
    }

    #[test]
    fn average_is_the_rounded_quotient() {
        for radius in [1, 2, 7, 100, 999] {
            let (average, size) = (Average::over(radius), 2 * radius as u32 + 1);
            for sum in (0..=255 * size).step_by(1 + radius / 10) {
                assert_eq!(
                    u32::from(average.of(sum)),
                    (sum + size / 2) / size,
                    "{sum} over {size}"
                );
            }
            assert_eq!(average.of(255 * size), 255);
        }
        assert!(box_radii(500.0).iter().all(|r| *r < 999));
    }

    #[test]
    fn running_sums_equal_the_plain_average() {
        let mut seed = 7u32;
        for (w, h) in [(1, 1), (1, 9), (8, 1), (13, 7), (6, 20)] {
            let px = (0..w * h * 4)
                .map(|_| {
                    seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    (seed >> 24) as u8
                })
                .collect();
            let b = Bitmap::from_rgba(w, h, px).unwrap();
            for radius in [1, 2, 5, 30] {
                let mut rows = b.try_clone().unwrap();
                box_rows(&mut rows, radius);
                assert_eq!(rows, plain_box(&b, radius, 1, 0), "rows {w}x{h} r{radius}");
                let mut columns = b.try_clone().unwrap();
                box_columns(&mut columns, radius);
                assert_eq!(
                    columns,
                    plain_box(&b, radius, 0, 1),
                    "columns {w}x{h} r{radius}"
                );
            }
        }
    }
}
