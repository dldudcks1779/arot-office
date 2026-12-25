//! Hand-tremor smoothing and on-screen prediction for a pen stroke being written.
//!
//! The modelling itself is `ink-stroke-modeler-rs` (flxzt, MIT OR Apache-2.0,
//! https://github.com/flxzt/ink-stroke-modeler-rs), a Rust rewrite of Google's
//! ink-stroke-modeler. This file only picks its parameters and keeps it fed with input it
//! accepts: pauses, repeated events and clocks that step back are common on real pens.

use crate::geom::{Point, distance_to_segment};
use ink_stroke_modeler_rs::{
    ModelerInput, ModelerInputEventType, ModelerParams, ModelerResult, StrokeModeler,
};

/// How much the smoother evens out the hand. Stronger smoothing also lags a little more,
/// which the predicted points hide while writing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Strength {
    Low,
    Medium,
    High,
}

impl Strength {
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "low" => Some(Self::Low),
            "medium" => Some(Self::Medium),
            "high" => Some(Self::High),
            _ => None,
        }
    }
}

/// One smoothed sample. `t` is in milliseconds on the caller's clock.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SmoothedPoint {
    pub x: f64,
    pub y: f64,
    pub t: f64,
    pub pressure: f64,
}

/// The end of a stroke. It takes the place of the last `replaced` samples given out before.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct StrokeEnd {
    pub replaced: usize,
    pub points: Vec<SmoothedPoint>,
}

/// The pen counts as arrived once it stays this near (CSS pixels) to where it lifts.
const ARRIVED_PX: f64 = 1.0;

/// Cosine of the angle (53 degrees) to the pen-up point from which the line is turning away.
const TOWARDS_COS: f64 = 0.6;

/// The pen turned back where the ways to and from a point, both this long (CSS pixels), differ by
/// more than the angle of this cosine (65 degrees). Tremor and round letters turn less.
const TURN_PX: f64 = 3.0;
const TURN_COS: f64 = 0.42;

/// The end of the line may come this much less near (CSS pixels) to such a turn.
const TURN_LOST_PX: f64 = 0.5;

/// How long before the pen arrives (ms) turns count: well over the lag of the line at any
/// strength.
const LAG_MS: f64 = 300.0;

/// Length of line over which each unit of the last correction is spread: it bends the line by
/// 14 degrees at most.
const END_SPREAD: f64 = 8.0;

/// Modeler parameters for a strength. Lengths are CSS pixels times `units_per_px`.
pub fn params_for(strength: Strength, units_per_px: f64) -> ModelerParams {
    let scale = scale_of(units_per_px);
    // (moving-average window s, full smoothing below px/s, no smoothing above px/s, spring mass)
    let (timeout, floor, ceiling, mass) = match strength {
        Strength::Low => (0.025, 20.0, 30.0, 0.6),
        Strength::Medium => (0.04, 50.0, 70.0, 1.0),
        Strength::High => (0.07, 110.0, 150.0, 1.8),
    };
    let base = ModelerParams::suggested();
    ModelerParams {
        wobble_smoother_timeout: timeout,
        wobble_smoother_speed_floor: floor * scale,
        wobble_smoother_speed_ceiling: ceiling * scale,
        position_modeler_spring_mass_constant: base.position_modeler_spring_mass_constant * mass,
        sampling_end_of_stroke_stopping_distance: 0.01 * scale,
        sampling_end_of_stroke_max_iterations: 40,
        ..base
    }
}

fn scale_of(units_per_px: f64) -> f64 {
    if units_per_px.is_finite() && units_per_px > 0.0 {
        units_per_px
    } else {
        1.0
    }
}

/// Smooths one stroke as it is written: `begin`, any number of `extend`, then `finish`.
pub struct Smoother {
    params: ModelerParams,
    /// Units per CSS pixel.
    scale: f64,
    modeler: Option<StrokeModeler>,
    /// Last input as the modeler saw it: position, modeler time (s), pressure.
    last: Option<((f64, f64), f64, f64)>,
    /// Caller time (ms) of the stroke's first point.
    origin_ms: f64,
    /// Caller time (ms) of the last input, to clamp clocks that step back.
    last_ms: f64,
    /// The stroke as it came: position and caller time (ms).
    raw: Vec<(Point, f64)>,
    /// The stroke as it was given out.
    line: Vec<SmoothedPoint>,
    /// Seconds of pauses cut out of the modeler's clock, added back to output times.
    skipped: f64,
}

