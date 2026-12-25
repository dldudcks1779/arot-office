//! Copies of documents other apps handed over (KakaoTalk, Google Drive, mail: "Open with" or
//! "Share"), kept in the app's private data so they can be opened again from the recent list.
//! The sending app grants access only while the document is open, so the copy is the only way back.
//!
//! Layout: `<app data>/received/<id>/<name>`. The id is the first 32 hex digits of SHA-256 over the
//! name and the bytes, so the same file received twice is kept once. A recent or favorite row
//! points at a copy with the URI `ieum-received:<id>`; a copy no row points at is removed
//! (`MobileFileService::prune_received`).

use crate::error::{MobileError, MobileErrorCode, MobileResult};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use unicode_normalization::UnicodeNormalization;

pub const RECEIVED_URI_PREFIX: &str = "ieum-received:";

/// The id in a `ieum-received:<id>` URI, if `uri` is one and the id is well formed.
pub fn received_id(uri: &str) -> Option<&str> {
    let id = uri.strip_prefix(RECEIVED_URI_PREFIX)?;
    (id.len() == 32 && id.chars().all(|c| c.is_ascii_hexdigit())).then_some(id)
}

pub fn received_uri(id: &str) -> String {
    format!("{RECEIVED_URI_PREFIX}{id}")
}

fn io_err(key: &str, e: impl ToString) -> MobileError {
    MobileError::with_detail(MobileErrorCode::InternalError, key, e.to_string())
}

/// A kept copy: its id and file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReceivedCopy {
    pub id: String,
    pub name: String,
    pub path: PathBuf,
}

pub struct ReceivedStore {
    dir: PathBuf,
}

impl ReceivedStore {
    pub fn new(app_data_dir: PathBuf) -> Self {
        Self {
            dir: app_data_dir.join("received"),
        }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// Keeps `bytes` as `name`; the same name and bytes give the same copy.
    pub fn keep(&self, name: &str, bytes: &[u8]) -> MobileResult<ReceivedCopy> {
        let name = safe_name(name);
        let mut hasher = Sha256::new();
        hasher.update(name.as_bytes());
        hasher.update([0u8]);
        hasher.update(bytes);
        let id: String = hasher
            .finalize()
            .iter()
            .take(16)
            .map(|b| format!("{b:02x}"))
            .collect();
        let folder = self.dir.join(&id);
        let path = folder.join(&name);
        if fs::metadata(&path).is_ok_and(|m| m.len() == bytes.len() as u64) {
            return Ok(ReceivedCopy { id, name, path });
        }
        fs::create_dir_all(&folder).map_err(|e| io_err("mobile.received.dirFailed", e))?;
        let tmp = folder.join(".writing");
        fs::write(&tmp, bytes).map_err(|e| io_err("mobile.received.writeFailed", e))?;
        fs::rename(&tmp, &path).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            io_err("mobile.received.writeFailed", e)
        })?;
        Ok(ReceivedCopy { id, name, path })
    }

    /// The kept copy with `id`, if it is still there.
    pub fn get(&self, id: &str) -> Option<ReceivedCopy> {
        let folder = self.dir.join(id);
        let entry = fs::read_dir(&folder)
            .ok()?
            .flatten()
            .find(|e| e.file_type().is_ok_and(|t| t.is_file()) && e.file_name() != ".writing")?;
        Some(ReceivedCopy {
            id: id.to_string(),
            name: entry.file_name().to_string_lossy().to_string(),
            path: entry.path(),
        })
    }

    /// Removes every copy whose id `keep` does not accept. Returns the bytes freed.
    pub fn retain(&self, keep: impl Fn(&str) -> bool) -> u64 {
        let Ok(entries) = fs::read_dir(&self.dir) else {
            return 0;
        };
        let mut freed = 0;
        for entry in entries.flatten() {
            let id = entry.file_name().to_string_lossy().to_string();
            if keep(&id) {
                continue;
            }
            let size = crate::storage::home::disk::tree_size(&entry.path());
            if fs::remove_dir_all(entry.path()).is_ok() {
                freed += size;
            }
        }
        freed
    }
}

