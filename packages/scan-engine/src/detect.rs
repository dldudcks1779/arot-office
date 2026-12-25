//! Model-free classical document corner detection (`detect_document`).
//!
//! Pipeline (all integer arithmetic, deterministic across architectures):
//! 1. Downscale to a working resolution (max long side 320 px) and convert to Rec.601 luma.
//! 2. Apply 5x5 morphological closing (dilate then erode) to erase interior text
//!    strokes while keeping the outer page silhouette intact.
//! 3. Smooth with a 5-tap separable Gaussian kernel `[1, 4, 6, 4, 1] / 16` and compute
//!    Sobel gradient magnitudes plus Canny edges.
//! 4. Extract candidate quadrilaterals from both Otsu foreground components and Canny
//!    edge components via Andrew's monotone-chain convex hull + iterative minimum-area
//!    vertex elimination down to 4 vertices.
//! 5. Score candidates by perpendicular edge gradient support along all four sides,
//!    area ratio, and interior angle regularity; return normalized `[0, 1]` corners
//!    ordered clockwise `[TL, TR, BR, BL]` with confidence in `[0, 1]`.

use crate::bitmap::{LumaBitmap, RgbBitmap, isqrt_u64};
use crate::{DocumentDetection, Point, Quad};

const WORK_MAX_LONG_SIDE: u32 = 320;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct IPt {
    x: i64,
    y: i64,
}

pub(crate) fn detect_document_from_rgb(src: &RgbBitmap) -> DocumentDetection {
    detect_document_from_rgb_with_work_size(src, WORK_MAX_LONG_SIDE)
}

pub(crate) fn detect_document_from_rgb_with_work_size(
    src: &RgbBitmap,
    max_long_side: u32,
) -> DocumentDetection {
    let work_rgb = src.downscale_to_max_long_side(max_long_side);
    let gray = work_rgb.to_luma();
    let w = gray.width as usize;
    let h = gray.height as usize;

    if w < 16 || h < 16 {
        return fallback_detection();
    }

    // Morphological close erases dark interior text so the page becomes a clean plateau.
    let closed = morph_close_5x5(&gray);
    let blurred = gaussian_5tap(&closed);
    let (grad_mag, grad_max) = sobel_magnitude(&blurred);

    if grad_max < 24 {
        // Uniform / featureless image.
        return fallback_detection();
    }

    let mut candidates: Vec<[IPt; 4]> = Vec::new();

    // Candidate source 1: Otsu foreground masks (both light page on dark desk and dark on light).
    let otsu = otsu_threshold(&blurred);
    collect_otsu_candidates(&blurred, otsu, true, &mut candidates);
    collect_otsu_candidates(&blurred, otsu, false, &mut candidates);

    // Candidate source 2: Canny edge connected components.
    let edges = canny_edges(&blurred, &grad_mag);
    collect_edge_candidates(&edges, w, h, &mut candidates);

    let img_area = (w * h) as i64;
    let mut best_quad: Option<[IPt; 4]> = None;
    let mut best_score: i64 = 0;

    for raw_quad in candidates {
        let Some(ordered) = order_clockwise_from_tl(raw_quad) else {
            continue;
        };
        let area = polygon_area2(&ordered) / 2;
        // Require document to occupy 8% .. 97% of the frame.
        if area * 100 < img_area * 8 || area * 100 > img_area * 97 {
            continue;
        }
        if !angles_within_bounds(&ordered) {
            continue;
        }

        // Edge gradient support along all four sides (0..=1000).
        let (support, min_side_support) = edge_support_score(&ordered, &grad_mag, w, h, grad_max);
        if min_side_support < 180 || support < 350 {
            continue;
        }

        // Mild preference for larger pages (up to 75% of frame) and stronger edge support.
        let area_pct = ((area * 100) / img_area).min(75);
        let score = support * 7 + min_side_support * 3 + area_pct * 4;
        if score > best_score {
            best_score = score;
            best_quad = Some(ordered);
        }
    }

    let Some(winner) = best_quad else {
        return fallback_detection();
    };

    // Recompute support for clean [0, 1] confidence.
    let (support, min_side) = edge_support_score(&winner, &grad_mag, w, h, grad_max);
    let conf_milli = ((support * 7 + min_side * 3) / 10).clamp(0, 1000);
    if conf_milli < 350 {
        return fallback_detection();
    }

    // Map working pixel coordinates back to normalized [0.0, 1.0].
    let wf = w as f64;
    let hf = h as f64;
    let to_norm = |p: IPt| {
        let x = ((p.x as f64 + 0.5) / wf).clamp(0.0, 1.0);
        let y = ((p.y as f64 + 0.5) / hf).clamp(0.0, 1.0);
        // Quantize to micro-units for exact cross-platform reproducibility.
        Point::new(
            (x * 1_000_000.0).round() / 1_000_000.0,
            (y * 1_000_000.0).round() / 1_000_000.0,
        )
    };

    DocumentDetection {
        quad: Quad {
            top_left: to_norm(winner[0]),
            top_right: to_norm(winner[1]),
            bottom_right: to_norm(winner[2]),
            bottom_left: to_norm(winner[3]),
        },
        confidence: (conf_milli as f64) / 1000.0,
        found: true,
    }
}

