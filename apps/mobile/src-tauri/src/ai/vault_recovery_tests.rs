//! Vault recovery: permanent slot failures are wiped with a pending notice,
//! transient master-key failures delete nothing and keep settings usable.

use crate::ai::chatgpt::VAULT_SLOT_CHATGPT;
use crate::ai::settings::VAULT_SLOT_API_KEYS;
use crate::ai::{
    ChatGptService, MobileAiCustomEndpointPatch, MobileAiService, MobileAiSettingsPatch,
    MobileAiSettingsStore, ModelPatch, ProviderKeyPatch,
};
use crate::error::MobileErrorCode;
use crate::secrets::SealedVault;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Barrier, Mutex};
use tauri_plugin_ieum_mobile::auth::NativeAuthBridge;

const KEYSTORE_DOWN: &str = "KEYSTORE_UNAVAILABLE: device locked";

/// Test bridge whose master key can be swapped or made to fail transiently.
struct SwitchableBridge {
    key: Mutex<Result<[u8; 32], String>>,
    calls: AtomicUsize,
}

impl SwitchableBridge {
    fn new(key: [u8; 32]) -> Arc<Self> {
        Arc::new(Self {
            key: Mutex::new(Ok(key)),
            calls: AtomicUsize::new(0),
        })
    }
    fn set_key(&self, key: [u8; 32]) {
        *self.key.lock().unwrap() = Ok(key);
    }
    fn fail(&self, message: &str) {
        *self.key.lock().unwrap() = Err(message.to_string());
    }
    fn calls(&self) -> usize {
        self.calls.load(Ordering::SeqCst)
    }
}

impl NativeAuthBridge for SwitchableBridge {
    fn get_or_create_master_key(&self) -> Result<[u8; 32], String> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        self.key.lock().unwrap().clone()
    }
    fn launch_auth_browser(&self, _auth_url: &str, _callback_scheme: &str) -> Result<(), String> {
        Ok(())
    }
}

fn slot_path(dir: &Path, name: &str) -> std::path::PathBuf {
    dir.join("secrets").join(format!("{name}.sealed"))
}

fn notice_path(dir: &Path) -> std::path::PathBuf {
    dir.join("vault-reset-notice.json")
}

fn keys_with(provider: &str, key: &str) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    map.insert(provider.to_string(), key.to_string());
    map
}

fn key_patch(provider: &str, key: Option<&str>) -> MobileAiSettingsPatch {
    MobileAiSettingsPatch {
        provider_key_patch: Some(ProviderKeyPatch {
            provider: provider.to_string(),
            api_key: key.map(str::to_string),
            free_only: None,
        }),
        ..Default::default()
    }
}

#[test]
fn slot_sealed_with_another_key_is_deleted_and_notice_left() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let vault = SealedVault::new(tmp.path().to_path_buf(), bridge.clone());
    vault
        .write_sealed(VAULT_SLOT_API_KEYS, &keys_with("openai", "sk-old"))
        .unwrap();
    assert!(!vault.reset_notice_pending());

    bridge.set_key([2; 32]);
    let read: Option<BTreeMap<String, String>> = vault.read_sealed(VAULT_SLOT_API_KEYS).unwrap();
    assert!(read.is_none());
    assert!(!slot_path(tmp.path(), VAULT_SLOT_API_KEYS).exists());
    assert!(notice_path(tmp.path()).exists());
    assert!(vault.reset_notice_pending());

    // The notice file carries nothing secret.
    let notice = std::fs::read_to_string(notice_path(tmp.path())).unwrap();
    assert!(!notice.contains("sk-old"));

    // A fresh key can be stored again with the new master key.
    vault
        .write_sealed(VAULT_SLOT_API_KEYS, &keys_with("openai", "sk-new"))
        .unwrap();
    let again: Option<BTreeMap<String, String>> = vault.read_sealed(VAULT_SLOT_API_KEYS).unwrap();
    assert_eq!(
        again.unwrap().get("openai").map(String::as_str),
        Some("sk-new")
    );
}