/// The last path part of `name`, normalized to NFC, without characters file systems refuse,
/// and clamped within POSIX/APFS `NAME_MAX` bytes while keeping its extension.
fn safe_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name).trim();
    let cleaned: String = base
        .nfc()
        .map(|c| {
            if c.is_control() || ":*?\"<>|".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." || cleaned == ".writing" {
        "document".to_string()
    } else {
        clamp_utf8_file_name(&cleaned, 200)
    }
}

fn clamp_utf8_file_name(name: &str, max_bytes: usize) -> String {
    if name.len() <= max_bytes {
        return name.to_string();
    }
    let (stem, ext) = match name.rfind('.') {
        Some(dot) if dot > 0 => {
            let candidate_ext = &name[dot..];
            if candidate_ext.len() <= 32 && candidate_ext.len() < max_bytes {
                (&name[..dot], candidate_ext)
            } else {
                (name, "")
            }
        }
        _ => (name, ""),
    };
    let budget = max_bytes.saturating_sub(ext.len()).max(1);
    let mut kept = String::new();
    for ch in stem.chars() {
        if kept.len() + ch.len_utf8() > budget {
            break;
        }
        kept.push(ch);
    }
    if kept.is_empty() {
        kept.push_str("document");
    }
    kept.push_str(ext);
    kept
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, ReceivedStore) {
        let dir = tempfile::tempdir().unwrap();
        let store = ReceivedStore::new(dir.path().to_path_buf());
        (dir, store)
    }

    #[test]
    fn keeps_the_same_file_once() {
        let (_dir, store) = store();
        let a = store.keep("plan.hwp", b"abc").unwrap();
        let b = store.keep("plan.hwp", b"abc").unwrap();
        assert_eq!(a, b);
        assert_eq!(fs::read(&a.path).unwrap(), b"abc");
        assert_eq!(store.get(&a.id), Some(a.clone()));
        let other = store.keep("plan.hwp", b"abcd").unwrap();
        assert_ne!(other.id, a.id);
    }

    #[test]
    fn names_cannot_leave_the_folder() {
        let (_dir, store) = store();
        let copy = store.keep("../../evil.md", b"x").unwrap();
        assert_eq!(copy.name, "evil.md");
        assert!(copy.path.starts_with(store.dir()));
        assert_eq!(store.keep("..", b"x").unwrap().name, "document");
    }

    #[test]
    fn the_uri_round_trips_and_rejects_others() {
        let (_dir, store) = store();
        let copy = store.keep("a.pdf", b"1").unwrap();
        assert_eq!(received_id(&received_uri(&copy.id)), Some(copy.id.as_str()));
        assert_eq!(received_id("ieum-received:../x"), None);
        assert_eq!(received_id("content://x"), None);
    }

    #[test]
    fn retain_removes_what_no_row_points_at() {
        let (_dir, store) = store();
        let keep = store.keep("a.pdf", b"1").unwrap();
        let drop = store.keep("b.pdf", b"22").unwrap();
        assert_eq!(store.retain(|id| id == keep.id), 2);
        assert!(store.get(&keep.id).is_some());
        assert!(store.get(&drop.id).is_none());
    }

    #[test]
    fn normalizes_macos_nfd_hangul_and_clamps_long_filenames() {
        use unicode_normalization::UnicodeNormalization;

        let (_dir, store) = store();
        let nfc = "2026년_매출정산_보고서.xlsx";
        let nfd: String = nfc.nfd().collect();
        assert_ne!(nfc.as_bytes(), nfd.as_bytes());

        let from_nfd = store.keep(&nfd, b"xlsx-bytes").unwrap();
        let from_nfc = store.keep(nfc, b"xlsx-bytes").unwrap();
        assert_eq!(from_nfd.id, from_nfc.id);
        assert_eq!(from_nfd.name, nfc);

        // Long NFD Hangul filename (>255 UTF-8 bytes in raw NFD) must clamp safely and keep .xlsx.
        let long_nfd: String = format!("{}.xlsx", "매출정산보고서".repeat(12)).nfd().collect();
        assert!(long_nfd.len() > 255);
        let kept = store.keep(&long_nfd, b"xlsx-bytes").unwrap();
        assert!(kept.name.len() <= 200);
        assert!(kept.name.ends_with(".xlsx"));
        assert!(kept.path.is_file());
    }
}
