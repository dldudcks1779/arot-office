//! The lasso: which targets lie mostly inside a loop drawn around them.

use crate::erase::Target;
use crate::geom::{Point, point_in_polygon, points_bbox, ring_goes_round};

/// Samples along a stroke, and per side of the grid laid over a box or polygon.
const PATH_SAMPLES: usize = 64;
const GRID: usize = 8;

/// Indices of the targets with at least `ratio` (0..1) of themselves inside `ring`: of a
/// stroke's length, or of a box's or polygon's area. The ring is closed implicitly,
/// and going round twice is still inside.
pub fn lasso_select(ring: &[Point], targets: &[Target], ratio: f64) -> Vec<usize> {
    let ring: Vec<Point> = ring.iter().copied().filter(|p| p.is_finite()).collect();
    if ring.len() < 3 {
        return Vec::new();
    }
    let ratio = if ratio.is_finite() {
        ratio.clamp(0.0, 1.0)
    } else {
        0.6
    };
    targets
        .iter()
        .enumerate()
        .filter(|(_, target)| {
            inside_share(&ring, target).is_some_and(|share| share >= ratio - 1e-9)
        })
        .map(|(i, _)| i)
        .collect()
}

fn inside_share(ring: &[Point], target: &Target) -> Option<f64> {
    let samples = match target {
        Target::Path(path) => {
            let pts: Vec<Point> = path
                .points
                .iter()
                .map(|p| Point::new(p[0], p[1]))
                .filter(|p| p.is_finite())
                .collect();
            along(&pts, PATH_SAMPLES)
        }
        Target::Rect { rect } => {
            let corners = [Point::new(rect[0], rect[1]), Point::new(rect[2], rect[3])];
            grid(&corners, |_| true)
        }
        Target::Polygon { points } => {
            let shape: Vec<Point> = points
                .iter()
                .map(|p| Point::new(p[0], p[1]))
                .filter(|p| p.is_finite())
                .collect();
            let inner = grid(&shape, |p| point_in_polygon(p, &shape));
            if inner.is_empty() { shape } else { inner }
        }
    };
    if samples.is_empty() {
        return None;
    }
    let inside = samples
        .iter()
        .filter(|&&p| ring_goes_round(p, ring))
        .count();
    Some(inside as f64 / samples.len() as f64)
}

/// `count` points evenly spread along a polyline (its only point for a dot).
fn along(pts: &[Point], count: usize) -> Vec<Point> {
    if pts.len() < 2 {
        return pts.to_vec();
    }
    let mut cum = vec![0.0_f64];
    for w in pts.windows(2) {
        cum.push(cum.last().copied().unwrap_or(0.0) + w[0].distance(w[1]));
    }
    let total = *cum.last().unwrap_or(&0.0);
    if total <= 1e-9 {
        return vec![pts[0]];
    }
    let mut out = Vec::with_capacity(count);
    let mut seg = 0usize;
    for i in 0..count {
        let target = total * i as f64 / (count - 1) as f64;
        while seg + 2 < pts.len() && cum[seg + 1] < target {
            seg += 1;
        }
        let span = (cum[seg + 1] - cum[seg]).max(1e-12);
        let t = ((target - cum[seg]) / span).clamp(0.0, 1.0);
        out.push(pts[seg].lerp(pts[seg + 1], t));
    }
    out
}

/// Cell centres of a grid over the points' bounding box that pass `keep`.
fn grid(pts: &[Point], keep: impl Fn(Point) -> bool) -> Vec<Point> {
    let Some((min, max)) = points_bbox(pts) else {
        return Vec::new();
    };
    let (w, h) = (max.x - min.x, max.y - min.y);
    let mut out = Vec::with_capacity(GRID * GRID);
    for row in 0..GRID {
        for col in 0..GRID {
            let p = Point::new(
                min.x + w * (col as f64 + 0.5) / GRID as f64,
                min.y + h * (row as f64 + 0.5) / GRID as f64,
            );
            if keep(p) {
                out.push(p);
            }
        }
    }
    out
}
