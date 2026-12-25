//! The edit commands. A click in the app, an AI tool call and a script all send the same JSON.

use crate::bitmap::{Area, Bitmap, Rect, make_mut};
use crate::cutout::remove_background;
use crate::document::{Document, Layer, draw};
use crate::erase::erase;
use crate::error::{ErrorCode, ImageError, Result};
use crate::{filters, geometry, stroke};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::Arc;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Axis {
    Horizontal,
    Vertical,
}

/// Where a brush went, in picture coordinates.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Path {
    pub points: Vec<[f64; 2]>,
    pub width: f64,
}

/// Colour commands change `layer` (the photo when left out), inside `region` (all of it when left
/// out). `region` is in picture coordinates.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "op",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Command {
    Crop {
        x: i64,
        y: i64,
        width: i64,
        height: i64,
    },
    /// Clockwise. Other than quarter turns, the canvas grows and its corners are transparent.
    Rotate {
        degrees: f64,
    },
    /// Turns by -45 to 45 degrees and cuts the empty corners off.
    Straighten {
        degrees: f64,
    },
    Flip {
        axis: Axis,
    },
    Resize {
        width: i64,
        height: i64,
    },
    BrightnessContrast {
        #[serde(default)]
        brightness: f64,
        #[serde(default)]
        contrast: f64,
        layer: Option<u32>,
        region: Option<Rect>,
    },
    HueSaturation {
        #[serde(default)]
        hue: f64,
        #[serde(default)]
        saturation: f64,
        #[serde(default)]
        lightness: f64,
        layer: Option<u32>,
        region: Option<Rect>,
    },
    Temperature {
        amount: f64,
        layer: Option<u32>,
        region: Option<Rect>,
    },
    Gamma {
        value: f64,
        layer: Option<u32>,
        region: Option<Rect>,
    },
    AutoLevels {
        layer: Option<u32>,
        region: Option<Rect>,
    },
    Grayscale {
        layer: Option<u32>,
        region: Option<Rect>,
    },
    Sepia {
        layer: Option<u32>,
        region: Option<Rect>,
    },
    Invert {
        layer: Option<u32>,
        region: Option<Rect>,
    },
    Sharpen {
        amount: f64,
        layer: Option<u32>,
        region: Option<Rect>,
    },
    Blur {
        radius: f64,
        layer: Option<u32>,
        region: Option<Rect>,
    },
    /// With a `path` only what the brush passed over. The blocks then lie on one grid for the whole
    /// picture, so that a second pass beside the first one fits to it.
    Mosaic {
        block_size: i64,
        layer: Option<u32>,
        region: Option<Rect>,
        path: Option<Path>,
    },
    /// Takes a small thing out and fills the place from what is around it: under the brush, or in a
    /// region.
    Erase {
        path: Option<Path>,
        region: Option<Rect>,
        layer: Option<u32>,
    },
    RemoveBackground {
        #[serde(default = "default_tolerance")]
        tolerance: f64,
        layer: Option<u32>,
    },
    /// Puts a bitmap handed over as a resource on top.
    AddLayer {
        resource: u32,
        #[serde(default)]
        x: i64,
        #[serde(default)]
        y: i64,
        #[serde(default)]
        name: String,
        #[serde(default = "full")]
        opacity: f64,
        meta: Option<String>,
    },
    /// Changes only what is given. A new `resource` without `meta` drops the old `meta`.
    UpdateLayer {
        layer: u32,
        x: Option<i64>,
        y: Option<i64>,
        name: Option<String>,
        visible: Option<bool>,
        opacity: Option<f64>,
        resource: Option<u32>,
        meta: Option<String>,
    },
    /// Draws a bitmap handed over as a resource into the photo (or `layer`) for good, so later
    /// colour commands change it too. What sticks out is cut off.
    Stamp {
        resource: u32,
        x: i64,
        y: i64,
        layer: Option<u32>,
    },
    /// Draws a line through `points` into the photo (or `layer`) for good, with round ends.
    /// `color` is written like `#ff0000`. Below an `opacity` of 1 it works as a highlighter.
    Stroke {
        points: Vec<[f64; 2]>,
        width: f64,
        color: String,
        #[serde(default = "full")]
        opacity: f64,
        layer: Option<u32>,
    },
    DeleteLayer {
        layer: u32,
    },
    /// `to` counts from the bottom, starting at 0.
    MoveLayer {
        layer: u32,
        to: usize,
    },
    Flatten {},
}

