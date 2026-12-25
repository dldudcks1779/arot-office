//! The YuNet face detector (`model/`, MIT): its file as published, and the arithmetic to run it.
//!
//! Only this one network is understood. Its layers are always a 1x1 convolution followed by a 3x3
//! one per channel, so there is no general engine here, just those two and what joins them.

use crate::error::{ErrorCode, ImageError, Result};
use std::collections::BTreeMap;
use std::sync::OnceLock;

static FILE: &[u8] = include_bytes!("../model/face_detection_yunet_2023mar.onnx");

/// The picture's sides must be a multiple of this: the coarsest level is that much smaller.
pub const STRIDE: usize = 32;

/// `channels` planes of `width` x `height`, one after another.
#[derive(Debug)]
pub struct Planes {
    pub channels: usize,
    pub width: usize,
    pub height: usize,
    pub data: Vec<f32>,
}

impl Planes {
    pub fn new(channels: usize, width: usize, height: usize) -> Result<Self> {
        let len = channels * width * height;
        let mut data = Vec::new();
        data.try_reserve_exact(len)
            .map_err(|_| ImageError::out_of_memory())?;
        data.resize(len, 0.0);
        Ok(Self {
            channels,
            width,
            height,
            data,
        })
    }

    pub fn row(&self, channel: usize, y: usize) -> &[f32] {
        let at = (channel * self.height + y) * self.width;
        &self.data[at..at + self.width]
    }

    pub fn row_mut(&mut self, channel: usize, y: usize) -> &mut [f32] {
        let at = (channel * self.height + y) * self.width;
        &mut self.data[at..at + self.width]
    }

    fn relu(mut self) -> Self {
        for v in &mut self.data {
            *v = v.max(0.0);
        }
        self
    }
}

/// What the network says about one grid of places: each value is per place, in reading order.
#[derive(Debug)]
pub struct Level {
    pub stride: usize,
    pub width: usize,
    pub class: Vec<f32>,
    pub object: Vec<f32>,
    /// Four planes: centre x and y, then width and height as logarithms.
    pub place: Planes,
}

/// A 1x1 convolution and the 3x3 one per channel that follows it.
struct Pair {
    inputs: usize,
    point: Vec<f32>,
    point_bias: Vec<f32>,
    depth: Vec<f32>,
    depth_bias: Vec<f32>,
}

struct Head {
    class: Pair,
    object: Pair,
    place: Pair,
}

struct Net {
    stem: Vec<f32>,
    stem_bias: Vec<f32>,
    /// By resolution: the picture is halved between two stages.
    stages: Vec<Vec<Pair>>,
    /// For strides 8, 16 and 32.
    joins: [Pair; 3],
    heads: [Head; 3],
}

type Weights = BTreeMap<String, Vec<f32>>;

fn unreadable() -> ImageError {
    ImageError::new(ErrorCode::Damaged, "the face model cannot be read")
}

/// Protocol buffer fields: (number, bytes of a length-delimited field or of a plain number).
struct Fields<'a>(&'a [u8]);

fn varint(bytes: &mut &[u8]) -> Option<u64> {
    let mut value = 0;
    for shift in (0..64).step_by(7) {
        let (&byte, rest) = bytes.split_first()?;
        *bytes = rest;
        value |= u64::from(byte & 0x7f) << shift;
        if byte & 0x80 == 0 {
            return Some(value);
        }
    }
    None
}

