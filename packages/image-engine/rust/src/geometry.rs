//! Turning, mirroring and resampling of single bitmaps.

use crate::bitmap::Bitmap;
use crate::error::Result;
use std::collections::VecDeque;

pub fn flip_horizontal(b: &mut Bitmap) {
    for y in 0..b.height {
        let (pixels, _) = b.row_mut(y).as_chunks_mut::<4>();
        pixels.reverse();
    }
}

pub fn flip_vertical(b: &mut Bitmap) {
    let stride = b.width * 4;
    for y in 0..b.height / 2 {
        let (top, bottom) = b.px.split_at_mut((b.height - 1 - y) * stride);
        top[y * stride..(y + 1) * stride].swap_with_slice(&mut bottom[..stride]);
    }
}

/// Clockwise, 1 to 3 quarter turns.
pub fn quarter_turns(b: &Bitmap, turns: u32) -> Result<Bitmap> {
    let (w, h) = (b.width, b.height);
    if turns == 2 {
        let mut out = b.try_clone()?;
        let (pixels, _) = out.px.as_chunks_mut::<4>();
        pixels.reverse();
        return Ok(out);
    }
    let mut out = Bitmap::new(h, w)?;
    for y in 0..w {
        for (x, p) in out.row_mut(y).as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let (sx, sy) = if turns == 1 {
                (y, h - 1 - x)
            } else {
                (w - 1 - y, x)
            };
            let at = (sy * w + sx) * 4;
            p.copy_from_slice(&b.px[at..at + 4]);
        }
    }
    Ok(out)
}

/// Size of the box around a `width` x `height` picture turned by `degrees`.
pub fn turned_size(width: usize, height: usize, degrees: f64) -> (usize, usize) {
    let (sin, cos) = degrees.to_radians().sin_cos();
    let (w, h) = (width as f64, height as f64);
    // The epsilon keeps a rounding error from adding an empty row.
    let size = |v: f64| ((v - 1e-6).ceil() as usize).max(1);
    (
        size(w * cos.abs() + h * sin.abs()),
        size(w * sin.abs() + h * cos.abs()),
    )
}

/// Largest upright rectangle of the picture's own proportions inside the turned picture.
pub fn inscribed_size(width: usize, height: usize, degrees: f64) -> (usize, usize) {
    let (sin, cos) = degrees.to_radians().sin_cos();
    let (sin, cos) = (sin.abs(), cos.abs());
    let (w, h) = (width as f64, height as f64);
    let k = (w / (w * cos + h * sin)).min(h / (w * sin + h * cos));
    (
        ((w * k).floor() as usize).max(1),
        ((h * k).floor() as usize).max(1),
    )
}

/// Clockwise by any angle, on a transparent canvas of `turned_size`, sampled bilinearly.
pub fn turn(b: &Bitmap, degrees: f64) -> Result<Bitmap> {
    let (out_w, out_h) = turned_size(b.width, b.height, degrees);
    let mut out = Bitmap::new(out_w, out_h)?;
    let (sin, cos) = degrees.to_radians().sin_cos();
    let (cx, cy) = (b.width as f64 / 2.0, b.height as f64 / 2.0);
    let (ox, oy) = (out_w as f64 / 2.0, out_h as f64 / 2.0);
    for y in 0..out_h {
        let dy = y as f64 + 0.5 - oy;
        for (x, p) in out.row_mut(y).as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let dx = x as f64 + 0.5 - ox;
            let sx = cos * dx + sin * dy + cx - 0.5;
            let sy = -sin * dx + cos * dy + cy - 0.5;
            if let Some(color) = sample(b, sx, sy) {
                p.copy_from_slice(&color);
            }
        }
    }
    Ok(out)
}

