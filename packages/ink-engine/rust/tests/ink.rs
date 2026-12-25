//! Behaviour of every part of the ink engine, through its public Rust API.

use ink_engine::erase::{InkPath, Target, erase_parts, hit_targets};
use ink_engine::geom::{Point, distance_to_segment};
use ink_engine::group::{GroupOptions, GroupStroke, plan_groups};
use ink_engine::lasso::lasso_select;
use ink_engine::outline::{Tool, stroke_outline};
use ink_engine::shape::{Shape, ShapeOptions, recognize_shape, straight_line};
use ink_engine::simplify::{simplify_indices, simplify_stroke};
use ink_engine::smooth::{SmoothedPoint, Smoother, Strength, smooth_stroke};

fn p(x: f64, y: f64) -> Point {
    Point::new(x, y)
}

/// A wobbly horizontal line sampled at 120 Hz: `[x, y, t_ms, pressure]`.
fn wobbly_line(n: usize) -> Vec<[f64; 4]> {
    (0..n)
        .map(|i| {
            let x = i as f64 * 3.0;
            let wobble = if i % 2 == 0 { 1.5 } else { -1.5 };
            [x, 100.0 + wobble, i as f64 * 8.0, 0.5]
        })
        .collect()
}

fn roughness(ys: &[f64]) -> f64 {
    ys.windows(3)
        .map(|w| (w[0] - 2.0 * w[1] + w[2]).abs())
        .sum::<f64>()
        / ys.len() as f64
}

// ---------- smoothing ----------

#[test]
fn smoothing_reduces_wobble_and_reaches_the_pen_up_point() {
    let raw = wobbly_line(60);
    let out = smooth_stroke(&raw, Strength::Medium, 1.0);
    assert!(out.len() >= raw.len() / 2);
    let raw_ys: Vec<f64> = raw.iter().map(|s| s[1]).collect();
    let out_ys: Vec<f64> = out.iter().map(|s| s.y).collect();
    assert!(roughness(&out_ys) < roughness(&raw_ys) * 0.5);
    let last = out.last().unwrap();
    let end = raw.last().unwrap();
    assert!((last.x - end[0]).abs() < 2.0 && (last.y - end[1]).abs() < 2.5);
    assert!(
        out.iter()
            .all(|s| s.x.is_finite() && s.y.is_finite() && s.pressure.is_finite())
    );
}

#[test]
fn stronger_smoothing_is_smoother() {
    let raw = wobbly_line(60);
    let ys = |s: Strength| -> f64 {
        let out = smooth_stroke(&raw, s, 1.0);
        roughness(&out.iter().map(|q| q.y).collect::<Vec<_>>())
    };
    assert!(ys(Strength::High) <= ys(Strength::Low));
}

#[test]
fn prediction_closes_the_gap_to_the_pen() {
    // 600 px/s at 120 Hz: the smoothed line trails the pen, the prediction catches up
    let mut s = Smoother::new(Strength::Medium, 1.0);
    s.begin(0.0, 0.0, 0.0, 0.5);
    let mut last = 0.0;
    for i in 1..60 {
        if let Some(q) = s.extend(i as f64 * 5.0, 0.0, i as f64 * 8.33, 0.5).last() {
            last = q.x;
        }
    }
    let predicted = s.predict().last().unwrap().x;
    assert!(295.0 - last < 20.0, "{last}");
    assert!(295.0 - predicted < 1.0, "{predicted}");
}

#[test]
fn smoother_survives_pauses_duplicates_and_time_going_back() {
    let mut s = Smoother::new(Strength::Medium, 1.0);
    let mut all = s.begin(0.0, 0.0, 0.0, 0.5);
    all.extend(s.extend(5.0, 0.0, 8.0, 0.5));
    all.extend(s.extend(5.0, 0.0, 8.0, 0.5)); // duplicate
    all.extend(s.extend(10.0, 0.0, 4.0, 0.5)); // time went back
    all.extend(s.extend(15.0, 0.0, 900.0, 0.5)); // long pause
    let predicted = s.predict();
    assert!(!predicted.is_empty());
    let end = s.finish(20.0, 0.0, 910.0, 0.5);
    all.truncate(all.len() - end.replaced);
    all.extend(end.points);
    assert!(all.len() >= 4);
    assert!(all.windows(2).all(|w| w[1].t >= w[0].t));
    assert!((all.last().unwrap().x - 20.0).abs() < 1e-9);
    // nothing is left to end
    assert_eq!(s.finish(20.0, 0.0, 920.0, 0.5).points, vec![]);
    // a fresh stroke after finishing
    let again = s.begin(50.0, 50.0, 1000.0, 0.3);
    assert_eq!(again.len(), 1);
    assert!((again[0].x - 50.0).abs() < 1e-9);
}

/// How the hand moves near the end of a stroke.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Ending {
    /// Lifts at full speed.
    Flick,
    /// Slows down over the last 80 ms, then lifts.
    Slowing,
    /// Slows down, stops for 60 ms, then lifts.
    Resting,
}

/// A path written at `speed` (px/s), sampled at `hz`: `[x, y, t_ms, pressure]`. The last sample
/// lies at the end of the path.
fn hand(path: &[Point], speed: f64, hz: f64, ending: Ending) -> Vec<[f64; 4]> {
    let total: f64 = path.windows(2).map(|w| w[0].distance(w[1])).sum();
    let at = |mut s: f64| {
        for w in path.windows(2) {
            let l = w[0].distance(w[1]);
            if s <= l && l > 0.0 {
                return w[0].lerp(w[1], s / l);
            }
            s -= l;
        }
        *path.last().unwrap()
    };
    let brake = (speed * 0.042).min(total * 0.6);
    let (mut s, mut ticks) = (0.0, 0usize);
    let mut out = Vec::new();
    let mut push = |q: Point, ticks: usize| out.push([q.x, q.y, ticks as f64 / 9.6, 0.5]);
    while s < total {
        if ticks.is_multiple_of((9600.0 / hz) as usize) {
            push(at(s), ticks);
        }
        let slow = ending != Ending::Flick && total - s < brake;
        let share = if slow { (total - s) / brake } else { 1.0 };
        s += speed * (0.0025 + 0.9975 * share).sqrt() / 9600.0;
        ticks += 1;
    }
    push(at(total), ticks);
    if ending == Ending::Resting {
        push(at(total), ticks + 288);
        push(at(total), ticks + 576);
    }
    out
}