#[test]
fn broken_header_or_short_slot_is_deleted_when_master_key_is_fine() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let vault = SealedVault::new(tmp.path().to_path_buf(), bridge);
    std::fs::create_dir_all(tmp.path().join("secrets")).unwrap();

    std::fs::write(
        slot_path(tmp.path(), VAULT_SLOT_API_KEYS),
        b"XXXX0123456789abcdefgh",
    )
    .unwrap();
    let read: Option<serde_json::Value> = vault.read_sealed(VAULT_SLOT_API_KEYS).unwrap();
    assert!(read.is_none());
    assert!(!slot_path(tmp.path(), VAULT_SLOT_API_KEYS).exists());

    std::fs::write(slot_path(tmp.path(), VAULT_SLOT_CHATGPT), b"ISV1abc").unwrap();
    let read: Option<serde_json::Value> = vault.read_sealed(VAULT_SLOT_CHATGPT).unwrap();
    assert!(read.is_none());
    assert!(!slot_path(tmp.path(), VAULT_SLOT_CHATGPT).exists());
    assert!(vault.reset_notice_pending());
}

#[test]
fn transient_master_key_error_deletes_nothing_and_uses_keystore_message() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let vault = SealedVault::new(tmp.path().to_path_buf(), bridge.clone());
    vault
        .write_sealed(VAULT_SLOT_API_KEYS, &keys_with("openai", "sk-keep"))
        .unwrap();
    // A broken file must also survive while the master key is unavailable.
    std::fs::write(slot_path(tmp.path(), VAULT_SLOT_CHATGPT), b"garbage").unwrap();
    let before = std::fs::read(slot_path(tmp.path(), VAULT_SLOT_API_KEYS)).unwrap();

    bridge.fail(KEYSTORE_DOWN);
    let err = vault
        .read_sealed::<BTreeMap<String, String>>(VAULT_SLOT_API_KEYS)
        .unwrap_err();
    assert_eq!(err.code, MobileErrorCode::InternalError);
    assert_eq!(err.message_key, "mobile.vault.keystoreUnavailable");
    let err = vault
        .read_sealed::<serde_json::Value>(VAULT_SLOT_CHATGPT)
        .unwrap_err();
    assert_eq!(err.message_key, "mobile.vault.keystoreUnavailable");

    assert_eq!(
        std::fs::read(slot_path(tmp.path(), VAULT_SLOT_API_KEYS)).unwrap(),
        before
    );
    assert!(slot_path(tmp.path(), VAULT_SLOT_CHATGPT).exists());
    assert!(!notice_path(tmp.path()).exists());

    // Other master-key failures keep the old message key and also delete nothing.
    bridge.fail("unsupported platform");
    let err = vault
        .read_sealed::<BTreeMap<String, String>>(VAULT_SLOT_API_KEYS)
        .unwrap_err();
    assert_eq!(err.message_key, "mobile.vault.keyError");
    assert!(slot_path(tmp.path(), VAULT_SLOT_API_KEYS).exists());

    // Writes are refused too, with the same message key.
    bridge.fail(KEYSTORE_DOWN);
    let err = vault
        .write_sealed(VAULT_SLOT_API_KEYS, &keys_with("openai", "sk-x"))
        .unwrap_err();
    assert_eq!(err.message_key, "mobile.vault.keystoreUnavailable");
    assert_eq!(
        std::fs::read(slot_path(tmp.path(), VAULT_SLOT_API_KEYS)).unwrap(),
        before
    );
}

#[test]
fn decode_failure_after_decrypt_is_not_deleted() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let vault = SealedVault::new(tmp.path().to_path_buf(), bridge);
    vault
        .write_sealed(VAULT_SLOT_API_KEYS, &vec![1, 2, 3])
        .unwrap();
    let err = vault
        .read_sealed::<BTreeMap<String, String>>(VAULT_SLOT_API_KEYS)
        .unwrap_err();
    assert_eq!(err.message_key, "mobile.vault.decodeFailed");
    assert!(slot_path(tmp.path(), VAULT_SLOT_API_KEYS).exists());
    assert!(!notice_path(tmp.path()).exists());
}

