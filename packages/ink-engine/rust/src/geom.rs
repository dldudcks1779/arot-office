//! Small plane-geometry helpers shared by every module.
//!
//! `distance_to_segment` follows `papercraft-geom` (PaperCraft, Alyx Labs, MIT OR Apache-2.0,
//! https://github.com/Alyx-Labs/PaperCraft); see NOTICE.

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

impl Point {
    pub const fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }

    pub fn is_finite(self) -> bool {
        self.x.is_finite() && self.y.is_finite()
    }

    pub fn distance(self, other: Point) -> f64 {
        (self.x - other.x).hypot(self.y - other.y)
    }

    pub fn lerp(self, other: Point, t: f64) -> Point {
        Point::new(
            self.x + (other.x - self.x) * t,
            self.y + (other.y - self.y) * t,
        )
    }
}

/// Distance from `p` to the segment `a`-`b`, and where along it (0 at `a`, 1 at `b`) the
/// nearest point lies.
pub fn distance_to_segment(p: Point, a: Point, b: Point) -> (f64, f64) {
    if !(p.is_finite() && a.is_finite() && b.is_finite()) {
        return (f64::INFINITY, 0.0);
    }
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let l2 = dx * dx + dy * dy;
    if !l2.is_finite() || l2 <= 1e-18 {
        return (p.distance(a), 0.0);
    }
    let t = (((p.x - a.x) * dx + (p.y - a.y) * dy) / l2).clamp(0.0, 1.0);
    (p.distance(Point::new(a.x + dx * t, a.y + dy * t)), t)
}

/// Shortest distance between the segments `a`-`b` and `c`-`d` (0 when they cross).
pub fn segment_distance(a: Point, b: Point, c: Point, d: Point) -> f64 {
    if segments_cross(a, b, c, d) {
        return 0.0;
    }
    distance_to_segment(a, c, d)
        .0
        .min(distance_to_segment(b, c, d).0)
        .min(distance_to_segment(c, a, b).0)
        .min(distance_to_segment(d, a, b).0)
}

fn orient(a: Point, b: Point, c: Point) -> f64 {
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}

/// True when the two segments properly cross or touch.
pub fn segments_cross(a: Point, b: Point, c: Point, d: Point) -> bool {
    let o1 = orient(a, b, c);
    let o2 = orient(a, b, d);
    let o3 = orient(c, d, a);
    let o4 = orient(c, d, b);
    ((o1 > 0.0 && o2 < 0.0) || (o1 < 0.0 && o2 > 0.0))
        && ((o3 > 0.0 && o4 < 0.0) || (o3 < 0.0 && o4 > 0.0))
}

pub fn polyline_length(pts: &[Point]) -> f64 {
    pts.windows(2).map(|w| w[0].distance(w[1])).sum()
}

/// `(min, max)` corners of the points' bounding box.
pub fn points_bbox(pts: &[Point]) -> Option<(Point, Point)> {
    let first = *pts.first()?;
    let mut min = first;
    let mut max = first;
    for p in &pts[1..] {
        min.x = min.x.min(p.x);
        min.y = min.y.min(p.y);
        max.x = max.x.max(p.x);
        max.y = max.y.max(p.y);
    }
    Some((min, max))
}

/// Nonzero winding test: true wherever the ring goes round `p`, however often. The ring is
/// closed implicitly.
pub fn ring_goes_round(p: Point, ring: &[Point]) -> bool {
    let n = ring.len();
    if n < 3 {
        return false;
    }
    let mut winding = 0i32;
    let mut a = ring[n - 1];
    for &b in ring {
        if (a.y > p.y) != (b.y > p.y) {
            let side = orient(a, b, p);
            if b.y > a.y && side > 0.0 {
                winding += 1;
            } else if b.y < a.y && side < 0.0 {
                winding -= 1;
            }
        }
        a = b;
    }
    winding != 0
}

/// Even-odd point-in-polygon test; the ring is closed implicitly.
pub fn point_in_polygon(p: Point, ring: &[Point]) -> bool {
    let n = ring.len();
    if n < 3 {
        return false;
    }
    let mut inside = false;
    let mut j = n - 1;
    for i in 0..n {
        let a = ring[i];
        let b = ring[j];
        if (a.y > p.y) != (b.y > p.y) {
            let x = a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y);
            if p.x < x {
                inside = !inside;
            }
        }
        j = i;
    }
    inside
}