fn fallback_detection() -> DocumentDetection {
    DocumentDetection {
        quad: Quad::full_frame(),
        confidence: 0.0,
        found: false,
    }
}

fn morph_close_5x5(src: &LumaBitmap) -> LumaBitmap {
    let dilated = morph_separable(src, 2, true);
    morph_separable(&dilated, 2, false)
}

fn morph_separable(src: &LumaBitmap, radius: usize, dilate: bool) -> LumaBitmap {
    let w = src.width as usize;
    let h = src.height as usize;
    let mut tmp = vec![0u8; w * h];
    for y in 0..h {
        let row = &src.data[y * w..(y + 1) * w];
        let dst = &mut tmp[y * w..(y + 1) * w];
        for (x, dst_px) in dst.iter_mut().enumerate().take(w) {
            let x0 = x.saturating_sub(radius);
            let x1 = (x + radius).min(w - 1);
            let mut acc = row[x0];
            for &v in &row[(x0 + 1)..=x1] {
                acc = if dilate { acc.max(v) } else { acc.min(v) };
            }
            *dst_px = acc;
        }
    }
    let mut out = vec![0u8; w * h];
    for y in 0..h {
        let y0 = y.saturating_sub(radius);
        let y1 = (y + radius).min(h - 1);
        for x in 0..w {
            let mut acc = tmp[y0 * w + x];
            for sy in (y0 + 1)..=y1 {
                let v = tmp[sy * w + x];
                acc = if dilate { acc.max(v) } else { acc.min(v) };
            }
            out[y * w + x] = acc;
        }
    }
    LumaBitmap {
        width: src.width,
        height: src.height,
        data: out,
    }
}

fn gaussian_5tap(src: &LumaBitmap) -> LumaBitmap {
    let w = src.width as usize;
    let h = src.height as usize;
    let mut tmp = vec![0u8; w * h];
    for y in 0..h {
        let row = &src.data[y * w..(y + 1) * w];
        let dst = &mut tmp[y * w..(y + 1) * w];
        for x in 0..w {
            let p0 = u32::from(row[x.saturating_sub(2)]);
            let p1 = u32::from(row[x.saturating_sub(1)]);
            let p2 = u32::from(row[x]);
            let p3 = u32::from(row[(x + 1).min(w - 1)]);
            let p4 = u32::from(row[(x + 2).min(w - 1)]);
            dst[x] = ((p0 + 4 * p1 + 6 * p2 + 4 * p3 + p4 + 8) >> 4) as u8;
        }
    }
    let mut out = vec![0u8; w * h];
    for y in 0..h {
        let y0 = y.saturating_sub(2);
        let y1 = y.saturating_sub(1);
        let y3 = (y + 1).min(h - 1);
        let y4 = (y + 2).min(h - 1);
        for x in 0..w {
            let p0 = u32::from(tmp[y0 * w + x]);
            let p1 = u32::from(tmp[y1 * w + x]);
            let p2 = u32::from(tmp[y * w + x]);
            let p3 = u32::from(tmp[y3 * w + x]);
            let p4 = u32::from(tmp[y4 * w + x]);
            out[y * w + x] = ((p0 + 4 * p1 + 6 * p2 + 4 * p3 + p4 + 8) >> 4) as u8;
        }
    }
    LumaBitmap {
        width: src.width,
        height: src.height,
        data: out,
    }
}