/// The tolerance the cutout dialogs of the other editors start with.
fn default_tolerance() -> f64 {
    30.0
}

fn full() -> f64 {
    1.0
}

pub type Resources = BTreeMap<u32, Arc<Bitmap>>;

/// `scale` is below 1 when commands run on a reduced copy for a preview: lengths in the commands
/// stay in full-size pixels and shrink here.
pub struct Context<'a> {
    pub resources: &'a Resources,
    pub scale: f64,
}

impl Context<'_> {
    fn at(&self, v: i64) -> i64 {
        if self.scale == 1.0 {
            return v;
        }
        (v as f64 * self.scale).round() as i64
    }

    fn length(&self, v: usize) -> usize {
        self.at(v as i64).max(1) as usize
    }

    fn rect(&self, r: Rect) -> Rect {
        if self.scale == 1.0 {
            return r;
        }
        let (x, y) = (self.at(r.x), self.at(r.y));
        Rect {
            x,
            y,
            width: (self.at(r.x.saturating_add(r.width)) - x).max(1),
            height: (self.at(r.y.saturating_add(r.height)) - y).max(1),
        }
    }

    /// The points of a stroke, counted from the corner of `layer`.
    fn path(&self, points: &[[f64; 2]], layer: &Layer) -> Result<Vec<[f64; 2]>> {
        if points.is_empty() {
            return Err(ImageError::new(
                ErrorCode::InvalidCommand,
                "a stroke needs at least one point",
            ));
        }
        let (x, y) = (layer.x as f64, layer.y as f64);
        Ok(points
            .iter()
            .map(|p| [p[0] * self.scale - x, p[1] * self.scale - y])
            .collect())
    }

    fn resource(&self, id: u32) -> Result<Arc<Bitmap>> {
        let whole = self.resources.get(&id).ok_or_else(|| {
            ImageError::new(
                ErrorCode::UnknownResource,
                format!("no picture was handed over as resource {id}"),
            )
        })?;
        if self.scale == 1.0 {
            return Ok(Arc::clone(whole));
        }
        geometry::resize(whole, self.length(whole.width), self.length(whole.height)).map(Arc::new)
    }
}

fn range(name: &str, value: f64, low: f64, high: f64) -> Result<f64> {
    if (low..=high).contains(&value) {
        return Ok(value);
    }
    Err(ImageError::new(
        ErrorCode::OutOfRange,
        format!("{name} is {value}; it goes from {low} to {high}"),
    ))
}

fn rgb(text: &str) -> Result<[u8; 3]> {
    text.strip_prefix('#')
        .filter(|hex| hex.len() == 6 && hex.is_ascii())
        .and_then(|hex| u32::from_str_radix(hex, 16).ok())
        .map(|v| [(v >> 16) as u8, (v >> 8) as u8, v as u8])
        .ok_or_else(|| {
            ImageError::new(
                ErrorCode::InvalidCommand,
                format!("color is {text}; it is written like #ff0000"),
            )
        })
}

/// What JPEG can store on one side.
const MAX_SIDE: usize = 65_535;

fn side(name: &str, value: i64) -> Result<usize> {
    usize::try_from(value)
        .ok()
        .filter(|v| (1..=MAX_SIDE).contains(v))
        .ok_or_else(|| {
            ImageError::new(
                ErrorCode::OutOfRange,
                format!("{name} is {value}; it goes from 1 to {MAX_SIDE}"),
            )
        })
}

impl Command {
    /// The handed-over bitmap this command needs, so the session keeps it.
    pub fn resource(&self) -> Option<u32> {
        match self {
            Self::AddLayer { resource, .. } | Self::Stamp { resource, .. } => Some(*resource),
            Self::UpdateLayer { resource, .. } => *resource,
            _ => None,
        }
    }

