//! The picture as a stack of layers. Cloning a document is cheap: bitmaps are shared.

use crate::bitmap::{Bitmap, Rect};
use crate::error::{ErrorCode, ImageError, Result};
use serde::Serialize;
use std::sync::Arc;

#[derive(Debug, Clone)]
pub struct Layer {
    pub id: u32,
    pub name: String,
    pub visible: bool,
    /// 0 to 1.
    pub opacity: f64,
    pub x: i64,
    pub y: i64,
    pub bitmap: Arc<Bitmap>,
    /// What the app drew into the bitmap (a text, an arrow), so it can be edited again. Opaque here.
    pub meta: Option<String>,
}

#[derive(Debug, Clone)]
pub struct Document {
    pub width: usize,
    pub height: usize,
    /// Bottom first. Never empty; the first one is the photo.
    pub layers: Vec<Layer>,
    pub next_id: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerInfo<'a> {
    pub id: u32,
    pub name: &'a str,
    pub visible: bool,
    pub opacity: f64,
    pub x: i64,
    pub y: i64,
    pub width: usize,
    pub height: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<&'a str>,
}

impl Layer {
    pub fn info(&self) -> LayerInfo<'_> {
        LayerInfo {
            id: self.id,
            name: &self.name,
            visible: self.visible,
            opacity: self.opacity,
            x: self.x,
            y: self.y,
            width: self.bitmap.width,
            height: self.bitmap.height,
            meta: self.meta.as_deref(),
        }
    }

    fn is_shown(&self) -> bool {
        self.visible && self.opacity > 0.0
    }

    fn covers(&self, width: usize, height: usize) -> bool {
        self.x == 0 && self.y == 0 && self.bitmap.width == width && self.bitmap.height == height
    }
}

impl Document {
    pub fn new(bitmap: Bitmap) -> Self {
        Self {
            width: bitmap.width,
            height: bitmap.height,
            layers: vec![Layer {
                id: 1,
                name: String::new(),
                visible: true,
                opacity: 1.0,
                x: 0,
                y: 0,
                bitmap: Arc::new(bitmap),
                meta: None,
            }],
            next_id: 2,
        }
    }

    pub fn position(&self, id: u32) -> Result<usize> {
        self.layers.iter().position(|l| l.id == id).ok_or_else(|| {
            let known: Vec<String> = self.layers.iter().map(|l| l.id.to_string()).collect();
            ImageError::new(
                ErrorCode::UnknownLayer,
                format!("no layer {id}; the layers are {}", known.join(", ")),
            )
        })
    }

    /// Everything visible in one bitmap. Shares the photo when nothing lies on it.
    pub fn composite(&self) -> Result<Arc<Bitmap>> {
        let mut shown = self.layers.iter().filter(|l| l.is_shown());
        if let (Some(only), None) = (shown.next(), shown.next())
            && only.opacity >= 1.0
            && only.covers(self.width, self.height)
        {
            return Ok(Arc::clone(&only.bitmap));
        }
        let mut out = Bitmap::new(self.width, self.height)?;
        for layer in self.layers.iter().filter(|l| l.is_shown()) {
            draw(&mut out, &layer.bitmap, layer.x, layer.y, layer.opacity);
        }
        Ok(Arc::new(out))
    }
}

/// Source over destination, both with straight alpha.
pub(crate) fn draw(out: &mut Bitmap, src: &Bitmap, x: i64, y: i64, opacity: f64) {
    let rect = Rect {
        x,
        y,
        width: src.width as i64,
        height: src.height as i64,
    };
    let Some(area) = rect.clip(out.width, out.height) else {
        return;
    };
    let opacity = (opacity * 255.0 + 0.5) as u32;
    let left = (area.x as i64 - x) as usize;
    let top = (area.y as i64 - y) as usize;
    for y in 0..area.height {
        let from = &src.row(top + y)[left * 4..(left + area.width) * 4];
        let to = &mut out.row_mut(area.y + y)[area.x * 4..(area.x + area.width) * 4];
        for (d, s) in to
            .as_chunks_mut::<4>()
            .0
            .iter_mut()
            .zip(from.as_chunks::<4>().0.iter())
        {
            let sa = (u32::from(s[3]) * opacity + 127) / 255;
            if sa == 255 || (d[3] == 0 && sa > 0) {
                d[..3].copy_from_slice(&s[..3]);
                d[3] = sa as u8;
            } else if sa > 0 {
                let da = u32::from(d[3]) * (255 - sa);
                let total = sa * 255 + da;
                for c in 0..3 {
                    let mixed = u32::from(s[c]) * sa * 255 + u32::from(d[c]) * da;
                    d[c] = ((mixed + total / 2) / total) as u8;
                }
                d[3] = ((total + 127) / 255) as u8;
            }
        }
    }
}