impl<'a> Iterator for Fields<'a> {
    type Item = (u64, &'a [u8]);

    fn next(&mut self) -> Option<Self::Item> {
        let key = varint(&mut self.0)?;
        let len = match key & 7 {
            0 => {
                let before = self.0;
                varint(&mut self.0)?;
                let len = before.len() - self.0.len();
                self.0 = before;
                len
            }
            1 => 8,
            2 => usize::try_from(varint(&mut self.0)?).ok()?,
            5 => 4,
            _ => return None,
        };
        let (value, rest) = self.0.split_at_checked(len)?;
        self.0 = rest;
        Some((key >> 3, value))
    }
}

/// The named number tables of an ONNX file: model.graph (7), graph.initializer (5).
fn weights(file: &[u8]) -> Option<Weights> {
    let (_, graph) = Fields(file).find(|(number, _)| *number == 7)?;
    let mut all = Weights::new();
    for (_, tensor) in Fields(graph).filter(|(number, _)| *number == 5) {
        let (mut name, mut values) = (None, None);
        for (number, value) in Fields(tensor) {
            match number {
                8 => name = Some(String::from_utf8(value.to_vec()).ok()?),
                // plain floats, or the same as raw bytes
                4 | 9 => {
                    let (floats, _) = value.as_chunks::<4>();
                    values = Some(floats.iter().map(|b| f32::from_le_bytes(*b)).collect());
                }
                _ => {}
            }
        }
        if let (Some(name), Some(values)) = (name, values) {
            all.insert(name, values);
        }
    }
    Some(all)
}

impl Net {
    fn read(file: &[u8]) -> Option<Self> {
        let mut all = weights(file)?;
        let mut pair = |point: &str, depth: &str, depth_bias: &str| -> Option<Pair> {
            let p = Pair {
                point: all.remove(&format!("{point}.weight"))?,
                point_bias: all.remove(&format!("{point}.bias"))?,
                depth: all.remove(depth)?,
                depth_bias: all.remove(depth_bias)?,
                inputs: 0,
            };
            let outputs = p.point_bias.len();
            let fits = outputs > 0
                && p.point.len().is_multiple_of(outputs)
                && p.depth.len() == outputs * 9
                && p.depth_bias.len() == outputs;
            fits.then(|| Pair {
                inputs: p.point.len() / outputs,
                ..p
            })
        };
        // The export folded batch normalisation into these and gave them numbers for names.
        let mut body =
            |point: &str, depth: u32| pair(point, &depth.to_string(), &(depth + 1).to_string());
        let stages = vec![
            vec![body("backbone.model0.conv2.conv1", 423)?],
            vec![
                body("backbone.model1.conv1.conv1", 426)?,
                body("backbone.model1.conv2.conv1", 429)?,
                body("backbone.model2.conv1.conv1", 432)?,
                body("backbone.model2.conv2.conv1", 435)?,
            ],
            vec![
                body("backbone.model3.conv1.conv1", 438)?,
                body("backbone.model3.conv2.conv1", 441)?,
            ],
            vec![
                body("backbone.model4.conv1.conv1", 444)?,
                body("backbone.model4.conv2.conv1", 447)?,
            ],
            vec![
                body("backbone.model5.conv1.conv1", 450)?,
                body("backbone.model5.conv2.conv1", 453)?,
            ],
        ];
        let joins = [
            body("neck.lateral_convs.0.conv1", 462)?,
            body("neck.lateral_convs.1.conv1", 459)?,
            body("neck.lateral_convs.2.conv1", 456)?,
        ];
        let mut head = |level: usize| -> Option<Head> {
            let mut part = |what: &str| {
                let name = format!("bbox_head.multi_level_{what}.{level}");
                pair(
                    &format!("{name}.conv1"),
                    &format!("{name}.conv2.weight"),
                    &format!("{name}.conv2.bias"),
                )
            };
            Some(Head {
                class: part("cls")?,
                object: part("obj")?,
                place: part("bbox")?,
            })
        };
        let heads = [head(0)?, head(1)?, head(2)?];
        let stem = all.remove("420").filter(|w| w.len() == 16 * 3 * 9)?;
        let stem_bias = all.remove("421").filter(|b| b.len() == 16)?;
        Some(Self {
            stem,
            stem_bias,
            stages,
            joins,
            heads,
        })
    }
}

/// `out += a * w`, the step everything here is made of.
fn add_scaled(out: &mut [f32], a: &[f32], w: f32) {
    for (o, a) in out.iter_mut().zip(a) {
        *o += a * w;
    }
}

/// The first layer: 3x3 over all three colours, every second place.
fn stem(net: &Net, input: &Planes) -> Result<Planes> {
    let mut out = Planes::new(net.stem_bias.len(), input.width / 2, input.height / 2)?;
    let width = out.width;
    // the columns left of, at and right of each place, pulled apart once for all 16 outputs
    let mut columns = vec![0.0; 3 * 3 * 3 * width];
    for y in 0..out.height {
        for c in 0..3 {
            for ky in 0..3 {
                let at = (c * 3 + ky) * 3 * width;
                let part = &mut columns[at..at + 3 * width];
                match (y * 2 + ky)
                    .checked_sub(1)
                    .filter(|row| *row < input.height)
                {
                    None => part.fill(0.0),
                    Some(row) => {
                        let row = input.row(c, row);
                        for x in 0..width {
                            part[x] = if x > 0 { row[x * 2 - 1] } else { 0.0 };
                            part[width + x] = row[x * 2];
                            part[width * 2 + x] = row[x * 2 + 1];
                        }
                    }
                }
            }
        }
        for (c, bias) in net.stem_bias.iter().enumerate() {
            let out = out.row_mut(c, y);
            out.fill(*bias);
            for (column, w) in columns.chunks_exact(width).zip(&net.stem[c * 27..]) {
                add_scaled(out, column, *w);
            }
        }
    }
    Ok(out)
}

impl Pair {
    fn run(&self, input: &Planes) -> Result<Planes> {
        let mixed = self.mix(input)?;
        self.spread(&mixed)
    }

