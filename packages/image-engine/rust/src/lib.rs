//! Rust WebAssembly core of the image editor: layers, edit commands, history, codecs.

pub mod bitmap;
pub mod codec;
pub mod command;
pub mod cutout;
pub mod document;
pub mod erase;
pub mod error;
pub mod exif;
pub mod face_net;
pub mod faces;
pub mod filters;
pub mod fit;
pub mod geometry;
pub mod session;
pub mod stroke;
pub mod wasm;
