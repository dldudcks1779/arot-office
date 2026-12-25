//! Edge finger detection, text-overlap diagnostics, and local paper-color
//! inpainting for book scans.
//!
//! Reference skin color classification:
//! - D. Chai and K. N. Ngan, "Face Segmentation Using Skin-Color Map in
//!   Videophone Applications", IEEE TCSVT 9(4), 1999.
//!
//! All segmentation, overlap detection, and inpainting run strictly in integer
//! arithmetic so output pixels are bit-identical across architectures.

use crate::bitmap::{RgbBitmap, rgb_to_luma_rec601};
use crate::tuning::{
    FINGER_EDGE_BAND_MILLI, FINGER_HALO_INK_DROP, FINGER_MAX_AREA_BPS, FINGER_MIN_AREA_BPS,
    FINGER_OVER_TEXT_MIN_HALO_MILLI, FINGER_OVER_TEXT_MIN_INK_PIXELS, FINGER_SKIN_CB_MAX,
    FINGER_SKIN_CB_MIN, FINGER_SKIN_CR_MAX, FINGER_SKIN_CR_MIN, FINGER_SKIN_MIN_R_MINUS_B,
    FINGER_SKIN_MIN_R_MINUS_G, FINGER_SKIN_Y_MAX, FINGER_SKIN_Y_MIN, FINGER_WORK_MAX_LONG_SIDE,
};

#[derive(Debug, Clone, Copy)]
struct FingerBBox {
    x0: usize,
    x1: usize,
    y0: usize,
    y1: usize,
}

/// Detects skin-toned fingers entering from page edges, fills them with
/// surrounding paper color (while preserving adjacent dark text strokes), and
/// returns `(result_bitmap, finger_over_text)`.
pub(crate) fn remove_fingers(src: &RgbBitmap) -> (RgbBitmap, bool) {
    if src.width < 24 || src.height < 24 {
        return (src.clone(), false);
    }

    let work = src.downscale_to_max_long_side(FINGER_WORK_MAX_LONG_SIDE);
    let ww = work.width as usize;
    let wh = work.height as usize;
    if ww < 16 || wh < 16 {
        return (src.clone(), false);
    }

    // 1. Classify skin pixels in integer YCbCr + warm RGB dominance.
    let mut skin = vec![false; ww * wh];
    for y in 0..wh {
        for x in 0..ww {
            let idx = (y * ww + x) * 3;
            skin[y * ww + x] = is_skin_rgb(work.data[idx], work.data[idx + 1], work.data[idx + 2]);
        }
    }

    // 2. Morphological 3x3 closing then opening removes speckle noise and fills nail highlights.
    let closed = morph_binary(&morph_binary(&skin, ww, wh, true), ww, wh, false);
    let cleaned = morph_binary(&morph_binary(&closed, ww, wh, false), ww, wh, true);

    // 3. Extract 8-connected components touching the outer page edge band.
    let edge_x = (ww * FINGER_EDGE_BAND_MILLI / 1000).max(2);
    let edge_y = (wh * FINGER_EDGE_BAND_MILLI / 1000).max(2);
    let total_area = ww * wh;

    let mut visited = vec![false; ww * wh];
    let mut stack = Vec::new();
    let mut comp = Vec::new();
    let mut finger_work_mask = vec![false; ww * wh];
    let mut accepted_boxes: Vec<FingerBBox> = Vec::new();
    let mut finger_over_text = false;

    for sy in 0..wh {
        for sx in 0..ww {
            let start = sy * ww + sx;
            if !cleaned[start] || visited[start] {
                continue;
            }
            visited[start] = true;
            stack.clear();
            comp.clear();
            stack.push((sx, sy));

            let mut min_x = sx;
            let mut max_x = sx;
            let mut min_y = sy;
            let mut max_y = sy;

            while let Some((x, y)) = stack.pop() {
                comp.push((x, y));
                min_x = min_x.min(x);
                max_x = max_x.max(x);
                min_y = min_y.min(y);
                max_y = max_y.max(y);

                for dy in -1i32..=1 {
                    for dx in -1i32..=1 {
                        if dx == 0 && dy == 0 {
                            continue;
                        }
                        let nx = x as i32 + dx;
                        let ny = y as i32 + dy;
                        if nx < 0 || ny < 0 || nx >= ww as i32 || ny >= wh as i32 {
                            continue;
                        }
                        let ni = ny as usize * ww + nx as usize;
                        if cleaned[ni] && !visited[ni] {
                            visited[ni] = true;
                            stack.push((nx as usize, ny as usize));
                        }
                    }
                }
            }

            let area = comp.len();
            let area_bps = (area * 10_000) / total_area.max(1);
            if !(FINGER_MIN_AREA_BPS..=FINGER_MAX_AREA_BPS).contains(&area_bps) {
                continue;
            }

            let touches_edge = min_x <= edge_x
                || max_x + 1 + edge_x >= ww
                || min_y <= edge_y
                || max_y + 1 + edge_y >= wh;
            if !touches_edge {
                continue;
            }

            // Reject full-width or full-height colored banners.
            let cw = max_x - min_x + 1;
            let ch = max_y - min_y + 1;
            if cw * 100 >= ww * 85 || ch * 100 >= wh * 85 {
                continue;
            }

            // Mark accepted finger component on the working mask.
            let mut comp_mask = vec![false; ww * wh];
            for &(x, y) in &comp {
                finger_work_mask[y * ww + x] = true;
                comp_mask[y * ww + x] = true;
            }

            let bbox = FingerBBox {
                x0: min_x,
                x1: max_x,
                y0: min_y,
                y1: max_y,
            };
            if check_component_over_text(&work, &comp_mask, bbox) {
                finger_over_text = true;
            }
            accepted_boxes.push(bbox);
        }
    }

    if accepted_boxes.is_empty() {
        return (src.clone(), false);
    }

    // 4. Build full-resolution ink-safe inpainting mask and fill with local paper color.
    let out = inpaint_fingers_full_res(src, &finger_work_mask, ww, wh, &accepted_boxes);
    (out, finger_over_text)
}

