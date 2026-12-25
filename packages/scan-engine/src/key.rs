//! Canonical SHA-256 cache key generation for OCR and rendered page caches.

use crate::{
    Look, PageLayout, PagePart, PageSettings, Point, Quality, SourceKind, SourceSettings,
    SpreadOrder,
};
use sha2::{Digest, Sha256};

const OCR_KEY_DOMAIN: &[u8] = b"ieum-scan-ocr-key-v1";
const RENDER_KEY_DOMAIN: &[u8] = b"ieum-scan-render-key-v1";

/// Quantizes a float angle in degrees to millidegrees (`-0.0` canonicalized to `0`).
pub(crate) fn quantize_millidegrees(deg: f64) -> i32 {
    if !deg.is_finite() {
        return 0;
    }
    let mdeg = (deg * 1000.0).round() as i32;
    if mdeg == 0 { 0 } else { mdeg }
}

/// Quantizes a normalized coordinate in `[0, 1]` to micro-units (`1e-6`).
fn quantize_micro(v: f64) -> i64 {
    if !v.is_finite() {
        return 0;
    }
    let q = (v * 1_000_000.0).round() as i64;
    if q == 0 { 0 } else { q }
}

fn feed_point(hasher: &mut Sha256, p: Point) {
    hasher.update(quantize_micro(p.x).to_le_bytes());
    hasher.update(quantize_micro(p.y).to_le_bytes());
}

fn feed_common(
    hasher: &mut Sha256,
    source_sha256: &str,
    source: &SourceSettings,
    page: &PageSettings,
) {
    let norm_sha = source_sha256.trim().to_ascii_lowercase();
    hasher.update((norm_sha.len() as u32).to_le_bytes());
    hasher.update(norm_sha.as_bytes());

    hasher.update(source.format_version.to_le_bytes());
    hasher.update([match source.kind {
        SourceKind::Document => 0u8,
        SourceKind::Book => 1u8,
    }]);
    hasher.update([match source.layout {
        PageLayout::Single => 0u8,
        PageLayout::Spread => 1u8,
    }]);
    match source.split {
        None => hasher.update([0u8]),
        Some(split) => {
            hasher.update([1u8]);
            hasher.update(quantize_micro(split.top_x).to_le_bytes());
            hasher.update(quantize_micro(split.bottom_x).to_le_bytes());
        }
    }
    hasher.update([u8::from(source.finger)]);
    hasher.update([match source.order {
        SpreadOrder::LeftFirst => 0u8,
        SpreadOrder::RightFirst => 1u8,
    }]);

    hasher.update(page.format_version.to_le_bytes());
    hasher.update([match page.part {
        PagePart::Whole => 0u8,
        PagePart::Left => 1u8,
        PagePart::Right => 2u8,
    }]);
    match page.quad {
        None => hasher.update([0u8]),
        Some(q) => {
            hasher.update([1u8]);
            for p in q.corners() {
                feed_point(hasher, p);
            }
        }
    }
    hasher.update(quantize_millidegrees(page.fine_rotation).to_le_bytes());
    hasher.update(page.rotation90.degrees().to_le_bytes());
    hasher.update([match page.look {
        Look::Original => 0u8,
        Look::Clear => 1u8,
        Look::Gray => 2u8,
        Look::Bw => 3u8,
    }]);
}

fn to_hex_lower(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

/// Computes the canonical 64-char hex SHA-256 cache key for a page's OCR result.
pub(crate) fn compute_cache_key(
    source_sha256: &str,
    source: &SourceSettings,
    page: &PageSettings,
) -> String {
    let mut hasher = Sha256::new();
    hasher.update(OCR_KEY_DOMAIN);
    feed_common(&mut hasher, source_sha256, source, page);
    to_hex_lower(&hasher.finalize())
}

/// Computes the canonical 64-char hex SHA-256 cache key for a rendered JPEG at `quality`.
pub(crate) fn compute_render_cache_key(
    source_sha256: &str,
    source: &SourceSettings,
    page: &PageSettings,
    quality: Quality,
) -> String {
    let mut hasher = Sha256::new();
    hasher.update(RENDER_KEY_DOMAIN);
    feed_common(&mut hasher, source_sha256, source, page);
    hasher.update([match quality {
        Quality::Original => 0u8,
        Quality::Balanced => 1u8,
        Quality::Compact => 2u8,
    }]);
    to_hex_lower(&hasher.finalize())
}