/// Lines, arcs and letters without a corner close to their end, with the radius of their
/// tightest curve.
fn strokes_by_hand() -> Vec<(String, f64, Vec<Point>)> {
    let arc = |cx: f64, cy: f64, rx: f64, ry: f64, from: f64, to: f64| -> Vec<Point> {
        (0..=200)
            .map(|i| {
                let a = (from + (to - from) * i as f64 / 200.0).to_radians();
                p(cx + rx * a.cos(), cy + ry * a.sin())
            })
            .collect()
    };
    let mut out = Vec::new();
    for l in [10.0, 30.0, 100.0] {
        out.push((
            format!("line {l}"),
            f64::INFINITY,
            vec![p(0.0, 0.0), p(l, l * 0.3)],
        ));
    }
    for r in [4.0, 7.0, 14.0, 25.0, 60.0] {
        for turn in [90.0, 180.0, 300.0] {
            out.push((format!("arc {r} {turn}"), r, arc(0.0, 0.0, r, r, 0.0, turn)));
        }
    }
    for s in [12.0, 20.0, 40.0] {
        let mut letter = |name: &str, tightest: f64, pieces: Vec<Vec<Point>>| {
            let path = pieces
                .concat()
                .iter()
                .map(|q| p(q.x * s, q.y * s))
                .collect();
            out.push((format!("{name} {s}"), tightest * s, path));
        };
        letter("c", 0.5, vec![arc(0.5, 0.5, 0.5, 0.5, -45.0, -315.0)]);
        letter("o", 0.4, vec![arc(0.5, 0.5, 0.45, 0.5, -90.0, -460.0)]);
        letter(
            "bracket",
            0.3,
            vec![arc(0.9, 0.6, 0.5, 0.8, -120.0, -240.0)],
        );
        letter(
            "n",
            0.32,
            vec![
                vec![p(0.0, 0.0), p(0.0, 1.0), p(0.03, 0.35)],
                arc(0.35, 0.35, 0.32, 0.32, 180.0, 360.0),
                vec![p(0.67, 1.0)],
            ],
        );
        letter(
            "e",
            0.4,
            vec![
                vec![p(0.0, 0.5), p(0.9, 0.5)],
                arc(0.45, 0.5, 0.45, 0.5, 0.0, -310.0),
            ],
        );
        letter(
            "j",
            0.25,
            vec![
                vec![p(0.5, 0.0), p(0.5, 1.0)],
                arc(0.25, 1.0, 0.25, 0.25, 0.0, 150.0),
            ],
        );
    }
    out
}

#[test]
fn a_stroke_ends_where_the_pen_lifted_without_a_hook() {
    let turn = |a: Point, b: Point, c: Point| {
        let (u, v) = ((b.x - a.x, b.y - a.y), (c.x - b.x, c.y - b.y));
        (u.0 * v.1 - u.1 * v.0)
            .atan2(u.0 * v.0 + u.1 * v.1)
            .to_degrees()
            .abs()
    };
    for strength in [Strength::Low, Strength::Medium, Strength::High] {
        for ending in [Ending::Flick, Ending::Slowing, Ending::Resting] {
            for (name, tightest, path) in strokes_by_hand() {
                for speed in [40.0, 100.0, 200.0, 400.0, 600.0, 1000.0, 1600.0, 2500.0] {
                    // a hand goes round no faster than this
                    if speed > 60.0 * tightest {
                        continue;
                    }
                    for hz in [60.0, 120.0, 240.0] {
                        let case = format!("{strength:?} {ending:?} {name} {speed} px/s {hz} Hz");
                        let raw = hand(&path, speed, hz, ending);
                        let out = smooth_stroke(&raw, strength, 1.0);
                        let up = p(raw.last().unwrap()[0], raw.last().unwrap()[1]);
                        let end = out.last().unwrap();
                        assert!(p(end.x, end.y).distance(up) < 1e-6, "{case}");
                        assert!(out.windows(2).all(|w| w[1].t >= w[0].t), "{case}");
                        // the line as it is saved: no sharp turn in its last 4 px
                        let pts: Vec<[f64; 3]> = out.iter().map(|q| [q.x, q.y, 0.5]).collect();
                        let saved: Vec<Point> =
                            simplify_stroke(&pts, 2.0, Tool::Ballpoint, true, 0.12)
                                .into_iter()
                                .map(|i| p(out[i].x, out[i].y))
                                .collect();
                        let mut back = 0.0;
                        for w in saved.windows(3).rev() {
                            back += w[1].distance(w[2]);
                            if back > 4.0 {
                                break;
                            }
                            let turn = turn(w[0], w[1], w[2]);
                            assert!(turn <= 42.0, "{case}: {turn} degrees {back} px before");
                        }
                    }
                }
            }
        }
    }
}

#[test]
fn the_end_replaces_the_samples_given_out_before() {
    // the pen stops dead: the line had already swung past it
    let raw: Vec<[f64; 4]> = (0..40)
        .map(|i| [(i as f64 * 5.0).min(100.0), 0.0, i as f64 * 8.0, 0.5])
        .collect();
    let mut s = Smoother::new(Strength::Low, 1.0);
    let mut shown: Vec<SmoothedPoint> = s.begin(0.0, 0.0, 0.0, 0.5);
    for q in &raw[1..39] {
        shown.extend(s.extend(q[0], q[1], q[2], q[3]));
    }
    assert!(shown.iter().any(|q| q.x > 101.0));
    let end = s.finish(100.0, 0.0, raw[39][2], 0.5);
    assert!(end.replaced > 0 && end.replaced < shown.len());
    shown.truncate(shown.len() - end.replaced);
    shown.extend(end.points);
    assert!(shown.windows(2).all(|w| w[1].x >= w[0].x));
    assert!((shown.last().unwrap().x - 100.0).abs() < 1e-9);
    assert_eq!(shown, smooth_stroke(&raw, Strength::Low, 1.0));
}

