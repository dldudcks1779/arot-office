use crate::error::{MobileError, MobileErrorCode, MobileResult};
use aes_gcm::{
    Aes256Gcm, Nonce,
    aead::{Aead, KeyInit},
};
use rand::RngCore;
use serde::{Serialize, de::DeserializeOwned};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use tauri_plugin_ieum_mobile::auth::NativeAuthBridge;

const NONCE_LEN: usize = 12;
const MAGIC_V1: &[u8; 4] = b"ISV1";
const RESET_NOTICE_FILE: &str = "vault-reset-notice.json";
/// Substring the native key layer puts in a transient (retry later) master-key failure.
const KEYSTORE_UNAVAILABLE_MARKER: &str = "KEYSTORE_UNAVAILABLE";
pub const MSG_KEYSTORE_UNAVAILABLE: &str = "mobile.vault.keystoreUnavailable";
pub const MSG_KEY_ERROR: &str = "mobile.vault.keyError";

/// True when the error came from fetching the master key (nothing was deleted).
pub fn is_master_key_error(err: &MobileError) -> bool {
    err.message_key == MSG_KEYSTORE_UNAVAILABLE || err.message_key == MSG_KEY_ERROR
}

/// Result of the startup vault check. Holds no secret material.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultCheckResult {
    pub reset_notice_pending: bool,
    pub key_store_unavailable: bool,
}

/// AES-256-GCM sealed credential storage backed by the device's OS Keystore/Keychain master key.
///
/// A master-key failure never deletes anything. A slot that cannot be opened while the
/// master key is available (authentication failure, bad header, truncated file) can never
/// be read again: it is deleted, read as absent, and a non-secret reset notice is left.
pub struct SealedVault {
    dir: PathBuf,
    notice_path: PathBuf,
    auth_bridge: Arc<dyn NativeAuthBridge>,
    /// Serializes slot reads, writes and deletes so a recovering read never removes a
    /// file another call has just written.
    slot_lock: Mutex<()>,
}

impl SealedVault {
    pub fn new(app_data_dir: PathBuf, auth_bridge: Arc<dyn NativeAuthBridge>) -> Self {
        Self {
            dir: app_data_dir.join("secrets"),
            notice_path: app_data_dir.join(RESET_NOTICE_FILE),
            auth_bridge,
            slot_lock: Mutex::new(()),
        }
    }

    fn lock_slots(&self) -> MutexGuard<'_, ()> {
        self.slot_lock.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// True when the reset notice is waiting to be shown.
    pub fn reset_notice_pending(&self) -> bool {
        self.notice_path.exists()
    }

    /// Clears the reset notice. Clearing an absent notice is fine.
    pub fn ack_reset_notice(&self) -> MobileResult<()> {
        match fs::remove_file(&self.notice_path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(MobileError::with_detail(
                MobileErrorCode::InternalError,
                "mobile.vault.noticeClearFailed",
                e.to_string(),
            )),
        }
    }

