//! The eraser: which marks its trail touches, and what is left of pen strokes after a
//! partial eraser cuts through them.
//!
//! The approach (densify, test samples against the trail, keep the runs in between) follows
//! PaperCraft's precision eraser in `crates/paint/src/eraser.rs` (Alyx Labs and the
//! PaperCraft contributors, MIT OR Apache-2.0, https://github.com/Alyx-Labs/PaperCraft);
//! see NOTICE. Here the cut ends are found by bisection and only the original vertices and
//! the cut ends are kept, so a cut stroke does not grow extra points.

use crate::geom::{
    Point, distance_to_segment, point_in_polygon, polyline_length, segment_distance,
};
use serde::{Deserialize, Serialize};

/// A pen stroke's centre line. `widths`, when present, gives the width at each point;
/// otherwise every point is `width` wide.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InkPath {
    pub points: Vec<[f64; 2]>,
    pub width: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub widths: Option<Vec<f64>>,
}

/// Something the eraser or the lasso can pick: a stroke, a box (`[x0, y0, x1, y1]`, e.g. a
/// text highlight) or a closed polygon.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Target {
    Path(InkPath),
    Rect { rect: [f64; 4] },
    Polygon { points: Vec<[f64; 2]> },
}

/// The eraser's trail: circles `[x, y, radius]`, joined into capsules in order.
pub type Trail = [[f64; 3]];

impl InkPath {
    fn point(&self, i: usize) -> Point {
        Point::new(self.points[i][0], self.points[i][1])
    }

    fn half_width(&self, i: usize) -> f64 {
        let w = self
            .widths
            .as_ref()
            .and_then(|ws| ws.get(i).copied())
            .filter(|w| w.is_finite() && *w >= 0.0)
            .unwrap_or(self.width);
        if w.is_finite() { w.max(0.0) * 0.5 } else { 0.0 }
    }

    /// The same stroke without non-finite points.
    fn cleaned(&self) -> InkPath {
        let keep: Vec<usize> = (0..self.points.len())
            .filter(|&i| self.point(i).is_finite())
            .collect();
        InkPath {
            points: keep.iter().map(|&i| self.points[i]).collect(),
            width: self.width,
            widths: self
                .widths
                .as_ref()
                .map(|_| keep.iter().map(|&i| self.half_width(i) * 2.0).collect()),
        }
    }
}

struct Capsule {
    a: Point,
    b: Point,
    ra: f64,
    rb: f64,
}

fn capsules(trail: &Trail) -> Vec<Capsule> {
    let circles: Vec<(Point, f64)> = trail
        .iter()
        .map(|c| (Point::new(c[0], c[1]), c[2]))
        .filter(|(p, r)| p.is_finite() && r.is_finite() && *r >= 0.0)
        .collect();
    match circles.len() {
        0 => Vec::new(),
        1 => vec![Capsule {
            a: circles[0].0,
            b: circles[0].0,
            ra: circles[0].1,
            rb: circles[0].1,
        }],
        _ => circles
            .windows(2)
            .map(|w| Capsule {
                a: w[0].0,
                b: w[1].0,
                ra: w[0].1,
                rb: w[1].1,
            })
            .collect(),
    }
}

/// How far `p` sits outside the trail (negative inside it).
fn outside_trail(p: Point, trail: &[Capsule]) -> f64 {
    trail
        .iter()
        .map(|c| {
            let (d, t) = distance_to_segment(p, c.a, c.b);
            d - (c.ra + (c.rb - c.ra) * t)
        })
        .fold(f64::INFINITY, f64::min)
}

fn segment_hits_trail(a: Point, b: Point, reach: f64, trail: &[Capsule]) -> bool {
    trail
        .iter()
        .any(|c| segment_distance(a, b, c.a, c.b) <= c.ra.max(c.rb) + reach)
}

fn ring_hit(ring: &[Point], trail: &[Capsule]) -> bool {
    if trail
        .iter()
        .any(|c| point_in_polygon(c.a, ring) || point_in_polygon(c.b, ring))
    {
        return true;
    }
    let n = ring.len();
    (0..n).any(|i| segment_hits_trail(ring[i], ring[(i + 1) % n], 0.0, trail))
}

fn rect_ring(r: &[f64; 4]) -> Vec<Point> {
    let (x0, x1) = (r[0].min(r[2]), r[0].max(r[2]));
    let (y0, y1) = (r[1].min(r[3]), r[1].max(r[3]));
    vec![
        Point::new(x0, y0),
        Point::new(x1, y0),
        Point::new(x1, y1),
        Point::new(x0, y1),
    ]
}

fn polygon_ring(points: &[[f64; 2]]) -> Vec<Point> {
    points
        .iter()
        .map(|p| Point::new(p[0], p[1]))
        .filter(|p| p.is_finite())
        .collect()
}