#[test]
fn the_end_keeps_its_place_on_a_closed_loop_and_its_pressure_at_rest() {
    // round and a little over the start: the first pass of the pen-up point stays
    let ring: Vec<[f64; 4]> = (0..=88)
        .map(|i| {
            let a = i as f64 * std::f64::consts::TAU / 80.0;
            [20.0 * a.cos(), 20.0 * a.sin(), i as f64 * 8.0, 0.5]
        })
        .collect();
    let out = smooth_stroke(&ring, Strength::Medium, 1.0);
    let length: f64 = out
        .windows(2)
        .map(|w| p(w[0].x, w[0].y).distance(p(w[1].x, w[1].y)))
        .sum();
    assert!(length > 125.0, "{length}");
    // pressed down where it stops, light when it lifts
    let mut raw: Vec<[f64; 4]> = (0..=30)
        .map(|i| [i as f64 * 4.0, 0.0, i as f64 * 8.0, 0.4])
        .collect();
    raw.extend((1..=30).map(|i| [120.0, 0.0, 240.0 + i as f64 * 8.0, 0.4 + 0.02 * i as f64]));
    raw.push([120.0, 0.0, 488.0, 0.1]);
    let out = smooth_stroke(&raw, Strength::Low, 1.0);
    assert!(out.last().unwrap().pressure > 0.8);
}

#[test]
fn a_small_hook_at_the_end_stays_when_the_pen_lifts() {
    for strength in [Strength::Low, Strength::Medium, Strength::High] {
        for ending in [Ending::Flick, Ending::Slowing, Ending::Resting] {
            for (leg, hook) in [
                (8.0, 5.0),
                (15.0, 6.0),
                (15.0, 8.0),
                (40.0, 6.0),
                (40.0, 12.0),
            ] {
                for turn in [105.0f64, 120.0, 135.0, 150.0, 165.0, 175.0] {
                    for speed in [60.0, 100.0, 150.0, 250.0, 400.0] {
                        for hz in [120.0, 240.0] {
                            let case = format!(
                                "{strength:?} {ending:?} {leg}+{hook} px {turn} deg {speed} px/s {hz} Hz"
                            );
                            let (sin, cos) = turn.to_radians().sin_cos();
                            let corner = p(leg, 0.0);
                            let up = p(leg + hook * cos, hook * sin);
                            let raw = hand(&[p(0.0, 0.0), corner, up], speed, hz, ending);
                            let away = |line: &[SmoothedPoint]| {
                                line.windows(2)
                                    .map(|w| {
                                        let (a, b) = (p(w[0].x, w[0].y), p(w[1].x, w[1].y));
                                        distance_to_segment(corner, a, b).0
                                    })
                                    .fold(f64::INFINITY, f64::min)
                            };
                            let mut s = Smoother::new(strength, 1.0);
                            let mut line = s.begin(0.0, 0.0, raw[0][2], 0.5);
                            let (last, middle) = raw[1..].split_last().unwrap();
                            for q in middle {
                                line.extend(s.extend(q[0], q[1], q[2], q[3]));
                            }
                            let shown = away(&line);
                            let end = s.finish(last[0], last[1], last[2], last[3]);
                            assert!(end.replaced <= line.len(), "{case}");
                            line.truncate(line.len() - end.replaced);
                            line.extend(end.points);
                            let saved = away(&line);
                            assert!(saved <= shown + 1.0, "{case}: {shown} then {saved} px");
                            let q = line.last().unwrap();
                            assert!(p(q.x, q.y).distance(up) < 1e-6, "{case}");
                            assert!(line.windows(2).all(|w| w[1].t >= w[0].t), "{case}");
                        }
                    }
                }
            }
        }
    }
}

#[test]
fn smoother_handles_a_single_tap() {
    let mut s = Smoother::new(Strength::Low, 1.0);
    let mut all = s.begin(3.0, 4.0, 0.0, 0.7);
    all.extend(s.finish(3.0, 4.0, 0.0, 0.7).points);
    assert!(!all.is_empty());
    assert!(
        all.iter()
            .all(|q| (q.x - 3.0).abs() < 1e-6 && (q.y - 4.0).abs() < 1e-6)
    );
    assert!(s.predict().is_empty());
}

// ---------- outlines ----------

#[test]
fn fountain_width_follows_pressure_and_ballpoint_does_not() {
    let pts = [[0.0, 0.0, 0.1], [20.0, 0.0, 0.5], [40.0, 0.0, 1.0]];
    let f = stroke_outline(&pts, 4.0, Tool::Fountain, true);
    assert_eq!(f.widths.len(), 3);
    assert!(f.widths[0] < f.widths[1] && f.widths[1] < f.widths[2]);
    assert!((f.widths[2] - 4.0).abs() < 1e-9);
    let b = stroke_outline(&pts, 4.0, Tool::Ballpoint, true);
    assert!(b.widths.iter().all(|w| (w - 4.0).abs() < 1e-9));
    let no_pressure = stroke_outline(&pts, 4.0, Tool::Fountain, false);
    assert!(no_pressure.widths.iter().all(|w| (w - 4.0).abs() < 1e-9));
    assert!(f.polygon.len() >= 6 && b.polygon.len() >= 6);
}

#[test]
fn round_caps_reach_past_the_ends_and_highlighter_ends_flat() {
    let pts = [[0.0, 0.0, 0.5], [40.0, 0.0, 0.5]];
    let b = stroke_outline(&pts, 4.0, Tool::Ballpoint, true);
    let min_x = b.polygon.iter().map(|q| q.x).fold(f64::INFINITY, f64::min);
    let max_x = b
        .polygon
        .iter()
        .map(|q| q.x)
        .fold(f64::NEG_INFINITY, f64::max);
    assert!((min_x + 2.0).abs() < 0.05 && (max_x - 42.0).abs() < 0.05);
    let h = stroke_outline(&pts, 10.0, Tool::Highlighter, true);
    let hmin = h.polygon.iter().map(|q| q.x).fold(f64::INFINITY, f64::min);
    let hmax = h
        .polygon
        .iter()
        .map(|q| q.x)
        .fold(f64::NEG_INFINITY, f64::max);
    assert!(hmin.abs() < 1e-9 && (hmax - 40.0).abs() < 1e-9);
    let hy = h.polygon.iter().map(|q| q.y.abs()).fold(0.0, f64::max);
    assert!((hy - 5.0).abs() < 1e-9);
}

