//! Reading and writing picture files. Pixels are handled as 8-bit RGBA.

use crate::bitmap::Bitmap;
use crate::error::{ErrorCode, ImageError, Result};
use crate::exif::drop_thumbnails;
use image::codecs::gif::GifDecoder;
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::{PngDecoder, PngEncoder};
use image::codecs::webp::{WebPDecoder, WebPEncoder};
use image::error::ImageError as CrateError;
use image::metadata::Orientation;
use image::{
    AnimationDecoder, DynamicImage, ExtendedColorType, ImageDecoder, ImageEncoder, ImageFormat,
    ImageReader, Limits,
};
use serde::{Deserialize, Serialize};
use std::io::Cursor;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Png,
    Jpeg,
    Webp,
    Gif,
    Bmp,
}

/// What the file carried besides pixels.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    pub format: Option<Format>,
    /// More than one frame. Only the first one is edited, so saving over the file would lose the rest.
    pub animated: bool,
    /// More than 8 bits per channel. Saving writes 8.
    pub deep: bool,
    #[serde(skip)]
    pub icc: Option<Vec<u8>>,
    /// With the orientation tag reset (the pixels are already upright) and without thumbnails.
    #[serde(skip)]
    pub exif: Option<Vec<u8>>,
}

/// Enough for 250 megapixels; the whole module can hold 4 GB.
const MAX_DECODE_BYTES: u64 = 1 << 30;

fn read_error(e: CrateError) -> ImageError {
    match e {
        CrateError::Unsupported(e) => ImageError::new(ErrorCode::UnsupportedFormat, e.to_string()),
        CrateError::Limits(_) => ImageError::out_of_memory(),
        e => ImageError::new(ErrorCode::Damaged, e.to_string()),
    }
}

fn format_of(format: ImageFormat) -> Option<Format> {
    Some(match format {
        ImageFormat::Png => Format::Png,
        ImageFormat::Jpeg => Format::Jpeg,
        ImageFormat::WebP => Format::Webp,
        ImageFormat::Gif => Format::Gif,
        ImageFormat::Bmp => Format::Bmp,
        _ => return None,
    })
}

fn is_animated(format: Format, bytes: &[u8]) -> image::ImageResult<bool> {
    Ok(match format {
        Format::Gif => {
            let frames = GifDecoder::new(Cursor::new(bytes))?.into_frames();
            frames.take(2).count() > 1
        }
        Format::Webp => WebPDecoder::new(Cursor::new(bytes))?.has_animation(),
        Format::Png => PngDecoder::new(Cursor::new(bytes))?.is_apng()?,
        Format::Jpeg | Format::Bmp => false,
    })
}

pub fn decode(bytes: &[u8]) -> Result<(Bitmap, Source)> {
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| ImageError::new(ErrorCode::Damaged, e.to_string()))?;
    let format = reader.format().and_then(format_of).ok_or_else(|| {
        ImageError::new(
            ErrorCode::UnsupportedFormat,
            "not a PNG, JPEG, WebP, GIF or BMP file",
        )
    })?;
    let mut limits = Limits::default();
    limits.max_alloc = Some(MAX_DECODE_BYTES);
    reader.limits(limits);

    let mut decoder = reader.into_decoder().map_err(read_error)?;
    // Broken metadata is no reason to refuse the picture.
    let orientation = decoder.orientation().unwrap_or(Orientation::NoTransforms);
    let icc = decoder.icc_profile().unwrap_or(None);
    let mut exif = decoder.exif_metadata().unwrap_or(None);
    if let Some(chunk) = &mut exif {
        let _ = Orientation::remove_from_exif_chunk(chunk);
        drop_thumbnails(chunk);
    }
    let color = decoder.color_type();
    let deep = color.bits_per_pixel() / u16::from(color.channel_count()) > 8;
    let mut picture = DynamicImage::from_decoder(decoder).map_err(read_error)?;
    picture.apply_orientation(orientation);
    let rgba = picture.into_rgba8();
    let (width, height) = (rgba.width() as usize, rgba.height() as usize);
    let source = Source {
        format: Some(format),
        animated: is_animated(format, bytes).unwrap_or(false),
        deep,
        icc,
        exif,
    };
    Ok((Bitmap::from_rgba(width, height, rgba.into_raw())?, source))
}

fn write(
    mut encoder: impl ImageEncoder,
    b: &Bitmap,
    opaque: bool,
    source: &Source,
    keep_metadata: bool,
) -> image::ImageResult<()> {
    // The profile says what the colour numbers mean, so it stays even when the rest is left out.
    if let Some(icc) = &source.icc {
        let _ = encoder.set_icc_profile(icc.clone());
    }
    if let (true, Some(exif)) = (keep_metadata, &source.exif) {
        let _ = encoder.set_exif_metadata(exif.clone());
    }
    let (width, height) = (b.width as u32, b.height as u32);
    if opaque {
        let mut rgb = Vec::with_capacity(b.width * b.height * 3);
        for p in b.px.as_chunks::<4>().0.iter() {
            rgb.extend_from_slice(&p[..3]);
        }
        encoder.write_image(&rgb, width, height, ExtendedColorType::Rgb8)
    } else {
        encoder.write_image(&b.px, width, height, ExtendedColorType::Rgba8)
    }
}

/// JPEG has no transparency: see-through parts turn white.
fn on_white(b: &Bitmap) -> Result<Bitmap> {
    let mut out = b.try_clone()?;
    for p in out
        .px
        .as_chunks_mut::<4>()
        .0
        .iter_mut()
        .filter(|p| p[3] < 255)
    {
        let a = u32::from(p[3]);
        for c in &mut p[..3] {
            *c = ((u32::from(*c) * a + 255 * (255 - a) + 127) / 255) as u8;
        }
        p[3] = 255;
    }
    Ok(out)
}

pub fn encode(
    b: &Bitmap,
    format: Format,
    quality: u8,
    source: &Source,
    keep_metadata: bool,
) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    let opaque = b.is_opaque();
    let written = match format {
        Format::Png => write(PngEncoder::new(&mut out), b, opaque, source, keep_metadata),
        Format::Webp => {
            let encoder = WebPEncoder::new_lossless(&mut out);
            write(encoder, b, opaque, source, keep_metadata)
        }
        Format::Jpeg => {
            let encoder = JpegEncoder::new_with_quality(&mut out, quality.clamp(1, 100));
            if opaque {
                write(encoder, b, true, source, keep_metadata)
            } else {
                write(encoder, &on_white(b)?, true, source, keep_metadata)
            }
        }
        Format::Gif | Format::Bmp => {
            return Err(ImageError::new(
                ErrorCode::UnsupportedFormat,
                "pictures are saved as PNG, JPEG or WebP",
            ));
        }
    };
    written.map_err(|e| ImageError::new(ErrorCode::EncodeFailed, e.to_string()))?;
    Ok(out)
}