    /// Each output is a weighted sum of all inputs at the same place.
    fn mix(&self, input: &Planes) -> Result<Planes> {
        if input.channels != self.inputs {
            return Err(unreadable());
        }
        let mut out = Planes::new(self.point_bias.len(), input.width, input.height)?;
        for y in 0..input.height {
            for (c, bias) in self.point_bias.iter().enumerate() {
                let weights = &self.point[c * self.inputs..(c + 1) * self.inputs];
                let out = out.row_mut(c, y);
                out.fill(*bias);
                // four at a time: the output row is read and written a quarter as often
                let (fours, rest) = weights.as_chunks::<4>();
                for (i, w) in fours.iter().enumerate() {
                    let row = |n: usize| input.row(i * 4 + n, y);
                    let (a, b, c, d) = (row(0), row(1), row(2), row(3));
                    for ((((o, a), b), c), d) in out.iter_mut().zip(a).zip(b).zip(c).zip(d) {
                        *o += a * w[0] + b * w[1] + c * w[2] + d * w[3];
                    }
                }
                for (i, w) in rest.iter().enumerate() {
                    add_scaled(out, input.row(fours.len() * 4 + i, y), *w);
                }
            }
        }
        Ok(out)
    }

    /// 3x3 within each channel. Outside the picture everything is zero.
    fn spread(&self, input: &Planes) -> Result<Planes> {
        let (w, h) = (input.width, input.height);
        let mut out = Planes::new(input.channels, w, h)?;
        let nothing = vec![0.0; w];
        for (c, bias) in self.depth_bias.iter().enumerate() {
            let (kernel, _) = self.depth[c * 9..].as_chunks::<3>();
            for y in 0..h {
                let rows = [
                    y.checked_sub(1).map_or(&nothing[..], |y| input.row(c, y)),
                    input.row(c, y),
                    if y + 1 < h {
                        input.row(c, y + 1)
                    } else {
                        &nothing
                    },
                ];
                let out = out.row_mut(c, y);
                out.fill(*bias);
                for (row, k) in rows.iter().zip(kernel) {
                    add_scaled(&mut out[1..], row, k[0]);
                    add_scaled(out, row, k[1]);
                    add_scaled(out, &row[1..], k[2]);
                }
            }
        }
        Ok(out)
    }
}

/// The largest of every 2x2.
fn halve(input: &Planes) -> Result<Planes> {
    let mut out = Planes::new(input.channels, input.width / 2, input.height / 2)?;
    for c in 0..input.channels {
        for y in 0..out.height {
            let (top, bottom) = (input.row(c, y * 2), input.row(c, y * 2 + 1));
            let pairs = top.as_chunks::<2>().0.iter().zip(bottom.as_chunks::<2>().0);
            for (o, (t, b)) in out.row_mut(c, y).iter_mut().zip(pairs) {
                *o = t[0].max(t[1]).max(b[0]).max(b[1]);
            }
        }
    }
    Ok(out)
}

/// Adds the coarser level, each of its places spread over four.
fn add_doubled(fine: &mut Planes, coarse: &Planes) {
    for c in 0..fine.channels {
        for y in 0..fine.height {
            let from = coarse.row(c, y / 2);
            let (pairs, _) = fine.row_mut(c, y).as_chunks_mut::<2>();
            for (pair, v) in pairs.iter_mut().zip(from) {
                pair[0] += v;
                pair[1] += v;
            }
        }
    }
}

fn squash(planes: Planes) -> Vec<f32> {
    let mut data = planes.data;
    for v in &mut data {
        *v = 1.0 / (1.0 + (-*v).exp());
    }
    data
}

/// Runs the network on blue, green and red planes with values from 0 to 255.
pub fn run(input: &Planes) -> Result<[Level; 3]> {
    static NET: OnceLock<Option<Net>> = OnceLock::new();
    let net = NET
        .get_or_init(|| Net::read(FILE))
        .as_ref()
        .ok_or_else(unreadable)?;
    if input.channels != 3
        || !input.width.is_multiple_of(STRIDE)
        || !input.height.is_multiple_of(STRIDE)
    {
        return Err(ImageError::new(
            ErrorCode::OutOfRange,
            "the face model needs three planes with sides that are a multiple of 32",
        ));
    }
    let mut x = stem(net, input)?.relu();
    let mut features = Vec::new();
    for (i, stage) in net.stages.iter().enumerate() {
        if i > 0 {
            x = halve(&x)?;
        }
        for pair in stage {
            x = pair.run(&x)?.relu();
        }
        // strides 2 and 4 are too fine to be read out
        if i == 2 || i == 3 {
            let mut kept = Planes::new(x.channels, x.width, x.height)?;
            kept.data.copy_from_slice(&x.data);
            features.push(kept);
        }
    }
    let [mut fine, mut middle] = <[Planes; 2]>::try_from(features).map_err(|_| unreadable())?;
    let coarse = net.joins[2].run(&x)?.relu();
    add_doubled(&mut middle, &coarse);
    let middle = net.joins[1].run(&middle)?.relu();
    add_doubled(&mut fine, &middle);
    let fine = net.joins[0].run(&fine)?.relu();

    let read = |head: &Head, at: &Planes, stride: usize| -> Result<Level> {
        Ok(Level {
            stride,
            width: at.width,
            class: squash(head.class.run(at)?),
            object: squash(head.object.run(at)?),
            place: head.place.run(at)?,
        })
    };
    Ok([
        read(&net.heads[0], &fine, 8)?,
        read(&net.heads[1], &middle, 16)?,
        read(&net.heads[2], &coarse, 32)?,
    ])
}
