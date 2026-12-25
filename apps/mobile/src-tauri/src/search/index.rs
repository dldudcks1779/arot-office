//! On-demand local compressed text index for multi-document search (Q2).
//!
//! Security & privacy invariants (Q4 / decisions 0016, 0201):
//! - Stored under `<app_data>/search-index/` with OS cloud backup exclusion (`isExcludedFromBackup`).
//! - Strictly isolated from AI (`ai_readable = false`); `MobileAiService` has no handle to this index.
//! - Never caches encrypted or distribution documents.
//! - Automatically purges all entries for a folder when that folder is unlinked, evicts entries
//!   unused for > 30 days, and trims LRU entries above the soft budget.

use crate::search::types::{ExtractedBlock, SearchIndexStats};
use crate::storage::recent::now_millis;
use flate2::Compression;
use flate2::read::DeflateDecoder;
use flate2::write::DeflateEncoder;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tauri_plugin_ieum_mobile::fs::NativeFileBridge;

pub const SEARCH_INDEX_DIR_NAME: &str = "search-index";
const INDEX_VERSION: u32 = 1;
const STALE_TTL_MS: u64 = 30 * 24 * 60 * 60 * 1000; // 30 days
const SOFT_BUDGET_BYTES: u64 = 128 * 1024 * 1024; // 128 MiB soft LRU ceiling
/// Skip caching single huge documents (> 4 MiB extracted text) so one giant log/dump does not
/// spend seconds compressing or evict hundreds of normal documents from the index.
const MAX_INDEX_ENTRY_RAW_BYTES: usize = 4 * 1024 * 1024;
/// Batch manifest rewrites instead of rewriting `manifest.json` on every single document.
const MANIFEST_FLUSH_BATCH: usize = 20;
const MANIFEST_FLUSH_INTERVAL: Duration = Duration::from_secs(2);

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IndexedDocStatus {
    Ok,
    ScannedPdf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct IndexEntryMeta {
    doc_key: String,
    scope_id: String,
    size_bytes: u64,
    modified_ms: i64,
    indexed_at_ms: u64,
    last_accessed_ms: u64,
    compressed_bytes: u64,
    status: IndexedDocStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct IndexManifest {
    version: u32,
    /// Explicitly documents that this index contains unredacted user text and is NEVER readable by AI.
    ai_readable: bool,
    entries: HashMap<String, IndexEntryMeta>,
}

impl Default for IndexManifest {
    fn default() -> Self {
        Self {
            version: INDEX_VERSION,
            ai_readable: false,
            entries: HashMap::new(),
        }
    }
}

pub enum IndexLookup {
    Blocks(Vec<ExtractedBlock>),
    ScannedPdf,
    Miss,
}

struct ManifestState {
    manifest: IndexManifest,
    dirty_writes: usize,
    last_flush: Instant,
}

pub struct SearchIndex {
    root_dir: PathBuf,
    docs_dir: PathBuf,
    manifest_path: PathBuf,
    state: Mutex<ManifestState>,
}

impl SearchIndex {
    pub fn open(app_data_dir: &Path, bridge: Option<&dyn NativeFileBridge>) -> Self {
        let root_dir = app_data_dir.join(SEARCH_INDEX_DIR_NAME);
        let docs_dir = root_dir.join("docs");
        let manifest_path = root_dir.join("manifest.json");
        let _ = fs::create_dir_all(&docs_dir);
        if let Some(b) = bridge {
            let _ = b.exclude_from_backup(&root_dir);
        }
        let manifest = load_manifest(&manifest_path);
        let index = Self {
            root_dir,
            docs_dir,
            manifest_path,
            state: Mutex::new(ManifestState {
                manifest,
                dirty_writes: 0,
                last_flush: Instant::now(),
            }),
        };
        index.evict_stale();
        index.cleanup_orphan_files();
        index
    }

    pub fn dir(&self) -> &Path {
        &self.root_dir
    }

    /// Removes any `.z` or stray `.tmp` files under `search-index/` that are not referenced by the
    /// persisted manifest (for example when the app crashed between writing a `.z` file and
    /// flushing `manifest.json`).
    pub fn cleanup_orphan_files(&self) {
        let referenced: std::collections::HashSet<String> = {
            let st = self.state.lock().unwrap();
            st.manifest
                .entries
                .keys()
                .filter_map(|k| {
                    self.doc_path(k)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(str::to_owned)
                })
                .collect()
        };
        if let Ok(entries) = fs::read_dir(&self.docs_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_file() {
                    continue;
                }
                let keep = path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|name| referenced.contains(name));
                if !keep {
                    let _ = fs::remove_file(&path);
                }
            }
        }
        if let Ok(entries) = fs::read_dir(&self.root_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file()
                    && path
                        .extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|ext| ext == "tmp")
                {
                    let _ = fs::remove_file(&path);
                }
            }
        }
    }

    /// Returns all distinct linked-folder IDs currently referenced in the search index.
    pub fn indexed_folder_ids(&self) -> Vec<String> {
        let st = self.state.lock().unwrap();
        let mut ids: std::collections::HashSet<String> = std::collections::HashSet::new();
        for meta in st.manifest.entries.values() {
            if let Some(fid) = meta.scope_id.strip_prefix("folder:") {
                ids.insert(fid.to_string());
            }
        }
        ids.into_iter().collect()
    }

    fn flush_locked(&self, st: &mut ManifestState) {
        if save_manifest(&self.manifest_path, &st.manifest).is_ok() {
            st.dirty_writes = 0;
            st.last_flush = Instant::now();
        }
    }

    /// Atomically persists any pending manifest updates accumulated during a search batch.
    pub fn flush(&self) {
        let mut st = self.state.lock().unwrap();
        if st.dirty_writes > 0 {
            self.flush_locked(&mut st);
        }
    }

    fn doc_path(&self, doc_key: &str) -> PathBuf {
        // `doc_key` is a hex digest from `persistent_doc_key`; sanitize defensively.
        let safe: String = doc_key
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        self.docs_dir.join(format!("{safe}.z"))
    }

    /// Looks up cached extracted blocks for `(doc_key, size_bytes, modified_ms)`.
    /// Returns `IndexLookup::Miss` if metadata differs or payload is missing/corrupt.
    pub fn get(&self, doc_key: &str, size_bytes: Option<u64>, modified_ms: Option<i64>) -> IndexLookup {
        let (Some(size), Some(mtime)) = (size_bytes, modified_ms) else {
            return IndexLookup::Miss;
        };
        let status = {
            let mut st = self.state.lock().unwrap();
            let Some(meta) = st.manifest.entries.get_mut(doc_key) else {
                return IndexLookup::Miss;
            };
            if meta.size_bytes != size || meta.modified_ms != mtime {
                return IndexLookup::Miss;
            }
            meta.last_accessed_ms = now_millis();
            meta.status
        };

        if status == IndexedDocStatus::ScannedPdf {
            return IndexLookup::ScannedPdf;
        }

        let path = self.doc_path(doc_key);
        let Ok(compressed) = fs::read(&path) else {
            self.remove_doc(doc_key);
            return IndexLookup::Miss;
        };
        let mut decoder = DeflateDecoder::new(compressed.as_slice());
        let mut raw = Vec::new();
        if decoder.read_to_end(&mut raw).is_err() {
            self.remove_doc(doc_key);
            return IndexLookup::Miss;
        }
        match serde_json::from_slice::<Vec<ExtractedBlock>>(&raw) {
            Ok(blocks) => IndexLookup::Blocks(blocks),
            Err(_) => {
                self.remove_doc(doc_key);
                IndexLookup::Miss
            }
        }
    }

    /// Stores extracted blocks for a non-encrypted, non-distribution document.
    pub fn put_blocks(
        &self,
        doc_key: &str,
        scope_id: &str,
        size_bytes: Option<u64>,
        modified_ms: Option<i64>,
        blocks: &[ExtractedBlock],
    ) {
        self.put_blocks_if(doc_key, scope_id, size_bytes, modified_ms, blocks, || true);
    }

    /// Stores extracted blocks only if `allow_write()` still holds while the manifest lock is held,
    /// preventing an in-flight search from reviving entries after its folder was unlinked.
    pub fn put_blocks_if<F: FnOnce() -> bool>(
        &self,
        doc_key: &str,
        scope_id: &str,
        size_bytes: Option<u64>,
        modified_ms: Option<i64>,
        blocks: &[ExtractedBlock],
        allow_write: F,
    ) {
        let (Some(size), Some(mtime)) = (size_bytes, modified_ms) else {
            return;
        };
        let estimated_text_bytes: usize = blocks.iter().map(|b| b.text.len()).sum();
        if estimated_text_bytes > MAX_INDEX_ENTRY_RAW_BYTES {
            return;
        }
        let Ok(json) = serde_json::to_vec(blocks) else {
            return;
        };
        if json.len() > MAX_INDEX_ENTRY_RAW_BYTES * 2 {
            return;
        }
        let mut encoder = DeflateEncoder::new(Vec::new(), Compression::fast());
        if encoder.write_all(&json).is_err() {
            return;
        }
        let Ok(compressed) = encoder.finish() else {
            return;
        };
        let now = now_millis();
        let mut st = self.state.lock().unwrap();
        if !allow_write() {
            return;
        }
        let _ = fs::create_dir_all(&self.docs_dir);
        let path = self.doc_path(doc_key);
        if write_atomic(&path, &compressed).is_err() {
            return;
        }
        st.manifest.entries.insert(
            doc_key.to_string(),
            IndexEntryMeta {
                doc_key: doc_key.to_string(),
                scope_id: scope_id.to_string(),
                size_bytes: size,
                modified_ms: mtime,
                indexed_at_ms: now,
                last_accessed_ms: now,
                compressed_bytes: compressed.len() as u64,
                status: IndexedDocStatus::Ok,
            },
        );
        self.trim_budget_locked(&mut st.manifest);
        st.dirty_writes += 1;
        if st.dirty_writes >= MANIFEST_FLUSH_BATCH
            || st.last_flush.elapsed() >= MANIFEST_FLUSH_INTERVAL
        {
            self.flush_locked(&mut st);
        }
    }

    /// Caches that a PDF has no text layer (scanned PDF) so repeat searches skip it immediately.
    pub fn put_scanned_pdf(
        &self,
        doc_key: &str,
        scope_id: &str,
        size_bytes: Option<u64>,
        modified_ms: Option<i64>,
    ) {
        self.put_scanned_pdf_if(doc_key, scope_id, size_bytes, modified_ms, || true);
    }

    /// Caches a scanned PDF marker only if `allow_write()` still holds under the manifest lock.
    pub fn put_scanned_pdf_if<F: FnOnce() -> bool>(
        &self,
        doc_key: &str,
        scope_id: &str,
        size_bytes: Option<u64>,
        modified_ms: Option<i64>,
        allow_write: F,
    ) {
        let (Some(size), Some(mtime)) = (size_bytes, modified_ms) else {
            return;
        };
        let now = now_millis();
        let mut st = self.state.lock().unwrap();
        if !allow_write() {
            return;
        }
        let _ = fs::remove_file(self.doc_path(doc_key));
        st.manifest.entries.insert(
            doc_key.to_string(),
            IndexEntryMeta {
                doc_key: doc_key.to_string(),
                scope_id: scope_id.to_string(),
                size_bytes: size,
                modified_ms: mtime,
                indexed_at_ms: now,
                last_accessed_ms: now,
                compressed_bytes: 0,
                status: IndexedDocStatus::ScannedPdf,
            },
        );
        st.dirty_writes += 1;
        if st.dirty_writes >= MANIFEST_FLUSH_BATCH
            || st.last_flush.elapsed() >= MANIFEST_FLUSH_INTERVAL
        {
            self.flush_locked(&mut st);
        }
    }

    /// Removes a single document entry (e.g. if a previously indexed document became encrypted).
    pub fn remove_doc(&self, doc_key: &str) {
        let mut st = self.state.lock().unwrap();
        if st.manifest.entries.remove(doc_key).is_some() {
            let _ = fs::remove_file(self.doc_path(doc_key));
            self.flush_locked(&mut st);
        }
    }

    /// Removes all indexed documents belonging to a linked folder when it is unlinked (Q2).
    pub fn purge_folder(&self, folder_id: &str) {
        let scope = format!("folder:{folder_id}");
        let mut st = self.state.lock().unwrap();
        let keys: Vec<String> = st
            .manifest
            .entries
            .iter()
            .filter(|(_, meta)| meta.scope_id == scope)
            .map(|(k, _)| k.clone())
            .collect();
        if keys.is_empty() {
            return;
        }
        for key in keys {
            st.manifest.entries.remove(&key);
            let _ = fs::remove_file(self.doc_path(&key));
        }
        self.flush_locked(&mut st);
    }

    /// Evicts entries untouched for > 30 days and enforces the soft LRU budget.
    pub fn evict_stale(&self) {
        let now = now_millis();
        let mut st = self.state.lock().unwrap();
        let expired: Vec<String> = st
            .manifest
            .entries
            .iter()
            .filter(|(_, m)| now.saturating_sub(m.last_accessed_ms) > STALE_TTL_MS)
            .map(|(k, _)| k.clone())
            .collect();
        let mut changed = false;
        for key in expired {
            st.manifest.entries.remove(&key);
            let _ = fs::remove_file(self.doc_path(&key));
            changed = true;
        }
        if self.trim_budget_locked(&mut st.manifest) {
            changed = true;
        }
        if changed {
            self.flush_locked(&mut st);
        }
    }

    fn trim_budget_locked(&self, manifest: &mut IndexManifest) -> bool {
        let mut total: u64 = manifest.entries.values().map(|e| e.compressed_bytes).sum();
        if total <= SOFT_BUDGET_BYTES {
            return false;
        }
        let mut by_lru: Vec<(String, u64, u64)> = manifest
            .entries
            .iter()
            .map(|(k, m)| (k.clone(), m.last_accessed_ms, m.compressed_bytes))
            .collect();
        by_lru.sort_by_key(|&(_, ts, _)| ts);
        let mut removed_any = false;
        for (key, _, bytes) in by_lru {
            if total <= SOFT_BUDGET_BYTES {
                break;
            }
            manifest.entries.remove(&key);
            let _ = fs::remove_file(self.doc_path(&key));
            total = total.saturating_sub(bytes);
            removed_any = true;
        }
        removed_any
    }

    pub fn stats(&self) -> SearchIndexStats {
        let st = self.state.lock().unwrap();
        let doc_count = st.manifest.entries.len();
        let manifest_size = fs::metadata(&self.manifest_path).map_or(0, |m| m.len());
        let data_bytes: u64 = st.manifest.entries.values().map(|e| e.compressed_bytes).sum();
        SearchIndexStats {
            bytes: data_bytes + if doc_count > 0 { manifest_size } else { 0 },
            doc_count,
        }
    }

    /// Removes the entire search index and returns freed bytes (Settings → Storage).
    pub fn clear(&self) -> u64 {
        let before = self.stats().bytes;
        let mut st = self.state.lock().unwrap();
        st.manifest.entries.clear();
        st.dirty_writes = 0;
        if let Ok(entries) = fs::read_dir(&self.docs_dir) {
            for entry in entries.flatten() {
                let _ = fs::remove_file(entry.path());
            }
        }
        let _ = fs::remove_file(&self.manifest_path);
        before
    }
}

impl Drop for SearchIndex {
    fn drop(&mut self) {
        self.flush();
    }
}

fn load_manifest(path: &Path) -> IndexManifest {
    let Ok(bytes) = fs::read(path) else {
        return IndexManifest::default();
    };
    match serde_json::from_slice::<IndexManifest>(&bytes) {
        Ok(m) if m.version == INDEX_VERSION => IndexManifest {
            ai_readable: false,
            ..m
        },
        _ => IndexManifest::default(),
    }
}

fn save_manifest(path: &Path, manifest: &IndexManifest) -> std::io::Result<()> {
    let json = serde_json::to_vec(manifest).map_err(std::io::Error::other)?;
    write_atomic(path, &json)
}

fn write_atomic(dest: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let file_name = dest
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("index");
    let tmp = dest.with_file_name(format!(".{file_name}.{seq}.tmp"));
    fs::write(&tmp, bytes)?;
    if let Err(err) = fs::rename(&tmp, dest) {
        let _ = fs::remove_file(&tmp);
        return Err(err);
    }
    Ok(())
}
