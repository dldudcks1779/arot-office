//! WebAssembly bindings. Points travel as flat `Float64Array`s; structured input and output
//! as JSON text. Errors are thrown as JSON text `{"code", "message"}`.

use crate::erase::{InkPath, Target, erase_parts, hit_targets};
use crate::geom::Point;
use crate::group::{GroupOptions, GroupStroke, plan_groups};
use crate::lasso::lasso_select;
use crate::outline::{Tool, stroke_outline};
use crate::shape::{ShapeOptions, recognize_shape, straight_line};
use crate::simplify::{simplify_indices, simplify_stroke};
use crate::smooth::{SmoothedPoint, Smoother, Strength, smooth_stroke};
use serde::de::DeserializeOwned;
use wasm_bindgen::prelude::*;

fn error(code: &str, message: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(
        &serde_json::json!({ "code": code, "message": message.to_string() }).to_string(),
    )
}

fn parse<T: DeserializeOwned>(what: &str, json: &str) -> Result<T, JsValue> {
    serde_json::from_str(json).map_err(|e| error("bad_input", format!("{what}: {e}")))
}

fn strength(name: &str) -> Result<Strength, JsValue> {
    Strength::parse(name).ok_or_else(|| error("bad_input", format!("unknown strength {name:?}")))
}

fn tool(name: &str) -> Result<Tool, JsValue> {
    Tool::parse(name).ok_or_else(|| error("bad_input", format!("unknown tool {name:?}")))
}

fn flat(points: Vec<SmoothedPoint>) -> Vec<f64> {
    points
        .into_iter()
        .flat_map(|p| [p.x, p.y, p.t, p.pressure])
        .collect()
}

fn tuples<const N: usize>(flat: &[f64]) -> Vec<[f64; N]> {
    flat.as_chunks::<N>().0.to_vec()
}

fn points(flat: &[f64]) -> Vec<Point> {
    flat.as_chunks::<2>()
        .0
        .iter()
        .map(|c| Point::new(c[0], c[1]))
        .collect()
}

/// Smooths the stroke being written. Each call returns new `[x, y, t, pressure]` samples.
#[wasm_bindgen]
pub struct WasmSmoother {
    inner: Smoother,
    replaced: usize,
}

#[wasm_bindgen]
impl WasmSmoother {
    #[wasm_bindgen(constructor)]
    pub fn new(strength_name: &str, units_per_px: f64) -> Result<WasmSmoother, JsValue> {
        Ok(Self {
            inner: Smoother::new(strength(strength_name)?, units_per_px),
            replaced: 0,
        })
    }

    pub fn begin(&mut self, x: f64, y: f64, t: f64, pressure: f64) -> Vec<f64> {
        flat(self.inner.begin(x, y, t, pressure))
    }

    pub fn extend(&mut self, x: f64, y: f64, t: f64, pressure: f64) -> Vec<f64> {
        flat(self.inner.extend(x, y, t, pressure))
    }

    pub fn finish(&mut self, x: f64, y: f64, t: f64, pressure: f64) -> Vec<f64> {
        let end = self.inner.finish(x, y, t, pressure);
        self.replaced = end.replaced;
        flat(end.points)
    }

    /// How many samples given out before the last `finish` replaced.
    pub fn replaced(&self) -> usize {
        self.replaced
    }

    pub fn predict(&mut self) -> Vec<f64> {
        flat(self.inner.predict())
    }
}

#[wasm_bindgen]
pub fn wasm_smooth_stroke(
    samples: &[f64],
    strength_name: &str,
    units_per_px: f64,
) -> Result<Vec<f64>, JsValue> {
    Ok(flat(smooth_stroke(
        &tuples::<4>(samples),
        strength(strength_name)?,
        units_per_px,
    )))
}

#[wasm_bindgen]
pub struct WasmOutline {
    polygon: Vec<f64>,
    widths: Vec<f64>,
}