/// Pure-integer ITU-R BT.601 YCbCr + RGB warm-tone skin classifier.
#[inline]
fn is_skin_rgb(r: u8, g: u8, b: u8) -> bool {
    let ri = i32::from(r);
    let gi = i32::from(g);
    let bi = i32::from(b);

    if ri <= gi || ri <= bi {
        return false;
    }
    if ri - bi < FINGER_SKIN_MIN_R_MINUS_B || ri - gi < FINGER_SKIN_MIN_R_MINUS_G {
        return false;
    }

    let y = ((19_595 * ri + 38_470 * gi + 7_471 * bi + 32_768) >> 16).clamp(0, 255) as u8;
    let cb =
        (128 + ((-11_056 * ri - 21_712 * gi + 32_768 * bi + 32_768) >> 16)).clamp(0, 255) as u8;
    let cr = (128 + ((32_768 * ri - 27_440 * gi - 5_328 * bi + 32_768) >> 16)).clamp(0, 255) as u8;

    (FINGER_SKIN_Y_MIN..=FINGER_SKIN_Y_MAX).contains(&y)
        && (FINGER_SKIN_CB_MIN..=FINGER_SKIN_CB_MAX).contains(&cb)
        && (FINGER_SKIN_CR_MIN..=FINGER_SKIN_CR_MAX).contains(&cr)
}

fn morph_binary(src: &[bool], w: usize, h: usize, dilate: bool) -> Vec<bool> {
    let mut out = vec![false; w * h];
    for y in 0..h {
        let y0 = y.saturating_sub(1);
        let y1 = (y + 1).min(h - 1);
        for x in 0..w {
            let x0 = x.saturating_sub(1);
            let x1 = (x + 1).min(w - 1);
            let mut val = !dilate;
            'outer: for ny in y0..=y1 {
                for nx in x0..=x1 {
                    let b = src[ny * w + nx];
                    if dilate && b {
                        val = true;
                        break 'outer;
                    }
                    if !dilate && !b {
                        val = false;
                        break 'outer;
                    }
                }
            }
            out[y * w + x] = val;
        }
    }
    out
}

