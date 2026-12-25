//! Turns a hand-drawn stroke into the clean shape it resembles: a line, an arrow, a
//! rectangle, an ellipse (or circle) or a triangle. Anything else is left alone.
//!
//! Ported from PaperCraft's `crates/paint/src/shape_recognition.rs` (Alyx Labs and the
//! PaperCraft contributors, MIT OR Apache-2.0, https://github.com/Alyx-Labs/PaperCraft);
//! see NOTICE. The thresholds and the order of the tests are the original's. Changes:
//! the result is this crate's `Shape` (no colour or width), only the five shapes above are
//! returned (other polygons give `None`), `ShapeOptions::unit_scale` maps other units onto
//! the lengths the thresholds were tuned for, and letters stay as written: the gap that still
//! counts as closed is a smaller share of the outline, and an ellipse must account for the
//! whole stroke (`leaves_the_ellipse`).

use crate::geom::{Point, distance_to_segment, points_bbox, polyline_length};
use crate::simplify::simplify_indices;
use serde::Serialize;
use std::f64::consts::PI;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Shape {
    Line {
        from: [f64; 2],
        to: [f64; 2],
    },
    /// The head is at `to`.
    Arrow {
        from: [f64; 2],
        to: [f64; 2],
    },
    /// `width` along the rotated x axis; `corners` go round from the top-left before turning.
    Rectangle {
        center: [f64; 2],
        width: f64,
        height: f64,
        angle_deg: f64,
        corners: Vec<[f64; 2]>,
    },
    /// `rx` along the rotated x axis. A circle has `rx == ry`.
    Ellipse {
        center: [f64; 2],
        rx: f64,
        ry: f64,
        angle_deg: f64,
    },
    Triangle {
        corners: Vec<[f64; 2]>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ShapeOptions {
    /// Whether a straight stroke may become a line.
    pub include_line: bool,
    /// Input units per reference unit. The thresholds expect roughly PDF points (or CSS
    /// pixels at 100%); pass 2.5 for points scaled up 2.5 times.
    pub unit_scale: f64,
}

impl Default for ShapeOptions {
    fn default() -> Self {
        Self {
            include_line: true,
            unit_scale: 1.0,
        }
    }
}

pub fn recognize_shape(points: &[Point], options: &ShapeOptions) -> Option<Shape> {
    let scale = if options.unit_scale.is_finite() && options.unit_scale > 0.0 {
        options.unit_scale
    } else {
        1.0
    };
    let reference: Vec<Point> = points
        .iter()
        .map(|p| Point::new(p.x / scale, p.y / scale))
        .collect();
    recognize_reference(&reference, options.include_line).map(|s| scale_shape(s, scale))
}

fn scale_shape(shape: Shape, s: f64) -> Shape {
    let sp = |p: [f64; 2]| [p[0] * s, p[1] * s];
    match shape {
        Shape::Line { from, to } => Shape::Line {
            from: sp(from),
            to: sp(to),
        },
        Shape::Arrow { from, to } => Shape::Arrow {
            from: sp(from),
            to: sp(to),
        },
        Shape::Rectangle {
            center,
            width,
            height,
            angle_deg,
            corners,
        } => Shape::Rectangle {
            center: sp(center),
            width: width * s,
            height: height * s,
            angle_deg,
            corners: corners.into_iter().map(sp).collect(),
        },
        Shape::Ellipse {
            center,
            rx,
            ry,
            angle_deg,
        } => Shape::Ellipse {
            center: sp(center),
            rx: rx * s,
            ry: ry * s,
            angle_deg,
        },
        Shape::Triangle { corners } => Shape::Triangle {
            corners: corners.into_iter().map(sp).collect(),
        },
    }
}

/// The straight line that best follows a stroke, from where it started to where it ended.
pub fn straight_line(points: &[Point]) -> Option<(Point, Point)> {
    let pts: Vec<Point> = points.iter().copied().filter(|p| p.is_finite()).collect();
    if pts.len() < 2 {
        return None;
    }
    let n = pts.len() as f64;
    let cx = pts.iter().map(|p| p.x).sum::<f64>() / n;
    let cy = pts.iter().map(|p| p.y).sum::<f64>() / n;
    let (mut cxx, mut cyy, mut cxy) = (0.0, 0.0, 0.0);
    for p in &pts {
        let (dx, dy) = (p.x - cx, p.y - cy);
        cxx += dx * dx;
        cyy += dy * dy;
        cxy += dx * dy;
    }
    let theta = 0.5 * (2.0 * cxy).atan2(cxx - cyy);
    let (sin, cos) = theta.sin_cos();
    let along = |p: Point| (p.x - cx) * cos + (p.y - cy) * sin;
    let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
    for &p in &pts {
        let t = along(p);
        lo = lo.min(t);
        hi = hi.max(t);
    }
    if !(hi - lo).is_finite() || hi - lo <= 1e-9 {
        return None;
    }
    let at = |t: f64| Point::new(cx + t * cos, cy + t * sin);
    let forward = along(pts[pts.len() - 1]) >= along(pts[0]);
    Some(if forward {
        (at(lo), at(hi))
    } else {
        (at(hi), at(lo))
    })
}

fn xy(p: Point) -> [f64; 2] {
    [p.x, p.y]
}

fn recognize_reference(samples: &[Point], include_line: bool) -> Option<Shape> {
    let pts = filter_finite_points(samples);
    if pts.len() < 6 {
        return None;
    }

    let (min_pt, max_pt) = points_bbox(&pts)?;
    let bbox_w = max_pt.x - min_pt.x;
    let bbox_h = max_pt.y - min_pt.y;
    let diag = bbox_w.hypot(bbox_h);
    let total_len = polyline_length(&pts);
    if !diag.is_finite() || diag < 14.0 || total_len < 28.0 {
        return None;
    }

    let (loop_pts, closure_gap) = trim_closure_tails(&pts, diag);
    let (loop_min, loop_max) = points_bbox(loop_pts)?;
    let loop_w = loop_max.x - loop_min.x;
    let loop_h = loop_max.y - loop_min.y;
    let loop_diag = loop_w.hypot(loop_h);
    let loop_len = polyline_length(loop_pts);
    // The path must wrap around its bounding diagonal and the gap between its ends must be a
    // small part of the traced perimeter, so short open strokes do not count as closed. The
    // open side of a letter such as `C` or a Korean digeut is 18% of it or more.
    let close_thresh = (loop_diag * 0.36).max(32.0).min(loop_len * 0.12);
    let is_closed = loop_diag.is_finite()
        && loop_len.is_finite()
        && loop_diag >= 14.0
        && loop_w >= 14.0
        && loop_h >= 14.0
        && loop_len >= loop_diag * 1.60
        && closure_gap <= close_thresh;

    // A mostly directional open stroke is a line, not an accidental arrow or shape.
    if !is_closed && is_directional_straight_line(&pts) {
        if include_line {
            return try_recognize_line(&pts);
        }
        return None;
    }

    if !is_closed && let Some(arrow) = try_recognize_arrow(&pts, total_len) {
        return Some(arrow);
    }

    if is_closed {
        return try_recognize_closed_shape(loop_pts, &pts, loop_diag);
    }

    if include_line {
        return try_recognize_line(&pts);
    }
    None
}

/// True when an open stroke runs one way without sharp corners, curves or doubling back
/// (small hand wobble and gentle drift are fine).
fn is_directional_straight_line(pts: &[Point]) -> bool {
    let (Some(&start), Some(&end)) = (pts.first(), pts.last()) else {
        return false;
    };
    let chord = start.distance(end);
    if !chord.is_finite() || chord <= 1e-3 {
        return false;
    }
    let total_len = polyline_length(pts);
    if !total_len.is_finite() || total_len > chord * 1.14 {
        return false;
    }

    let ux = (end.x - start.x) / chord;
    let uy = (end.y - start.y) / chord;
    let mut backward_travel = 0.0_f64;
    for win in pts.windows(2) {
        let dt = (win[1].x - win[0].x) * ux + (win[1].y - win[0].y) * uy;
        if dt < 0.0 {
            backward_travel += -dt;
        }
    }
    let mut min_proj = 0.0_f64;
    let mut max_proj = chord;
    let mut max_dev = 0.0_f64;
    for &p in pts {
        let proj = (p.x - start.x) * ux + (p.y - start.y) * uy;
        min_proj = min_proj.min(proj);
        max_proj = max_proj.max(proj);
        max_dev = max_dev.max(distance_to_segment(p, start, end).0);
    }
    let back_limit = (chord * 0.06).clamp(3.0, 18.0);
    let overshoot_limit = (chord * 0.06).max(3.0);
    if backward_travel > back_limit
        || min_proj < -overshoot_limit
        || max_proj > chord + overshoot_limit
    {
        return false;
    }

    // A tight corridor catches straight strokes with a little tremor. Keep checking: a short
    // segment at either end can still be an intended corner.
    let strict_dev = (chord * 0.065).clamp(2.5, 16.0).min(chord * 0.14);
    let tight_collinear = total_len <= chord * 1.10 && max_dev <= strict_dev;

    // Slightly crooked, gently bowed or wavy strokes without a crisp corner or a real curve.
    let soft_dev = (chord * 0.115).clamp(3.5, 28.0).min(chord * 0.16);
    if max_dev > soft_dev {
        return false;
    }
    let uniform = resample_open_polyline(pts, 32);
    if uniform.len() < 16 {
        return false;
    }
    let sum_sq: f64 = uniform
        .iter()
        .map(|&p| {
            let d = distance_to_segment(p, start, end).0;
            d * d
        })
        .sum();
    let rms_dev = (sum_sq / uniform.len() as f64).sqrt();
    let rms_limit = (chord * 0.068).clamp(2.2, 16.0).min(chord * 0.10);
    let within_soft_corridor = rms_dev.is_finite() && rms_dev <= rms_limit;

    let n = uniform.len();
    let mut max_turn_short = 0.0_f64;
    for i in 3..n.saturating_sub(3) {
        max_turn_short = max_turn_short.max(vertex_turn_angle_deg(
            uniform[i - 3],
            uniform[i],
            uniform[i + 3],
        ));
    }
    let mut max_turn_wide = 0.0_f64;
    for i in 6..n.saturating_sub(6) {
        max_turn_wide = max_turn_wide.max(vertex_turn_angle_deg(
            uniform[i - 6],
            uniform[i],
            uniform[i + 6],
        ));
    }

    let mut end_deflection = 0.0_f64;
    let (p0, p1, q0, q1) = (uniform[0], uniform[8], uniform[n - 9], uniform[n - 1]);
    let (h1x, h1y) = (p1.x - p0.x, p1.y - p0.y);
    let (h2x, h2y) = (q1.x - q0.x, q1.y - q0.y);
    let l1 = h1x.hypot(h1y);
    let l2 = h2x.hypot(h2y);
    if l1 > 1e-6 && l2 > 1e-6 {
        let dot = ((h1x * h2x + h1y * h2y) / (l1 * l2)).clamp(-1.0, 1.0);
        end_deflection = dot.acos().to_degrees();
    }

    (tight_collinear || within_soft_corridor)
        && max_turn_short < 30.0
        && max_turn_wide < 34.0
        && end_deflection < 36.0
}

/// Cuts overlapping tails off a loop drawn past its starting point, returning the loop and
/// the gap between its ends.
fn trim_closure_tails(pts: &[Point], diag: f64) -> (&[Point], f64) {
    let raw_gap = pts
        .first()
        .zip(pts.last())
        .map_or(f64::INFINITY, |(a, b)| a.distance(*b));
    if pts.len() < 8 || !diag.is_finite() || diag <= 1e-6 {
        return (pts, raw_gap);
    }

    let mut cum = Vec::with_capacity(pts.len());
    cum.push(0.0_f64);
    for w in pts.windows(2) {
        let prev = cum.last().copied().unwrap_or(0.0);
        cum.push(prev + w[0].distance(w[1]));
    }
    let total_len = cum.last().copied().unwrap_or(0.0);
    if !total_len.is_finite() || total_len <= 1e-6 {
        return (pts, raw_gap);
    }

    let step = (pts.len() / 128).max(1);
    let mut best_gap = raw_gap;
    let mut best_i = 0usize;
    let mut best_j = pts.len() - 1;
    let mut i = 0usize;
    while i < pts.len() {
        let ci = cum[i];
        if ci > total_len * 0.22 {
            break;
        }
        let mut j = pts.len() - 1;
        while j >= i + 5 {
            let cj = cum[j];
            if total_len - cj > total_len * 0.22 || cj - ci < total_len * 0.72 {
                break;
            }
            let d = pts[i].distance(pts[j]);
            if d < best_gap {
                best_gap = d;
                best_i = i;
                best_j = j;
            }
            if j < step {
                break;
            }
            j -= step;
        }
        i += step;
    }

    if (best_gap < raw_gap * 0.75 || (best_gap < diag * 0.08 && raw_gap > diag * 0.10))
        && best_j + 1 - best_i >= 6
    {
        return (&pts[best_i..=best_j], best_gap);
    }
    (pts, raw_gap)
}

fn filter_finite_points(samples: &[Point]) -> Vec<Point> {
    let mut out: Vec<Point> = Vec::with_capacity(samples.len());
    for &p in samples {
        if !p.is_finite() {
            continue;
        }
        if out.last().is_none_or(|prev| prev.distance(p) >= 0.75) {
            out.push(p);
        }
    }
    out
}

fn try_recognize_line(pts: &[Point]) -> Option<Shape> {
    let start = *pts.first()?;
    let end = *pts.last()?;
    if start.distance(end) < 20.0 || !is_directional_straight_line(pts) {
        return None;
    }
    Some(Shape::Line {
        from: xy(start),
        to: xy(end),
    })
}

fn try_recognize_arrow(pts: &[Point], total_len: f64) -> Option<Shape> {
    let start = pts[0];
    let mut best_tip_idx = None;
    let mut best_dist = 0.0_f64;
    for (idx, p) in pts.iter().enumerate() {
        let d = start.distance(*p);
        if d > best_dist {
            best_dist = d;
            best_tip_idx = Some(idx);
        }
    }
    let tip_idx = best_tip_idx?;
    if tip_idx < 3 || tip_idx + 2 >= pts.len() {
        return None;
    }
    let tip = pts[tip_idx];
    let shaft_len = start.distance(tip);
    if shaft_len < (total_len * 0.45).max(28.0) {
        return None;
    }

    // The shaft up to the tip must be fairly straight.
    let shaft_dev = pts[..=tip_idx]
        .iter()
        .map(|&p| distance_to_segment(p, start, tip).0)
        .fold(0.0_f64, f64::max);
    if shaft_dev > (shaft_len * 0.085).max(7.5) {
        return None;
    }

    // After the tip, the barb must run back along the shaft at a slant.
    let tail = &pts[tip_idx..];
    let barb_len = polyline_length(tail);
    if barb_len < (shaft_len * 0.14).max(12.0) || barb_len > shaft_len * 0.88 {
        return None;
    }

    let u_shaft_x = (tip.x - start.x) / shaft_len;
    let u_shaft_y = (tip.y - start.y) / shaft_len;
    let mut max_perp = 0.0_f64;
    let mut max_back = 0.0_f64;
    for &p in tail {
        let vx = p.x - tip.x;
        let vy = p.y - tip.y;
        let forward = vx * u_shaft_x + vy * u_shaft_y;
        let perp = (vx * u_shaft_y - vy * u_shaft_x).abs();
        if forward > (shaft_len * 0.12).max(8.0) {
            return None;
        }
        max_back = max_back.max(-forward);
        max_perp = max_perp.max(perp);
    }

    // A real barb flares sideways while stepping back from the tip.
    if max_perp < (shaft_len * 0.08).max(7.0)
        || max_back < (shaft_len * 0.09).max(8.0)
        || max_back > shaft_len * 0.58
    {
        return None;
    }

    Some(Shape::Arrow {
        from: xy(start),
        to: xy(tip),
    })
}

/// `raw_pts` is the loop, `stroke` the whole stroke with the tails cut off the loop.
fn try_recognize_closed_shape(raw_pts: &[Point], stroke: &[Point], diag: f64) -> Option<Shape> {
    let mut closed_ring = raw_pts.to_vec();
    if let (Some(&first), Some(&last)) = (closed_ring.first(), closed_ring.last())
        && first.distance(last) > 1.0
    {
        closed_ring.push(first);
    }

    let perim = polyline_length(&closed_ring);
    let area = polygon_signed_area(&closed_ring).abs();
    if perim < 32.0 || area < 220.0 {
        return None;
    }
    let compactness = (4.0 * PI * area) / (perim * perim);
    if compactness < 0.24 {
        return None;
    }

    let closed_uniform = resample_closed_ring(&closed_ring, 64);
    let drawn_uniform = resample_open_polyline(raw_pts, 64);
    if closed_uniform.len() < 16 || drawn_uniform.len() < 16 {
        return None;
    }

    let poly = extract_cyclic_corner_indices(&closed_uniform, diag)
        .and_then(|c_idxs| analyze_polygon_corners(&closed_uniform, &c_idxs, diag));
    let ellipse_fit = fit_ellipse_geometric(&drawn_uniform, diag);
    let ell_mean = ellipse_fit
        .as_ref()
        .map_or(f64::INFINITY, |fit| fit.mean_err_diag);
    let ell_rms = ellipse_fit
        .as_ref()
        .map_or(f64::INFINITY, |fit| fit.rms_err_diag);

    if let Some(ref poly) = poly {
        let k = poly.corners.len();

        // Three corners: a triangle.
        if k == 3
            && poly.poly_err_diag <= 0.048
            && poly.sharp_count_45 >= 2
            && poly.median_short_turn >= 55.0
        {
            return Some(triangle(&poly.corners));
        }

        // Four corners near right angles: a rectangle. Other quadrilaterals stay as drawn.
        if k == 4
            && poly.poly_err_diag <= 0.045
            && poly.sharp_count_45 >= 3
            && poly.median_short_turn >= 52.0
            && (poly.poly_err_diag < ell_mean * 0.85
                || ell_rms > 0.028
                || (poly.min_short_turn >= 48.0 && poly.mean_edge_turn <= 8.0))
        {
            return try_build_oriented_rectangle(&poly.corners);
        }

        // Concave polygons (stars, chevrons) and crisp pentagons or hexagons are none of
        // the five shapes: leave them as drawn rather than calling them ellipses.
        if poly.is_concave
            && (4..=10).contains(&k)
            && poly.poly_err_diag <= 0.045
            && poly.sharp_count_45 >= k.saturating_sub(1)
            && poly.poly_err_diag < ell_mean * 0.65
        {
            return None;
        }
        if (5..=6).contains(&k)
            && poly.poly_err_diag <= 0.028
            && poly.min_short_turn >= 40.0
            && poly.median_short_turn >= 48.0
            && poly.mean_edge_turn <= 10.0
            && poly.poly_err_diag < ell_mean * 0.55
        {
            return None;
        }
    }

    // A smooth ellipse or circle.
    if let Some(ref fit) = ellipse_fit
        && fit.angular_coverage >= 0.75
        && fit.rms_err_diag <= 0.068
        && fit.p90_err_diag <= 0.105
        && fit.rms_err_minor <= 0.24
        && !leaves_the_ellipse(stroke, fit)
    {
        return Some(build_ellipse_shape(fit));
    }

    None
}

/// True when part of the stroke has no place on the ellipse: the stem of an `a` or a `b`, the
/// tail of a `6` or a `9`, the bar of a `G`, the corners of a `D`. A loop drawn past its start
/// or closed with a small hook still follows it.
fn leaves_the_ellipse(stroke: &[Point], fit: &EllipseFit) -> bool {
    /// How far (share of the ellipse's diagonal) the stroke may stray, all by itself.
    const MAX_STRAY: f64 = 0.15;
    /// How much of the stroke may run across the ellipse's direction, all by itself.
    const MAX_ACROSS: f64 = 0.15;
    /// The resting pen that asks for the shape wanders this much; it draws nothing.
    const REST: f64 = 4.0;

    let Some(&end) = stroke.last() else {
        return false;
    };
    let drawn = stroke.iter().rposition(|p| p.distance(end) > REST);
    let mut path = stroke[..drawn.map_or(0, |i| i + 1)].to_vec();
    path.push(end);
    let even = resample_open_polyline(&path, 72);
    let theta = fit.angle_deg.to_radians();
    let (sin, cos) = theta.sin_cos();

    let mut stray = 0.0_f64;
    let mut across = 0usize;
    for (i, &p) in even.iter().enumerate() {
        let d = ellipse_signed_distance(p, fit.cx, fit.cy, fit.rx, fit.ry, theta);
        stray = stray.max(d.abs());
        if i < 3 || i + 3 >= even.len() {
            continue;
        }
        // The ellipse's normal at `p`, in its own axes, against the stroke's direction there.
        let (dx, dy) = (p.x - fit.cx, p.y - fit.cy);
        let nu = (dx * cos + dy * sin) / (fit.rx * fit.rx);
        let nv = (-dx * sin + dy * cos) / (fit.ry * fit.ry);
        let (vx, vy) = (even[i + 3].x - even[i - 3].x, even[i + 3].y - even[i - 3].y);
        let (vu, vv) = (vx * cos + vy * sin, -vx * sin + vy * cos);
        let lengths = nu.hypot(nv) * vu.hypot(vv);
        // more than 25 degrees off
        if lengths > 1e-12 && (nu * vu + nv * vv).abs() > lengths * 0.42 {
            across += 1;
        }
    }
    let diag = 2.0 * fit.rx.hypot(fit.ry);
    let across = across as f64 / even.len().max(1) as f64;
    stray / diag / MAX_STRAY + across / MAX_ACROSS > 1.0
}

fn resample_open_polyline(pts: &[Point], count: usize) -> Vec<Point> {
    if pts.len() < 2 || count < 2 {
        return Vec::new();
    }
    let mut cum = Vec::with_capacity(pts.len());
    cum.push(0.0_f64);
    for win in pts.windows(2) {
        let prev = cum.last().copied().unwrap_or(0.0);
        cum.push(prev + win[0].distance(win[1]));
    }
    let total = cum.last().copied().unwrap_or(0.0);
    if !total.is_finite() || total <= 1e-6 {
        return Vec::new();
    }

    let mut out = Vec::with_capacity(count);
    let mut seg = 0usize;
    let denom = (count - 1) as f64;
    for i in 0..count {
        let target = total * (i as f64 / denom);
        while seg + 2 < pts.len() && cum[seg + 1] < target {
            seg += 1;
        }
        let d0 = cum[seg];
        let d1 = cum.get(seg + 1).copied().unwrap_or(d0);
        let span = (d1 - d0).max(1e-9);
        let t = ((target - d0) / span).clamp(0.0, 1.0);
        let a = pts[seg];
        let b = pts.get(seg + 1).copied().unwrap_or(a);
        out.push(a.lerp(b, t));
    }
    out
}

fn polygon_signed_area(closed_ring: &[Point]) -> f64 {
    let mut sum = 0.0_f64;
    for win in closed_ring.windows(2) {
        sum += win[0].x * win[1].y - win[1].x * win[0].y;
    }
    sum * 0.5
}

fn resample_closed_ring(closed_ring: &[Point], count: usize) -> Vec<Point> {
    if closed_ring.len() < 3 || count < 8 {
        return Vec::new();
    }
    let mut cum = Vec::with_capacity(closed_ring.len());
    cum.push(0.0_f64);
    for win in closed_ring.windows(2) {
        let prev = *cum.last().unwrap_or(&0.0);
        cum.push(prev + win[0].distance(win[1]));
    }
    let total = *cum.last().unwrap_or(&0.0);
    if total <= 1e-6 {
        return Vec::new();
    }

    let mut out = Vec::with_capacity(count);
    let mut seg = 0usize;
    for i in 0..count {
        let target = total * (i as f64 / count as f64);
        while seg + 1 < closed_ring.len() && cum[seg + 1] < target {
            seg += 1;
        }
        let d0 = cum[seg];
        let d1 = cum.get(seg + 1).copied().unwrap_or(d0);
        let span = (d1 - d0).max(1e-9);
        let t = ((target - d0) / span).clamp(0.0, 1.0);
        let a = closed_ring[seg];
        let b = closed_ring.get(seg + 1).copied().unwrap_or(a);
        out.push(a.lerp(b, t));
    }
    out
}

struct PolygonAnalysis {
    corners: Vec<Point>,
    poly_err_diag: f64,
    min_short_turn: f64,
    median_short_turn: f64,
    sharp_count_45: usize,
    mean_edge_turn: f64,
    is_concave: bool,
}

fn extract_cyclic_corner_indices(uniform: &[Point], diag: f64) -> Option<Vec<usize>> {
    if uniform.len() < 8 || !diag.is_finite() || diag <= 1e-6 {
        return None;
    }
    let n = uniform.len();
    let cx = uniform.iter().map(|p| p.x).sum::<f64>() / n as f64;
    let cy = uniform.iter().map(|p| p.y).sum::<f64>() / n as f64;
    let center = Point::new(cx, cy);

    // Start at the point farthest from the centroid so the seam lands on a real corner.
    let mut start_idx = 0usize;
    let mut best_d = -1.0_f64;
    for (idx, p) in uniform.iter().enumerate() {
        let d = p.distance(center);
        if d > best_d {
            best_d = d;
            start_idx = idx;
        }
    }

    let mut rotated = Vec::with_capacity(n + 1);
    rotated.extend_from_slice(&uniform[start_idx..]);
    rotated.extend_from_slice(&uniform[..start_idx]);
    rotated.push(rotated[0]);

    let eps = (diag * 0.045).clamp(2.0, 28.0);
    let indices = simplify_indices(&rotated, eps);
    let mut c_idxs: Vec<usize> = indices
        .into_iter()
        .filter(|&i| i < n)
        .map(|i| (start_idx + i) % n)
        .collect();
    if c_idxs.len() >= 2
        && let (Some(&first), Some(&last)) = (c_idxs.first(), c_idxs.last())
        && uniform[first].distance(uniform[last]) < 1.0
    {
        c_idxs.pop();
    }

    // Merge tiny edges and drop nearly straight seam or noise corners.
    let min_edge = (diag * 0.08).max(5.0);
    let mut changed = true;
    while changed && c_idxs.len() >= 3 {
        changed = false;
        let mut i = 0usize;
        while i < c_idxs.len() && c_idxs.len() >= 3 {
            let m = c_idxs.len();
            let prev = uniform[c_idxs[(i + m - 1) % m]];
            let curr = uniform[c_idxs[i]];
            let next = uniform[c_idxs[(i + 1) % m]];
            if curr.distance(next) < min_edge {
                c_idxs.remove((i + 1) % m);
                changed = true;
                break;
            }
            let turn = vertex_turn_angle_deg(prev, curr, next);
            if turn < 22.0 {
                c_idxs.remove(i);
                changed = true;
                break;
            }
            if turn < 32.0 && m >= 4 {
                let current_pts: Vec<Point> = c_idxs.iter().map(|&idx| uniform[idx]).collect();
                let current_err = mean_polygon_edge_error(uniform, &current_pts) / diag;
                let trial_pts: Vec<Point> = c_idxs
                    .iter()
                    .enumerate()
                    .filter(|&(k, _)| k != i)
                    .map(|(_, &idx)| uniform[idx])
                    .collect();
                let trial_err = mean_polygon_edge_error(uniform, &trial_pts) / diag;
                if trial_err - current_err <= 0.010 && trial_err <= 0.042 {
                    c_idxs.remove(i);
                    changed = true;
                    break;
                }
            }
            i += 1;
        }
    }

    (c_idxs.len() >= 3).then_some(c_idxs)
}

fn analyze_polygon_corners(
    uniform: &[Point],
    c_idxs: &[usize],
    diag: f64,
) -> Option<PolygonAnalysis> {
    let n = uniform.len();
    let m = c_idxs.len();
    if n < 16 || m < 3 || !diag.is_finite() || diag <= 1e-6 {
        return None;
    }

    let corners: Vec<Point> = c_idxs
        .iter()
        .filter_map(|&i| uniform.get(i).copied())
        .collect();
    if corners.len() < 3 {
        return None;
    }
    let poly_err_diag = mean_polygon_edge_error(uniform, &corners) / diag;

    let span = 3usize;
    let mut short_turns = Vec::with_capacity(m);
    let mut is_corner_window = vec![false; n];
    for &idx in c_idxs {
        let mut best_turn = 0.0_f64;
        for off in -1_isize..=1_isize {
            let center = (idx as isize + off).rem_euclid(n as isize) as usize;
            let back = (center as isize - span as isize).rem_euclid(n as isize) as usize;
            let fwd = (center as isize + span as isize).rem_euclid(n as isize) as usize;
            best_turn = best_turn.max(vertex_turn_angle_deg(
                uniform[back],
                uniform[center],
                uniform[fwd],
            ));
        }
        short_turns.push(best_turn);
        for off in -(span as isize)..=(span as isize) {
            let mark = (idx as isize + off).rem_euclid(n as isize) as usize;
            is_corner_window[mark] = true;
        }
    }

    let mut edge_sum = 0.0_f64;
    let mut edge_count = 0usize;
    for i in 0..n {
        if is_corner_window[i] {
            continue;
        }
        let back = (i + n - span) % n;
        let fwd = (i + span) % n;
        edge_sum += vertex_turn_angle_deg(uniform[back], uniform[i], uniform[fwd]);
        edge_count += 1;
    }
    let mean_edge_turn = if edge_count > 0 {
        edge_sum / edge_count as f64
    } else {
        0.0
    };

    let thresh = (diag * 0.04).powi(2);
    let mut pos_sig = 0usize;
    let mut neg_sig = 0usize;
    let c = corners.len();
    for k in 0..c {
        let a = corners[(k + c - 1) % c];
        let b = corners[k];
        let d = corners[(k + 1) % c];
        let cross = (b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x);
        if cross > thresh {
            pos_sig += 1;
        } else if cross < -thresh {
            neg_sig += 1;
        }
    }
    let is_concave = pos_sig >= 1 && neg_sig >= 1;

    let sharp_count_45 = short_turns.iter().filter(|&&t| t >= 45.0).count();
    short_turns.sort_by(f64::total_cmp);
    let min_short_turn = short_turns.first().copied().unwrap_or(0.0);
    let median_short_turn = short_turns
        .get(short_turns.len() / 2)
        .copied()
        .unwrap_or(0.0);

    Some(PolygonAnalysis {
        corners,
        poly_err_diag,
        min_short_turn,
        median_short_turn,
        sharp_count_45,
        mean_edge_turn,
        is_concave,
    })
}

fn vertex_turn_angle_deg(prev: Point, curr: Point, next: Point) -> f64 {
    let (ax, ay) = (curr.x - prev.x, curr.y - prev.y);
    let (bx, by) = (next.x - curr.x, next.y - curr.y);
    let la = ax.hypot(ay);
    let lb = bx.hypot(by);
    if la <= 1e-6 || lb <= 1e-6 {
        return 0.0;
    }
    ((ax * bx + ay * by) / (la * lb))
        .clamp(-1.0, 1.0)
        .acos()
        .to_degrees()
}

fn interior_angle_deg(prev: Point, curr: Point, next: Point) -> f64 {
    let (ax, ay) = (prev.x - curr.x, prev.y - curr.y);
    let (bx, by) = (next.x - curr.x, next.y - curr.y);
    let la = ax.hypot(ay);
    let lb = bx.hypot(by);
    if la <= 1e-6 || lb <= 1e-6 {
        return 0.0;
    }
    ((ax * bx + ay * by) / (la * lb))
        .clamp(-1.0, 1.0)
        .acos()
        .to_degrees()
}

fn mean_polygon_edge_error(samples: &[Point], corners: &[Point]) -> f64 {
    let n = corners.len();
    if n < 3 || samples.is_empty() {
        return f64::INFINITY;
    }
    let mut sum = 0.0_f64;
    for &p in samples {
        let mut best = f64::INFINITY;
        for i in 0..n {
            best = best.min(distance_to_segment(p, corners[i], corners[(i + 1) % n]).0);
        }
        sum += best;
    }
    sum / samples.len() as f64
}

/// An upright triangle (flat base, apex near the middle) snaps to its bounding box; any other
/// keeps the drawn corners.
fn triangle(corners: &[Point]) -> Shape {
    if let Some((min_p, max_p)) = points_bbox(corners) {
        let w = (max_p.x - min_p.x).max(1.0);
        let h = (max_p.y - min_p.y).max(1.0);
        let mut sorted = corners.to_vec();
        sorted.sort_by(|a, b| a.y.total_cmp(&b.y));
        let (top, b1, b2) = (sorted[0], sorted[1], sorted[2]);
        let bottom_flat = (b1.y - b2.y).abs() <= h * 0.14;
        let top_centered = (top.x - (min_p.x + max_p.x) * 0.5).abs() <= w * 0.16;
        let base_wide = (b1.x - b2.x).abs() >= w * 0.75;
        if bottom_flat && top_centered && base_wide {
            return Shape::Triangle {
                corners: vec![
                    [(min_p.x + max_p.x) * 0.5, min_p.y],
                    [max_p.x, max_p.y],
                    [min_p.x, max_p.y],
                ],
            };
        }
    }
    Shape::Triangle {
        corners: corners.iter().map(|&p| xy(p)).collect(),
    }
}

fn try_build_oriented_rectangle(corners: &[Point]) -> Option<Shape> {
    if corners.len() != 4 {
        return None;
    }
    for i in 0..4 {
        let ang = interior_angle_deg(corners[(i + 3) % 4], corners[i], corners[(i + 1) % 4]);
        if !(60.0..=120.0).contains(&ang) {
            return None;
        }
    }

    // Orientation of the first edge folded into -45..45 degrees, snapped to 0 near level.
    let e0x = corners[1].x - corners[0].x;
    let e0y = corners[1].y - corners[0].y;
    let mut raw_deg = e0y.atan2(e0x).to_degrees();
    while raw_deg > 45.0 {
        raw_deg -= 90.0;
    }
    while raw_deg < -45.0 {
        raw_deg += 90.0;
    }
    let angle_deg = if raw_deg.abs() <= 9.0 { 0.0 } else { raw_deg };

    let cx = corners.iter().map(|p| p.x).sum::<f64>() * 0.25;
    let cy = corners.iter().map(|p| p.y).sum::<f64>() * 0.25;
    let (sin, cos) = angle_deg.to_radians().sin_cos();

    let (mut min_u, mut max_u) = (f64::INFINITY, f64::NEG_INFINITY);
    let (mut min_v, mut max_v) = (f64::INFINITY, f64::NEG_INFINITY);
    for p in corners {
        let (dx, dy) = (p.x - cx, p.y - cy);
        let u = dx * cos + dy * sin;
        let v = -dx * sin + dy * cos;
        min_u = min_u.min(u);
        max_u = max_u.max(u);
        min_v = min_v.min(v);
        max_v = max_v.max(v);
    }
    let half_w = (max_u - min_u) * 0.5;
    let half_h = (max_v - min_v) * 0.5;
    if half_w < 6.0 || half_h < 6.0 {
        return None;
    }
    let shift_u = (min_u + max_u) * 0.5;
    let shift_v = (min_v + max_v) * 0.5;
    let fx = cx + shift_u * cos - shift_v * sin;
    let fy = cy + shift_u * sin + shift_v * cos;
    let at = |u: f64, v: f64| [fx + u * cos - v * sin, fy + u * sin + v * cos];

    Some(Shape::Rectangle {
        center: [fx, fy],
        width: half_w * 2.0,
        height: half_h * 2.0,
        angle_deg,
        corners: vec![
            at(-half_w, -half_h),
            at(half_w, -half_h),
            at(half_w, half_h),
            at(-half_w, half_h),
        ],
    })
}

fn build_ellipse_shape(fit: &EllipseFit) -> Shape {
    let ratio = fit.rx.max(fit.ry) / fit.rx.min(fit.ry).max(1e-6);
    if ratio <= 1.18 {
        let r = (fit.rx + fit.ry) * 0.5;
        return Shape::Ellipse {
            center: [fit.cx, fit.cy],
            rx: r,
            ry: r,
            angle_deg: 0.0,
        };
    }
    let snapped_angle = snap_right_angle(fit.angle_deg);
    if (snapped_angle.abs() - 90.0).abs() <= 1e-6 {
        Shape::Ellipse {
            center: [fit.cx, fit.cy],
            rx: fit.ry,
            ry: fit.rx,
            angle_deg: 0.0,
        }
    } else {
        Shape::Ellipse {
            center: [fit.cx, fit.cy],
            rx: fit.rx,
            ry: fit.ry,
            angle_deg: snapped_angle,
        }
    }
}

struct EllipseFit {
    cx: f64,
    cy: f64,
    rx: f64,
    ry: f64,
    angle_deg: f64,
    mean_err_diag: f64,
    rms_err_diag: f64,
    p90_err_diag: f64,
    rms_err_minor: f64,
    angular_coverage: f64,
}

fn ellipse_signed_distance(p: Point, cx: f64, cy: f64, rx: f64, ry: f64, theta: f64) -> f64 {
    let (sin, cos) = theta.sin_cos();
    let (dx, dy) = (p.x - cx, p.y - cy);
    let u = dx * cos + dy * sin;
    let v = -dx * sin + dy * cos;
    let ux = u / rx.max(1e-6);
    let vy = v / ry.max(1e-6);
    let rho = ux.hypot(vy);
    let grad = (ux / rx.max(1e-6)).hypot(vy / ry.max(1e-6));
    if rho > 1e-6 && grad > 1e-9 {
        rho * (rho - 1.0) / grad
    } else {
        -rx.min(ry)
    }
}

fn solve_5x5(a: [[f64; 5]; 5], b: [f64; 5]) -> Option<[f64; 5]> {
    let mut m = [[0.0_f64; 6]; 5];
    for r in 0..5 {
        m[r][..5].copy_from_slice(&a[r]);
        m[r][5] = b[r];
    }
    for col in 0..5 {
        let mut piv = col;
        let mut best = m[col][col].abs();
        for (r, row) in m.iter().enumerate().skip(col + 1) {
            let v = row[col].abs();
            if v > best {
                best = v;
                piv = r;
            }
        }
        if !best.is_finite() || best <= 1e-12 {
            return None;
        }
        if piv != col {
            m.swap(col, piv);
        }
        let div = m[col][col];
        for cell in &mut m[col][col..6] {
            *cell /= div;
        }
        let (top, bot) = m.split_at_mut(col);
        if let Some((piv_row, below)) = bot.split_first_mut() {
            for row in top.iter_mut().chain(below.iter_mut()) {
                let factor = row[col];
                for (dst, &src) in row[col..6].iter_mut().zip(&piv_row[col..6]) {
                    *dst -= factor * src;
                }
            }
        }
    }
    let out = [m[0][5], m[1][5], m[2][5], m[3][5], m[4][5]];
    out.iter().all(|v| v.is_finite()).then_some(out)
}

/// Robust (Huber) Levenberg–Marquardt fit of a rotated ellipse to the points.
fn fit_ellipse_geometric(pts: &[Point], diag: f64) -> Option<EllipseFit> {
    if pts.len() < 12 || !diag.is_finite() || diag <= 1.0 {
        return None;
    }
    let n = pts.len() as f64;
    let cx0 = pts.iter().map(|p| p.x).sum::<f64>() / n;
    let cy0 = pts.iter().map(|p| p.y).sum::<f64>() / n;

    let (mut cxx, mut cyy, mut cxy) = (0.0_f64, 0.0_f64, 0.0_f64);
    for p in pts {
        let (dx, dy) = (p.x - cx0, p.y - cy0);
        cxx += dx * dx;
        cyy += dy * dy;
        cxy += dx * dy;
    }
    cxx /= n;
    cyy /= n;
    cxy /= n;

    let init_theta = if cxy.abs() < 1e-9 && (cxx - cyy).abs() < 1e-9 {
        0.0
    } else {
        0.5 * (2.0 * cxy).atan2(cxx - cyy)
    };
    let (sin0, cos0) = init_theta.sin_cos();
    let (mut min_u, mut max_u) = (f64::INFINITY, f64::NEG_INFINITY);
    let (mut min_v, mut max_v) = (f64::INFINITY, f64::NEG_INFINITY);
    for p in pts {
        let (dx, dy) = (p.x - cx0, p.y - cy0);
        let u = dx * cos0 + dy * sin0;
        let v = -dx * sin0 + dy * cos0;
        min_u = min_u.min(u);
        max_u = max_u.max(u);
        min_v = min_v.min(v);
        max_v = max_v.max(v);
    }
    let mu = 0.5 * (min_u + max_u);
    let mv = 0.5 * (min_v + max_v);
    let mut params = [
        cx0 + mu * cos0 - mv * sin0,
        cy0 + mu * sin0 + mv * cos0,
        ((max_u - min_u) * 0.5).max(4.0),
        ((max_v - min_v) * 0.5).max(4.0),
        init_theta,
    ];

    let huber_delta = (diag * 0.05).max(3.0);
    let huber_loss = |pr: [f64; 5]| -> f64 {
        let mut tot = 0.0_f64;
        for &p in pts {
            let r = ellipse_signed_distance(p, pr[0], pr[1], pr[2], pr[3], pr[4]).abs();
            tot += if r <= huber_delta {
                0.5 * r * r
            } else {
                huber_delta * (r - 0.5 * huber_delta)
            };
        }
        tot
    };

    let coord_eps = (diag * 1e-4).max(1e-3);
    let eps_step = [coord_eps, coord_eps, coord_eps, coord_eps, 1e-4];
    let mut cur_loss = huber_loss(params);
    if !cur_loss.is_finite() {
        return None;
    }
    let mut lam = 1e-2_f64;
    let center0 = Point::new(cx0, cy0);

    for _ in 0..16 {
        let mut h = [[0.0_f64; 5]; 5];
        let mut g = [0.0_f64; 5];
        for &p in pts {
            let r =
                ellipse_signed_distance(p, params[0], params[1], params[2], params[3], params[4]);
            let abs_r = r.abs();
            let w = if abs_r <= huber_delta {
                1.0
            } else {
                huber_delta / abs_r.max(1e-9)
            };
            let mut jac = [0.0_f64; 5];
            for k in 0..5 {
                let mut p1 = params;
                let mut p2 = params;
                p1[k] += eps_step[k];
                p2[k] -= eps_step[k];
                let d1 = ellipse_signed_distance(p, p1[0], p1[1], p1[2], p1[3], p1[4]);
                let d2 = ellipse_signed_distance(p, p2[0], p2[1], p2[2], p2[3], p2[4]);
                jac[k] = (d1 - d2) / (2.0 * eps_step[k]);
            }
            for i in 0..5 {
                g[i] += w * jac[i] * r;
                for j in 0..5 {
                    h[i][j] += w * jac[i] * jac[j];
                }
            }
        }
        for (i, row) in h.iter_mut().enumerate() {
            row[i] += lam * (row[i] + 1e-3);
        }
        let Some(step) = solve_5x5(h, [-g[0], -g[1], -g[2], -g[3], -g[4]]) else {
            lam = (lam * 4.0).min(1e6);
            continue;
        };
        let cand = [
            params[0] + step[0],
            params[1] + step[1],
            params[2] + step[2],
            params[3] + step[3],
            params[4] + step[4],
        ];
        if !cand.iter().all(|v| v.is_finite())
            || cand[2] < 4.0
            || cand[3] < 4.0
            || cand[2] > diag * 1.5
            || cand[3] > diag * 1.5
            || Point::new(cand[0], cand[1]).distance(center0) > diag
        {
            lam = (lam * 4.0).min(1e6);
            continue;
        }
        let cand_loss = huber_loss(cand);
        if cand_loss.is_finite() && cand_loss < cur_loss {
            let improved = cur_loss - cand_loss;
            params = cand;
            cur_loss = cand_loss;
            lam = (lam * 0.3).max(1e-6);
            if improved < 1e-6 {
                break;
            }
        } else {
            lam = (lam * 4.0).min(1e6);
        }
    }

    let [cx, cy, mut rx, mut ry, mut theta] = params;
    if !(cx.is_finite() && cy.is_finite() && rx.is_finite() && ry.is_finite() && theta.is_finite())
    {
        return None;
    }
    if ry > rx {
        std::mem::swap(&mut rx, &mut ry);
        theta += PI * 0.5;
    }
    let mut angle_deg = theta.to_degrees().rem_euclid(180.0);
    if angle_deg > 90.0 {
        angle_deg -= 180.0;
    }
    if angle_deg <= -90.0 {
        angle_deg += 180.0;
    }

    let mut dists = Vec::with_capacity(pts.len());
    let mut sum_abs = 0.0_f64;
    let mut sum_sq = 0.0_f64;
    let mut sector_mask = 0_u16;
    for &p in pts {
        let d = ellipse_signed_distance(p, cx, cy, rx, ry, theta).abs();
        dists.push(d);
        sum_abs += d;
        sum_sq += d * d;
        let ang = (p.y - cy).atan2(p.x - cx);
        let sector = (((ang + PI) / std::f64::consts::TAU) * 16.0)
            .floor()
            .clamp(0.0, 15.0) as u32;
        sector_mask |= 1_u16 << sector;
    }
    dists.sort_by(f64::total_cmp);
    let p90 = dists[(dists.len().saturating_sub(1) * 9) / 10];
    let rms = (sum_sq / n).sqrt();

    Some(EllipseFit {
        cx,
        cy,
        rx,
        ry,
        angle_deg,
        mean_err_diag: (sum_abs / n) / diag,
        rms_err_diag: rms / diag,
        p90_err_diag: p90 / diag,
        rms_err_minor: rms / ry.max(1.0),
        angular_coverage: f64::from(sector_mask.count_ones()) / 16.0,
    })
}

fn snap_right_angle(deg: f64) -> f64 {
    let mut a = (deg + 180.0).rem_euclid(360.0) - 180.0;
    for target in [-180.0, -90.0, 0.0, 90.0, 180.0] {
        if (a - target).abs() <= 9.0 {
            a = if (target - 180.0_f64).abs() < 1e-6 || (target + 180.0_f64).abs() < 1e-6 {
                0.0
            } else {
                target
            };
            break;
        }
    }
    a
}
