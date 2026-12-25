//! AI conversations, one per document: the `ai-chats/` folder in the app data directory.
//!
//! The webview hands a conversation over as JSON text and gets the same text back; nothing
//! here reads it. A file is named after the hash of the document's key, so the folder does
//! not tell which documents were talked about. The folder stays on the device: Android app
//! data is out of backups as a whole, and on iOS the folder is excluded here. Only the
//! conversations used last are kept.

use crate::error::{MobileError, MobileErrorCode, MobileResult};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;
use tauri_plugin_ieum_mobile::fs::NativeFileBridge;

/// Folder name under the app data directory.
pub const CHATS_DIR_NAME: &str = "ai-chats";
/// How many documents keep their conversation.
pub const MAX_CHATS: usize = 100;
/// A conversation larger than this is refused; the webview keeps its end and tries again.
pub const MAX_CHAT_BYTES: usize = 1024 * 1024;

fn internal(key: &str, detail: impl Into<String>) -> MobileError {
    MobileError::with_detail(MobileErrorCode::InternalError, key, detail)
}

fn refuse(key: &str) -> MobileError {
    MobileError::new(MobileErrorCode::InvalidArgument, key)
}

pub struct MobileAiChatStore {
    dir: PathBuf,
    lock: Mutex<()>,
}

impl MobileAiChatStore {
    pub fn new(app_data_dir: &Path, bridge: Option<&dyn NativeFileBridge>) -> Self {
        let dir = app_data_dir.join(CHATS_DIR_NAME);
        if let Some(bridge) = bridge {
            // the mark is on the folder, so it has to be there
            if fs::create_dir_all(&dir).is_ok() {
                let _ = bridge.exclude_from_backup(&dir);
            }
        }
        Self { dir, lock: Mutex::new(()) }
    }

    fn path_of(&self, doc_key: &str) -> MobileResult<PathBuf> {
        if doc_key.trim().is_empty() {
            return Err(refuse("mobile.ai.chatKeyInvalid"));
        }
        let name: String =
            Sha256::digest(doc_key.as_bytes()).iter().map(|b| format!("{b:02x}")).collect();
        Ok(self.dir.join(format!("{name}.json")))
    }

    /// The document's conversation; None when there is none.
    pub fn read(&self, doc_key: &str) -> MobileResult<Option<String>> {
        let path = self.path_of(doc_key)?;
        let _guard = self.lock.lock().unwrap();
        match fs::read_to_string(&path) {
            Ok(text) => Ok(Some(text)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(internal("mobile.ai.chatRead", e.to_string())),
        }
    }

    /// Keeps the document's conversation in place of the one before; the oldest ones go.
    pub fn write(&self, doc_key: &str, chat: &str) -> MobileResult<()> {
        let path = self.path_of(doc_key)?;
        if chat.len() > MAX_CHAT_BYTES {
            return Err(refuse("mobile.ai.chatTooLarge"));
        }
        let _guard = self.lock.lock().unwrap();
        fs::create_dir_all(&self.dir).map_err(|e| internal("mobile.ai.chatWrite", e.to_string()))?;
        let tmp = path.with_extension("tmp");
        let written = fs::File::create(&tmp).and_then(|mut file| {
            file.write_all(chat.as_bytes())?;
            file.sync_all()
        });
        if let Err(e) = written.and_then(|()| fs::rename(&tmp, &path)) {
            let _ = fs::remove_file(&tmp);
            return Err(internal("mobile.ai.chatWrite", e.to_string()));
        }
        self.prune_locked();
        Ok(())
    }

    /// Deletes the document's conversation.
    pub fn remove(&self, doc_key: &str) -> MobileResult<()> {
        let path = self.path_of(doc_key)?;
        let _guard = self.lock.lock().unwrap();
        match fs::remove_file(&path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                Err(internal("mobile.ai.chatClear", e.to_string()))
            }
            _ => Ok(()),
        }
    }