/// Checks whether a finger component's inner perimeter halo abuts dark text ink.
fn check_component_over_text(work: &RgbBitmap, comp_mask: &[bool], bbox: FingerBBox) -> bool {
    let w = work.width as usize;
    let h = work.height as usize;

    // Estimate local surrounding paper luminance (75th percentile of non-finger pixels in a 16px pad).
    let px0 = bbox.x0.saturating_sub(16);
    let px1 = (bbox.x1 + 16).min(w - 1);
    let py0 = bbox.y0.saturating_sub(16);
    let py1 = (bbox.y1 + 16).min(h - 1);

    let mut paper_lumas = Vec::new();
    for y in py0..=py1 {
        for x in px0..=px1 {
            if comp_mask[y * w + x] {
                continue;
            }
            let idx = (y * w + x) * 3;
            let lum = rgb_to_luma_rec601(work.data[idx], work.data[idx + 1], work.data[idx + 2]);
            paper_lumas.push(lum);
        }
    }
    if paper_lumas.is_empty() {
        return false;
    }
    let k = (paper_lumas.len() - 1) * 75 / 100;
    let (_, &mut paper_ref, _) = paper_lumas.select_nth_unstable(k);
    let paper_ref_i = i32::from(paper_ref);

    // Build halo ring at distance 2..=5 px outside the finger component.
    let hx0 = bbox.x0.saturating_sub(6);
    let hx1 = (bbox.x1 + 6).min(w - 1);
    let hy0 = bbox.y0.saturating_sub(6);
    let hy1 = (bbox.y1 + 6).min(h - 1);

    let mut halo_total = 0usize;
    let mut halo_ink = 0usize;

    for y in hy0..=hy1 {
        if y < 2 || y + 2 >= h {
            continue;
        }
        for x in hx0..=hx1 {
            if x < 2 || x + 2 >= w {
                continue;
            }
            if comp_mask[y * w + x] {
                continue;
            }

            // Check minimum Chebyshev distance to comp_mask in [2..=5].
            let mut min_d = 99usize;
            for dy in -5i32..=5 {
                let ny = y as i32 + dy;
                if ny < 0 || ny >= h as i32 {
                    continue;
                }
                for dx in -5i32..=5 {
                    let nx = x as i32 + dx;
                    if nx < 0 || nx >= w as i32 {
                        continue;
                    }
                    if comp_mask[ny as usize * w + nx as usize] {
                        let d = dx.unsigned_abs().max(dy.unsigned_abs()) as usize;
                        if d < min_d {
                            min_d = d;
                        }
                    }
                }
            }
            if !(2..=5).contains(&min_d) {
                continue;
            }

            let idx = (y * w + x) * 3;
            if is_skin_rgb(work.data[idx], work.data[idx + 1], work.data[idx + 2]) {
                continue;
            }
            halo_total += 1;
            let lum = i32::from(rgb_to_luma_rec601(
                work.data[idx],
                work.data[idx + 1],
                work.data[idx + 2],
            ));
            if paper_ref_i - lum >= FINGER_HALO_INK_DROP {
                halo_ink += 1;
            }
        }
    }

    halo_ink >= FINGER_OVER_TEXT_MIN_INK_PIXELS
        && halo_ink * 1000 >= halo_total.max(1) * FINGER_OVER_TEXT_MIN_HALO_MILLI
}