#[test]
fn a_dot_is_a_circle_and_duplicates_keep_their_widths() {
    let dot = stroke_outline(&[[10.0, 10.0, 0.5]], 6.0, Tool::Ballpoint, true);
    assert_eq!(dot.widths, vec![6.0]);
    assert!(dot.polygon.len() >= 12);
    assert!(
        dot.polygon
            .iter()
            .all(|q| (q.distance(p(10.0, 10.0)) - 3.0).abs() < 1e-9)
    );
    let same = stroke_outline(
        &[[1.0, 1.0, 0.5], [1.0, 1.0, 0.5]],
        2.0,
        Tool::Fountain,
        false,
    );
    assert_eq!(same.widths.len(), 2);
    assert!(
        same.polygon
            .iter()
            .all(|q| (q.distance(p(1.0, 1.0)) - 1.0).abs() < 1e-9)
    );
    assert!(
        stroke_outline(&[], 2.0, Tool::Fountain, true)
            .polygon
            .is_empty()
    );
}

#[test]
fn every_outline_winds_the_same_way() {
    // one path of several outlines, filled with the nonzero rule: a dot on a line is ink
    let tools = [Tool::Fountain, Tool::Ballpoint, Tool::Highlighter];
    for tool in tools {
        let line = stroke_outline(&[[0.0, 0.0, 0.5], [40.0, 0.0, 0.5]], 4.0, tool, true).polygon;
        for x in [0.0, 20.0, 40.0] {
            for y in [0.0, 1.0, -2.0] {
                let dot = stroke_outline(&[[x, y, 0.9]], 4.0, Tool::Fountain, true).polygon;
                for q in [p(x, y), p(x + 0.4, y * 0.5), p(20.0, 0.5)] {
                    let n = winding(q, &line) + winding(q, &dot);
                    assert!(n < 0, "{tool:?} dot at {x},{y}: {n} at {q:?}");
                }
            }
        }
    }
}

/// How often the closed polygon goes round `q` (counterclockwise positive).
fn winding(q: Point, poly: &[Point]) -> i32 {
    let mut n = 0;
    for (i, b) in poly.iter().enumerate() {
        let a = poly[(i + poly.len() - 1) % poly.len()];
        if (a.y > q.y) != (b.y > q.y) {
            let x = a.x + (q.y - a.y) * (b.x - a.x) / (b.y - a.y);
            if q.x < x {
                n += if b.y > a.y { 1 } else { -1 };
            }
        }
    }
    n
}

/// Inked width across the line `y`, near `x`.
fn inked(poly: &[Point], x: f64, y: f64) -> f64 {
    (-600..600)
        .filter(|k| winding(p(x + *k as f64 * 0.005, y), poly) != 0)
        .count() as f64
        * 0.005
}

#[test]
fn a_stroke_that_turns_back_keeps_its_width() {
    // down and straight back up, exactly and a little beside the way down
    for shift in [0.0, 0.1, 0.4] {
        let hairpin = [[0.0, 0.0, 1.0], [0.0, 24.0, 1.0], [shift, 0.0, 1.0]];
        let out = stroke_outline(&hairpin, 2.0, Tool::Fountain, true);
        for y in [3.0, 9.0, 15.0, 22.0, 23.9] {
            let w = inked(&out.polygon, 0.0, y);
            assert!((1.95..2.45).contains(&w), "shift {shift} at {y}: {w}");
        }
        // round at the turn
        assert!(winding(p(0.0, 24.9), &out.polygon) != 0);
        assert!(winding(p(0.8, 24.8), &out.polygon) == 0);
    }
}

#[test]
fn an_outline_has_no_holes_where_it_overlaps_itself() {
    // hooks tighter than the pen, sharp corners, a tiny loop, scribbling, and a dense circle
    let mut strokes: Vec<Vec<[f64; 3]>> = vec![
        vec![
            [0.0, 0.0, 1.0],
            [10.0, 0.0, 1.0],
            [10.0, 0.4, 1.0],
            [0.0, 1.2, 1.0],
        ],
        vec![
            [0.0, 0.0, 1.0],
            [9.0, 0.0, 0.2],
            [9.0, 9.0, 1.0],
            [8.8, 1.0, 0.5],
            [2.0, 9.0, 1.0],
        ],
        vec![
            [0.0, 0.0, 1.0],
            [0.0, 10.0, 1.0],
            [0.0, 0.0, 1.0],
            [0.0, 10.0, 1.0],
        ],
        (0..40)
            .map(|i| {
                let a = i as f64 * 0.4;
                [0.5 * a.cos(), 0.5 * a.sin(), 0.8]
            })
            .collect(),
        (0..60)
            .map(|i| {
                let a = i as f64 * 0.2;
                [0.3 * i as f64, 6.0 * (a * 3.0).sin(), 0.5 + 0.5 * a.cos()]
            })
            .collect(),
    ];
    let mut seed = 7u32;
    for _ in 0..40 {
        let mut noise = || {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            f64::from(seed >> 8) / f64::from(1u32 << 24)
        };
        let step = 0.2 + 3.0 * noise();
        let mut at = (0.0, 0.0);
        strokes.push(
            (0..25)
                .map(|i| {
                    at = (at.0 + step * (noise() - 0.4), at.1 + step * (noise() - 0.5));
                    [at.0, at.1, 0.6 + 0.4 * (i as f64 * 0.15).sin()]
                })
                .collect(),
        );
    }
    for (k, stroke) in strokes.iter().enumerate() {
        let out = stroke_outline(stroke, 3.0, Tool::Fountain, true);
        let (mut least, mut most) = (0, 0);
        for gx in -40..120 {
            for gy in -60..80 {
                let q = p(gx as f64 * 0.2013, gy as f64 * 0.2017);
                let n = winding(q, &out.polygon);
                least = least.min(n);
                most = most.max(n);
                // the ink a round nib of each width leaves, a little inside its edge
                let nib = stroke.windows(2).zip(out.widths.windows(2)).any(|(s, w)| {
                    let (a, b) = (p(s[0][0], s[0][1]), p(s[1][0], s[1][1]));
                    let (d, t) = distance_to_segment(q, a, b);
                    d < (w[0] + (w[1] - w[0]) * t) * 0.5 * 0.85
                });
                assert!(!nib || n != 0, "stroke {k}: hole at {q:?}");
            }
        }
        assert!(
            least < 0 && most <= 0,
            "stroke {k} winds the other way: {least}..{most}"
        );
    }
}

// ---------- simplify ----------

