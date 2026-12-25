//! Takes a small thing out of a photo and fills the place from what is around it.
//!
//! The hole is filled so that every small patch in it looks like some patch outside (Wexler, Shechtman
//! and Irani, "Space-Time Completion of Video", 2007), from a coarse copy up to the full size. The
//! patches are found with the random search of Barnes et al., "PatchMatch", 2009. The random numbers
//! are the same each time: a command has to give the same picture whenever it runs.

use crate::bitmap::{Area, Bitmap};
use crate::error::{ErrorCode, ImageError, Result};

/// Patches are 7 x 7.
const REACH: usize = 3;
/// Coarse copies are made until the hole is about this thin.
const THIN: f64 = 4.0;
/// How much of the surroundings is looked at, in widths of the hole.
const AROUND: f64 = 4.0;
/// How many patches the first guess compares for one pixel.
const TRIES: usize = 3000;
const NONE: u32 = u32::MAX;

type Pixel = [f32; 4];

struct Level {
    width: usize,
    height: usize,
    px: Vec<Pixel>,
    /// to be filled
    hole: Vec<bool>,
    /// middles of patches that lie wholly outside the hole
    sources: Vec<bool>,
    /// middles of patches that touch the hole, row by row
    targets: Vec<u32>,
    /// how much the patch around a target is worth: less the deeper it lies in the hole
    worth: Vec<f32>,
    /// for each target the middle of the patch it looks like, `NONE` elsewhere
    like: Vec<u32>,
}

/// `cover` says for each pixel of `area` how much of it goes, from 0 to 1. `width` is about how wide
/// the thing is across.
pub fn erase(b: &mut Bitmap, area: Area, cover: &[f32], width: f64) -> Result<()> {
    let margin = (width * AROUND).clamp(48.0, 320.0) as usize;
    let (left, top) = (area.x.saturating_sub(margin), area.y.saturating_sub(margin));
    let part = Area {
        x: left,
        y: top,
        width: (area.x + area.width + margin).min(b.width) - left,
        height: (area.y + area.height + margin).min(b.height) - top,
    };
    let mut whole = b.copy_area(part)?;
    let cover_at = |x: usize, y: usize| -> f32 {
        let (x, y) = (x + left, y + top);
        if x < area.x || y < area.y || x >= area.x + area.width || y >= area.y + area.height {
            return 0.0;
        }
        cover[(y - area.y) * area.width + x - area.x]
    };
    let px = whole
        .px
        .as_chunks::<4>()
        .0
        .iter()
        .map(|p| p.map(f32::from))
        .collect();
    let hole = (0..part.width * part.height)
        .map(|i| cover_at(i % part.width, i / part.width) > 0.0)
        .collect();

    let mut levels = vec![Level::new(part.width, part.height, px, hole)];
    if levels[0].targets.is_empty() {
        return Ok(());
    }
    if !levels[0].sources.contains(&true) {
        return Err(ImageError::new(
            ErrorCode::OutOfRange,
            "there is nothing around the place to fill it from; make it smaller",
        ));
    }
    let mut thick = width;
    while thick > THIN {
        let Some(half) = levels.last().and_then(Level::half) else {
            break;
        };
        levels.push(half);
        thick /= 2.0;
    }
    let mut random = Random(0x9E37_79B9);
    let coarsest = levels.len() - 1;
    levels[coarsest].fill_from_edge(&mut random);
    levels[coarsest].guess(None, &mut random);
    for at in (0..levels.len()).rev() {
        // the coarse copies are cheap and decide what goes where; the last ones only sharpen it
        let (rounds, sweeps, far) = if at == coarsest {
            (10, 4, usize::MAX)
        } else {
            (at.clamp(1, 5), 2, 16)
        };
        for _ in 0..rounds {
            levels[at].search(&mut random, sweeps, far);
            levels[at].vote();
        }
        if at > 0 {
            let (fine, coarse) = levels.split_at_mut(at);
            fine[at - 1].guess(Some(&coarse[0]), &mut random);
        }
    }

    for (i, (p, new)) in whole
        .px
        .as_chunks_mut::<4>()
        .0
        .iter_mut()
        .zip(&levels[0].px)
        .enumerate()
    {
        let over = cover_at(i % part.width, i / part.width);
        if over > 0.0 {
            for (c, n) in p.iter_mut().zip(new) {
                *c = (f32::from(*c) * (1.0 - over) + n * over + 0.5) as u8;
            }
        }
    }
    b.paste(&whole, part.x, part.y);
    Ok(())
}