/// Outside the bitmap counts as transparent, which softens the turned edge.
fn sample(b: &Bitmap, x: f64, y: f64) -> Option<[u8; 4]> {
    let (x0, y0) = (x.floor(), y.floor());
    if x0 < -1.0 || y0 < -1.0 || x0 >= b.width as f64 || y0 >= b.height as f64 {
        return None;
    }
    let (fx, fy) = (x - x0, y - y0);
    let (x0, y0) = (x0 as i64, y0 as i64);
    let mut sum = [0.0f64; 4];
    for (ix, iy, weight) in [
        (x0, y0, (1.0 - fx) * (1.0 - fy)),
        (x0 + 1, y0, fx * (1.0 - fy)),
        (x0, y0 + 1, (1.0 - fx) * fy),
        (x0 + 1, y0 + 1, fx * fy),
    ] {
        if ix < 0 || iy < 0 || ix >= b.width as i64 || iy >= b.height as i64 {
            continue;
        }
        let at = (iy as usize * b.width + ix as usize) * 4;
        let p = &b.px[at..at + 4];
        let alpha = f64::from(p[3]) * weight;
        for c in 0..3 {
            sum[c] += f64::from(p[c]) * alpha;
        }
        sum[3] += alpha;
    }
    if sum[3] <= 0.0 {
        return None;
    }
    let color = |c: usize| (sum[c] / sum[3] + 0.5) as u8;
    Some([color(0), color(1), color(2), (sum[3] + 0.5) as u8])
}

/// For each target pixel: the first source pixel and the weights from there on.
fn weights(from: usize, to: usize) -> Vec<(usize, Vec<f32>)> {
    let ratio = from as f64 / to as f64;
    // Lanczos with three lobes, widened when shrinking so that every source pixel counts.
    let stretch = ratio.max(1.0);
    let reach = 3.0 * stretch;
    let sinc = |t: f64| {
        if t == 0.0 {
            1.0
        } else {
            (std::f64::consts::PI * t).sin() / (std::f64::consts::PI * t)
        }
    };
    (0..to)
        .map(|i| {
            let center = (i as f64 + 0.5) * ratio;
            let first = (center - reach).floor().max(0.0) as usize;
            let last = ((center + reach).ceil() as usize).min(from);
            let mut list: Vec<f64> = (first..last)
                .map(|s| {
                    let t = (s as f64 + 0.5 - center) / stretch;
                    if t.abs() < 3.0 {
                        sinc(t) * sinc(t / 3.0)
                    } else {
                        0.0
                    }
                })
                .collect();
            let total: f64 = list.iter().sum();
            for w in &mut list {
                *w /= total;
            }
            (first, list.into_iter().map(|w| w as f32).collect())
        })
        .collect()
}

fn resample_row(src: &[u8], columns: &[(usize, Vec<f32>)]) -> Vec<f32> {
    let mut out = Vec::with_capacity(columns.len() * 4);
    for (first, list) in columns {
        let mut sum = [0.0f32; 4];
        for (p, w) in src[first * 4..].as_chunks::<4>().0.iter().zip(list) {
            let alpha = f32::from(p[3]) * w;
            sum[0] += f32::from(p[0]) * alpha;
            sum[1] += f32::from(p[1]) * alpha;
            sum[2] += f32::from(p[2]) * alpha;
            sum[3] += alpha;
        }
        out.extend_from_slice(&sum);
    }
    out
}

pub fn resize(b: &Bitmap, width: usize, height: usize) -> Result<Bitmap> {
    if width == b.width && height == b.height {
        return b.try_clone();
    }
    let mut out = Bitmap::new(width, height)?;
    let columns = weights(b.width, width);
    let rows = weights(b.height, height);
    // Only the rows the current target row needs stay in memory. `start` is the source row of
    // the front; the first source row never goes back from one target row to the next.
    let mut window: VecDeque<Vec<f32>> = VecDeque::new();
    let mut start = 0;
    let mut line = vec![0.0f32; width * 4];
    for (y, (first, list)) in rows.iter().enumerate() {
        while start < *first && window.pop_front().is_some() {
            start += 1;
        }
        start = start.max(*first);
        while start + window.len() < first + list.len() {
            window.push_back(resample_row(b.row(start + window.len()), &columns));
        }
        line.fill(0.0);
        for (row, w) in window.iter().zip(list) {
            for (sum, v) in line.iter_mut().zip(row) {
                *sum += v * w;
            }
        }
        for (p, v) in out
            .row_mut(y)
            .as_chunks_mut::<4>()
            .0
            .iter_mut()
            .zip(line.as_chunks::<4>().0.iter())
        {
            if v[3] > 0.0 {
                for c in 0..3 {
                    p[c] = (v[c] / v[3] + 0.5) as u8;
                }
                p[3] = (v[3] + 0.5) as u8;
            }
        }
    }
    Ok(out)
}