    pub fn apply(&self, doc: &mut Document, ctx: &Context<'_>) -> Result<()> {
        match self {
            Self::Crop {
                x,
                y,
                width,
                height,
            } => crop(
                doc,
                ctx.rect(Rect {
                    x: *x,
                    y: *y,
                    width: *width,
                    height: *height,
                }),
            ),
            Self::Rotate { degrees } => rotate(doc, range("degrees", *degrees, -360.0, 360.0)?),
            Self::Straighten { degrees } => {
                straighten(doc, range("degrees", *degrees, -45.0, 45.0)?)
            }
            Self::Flip { axis } => flip(doc, *axis),
            Self::Resize { width, height } => {
                let (width, height) = (side("width", *width)?, side("height", *height)?);
                resize(doc, ctx.length(width), ctx.length(height))
            }
            Self::BrightnessContrast {
                brightness,
                contrast,
                layer,
                region,
            } => {
                let brightness = range("brightness", *brightness, -100.0, 100.0)?;
                let contrast = range("contrast", *contrast, -100.0, 100.0)?;
                paint(doc, ctx, *layer, *region, |b| {
                    filters::brightness_contrast(b, brightness, contrast);
                })
            }
            Self::HueSaturation {
                hue,
                saturation,
                lightness,
                layer,
                region,
            } => {
                let hue = range("hue", *hue, -180.0, 180.0)?;
                let saturation = range("saturation", *saturation, -100.0, 100.0)?;
                let lightness = range("lightness", *lightness, -100.0, 100.0)?;
                paint(doc, ctx, *layer, *region, |b| {
                    filters::hue_saturation(b, hue, saturation, lightness);
                })
            }
            Self::Temperature {
                amount,
                layer,
                region,
            } => {
                let amount = range("amount", *amount, -100.0, 100.0)?;
                paint(doc, ctx, *layer, *region, |b| {
                    filters::temperature(b, amount);
                })
            }
            Self::Gamma {
                value,
                layer,
                region,
            } => {
                let value = range("value", *value, 0.1, 10.0)?;
                paint(doc, ctx, *layer, *region, |b| filters::gamma(b, value))
            }
            Self::AutoLevels { layer, region } => {
                paint(doc, ctx, *layer, *region, filters::auto_levels)
            }
            Self::Grayscale { layer, region } => {
                paint(doc, ctx, *layer, *region, filters::grayscale)
            }
            Self::Sepia { layer, region } => paint(doc, ctx, *layer, *region, filters::sepia),
            Self::Invert { layer, region } => paint(doc, ctx, *layer, *region, filters::invert),
            Self::Sharpen {
                amount,
                layer,
                region,
            } => {
                let amount = range("amount", *amount, 0.0, 10.0)?;
                paint(doc, ctx, *layer, *region, |b| filters::sharpen(b, amount))
            }
            Self::Blur {
                radius,
                layer,
                region,
            } => {
                let radius = range("radius", *radius, 0.0, 500.0)? * ctx.scale;
                paint(doc, ctx, *layer, *region, |b| filters::blur(b, radius))
            }
            Self::Mosaic {
                block_size,
                layer,
                region,
                path,
            } => {
                let block = ctx.length(side("blockSize", *block_size)?);
                if let Some(path) = path {
                    return mosaic_along(doc, ctx, *layer, path, block);
                }
                paint(doc, ctx, *layer, *region, |b| filters::mosaic(b, block))
            }
            Self::Erase {
                path,
                region,
                layer,
            } => {
                let at = target(doc, *layer)?;
                let layer = &mut doc.layers[at];
                let (area, cover, width) = if let Some(path) = path {
                    let (area, cover) = brushed(ctx, path, layer)?;
                    (area, cover, path.width * ctx.scale)
                } else if let Some(region) = region {
                    let area = inside(ctx.rect(*region), layer)?;
                    let cover = vec![1.0; area.width * area.height];
                    (area, cover, area.width.min(area.height) as f64)
                } else {
                    return Err(ImageError::new(
                        ErrorCode::InvalidCommand,
                        "erase needs a path or a region",
                    ));
                };
                erase(make_mut(&mut layer.bitmap)?, area, &cover, width)
            }
            Self::RemoveBackground { tolerance, layer } => {
                let tolerance = range("tolerance", *tolerance, 0.0, 100.0)?;
                let at = target(doc, *layer)?;
                remove_background(make_mut(&mut doc.layers[at].bitmap)?, tolerance)?;
                Ok(())
            }
            Self::AddLayer {
                resource,
                x,
                y,
                name,
                opacity,
                meta,
            } => {
                let opacity = range("opacity", *opacity, 0.0, 1.0)?;
                let bitmap = ctx.resource(*resource)?;
                doc.layers.push(Layer {
                    id: doc.next_id,
                    name: name.clone(),
                    visible: true,
                    opacity,
                    x: ctx.at(*x),
                    y: ctx.at(*y),
                    bitmap,
                    meta: meta.clone(),
                });
                doc.next_id += 1;
                Ok(())
            }
            Self::UpdateLayer {
                layer,
                x,
                y,
                name,
                visible,
                opacity,
                resource,
                meta,
            } => {
                let at = doc.position(*layer)?;
                let opacity = opacity.map(|v| range("opacity", v, 0.0, 1.0)).transpose()?;
                let bitmap = resource.map(|id| ctx.resource(id)).transpose()?;
                let layer = &mut doc.layers[at];
                if let Some(bitmap) = bitmap {
                    layer.bitmap = bitmap;
                    layer.meta = None;
                }
                layer.x = x.map_or(layer.x, |v| ctx.at(v));
                layer.y = y.map_or(layer.y, |v| ctx.at(v));
                layer.visible = visible.unwrap_or(layer.visible);
                layer.opacity = opacity.unwrap_or(layer.opacity);
                if let Some(name) = name {
                    layer.name.clone_from(name);
                }
                if meta.is_some() {
                    layer.meta.clone_from(meta);
                }
                Ok(())
            }
            Self::Stamp {
                resource,
                x,
                y,
                layer,
            } => {
                let at = target(doc, *layer)?;
                let bitmap = ctx.resource(*resource)?;
                let layer = &mut doc.layers[at];
                let (x, y) = (ctx.at(*x) - layer.x, ctx.at(*y) - layer.y);
                draw(make_mut(&mut layer.bitmap)?, &bitmap, x, y, 1.0);
                Ok(())
            }
            Self::Stroke {
                points,
                width,
                color,
                opacity,
                layer,
            } => {
                let color = rgb(color)?;
                let width = brush_width(*width)? * ctx.scale;
                let opacity = range("opacity", *opacity, 0.0, 1.0)?;
                let at = target(doc, *layer)?;
                let layer = &mut doc.layers[at];
                let path = ctx.path(points, layer)?;
                stroke::paint(make_mut(&mut layer.bitmap)?, &path, width, color, opacity);
                Ok(())
            }
            Self::DeleteLayer { layer } => {
                let at = doc.position(*layer)?;
                if doc.layers.len() == 1 {
                    return Err(ImageError::new(
                        ErrorCode::InvalidCommand,
                        "the only layer cannot be deleted; hide it instead",
                    ));
                }
                doc.layers.remove(at);
                Ok(())
            }
            Self::MoveLayer { layer, to } => {
                let at = doc.position(*layer)?;
                let top = doc.layers.len() - 1;
                if *to > top {
                    return Err(ImageError::new(
                        ErrorCode::OutOfRange,
                        format!("to is {to}; it goes from 0 to {top}"),
                    ));
                }
                let moved = doc.layers.remove(at);
                doc.layers.insert(*to, moved);
                Ok(())
            }
            Self::Flatten {} => {
                let bitmap = doc.composite()?;
                doc.layers.truncate(1);
                let photo = &mut doc.layers[0];
                photo.bitmap = bitmap;
                (photo.x, photo.y) = (0, 0);
                (photo.opacity, photo.visible) = (1.0, true);
                photo.meta = None;
                Ok(())
            }
        }
    }
}

