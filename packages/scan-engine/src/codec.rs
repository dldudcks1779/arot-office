//! Deterministic JPEG and PNG decoding (with EXIF orientation) and JPEG encoding.

use crate::ScanError;
use crate::bitmap::{LumaBitmap, RgbBitmap};
use image::codecs::jpeg::{JpegDecoder as ImageJpegDecoder, JpegEncoder};
use image::codecs::png::PngDecoder;
use image::metadata::Orientation;
use image::{
    DynamicImage, ExtendedColorType, ImageDecoder, ImageEncoder, ImageFormat, ImageReader,
};
use std::io::Cursor;
use zune_core::bytestream::ZCursor;
use zune_core::colorspace::ColorSpace;
use zune_core::options::DecoderOptions;
use zune_jpeg::JpegDecoder;

/// Maximum pixel count allowed for a single source image (100 megapixels).
const MAX_PIXELS: u64 = 100_000_000;
/// Maximum single dimension allowed (20,000 px).
const MAX_DIM: u32 = 20_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum InputFormat {
    Jpeg,
    Png,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ImageHeader {
    pub format: InputFormat,
    pub raw_width: u32,
    pub raw_height: u32,
    pub orientation: Orientation,
}

impl ImageHeader {
    pub fn upright_dimensions(&self) -> (u32, u32) {
        match self.orientation {
            Orientation::Rotate90
            | Orientation::Rotate270
            | Orientation::Rotate90FlipH
            | Orientation::Rotate270FlipH => (self.raw_height, self.raw_width),
            _ => (self.raw_width, self.raw_height),
        }
    }
}

fn validate_dimensions(width: u32, height: u32) -> Result<(), ScanError> {
    if width == 0 || height == 0 {
        return Err(ScanError::DamagedImage(
            "image has zero width or height".to_string(),
        ));
    }
    if width > MAX_DIM || height > MAX_DIM || u64::from(width) * u64::from(height) > MAX_PIXELS {
        return Err(ScanError::TooLarge { width, height });
    }
    Ok(())
}

/// Inspects format, dimensions, and EXIF orientation without decoding all pixels.
pub(crate) fn inspect_header(bytes: &[u8]) -> Result<ImageHeader, ScanError> {
    let reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| ScanError::DamagedImage(e.to_string()))?;
    let format = match reader.format() {
        Some(ImageFormat::Jpeg) => InputFormat::Jpeg,
        Some(ImageFormat::Png) => InputFormat::Png,
        Some(other) => {
            return Err(ScanError::UnsupportedFormat(format!(
                "only JPEG and PNG are supported, got {other:?}"
            )));
        }
        None => {
            return Err(ScanError::UnsupportedFormat(
                "unrecognized image format".to_string(),
            ));
        }
    };

    let (raw_width, raw_height, orientation) = match format {
        InputFormat::Jpeg => {
            let mut dec = ImageJpegDecoder::new(Cursor::new(bytes))
                .map_err(|e| ScanError::DamagedImage(e.to_string()))?;
            let (w, h) = dec.dimensions();
            let orientation = dec.orientation().unwrap_or(Orientation::NoTransforms);
            (w, h, orientation)
        }
        InputFormat::Png => {
            let mut dec = PngDecoder::new(Cursor::new(bytes))
                .map_err(|e| ScanError::DamagedImage(e.to_string()))?;
            let (w, h) = dec.dimensions();
            let orientation = dec.orientation().unwrap_or(Orientation::NoTransforms);
            (w, h, orientation)
        }
    };

    validate_dimensions(raw_width, raw_height)?;
    Ok(ImageHeader {
        format,
        raw_width,
        raw_height,
        orientation,
    })
}

/// Decodes JPEG or PNG bytes into an EXIF-upright [`RgbBitmap`] using a strictly
/// deterministic scalar code path across x86_64, ARM64, and wasm32.
pub(crate) fn decode_upright_rgb(bytes: &[u8]) -> Result<RgbBitmap, ScanError> {
    let header = inspect_header(bytes)?;
    let raw = match header.format {
        InputFormat::Jpeg => decode_jpeg_scalar(bytes, header.raw_width, header.raw_height)?,
        InputFormat::Png => decode_png_rgb(bytes)?,
    };
    Ok(raw.apply_orientation(header.orientation))
}