#[test]
fn only_the_unreadable_slot_is_deleted() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let vault = SealedVault::new(tmp.path().to_path_buf(), bridge.clone());
    vault
        .write_sealed(VAULT_SLOT_API_KEYS, &keys_with("openai", "sk-good"))
        .unwrap();
    std::fs::write(slot_path(tmp.path(), VAULT_SLOT_CHATGPT), b"ISV1-too-short").unwrap();

    let check = vault.check_slots(&[VAULT_SLOT_API_KEYS, VAULT_SLOT_CHATGPT]);
    assert!(check.reset_notice_pending);
    assert!(!check.key_store_unavailable);
    assert!(slot_path(tmp.path(), VAULT_SLOT_API_KEYS).exists());
    assert!(!slot_path(tmp.path(), VAULT_SLOT_CHATGPT).exists());
}

#[test]
fn startup_check_does_not_touch_bridge_without_sealed_files() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let service = MobileAiService::new(tmp.path().to_path_buf(), bridge.clone());

    let check = service.vault_check();
    assert!(!check.reset_notice_pending);
    assert!(!check.key_store_unavailable);
    assert_eq!(bridge.calls(), 0);

    // A leftover temporary file is not a slot.
    std::fs::create_dir_all(tmp.path().join("secrets")).unwrap();
    std::fs::write(
        tmp.path()
            .join("secrets")
            .join("provider-api-keys.sealed.tmp"),
        b"partial",
    )
    .unwrap();
    let check = service.vault_check();
    assert!(!check.key_store_unavailable);
    assert_eq!(bridge.calls(), 0);
}

#[test]
fn startup_check_wipes_permanent_slots_and_ack_clears_notice() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let service = MobileAiService::new(tmp.path().to_path_buf(), bridge.clone());
    service
        .settings
        .set_settings(key_patch("openai", Some("sk-1")), false)
        .unwrap();
    assert!(bridge.calls() > 0);

    bridge.set_key([9; 32]);
    let check = service.vault_check();
    assert!(check.reset_notice_pending);
    assert!(!check.key_store_unavailable);
    assert!(!slot_path(tmp.path(), VAULT_SLOT_API_KEYS).exists());

    // Pending stays until acknowledged, even without sealed files left.
    let check = service.vault_check();
    assert!(check.reset_notice_pending);

    service.ack_vault_reset_notice().unwrap();
    assert!(!notice_path(tmp.path()).exists());
    let check = service.vault_check();
    assert!(!check.reset_notice_pending);
    // Acknowledging twice is fine.
    service.ack_vault_reset_notice().unwrap();

    // The serialized shape is camelCase.
    let json = serde_json::to_value(&check).unwrap();
    assert_eq!(
        json,
        serde_json::json!({ "resetNoticePending": false, "keyStoreUnavailable": false })
    );
}

#[test]
fn startup_check_on_transient_error_deletes_nothing_and_writes_no_notice() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let service = MobileAiService::new(tmp.path().to_path_buf(), bridge.clone());
    service
        .settings
        .set_settings(key_patch("openai", Some("sk-1")), false)
        .unwrap();
    bridge.fail(KEYSTORE_DOWN);

    let check = service.vault_check();
    assert!(check.key_store_unavailable);
    assert!(!check.reset_notice_pending);
    assert!(slot_path(tmp.path(), VAULT_SLOT_API_KEYS).exists());
    assert!(!notice_path(tmp.path()).exists());

    // Next launch with the key back: the key is still there.
    bridge.set_key([1; 32]);
    let check = service.vault_check();
    assert!(!check.key_store_unavailable);
    assert_eq!(
        service.settings.get_api_key("openai").unwrap().as_deref(),
        Some("sk-1")
    );
}