fn target(doc: &Document, layer: Option<u32>) -> Result<usize> {
    layer.map_or(Ok(0), |id| doc.position(id))
}

/// The part of `layer` a region of the picture covers.
fn inside(mut region: Rect, layer: &Layer) -> Result<Area> {
    region.x = region.x.saturating_sub(layer.x);
    region.y = region.y.saturating_sub(layer.y);
    region
        .clip(layer.bitmap.width, layer.bitmap.height)
        .ok_or_else(|| {
            ImageError::new(
                ErrorCode::OutOfRange,
                "the region lies outside the layer or is empty",
            )
        })
}

fn brush_width(width: f64) -> Result<f64> {
    range("width", width, 0.1, MAX_SIDE as f64)
}

/// The part of `layer` the brush touched, and how much of each pixel.
fn brushed(ctx: &Context<'_>, path: &Path, layer: &Layer) -> Result<(Area, Vec<f32>)> {
    let width = brush_width(path.width)? * ctx.scale;
    let size = (layer.bitmap.width, layer.bitmap.height);
    stroke::mask(&ctx.path(&path.points, layer)?, width, size)
        .ok_or_else(|| ImageError::new(ErrorCode::OutOfRange, "the path lies outside the layer"))
}

fn mosaic_along(
    doc: &mut Document,
    ctx: &Context<'_>,
    layer: Option<u32>,
    path: &Path,
    block: usize,
) -> Result<()> {
    let at = target(doc, layer)?;
    let layer = &mut doc.layers[at];
    let (area, cover) = brushed(ctx, path, layer)?;
    let (x, y) = (area.x / block * block, area.y / block * block);
    let end = |v: usize, all: usize| (v.div_ceil(block) * block).min(all);
    let whole = Area {
        x,
        y,
        width: end(area.x + area.width, layer.bitmap.width) - x,
        height: end(area.y + area.height, layer.bitmap.height) - y,
    };
    let mut blocks = layer.bitmap.copy_area(whole)?;
    filters::mosaic(&mut blocks, block);
    let bitmap = make_mut(&mut layer.bitmap)?;
    for (i, over) in cover.iter().enumerate().filter(|(_, over)| **over > 0.0) {
        let (px, py) = (area.x + i % area.width, area.y + i / area.width);
        let new = &blocks.row(py - y)[(px - x) * 4..][..4];
        for (c, n) in bitmap.row_mut(py)[px * 4..][..4].iter_mut().zip(new) {
            *c = (f32::from(*c) * (1.0 - over) + f32::from(*n) * over + 0.5) as u8;
        }
    }
    Ok(())
}