/// Marks everything within `REACH` of a marked pixel, in a square.
fn grown(marked: &[bool], width: usize, height: usize) -> Vec<bool> {
    let mut rows = vec![false; marked.len()];
    for y in 0..height {
        for x in 0..width {
            let (a, b) = (x.saturating_sub(REACH), (x + REACH + 1).min(width));
            rows[y * width + x] = marked[y * width + a..y * width + b].contains(&true);
        }
    }
    (0..marked.len())
        .map(|i| {
            let (x, y) = (i % width, i / width);
            (y.saturating_sub(REACH)..(y + REACH + 1).min(height)).any(|y| rows[y * width + x])
        })
        .collect()
}

/// For each pixel how many steps it is from the outside of what is marked.
fn depths(marked: &[bool], width: usize, height: usize) -> Vec<i32> {
    let far = i32::MAX / 2;
    let mut depth: Vec<i32> = marked.iter().map(|m| if *m { far } else { 0 }).collect();
    for i in 0..depth.len() {
        let left = if i % width > 0 { depth[i - 1] } else { far };
        let above = if i >= width { depth[i - width] } else { far };
        depth[i] = depth[i].min(left.min(above) + 1);
    }
    for i in (0..depth.len()).rev() {
        let right = if i % width + 1 < width {
            depth[i + 1]
        } else {
            far
        };
        let below = if i / width + 1 < height {
            depth[i + width]
        } else {
            far
        };
        depth[i] = depth[i].min(right.min(below) + 1);
    }
    depth
}

impl Level {
    fn new(width: usize, height: usize, px: Vec<Pixel>, hole: Vec<bool>) -> Self {
        let near = grown(&hole, width, height);
        let inside = |i: usize| {
            let (x, y) = (i % width, i / width);
            x >= REACH && y >= REACH && x + REACH < width && y + REACH < height
        };
        let worth = depths(&hole, width, height)
            .into_iter()
            .map(|depth| 0.75f32.powi(depth.min(40)))
            .collect();
        Self {
            width,
            height,
            px,
            hole,
            worth,
            sources: (0..near.len()).map(|i| !near[i] && inside(i)).collect(),
            targets: (0..near.len())
                .filter(|i| near[*i])
                .map(|i| i as u32)
                .collect(),
            like: vec![NONE; near.len()],
        }
    }

    /// Half the size; `None` when nothing would be left to look at.
    fn half(&self) -> Option<Self> {
        let (width, height) = (self.width / 2, self.height / 2);
        if width.min(height) < 4 * REACH {
            return None;
        }
        let mut px = Vec::with_capacity(width * height);
        let mut hole = Vec::with_capacity(width * height);
        for y in 0..height {
            for x in 0..width {
                let at = 2 * y * self.width + 2 * x;
                let four = [at, at + 1, at + self.width, at + self.width + 1];
                hole.push(four.iter().any(|i| self.hole[*i]));
                px.push(mean(four.iter().map(|i| self.px[*i])));
            }
        }
        let half = Self::new(width, height, px, hole);
        half.sources.contains(&true).then_some(half)
    }

