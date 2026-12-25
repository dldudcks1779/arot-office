//! Background removal: the same flood fill from the edges as `cutout.ts` of the Word, slide and
//! PDF editors. `tests/cutout-parity.test.ts` runs both on the same pictures.

use crate::bitmap::Bitmap;
use crate::error::{ImageError, Result};

/// Clusters closer than this are one background colour.
const CLUSTER_DIST: f64 = 30.0;
/// Clusters below this share are noise on the edge.
const MIN_CLUSTER_RATIO: f64 = 0.05;
/// Below this a pixel counts as already see-through.
const ALPHA_TRANSPARENT: u8 = 16;
const MAX_COLORS: usize = 4;

struct Cluster {
    sum: [f64; 3],
    n: f64,
}

pub fn background_colors(b: &Bitmap) -> Vec<[i32; 3]> {
    let (w, h) = (b.width, b.height);
    let step = ((2 * (w + h)).saturating_sub(4).max(1) / 512).max(1);
    let mut samples = Vec::new();
    for x in (0..w).step_by(step) {
        samples.push(x);
        samples.push((h - 1) * w + x);
    }
    for y in (0..h).step_by(step) {
        samples.push(y * w);
        samples.push(y * w + w - 1);
    }
    let mut clusters: Vec<Cluster> = Vec::new();
    for i in samples {
        let p = &b.px[i * 4..i * 4 + 4];
        if p[3] < ALPHA_TRANSPARENT {
            continue;
        }
        let color = [f64::from(p[0]), f64::from(p[1]), f64::from(p[2])];
        let mut best: Option<(usize, f64)> = None;
        for (at, cluster) in clusters.iter().enumerate() {
            let square: f64 = (0..3)
                .map(|c| (cluster.sum[c] / cluster.n - color[c]).powi(2))
                .sum();
            let distance = (square / 3.0).sqrt();
            if best.is_none_or(|(_, d)| distance < d) {
                best = Some((at, distance));
            }
        }
        match best {
            Some((at, distance)) if distance <= CLUSTER_DIST => {
                let cluster = &mut clusters[at];
                for (sum, value) in cluster.sum.iter_mut().zip(color) {
                    *sum += value;
                }
                cluster.n += 1.0;
            }
            _ => clusters.push(Cluster { sum: color, n: 1.0 }),
        }
    }
    let total: f64 = clusters.iter().map(|c| c.n).sum();
    clusters.retain(|c| c.n >= (total * MIN_CLUSTER_RATIO).max(1.0));
    clusters.sort_by(|a, b| b.n.total_cmp(&a.n));
    clusters.truncate(MAX_COLORS);
    clusters
        .iter()
        .map(|c| c.sum.map(|s| (s / c.n + 0.5).floor() as i32))
        .collect()
}

/// `tolerance` from 0 to 100. Returns how many pixels became see-through.
pub fn remove_background(b: &mut Bitmap, tolerance: f64) -> Result<usize> {
    let colors = background_colors(b);
    if colors.is_empty() {
        return Ok(0);
    }
    let threshold = tolerance.clamp(0.0, 100.0) * 255.0 / 100.0;
    let limit = threshold * threshold * 3.0;
    let (w, h) = (b.width, b.height);
    let px = &mut b.px;

    let mut visited: Vec<bool> = Vec::new();
    visited
        .try_reserve_exact(w * h)
        .map_err(|_| ImageError::out_of_memory())?;
    visited.resize(w * h, false);
    let mut stack: Vec<u32> = Vec::new();
    let mut removed = 0;

    // Colour is never written, only alpha, and only for pixels already visited.
    let mut visit = |i: usize, px: &[u8], stack: &mut Vec<u32>| {
        if visited[i] {
            return;
        }
        let p = &px[i * 4..i * 4 + 4];
        let like = p[3] < ALPHA_TRANSPARENT
            || colors.iter().any(|color| {
                let square: i32 = (0..3).map(|c| (i32::from(p[c]) - color[c]).pow(2)).sum();
                f64::from(square) <= limit
            });
        if like {
            visited[i] = true;
            stack.push(i as u32);
        }
    };
    for x in 0..w {
        visit(x, px, &mut stack);
        visit((h - 1) * w + x, px, &mut stack);
    }
    for y in 0..h {
        visit(y * w, px, &mut stack);
        visit(y * w + w - 1, px, &mut stack);
    }
    while let Some(i) = stack.pop() {
        let i = i as usize;
        if px[i * 4 + 3] > 0 {
            px[i * 4 + 3] = 0;
            removed += 1;
        }
        let x = i % w;
        if x > 0 {
            visit(i - 1, px, &mut stack);
        }
        if x + 1 < w {
            visit(i + 1, px, &mut stack);
        }
        if i >= w {
            visit(i - w, px, &mut stack);
        }
        if i + w < w * h {
            visit(i + w, px, &mut stack);
        }
    }
    Ok(removed)
}