#[test]
fn snapshot_succeeds_on_transient_error_with_key_store_unavailable() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let vault = Arc::new(SealedVault::new(tmp.path().to_path_buf(), bridge.clone()));
    let store = MobileAiSettingsStore::new(tmp.path().to_path_buf(), vault);
    store
        .set_settings(
            MobileAiSettingsPatch {
                selected_provider: Some("openai".into()),
                model_patch: Some(ModelPatch {
                    provider: "openai".into(),
                    model: "gpt-x".into(),
                }),
                provider_key_patch: Some(ProviderKeyPatch {
                    provider: "openai".into(),
                    api_key: Some("sk-secret-123".into()),
                    free_only: None,
                }),
                ..Default::default()
            },
            false,
        )
        .unwrap();
    let ok = store.get_snapshot(false).unwrap();
    assert!(!ok.key_store_unavailable);
    assert!(ok.configured_providers["openai"].has_key);

    bridge.fail(KEYSTORE_DOWN);
    let snap = store.get_snapshot(false).unwrap();
    assert!(snap.key_store_unavailable);
    assert_eq!(snap.selected_provider, "openai");
    assert_eq!(
        snap.model_by_provider.get("openai").map(String::as_str),
        Some("gpt-x")
    );
    assert!(snap.configured_providers.values().all(|p| !p.has_key));
    let json = serde_json::to_string(&snap).unwrap();
    assert!(json.contains("\"keyStoreUnavailable\":true"));
    assert!(!json.contains("sk-secret"));
    assert!(slot_path(tmp.path(), VAULT_SLOT_API_KEYS).exists());
}

#[test]
fn non_key_changes_succeed_and_key_changes_are_refused_on_transient_error() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let vault = Arc::new(SealedVault::new(tmp.path().to_path_buf(), bridge.clone()));
    let store = MobileAiSettingsStore::new(tmp.path().to_path_buf(), vault);
    store
        .set_settings(key_patch("openai", Some("sk-keep")), false)
        .unwrap();
    let before = std::fs::read(slot_path(tmp.path(), VAULT_SLOT_API_KEYS)).unwrap();

    bridge.fail(KEYSTORE_DOWN);
    let calls_before = bridge.calls();
    let snap = store
        .set_settings(
            MobileAiSettingsPatch {
                selected_provider: Some("gemini".into()),
                model_patch: Some(ModelPatch {
                    provider: "gemini".into(),
                    model: "gemini-pro".into(),
                }),
                ..Default::default()
            },
            false,
        )
        .unwrap();
    assert_eq!(snap.selected_provider, "gemini");
    assert!(snap.key_store_unavailable);
    // The final snapshot tries the key slot once; the change itself did not.
    assert!(bridge.calls() - calls_before <= 1);

    for patch in [
        key_patch("openai", Some("sk-new")),
        key_patch("openai", None),
        key_patch("openai", Some("   ")),
    ] {
        let err = store.set_settings(patch, false).unwrap_err();
        assert_eq!(err.code, MobileErrorCode::InternalError);
        assert_eq!(err.message_key, "mobile.vault.keystoreUnavailable");
    }
    assert_eq!(
        std::fs::read(slot_path(tmp.path(), VAULT_SLOT_API_KEYS)).unwrap(),
        before
    );

    // A refused key change leaves the non-secret settings as they were.
    let snap = store.get_snapshot(false).unwrap();
    assert_eq!(snap.selected_provider, "gemini");

    bridge.set_key([1; 32]);
    assert_eq!(
        store.get_api_key("openai").unwrap().as_deref(),
        Some("sk-keep")
    );
}

#[test]
fn custom_endpoint_reads_on_transient_error_and_refuses_changes() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let vault = Arc::new(SealedVault::new(tmp.path().to_path_buf(), bridge.clone()));
    let store = MobileAiSettingsStore::new(tmp.path().to_path_buf(), vault);
    let view = store
        .set_custom_endpoint(MobileAiCustomEndpointPatch {
            base_url: "https://llm.example.com/v1".into(),
            api_key: Some("custom-secret".into()),
            model: Some("m1".into()),
            models: None,
        })
        .unwrap();
    assert!(view.has_key);
    assert!(!view.key_store_unavailable);

    bridge.fail(KEYSTORE_DOWN);
    let view = store.get_custom_endpoint().unwrap();
    assert_eq!(view.base_url.as_deref(), Some("https://llm.example.com/v1"));
    assert!(!view.has_key);
    assert!(view.key_store_unavailable);
    let json = serde_json::to_string(&view).unwrap();
    assert!(json.contains("\"keyStoreUnavailable\":true"));
    assert!(!json.contains("custom-secret"));

    let err = store
        .set_custom_endpoint(MobileAiCustomEndpointPatch {
            base_url: "https://other.example.com/v1".into(),
            api_key: None,
            model: None,
            models: None,
        })
        .unwrap_err();
    assert_eq!(err.message_key, "mobile.vault.keystoreUnavailable");
    let err = store.clear_custom_endpoint().unwrap_err();
    assert_eq!(err.message_key, "mobile.vault.keystoreUnavailable");

    let view = store.get_custom_endpoint().unwrap();
    assert_eq!(view.base_url.as_deref(), Some("https://llm.example.com/v1"));
    bridge.set_key([1; 32]);
    assert_eq!(
        store.get_api_key("custom").unwrap().as_deref(),
        Some("custom-secret")
    );
}