/// Projects detected finger components onto the full-resolution image, dilates
/// safely without swallowing dark text ink, and inpaints row-by-row from local
/// surrounding paper pixels.
fn inpaint_fingers_full_res(
    src: &RgbBitmap,
    work_mask: &[bool],
    ww: usize,
    wh: usize,
    work_boxes: &[FingerBBox],
) -> RgbBitmap {
    let w = src.width as usize;
    let h = src.height as usize;
    let mut out = src.clone();

    let scale_x_up = w.div_ceil(ww).max(1);
    let scale_y_up = h.div_ceil(wh).max(1);
    let margin_px = (scale_x_up.max(scale_y_up) * 2).clamp(3, 12);

    for wb in work_boxes {
        let fx0 = (wb.x0 * w / ww).saturating_sub(margin_px);
        let fx1 = ((wb.x1 + 1) * w / ww + margin_px).min(w - 1);
        let fy0 = (wb.y0 * h / wh).saturating_sub(margin_px);
        let fy1 = ((wb.y1 + 1) * h / wh + margin_px).min(h - 1);

        let bw = fx1 - fx0 + 1;
        let bh = fy1 - fy0 + 1;

        let fbox = FingerBBox {
            x0: fx0,
            x1: fx1,
            y0: fy0,
            y1: fy1,
        };
        // Estimate fallback local paper RGB from a clean ring around the full-res bbox.
        let (fallback_paper, paper_luma) = estimate_ring_paper_rgb(src, work_mask, ww, wh, fbox);

        // Build local full-resolution mask inside [fx0..=fx1, fy0..=fy1].
        let mut local_mask = vec![false; bw * bh];
        for ly in 0..bh {
            let y = fy0 + ly;
            let wy = (y * wh / h).min(wh - 1);
            for lx in 0..bw {
                let x = fx0 + lx;
                let wx = (x * ww / w).min(ww - 1);
                let idx = (y * w + x) * 3;
                let r = src.data[idx];
                let g = src.data[idx + 1];
                let b = src.data[idx + 2];
                let lum = i32::from(rgb_to_luma_rec601(r, g, b));

                let in_work = work_mask[wy * ww + wx];
                let skin_here = is_skin_rgb(r, g, b);
                // Protect dark non-skin ink pixels near the boundary ("fill only what can be filled").
                let is_dark_ink = !skin_here && (paper_luma - lum >= FINGER_HALO_INK_DROP);
                if (in_work && !is_dark_ink)
                    || (skin_here && has_work_neighbor(work_mask, ww, wh, wx, wy, 2))
                {
                    local_mask[ly * bw + lx] = true;
                }
            }
        }

        // Ink-safe 2px dilation to remove anti-aliased skin fringe without touching dark ink.
        let mut dilated = local_mask.clone();
        for _ in 0..2 {
            let prev = dilated.clone();
            for ly in 0..bh {
                let y = fy0 + ly;
                for lx in 0..bw {
                    if prev[ly * bw + lx] {
                        continue;
                    }
                    let x = fx0 + lx;
                    let idx = (y * w + x) * 3;
                    let lum = i32::from(rgb_to_luma_rec601(
                        src.data[idx],
                        src.data[idx + 1],
                        src.data[idx + 2],
                    ));
                    if paper_luma - lum >= FINGER_HALO_INK_DROP {
                        continue;
                    }
                    let mut adj = false;
                    for dy in -1i32..=1 {
                        let ny = ly as i32 + dy;
                        if ny < 0 || ny >= bh as i32 {
                            continue;
                        }
                        for dx in -1i32..=1 {
                            let nx = lx as i32 + dx;
                            if nx < 0 || nx >= bw as i32 {
                                continue;
                            }
                            if prev[ny as usize * bw + nx as usize] {
                                adj = true;
                                break;
                            }
                        }
                        if adj {
                            break;
                        }
                    }
                    if adj {
                        dilated[ly * bw + lx] = true;
                    }
                }
            }
        }

        // Fill each row using clean surrounding paper pixels from the same row when available.
        let sample_reach = (w / 16).clamp(10, 40);
        for ly in 0..bh {
            let y = fy0 + ly;
            let mut row_has_mask = false;
            let mut first_m = bw;
            let mut last_m = 0usize;
            for lx in 0..bw {
                if dilated[ly * bw + lx] {
                    row_has_mask = true;
                    first_m = first_m.min(lx);
                    last_m = last_m.max(lx);
                }
            }
            if !row_has_mask {
                continue;
            }

            let left_col = sample_row_paper_side(
                src,
                y,
                (fx0 + first_m).saturating_sub(sample_reach),
                (fx0 + first_m).saturating_sub(2),
                paper_luma,
            );
            let right_col = sample_row_paper_side(
                src,
                y,
                (fx0 + last_m + 2).min(w),
                (fx0 + last_m + sample_reach).min(w),
                paper_luma,
            );

            let span = (last_m.saturating_sub(first_m)).max(1) as u32;
            for lx in first_m..=last_m {
                if !dilated[ly * bw + lx] {
                    continue;
                }
                let fill = match (left_col, right_col) {
                    (Some(lc), Some(rc)) => {
                        let t = (lx - first_m) as u32;
                        let inv = span - t;
                        [
                            ((u32::from(lc[0]) * inv + u32::from(rc[0]) * t + span / 2) / span)
                                as u8,
                            ((u32::from(lc[1]) * inv + u32::from(rc[1]) * t + span / 2) / span)
                                as u8,
                            ((u32::from(lc[2]) * inv + u32::from(rc[2]) * t + span / 2) / span)
                                as u8,
                        ]
                    }
                    (Some(lc), None) => lc,
                    (None, Some(rc)) => rc,
                    (None, None) => fallback_paper,
                };
                out.set_pixel((fx0 + lx) as u32, y as u32, fill);
            }
        }
    }

    out
}