    fn write_reset_notice(&self) -> MobileResult<()> {
        if let Some(parent) = self.notice_path.parent() {
            fs::create_dir_all(parent).map_err(|e| {
                MobileError::with_detail(MobileErrorCode::InternalError, "mobile.vault.noticeWriteFailed", e.to_string())
            })?;
        }
        fs::write(&self.notice_path, br#"{"pending":true}"#).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.vault.noticeWriteFailed", e.to_string())
        })
    }

    /// True when `secrets/` holds at least one sealed slot (temporary files excluded).
    pub fn has_sealed_slots(&self) -> bool {
        let Ok(entries) = fs::read_dir(&self.dir) else {
            return false;
        };
        entries.flatten().any(|entry| {
            entry.file_type().is_ok_and(|t| t.is_file())
                && entry.file_name().to_string_lossy().ends_with(".sealed")
        })
    }

    /// Startup check: opens each named slot only when a sealed file exists, so the
    /// device key store is not touched otherwise. Permanent slot failures are wiped by
    /// `read_sealed`; a master-key failure reports `key_store_unavailable` and deletes
    /// nothing.
    pub fn check_slots(&self, slots: &[&str]) -> VaultCheckResult {
        let mut key_store_unavailable = false;
        if self.has_sealed_slots() {
            for slot in slots {
                match self.read_sealed::<serde_json::Value>(slot) {
                    Ok(_) => {}
                    Err(e) if is_master_key_error(&e) => {
                        key_store_unavailable = true;
                        break;
                    }
                    // Other failures (e.g. undecodable content) are left for the owner.
                    Err(_) => {}
                }
            }
        }
        VaultCheckResult {
            reset_notice_pending: self.reset_notice_pending(),
            key_store_unavailable,
        }
    }

    fn item_path(&self, name: &str) -> MobileResult<PathBuf> {
        if name.is_empty()
            || !name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.vault.invalidName",
                "invalid secret slot name",
            ));
        }
        Ok(self.dir.join(format!("{name}.sealed")))
    }

    fn cipher(&self) -> MobileResult<Aes256Gcm> {
        let key = self.auth_bridge.get_or_create_master_key().map_err(|e| {
            let message_key = if e.contains(KEYSTORE_UNAVAILABLE_MARKER) {
                MSG_KEYSTORE_UNAVAILABLE
            } else {
                MSG_KEY_ERROR
            };
            MobileError::with_detail(MobileErrorCode::InternalError, message_key, e)
        })?;
        Aes256Gcm::new_from_slice(&key).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InternalError,
                "mobile.vault.cipherInit",
                e.to_string(),
            )
        })
    }

    pub fn write_sealed<T: Serialize>(&self, name: &str, value: &T) -> MobileResult<()> {
        let path = self.item_path(name)?;
        fs::create_dir_all(&self.dir).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.vault.dirFailed", e.to_string())
        })?;
        let plaintext = serde_json::to_vec(value).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.vault.encodeFailed", e.to_string())
        })?;
        let cipher = self.cipher()?;
        let mut nonce_bytes = [0u8; NONCE_LEN];
        rand::thread_rng().fill_bytes(&mut nonce_bytes);
        let ciphertext = cipher
            .encrypt(Nonce::from_slice(&nonce_bytes), plaintext.as_slice())
            .map_err(|_| {
                MobileError::new(MobileErrorCode::InternalError, "mobile.vault.encryptFailed")
            })?;

        let mut blob = Vec::with_capacity(MAGIC_V1.len() + NONCE_LEN + ciphertext.len());
        blob.extend_from_slice(MAGIC_V1);
        blob.extend_from_slice(&nonce_bytes);
        blob.extend_from_slice(&ciphertext);

        let _slots = self.lock_slots();
        let tmp = path.with_extension("sealed.tmp");
        fs::write(&tmp, &blob).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.vault.writeFailed", e.to_string())
        })?;
        fs::rename(&tmp, &path).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.vault.renameFailed", e.to_string())
        })?;
        Ok(())
    }

    pub fn read_sealed<T: DeserializeOwned>(&self, name: &str) -> MobileResult<Option<T>> {
        let path = self.item_path(name)?;
        let _slots = self.lock_slots();
        if !path.exists() {
            return Ok(None);
        }
        // Fetch the master key first: on failure nothing is judged or deleted.
        let cipher = self.cipher()?;
        let blob = fs::read(&path).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.vault.readFailed", e.to_string())
        })?;
        let opened = if blob.len() <= MAGIC_V1.len() + NONCE_LEN || &blob[..MAGIC_V1.len()] != MAGIC_V1 {
            None
        } else {
            let nonce_start = MAGIC_V1.len();
            let ct_start = nonce_start + NONCE_LEN;
            cipher
                .decrypt(Nonce::from_slice(&blob[nonce_start..ct_start]), &blob[ct_start..])
                .ok()
        };
        let Some(plaintext) = opened else {
            // The master key is fine, so this slot can never be opened again.
            self.write_reset_notice()?;
            fs::remove_file(&path).map_err(|e| {
                MobileError::with_detail(MobileErrorCode::InternalError, "mobile.vault.deleteFailed", e.to_string())
            })?;
            return Ok(None);
        };
        // A decode failure means the key was right; keep the slot and report it.
        let decoded = serde_json::from_slice(&plaintext).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.vault.decodeFailed", e.to_string())
        })?;
        Ok(Some(decoded))
    }

    pub fn delete_sealed(&self, name: &str) -> MobileResult<()> {
        let path = self.item_path(name)?;
        let _slots = self.lock_slots();
        if path.exists() {
            let _ = fs::remove_file(path);
        }
        Ok(())
    }
}
