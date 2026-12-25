use crate::error::{ErrorCode, ImageError, Result};
use serde::{Deserialize, Serialize};
use std::sync::Arc;

/// Straight (not premultiplied) RGBA, 8 bits per channel, rows top to bottom.
#[derive(Debug, PartialEq, Eq)]
pub struct Bitmap {
    pub width: usize,
    pub height: usize,
    pub px: Vec<u8>,
}

/// A rectangle in picture coordinates. It may reach outside the picture; `clip` cuts it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rect {
    pub x: i64,
    pub y: i64,
    pub width: i64,
    pub height: i64,
}

/// A non-empty rectangle inside a bitmap.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Area {
    pub x: usize,
    pub y: usize,
    pub width: usize,
    pub height: usize,
}

impl Rect {
    pub fn clip(&self, width: usize, height: usize) -> Option<Area> {
        let x0 = self.x.clamp(0, width as i64);
        let y0 = self.y.clamp(0, height as i64);
        let x1 = self.x.saturating_add(self.width).clamp(0, width as i64);
        let y1 = self.y.saturating_add(self.height).clamp(0, height as i64);
        (x1 > x0 && y1 > y0).then(|| Area {
            x: x0 as usize,
            y: y0 as usize,
            width: (x1 - x0) as usize,
            height: (y1 - y0) as usize,
        })
    }
}

fn byte_len(width: usize, height: usize) -> Result<usize> {
    if width == 0 || height == 0 {
        return Err(ImageError::new(
            ErrorCode::OutOfRange,
            "a picture needs at least one pixel",
        ));
    }
    width
        .checked_mul(height)
        .and_then(|n| n.checked_mul(4))
        .filter(|n| isize::try_from(*n).is_ok())
        .ok_or_else(ImageError::out_of_memory)
}

impl Bitmap {
    /// Transparent black. Reports a lack of memory instead of aborting the module.
    pub fn new(width: usize, height: usize) -> Result<Self> {
        let len = byte_len(width, height)?;
        let mut px = Vec::new();
        px.try_reserve_exact(len)
            .map_err(|_| ImageError::out_of_memory())?;
        px.resize(len, 0);
        Ok(Self { width, height, px })
    }

    pub fn from_rgba(width: usize, height: usize, px: Vec<u8>) -> Result<Self> {
        if px.len() != byte_len(width, height)? {
            return Err(ImageError::new(
                ErrorCode::OutOfRange,
                "the pixel data does not match width x height x 4",
            ));
        }
        Ok(Self { width, height, px })
    }

    pub fn try_clone(&self) -> Result<Self> {
        let mut px = Vec::new();
        px.try_reserve_exact(self.px.len())
            .map_err(|_| ImageError::out_of_memory())?;
        px.extend_from_slice(&self.px);
        Ok(Self { px, ..*self })
    }

    pub fn row(&self, y: usize) -> &[u8] {
        let stride = self.width * 4;
        &self.px[y * stride..(y + 1) * stride]
    }

    pub fn row_mut(&mut self, y: usize) -> &mut [u8] {
        let stride = self.width * 4;
        &mut self.px[y * stride..(y + 1) * stride]
    }

    pub fn is_opaque(&self) -> bool {
        self.px.as_chunks::<4>().0.iter().all(|p| p[3] == 255)
    }

    pub fn copy_area(&self, area: Area) -> Result<Self> {
        let mut out = Self::new(area.width, area.height)?;
        for y in 0..area.height {
            let from = &self.row(area.y + y)[area.x * 4..(area.x + area.width) * 4];
            out.row_mut(y).copy_from_slice(from);
        }
        Ok(out)
    }

    pub fn paste(&mut self, part: &Self, x: usize, y: usize) {
        for row in 0..part.height {
            self.row_mut(y + row)[x * 4..(x + part.width) * 4].copy_from_slice(part.row(row));
        }
    }
}

/// Writable access to a shared bitmap; copies it first when another state still holds it.
pub fn make_mut(shared: &mut Arc<Bitmap>) -> Result<&mut Bitmap> {
    if Arc::get_mut(shared).is_none() {
        *shared = Arc::new(shared.try_clone()?);
    }
    Arc::get_mut(shared).ok_or_else(ImageError::out_of_memory)
}