    /// The first guess, from the edge inwards: each pixel becomes the middle of the patch that fits
    /// best to what is known around it. Carrying the colours themselves inwards would leave a
    /// smear, and only the plainest patches look like a smear.
    fn fill_from_edge(&mut self, random: &mut Random) {
        let sources = self.all_sources();
        let mut open = self.hole.clone();
        loop {
            let edge: Vec<usize> = (0..open.len())
                .filter(|i| open[*i] && self.around(*i).any(|n| !open[n]))
                .collect();
            if edge.is_empty() {
                return;
            }
            for t in &edge {
                let tries = sources.len().min(TRIES);
                let first = random.below(sources.len() as u32) as usize;
                let stride = sources.len() / tries;
                let mut best = (f32::INFINITY, *t);
                for n in 0..tries {
                    let s = sources[(first + n * stride) % sources.len()] as usize;
                    let d = self.difference(*t, s, best.0, Some(&open));
                    if d < best.0 {
                        best = (d, s);
                    }
                }
                self.px[*t] = self.px[best.1];
            }
            for t in edge {
                open[t] = false;
            }
        }
    }

    fn all_sources(&self) -> Vec<u32> {
        (0..self.sources.len())
            .filter(|i| self.sources[*i])
            .map(|i| i as u32)
            .collect()
    }

    fn around(&self, i: usize) -> impl Iterator<Item = usize> + use<> {
        let (width, height) = (self.width, self.height);
        let (x, y) = (i % width, i / width);
        (y.saturating_sub(1)..(y + 2).min(height)).flat_map(move |y| {
            (x.saturating_sub(1)..(x + 2).min(width)).map(move |x| y * width + x)
        })
    }

    /// Takes over what the coarse copy found, or starts with any patch.
    fn guess(&mut self, coarse: Option<&Self>, random: &mut Random) {
        let sources = self.all_sources();
        for t in self.targets.clone() {
            let (x, y) = (t as usize % self.width, t as usize / self.width);
            let found = coarse.and_then(|c| {
                let at = (y / 2).min(c.height - 1) * c.width + (x / 2).min(c.width - 1);
                let like = c.like[at];
                if like == NONE {
                    return None;
                }
                let (u, v) = (like as usize % c.width, like as usize / c.width);
                let s = (2 * v + y % 2) * self.width + 2 * u + x % 2;
                self.sources
                    .get(s)
                    .is_some_and(|ok| *ok)
                    .then_some(s as u32)
            });
            self.like[t as usize] =
                found.unwrap_or_else(|| sources[random.below(sources.len() as u32) as usize]);
        }
        if let Some(c) = coarse {
            for i in (0..self.hole.len()).filter(|i| self.hole[*i]) {
                let (x, y) = (i % self.width, i / self.width);
                self.px[i] = c.px[(y / 2).min(c.height - 1) * c.width + (x / 2).min(c.width - 1)];
            }
        }
    }

    /// How different the patches around `t` and `s` are, without the pixels in `open`; stops
    /// counting above `most`.
    fn difference(&self, t: usize, s: usize, most: f32, open: Option<&[bool]>) -> f32 {
        let (tx, ty) = (t % self.width, t / self.width);
        let (from_x, to_x) = (tx.saturating_sub(REACH), (tx + REACH + 1).min(self.width));
        let (from_y, to_y) = (ty.saturating_sub(REACH), (ty + REACH + 1).min(self.height));
        let mut sum = 0.0;
        for y in from_y..to_y {
            let row = y * self.width;
            // the patch around `s` lies wholly inside, so this does not go below zero
            let other = (s / self.width + y - ty) * self.width + s % self.width + from_x - tx;
            let pairs = self.px[row + from_x..row + to_x]
                .iter()
                .zip(&self.px[other..]);
            for (i, (a, b)) in pairs.enumerate() {
                if open.is_some_and(|open| open[row + from_x + i]) {
                    continue;
                }
                for (p, q) in a.iter().zip(b) {
                    sum += (p - q) * (p - q);
                }
            }
            if sum > most {
                return f32::INFINITY;
            }
        }
        sum
    }