#[test]
fn simplify_keeps_corners_and_ends() {
    let mut pts = Vec::new();
    for i in 0..=20 {
        pts.push(p(i as f64, 0.0));
    }
    for i in 1..=20 {
        pts.push(p(20.0, i as f64));
    }
    let kept = simplify_indices(&pts, 0.5);
    assert_eq!(kept, vec![0, 20, 40]);
    assert_eq!(simplify_indices(&pts[..2], 0.5), vec![0, 1]);
    assert_eq!(simplify_indices(&[], 0.5), Vec::<usize>::new());
}

#[test]
fn a_straight_stroke_keeps_its_swell() {
    let pts: Vec<[f64; 3]> = (0..=60)
        .map(|i| {
            let t = i as f64 / 60.0;
            [
                t * 30.0,
                0.0,
                0.05 + 0.95 * (t * std::f64::consts::PI).sin(),
            ]
        })
        .collect();
    let kept = simplify_stroke(&pts, 2.0, Tool::Fountain, true, 0.12);
    assert!((5..=16).contains(&kept.len()), "{}", kept.len());
    let full = stroke_outline(&pts, 2.0, Tool::Fountain, true).widths;
    for w in kept.windows(2) {
        for i in w[0]..=w[1] {
            let t = (i - w[0]) as f64 / (w[1] - w[0]) as f64;
            let drawn = full[w[0]] + (full[w[1]] - full[w[0]]) * t;
            assert!((drawn - full[i]).abs() <= 0.08 + 1e-9);
        }
    }
    // an even line needs its ends only, whatever the pressure
    assert_eq!(
        simplify_stroke(&pts, 2.0, Tool::Ballpoint, true, 0.12),
        vec![0, 60]
    );
    assert_eq!(
        simplify_stroke(&pts, 2.0, Tool::Fountain, false, 0.12),
        vec![0, 60]
    );
}

// ---------- shapes ----------

fn ring(n: usize, f: impl Fn(f64) -> Point) -> Vec<Point> {
    (0..=n).map(|i| f(i as f64 / n as f64)).collect()
}

fn polyline(corners: &[Point], per_edge: usize) -> Vec<Point> {
    let mut out = Vec::new();
    for w in corners.windows(2) {
        for k in 0..per_edge {
            let t = k as f64 / per_edge as f64;
            out.push(w[0].lerp(w[1], t));
        }
    }
    out.push(*corners.last().unwrap());
    out
}

fn wobble(pts: Vec<Point>, amount: f64) -> Vec<Point> {
    pts.into_iter()
        .enumerate()
        .map(|(i, q)| {
            let d = ((i * 7919) % 13) as f64 / 13.0 - 0.5;
            p(q.x + d * amount, q.y - d * amount)
        })
        .collect()
}

#[test]
fn recognizes_a_line() {
    let pts = wobble(polyline(&[p(10.0, 10.0), p(210.0, 60.0)], 40), 2.0);
    match recognize_shape(&pts, &ShapeOptions::default()) {
        Some(Shape::Line { from, to }) => {
            assert!(Point::new(from[0], from[1]).distance(p(10.0, 10.0)) < 4.0);
            assert!(Point::new(to[0], to[1]).distance(p(210.0, 60.0)) < 4.0);
        }
        other => panic!("expected a line, got {other:?}"),
    }
}

#[test]
fn recognizes_a_rectangle() {
    let c = [
        p(20.0, 20.0),
        p(220.0, 20.0),
        p(220.0, 120.0),
        p(20.0, 120.0),
        p(20.0, 20.0),
    ];
    let pts = wobble(polyline(&c, 30), 2.0);
    match recognize_shape(&pts, &ShapeOptions::default()) {
        Some(Shape::Rectangle {
            center,
            width,
            height,
            angle_deg,
            corners,
        }) => {
            assert!((center[0] - 120.0).abs() < 6.0 && (center[1] - 70.0).abs() < 6.0);
            assert!((width - 200.0).abs() < 12.0 && (height - 100.0).abs() < 12.0);
            assert!(angle_deg.abs() < 1e-9);
            assert_eq!(corners.len(), 4);
        }
        other => panic!("expected a rectangle, got {other:?}"),
    }
}

#[test]
fn recognizes_a_circle_and_an_ellipse() {
    let circle = wobble(
        ring(80, |t| {
            let a = t * std::f64::consts::TAU;
            p(150.0 + 60.0 * a.cos(), 150.0 + 60.0 * a.sin())
        }),
        2.0,
    );
    match recognize_shape(&circle, &ShapeOptions::default()) {
        Some(Shape::Ellipse { center, rx, ry, .. }) => {
            assert!((center[0] - 150.0).abs() < 4.0 && (center[1] - 150.0).abs() < 4.0);
            assert!((rx - 60.0).abs() < 5.0 && (ry - 60.0).abs() < 5.0);
        }
        other => panic!("expected a circle, got {other:?}"),
    }
    let ellipse = ring(80, |t| {
        let a = t * std::f64::consts::TAU;
        p(150.0 + 100.0 * a.cos(), 150.0 + 45.0 * a.sin())
    });
    match recognize_shape(&ellipse, &ShapeOptions::default()) {
        Some(Shape::Ellipse {
            rx, ry, angle_deg, ..
        }) => {
            assert!(
                (rx - 100.0).abs() < 5.0 && (ry - 45.0).abs() < 5.0,
                "{rx} {ry}"
            );
            assert!(angle_deg.abs() < 1e-9);
        }
        other => panic!("expected an ellipse, got {other:?}"),
    }
}

#[test]
fn recognizes_a_triangle_and_an_arrow() {
    let c = [
        p(100.0, 20.0),
        p(190.0, 180.0),
        p(10.0, 180.0),
        p(100.0, 20.0),
    ];
    match recognize_shape(&wobble(polyline(&c, 40), 1.5), &ShapeOptions::default()) {
        Some(Shape::Triangle { corners }) => assert_eq!(corners.len(), 3),
        other => panic!("expected a triangle, got {other:?}"),
    }
    let arrow = polyline(&[p(10.0, 100.0), p(210.0, 100.0), p(180.0, 80.0)], 30);
    match recognize_shape(&arrow, &ShapeOptions::default()) {
        Some(Shape::Arrow { from, to }) => {
            assert!(Point::new(from[0], from[1]).distance(p(10.0, 100.0)) < 3.0);
            assert!(Point::new(to[0], to[1]).distance(p(210.0, 100.0)) < 3.0);
        }
        other => panic!("expected an arrow, got {other:?}"),
    }
}

