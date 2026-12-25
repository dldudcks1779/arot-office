//! One open picture: the steps taken so far and the way back.
//!
//! A step is its commands, not its pixels. Undo goes to the nearest kept state and runs the steps
//! up to the target again, so a large photo needs no full copy per step and no step is ever lost.

use crate::bitmap::Bitmap;
use crate::codec::{self, Format, Source};
use crate::command::{self, Command, Context, Resources};
use crate::document::{Document, LayerInfo};
use crate::error::{ErrorCode, ImageError, Result};
use crate::fit::{self, Fitted};
use serde::Serialize;
use std::collections::BTreeSet;
use std::sync::Arc;

/// Kept states beyond the opened picture and the current one. A cache only: a miss costs time.
const DEFAULT_CACHE_BYTES: usize = 256 * 1024 * 1024;

#[derive(Debug, Clone)]
struct Step {
    id: u32,
    label: String,
    commands: Vec<Command>,
}

/// The current state shrunk for previews, with what it was made from.
struct Reduced {
    head: u32,
    max_side: usize,
    scale: f64,
    doc: Document,
}

pub struct Session {
    source: Source,
    base: Document,
    current: Document,
    steps: Vec<Step>,
    /// How many of `steps` are in effect.
    cursor: usize,
    next_step: u32,
    resources: Resources,
    next_resource: u32,
    /// Handed over but not used by a step yet.
    pending: BTreeSet<u32>,
    /// (number of steps in effect, state), in no particular order.
    cache: Vec<(usize, Document)>,
    cache_bytes: usize,
    reduced: Option<Reduced>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryInfo<'a> {
    pub id: u32,
    pub label: &'a str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo<'a> {
    pub width: usize,
    pub height: usize,
    pub layers: Vec<LayerInfo<'a>>,
    pub history: Vec<HistoryInfo<'a>>,
    /// How many entries of `history` are in effect; the rest can be redone.
    pub position: usize,
    /// Id of the last step in effect, 0 for the opened picture. Equal heads mean equal pictures.
    pub head: u32,
}

impl Session {
    pub fn open(bytes: &[u8]) -> Result<Self> {
        let (bitmap, source) = codec::decode(bytes)?;
        Ok(Self::with(bitmap, source))
    }

    /// For a picture something else decoded (a canvas, a screen capture).
    pub fn from_bitmap(bitmap: Bitmap) -> Self {
        Self::with(bitmap, Source::default())
    }

    fn with(bitmap: Bitmap, source: Source) -> Self {
        let base = Document::new(bitmap);
        Self {
            source,
            current: base.clone(),
            base,
            steps: Vec::new(),
            cursor: 0,
            next_step: 1,
            resources: Resources::new(),
            next_resource: 1,
            pending: BTreeSet::new(),
            cache: Vec::new(),
            cache_bytes: DEFAULT_CACHE_BYTES,
            reduced: None,
        }
    }

    pub fn set_cache_bytes(&mut self, bytes: usize) {
        self.cache_bytes = bytes;
        self.trim();
    }

    pub fn source(&self) -> &Source {
        &self.source
    }

    pub fn document(&self) -> &Document {
        &self.current
    }

    pub fn add_resource(&mut self, bitmap: Bitmap) -> u32 {
        let id = self.next_resource;
        self.next_resource += 1;
        self.resources.insert(id, Arc::new(bitmap));
        self.pending.insert(id);
        id
    }

    fn run(&self, doc: &mut Document, commands: &[Command], scale: f64) -> Result<()> {
        let ctx = Context {
            resources: &self.resources,
            scale,
        };
        for (index, command) in commands.iter().enumerate() {
            command.apply(doc, &ctx).map_err(|mut e| {
                e.index = Some(index);
                e
            })?;
        }
        Ok(())
    }

    /// All commands or none: after an error the picture and the history are as before.
    pub fn apply(&mut self, label: &str, commands: Vec<Command>) -> Result<()> {
        if commands.is_empty() {
            return Err(ImageError::new(
                ErrorCode::InvalidCommand,
                "the list of commands is empty",
            ));
        }
        let mut next = self.current.clone();
        self.run(&mut next, &commands, 1.0)?;

        let cursor = self.cursor;
        self.steps.truncate(cursor);
        self.cache.retain(|(at, _)| *at <= cursor);
        let before = std::mem::replace(&mut self.current, next);
        self.keep(cursor, before);
        for id in commands.iter().filter_map(Command::resource) {
            self.pending.remove(&id);
        }
        self.steps.push(Step {
            id: self.next_step,
            label: label.to_owned(),
            commands,
        });
        self.next_step += 1;
        self.cursor += 1;
        self.drop_unused_resources();
        self.trim();
        Ok(())
    }

    pub fn undo(&mut self) -> Result<bool> {
        let Some(position) = self.cursor.checked_sub(1) else {
            return Ok(false);
        };
        self.go_to(position)?;
        Ok(true)
    }

    pub fn redo(&mut self) -> Result<bool> {
        if self.cursor == self.steps.len() {
            return Ok(false);
        }
        self.go_to(self.cursor + 1)?;
        Ok(true)
    }