    /// Looks for a better patch for every target: next to what its neighbours found, and at random
    /// ever nearer to its own.
    fn search(&mut self, random: &mut Random, sweeps: usize, far: usize) {
        let (width, height) = (self.width as i64, self.height as i64);
        for sweep in 0..sweeps {
            let backwards = sweep % 2 == 1;
            let step: i64 = if backwards { 1 } else { -1 };
            for n in 0..self.targets.len() {
                let t = if backwards {
                    self.targets[self.targets.len() - 1 - n]
                } else {
                    self.targets[n]
                } as usize;
                let mut best = self.like[t] as usize;
                let mut least = self.difference(t, best, f32::INFINITY, None);
                let mut consider = |level: &Self, s: i64| {
                    if s >= 0 && level.sources.get(s as usize).is_some_and(|ok| *ok) {
                        let d = level.difference(t, s as usize, least, None);
                        if d < least {
                            (least, best) = (d, s as usize);
                        }
                    }
                };
                for by in [step, step * width] {
                    let neighbour = t as i64 + by;
                    let like = usize::try_from(neighbour)
                        .ok()
                        .and_then(|i| self.like.get(i))
                        .copied()
                        .unwrap_or(NONE);
                    if like != NONE {
                        consider(self, i64::from(like) - by);
                    }
                }
                let mut radius = width.max(height).min(far.min(1 << 20) as i64);
                let middle = self.like[t] as i64;
                while radius >= 1 {
                    let mut near = |at: i64, end: i64| {
                        let (low, high) = ((at - radius).max(0), (at + radius).min(end - 1));
                        low + i64::from(random.below((high - low + 1) as u32))
                    };
                    let x = near(middle % width, width);
                    let y = near(middle / width, height);
                    consider(self, y * width + x);
                    radius /= 2;
                }
                self.like[t] = best as u32;
            }
        }
    }

    /// Every pixel of the hole becomes what the patches over it say, the likelier ones more.
    fn vote(&mut self) {
        let differences: Vec<f32> = self
            .targets
            .iter()
            .map(|t| {
                self.difference(
                    *t as usize,
                    self.like[*t as usize] as usize,
                    f32::INFINITY,
                    None,
                )
            })
            .collect();
        let mut sorted = differences.clone();
        let usual = sorted.len() / 4;
        let (_, usual, _) = sorted.select_nth_unstable_by(usual, f32::total_cmp);
        let spread = usual.max(1.0) / 2.0;
        let mut sums = vec![([0.0f32; 4], 0.0f32); self.px.len()];
        for (t, difference) in self.targets.iter().zip(&differences) {
            let (t, s) = (*t as usize, self.like[*t as usize] as usize);
            let weight = (-difference / spread).exp().max(1e-6) * self.worth[t];
            let (tx, ty) = (t % self.width, t / self.width);
            for y in ty.saturating_sub(REACH)..(ty + REACH + 1).min(self.height) {
                for x in tx.saturating_sub(REACH)..(tx + REACH + 1).min(self.width) {
                    let i = y * self.width + x;
                    if self.hole[i] {
                        let from = (s / self.width + y - ty) * self.width + s % self.width + x - tx;
                        let (sum, all) = &mut sums[i];
                        for (a, b) in sum.iter_mut().zip(self.px[from]) {
                            *a += b * weight;
                        }
                        *all += weight;
                    }
                }
            }
        }
        for (p, (sum, all)) in self.px.iter_mut().zip(sums) {
            if all > 0.0 {
                *p = sum.map(|v| v / all);
            }
        }
    }
}

fn mean(pixels: impl Iterator<Item = Pixel>) -> Pixel {
    let (mut sum, mut count) = ([0.0f32; 4], 0.0f32);
    for p in pixels {
        for (a, b) in sum.iter_mut().zip(p) {
            *a += b;
        }
        count += 1.0;
    }
    sum.map(|v| v / count)
}

struct Random(u32);

impl Random {
    fn below(&mut self, end: u32) -> u32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 % end.max(1)
    }
}