#[wasm_bindgen]
impl WasmOutline {
    pub fn polygon(&self) -> Vec<f64> {
        self.polygon.clone()
    }

    pub fn widths(&self) -> Vec<f64> {
        self.widths.clone()
    }
}

#[wasm_bindgen]
pub fn wasm_stroke_outline(
    points: &[f64],
    width: f64,
    tool_name: &str,
    use_pressure: bool,
) -> Result<WasmOutline, JsValue> {
    let outline = stroke_outline(&tuples::<3>(points), width, tool(tool_name)?, use_pressure);
    Ok(WasmOutline {
        polygon: outline.polygon.iter().flat_map(|p| [p.x, p.y]).collect(),
        widths: outline.widths,
    })
}

#[wasm_bindgen]
pub fn wasm_simplify_indices(points: &[f64], stride: usize, epsilon: f64) -> Vec<u32> {
    let stride = stride.max(2);
    let pts: Vec<Point> = points
        .chunks_exact(stride)
        .map(|c| Point::new(c[0], c[1]))
        .collect();
    simplify_indices(&pts, epsilon)
        .into_iter()
        .map(|i| i as u32)
        .collect()
}

#[wasm_bindgen]
pub fn wasm_simplify_stroke(
    points: &[f64],
    width: f64,
    tool_name: &str,
    use_pressure: bool,
    epsilon: f64,
) -> Result<Vec<u32>, JsValue> {
    let kept = simplify_stroke(
        &tuples::<3>(points),
        width,
        tool(tool_name)?,
        use_pressure,
        epsilon,
    );
    Ok(kept.into_iter().map(|i| i as u32).collect())
}

/// The recognised shape as JSON, or `null`.
#[wasm_bindgen]
pub fn wasm_recognize_shape(points_xy: &[f64], include_line: bool, unit_scale: f64) -> String {
    let options = ShapeOptions {
        include_line,
        unit_scale,
    };
    serde_json::to_string(&recognize_shape(&points(points_xy), &options))
        .unwrap_or_else(|_| "null".into())
}

/// `[x1, y1, x2, y2]`, or empty when the stroke has no length.
#[wasm_bindgen]
pub fn wasm_straight_line(points_xy: &[f64]) -> Vec<f64> {
    straight_line(&points(points_xy))
        .map(|(a, b)| vec![a.x, a.y, b.x, b.y])
        .unwrap_or_default()
}

#[wasm_bindgen]
pub fn wasm_hit_targets(targets_json: &str, trail: &[f64]) -> Result<Vec<u32>, JsValue> {
    let targets: Vec<Target> = parse("targets", targets_json)?;
    Ok(hit_targets(&targets, &tuples::<3>(trail))
        .into_iter()
        .map(|i| i as u32)
        .collect())
}

#[wasm_bindgen]
pub fn wasm_erase_parts(paths_json: &str, trail: &[f64]) -> Result<String, JsValue> {
    let paths: Vec<InkPath> = parse("paths", paths_json)?;
    serde_json::to_string(&erase_parts(&paths, &tuples::<3>(trail)))
        .map_err(|e| error("internal", e))
}

#[wasm_bindgen]
pub fn wasm_lasso_select(
    ring_xy: &[f64],
    targets_json: &str,
    ratio: f64,
) -> Result<Vec<u32>, JsValue> {
    let targets: Vec<Target> = parse("targets", targets_json)?;
    Ok(lasso_select(&points(ring_xy), &targets, ratio)
        .into_iter()
        .map(|i| i as u32)
        .collect())
}

#[wasm_bindgen]
pub fn wasm_plan_groups(strokes_json: &str, options_json: &str) -> Result<String, JsValue> {
    let strokes: Vec<GroupStroke> = parse("strokes", strokes_json)?;
    let options: GroupOptions = parse("options", options_json)?;
    serde_json::to_string(&plan_groups(&strokes, &options)).map_err(|e| error("internal", e))
}