    /// Back or forward to the state after `position` steps.
    pub fn go_to(&mut self, position: usize) -> Result<()> {
        if position > self.steps.len() {
            return Err(ImageError::new(
                ErrorCode::OutOfRange,
                format!(
                    "position is {position}; there are {} steps",
                    self.steps.len()
                ),
            ));
        }
        if position == self.cursor {
            return Ok(());
        }
        let (from, start) = self
            .cache
            .iter()
            .map(|(at, doc)| (*at, doc))
            .chain([(0, &self.base), (self.cursor, &self.current)])
            .filter(|(at, _)| *at <= position)
            .max_by_key(|(at, _)| *at)
            .unwrap_or((0, &self.base));
        let mut doc = start.clone();
        for step in &self.steps[from..position] {
            self.run(&mut doc, &step.commands, 1.0)?;
        }
        let left = std::mem::replace(&mut self.current, doc);
        self.keep(self.cursor, left);
        self.cursor = position;
        self.trim();
        Ok(())
    }

    fn keep(&mut self, at: usize, doc: Document) {
        if !self.cache.iter().any(|(a, _)| *a == at) {
            self.cache.push((at, doc));
        }
    }

    /// Bytes only the cache holds, counting a shared bitmap once.
    fn cached_bytes(&self) -> usize {
        let mut seen: BTreeSet<*const Bitmap> = [&self.base, &self.current]
            .iter()
            .flat_map(|d| d.layers.iter().map(|l| Arc::as_ptr(&l.bitmap)))
            .chain(self.resources.values().map(Arc::as_ptr))
            .collect();
        self.cache
            .iter()
            .flat_map(|(_, d)| &d.layers)
            .filter(|l| seen.insert(Arc::as_ptr(&l.bitmap)))
            .map(|l| l.bitmap.px.len())
            .sum()
    }

    /// Lets go of the states farthest from the current one first.
    fn trim(&mut self) {
        while self.cached_bytes() > self.cache_bytes {
            let cursor = self.cursor;
            let far = (0..self.cache.len()).max_by_key(|i| self.cache[*i].0.abs_diff(cursor));
            let Some(far) = far else { return };
            self.cache.swap_remove(far);
        }
    }

    fn drop_unused_resources(&mut self) {
        let mut used = self.pending.clone();
        used.extend(
            self.steps
                .iter()
                .flat_map(|s| s.commands.iter().filter_map(Command::resource)),
        );
        self.resources.retain(|id, _| used.contains(id));
    }

    pub fn head(&self) -> u32 {
        self.cursor
            .checked_sub(1)
            .map_or(0, |last| self.steps[last].id)
    }

    pub fn composite(&self) -> Result<Arc<Bitmap>> {
        self.current.composite()
    }

    /// The picture as `commands` would leave it, no side of the current picture longer than
    /// `max_side`. Changes nothing.
    pub fn preview(&mut self, commands: &[Command], max_side: usize) -> Result<Arc<Bitmap>> {
        let head = self.head();
        let reduced = match self.reduced.take() {
            Some(r) if r.head == head && r.max_side == max_side => r,
            _ => self.reduce(max_side)?,
        };
        let mut doc = reduced.doc.clone();
        let result = self.run(&mut doc, commands, reduced.scale);
        self.reduced = Some(reduced);
        result?;
        doc.composite()
    }

    fn reduce(&self, max_side: usize) -> Result<Reduced> {
        let mut doc = self.current.clone();
        let longest = doc.width.max(doc.height);
        let scale = (max_side.max(1) as f64 / longest as f64).min(1.0);
        if scale < 1.0 {
            let side = |v: usize| ((v as f64 * scale).round() as usize).max(1);
            let (width, height) = (side(doc.width), side(doc.height));
            command::resize(&mut doc, width, height)?;
        }
        Ok(Reduced {
            head: self.head(),
            max_side,
            scale,
            doc,
        })
    }

    /// `quality` from 1 to 100, for JPEG only.
    pub fn encode(&self, format: Format, quality: u8, keep_metadata: bool) -> Result<Vec<u8>> {
        let picture = self.composite()?;
        codec::encode(&picture, format, quality, &self.source, keep_metadata)
    }

    /// A file of at most `max_bytes`, smaller in width and height where quality alone is not enough.
    pub fn encode_within(
        &self,
        format: Format,
        max_bytes: usize,
        keep_metadata: bool,
    ) -> Result<Fitted> {
        let picture = self.composite()?;
        fit::encode_within(&picture, format, max_bytes, &self.source, keep_metadata)
    }

    pub fn info(&self) -> SessionInfo<'_> {
        SessionInfo {
            width: self.current.width,
            height: self.current.height,
            layers: self.current.layers.iter().map(|l| l.info()).collect(),
            history: self
                .steps
                .iter()
                .map(|s| HistoryInfo {
                    id: s.id,
                    label: &s.label,
                })
                .collect(),
            position: self.cursor,
            head: self.head(),
        }
    }
}