#[test]
fn leaves_scribbles_and_tiny_strokes_alone() {
    let scribble: Vec<Point> = (0..120)
        .map(|i| {
            let t = i as f64 * 0.21;
            p(
                100.0 + 60.0 * (t * 1.7).sin() + 10.0 * t,
                100.0 + 50.0 * (t * 2.9).cos(),
            )
        })
        .collect();
    assert!(recognize_shape(&scribble, &ShapeOptions::default()).is_none());
    let tiny = polyline(&[p(0.0, 0.0), p(5.0, 1.0)], 10);
    assert!(recognize_shape(&tiny, &ShapeOptions::default()).is_none());
    let no_line = ShapeOptions {
        include_line: false,
        ..ShapeOptions::default()
    };
    let line = polyline(&[p(10.0, 10.0), p(210.0, 60.0)], 40);
    assert!(recognize_shape(&line, &no_line).is_none());
}

/// A piece of a letter: a straight line to a point, or an arc (centre, radii, degrees).
enum Pen {
    Line(f64, f64),
    Arc(f64, f64, f64, f64, f64, f64),
}

/// A stroke of unit size written by hand at `size` points: a slow wander, a little slant and
/// jitter, different for each `copy`, and the pen resting at the end.
fn written(start: (f64, f64), pieces: &[Pen], size: f64, copy: u32) -> Vec<Point> {
    let mut path = vec![p(start.0, start.1)];
    for piece in pieces {
        let from = *path.last().unwrap();
        match *piece {
            Pen::Line(x, y) => path.extend((1..=30).map(|i| from.lerp(p(x, y), i as f64 / 30.0))),
            Pen::Arc(cx, cy, rx, ry, a0, a1) => path.extend((0..=60).map(|i| {
                let a = (a0 + (a1 - a0) * i as f64 / 60.0).to_radians();
                p(cx + rx * a.cos(), cy + ry * a.sin())
            })),
        }
    }
    let mut seed = copy.wrapping_mul(2654435761).wrapping_add(12345);
    let mut noise = || {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        f64::from(seed >> 8) / f64::from(1u32 << 24) * 2.0 - 1.0
    };
    let (a, b, slant) = (noise() * 3.0, noise() * 3.0, noise() * 0.1);
    let n = path.len() as f64;
    let mut out: Vec<Point> = path
        .iter()
        .enumerate()
        .map(|(i, q)| {
            let t = i as f64 / n * 7.0;
            p(
                size * (q.x + slant * q.y + 0.012 * (t + a).sin()) + 0.15 * noise(),
                size * (q.y + 0.012 * (t * 1.3 + b).sin()) + 0.15 * noise(),
            )
        })
        .collect();
    let end = *out.last().unwrap();
    out.extend((0..40).map(|_| p(end.x + 0.5 * noise(), end.y + 0.5 * noise())));
    out
}

#[test]
fn leaves_letters_written_in_one_stroke_alone() {
    use Pen::{Arc, Line};
    let letters: Vec<(&str, (f64, f64), Vec<Pen>)> = vec![
        (
            "digeut",
            (1.3, 0.0),
            vec![Line(0.0, 0.0), Line(0.0, 0.8), Line(1.3, 0.8)],
        ),
        (
            "low digeut",
            (1.0, 0.0),
            vec![Line(0.0, 0.0), Line(0.0, 0.6), Line(1.0, 0.6)],
        ),
        (
            "C",
            (0.9, 0.2),
            vec![Arc(0.5, 0.5, 0.5, 0.5, -45.0, -315.0)],
        ),
        (
            "U",
            (0.0, 0.0),
            vec![
                Line(0.0, 0.6),
                Arc(0.4, 0.6, 0.4, 0.4, 180.0, 0.0),
                Line(0.8, 0.0),
            ],
        ),
        (
            "G",
            (0.9, 0.2),
            vec![Arc(0.5, 0.5, 0.5, 0.5, -45.0, -360.0), Line(0.55, 0.5)],
        ),
        (
            "a",
            (0.8, 0.15),
            vec![
                Arc(0.45, 0.5, 0.42, 0.5, -45.0, -330.0),
                Line(0.87, 0.05),
                Line(0.87, 0.9),
                Arc(1.07, 0.85, 0.2, 0.15, 180.0, 60.0),
            ],
        ),
        (
            "b",
            (0.0, 0.0),
            vec![
                Line(0.0, 1.5),
                Line(0.0, 1.0),
                Arc(0.4, 1.0, 0.4, 0.5, -180.0, 150.0),
            ],
        ),
        (
            "D",
            (0.0, 0.0),
            vec![
                Line(0.0, 1.0),
                Line(0.0, 0.0),
                Arc(0.1, 0.5, 0.75, 0.5, -90.0, 90.0),
                Line(0.0, 1.0),
            ],
        ),
        (
            "e",
            (0.05, 0.5),
            vec![Line(0.9, 0.45), Arc(0.47, 0.5, 0.45, 0.5, -10.0, -315.0)],
        ),
        (
            "6",
            (0.6, 0.0),
            vec![Line(0.2, 0.45), Arc(0.5, 0.9, 0.5, 0.55, -160.0, -520.0)],
        ),
        (
            "9",
            (0.8, 0.3),
            vec![Arc(0.42, 0.45, 0.4, 0.43, -20.0, -380.0), Line(0.75, 1.5)],
        ),
        (
            "q",
            (0.8, 0.2),
            vec![Arc(0.4, 0.5, 0.4, 0.5, -37.0, -397.0), Line(0.8, 1.7)],
        ),
        (
            "Q",
            (0.5, 0.0),
            vec![Arc(0.5, 0.5, 0.5, 0.5, -90.0, -540.0), Line(1.0, 1.1)],
        ),
    ];
    for (name, start, pieces) in &letters {
        for size in [18.0, 24.0, 36.0, 60.0, 120.0] {
            for copy in 0..10 {
                let got = recognize_shape(
                    &written(*start, pieces, size, copy),
                    &ShapeOptions::default(),
                );
                assert!(got.is_none(), "{name} at {size}, copy {copy}: {got:?}");
            }
        }
    }
}

