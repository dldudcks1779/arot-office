//! `wasm-bindgen` exports. Commands and answers cross as JSON, pixels as byte arrays.

use crate::bitmap::Bitmap;
use crate::codec::Format;
use crate::command::Command;
use crate::error::{ErrorCode, ImageError, Result};
use crate::faces;
use crate::session::Session;
use js_sys::{Uint8Array, Uint8ClampedArray};
use serde::Serialize;
use wasm_bindgen::prelude::*;

type JsResult<T> = std::result::Result<T, JsValue>;

fn js(e: ImageError) -> JsValue {
    JsValue::from_str(&serde_json::to_string(&e).unwrap_or(e.message))
}

fn json(value: &impl Serialize) -> String {
    serde_json::to_string(value).unwrap_or_default()
}

fn commands(text: &str) -> Result<Vec<Command>> {
    serde_json::from_str(text)
        .map_err(|e| ImageError::new(ErrorCode::InvalidCommand, e.to_string()))
}

fn format_named(name: &str) -> Result<Format> {
    serde_json::from_value(name.into()).map_err(|_| {
        ImageError::new(
            ErrorCode::UnsupportedFormat,
            format!("unknown format {name}"),
        )
    })
}

/// A finished file and the size of the picture in it.
#[wasm_bindgen(getter_with_clone)]
pub struct WasmFile {
    pub width: u32,
    pub height: u32,
    pub bytes: Uint8Array,
}

/// Pixels copied out of the module, so a later growth of its memory cannot detach them.
#[wasm_bindgen]
pub struct WasmPicture {
    width: u32,
    height: u32,
    rgba: Uint8ClampedArray,
}

#[wasm_bindgen]
impl WasmPicture {
    #[wasm_bindgen(getter)]
    pub fn width(&self) -> u32 {
        self.width
    }

    #[wasm_bindgen(getter)]
    pub fn height(&self) -> u32 {
        self.height
    }

    #[wasm_bindgen(getter)]
    pub fn rgba(&self) -> Uint8ClampedArray {
        self.rgba.clone()
    }
}

impl From<&Bitmap> for WasmPicture {
    fn from(b: &Bitmap) -> Self {
        Self {
            width: b.width as u32,
            height: b.height as u32,
            rgba: Uint8ClampedArray::from(&b.px[..]),
        }
    }
}

#[wasm_bindgen]
pub struct WasmSession {
    inner: Session,
}

#[wasm_bindgen]
impl WasmSession {
    pub fn open(bytes: &[u8]) -> JsResult<WasmSession> {
        let inner = Session::open(bytes).map_err(js)?;
        Ok(Self { inner })
    }

    pub fn from_rgba(width: usize, height: usize, rgba: Vec<u8>) -> JsResult<WasmSession> {
        let bitmap = Bitmap::from_rgba(width, height, rgba).map_err(js)?;
        let inner = Session::from_bitmap(bitmap);
        Ok(Self { inner })
    }

    pub fn source(&self) -> String {
        json(self.inner.source())
    }

    pub fn info(&self) -> String {
        json(&self.inner.info())
    }

    pub fn set_cache_bytes(&mut self, bytes: usize) {
        self.inner.set_cache_bytes(bytes);
    }

    pub fn add_resource(&mut self, width: usize, height: usize, rgba: Vec<u8>) -> JsResult<u32> {
        let bitmap = Bitmap::from_rgba(width, height, rgba).map_err(js)?;
        Ok(self.inner.add_resource(bitmap))
    }

    pub fn apply(&mut self, label: &str, list: &str) -> JsResult<()> {
        commands(list)
            .and_then(|list| self.inner.apply(label, list))
            .map_err(js)
    }

    pub fn undo(&mut self) -> JsResult<bool> {
        self.inner.undo().map_err(js)
    }

    pub fn redo(&mut self) -> JsResult<bool> {
        self.inner.redo().map_err(js)
    }

    pub fn go_to(&mut self, position: usize) -> JsResult<()> {
        self.inner.go_to(position).map_err(js)
    }

    pub fn composite(&self) -> JsResult<WasmPicture> {
        let picture = self.inner.composite().map_err(js)?;
        Ok(WasmPicture::from(&*picture))
    }

    /// The faces in the picture as it stands.
    pub fn faces(&self) -> JsResult<String> {
        let picture = self.inner.composite().map_err(js)?;
        Ok(json(&faces::find(&picture).map_err(js)?))
    }

    pub fn preview(&mut self, list: &str, max_side: usize) -> JsResult<WasmPicture> {
        let picture = commands(list)
            .and_then(|list| self.inner.preview(&list, max_side))
            .map_err(js)?;
        Ok(WasmPicture::from(&*picture))
    }

    pub fn encode(&self, format: &str, quality: u8, keep_metadata: bool) -> JsResult<Uint8Array> {
        let bytes = format_named(format)
            .and_then(|format| self.inner.encode(format, quality, keep_metadata))
            .map_err(js)?;
        Ok(Uint8Array::from(&bytes[..]))
    }

    pub fn encode_within(
        &self,
        format: &str,
        max_bytes: usize,
        keep_metadata: bool,
    ) -> JsResult<WasmFile> {
        let fitted = format_named(format)
            .and_then(|format| self.inner.encode_within(format, max_bytes, keep_metadata))
            .map_err(js)?;
        Ok(WasmFile {
            width: fitted.width as u32,
            height: fitted.height as u32,
            bytes: Uint8Array::from(&fitted.bytes[..]),
        })
    }
}
