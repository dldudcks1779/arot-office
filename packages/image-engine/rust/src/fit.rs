//! Saving a picture as a file that stays within a given number of bytes.

use crate::bitmap::Bitmap;
use crate::codec::{self, Format, Source};
use crate::error::{ErrorCode, ImageError, Result};
use crate::geometry;

/// What a JPEG gets when there is room for it.
const BEST: u8 = 92;
/// Below this the blocks of a JPEG show: a smaller picture looks better than a rougher one.
const LOWEST: u8 = 70;
/// A file this full is full enough; looking further only costs time.
const FULL: f64 = 0.95;
/// Shrinking aims a little under the limit, for smaller pictures hold more detail per pixel.
const AIM: f64 = 0.97;
/// A picture smaller than this is of no use to anyone.
const MIN_SIDE: usize = 32;

pub struct Fitted {
    pub bytes: Vec<u8>,
    pub width: usize,
    pub height: usize,
}

/// Lowers the quality of a JPEG first, then makes the picture smaller. PNG and WebP are written
/// without loss, so for them only the size gives way.
pub fn encode_within(
    whole: &Bitmap,
    format: Format,
    max_bytes: usize,
    source: &Source,
    keep_metadata: bool,
) -> Result<Fitted> {
    let encode = |b: &Bitmap, quality: u8| codec::encode(b, format, quality, source, keep_metadata);
    // the colour profile and the camera data take the same room at any size
    let fixed = encode(&Bitmap::new(1, 1)?, LOWEST)?.len();
    if fixed > max_bytes {
        return Err(cannot_fit(max_bytes));
    }
    let mut scale = 1.0;
    let mut small: Option<Bitmap> = None;
    loop {
        let b = small.as_ref().unwrap_or(whole);
        let best = encode(b, BEST)?;
        let (low, bytes) = if best.len() <= max_bytes {
            (0, Some(best))
        } else if format == Format::Jpeg {
            let low = encode(b, LOWEST)?;
            let size = low.len();
            let fits = size <= max_bytes;
            let found = fits.then(|| between(low, best.len(), max_bytes, |q| encode(b, q)));
            (size, found.transpose()?)
        } else {
            (best.len(), None)
        };
        if let Some(bytes) = bytes {
            let (width, height) = (b.width, b.height);
            return Ok(Fitted {
                bytes,
                width,
                height,
            });
        }
        scale *= ((max_bytes - fixed) as f64 / (low - fixed) as f64).sqrt() * AIM;
        let side = |v: usize| ((v as f64 * scale).round() as usize).max(1);
        let (width, height) = (side(whole.width), side(whole.height));
        if width.max(height) < MIN_SIDE {
            return Err(cannot_fit(max_bytes));
        }
        small = Some(geometry::resize(whole, width, height)?);
    }
}

/// The best file that fits, between one at `LOWEST` that does and one at `BEST` that does not.
fn between(
    mut fitting: Vec<u8>,
    mut too_big: usize,
    max_bytes: usize,
    encode: impl Fn(u8) -> Result<Vec<u8>>,
) -> Result<Vec<u8>> {
    let (mut low, mut high) = (LOWEST, BEST);
    while high - low > 1 && (fitting.len() as f64) < max_bytes as f64 * FULL {
        // sizes grow about evenly with the quality on a logarithmic scale
        let log = |v: usize| (v as f64).ln();
        let part = (log(max_bytes) - log(fitting.len())) / (log(too_big) - log(fitting.len()));
        let step = (f64::from(high - low) * part) as u8;
        let quality = (low + step).clamp(low + 1, high - 1);
        let bytes = encode(quality)?;
        if bytes.len() <= max_bytes {
            (low, fitting) = (quality, bytes);
        } else {
            (high, too_big) = (quality, bytes.len());
        }
    }
    Ok(fitting)
}

fn cannot_fit(max_bytes: usize) -> ImageError {
    ImageError::new(
        ErrorCode::CannotFit,
        format!("the picture cannot be made as small as {max_bytes} bytes"),
    )
}