fn paint(
    doc: &mut Document,
    ctx: &Context<'_>,
    layer: Option<u32>,
    region: Option<Rect>,
    filter: impl FnOnce(&mut Bitmap),
) -> Result<()> {
    let at = target(doc, layer)?;
    let layer = &mut doc.layers[at];
    let Some(region) = region else {
        filter(make_mut(&mut layer.bitmap)?);
        return Ok(());
    };
    let area = inside(ctx.rect(region), layer)?;
    let mut part = layer.bitmap.copy_area(area)?;
    filter(&mut part);
    make_mut(&mut layer.bitmap)?.paste(&part, area.x, area.y);
    Ok(())
}

fn crop(doc: &mut Document, rect: Rect) -> Result<()> {
    let area = rect.clip(doc.width, doc.height).ok_or_else(|| {
        ImageError::new(
            ErrorCode::OutOfRange,
            format!(
                "the crop is empty or lies outside the picture, which is {} x {}",
                doc.width, doc.height
            ),
        )
    })?;
    for (i, layer) in doc.layers.iter_mut().enumerate() {
        layer.x -= area.x as i64;
        layer.y -= area.y as i64;
        // The photo loses what is cut off. A text or a drawing stays whole, to be moved back in.
        let inside = Rect {
            x: -layer.x,
            y: -layer.y,
            width: area.width as i64,
            height: area.height as i64,
        };
        if i == 0
            && let Some(part) = inside.clip(layer.bitmap.width, layer.bitmap.height)
        {
            layer.bitmap = Arc::new(layer.bitmap.copy_area(part)?);
            layer.x += part.x as i64;
            layer.y += part.y as i64;
        }
    }
    (doc.width, doc.height) = (area.width, area.height);
    Ok(())
}