fn has_work_neighbor(mask: &[bool], ww: usize, wh: usize, wx: usize, wy: usize, r: i32) -> bool {
    for dy in -r..=r {
        let ny = wy as i32 + dy;
        if ny < 0 || ny >= wh as i32 {
            continue;
        }
        for dx in -r..=r {
            let nx = wx as i32 + dx;
            if nx < 0 || nx >= ww as i32 {
                continue;
            }
            if mask[ny as usize * ww + nx as usize] {
                return true;
            }
        }
    }
    false
}

fn estimate_ring_paper_rgb(
    src: &RgbBitmap,
    work_mask: &[bool],
    ww: usize,
    wh: usize,
    fbox: FingerBBox,
) -> ([u8; 3], i32) {
    let w = src.width as usize;
    let h = src.height as usize;
    let pad = (w.max(h) / 24).clamp(12, 48);
    let rx0 = fbox.x0.saturating_sub(pad);
    let rx1 = (fbox.x1 + pad).min(w - 1);
    let ry0 = fbox.y0.saturating_sub(pad);
    let ry1 = (fbox.y1 + pad).min(h - 1);

    let step = ((rx1 - rx0).max(ry1 - ry0) / 40).max(1);
    let mut rs = Vec::new();
    let mut gs = Vec::new();
    let mut bs = Vec::new();
    let mut ls = Vec::new();

    let mut y = ry0;
    while y <= ry1 {
        let wy = (y * wh / h).min(wh - 1);
        let mut x = rx0;
        while x <= rx1 {
            let wx = (x * ww / w).min(ww - 1);
            if !work_mask[wy * ww + wx] {
                let idx = (y * w + x) * 3;
                let (r, g, b) = (src.data[idx], src.data[idx + 1], src.data[idx + 2]);
                if !is_skin_rgb(r, g, b) {
                    rs.push(r);
                    gs.push(g);
                    bs.push(b);
                    ls.push(rgb_to_luma_rec601(r, g, b));
                }
            }
            x += step;
        }
        y += step;
    }

    if rs.is_empty() {
        return ([240, 240, 240], 240);
    }
    let pick = |buf: &mut [u8]| -> u8 {
        let k = (buf.len() - 1) * 75 / 100;
        let (_, &mut v, _) = buf.select_nth_unstable(k);
        v
    };
    let paper = [pick(&mut rs), pick(&mut gs), pick(&mut bs)];
    let paper_luma = i32::from(pick(&mut ls));
    (paper, paper_luma)
}

fn sample_row_paper_side(
    src: &RgbBitmap,
    y: usize,
    x0: usize,
    x1: usize,
    paper_luma: i32,
) -> Option<[u8; 3]> {
    if x1 <= x0 {
        return None;
    }
    let w = src.width as usize;
    let mut rs = Vec::new();
    let mut gs = Vec::new();
    let mut bs = Vec::new();
    for x in x0..x1 {
        let idx = (y * w + x) * 3;
        let (r, g, b) = (src.data[idx], src.data[idx + 1], src.data[idx + 2]);
        if is_skin_rgb(r, g, b) {
            continue;
        }
        let lum = i32::from(rgb_to_luma_rec601(r, g, b));
        if paper_luma - lum < 36 {
            rs.push(r);
            gs.push(g);
            bs.push(b);
        }
    }
    if rs.len() < 3 {
        return None;
    }
    let mid = rs.len() / 2;
    let (_, &mut r, _) = rs.select_nth_unstable(mid);
    let (_, &mut g, _) = gs.select_nth_unstable(mid);
    let (_, &mut b, _) = bs.select_nth_unstable(mid);
    Some([r, g, b])
}