fn sobel_magnitude(src: &LumaBitmap) -> (Vec<u16>, u16) {
    let w = src.width as usize;
    let h = src.height as usize;
    let mut mag = vec![0u16; w * h];
    let mut max_m = 0u16;

    for y in 1..(h - 1) {
        for x in 1..(w - 1) {
            let tl = i32::from(src.data[(y - 1) * w + (x - 1)]);
            let tc = i32::from(src.data[(y - 1) * w + x]);
            let tr = i32::from(src.data[(y - 1) * w + (x + 1)]);
            let ml = i32::from(src.data[y * w + (x - 1)]);
            let mr = i32::from(src.data[y * w + (x + 1)]);
            let bl = i32::from(src.data[(y + 1) * w + (x - 1)]);
            let bc = i32::from(src.data[(y + 1) * w + x]);
            let br = i32::from(src.data[(y + 1) * w + (x + 1)]);

            let gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
            let gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
            let m =
                isqrt_u64((i64::from(gx) * i64::from(gx) + i64::from(gy) * i64::from(gy)) as u64)
                    .min(u64::from(u16::MAX)) as u16;
            mag[y * w + x] = m;
            if m > max_m {
                max_m = m;
            }
        }
    }
    (mag, max_m)
}

/// Pure-integer Otsu global threshold.
fn otsu_threshold(img: &LumaBitmap) -> u8 {
    let mut hist = [0u64; 256];
    for &v in &img.data {
        hist[usize::from(v)] += 1;
    }
    let total = img.data.len() as u64;
    let mut total_sum = 0u64;
    for (i, &c) in hist.iter().enumerate() {
        total_sum += (i as u64) * c;
    }

    let mut w_bg = 0u64;
    let mut sum_bg = 0u64;
    let mut best_t = 128u8;
    let mut best_var: u128 = 0;

    for (t, &c) in hist.iter().enumerate().take(255) {
        w_bg += c;
        if w_bg == 0 {
            continue;
        }
        let w_fg = total - w_bg;
        if w_fg == 0 {
            break;
        }
        sum_bg += (t as u64) * c;
        // Maximize between-class variance numerator:
        // (sum_bg * total - w_bg * total_sum)^2 / (w_bg * w_fg)
        let lhs = u128::from(sum_bg) * u128::from(total);
        let rhs = u128::from(w_bg) * u128::from(total_sum);
        let diff = lhs.abs_diff(rhs);
        let var = (diff / u128::from(total)) * (diff / u128::from(total))
            / (u128::from(w_bg) * u128::from(w_fg)).max(1);
        if var > best_var {
            best_var = var;
            best_t = t as u8;
        }
    }
    best_t
}

fn collect_otsu_candidates(
    img: &LumaBitmap,
    threshold: u8,
    bright_fg: bool,
    out: &mut Vec<[IPt; 4]>,
) {
    let w = img.width as usize;
    let h = img.height as usize;
    let mut mask = vec![false; w * h];
    for (i, &v) in img.data.iter().enumerate() {
        mask[i] = if bright_fg {
            v > threshold
        } else {
            v <= threshold
        };
    }
    extract_component_quads(&mask, w, h, true, out);
}

fn canny_edges(img: &LumaBitmap, grad_mag: &[u16]) -> Vec<bool> {
    let w = img.width as usize;
    let h = img.height as usize;

    // Adaptive high threshold from the 88th percentile of non-zero gradient magnitudes.
    let mut nz: Vec<u16> = grad_mag.iter().copied().filter(|&m| m >= 16).collect();
    if nz.is_empty() {
        return vec![false; w * h];
    }
    let idx = (nz.len() - 1) * 88 / 100;
    let (_, hi_ref, _) = nz.select_nth_unstable(idx);
    let hi = (*hi_ref).max(36);
    let lo = (hi / 2).max(18);

    // 2 = strong, 1 = weak, 0 = none
    let mut state = vec![0u8; w * h];
    let mut stack = Vec::new();
    for y in 1..(h - 1) {
        for x in 1..(w - 1) {
            let m = grad_mag[y * w + x];
            if m >= hi {
                state[y * w + x] = 2;
                stack.push((x, y));
            } else if m >= lo {
                state[y * w + x] = 1;
            }
        }
    }

    // Hysteresis flood fill from strong edges into 8-connected weak edges.
    while let Some((x, y)) = stack.pop() {
        for dy in -1i32..=1 {
            for dx in -1i32..=1 {
                if dx == 0 && dy == 0 {
                    continue;
                }
                let nx = (x as i32 + dx) as usize;
                let ny = (y as i32 + dy) as usize;
                if nx > 0 && nx + 1 < w && ny > 0 && ny + 1 < h {
                    let ni = ny * w + nx;
                    if state[ni] == 1 {
                        state[ni] = 2;
                        stack.push((nx, ny));
                    }
                }
            }
        }
    }

    // Dilate edges by 1px to bridge small gaps along the document outline.
    let mut edges = vec![false; w * h];
    for y in 1..(h - 1) {
        for x in 1..(w - 1) {
            if state[y * w + x] == 2 {
                for dy in (y - 1)..=(y + 1) {
                    for dx in (x - 1)..=(x + 1) {
                        edges[dy * w + dx] = true;
                    }
                }
            }
        }
    }
    edges
}