fn rotate(doc: &mut Document, degrees: f64) -> Result<()> {
    let degrees = degrees.rem_euclid(360.0);
    if degrees == 0.0 {
        return Ok(());
    }
    let (w, h) = (doc.width as i64, doc.height as i64);
    if degrees % 90.0 == 0.0 {
        let turns = (degrees / 90.0) as u32;
        for layer in &mut doc.layers {
            let (lw, lh) = (layer.bitmap.width as i64, layer.bitmap.height as i64);
            layer.bitmap = Arc::new(geometry::quarter_turns(&layer.bitmap, turns)?);
            (layer.x, layer.y) = match turns {
                1 => (h - layer.y - lh, layer.x),
                2 => (w - layer.x - lw, h - layer.y - lh),
                _ => (layer.y, w - layer.x - lw),
            };
            layer.meta = None;
        }
        if turns != 2 {
            (doc.width, doc.height) = (doc.height, doc.width);
        }
        return Ok(());
    }
    let (out_w, out_h) = geometry::turned_size(doc.width, doc.height, degrees);
    let (sin, cos) = degrees.to_radians().sin_cos();
    for layer in &mut doc.layers {
        let dx = layer.x as f64 + layer.bitmap.width as f64 / 2.0 - w as f64 / 2.0;
        let dy = layer.y as f64 + layer.bitmap.height as f64 / 2.0 - h as f64 / 2.0;
        let turned = geometry::turn(&layer.bitmap, degrees)?;
        let cx = out_w as f64 / 2.0 + cos * dx - sin * dy;
        let cy = out_h as f64 / 2.0 + sin * dx + cos * dy;
        layer.x = (cx - turned.width as f64 / 2.0).round() as i64;
        layer.y = (cy - turned.height as f64 / 2.0).round() as i64;
        layer.bitmap = Arc::new(turned);
        layer.meta = None;
    }
    (doc.width, doc.height) = (out_w, out_h);
    Ok(())
}

fn straighten(doc: &mut Document, degrees: f64) -> Result<()> {
    if degrees == 0.0 {
        return Ok(());
    }
    let (width, height) = geometry::inscribed_size(doc.width, doc.height, degrees);
    rotate(doc, degrees)?;
    // One pixel less on each side: the turned edge is half transparent.
    let width = width.saturating_sub(2).max(1);
    let height = height.saturating_sub(2).max(1);
    let rect = Rect {
        x: ((doc.width - width) / 2) as i64,
        y: ((doc.height - height) / 2) as i64,
        width: width as i64,
        height: height as i64,
    };
    crop(doc, rect)
}

fn flip(doc: &mut Document, axis: Axis) -> Result<()> {
    for layer in &mut doc.layers {
        let (lw, lh) = (layer.bitmap.width as i64, layer.bitmap.height as i64);
        let bitmap = make_mut(&mut layer.bitmap)?;
        match axis {
            Axis::Horizontal => {
                geometry::flip_horizontal(bitmap);
                layer.x = doc.width as i64 - layer.x - lw;
            }
            Axis::Vertical => {
                geometry::flip_vertical(bitmap);
                layer.y = doc.height as i64 - layer.y - lh;
            }
        }
        layer.meta = None;
    }
    Ok(())
}

pub fn resize(doc: &mut Document, width: usize, height: usize) -> Result<()> {
    if (width, height) == (doc.width, doc.height) {
        return Ok(());
    }
    let sx = width as f64 / doc.width as f64;
    let sy = height as f64 / doc.height as f64;
    for layer in &mut doc.layers {
        let scaled = |v: usize, s: f64| ((v as f64 * s).round() as usize).max(1);
        layer.bitmap = Arc::new(geometry::resize(
            &layer.bitmap,
            scaled(layer.bitmap.width, sx),
            scaled(layer.bitmap.height, sy),
        )?);
        layer.x = (layer.x as f64 * sx).round() as i64;
        layer.y = (layer.y as f64 * sy).round() as i64;
        layer.meta = None;
    }
    (doc.width, doc.height) = (width, height);
    Ok(())
}