impl Smoother {
    pub fn new(strength: Strength, units_per_px: f64) -> Self {
        Self {
            params: params_for(strength, units_per_px),
            scale: scale_of(units_per_px),
            modeler: None,
            last: None,
            origin_ms: 0.0,
            last_ms: 0.0,
            raw: Vec::new(),
            line: Vec::new(),
            skipped: 0.0,
        }
    }

    /// Starts a new stroke, dropping any unfinished one.
    pub fn begin(&mut self, x: f64, y: f64, t_ms: f64, pressure: f64) -> Vec<SmoothedPoint> {
        self.modeler = StrokeModeler::new(self.params).ok();
        self.last = None;
        self.raw.clear();
        self.line.clear();
        self.skipped = 0.0;
        if !(x.is_finite() && y.is_finite()) {
            self.modeler = None;
            return Vec::new();
        }
        self.origin_ms = if t_ms.is_finite() { t_ms } else { 0.0 };
        self.last_ms = self.origin_ms;
        let pressure = clean_pressure(pressure);
        let input = ModelerInput {
            event_type: ModelerInputEventType::Down,
            pos: (x, y),
            time: 0.0,
            pressure,
        };
        let out = self.feed(input);
        if !out.is_empty() {
            self.last = Some(((x, y), 0.0, pressure));
            self.raw.push((Point::new(x, y), self.origin_ms));
            self.line.extend(&out);
        }
        out
    }

    pub fn extend(&mut self, x: f64, y: f64, t_ms: f64, pressure: f64) -> Vec<SmoothedPoint> {
        self.step(ModelerInputEventType::Move, x, y, t_ms, pressure)
    }

    /// Ends the stroke exactly at the pen-up point, in the direction it was going.
    pub fn finish(&mut self, x: f64, y: f64, t_ms: f64, pressure: f64) -> StrokeEnd {
        if self.last.is_none() {
            return StrokeEnd::default();
        }
        let given = self.line.len();
        self.step(ModelerInputEventType::Up, x, y, t_ms, pressure);
        self.modeler = None;
        self.last = None;
        let kept = self.settle_end().min(given);
        StrokeEnd {
            replaced: given - kept,
            points: self.line[kept..].to_vec(),
        }
    }