fn collect_edge_candidates(edges: &[bool], w: usize, h: usize, out: &mut Vec<[IPt; 4]>) {
    extract_component_quads(edges, w, h, false, out);
}

fn extract_component_quads(
    mask: &[bool],
    w: usize,
    h: usize,
    check_fill_area: bool,
    out: &mut Vec<[IPt; 4]>,
) {
    let mut visited = vec![false; w * h];
    let mut stack = Vec::new();
    let img_area = w * h;

    for sy in 0..h {
        for sx in 0..w {
            let start = sy * w + sx;
            if !mask[start] || visited[start] {
                continue;
            }
            visited[start] = true;
            stack.clear();
            stack.push((sx, sy));

            let mut count = 0usize;
            let mut min_x = sx;
            let mut max_x = sx;
            let mut min_y = sy;
            let mut max_y = sy;
            let mut boundary_pts: Vec<IPt> = Vec::new();

            while let Some((x, y)) = stack.pop() {
                count += 1;
                if x < min_x {
                    min_x = x;
                }
                if x > max_x {
                    max_x = x;
                }
                if y < min_y {
                    min_y = y;
                }
                if y > max_y {
                    max_y = y;
                }

                let mut is_border = x == 0 || y == 0 || x + 1 == w || y + 1 == h;
                for dy in -1i32..=1 {
                    for dx in -1i32..=1 {
                        if dx == 0 && dy == 0 {
                            continue;
                        }
                        let nx = x as i32 + dx;
                        let ny = y as i32 + dy;
                        if nx < 0 || ny < 0 || nx >= w as i32 || ny >= h as i32 {
                            continue;
                        }
                        let ni = ny as usize * w + nx as usize;
                        if mask[ni] {
                            if !visited[ni] {
                                visited[ni] = true;
                                stack.push((nx as usize, ny as usize));
                            }
                        } else if dx == 0 || dy == 0 {
                            is_border = true;
                        }
                    }
                }
                if is_border {
                    boundary_pts.push(IPt {
                        x: x as i64,
                        y: y as i64,
                    });
                }
            }

            let bbox_area = (max_x - min_x + 1) * (max_y - min_y + 1);
            if bbox_area * 100 < img_area * 8 {
                continue;
            }
            if check_fill_area && (count * 100 < img_area * 8 || count * 100 > img_area * 96) {
                continue;
            }
            if boundary_pts.len() < 4 {
                continue;
            }

            let hull = convex_hull(boundary_pts);
            if let Some(quad) = simplify_hull_to_quad(&hull) {
                out.push(quad);
            }
        }
    }
}

/// Andrew's monotone chain convex hull (strictly integer arithmetic).
fn convex_hull(mut pts: Vec<IPt>) -> Vec<IPt> {
    pts.sort_unstable();
    pts.dedup();
    if pts.len() <= 3 {
        return pts;
    }

    let mut lower: Vec<IPt> = Vec::new();
    for &p in &pts {
        while lower.len() >= 2 && cross(lower[lower.len() - 2], lower[lower.len() - 1], p) <= 0 {
            lower.pop();
        }
        lower.push(p);
    }

    let mut upper: Vec<IPt> = Vec::new();
    for &p in pts.iter().rev() {
        while upper.len() >= 2 && cross(upper[upper.len() - 2], upper[upper.len() - 1], p) <= 0 {
            upper.pop();
        }
        upper.push(p);
    }

    lower.pop();
    upper.pop();
    lower.extend(upper);
    lower
}

/// Simplifies a convex hull to 4 corners by iteratively removing the vertex whose
/// triangle with its two neighbors has the smallest area (Visvalingam-Whyatt).
fn simplify_hull_to_quad(hull: &[IPt]) -> Option<[IPt; 4]> {
    if hull.len() < 4 {
        return None;
    }
    let mut poly = hull.to_vec();
    while poly.len() > 4 {
        let n = poly.len();
        let mut min_idx = 0usize;
        let mut min_area = i64::MAX;
        for i in 0..n {
            let prev = poly[(i + n - 1) % n];
            let curr = poly[i];
            let next = poly[(i + 1) % n];
            let area2 = cross(prev, curr, next).abs();
            if area2 < min_area {
                min_area = area2;
                min_idx = i;
            }
        }
        poly.remove(min_idx);
    }
    Some([poly[0], poly[1], poly[2], poly[3]])
}

