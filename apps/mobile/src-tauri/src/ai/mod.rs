pub(crate) mod cancel;
pub mod chats;
pub mod chatgpt;
pub mod free_partner;
#[cfg(test)]
mod free_partner_tests;
pub mod http;
pub mod relay;
pub mod report;
pub mod results;
#[cfg(test)]
mod relay_tests;
pub mod settings;
pub mod stream;
pub mod tool_settings;
#[cfg(test)]
mod tools_tests;
#[cfg(test)]
mod vault_recovery_tests;
pub mod web;
#[cfg(test)]
mod web_tests;

pub use chatgpt::{
    CHATGPT_MOBILE_REDIRECT_URI, ChatGptLoginFailure, ChatGptModelInfo, ChatGptService,
    MobileChatGptStatus, ResponsesInputMessage, compiled_chatgpt_client_id, generate_pkce_pair,
    is_chatgpt_visible, requires_reauthentication_on_refresh, verify_rs256_id_token,
};
pub use free_partner::{
    FREE_PARTNER_MODEL, FREE_PARTNER_PLACEHOLDER, FREE_PARTNER_PROVIDER, FreePartnerTokenStore,
    solve_pow, unix_now_secs, validate_pow_challenge,
};
pub use http::{build_safe_http_client, enforce_https_url, extract_safe_error_code};
pub use relay::{
    MobileAiRelay, MobileAiRelayEvent, MobileAiRelayEventKind, MobileAiRelayRequest,
    RELAY_EVENT_NAME,
};
pub use settings::{
    ConfiguredProviderSummary, MobileAiCustomEndpoint, MobileAiCustomEndpointPatch,
    MobileAiSettingsPatch, MobileAiSettingsSnapshot, MobileAiSettingsStore, ModelPatch,
    ProviderKeyPatch, StoredFreePartnerConsent, ValidateKeyResult, validate_custom_base_url,
};
pub use results::{
    MobileAiResultImage, MobileAiResultPut, MobileAiResultStore, MobileAiResultsSize,
};
pub use stream::{MobileAiStreamEvent, MobileAiStreamManager, MobileAiStreamRequest};
pub use tool_settings::{
    MobileAiToolSettings, MobileAiToolSettingsPatch, MobileAiToolSettingsStore,
};
pub use web::{
    MobileAiSearchRequest, MobileAiWeb, MobileAiWebEvent, MobileAiWebEventKind,
    MobileAiWebFetchRequest, WEB_EVENT_NAME,
};

use crate::error::MobileResult;
use crate::secrets::{SealedVault, VaultCheckResult};
use std::path::PathBuf;
use std::sync::Arc;
use tauri_plugin_ieum_mobile::auth::NativeAuthBridge;

/// Shared AI and authentication backend state registered in Tauri.
pub struct MobileAiService {
    pub settings: Arc<MobileAiSettingsStore>,
    pub chatgpt: Arc<ChatGptService>,
    pub streams: Arc<MobileAiStreamManager>,
    /// Sealed relay for key-provider requests (T7).
    pub relay: Arc<MobileAiRelay>,
    /// Search and public address requests for the AI web tools (T7).
    pub web: Arc<MobileAiWeb>,
    /// Internet tools and image generation switches (T7).
    pub tool_settings: Arc<MobileAiToolSettingsStore>,
    /// The `ai-results/` folder (T7).
    pub results: Arc<MobileAiResultStore>,
    /// Sealed storage for API keys, the ChatGPT connection and the Solar Free token.
    pub vault: Arc<SealedVault>,
}

impl MobileAiService {
    pub fn new(app_data_dir: PathBuf, auth_bridge: Arc<dyn NativeAuthBridge>) -> Self {
        let vault = Arc::new(SealedVault::new(app_data_dir.clone(), auth_bridge.clone()));
        let settings = Arc::new(MobileAiSettingsStore::new(app_data_dir.clone(), vault.clone()));
        let tool_settings = Arc::new(MobileAiToolSettingsStore::new(
            app_data_dir.clone(),
            settings.clone(),
        ));
        let results = Arc::new(MobileAiResultStore::new(app_data_dir));
        let chatgpt = Arc::new(ChatGptService::new(vault.clone(), auth_bridge));
        let streams = Arc::new(MobileAiStreamManager::new(settings.clone(), chatgpt.clone()));
        let relay = Arc::new(MobileAiRelay::new(settings.clone()));
        Self {
            settings,
            chatgpt,
            streams,
            relay,
            web: Arc::new(MobileAiWeb::new()),
            tool_settings,
            results,
            vault,
        }
    }

    /// Startup check of the AI vault slots. Touches the device key store only when a
    /// sealed file exists; unreadable slots are wiped and leave the reset notice.
    pub fn vault_check(&self) -> VaultCheckResult {
        self.vault.check_slots(&[
            settings::VAULT_SLOT_API_KEYS,
            chatgpt::VAULT_SLOT_CHATGPT,
            free_partner::VAULT_SLOT_FREE_PARTNER,
        ])
    }

    /// Clears the pending vault reset notice once it has been shown.
    pub fn ack_vault_reset_notice(&self) -> MobileResult<()> {
        self.vault.ack_reset_notice()
    }
}