#[test]
fn still_recognizes_shapes_drawn_carelessly() {
    use Pen::{Arc, Line};
    let shapes: Vec<(&str, (f64, f64), Vec<Pen>)> = vec![
        (
            "rectangle",
            (0.0, 0.0),
            vec![
                Line(1.0, 0.0),
                Line(1.0, 1.0),
                Line(0.0, 1.0),
                Line(0.0, 0.3),
            ],
        ),
        (
            "rectangle",
            (0.0, 0.0),
            vec![
                Line(2.0, 0.0),
                Line(2.0, 1.0),
                Line(0.0, 1.0),
                Line(0.0, 0.05),
            ],
        ),
        (
            "rectangle",
            (0.0, 0.05),
            vec![
                Line(1.0, 0.0),
                Line(1.0, 1.0),
                Line(0.0, 1.0),
                Line(0.0, -0.15),
            ],
        ),
        (
            "ellipse",
            (0.5, 0.0),
            vec![Arc(0.5, 0.5, 0.5, 0.5, -90.0, -430.0)],
        ),
        // drawn on past the start, closed with a hook, and wound inwards
        (
            "ellipse",
            (0.5, 0.0),
            vec![Arc(0.5, 0.5, 0.5, 0.5, -90.0, -540.0)],
        ),
        (
            "ellipse",
            (0.5, 0.0),
            vec![Arc(0.5, 0.5, 0.5, 0.5, -90.0, -450.0), Line(0.35, -0.05)],
        ),
        (
            "ellipse",
            (0.5, -0.05),
            vec![
                Arc(0.5, 0.5, 0.5, 0.55, -90.0, -300.0),
                Arc(0.52, 0.52, 0.47, 0.44, -300.0, -480.0),
            ],
        ),
        (
            "ellipse",
            (1.5, 0.0),
            vec![Arc(1.5, 0.5, 1.5, 0.5, -90.0, -460.0)],
        ),
        (
            "triangle",
            (0.5, 0.0),
            vec![Line(1.0, 0.9), Line(0.0, 0.9), Line(0.48, 0.03)],
        ),
        ("line", (0.0, 0.0), vec![Line(1.5, 0.4)]),
        ("arrow", (0.0, 0.0), vec![Line(2.0, 0.0), Line(1.6, -0.3)]),
    ];
    for (kind, start, pieces) in &shapes {
        for size in [36.0, 60.0, 120.0] {
            for copy in 0..10 {
                let got = match recognize_shape(
                    &written(*start, pieces, size, copy),
                    &ShapeOptions::default(),
                ) {
                    Some(Shape::Line { .. }) => "line",
                    Some(Shape::Arrow { .. }) => "arrow",
                    Some(Shape::Rectangle { .. }) => "rectangle",
                    Some(Shape::Ellipse { .. }) => "ellipse",
                    Some(Shape::Triangle { .. }) => "triangle",
                    None => "nothing",
                };
                assert_eq!(got, *kind, "{start:?} at {size}, copy {copy}");
            }
        }
    }
}

#[test]
fn unit_scale_lets_small_units_recognize_the_same_shape() {
    // the same rectangle in units ten times smaller is too small without the scale
    let c = [
        p(2.0, 2.0),
        p(22.0, 2.0),
        p(22.0, 12.0),
        p(2.0, 12.0),
        p(2.0, 2.0),
    ];
    let pts = polyline(&c, 30);
    assert!(recognize_shape(&pts, &ShapeOptions::default()).is_none());
    let scaled = ShapeOptions {
        unit_scale: 0.1,
        ..ShapeOptions::default()
    };
    match recognize_shape(&pts, &scaled) {
        Some(Shape::Rectangle { width, .. }) => assert!((width - 20.0).abs() < 1.5),
        other => panic!("expected a rectangle, got {other:?}"),
    }
}

#[test]
fn straight_line_runs_along_the_stroke() {
    let pts = wobble(polyline(&[p(0.0, 0.0), p(100.0, 0.0)], 50), 2.0);
    let (a, b) = straight_line(&pts).unwrap();
    assert!(a.distance(p(0.0, 0.0)) < 2.0 && b.distance(p(100.0, 0.0)) < 2.0);
    assert!(straight_line(&[p(1.0, 1.0)]).is_none());
}

// ---------- erasing ----------

fn path(points: &[Point], width: f64) -> InkPath {
    InkPath {
        points: points.iter().map(|q| [q.x, q.y]).collect(),
        width,
        widths: None,
    }
}

#[test]
fn stroke_eraser_hits_what_it_touches() {
    let targets = vec![
        Target::Path(path(&[p(0.0, 0.0), p(100.0, 0.0)], 2.0)),
        Target::Path(path(&[p(0.0, 50.0), p(100.0, 50.0)], 2.0)),
        Target::Rect {
            rect: [200.0, 0.0, 260.0, 20.0],
        },
        Target::Polygon {
            points: vec![[300.0, 0.0], [340.0, 0.0], [320.0, 30.0]],
        },
    ];
    // crosses the first line between samples, grazes nothing else
    let trail = vec![[50.0, -20.0, 3.0], [50.0, 20.0, 3.0]];
    assert_eq!(hit_targets(&targets, &trail), vec![0]);
    // inside the box and inside the triangle
    assert_eq!(hit_targets(&targets, &[[230.0, 10.0, 1.0]]), vec![2]);
    assert_eq!(hit_targets(&targets, &[[320.0, 10.0, 1.0]]), vec![3]);
    // touching the edge of the ink counts
    assert_eq!(hit_targets(&targets, &[[50.0, 53.5, 2.6]]), vec![1]);
    assert!(hit_targets(&targets, &[[50.0, 25.0, 3.0]]).is_empty());
}