fn path_hit(path: &InkPath, trail: &[Capsule]) -> bool {
    let path = path.cleaned();
    match path.points.len() {
        0 => false,
        1 => outside_trail(path.point(0), trail) <= path.half_width(0),
        n => (0..n - 1).any(|i| {
            let reach = path.half_width(i).max(path.half_width(i + 1));
            segment_hits_trail(path.point(i), path.point(i + 1), reach, trail)
        }),
    }
}

/// Indices of the targets the trail touches (for a stroke, anywhere on its ink).
pub fn hit_targets(targets: &[Target], trail: &Trail) -> Vec<usize> {
    let trail = capsules(trail);
    if trail.is_empty() {
        return Vec::new();
    }
    targets
        .iter()
        .enumerate()
        .filter(|(_, target)| match target {
            Target::Path(path) => path_hit(path, &trail),
            Target::Rect { rect } => ring_hit(&rect_ring(rect), &trail),
            Target::Polygon { points } => {
                let ring = polygon_ring(points);
                ring.len() >= 3 && ring_hit(&ring, &trail)
            }
        })
        .map(|(i, _)| i)
        .collect()
}

/// What a partial eraser leaves of each stroke: `None` when the trail misses it, otherwise
/// the pieces that remain (none when it is wiped out). A centre-line point goes when it is
/// within the trail's radius plus a quarter of the ink's width; pieces shorter than half
/// the ink's width are dropped as crumbs.
pub fn erase_parts(paths: &[InkPath], trail: &Trail) -> Vec<Option<Vec<InkPath>>> {
    let trail = capsules(trail);
    paths
        .iter()
        .map(|path| {
            if trail.is_empty() {
                None
            } else {
                cut_path(&path.cleaned(), &trail)
            }
        })
        .collect()
}

fn cut_path(path: &InkPath, trail: &[Capsule]) -> Option<Vec<InkPath>> {
    let n = path.points.len();
    if n == 0 {
        return None;
    }
    let erased_at = |p: Point, hw: f64| outside_trail(p, trail) <= hw * 0.5;
    if n == 1 {
        return erased_at(path.point(0), path.half_width(0)).then(Vec::new);
    }
    let min_radius = trail
        .iter()
        .map(|c| c.ra.min(c.rb))
        .fold(f64::INFINITY, f64::min);
    let step = (min_radius * 0.5).max(0.25);

    // Pieces as (point, half width) runs.
    let mut runs: Vec<Vec<(Point, f64)>> = Vec::new();
    let mut run: Vec<(Point, f64)> = Vec::new();
    let mut any_erased = false;
    let start = (path.point(0), path.half_width(0));
    let mut prev_erased = erased_at(start.0, start.1);
    if prev_erased {
        any_erased = true;
    } else {
        run.push(start);
    }
    for i in 0..n - 1 {
        let (a, b) = (path.point(i), path.point(i + 1));
        let (ha, hb) = (path.half_width(i), path.half_width(i + 1));
        let at = |t: f64| (a.lerp(b, t), ha + (hb - ha) * t);
        let pieces = (a.distance(b) / step).ceil().clamp(1.0, 4096.0) as usize;
        let mut prev_t = 0.0;
        for k in 1..=pieces {
            let t = k as f64 / pieces as f64;
            let (p, hw) = at(t);
            let erased = erased_at(p, hw);
            if erased != prev_erased {
                // Find where the trail's edge crosses between the two samples.
                let (mut lo, mut hi) = (prev_t, t);
                for _ in 0..24 {
                    let mid = (lo + hi) * 0.5;
                    let (mp, mhw) = at(mid);
                    if erased_at(mp, mhw) == prev_erased {
                        lo = mid;
                    } else {
                        hi = mid;
                    }
                }
                if erased {
                    any_erased = true;
                    run.push(at(lo));
                    runs.push(std::mem::take(&mut run));
                } else {
                    run.push(at(hi));
                }
                prev_erased = erased;
            }
            if k == pieces && !erased {
                run.push((b, hb));
            }
            prev_t = t;
        }
    }
    if !run.is_empty() {
        runs.push(run);
    }
    if !any_erased {
        return None;
    }

    let has_widths = path.widths.is_some();
    Some(
        runs.into_iter()
            .filter(|run| {
                let pts: Vec<Point> = run.iter().map(|(p, _)| *p).collect();
                let half = run.iter().map(|(_, h)| *h).fold(0.0, f64::max);
                polyline_length(&pts) >= half.max(1e-6)
            })
            .map(|run| InkPath {
                points: run.iter().map(|(p, _)| [p.x, p.y]).collect(),
                width: path.width,
                widths: has_widths.then(|| run.iter().map(|(_, h)| h * 2.0).collect()),
            })
            .collect(),
    )
}
