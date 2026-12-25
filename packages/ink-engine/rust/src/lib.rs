//! Calculations behind handwriting on PDF pages, for the mobile and desktop PDF editors:
//! smoothing and prediction, stroke outlines, point reduction, shape recognition, the
//! eraser, the lasso and grouping strokes into annotations. Saving never needs this crate;
//! the screen computes outlines and widths and sends them along.

pub mod erase;
pub mod geom;
pub mod group;
pub mod lasso;
pub mod outline;
pub mod shape;
pub mod simplify;
pub mod smooth;
pub mod wasm;
