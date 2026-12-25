//! The path of a pen or a brush: which pixels it passes over, and painting them.

use crate::bitmap::{Area, Bitmap};

/// Calls `visit(y, first x, coverage)` for each row the path touches. Coverage runs from 0 to 1 and
/// counts a pixel once, however often the path crosses it.
pub fn rows(
    points: &[[f64; 2]],
    width: f64,
    (columns, lines): (usize, usize),
    mut visit: impl FnMut(usize, usize, &[f32]),
) {
    // half a pixel more fades the edge
    let reach = width / 2.0 + 0.5;
    let parts: Vec<[[f64; 2]; 2]> = match points {
        [] => return,
        [only] => vec![[*only, *only]],
        _ => points.windows(2).map(|p| [p[0], p[1]]).collect(),
    };
    let top = points.iter().map(|p| p[1]).fold(f64::INFINITY, f64::min);
    let bottom = points
        .iter()
        .map(|p| p[1])
        .fold(f64::NEG_INFINITY, f64::max);
    let first = (top - reach).floor().clamp(0.0, lines as f64) as usize;
    let last = (bottom + reach).ceil().clamp(0.0, lines as f64) as usize;
    let mut row = vec![0.0f32; columns];
    for line in first..last {
        let y = line as f64 + 0.5;
        let (mut from, mut to) = (columns, 0);
        for [a, b] in &parts {
            let Some((left, right)) = span(*a, *b, y, reach) else {
                continue;
            };
            let left = left.floor().clamp(0.0, columns as f64) as usize;
            let right = right.ceil().clamp(0.0, columns as f64) as usize;
            for (x, cover) in row.iter_mut().enumerate().take(right).skip(left) {
                let away = distance([x as f64 + 0.5, y], *a, *b);
                *cover = cover.max((reach - away).clamp(0.0, 1.0) as f32);
            }
            (from, to) = (from.min(left), to.max(right));
        }
        if from < to {
            visit(line, from, &row[from..to]);
            row[from..to].fill(0.0);
        }
    }
}

/// The part of the row `y` that can be within `reach` of the line from `a` to `b`.
fn span(a: [f64; 2], b: [f64; 2], y: f64, reach: f64) -> Option<(f64, f64)> {
    let (a, b) = if a[1] <= b[1] { (a, b) } else { (b, a) };
    if y < a[1] - reach || y > b[1] + reach {
        return None;
    }
    let fall = b[1] - a[1];
    let (p, q) = if fall == 0.0 {
        (a[0], b[0])
    } else {
        let x = |at: f64| a[0] + (b[0] - a[0]) * ((at - a[1]) / fall).clamp(0.0, 1.0);
        (x(y - reach), x(y + reach))
    };
    Some((p.min(q) - reach, p.max(q) + reach))
}

fn distance(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let square = dx * dx + dy * dy;
    let along = if square == 0.0 {
        0.0
    } else {
        (((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / square).clamp(0.0, 1.0)
    };
    (p[0] - a[0] - along * dx).hypot(p[1] - a[1] - along * dy)
}

/// Paints the path in one colour. It does not get denser where it crosses itself.
pub fn paint(b: &mut Bitmap, points: &[[f64; 2]], width: f64, color: [u8; 3], opacity: f64) {
    let size = (b.width, b.height);
    rows(points, width, size, |y, x, coverage| {
        let line = b.row_mut(y)[x * 4..].as_chunks_mut::<4>().0;
        for (p, cover) in line.iter_mut().zip(coverage) {
            let over = *cover * opacity as f32;
            if over == 0.0 {
                continue;
            }
            let under = f32::from(p[3]) / 255.0 * (1.0 - over);
            let alpha = over + under;
            for (c, new) in p.iter_mut().zip(color) {
                *c = ((f32::from(new) * over + f32::from(*c) * under) / alpha + 0.5) as u8;
            }
            p[3] = (alpha * 255.0 + 0.5) as u8;
        }
    });
}

/// The part of the picture the path touches, and how much of each of its pixels it covers. `None`
/// when it passes the picture by.
pub fn mask(points: &[[f64; 2]], width: f64, size: (usize, usize)) -> Option<(Area, Vec<f32>)> {
    let (mut left, mut top, mut right, mut bottom) = (size.0, size.1, 0, 0);
    rows(points, width, size, |y, x, coverage| {
        (left, right) = (left.min(x), right.max(x + coverage.len()));
        (top, bottom) = (top.min(y), y + 1);
    });
    if left >= right {
        return None;
    }
    let area = Area {
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
    };
    let mut cover = vec![0.0; area.width * area.height];
    rows(points, width, size, |y, x, coverage| {
        let at = (y - top) * area.width + x - left;
        cover[at..at + coverage.len()].copy_from_slice(coverage);
    });
    Some((area, cover))
}
