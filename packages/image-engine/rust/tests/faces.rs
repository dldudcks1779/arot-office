//! The face finder: its arithmetic against ONNX Runtime's, and what it makes of drawn faces.

use image_engine::bitmap::Bitmap;
use image_engine::face_net::{self, Planes};
use image_engine::faces;
use serde::Deserialize;

#[derive(Deserialize)]
struct Recorded {
    width: usize,
    height: usize,
    levels: Vec<Level>,
}

#[derive(Deserialize)]
struct Level {
    stride: usize,
    cls: Vec<f32>,
    obj: Vec<f32>,
    /// Place after place, four values each.
    bbox: Vec<f32>,
}

/// The pattern the recorded answers belong to.
fn pattern(width: usize, height: usize) -> Planes {
    let mut planes = Planes::new(3, width, height).unwrap();
    let mut seed = 7u64;
    for c in 0..3 {
        for y in 0..height {
            for x in 0..width {
                seed = (seed * 1_103_515_245 + 12_345) & 0x7fff_ffff;
                let noise = (seed >> 16) as usize & 63;
                planes.row_mut(c, y)[x] = ((x * 2 + y * (c + 1) + noise) % 256) as f32;
            }
        }
    }
    planes
}

#[test]
fn the_network_gives_the_recorded_answers() {
    let recorded: Recorded = serde_json::from_str(include_str!("faces-golden.json")).unwrap();
    let levels = face_net::run(&pattern(recorded.width, recorded.height)).unwrap();
    for (level, expected) in levels.iter().zip(&recorded.levels) {
        assert_eq!(level.stride, expected.stride);
        let places = expected.cls.len();
        let place = (0..places * 4).map(|i| level.place.data[(i % 4) * places + i / 4]);
        let pairs = (level.class.iter().copied().zip(&expected.cls))
            .chain(level.object.iter().copied().zip(&expected.obj))
            .chain(place.zip(&expected.bbox));
        for (ours, theirs) in pairs {
            assert!((ours - theirs).abs() < 2e-3, "{ours} is not {theirs}");
        }
    }
}

fn disc(b: &mut Bitmap, (cx, cy): (f64, f64), (rx, ry): (f64, f64), colour: [u8; 3]) {
    for y in 0..b.height {
        for (x, p) in b.row_mut(y).as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let (dx, dy) = ((x as f64 - cx) / rx, (y as f64 - cy) / ry);
            if dx * dx + dy * dy <= 1.0 {
                p[..3].copy_from_slice(&colour);
            }
        }
    }
}

/// A head with hair, eyes, brows, a nose and a mouth, `r` pixels from the middle to the ear.
fn draw_face(b: &mut Bitmap, x: f64, y: f64, r: f64) {
    disc(b, (x, y - r * 0.25), (r * 1.12, r * 1.2), [50, 34, 28]);
    disc(b, (x, y + r * 0.1), (r * 0.92, r * 1.15), [226, 178, 150]);
    for side in [-1.0, 1.0] {
        let at = x + side * r * 0.38;
        disc(b, (at, y - r * 0.32), (r * 0.24, r * 0.05), [60, 42, 36]);
        disc(b, (at, y - r * 0.08), (r * 0.19, r * 0.1), [250, 248, 245]);
        disc(b, (at, y - r * 0.08), (r * 0.09, r * 0.1), [40, 28, 24]);
    }
    disc(b, (x, y + r * 0.3), (r * 0.13, r * 0.1), [200, 146, 120]);
    disc(b, (x, y + r * 0.66), (r * 0.34, r * 0.1), [176, 74, 74]);
}

fn paper(width: usize, height: usize) -> Bitmap {
    Bitmap::from_rgba(width, height, [186, 205, 214, 255].repeat(width * height)).unwrap()
}

#[test]
fn large_and_small_faces_are_found_once_each() {
    let mut picture = paper(1500, 900);
    let people = [
        (300.0, 330.0, 170.0),
        (800.0, 300.0, 60.0),
        (1050.0, 320.0, 30.0),
        (1300.0, 700.0, 16.0),
    ];
    for (x, y, r) in people {
        draw_face(&mut picture, x, y, r);
    }
    let found = faces::find(&picture).unwrap();
    assert_eq!(found.len(), people.len(), "{found:?}");
    for (x, y, r) in people {
        let at = found.iter().find(|f| {
            let (cx, cy) = (f.x + f.width / 2.0, f.y + f.height / 2.0);
            ((cx as f64) - x).hypot(cy as f64 - y) < r * 0.5
        });
        let face = at.unwrap_or_else(|| panic!("nothing at {x}, {y}: {found:?}"));
        assert!(
            (f64::from(face.width) / (r * 2.0) - 0.85).abs() < 0.35,
            "{face:?}"
        );
    }
}

#[test]
fn a_picture_without_faces_has_none() {
    assert_eq!(faces::find(&paper(640, 480)).unwrap(), []);
    assert_eq!(faces::find(&paper(1, 1)).unwrap(), []);
    assert_eq!(faces::find(&paper(3000, 2)).unwrap(), []);
}