#[test]
fn partial_eraser_cuts_a_stroke_in_two_and_keeps_widths() {
    let mut line = path(&[p(0.0, 0.0), p(50.0, 0.0), p(100.0, 0.0)], 2.0);
    line.widths = Some(vec![1.0, 2.0, 3.0]);
    let untouched = path(&[p(0.0, 80.0), p(100.0, 80.0)], 2.0);
    let out = erase_parts(&[line, untouched], &[[50.0, -10.0, 5.0], [50.0, 10.0, 5.0]]);
    assert!(out[1].is_none());
    let pieces = out[0].as_ref().unwrap();
    assert_eq!(pieces.len(), 2);
    let left = &pieces[0];
    let right = &pieces[1];
    assert!((left.points[0][0]).abs() < 1e-9);
    let left_end = left.points.last().unwrap()[0];
    let right_start = right.points[0][0];
    assert!(left_end > 40.0 && left_end < 46.0, "{left_end}");
    assert!(right_start > 54.0 && right_start < 60.0, "{right_start}");
    assert!((right.points.last().unwrap()[0] - 100.0).abs() < 1e-9);
    let lw = left.widths.as_ref().unwrap();
    assert_eq!(lw.len(), left.points.len());
    assert!((lw[0] - 1.0).abs() < 1e-9);
    // the cut ends keep the width interpolated at the cut
    assert!(lw.last().unwrap() > &1.7 && lw.last().unwrap() < &2.0);
    // the kept pieces stay sparse: original vertices plus the cut ends
    assert!(left.points.len() <= 3 && right.points.len() <= 3);
}

#[test]
fn partial_eraser_removes_a_stroke_it_covers_and_drops_crumbs() {
    let short = path(&[p(0.0, 0.0), p(4.0, 0.0)], 2.0);
    let out = erase_parts(&[short], &[[2.0, 0.0, 10.0]]);
    assert_eq!(out[0].as_ref().unwrap().len(), 0);
    // a cut leaving less than the ink's half width on one side drops that crumb
    let line = path(&[p(0.0, 0.0), p(100.0, 0.0)], 4.0);
    let out = erase_parts(&[line], &[[3.0, 0.0, 2.5]]);
    let pieces = out[0].as_ref().unwrap();
    assert_eq!(pieces.len(), 1);
    assert!(pieces[0].points[0][0] > 3.0);
}

// ---------- lasso ----------

#[test]
fn lasso_selects_what_is_mostly_inside() {
    let lasso: Vec<Point> = vec![p(0.0, 0.0), p(100.0, 0.0), p(100.0, 100.0), p(0.0, 100.0)];
    let targets = vec![
        Target::Path(path(&[p(10.0, 50.0), p(90.0, 50.0)], 2.0)), // inside
        Target::Path(path(&[p(50.0, 50.0), p(170.0, 50.0)], 2.0)), // 42% inside
        Target::Path(path(&[p(30.0, 50.0), p(130.0, 50.0)], 2.0)), // 70% inside
        Target::Rect {
            rect: [80.0, 80.0, 120.0, 120.0],
        }, // 25% inside
        Target::Rect {
            rect: [10.0, 10.0, 30.0, 30.0],
        }, // inside
        Target::Path(path(&[p(40.0, 40.0)], 2.0)),                // a dot inside
        Target::Polygon {
            points: vec![[200.0, 0.0], [220.0, 0.0], [210.0, 10.0]],
        },
    ];
    assert_eq!(lasso_select(&lasso, &targets, 0.6), vec![0, 2, 4, 5]);
    assert_eq!(lasso_select(&lasso, &targets, 0.4), vec![0, 1, 2, 4, 5]);
    assert!(lasso_select(&lasso[..2], &targets, 0.6).is_empty());
}

#[test]
fn a_loop_drawn_around_twice_selects_like_one_drawn_once() {
    let targets = vec![
        Target::Path(path(&[p(-20.0, 0.0), p(20.0, 0.0)], 2.0)),
        Target::Rect {
            rect: [50.0, -10.0, 70.0, 10.0],
        },
        Target::Path(path(&[p(130.0, 0.0), p(170.0, 0.0)], 2.0)), // outside
    ];
    for direction in [1.0, -1.0] {
        for turns in [1.0, 1.25, 1.5, 1.75, 2.0, 3.0] {
            let ring: Vec<Point> = (0..=200)
                .map(|i| {
                    let a = direction * turns * std::f64::consts::TAU * i as f64 / 200.0;
                    p(100.0 * a.cos(), 100.0 * a.sin())
                })
                .collect();
            assert_eq!(
                lasso_select(&ring, &targets, 0.6),
                vec![0, 1],
                "{turns} turns"
            );
        }
    }
}

// ---------- grouping ----------

fn stroke(page: u32, tool: &str, start: f64, x: f64) -> GroupStroke {
    GroupStroke {
        page,
        tool: tool.into(),
        color: "#000000".into(),
        width: 2.0,
        start_ms: start,
        end_ms: start + 300.0,
        rect: [x, 100.0, x + 20.0, 120.0],
        page_size: [600.0, 800.0],
    }
}

#[test]
fn groups_strokes_written_together() {
    let strokes = vec![
        stroke(0, "fountain", 0.0, 100.0),
        stroke(0, "fountain", 500.0, 125.0),
        stroke(0, "fountain", 1000.0, 150.0),
        stroke(0, "fountain", 5000.0, 175.0),    // long pause
        stroke(0, "fountain", 5400.0, 500.0),    // far away
        stroke(1, "fountain", 5500.0, 520.0),    // another page
        stroke(0, "highlighter", 5600.0, 520.0), // another tool
        stroke(0, "highlighter", 5900.0, 540.0),
    ];
    let groups = plan_groups(&strokes, &GroupOptions::default());
    assert_eq!(
        groups,
        vec![vec![0, 1, 2], vec![3], vec![4], vec![5], vec![6, 7]]
    );
    let loose = GroupOptions {
        gap_ms: 10_000.0,
        distance_ratio: 1.0,
    };
    let groups = plan_groups(&strokes, &loose);
    assert_eq!(groups, vec![vec![0, 1, 2, 3, 4], vec![5], vec![6, 7]]);
}

#[test]
fn a_different_pen_in_between_breaks_the_group() {
    let mut red = stroke(0, "fountain", 400.0, 120.0);
    red.color = "#ff0000".into();
    let strokes = vec![
        stroke(0, "fountain", 0.0, 100.0),
        red,
        stroke(0, "fountain", 800.0, 140.0),
    ];
    assert_eq!(
        plan_groups(&strokes, &GroupOptions::default()),
        vec![vec![0], vec![1], vec![2]]
    );
    // order of the input does not matter, the start times do
    let strokes = vec![
        stroke(0, "fountain", 800.0, 140.0),
        stroke(0, "fountain", 0.0, 100.0),
    ];
    assert_eq!(
        plan_groups(&strokes, &GroupOptions::default()),
        vec![vec![1, 0]]
    );
}