#[inline]
fn cross(o: IPt, a: IPt, b: IPt) -> i64 {
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
}

/// Twice the signed area of a 4-vertex polygon (positive when clockwise in image coords).
fn polygon_area2(q: &[IPt; 4]) -> i64 {
    let mut s = 0i64;
    for i in 0..4 {
        let a = q[i];
        let b = q[(i + 1) % 4];
        s += a.x * b.y - b.x * a.y;
    }
    s
}

/// Orders 4 vertices clockwise in image coordinates (`y` downward) starting at top-left.
/// Returns `None` if the quad is not strictly convex.
fn order_clockwise_from_tl(mut pts: [IPt; 4]) -> Option<[IPt; 4]> {
    // Ensure clockwise orientation in screen coords (positive signed area).
    if polygon_area2(&pts) < 0 {
        pts.reverse();
    }
    // Verify strict convexity: every consecutive turn must have positive cross product.
    for i in 0..4 {
        if cross(pts[i], pts[(i + 1) % 4], pts[(i + 2) % 4]) <= 0 {
            return None;
        }
    }
    // Rotate cyclic order so index 0 is the corner closest to top-left (minimum x + y).
    let mut tl_idx = 0usize;
    let mut best_sum = i64::MAX;
    for (i, p) in pts.iter().enumerate() {
        let s = p.x + p.y;
        if s < best_sum {
            best_sum = s;
            tl_idx = i;
        }
    }
    Some([
        pts[tl_idx],
        pts[(tl_idx + 1) % 4],
        pts[(tl_idx + 2) % 4],
        pts[(tl_idx + 3) % 4],
    ])
}

/// Rejects quads with overly sharp or obtuse corners (`cos^2(theta) > 0.60`, i.e.,
/// angles outside roughly `[39°, 141°]`).
fn angles_within_bounds(q: &[IPt; 4]) -> bool {
    for i in 0..4 {
        let prev = q[(i + 3) % 4];
        let curr = q[i];
        let next = q[(i + 1) % 4];
        let ux = prev.x - curr.x;
        let uy = prev.y - curr.y;
        let vx = next.x - curr.x;
        let vy = next.y - curr.y;
        let len_u2 = (ux * ux + uy * uy) as u128;
        let len_v2 = (vx * vx + vy * vy) as u128;
        if len_u2 < 16 || len_v2 < 16 {
            return false;
        }
        let dot = (ux * vx + uy * vy).unsigned_abs() as u128;
        // cos^2(theta) = dot^2 / (len_u2 * len_v2) <= 0.60
        if dot * dot * 100 > len_u2 * len_v2 * 60 {
            return false;
        }
    }
    true
}

/// Measures gradient support along all 4 sides of `q` in `[0, 1000]`.
/// Returns `(overall_support, min_side_support)`.
fn edge_support_score(
    q: &[IPt; 4],
    grad_mag: &[u16],
    w: usize,
    h: usize,
    grad_max: u16,
) -> (i64, i64) {
    let thresh = (u32::from(grad_max) / 6).max(28) as u16;
    const SAMPLES: i64 = 32;
    let mut side_scores = [0i64; 4];

    for side in 0..4 {
        let a = q[side];
        let b = q[(side + 1) % 4];
        let mut hits = 0i64;
        // Sample interior of the edge (skip exact endpoints to reduce corner noise).
        for s in 1..SAMPLES {
            let px = (a.x * (SAMPLES - s) + b.x * s + SAMPLES / 2) / SAMPLES;
            let py = (a.y * (SAMPLES - s) + b.y * s + SAMPLES / 2) / SAMPLES;

            // Search a 5x5 neighborhood around the edge point for strong gradient support.
            let mut local_max = 0u16;
            for dy in -2i64..=2 {
                let ny = py + dy;
                if ny < 0 || ny >= h as i64 {
                    continue;
                }
                for dx in -2i64..=2 {
                    let nx = px + dx;
                    if nx < 0 || nx >= w as i64 {
                        continue;
                    }
                    let m = grad_mag[ny as usize * w + nx as usize];
                    if m > local_max {
                        local_max = m;
                    }
                }
            }
            if local_max >= thresh {
                hits += 1;
            }
        }
        side_scores[side] = (hits * 1000) / (SAMPLES - 1);
    }

    let avg = (side_scores[0] + side_scores[1] + side_scores[2] + side_scores[3]) / 4;
    let min_side = *side_scores.iter().min().unwrap_or(&0);
    (avg, min_side)
}