#[test]
fn chatgpt_status_reports_unknown_on_transient_error_without_deleting() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let vault = Arc::new(SealedVault::new(tmp.path().to_path_buf(), bridge.clone()));
    vault
        .write_sealed(
            VAULT_SLOT_CHATGPT,
            &serde_json::json!({ "placeholder": true }),
        )
        .unwrap();
    let chatgpt = ChatGptService::new_for_test(
        vault,
        bridge.clone(),
        "https://127.0.0.1:1".into(),
        "https://127.0.0.1:1".into(),
        Some("test-client".into()),
    );
    bridge.fail(KEYSTORE_DOWN);
    let status = chatgpt.status().unwrap();
    assert_eq!(status.state, "error");
    assert!(status.account.is_none());
    assert!(slot_path(tmp.path(), VAULT_SLOT_CHATGPT).exists());
    assert!(!notice_path(tmp.path()).exists());
}

#[test]
fn chatgpt_status_after_master_key_change_is_signed_out_with_notice() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let vault = Arc::new(SealedVault::new(tmp.path().to_path_buf(), bridge.clone()));
    vault
        .write_sealed(
            VAULT_SLOT_CHATGPT,
            &serde_json::json!({ "placeholder": true }),
        )
        .unwrap();
    let chatgpt = ChatGptService::new_for_test(
        vault.clone(),
        bridge.clone(),
        "https://127.0.0.1:1".into(),
        "https://127.0.0.1:1".into(),
        Some("test-client".into()),
    );
    bridge.set_key([3; 32]);
    let status = chatgpt.status().unwrap();
    assert_eq!(status.state, "signed-out");
    assert!(!slot_path(tmp.path(), VAULT_SLOT_CHATGPT).exists());
    assert!(vault.reset_notice_pending());
}

#[test]
fn concurrent_write_is_never_deleted_by_a_recovering_read() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = SwitchableBridge::new([1; 32]);
    let vault = Arc::new(SealedVault::new(tmp.path().to_path_buf(), bridge.clone()));
    let stale = SealedVault::new(tmp.path().to_path_buf(), SwitchableBridge::new([7; 32]));

    for round in 0..60 {
        // A slot sealed with a different master key is permanently unreadable.
        stale
            .write_sealed(VAULT_SLOT_API_KEYS, &keys_with("openai", "sk-stale"))
            .unwrap();
        let barrier = Arc::new(Barrier::new(2));
        let reader = {
            let vault = vault.clone();
            let barrier = barrier.clone();
            std::thread::spawn(move || {
                barrier.wait();
                vault
                    .read_sealed::<BTreeMap<String, String>>(VAULT_SLOT_API_KEYS)
                    .unwrap()
            })
        };
        let fresh = format!("sk-fresh-{round}");
        let writer = {
            let vault = vault.clone();
            let barrier = barrier.clone();
            let fresh = fresh.clone();
            std::thread::spawn(move || {
                barrier.wait();
                vault
                    .write_sealed(VAULT_SLOT_API_KEYS, &keys_with("openai", &fresh))
                    .unwrap();
            })
        };
        let read = reader.join().unwrap();
        writer.join().unwrap();
        if let Some(map) = read {
            assert_eq!(map.get("openai"), Some(&fresh));
        }
        let after: Option<BTreeMap<String, String>> =
            vault.read_sealed(VAULT_SLOT_API_KEYS).unwrap();
        assert_eq!(
            after.and_then(|m| m.get("openai").cloned()),
            Some(fresh),
            "round {round}: the fresh write was lost"
        );
    }
}