fn decode_jpeg_scalar(
    bytes: &[u8],
    expected_w: u32,
    expected_h: u32,
) -> Result<RgbBitmap, ScanError> {
    // Force pure-Rust scalar IDCT and color conversion (`use_unsafe = false`) so
    // x86_64, ARM64, and wasm32 execute identical integer arithmetic.
    let options = DecoderOptions::default()
        .set_use_unsafe(false)
        .set_max_width(MAX_DIM as usize)
        .set_max_height(MAX_DIM as usize)
        .jpeg_set_out_colorspace(ColorSpace::RGB);
    let mut decoder = JpegDecoder::new_with_options(ZCursor::new(bytes), options);
    decoder
        .decode_headers()
        .map_err(|e| ScanError::DamagedImage(e.to_string()))?;
    let (w, h) = decoder
        .dimensions()
        .ok_or_else(|| ScanError::DamagedImage("missing JPEG dimensions".to_string()))?;
    let width = u32::try_from(w).unwrap_or(expected_w);
    let height = u32::try_from(h).unwrap_or(expected_h);
    validate_dimensions(width, height)?;

    let pixels = decoder
        .decode()
        .map_err(|e| ScanError::DamagedImage(e.to_string()))?;
    let expected_rgb = width as usize * height as usize * 3;
    let expected_luma = width as usize * height as usize;

    let data = if pixels.len() == expected_rgb {
        pixels
    } else if pixels.len() == expected_luma {
        let mut rgb = Vec::with_capacity(expected_rgb);
        for y in pixels {
            rgb.push(y);
            rgb.push(y);
            rgb.push(y);
        }
        rgb
    } else {
        return Err(ScanError::DamagedImage(format!(
            "unexpected JPEG pixel buffer size {} for {}x{}",
            pixels.len(),
            width,
            height
        )));
    };

    Ok(RgbBitmap {
        width,
        height,
        data,
    })
}

fn decode_png_rgb(bytes: &[u8]) -> Result<RgbBitmap, ScanError> {
    let decoder =
        PngDecoder::new(Cursor::new(bytes)).map_err(|e| ScanError::DamagedImage(e.to_string()))?;
    let (w, h) = decoder.dimensions();
    validate_dimensions(w, h)?;
    let dyn_img =
        DynamicImage::from_decoder(decoder).map_err(|e| ScanError::DamagedImage(e.to_string()))?;
    let rgba = dyn_img.into_rgba8();
    let count = w as usize * h as usize;
    let mut data = Vec::with_capacity(count * 3);
    for p in rgba.as_raw().as_chunks::<4>().0 {
        let a = u32::from(p[3]);
        if a == 255 {
            data.extend_from_slice(&p[..3]);
        } else {
            // Composite transparency over white paper using exact integer rounding.
            let inv = 255 - a;
            for &c in &p[..3] {
                let blended = (u32::from(c) * a + 255 * inv + 127) / 255;
                data.push(blended as u8);
            }
        }
    }
    Ok(RgbBitmap {
        width: w,
        height: h,
        data,
    })
}

/// Encodes an [`RgbBitmap`] as baseline JPEG using `image`'s pure-Rust fixed-point DCT encoder.
pub(crate) fn encode_jpeg_rgb(bitmap: &RgbBitmap, quality: u8) -> Result<Vec<u8>, ScanError> {
    let mut out = Vec::new();
    let encoder = JpegEncoder::new_with_quality(&mut out, quality.clamp(1, 100));
    encoder
        .write_image(
            &bitmap.data,
            bitmap.width,
            bitmap.height,
            ExtendedColorType::Rgb8,
        )
        .map_err(|e| ScanError::EncodeFailed(e.to_string()))?;
    Ok(out)
}

/// Encodes a [`LumaBitmap`] as single-channel baseline grayscale JPEG (`L8`).
pub(crate) fn encode_jpeg_luma(bitmap: &LumaBitmap, quality: u8) -> Result<Vec<u8>, ScanError> {
    let mut out = Vec::new();
    let encoder = JpegEncoder::new_with_quality(&mut out, quality.clamp(1, 100));
    encoder
        .write_image(
            &bitmap.data,
            bitmap.width,
            bitmap.height,
            ExtendedColorType::L8,
        )
        .map_err(|e| ScanError::EncodeFailed(e.to_string()))?;
    Ok(out)
}