    /// The modeler's line hangs on the pen like a weight on a spring: it swings past a pen that
    /// stops and curls back, and runs beside one that lifts in a curve. So the line is cut where
    /// it is done approaching the pen-up point, and the rest of the way is spread over the line
    /// before the cut. Where the pen turned back just before it lifted, the line passes the point
    /// before it has turned as well: a cut there would lose the hook. Returns how many samples
    /// stayed as they were.
    fn settle_end(&mut self) -> usize {
        let (Some(&(up, _)), false) = (self.raw.last(), self.line.is_empty()) else {
            return self.line.len();
        };
        // Before the pen arrives, the line may pass the point for other reasons (a closed loop).
        let arrival = self
            .raw
            .iter()
            .rev()
            .take_while(|(q, _)| q.distance(up) <= ARRIVED_PX * self.scale)
            .last()
            .map_or(0.0, |(_, t)| *t);
        let line = &self.line;
        let first = line.partition_point(|q| q.t < arrival).max(1);

        // The turns the pen made just before, each with the line from that time on and how near
        // that comes to it.
        let (raw, reach) = (&self.raw, TURN_PX * self.scale);
        let mut turns: Vec<(Point, usize, f64)> = Vec::new();
        for (i, &(q, t)) in raw.iter().enumerate().rev() {
            if t >= arrival {
                continue;
            }
            if t < arrival - LAG_MS {
                break;
            }
            let far = |(p, _): &&(Point, f64)| p.distance(q) >= reach;
            let ends = (raw[..i].iter().rev().find(far), raw[i..].iter().find(far));
            let (Some((a, _)), Some((b, _))) = ends else {
                continue;
            };
            let dot = (q.x - a.x) * (b.x - q.x) + (q.y - a.y) * (b.y - q.y);
            if dot < TURN_COS * a.distance(q) * q.distance(*b) {
                let from = line.partition_point(|s| s.t < t).saturating_sub(1);
                turns.push((q, from, distance_to_line(q, &line[from..])));
            }
        }
        let base = turns.last().map_or(0, |(_, from, _)| *from);
        let keeps_the_turns = |k: usize, share: f64| {
            if turns.is_empty() {
                return true;
            }
            let mut tail = line[base..].to_vec();
            end_at(&mut tail, k - base, share, up);
            turns.iter().all(|&(q, from, near)| {
                distance_to_line(q, &tail[from - base..]) <= near + TURN_LOST_PX * self.scale
            })
        };

        // The cut: this share of the way from sample `k` to the next one.
        let mut found = None;
        let mut least = f64::NEG_INFINITY;
        for i in first..line.len() {
            let (a, b) = (at(&line[i - 1]), at(&line[i]));
            let dot = (b.x - a.x) * (up.x - a.x) + (b.y - a.y) * (up.y - a.y);
            let towards = dot / (a.distance(b) * a.distance(up)).max(1e-12);
            let mut cut = (towards < least).then_some(0.0);
            if cut.is_none() && towards > 0.0 {
                let (_, nearest) = distance_to_segment(up, a, b);
                cut = (nearest < 1.0).then_some(nearest);
                least = least.max(if towards > TOWARDS_COS {
                    TOWARDS_COS
                } else {
                    0.0
                });
            }
            if let Some(share) = cut {
                if keeps_the_turns(i - 1, share) {
                    found = Some((i - 1, share));
                    break;
                }
                least = f64::NEG_INFINITY;
            }
        }
        let (k, share) = found.unwrap_or((line.len() - 1, 0.0));
        if found.is_none() && !keeps_the_turns(k, share) {
            // Lifted before the line had come round the turn: straight on from where it was.
            let last = line[k];
            self.line.push(SmoothedPoint {
                x: up.x,
                y: up.y,
                ..last
            });
            return k + 1;
        }
        end_at(&mut self.line, k, share, up)
    }

    /// Where the stroke is heading, for drawing ahead of the pen. Never part of the stroke.
    pub fn predict(&mut self) -> Vec<SmoothedPoint> {
        let (Some(modeler), Some(_)) = (self.modeler.as_mut(), self.last) else {
            return Vec::new();
        };
        let origin = self.origin_ms;
        let skipped = self.skipped;
        modeler
            .predict()
            .map(|results| {
                results
                    .iter()
                    .map(|r| to_point(r, origin, skipped))
                    .collect()
            })
            .unwrap_or_default()
    }

    fn step(
        &mut self,
        kind: ModelerInputEventType,
        x: f64,
        y: f64,
        t_ms: f64,
        pressure: f64,
    ) -> Vec<SmoothedPoint> {
        let Some((last_pos, last_time, last_pressure)) = self.last else {
            return Vec::new();
        };
        let (x, y) = if x.is_finite() && y.is_finite() {
            (x, y)
        } else {
            last_pos
        };
        let pressure = if pressure.is_finite() {
            clean_pressure(pressure)
        } else {
            last_pressure
        };
        let t_ms = if t_ms.is_finite() {
            t_ms.max(self.last_ms)
        } else {
            self.last_ms
        };
        let mut dt = (t_ms - self.last_ms) / 1000.0;
        self.last_ms = t_ms;
        // The modeler refuses a gap it would need too many samples to fill (a pause).
        let max_dt = (self.params.sampling_max_outputs_per_call as f64 - 1.0)
            / self.params.sampling_min_output_rate;
        if dt > max_dt {
            self.skipped += dt - max_dt;
            dt = max_dt;
        }
        let time = last_time + dt;
        if kind == ModelerInputEventType::Move
            && (x, y) == last_pos
            && time == last_time
            && pressure == last_pressure
        {
            return Vec::new();
        }
        let out = self.feed(ModelerInput {
            event_type: kind,
            pos: (x, y),
            time,
            pressure,
        });
        self.last = Some(((x, y), time, pressure));
        self.raw.push((Point::new(x, y), t_ms));
        self.line.extend(&out);
        out
    }

