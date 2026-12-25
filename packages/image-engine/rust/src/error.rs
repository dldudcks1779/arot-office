use serde::Serialize;
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    UnsupportedFormat,
    Damaged,
    OutOfMemory,
    InvalidCommand,
    OutOfRange,
    UnknownLayer,
    UnknownResource,
    EncodeFailed,
    /// No size and quality brings the file under the limit asked for.
    CannotFit,
}

/// Every failure of the engine. The text is English and meant for a model or a log; the app
/// translates by `code`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageError {
    pub code: ErrorCode,
    pub message: String,
    /// Position of the command that failed, when a list was applied.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub index: Option<usize>,
}

impl ImageError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            index: None,
        }
    }

    pub fn out_of_memory() -> Self {
        Self::new(
            ErrorCode::OutOfMemory,
            "not enough memory for a picture of this size",
        )
    }
}

impl fmt::Display for ImageError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for ImageError {}

pub type Result<T> = std::result::Result<T, ImageError>;
