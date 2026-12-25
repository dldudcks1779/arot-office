//! Where the faces are. Everything happens here, on the pixels at hand: nothing is sent anywhere.
//!
//! The network knows faces of about 10 to 300 pixels, so the picture is looked at in several sizes
//! and the answers are put together. In a group photo looked at in one size the back rows are lost.

use crate::bitmap::Bitmap;
use crate::error::Result;
use crate::face_net::{self, Level, Planes, STRIDE};
use serde::Serialize;

/// Longest side of the largest look. Faces that are under 10 pixels there cannot be recognised.
const LARGEST: usize = 2400;
/// A smaller picture is also looked at enlarged, up to twice and to this side.
const ENLARGE_TO: usize = 1280;
/// The smallest look, for a face that fills the picture.
const SMALLEST: usize = 320;
/// What counts as a face. Below 0.6 there were only false finds in the trial photos; the margin is
/// for photos unlike them, because a missed face does more harm than a wrong mark.
const FOUND: f32 = 0.55;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Face {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    /// 0 to 1.
    pub score: f32,
}

impl Face {
    fn shared(&self, other: &Self) -> f32 {
        let along = |a: f32, a_len: f32, b: f32, b_len: f32| {
            ((a + a_len).min(b + b_len) - a.max(b)).max(0.0)
        };
        along(self.x, self.width, other.x, other.width)
            * along(self.y, self.height, other.y, other.height)
    }

    fn area(&self) -> f32 {
        self.width * self.height
    }

    /// Two finds of one face, or one that sits mostly inside the other.
    fn same_as(&self, other: &Self) -> bool {
        let shared = self.shared(other);
        shared > 0.35 * (self.area() + other.area() - shared)
            || shared > 0.6 * self.area().min(other.area())
    }
}

/// Every face once, the surest first. Coordinates are those of the picture, and may reach outside.
pub fn find(picture: &Bitmap) -> Result<Vec<Face>> {
    let longest = picture.width.max(picture.height);
    let mut side = longest.min(LARGEST);
    if longest < ENLARGE_TO {
        side = (longest * 2).min(ENLARGE_TO);
    }
    let mut look = Look::of(picture, side as f32 / longest as f32)?;
    let mut found = Vec::new();
    loop {
        for level in &face_net::run(&look.planes)? {
            collect(level, look.scale, &mut found);
        }
        if side / 2 < SMALLEST {
            break;
        }
        side /= 2;
        look = look.halved()?;
    }
    found.sort_by(|a: &Face, b| b.score.total_cmp(&a.score));
    let mut faces: Vec<Face> = Vec::new();
    for face in found {
        if !faces.iter().any(|known| known.same_as(&face)) {
            faces.push(face);
        }
    }
    Ok(faces)
}

fn collect(level: &Level, scale: f32, found: &mut Vec<Face>) {
    let stride = level.stride as f32;
    for (i, (class, object)) in level.class.iter().zip(&level.object).enumerate() {
        let score = (class * object).sqrt();
        if score < FOUND {
            continue;
        }
        let place = |plane: usize| level.place.data[plane * level.class.len() + i];
        let x = ((i % level.width) as f32 + place(0)) * stride;
        let y = ((i / level.width) as f32 + place(1)) * stride;
        let (width, height) = (place(2).exp() * stride, place(3).exp() * stride);
        found.push(Face {
            x: (x - width / 2.0) / scale,
            y: (y - height / 2.0) / scale,
            width: width / scale,
            height: height / scale,
            score,
        });
    }
}

/// The picture at one size, as the network wants it: blue, green, red, sides filled up with black.
struct Look {
    planes: Planes,
    /// The part that is picture.
    width: usize,
    height: usize,
    scale: f32,
}

impl Look {
    fn empty(width: usize, height: usize, scale: f32) -> Result<Self> {
        let planes = Planes::new(
            3,
            width.next_multiple_of(STRIDE),
            height.next_multiple_of(STRIDE),
        )?;
        Ok(Self {
            planes,
            width,
            height,
            scale,
        })
    }

    fn of(picture: &Bitmap, scale: f32) -> Result<Self> {
        let side = |length: usize| ((length as f32 * scale).round() as usize).max(1);
        let mut look = Self::empty(side(picture.width), side(picture.height), scale)?;
        let across = spans(picture.width, look.width);
        let down = spans(picture.height, look.height);
        let mut sums = vec![[0.0f32; 3]; look.width];
        for (y, (first, shares)) in down.iter().enumerate() {
            sums.fill([0.0; 3]);
            for (n, share_y) in shares.iter().enumerate() {
                let (row, _) = picture.row(first + n).as_chunks::<4>();
                for (sum, (first, shares)) in sums.iter_mut().zip(&across) {
                    for (p, share_x) in row[*first..].iter().zip(shares) {
                        // see-through parts count as white, the way the picture is looked at
                        let alpha = f32::from(p[3]) / 255.0;
                        let share = share_x * share_y;
                        for (sum, v) in sum.iter_mut().zip(p) {
                            *sum += share * (f32::from(*v) * alpha + 255.0 * (1.0 - alpha));
                        }
                    }
                }
            }
            for colour in 0..3 {
                let row = look.planes.row_mut(2 - colour, y);
                for (o, sum) in row.iter_mut().zip(&sums) {
                    *o = sum[colour];
                }
            }
        }
        Ok(look)
    }

    fn halved(&self) -> Result<Self> {
        let (width, height) = ((self.width / 2).max(1), (self.height / 2).max(1));
        let mut half = Self::empty(width, height, self.scale / 2.0)?;
        for c in 0..3 {
            for y in 0..height {
                let top = self.planes.row(c, y * 2);
                let bottom = self.planes.row(c, (y * 2 + 1).min(self.height - 1));
                for (x, o) in half.planes.row_mut(c, y)[..width].iter_mut().enumerate() {
                    let right = (x * 2 + 1).min(self.width - 1);
                    *o = (top[x * 2] + top[right] + bottom[x * 2] + bottom[right]) / 4.0;
                }
            }
        }
        Ok(half)
    }
}

/// For each of `to` places the first of the `from` places it is made of, and the share of each:
/// averaged when the picture shrinks, mixed from its two neighbours when it grows.
fn spans(from: usize, to: usize) -> Vec<(usize, Vec<f32>)> {
    let step = from as f32 / to as f32;
    (0..to)
        .map(|i| {
            if from == 1 {
                return (0, vec![1.0]);
            }
            if step <= 1.0 {
                let at = ((i as f32 + 0.5) * step - 0.5).clamp(0.0, (from - 1) as f32);
                let first = (at as usize).min(from.saturating_sub(2));
                let right = at - first as f32;
                return (first, vec![1.0 - right, right]);
            }
            let (start, end) = (i as f32 * step, ((i + 1) as f32 * step).min(from as f32));
            let first = (start as usize).min(from - 1);
            let last = (end.ceil() as usize).clamp(first + 1, from);
            let shares = (first..last)
                .map(|n| ((n + 1) as f32).min(end) - (n as f32).max(start))
                .map(|share| share.max(0.0) / step)
                .collect();
            (first, shares)
        })
        .collect()
}
