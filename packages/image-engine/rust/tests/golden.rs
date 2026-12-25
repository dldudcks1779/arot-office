//! The colour filters against recorded results of ImageFilters.js (MIT), see `golden.json`.

use image_engine::bitmap::Bitmap;
use image_engine::filters;
use serde::Deserialize;

#[derive(Deserialize)]
struct Case {
    filter: String,
    args: Vec<f64>,
    width: usize,
    height: usize,
    input: String,
    output: String,
}

fn bytes(hex: &str) -> Vec<u8> {
    (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
        .collect()
}

#[test]
fn filters_match_the_recorded_results() {
    let cases: Vec<Case> = serde_json::from_str(include_str!("golden.json")).unwrap();
    assert_eq!(cases.len(), 80);
    for (n, case) in cases.iter().enumerate() {
        let mut b = Bitmap::from_rgba(case.width, case.height, bytes(&case.input)).unwrap();
        let a = &case.args;
        // The library works in 64-bit floats and cuts `sharpen` off instead of rounding it. The
        // faster arithmetic here may land on the next value. The rest has to be equal.
        let tolerance = match case.filter.as_str() {
            "brightnessContrast" => {
                filters::brightness_contrast(&mut b, a[0], a[1]);
                0
            }
            "hueSaturation" => {
                filters::hue_saturation(&mut b, a[0], a[1], a[2]);
                1
            }
            "mosaic" => {
                filters::mosaic(&mut b, a[0] as usize);
                0
            }
            "sepia" => {
                filters::sepia(&mut b);
                1
            }
            "sharpen" => {
                filters::sharpen(&mut b, a[0]);
                1
            }
            other => panic!("unknown filter {other}"),
        };
        let off =
            b.px.iter()
                .zip(bytes(&case.output))
                .map(|(x, y)| x.abs_diff(y))
                .max();
        assert!(
            off <= Some(tolerance),
            "case {n} ({} {a:?}) is off by {off:?}",
            case.filter
        );
    }
}
