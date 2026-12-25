//! Fewer points for the same line (Ramer–Douglas–Peucker).
//!
//! Ported from `rdp_indices` in PaperCraft's `crates/geom/src/lib.rs` (Alyx Labs and the
//! PaperCraft contributors, MIT OR Apache-2.0, https://github.com/Alyx-Labs/PaperCraft);
//! see NOTICE. Changes: the work stack has no size cap, and the farthest distance starts at
//! zero (a point is kept only when it lies farther than `epsilon`, so the result is the same).
//! `simplify_stroke` is this crate's own: the same reduction, minding the width of the line too.

use crate::geom::{Point, distance_to_segment};
use crate::outline::{Tool, point_widths};

/// Width change (share of the pen's width) the eye does not see: a point whose width is off
/// the width its neighbours would give it by more than this is kept.
const WIDTH_TOLERANCE: f64 = 0.04;
/// No finer than this, however thin the pen (units of the points).
const MIN_WIDTH_TOLERANCE: f64 = 0.05;

/// Indices of the points to keep, in order: the ends always, and every point that lies
/// farther than `epsilon` from the line the kept points would draw.
pub fn simplify_indices(points: &[Point], epsilon: f64) -> Vec<usize> {
    let n = points.len();
    if n <= 2 || !epsilon.is_finite() || epsilon <= 0.0 {
        return (0..n).collect();
    }
    farthest_first(n, |i, a, b| {
        distance_to_segment(points[i], points[a], points[b]).0 / epsilon
    })
}

/// Indices of the points `[x, y, pressure]` to keep of a pen stroke that is outlined after:
/// like `simplify_indices`, and also every point where the line would come out visibly
/// thinner or thicker. A straight stroke keeps its swell that way.
pub fn simplify_stroke(
    points: &[[f64; 3]],
    width: f64,
    tool: Tool,
    use_pressure: bool,
    epsilon: f64,
) -> Vec<usize> {
    let n = points.len();
    if n <= 2 || !epsilon.is_finite() || epsilon <= 0.0 {
        return (0..n).collect();
    }
    let centers: Vec<Point> = points.iter().map(|p| Point::new(p[0], p[1])).collect();
    let widths = point_widths(points, width, tool, use_pressure);
    // Half a width change on each edge: with a wide pen the edges stay as close as the points.
    let tolerance = (width * WIDTH_TOLERANCE)
        .min(epsilon * 2.0)
        .max(MIN_WIDTH_TOLERANCE);
    farthest_first(n, |i, a, b| {
        let (d, t) = distance_to_segment(centers[i], centers[a], centers[b]);
        let drawn = widths[a] + (widths[b] - widths[a]) * t;
        (d / epsilon).max((widths[i] - drawn).abs() / tolerance)
    })
}

/// The reduction itself: `error(i, a, b)` says how far point `i` is from what the points `a`
/// and `b` alone would draw; above 1 the farthest one is kept.
fn farthest_first(n: usize, error: impl Fn(usize, usize, usize) -> f64) -> Vec<usize> {
    let mut keep = vec![false; n];
    keep[0] = true;
    keep[n - 1] = true;
    let mut stack = vec![(0usize, n - 1)];
    while let Some((start, end)) = stack.pop() {
        if end <= start + 1 {
            continue;
        }
        let mut far = 0.0_f64;
        let mut far_index = start;
        for i in start + 1..end {
            let d = error(i, start, end);
            if d.is_finite() && d > far {
                far = d;
                far_index = i;
            }
        }
        if far > 1.0 {
            keep[far_index] = true;
            stack.push((start, far_index));
            stack.push((far_index, end));
        }
    }
    keep.iter()
        .enumerate()
        .filter_map(|(i, &k)| k.then_some(i))
        .collect()
}
