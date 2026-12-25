//! Which strokes are saved together as one ink annotation.
//!
//! Strokes written one after another on the same page with the same tool, colour and base
//! width share an annotation. A pause longer than `gap_ms`, a jump farther than
//! `distance_ratio` of the page's longer side, or a stroke with another pen in between
//! starts a new one.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupStroke {
    pub page: u32,
    pub tool: String,
    pub color: String,
    pub width: f64,
    pub start_ms: f64,
    pub end_ms: f64,
    /// Bounding box `[x0, y0, x1, y1]`, in the same units as `page_size`.
    pub rect: [f64; 4],
    /// `[width, height]` of the stroke's page.
    pub page_size: [f64; 2],
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GroupOptions {
    pub gap_ms: f64,
    pub distance_ratio: f64,
}

impl Default for GroupOptions {
    fn default() -> Self {
        Self {
            gap_ms: 2000.0,
            distance_ratio: 0.2,
        }
    }
}

fn same_pen(a: &GroupStroke, b: &GroupStroke) -> bool {
    a.page == b.page && a.tool == b.tool && a.color == b.color && (a.width - b.width).abs() < 1e-6
}

fn rect_gap(a: &[f64; 4], b: &[f64; 4]) -> f64 {
    let span = |r: &[f64; 4]| {
        (
            r[0].min(r[2]),
            r[0].max(r[2]),
            r[1].min(r[3]),
            r[1].max(r[3]),
        )
    };
    let (ax0, ax1, ay0, ay1) = span(a);
    let (bx0, bx1, by0, by1) = span(b);
    let dx = (bx0 - ax1).max(ax0 - bx1).max(0.0);
    let dy = (by0 - ay1).max(ay0 - by1).max(0.0);
    dx.hypot(dy)
}

/// Groups of stroke indices, each in writing order, the groups ordered by their first stroke.
pub fn plan_groups(strokes: &[GroupStroke], options: &GroupOptions) -> Vec<Vec<usize>> {
    let mut order: Vec<usize> = (0..strokes.len()).collect();
    order.sort_by(|&a, &b| {
        strokes[a]
            .start_ms
            .total_cmp(&strokes[b].start_ms)
            .then(a.cmp(&b))
    });

    let mut groups: Vec<Vec<usize>> = Vec::new();
    // The group each page is writing into: (page, group index).
    let mut open: Vec<(u32, usize)> = Vec::new();
    for i in order {
        let s = &strokes[i];
        let slot = open.iter().position(|(page, _)| *page == s.page);
        let joins = slot.is_some_and(|slot| {
            let group = &groups[open[slot].1];
            let last = &strokes[*group.last().expect("groups are never empty")];
            let reach = options.distance_ratio * s.page_size[0].max(s.page_size[1]);
            same_pen(s, last)
                && s.start_ms - last.end_ms <= options.gap_ms
                && rect_gap(&s.rect, &last.rect) <= reach
        });
        match (slot, joins) {
            (Some(slot), true) => groups[open[slot].1].push(i),
            (slot, _) => {
                groups.push(vec![i]);
                let entry = (s.page, groups.len() - 1);
                match slot {
                    Some(slot) => open[slot] = entry,
                    None => open.push(entry),
                }
            }
        }
    }
    groups
}
