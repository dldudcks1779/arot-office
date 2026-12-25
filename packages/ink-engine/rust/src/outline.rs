//! The filled outline of a pen stroke and the width at each of its points.
//!
//! Adapted from the whiteboard engine's `packages/whiteboard-engine/rust/src/stroke.rs`
//! (this repository, Apache-2.0): the same pressure curve and the same offsetting along
//! averaged normals. The input here is already smoothed, so the extra streamline pass of
//! the original is left out, the ends get round caps (pens) or stay flat (highlighter), and
//! sharp turns get a round join instead of an averaged normal.

use crate::geom::Point;
use std::f64::consts::PI;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tool {
    /// Width follows the pen's pressure.
    Fountain,
    /// Even width, round ends.
    Ballpoint,
    /// Even width, flat ends.
    Highlighter,
}

impl Tool {
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "fountain" => Some(Self::Fountain),
            "ballpoint" => Some(Self::Ballpoint),
            "highlighter" => Some(Self::Highlighter),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Outline {
    /// Closed polygon (the last point joins the first). Fill it with the nonzero rule: it
    /// overlaps itself where the stroke does. Every outline winds the same way (negative
    /// shoelace area in the units given), a dot too, so several can also be filled as one path.
    pub polygon: Vec<Point>,
    /// Width at each input point, in input order (one per input point).
    pub widths: Vec<f64>,
}

/// Segments in each half circle of a round end or a dot.
const CAP_SEGMENTS: usize = 8;

/// Cosine of the turn (40 degrees) from which a point gets a round join. An averaged normal
/// narrows both adjoining segments by the cosine of half the turn: 6% here, all of it at a
/// hairpin.
const JOIN_COS: f64 = 0.766;

/// Width of a fountain pen at `pressure` (0..1) for a pen of `width`: `width` at full pressure.
pub fn fountain_width(width: f64, pressure: f64) -> f64 {
    let pressure = if pressure.is_finite() {
        pressure.clamp(0.05, 1.0)
    } else {
        0.5
    };
    (width * (0.4 + 0.6 * pressure)).max(width.min(0.5))
}

/// Width at each point `[x, y, pressure]` of a stroke.
pub fn point_widths(points: &[[f64; 3]], width: f64, tool: Tool, use_pressure: bool) -> Vec<f64> {
    points
        .iter()
        .map(|p| match tool {
            Tool::Fountain if use_pressure => fountain_width(width, p[2]),
            _ => width,
        })
        .collect()
}

/// `points` are `[x, y, pressure]`. Pressure counts only for the fountain pen with
/// `use_pressure` (pens and fingers that report no pressure draw an even line).
pub fn stroke_outline(points: &[[f64; 3]], width: f64, tool: Tool, use_pressure: bool) -> Outline {
    if points.is_empty() || !width.is_finite() || width <= 0.0 {
        return Outline::default();
    }
    let widths = point_widths(points, width, tool, use_pressure);

    // Merge repeated points, keeping the widest width among them.
    let mut centers: Vec<Point> = Vec::with_capacity(points.len());
    let mut radii: Vec<f64> = Vec::with_capacity(points.len());
    for (p, w) in points.iter().zip(&widths) {
        let c = Point::new(p[0], p[1]);
        if !c.is_finite() {
            continue;
        }
        let r = w * 0.5;
        if let Some(last) = centers.last()
            && last.distance(c) < 1e-2
        {
            let lr = radii.last_mut().expect("radii follow centers");
            *lr = lr.max(r);
            continue;
        }
        centers.push(c);
        radii.push(r);
    }

    let polygon = match centers.len() {
        0 => Vec::new(),
        1 => circle(centers[0], radii[0]),
        _ => ribbon(&centers, &radii, tool != Tool::Highlighter),
    };
    Outline { polygon, widths }
}

/// Winds the same way as `ribbon`.
fn circle(c: Point, r: f64) -> Vec<Point> {
    let n = CAP_SEGMENTS * 2;
    (0..n)
        .map(|k| {
            let a = -2.0 * PI * k as f64 / n as f64;
            Point::new(c.x + r * a.cos(), c.y + r * a.sin())
        })
        .collect()
}

/// The left side forwards, the end, the right side backwards, the start. Every piece of it (a
/// segment, a join, an end) winds the same way, so pieces only ever add up where they overlap.
fn ribbon(centers: &[Point], radii: &[f64], round: bool) -> Vec<Point> {
    let n = centers.len();
    // Unit direction and length of each segment.
    let segments: Vec<((f64, f64), f64)> = centers
        .windows(2)
        .map(|w| {
            let (dx, dy) = (w[1].x - w[0].x, w[1].y - w[0].y);
            let len = dx.hypot(dy).max(1e-9);
            ((dx / len, dy / len), len)
        })
        .collect();
    let mut left = Vec::with_capacity(n);
    let mut right = Vec::with_capacity(n);
    let first = normal_of(segments[0].0);
    left.push(offset(centers[0], first, radii[0]));
    right.push(offset(centers[0], first, -radii[0]));
    for i in 1..n - 1 {
        let ((before, len_before), (after, len_after)) = (segments[i - 1], segments[i]);
        let (c, r) = (centers[i], radii[i]);
        let dot = before.0 * after.0 + before.1 * after.1;
        // The averaged normal leans along each segment by this much; past the middle of a
        // short one the two ends of its strip would cross and wind the other way.
        let lean = r * ((1.0 - dot) * 0.5).max(0.0).sqrt();
        if dot > JOIN_COS && lean * 2.0 <= len_before.min(len_after) {
            let (dx, dy) = (before.0 + after.0, before.1 + after.1);
            let len = dx.hypot(dy);
            let normal = normal_of((dx / len, dy / len));
            left.push(offset(c, normal, r));
            right.push(offset(c, normal, -r));
            continue;
        }
        // A round join: each segment ends square on its own normal. The outer side goes round
        // the point, the inner side through it, which adds no area of its own.
        let (from, to) = (normal_of(before), normal_of(after));
        let turn = (before.0 * after.1 - before.1 * after.0).atan2(dot);
        let (outer, inner, side) = if turn <= 0.0 {
            (&mut left, &mut right, 1.0)
        } else {
            (&mut right, &mut left, -1.0)
        };
        outer.push(offset(c, from, r * side));
        let steps = (turn.abs() * CAP_SEGMENTS as f64 / PI).ceil() as usize;
        for k in 1..steps {
            let (sin, cos) = (turn * k as f64 / steps as f64).sin_cos();
            let normal = (from.0 * cos - from.1 * sin, from.0 * sin + from.1 * cos);
            outer.push(offset(c, normal, r * side));
        }
        outer.push(offset(c, to, r * side));
        inner.extend([offset(c, from, -r * side), c, offset(c, to, -r * side)]);
    }
    let last = normal_of(segments[n - 2].0);
    left.push(offset(centers[n - 1], last, radii[n - 1]));
    right.push(offset(centers[n - 1], last, -radii[n - 1]));

    let mut poly = left;
    poly.reserve(right.len() + CAP_SEGMENTS * 2);
    if round {
        // From the left side around the tip to the right side.
        cap(&mut poly, centers[n - 1], radii[n - 1], last, 0.0);
    }
    poly.extend(right.into_iter().rev());
    if round {
        // From the right side around the tail back to the left side.
        cap(&mut poly, centers[0], radii[0], first, PI);
    }
    poly
}

fn normal_of(direction: (f64, f64)) -> (f64, f64) {
    (-direction.1, direction.0)
}

fn offset(c: Point, normal: (f64, f64), by: f64) -> Point {
    Point::new(c.x + normal.0 * by, c.y + normal.1 * by)
}

/// Half circle between the two sides, without its two end points (already in the polygon).
fn cap(poly: &mut Vec<Point>, c: Point, r: f64, normal: (f64, f64), offset: f64) {
    let start = normal.1.atan2(normal.0) - offset;
    for k in 1..CAP_SEGMENTS {
        let a = start - PI * k as f64 / CAP_SEGMENTS as f64;
        poly.push(Point::new(c.x + r * a.cos(), c.y + r * a.sin()));
    }
}