    /// Moves a conversation to the document's new key after a rename.
    pub fn rekey(&self, old_key: &str, new_key: &str) -> MobileResult<()> {
        let (old, new) = (self.path_of(old_key)?, self.path_of(new_key)?);
        let _guard = self.lock.lock().unwrap();
        match fs::rename(&old, &new) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                Err(internal("mobile.ai.chatWrite", e.to_string()))
            }
            _ => Ok(()),
        }
    }

    /// How many documents have a conversation.
    pub fn count(&self) -> usize {
        let _guard = self.lock.lock().unwrap();
        self.files().len()
    }

    /// Deletes every conversation (the folder itself stays, with its backup mark).
    pub fn clear(&self) -> MobileResult<()> {
        let _guard = self.lock.lock().unwrap();
        let Ok(entries) = fs::read_dir(&self.dir) else { return Ok(()) };
        for entry in entries.flatten() {
            fs::remove_file(entry.path())
                .map_err(|e| internal("mobile.ai.chatClear", e.to_string()))?;
        }
        Ok(())
    }

    /// The conversations with the time each was written.
    fn files(&self) -> Vec<(SystemTime, PathBuf)> {
        let Ok(entries) = fs::read_dir(&self.dir) else { return Vec::new() };
        entries
            .flatten()
            .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "json"))
            .map(|entry| {
                let at = entry.metadata().and_then(|meta| meta.modified());
                (at.unwrap_or(SystemTime::UNIX_EPOCH), entry.path())
            })
            .collect()
    }

    fn prune_locked(&self) {
        let mut files = self.files();
        if files.len() <= MAX_CHATS {
            return;
        }
        files.sort_by(|a, b| b.0.cmp(&a.0));
        for (_, path) in files.drain(MAX_CHATS..) {
            let _ = fs::remove_file(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn store() -> (tempfile::TempDir, MobileAiChatStore) {
        let dir = tempfile::tempdir().unwrap();
        let store = MobileAiChatStore::new(dir.path(), None);
        (dir, store)
    }

    #[test]
    fn keeps_one_conversation_per_document_and_forgets_it_on_request() {
        let (_dir, store) = store();
        assert_eq!(store.read("content://a").unwrap(), None);
        store.write("content://a", "{\"v\":1}").unwrap();
        store.write("content://a", "{\"v\":2}").unwrap();
        store.write("content://b", "{}").unwrap();
        assert_eq!(store.read("content://a").unwrap().as_deref(), Some("{\"v\":2}"));
        assert_eq!(store.count(), 2);
        store.rekey("content://a", "content://renamed").unwrap();
        store.rekey("content://none", "content://b").unwrap();
        assert_eq!(store.read("content://renamed").unwrap().as_deref(), Some("{\"v\":2}"));
        assert_eq!(store.read("content://b").unwrap().as_deref(), Some("{}"));
        store.rekey("content://renamed", "content://a").unwrap();
        store.remove("content://a").unwrap();
        store.remove("content://a").unwrap();
        assert_eq!(store.read("content://a").unwrap(), None);
        store.clear().unwrap();
        assert_eq!(store.count(), 0);
        assert_eq!(store.read("content://b").unwrap(), None);
    }

    #[test]
    fn file_names_do_not_tell_the_document() {
        let (dir, store) = store();
        store.write("../비밀 계약서.hwp", "{}").unwrap();
        let names: Vec<String> = fs::read_dir(dir.path().join(CHATS_DIR_NAME))
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(names.len(), 1);
        assert_eq!(names[0].len(), 64 + ".json".len());
        assert!(names[0].is_ascii());
    }

    #[test]
    fn refuses_what_it_cannot_keep() {
        let (_dir, store) = store();
        assert!(store.write(" ", "{}").is_err());
        assert!(store.write("a", &"x".repeat(MAX_CHAT_BYTES + 1)).is_err());
        assert_eq!(store.count(), 0);
    }

    #[test]
    fn the_oldest_conversations_go_first() {
        let (dir, store) = store();
        let old = SystemTime::now() - Duration::from_secs(3600);
        for i in 0..MAX_CHATS {
            store.write(&format!("doc-{i}"), "{}").unwrap();
        }
        let first = store.path_of("doc-7").unwrap();
        fs::File::options().write(true).open(&first).unwrap().set_modified(old).unwrap();
        store.write("one more", "{}").unwrap();
        assert_eq!(store.count(), MAX_CHATS);
        assert_eq!(store.read("doc-7").unwrap(), None);
        assert!(store.read("one more").unwrap().is_some());
        drop(dir);
    }
}