    fn feed(&mut self, input: ModelerInput) -> Vec<SmoothedPoint> {
        let Some(modeler) = self.modeler.as_mut() else {
            return Vec::new();
        };
        let origin = self.origin_ms;
        let skipped = self.skipped;
        match modeler.update(input) {
            Ok(results) => results
                .iter()
                .map(|r| to_point(r, origin, skipped))
                .filter(|q| q.x.is_finite() && q.y.is_finite())
                .collect(),
            Err(_) => Vec::new(),
        }
    }
}

fn at(q: &SmoothedPoint) -> Point {
    Point::new(q.x, q.y)
}

fn distance_to_line(q: Point, line: &[SmoothedPoint]) -> f64 {
    line.windows(2)
        .map(|w| distance_to_segment(q, at(&w[0]), at(&w[1])).0)
        .fold(q.distance(at(&line[0])), f64::min)
}

/// Cuts the line at this share of the way from sample `k` to the next one and bends it to end at
/// `up`. Returns how many samples stayed as they were.
fn end_at(line: &mut Vec<SmoothedPoint>, k: usize, share: f64, up: Point) -> usize {
    let (from, to) = (line[k], line[(k + 1).min(line.len() - 1)]);
    let mix = |a: f64, b: f64| a + (b - a) * share;
    let mut end = SmoothedPoint {
        x: mix(from.x, to.x),
        y: mix(from.y, to.y),
        t: mix(from.t, to.t),
        pressure: mix(from.pressure, to.pressure),
    };
    // A pen pressed down while it rests still leaves its thick end.
    for q in &line[k + 1..] {
        end.pressure = end.pressure.max(q.pressure);
    }
    line.truncate(if share > 0.0 { k + 1 } else { k });
    line.push(end);

    let (dx, dy) = (up.x - end.x, up.y - end.y);
    let spread = END_SPREAD * dx.hypot(dy);
    let mut start = line.len() - 1;
    let mut length = 0.0;
    while start > 0 && length < spread {
        length += at(&line[start]).distance(at(&line[start - 1]));
        start -= 1;
    }
    let whole = length.min(spread);
    let mut back = 0.0; // along the line, from its end
    for i in (start..line.len()).rev() {
        let next = (i > start).then(|| at(&line[i]).distance(at(&line[i - 1])));
        let left = if whole > 0.0 {
            (1.0 - back / whole).max(0.0)
        } else {
            1.0
        };
        line[i].x += dx * left * left;
        line[i].y += dy * left * left;
        back += next.unwrap_or(0.0);
    }
    start
}

fn clean_pressure(pressure: f64) -> f64 {
    if pressure.is_finite() {
        pressure.clamp(0.0, 1.0)
    } else {
        0.5
    }
}

fn to_point(r: &ModelerResult, origin_ms: f64, skipped: f64) -> SmoothedPoint {
    SmoothedPoint {
        x: r.pos.0,
        y: r.pos.1,
        t: origin_ms + (r.time + skipped) * 1000.0,
        pressure: clean_pressure(r.pressure),
    }
}

/// Smooths a whole recorded stroke of `[x, y, t_ms, pressure]` samples at once.
pub fn smooth_stroke(
    samples: &[[f64; 4]],
    strength: Strength,
    units_per_px: f64,
) -> Vec<SmoothedPoint> {
    let mut smoother = Smoother::new(strength, units_per_px);
    let Some((first, rest)) = samples.split_first() else {
        return Vec::new();
    };
    smoother.begin(first[0], first[1], first[2], first[3]);
    let (middle, last) = match rest.split_last() {
        Some((last, middle)) => (middle, *last),
        None => (rest, *first),
    };
    for s in middle {
        smoother.extend(s[0], s[1], s[2], s[3]);
    }
    smoother.finish(last[0], last[1], last[2], last[3]);
    smoother.line
}
