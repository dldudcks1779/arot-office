use crate::ai::free_partner::{
    FREE_PARTNER_HOST, FREE_PARTNER_PATH_PREFIX, FREE_PARTNER_PROVIDER, FreePartnerTokenStore,
};
use crate::ai::http::{build_safe_http_client, enforce_https_url, extract_safe_error_code};
use crate::error::{MobileError, MobileErrorCode, MobileResult};
use crate::secrets::{SealedVault, is_master_key_error};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

pub(crate) const VAULT_SLOT_API_KEYS: &str = "provider-api-keys";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfiguredProviderSummary {
    pub has_key: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub free_only: Option<bool>,
    pub models: Vec<String>,
}

/// Safe settings snapshot returned to WebView — NEVER contains raw API keys or tokens.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileAiSettingsSnapshot {
    pub selected_provider: String,
    pub model_by_provider: BTreeMap<String, String>,
    pub configured_providers: BTreeMap<String, ConfiguredProviderSummary>,
    pub chatgpt_visible: bool,
    pub subscription_notice_version: u32,
    /// The device key store could not be reached; key presence is unknown (`has_key` false).
    pub key_store_unavailable: bool,
    /// The person turned Solar Free (`upstage-free`) on.
    #[serde(default)]
    pub free_partner_on: bool,
    /// Solar Free data-collection consent as the webview last saved it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub free_partner_data_consent: Option<StoredFreePartnerConsent>,
}

/// Solar Free data-collection consent (non-secret). The webview computes it and saves it
/// whole; Rust only checks its size. Missing fields read as false / absent.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StoredFreePartnerConsent {
    pub personal: bool,
    #[serde(rename = "use")]
    pub use_: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agreed_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub withdrawn_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub withdrawal_pending: Option<bool>,
}

const FREE_PARTNER_CONSENT_TEXT_MAX: usize = 64;

impl StoredFreePartnerConsent {
    fn validate(&self) -> MobileResult<()> {
        let too_long = [&self.at, &self.version, &self.agreed_at, &self.withdrawn_at]
            .into_iter()
            .flatten()
            .any(|text| text.chars().count() > FREE_PARTNER_CONSENT_TEXT_MAX);
        if too_long {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.ai.freePartnerConsentInvalid",
                "consent fields are at most 64 characters",
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelPatch {
    pub provider: String,
    pub model: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderKeyPatch {
    pub provider: String,
    pub api_key: Option<String>,
    #[serde(default)]
    pub free_only: Option<bool>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileAiSettingsPatch {
    #[serde(default)]
    pub selected_provider: Option<String>,
    #[serde(default)]
    pub model_patch: Option<ModelPatch>,
    #[serde(default)]
    pub provider_key_patch: Option<ProviderKeyPatch>,
    #[serde(default)]
    pub subscription_notice_version: Option<u32>,
    /// Turns Solar Free on or off. Off also moves a Solar Free selection back to `auto`.
    #[serde(default)]
    pub free_partner_on: Option<bool>,
    /// Replaces the Solar Free data-collection consent as a whole.
    #[serde(default)]
    pub free_partner_data_consent: Option<StoredFreePartnerConsent>,
    /// Keeps the saved OpenRouter key and turns its free-models-only guard on or off.
    #[serde(default)]
    pub openrouter_free_only: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidateKeyResult {
    pub ok: bool,
    pub models: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredProviderMeta {
    #[serde(default)]
    free_only: Option<bool>,
    #[serde(default)]
    models: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredCustomEndpoint {
    base_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredAiMeta {
    selected_provider: String,
    model_by_provider: BTreeMap<String, String>,
    providers: BTreeMap<String, StoredProviderMeta>,
    subscription_notice_version: u32,
    #[serde(default)]
    custom_endpoint: Option<StoredCustomEndpoint>,
    #[serde(default)]
    free_partner_on: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    free_partner_data_consent: Option<StoredFreePartnerConsent>,
}

impl Default for StoredAiMeta {
    fn default() -> Self {
        Self {
            selected_provider: "auto".to_string(),
            model_by_provider: BTreeMap::new(),
            providers: BTreeMap::new(),
            subscription_notice_version: 0,
            custom_endpoint: None,
            free_partner_on: false,
            free_partner_data_consent: None,
        }
    }
}

/// Self-hosted server settings returned to the webview — never the key itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileAiCustomEndpoint {
    pub base_url: Option<String>,
    pub has_key: bool,
    pub model: Option<String>,
    pub models: Vec<String>,
    /// The device key store could not be reached; key presence is unknown (`has_key` false).
    pub key_store_unavailable: bool,
}

/// Saves the self-hosted server. `api_key`: `None` keeps the stored key (dropped when
/// the host or port changes), empty removes it. `model`: `None` keeps, empty removes.
/// `models`: the list read from the server through the relay, `None` keeps it
/// (cleared when the host or port changes).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileAiCustomEndpointPatch {
    pub base_url: String,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub models: Option<Vec<String>>,
}

const CUSTOM_PROVIDER: &str = "custom";
const CUSTOM_BASE_URL_MAX: usize = 2048;

/// Validates a self-hosted server base URL: https only, a host, no embedded
/// credentials, no relay placeholder, at most 2048 characters. Any host is allowed
/// (a home server is fine when it speaks https). Returns the URL without a fragment.
pub fn validate_custom_base_url(raw: &str) -> MobileResult<String> {
    let invalid = || {
        MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.ai.customInvalidUrl",
            "base URL must be a valid https URL",
        )
    };
    let candidate = raw.trim();
    if candidate.is_empty() || candidate.len() > CUSTOM_BASE_URL_MAX {
        return Err(invalid());
    }
    let mut url = url::Url::parse(candidate).map_err(|_| invalid())?;
    if url.scheme() != "https" {
        return Err(MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.ai.customHttpsOnly",
            "the self-hosted server must use https",
        ));
    }
    if url.host_str().is_none_or(str::is_empty) {
        return Err(invalid());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.ai.customCredentials",
            "put the key in the key field, not in the URL",
        ));
    }
    if url.as_str().contains("__sealed__") {
        return Err(invalid());
    }
    url.set_fragment(None);
    Ok(url.to_string())
}

fn custom_origin_of(base_url: &str) -> Option<(String, u16)> {
    let url = url::Url::parse(base_url).ok()?;
    Some((
        url.host_str()?.to_ascii_lowercase(),
        url.port_or_known_default()?,
    ))
}

fn custom_not_configured() -> MobileError {
    MobileError::with_detail(
        MobileErrorCode::InvalidArgument,
        "mobile.ai.customNotConfigured",
        "save the self-hosted server base URL first",
    )
}

fn custom_endpoint_view(
    meta: &StoredAiMeta,
    keys: &BTreeMap<String, String>,
    key_store_unavailable: bool,
) -> MobileAiCustomEndpoint {
    MobileAiCustomEndpoint {
        base_url: meta.custom_endpoint.as_ref().map(|c| c.base_url.clone()),
        has_key: keys
            .get(CUSTOM_PROVIDER)
            .is_some_and(|k| !k.trim().is_empty()),
        model: meta.model_by_provider.get(CUSTOM_PROVIDER).cloned(),
        models: meta
            .providers
            .get(CUSTOM_PROVIDER)
            .map(|p| p.models.clone())
            .unwrap_or_default(),
        key_store_unavailable,
    }
}

pub(crate) struct CloudProvider {
    pub id: &'static str,
    host: &'static str,
    models_path: &'static str,
    relay_path: Option<&'static str>,
}

impl CloudProvider {
    const fn new(id: &'static str, host: &'static str, models_path: &'static str) -> Self {
        Self {
            id,
            host,
            models_path,
            relay_path: None,
        }
    }

    /// Solar Free: the partner host, only under this app's path. It has no API key; the
    /// relay attaches the sealed install token instead (`crate::ai::free_partner`).
    const fn free_partner() -> Self {
        Self {
            id: FREE_PARTNER_PROVIDER,
            host: FREE_PARTNER_HOST,
            models_path: "/ieum-office-mobile/v1/models",
            relay_path: Some(FREE_PARTNER_PATH_PREFIX),
        }
    }

    const fn opencode(
        id: &'static str,
        relay_path: &'static str,
        models_path: &'static str,
    ) -> Self {
        Self {
            id,
            host: "opencode.ai",
            models_path,
            relay_path: Some(relay_path),
        }
    }

    pub(crate) fn accepts_relay_url(&self, host: &str, path: &str) -> bool {
        self.host == host
            && self
                .relay_path
                .is_none_or(|prefix| path.starts_with(prefix))
    }

    fn models_url(&self) -> String {
        format!("https://{}{}", self.host, self.models_path)
    }
}

// Keep the allowed destinations aligned with the desktop provider adapters.
pub(crate) const CLOUD_PROVIDERS: &[CloudProvider] = &[
    CloudProvider::new("openai", "api.openai.com", "/v1/models"),
    CloudProvider::new("anthropic", "api.anthropic.com", "/v1/models"),
    CloudProvider::new(
        "gemini",
        "generativelanguage.googleapis.com",
        "/v1beta/models",
    ),
    CloudProvider::new("openrouter", "openrouter.ai", "/api/v1/models"),
    CloudProvider::new("deepseek", "api.deepseek.com", "/v1/models"),
    CloudProvider::new("xai", "api.x.ai", "/v1/models"),
    CloudProvider::new("mistral", "api.mistral.ai", "/v1/models"),
    CloudProvider::new("kimi", "api.moonshot.ai", "/v1/models"),
    CloudProvider::new("glm", "open.bigmodel.cn", "/api/paas/v4/models"),
    CloudProvider::new(
        "qwen",
        "dashscope.aliyuncs.com",
        "/compatible-mode/v1/models",
    ),
    CloudProvider::new("upstage", "api.upstage.ai", "/v1/models"),
    CloudProvider::new("exaone", "api.exaone.ai", "/v1/models"),
    CloudProvider::new("doubao", "ark.cn-beijing.volces.com", "/api/v3/models"),
    CloudProvider::new("mimo", "api.xiaomimimo.com", "/v1/models"),
    CloudProvider::new("hunyuan", "tokenhub.tencentcloudmaas.com", "/v1/models"),
    CloudProvider::new("ling", "api.ant-ling.com", "/v1/models"),
    CloudProvider::new("spark", "maas-api.cn-huabei-1.xf-yun.com", "/v2/models"),
    CloudProvider::new("longcat", "api.longcat.chat", "/openai/v1/models"),
    CloudProvider::new("minimax", "api.minimax.io", "/v1/models"),
    CloudProvider::new("requesty", "router.requesty.ai", "/v1/models"),
    CloudProvider::new("opper", "api.opper.ai", "/v3/compat/models"),
    CloudProvider::new("cheaperinference", "api.cheaperinference.com", "/v1/models"),
    CloudProvider::new("atlascloud", "api.atlascloud.ai", "/v1/models"),
    CloudProvider::new("runcrate", "api.runcrate.ai", "/v1/models"),
    CloudProvider::new("cloudgpu", "cloudgpu.app", "/v1/models"),
    CloudProvider::new("siliconflow", "api.siliconflow.cn", "/v1/models"),
    CloudProvider::new("ppio", "api.ppio.com", "/openai/v1/models"),
    CloudProvider::opencode("opencode-zen", "/zen/v1/", "/zen/v1/models"),
    CloudProvider::opencode("opencode-go", "/zen/go/v1/", "/zen/go/v1/models"),
    CloudProvider::new("commandcode", "api.commandcode.ai", "/provider/v1/models"),
    CloudProvider::new("vercel", "ai-gateway.vercel.sh", "/v1/models"),
    CloudProvider::free_partner(),
];

fn cloud_provider(id: &str) -> Option<&'static CloudProvider> {
    CLOUD_PROVIDERS.iter().find(|provider| provider.id == id)
}

/// A provider the relay may reach. Includes Solar Free (`upstage-free`), which has no
/// API key: see [`is_key_provider`] for the key paths.
pub(crate) fn is_supported_mobile_cloud_provider(provider: &str) -> bool {
    cloud_provider(provider).is_some()
}

/// A provider whose API key can be saved and checked. Solar Free is not one.
fn is_key_provider(provider: &str) -> bool {
    provider != FREE_PARTNER_PROVIDER && is_supported_mobile_cloud_provider(provider)
}

fn free_partner_off() -> MobileError {
    MobileError::with_detail(
        MobileErrorCode::InvalidArgument,
        "mobile.ai.freePartnerOff",
        "turn Solar Free on before selecting it",
    )
}

fn check_key_status(status: u16) -> MobileResult<()> {
    match status {
        401 | 403 => Err(MobileError::new(
            MobileErrorCode::AuthDenied,
            "mobile.ai.invalidKey",
        )),
        429 => Err(MobileError::new(
            MobileErrorCode::RateLimited,
            "mobile.ai.rateLimited",
        )),
        _ => Ok(()),
    }
}

pub struct MobileAiSettingsStore {
    meta_path: PathBuf,
    vault: Arc<SealedVault>,
}

impl MobileAiSettingsStore {
    pub fn new(app_data_dir: PathBuf, vault: Arc<SealedVault>) -> Self {
        Self {
            meta_path: app_data_dir.join("ai-settings.json"),
            vault,
        }
    }

    fn load_meta(&self) -> MobileResult<StoredAiMeta> {
        if !self.meta_path.exists() {
            return Ok(StoredAiMeta::default());
        }
        let text = fs::read_to_string(&self.meta_path).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.ai.metaRead", e.to_string())
        })?;
        serde_json::from_str(&text).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.ai.metaParse", e.to_string())
        })
    }

    fn save_meta(&self, meta: &StoredAiMeta) -> MobileResult<()> {
        if let Some(parent) = self.meta_path.parent() {
            fs::create_dir_all(parent).map_err(|e| {
                MobileError::with_detail(MobileErrorCode::InternalError, "mobile.ai.metaDir", e.to_string())
            })?;
        }
        let tmp = self.meta_path.with_extension("json.tmp");
        let json = serde_json::to_string_pretty(meta).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.ai.metaEncode", e.to_string())
        })?;
        fs::write(&tmp, json).map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.ai.metaWrite", e.to_string())
        })?;
        fs::rename(&tmp, &self.meta_path).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.ai.metaRename", e.to_string())
        })?;
        Ok(())
    }

    fn load_keys(&self) -> MobileResult<BTreeMap<String, String>> {
        Ok(self.vault.read_sealed(VAULT_SLOT_API_KEYS)?.unwrap_or_default())
    }

    /// Reads the key slot for display. A master-key failure yields no keys and `true`
    /// instead of an error, so non-secret settings stay visible.
    fn load_keys_for_view(&self) -> MobileResult<(BTreeMap<String, String>, bool)> {
        match self.load_keys() {
            Ok(keys) => Ok((keys, false)),
            Err(e) if is_master_key_error(&e) => Ok((BTreeMap::new(), true)),
            Err(e) => Err(e),
        }
    }

    fn save_keys(&self, keys: &BTreeMap<String, String>) -> MobileResult<()> {
        self.vault.write_sealed(VAULT_SLOT_API_KEYS, keys)
    }

    /// The sealed Solar Free install token, kept in the same vault as the keys.
    pub fn free_partner_tokens(&self) -> FreePartnerTokenStore {
        FreePartnerTokenStore::new(self.vault.clone())
    }

    pub fn get_api_key(&self, provider: &str) -> MobileResult<Option<String>> {
        let keys = self.load_keys()?;
        Ok(keys.get(provider).cloned())
    }

    pub fn is_openrouter_free_only(&self) -> MobileResult<bool> {
        let meta = self.load_meta()?;
        Ok(meta
            .providers
            .get("openrouter")
            .and_then(|p| p.free_only)
            .unwrap_or(false))
    }

    pub fn get_snapshot(&self, chatgpt_visible: bool) -> MobileResult<MobileAiSettingsSnapshot> {
        let meta = self.load_meta()?;
        let (keys, key_store_unavailable) = self.load_keys_for_view()?;
        let mut configured = BTreeMap::new();
        for (provider, pmeta) in &meta.providers {
            // The self-hosted server is configured by its base URL alone (added below);
            // Solar Free has no key and shows through `free_partner_on`.
            if provider == CUSTOM_PROVIDER || provider == FREE_PARTNER_PROVIDER {
                continue;
            }
            let has_key = keys
                .get(provider)
                .map(|k| !k.trim().is_empty())
                .unwrap_or(false);
            if has_key || !pmeta.models.is_empty() || pmeta.free_only.is_some() {
                configured.insert(
                    provider.clone(),
                    ConfiguredProviderSummary {
                        has_key,
                        free_only: pmeta.free_only,
                        models: pmeta.models.clone(),
                    },
                );
            }
        }
        for (provider, key) in &keys {
            if provider != CUSTOM_PROVIDER
                && provider != FREE_PARTNER_PROVIDER
                && !key.trim().is_empty()
                && !configured.contains_key(provider)
            {
                configured.insert(
                    provider.clone(),
                    ConfiguredProviderSummary {
                        has_key: true,
                        free_only: None,
                        models: Vec::new(),
                    },
                );
            }
        }
        if meta.custom_endpoint.is_some() {
            configured.insert(
                CUSTOM_PROVIDER.to_string(),
                ConfiguredProviderSummary {
                    has_key: keys
                        .get(CUSTOM_PROVIDER)
                        .is_some_and(|k| !k.trim().is_empty()),
                    free_only: None,
                    models: meta
                        .providers
                        .get(CUSTOM_PROVIDER)
                        .map(|p| p.models.clone())
                        .unwrap_or_default(),
                },
            );
        }
        Ok(MobileAiSettingsSnapshot {
            selected_provider: meta.selected_provider,
            model_by_provider: meta.model_by_provider,
            configured_providers: configured,
            chatgpt_visible,
            subscription_notice_version: meta.subscription_notice_version,
            key_store_unavailable,
            free_partner_on: meta.free_partner_on,
            free_partner_data_consent: meta.free_partner_data_consent,
        })
    }

    pub fn set_settings(
        &self,
        patch: MobileAiSettingsPatch,
        chatgpt_visible: bool,
    ) -> MobileResult<MobileAiSettingsSnapshot> {
        let mut meta = self.load_meta()?;
        // The key slot is read and written only for a key change, so other changes
        // still work while the device key store is unavailable.
        let mut changed_keys: Option<BTreeMap<String, String>> = None;

        if let Some(consent) = patch.free_partner_data_consent {
            consent.validate()?;
            meta.free_partner_data_consent = Some(consent);
        }
        // Applied before the selection so one patch can turn Solar Free on and select it.
        if let Some(on) = patch.free_partner_on {
            meta.free_partner_on = on;
        }

        if let Some(selected) = patch.selected_provider {
            if selected == "claude-code" || selected == "codex" {
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.ai.unsupportedProvider",
                    "provider is not available on mobile",
                ));
            }
            if selected == CUSTOM_PROVIDER && meta.custom_endpoint.is_none() {
                return Err(custom_not_configured());
            }
            if selected == FREE_PARTNER_PROVIDER && !meta.free_partner_on {
                return Err(free_partner_off());
            }
            if selected != "auto"
                && selected != "chatgpt"
                && selected != CUSTOM_PROVIDER
                && !is_supported_mobile_cloud_provider(&selected)
            {
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.ai.unsupportedProvider",
                    "unknown mobile AI provider",
                ));
            }
            meta.selected_provider = selected;
        }
        if !meta.free_partner_on && meta.selected_provider == FREE_PARTNER_PROVIDER {
            meta.selected_provider = "auto".to_string();
        }

        if let Some(key_patch) = patch.provider_key_patch {
            if key_patch.provider == CUSTOM_PROVIDER {
                // One place owns the custom key so the "new host drops the old key" rule holds.
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.ai.useCustomEndpoint",
                    "set the self-hosted server key with the custom endpoint command",
                ));
            }
            if !is_key_provider(&key_patch.provider) {
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.ai.unsupportedProvider",
                    "unsupported key provider on mobile",
                ));
            }
            let entry = meta
                .providers
                .entry(key_patch.provider.clone())
                .or_insert_with(|| StoredProviderMeta {
                    free_only: None,
                    models: Vec::new(),
                });
            let removing_key = match &key_patch.api_key {
                Some(raw) => raw.trim().is_empty(),
                None => true,
            };
            if key_patch.provider == "openrouter" {
                if removing_key {
                    entry.free_only = None;
                } else if let Some(free_only) = key_patch.free_only {
                    entry.free_only = Some(free_only);
                }
                if entry.free_only == Some(true)
                    && let Some(existing_model) = meta.model_by_provider.get("openrouter")
                    && !existing_model.ends_with(":free")
                {
                    meta.model_by_provider.remove("openrouter");
                }
            }
            let mut keys = self.load_keys()?;
            match key_patch.api_key {
                Some(raw) if !raw.trim().is_empty() => {
                    keys.insert(key_patch.provider.clone(), raw.trim().to_string());
                }
                _ => {
                    keys.remove(&key_patch.provider);
                }
            }
            changed_keys = Some(keys);
        }

        // Before the model, so one patch can turn the guard on and name a free model.
        if let Some(free_only) = patch.openrouter_free_only {
            let has_key = match &changed_keys {
                Some(keys) => keys.contains_key("openrouter"),
                None => self.load_keys()?.contains_key("openrouter"),
            };
            if !has_key {
                return Err(MobileError::new(
                    MobileErrorCode::AuthNotConfigured,
                    "mobile.ai.missingKey",
                ));
            }
            meta.providers
                .entry("openrouter".to_string())
                .or_insert_with(|| StoredProviderMeta {
                    free_only: None,
                    models: Vec::new(),
                })
                .free_only = Some(free_only);
            if free_only
                && meta
                    .model_by_provider
                    .get("openrouter")
                    .is_some_and(|model| !model.ends_with(":free"))
            {
                meta.model_by_provider.remove("openrouter");
            }
        }

        if let Some(model_patch) = patch.model_patch {
            if model_patch.provider == CUSTOM_PROVIDER && meta.custom_endpoint.is_none() {
                return Err(custom_not_configured());
            }
            let model = model_patch.model.trim().to_string();
            if model.is_empty() {
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.ai.emptyModel",
                    "model id must not be empty",
                ));
            }
            if model_patch.provider == "openrouter" {
                let free_only = meta
                    .providers
                    .get("openrouter")
                    .and_then(|p| p.free_only)
                    .unwrap_or(false);
                if free_only && !model.ends_with(":free") {
                    return Err(MobileError::with_detail(
                        MobileErrorCode::InvalidArgument,
                        "mobile.ai.openrouterFreeOnly",
                        "OpenRouter free-only connection permits only :free models",
                    ));
                }
            }
            meta.model_by_provider.insert(model_patch.provider, model);
        }

        if let Some(notice_version) = patch.subscription_notice_version {
            meta.subscription_notice_version = notice_version;
        }

        if let Some(keys) = &changed_keys {
            self.save_keys(keys)?;
        }
        self.save_meta(&meta)?;
        self.get_snapshot(chatgpt_visible)
    }

    pub fn record_validated_models(&self, provider: &str, models: Vec<String>) -> MobileResult<()> {
        let mut meta = self.load_meta()?;
        let entry = meta
            .providers
            .entry(provider.to_string())
            .or_insert_with(|| StoredProviderMeta {
                free_only: None,
                models: Vec::new(),
            });
        entry.models = models;
        self.save_meta(&meta)
    }

    /// Host (lower-case) and port of the saved self-hosted server, for the relay allowlist.
    pub fn custom_origin(&self) -> MobileResult<Option<(String, u16)>> {
        Ok(self
            .load_meta()?
            .custom_endpoint
            .and_then(|c| custom_origin_of(&c.base_url)))
    }

    pub fn get_custom_endpoint(&self) -> MobileResult<MobileAiCustomEndpoint> {
        let meta = self.load_meta()?;
        let (keys, key_store_unavailable) = self.load_keys_for_view()?;
        Ok(custom_endpoint_view(&meta, &keys, key_store_unavailable))
    }

    pub fn set_custom_endpoint(
        &self,
        patch: MobileAiCustomEndpointPatch,
    ) -> MobileResult<MobileAiCustomEndpoint> {
        let base_url = validate_custom_base_url(&patch.base_url)?;
        let mut meta = self.load_meta()?;
        let mut keys = self.load_keys()?;
        let previous_origin = meta
            .custom_endpoint
            .as_ref()
            .and_then(|c| custom_origin_of(&c.base_url));
        let moved = previous_origin.is_some() && previous_origin != custom_origin_of(&base_url);
        let mut keys_dirty = false;

        match patch.api_key.as_deref().map(str::trim) {
            Some("") => keys_dirty |= keys.remove(CUSTOM_PROVIDER).is_some(),
            Some(key) => {
                keys.insert(CUSTOM_PROVIDER.to_string(), key.to_string());
                keys_dirty = true;
            }
            // A key saved for one server is never sent to another one.
            None if moved => keys_dirty |= keys.remove(CUSTOM_PROVIDER).is_some(),
            None => {}
        }
        match patch.model.as_deref().map(str::trim) {
            Some("") => {
                meta.model_by_provider.remove(CUSTOM_PROVIDER);
            }
            Some(model) => {
                meta.model_by_provider
                    .insert(CUSTOM_PROVIDER.to_string(), model.to_string());
            }
            None => {}
        }
        match patch.models {
            Some(models) => {
                meta.providers.insert(
                    CUSTOM_PROVIDER.to_string(),
                    StoredProviderMeta {
                        free_only: None,
                        models,
                    },
                );
            }
            None if moved => {
                meta.providers.remove(CUSTOM_PROVIDER);
            }
            None => {}
        }
        meta.custom_endpoint = Some(StoredCustomEndpoint { base_url });

        if keys_dirty {
            self.save_keys(&keys)?;
        }
        self.save_meta(&meta)?;
        Ok(custom_endpoint_view(&meta, &keys, false))
    }

    /// Forgets the self-hosted server (URL, key, model, model list); unselects it.
    pub fn clear_custom_endpoint(&self) -> MobileResult<MobileAiCustomEndpoint> {
        let mut meta = self.load_meta()?;
        let mut keys = self.load_keys()?;
        meta.custom_endpoint = None;
        meta.model_by_provider.remove(CUSTOM_PROVIDER);
        meta.providers.remove(CUSTOM_PROVIDER);
        if meta.selected_provider == CUSTOM_PROVIDER {
            meta.selected_provider = "auto".to_string();
        }
        if keys.remove(CUSTOM_PROVIDER).is_some() {
            self.save_keys(&keys)?;
        }
        self.save_meta(&meta)?;
        Ok(custom_endpoint_view(&meta, &keys, false))
    }

    pub async fn validate_key(
        &self,
        provider: &str,
        api_key: &str,
        free_only: Option<bool>,
        endpoint_override: Option<(&str, bool)>,
    ) -> MobileResult<ValidateKeyResult> {
        // The self-hosted server's models are listed by the webview through the relay;
        // Solar Free has no key to check.
        let config = cloud_provider(provider)
            .filter(|_| is_key_provider(provider))
            .ok_or_else(|| {
                MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.ai.unsupportedProvider",
                    "provider is not supported on mobile",
                )
            })?;
        if api_key.trim().is_empty() {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.ai.emptyKey",
                "API key must not be empty",
            ));
        }
        let models_url = config.models_url();
        let (raw_url, allow_loopback) = endpoint_override.unwrap_or((&models_url, false));
        let url = enforce_https_url(raw_url, allow_loopback)?;
        let client = build_safe_http_client(20)?;
        let network_error =
            |_| MobileError::new(MobileErrorCode::NetworkError, "mobile.ai.networkError");
        if provider == "opencode-go" && endpoint_override.is_none() {
            // The public model list does not check that the key has access to Go.
            let usage = client
                .get("https://opencode.ai/inference/go/v1/usage")
                .header("user-agent", "IeumOffice-Mobile")
                .bearer_auth(api_key.trim())
                .send()
                .await
                .map_err(network_error)?;
            check_key_status(usage.status().as_u16())?;
            if !usage.status().is_success() {
                return Err(MobileError::with_detail(
                    MobileErrorCode::NetworkError,
                    "mobile.ai.validateFailed",
                    format!("http_{}", usage.status().as_u16()),
                ));
            }
        }
        let mut req = client.get(url.as_str()).header("accept", "application/json");
        if provider == "gemini" {
            req = req.header("x-goog-api-key", api_key.trim());
        } else if provider == "anthropic" {
            req = req
                .header("x-api-key", api_key.trim())
                .header("anthropic-version", "2023-06-01");
        } else {
            req = req.bearer_auth(api_key.trim());
        }

        if config.relay_path.is_some() {
            req = req
                .header("user-agent", "IeumOffice-Mobile")
                .header("x-opencode-session", uuid::Uuid::new_v4().to_string());
        }

        let resp = req.send().await.map_err(network_error)?;
        let status = resp.status().as_u16();
        check_key_status(status)?;
        // Some chat endpoints do not implement model discovery. The picker can use
        // the desktop catalog without making a paid completion to test the key.
        if matches!(status, 404 | 405 | 501) {
            return Ok(ValidateKeyResult {
                ok: true,
                models: Vec::new(),
            });
        }
        let body: serde_json::Value = resp.json().await.map_err(|_| {
            MobileError::new(MobileErrorCode::NetworkError, "mobile.ai.invalidModelResponse")
        })?;
        if !(200..300).contains(&status) {
            let code = extract_safe_error_code(&body)
                .filter(|code| !code.contains(api_key.trim()))
                .unwrap_or_else(|| format!("http_{status}"));
            return Err(MobileError::with_detail(
                MobileErrorCode::NetworkError,
                "mobile.ai.validateFailed",
                code,
            ));
        }

        let mut models = Vec::new();
        if let Some(arr) = body.get("data").and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                    models.push(id.to_string());
                }
            }
        } else if let Some(arr) = body.get("models").and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(name) = item
                    .get("name")
                    .or_else(|| item.get("slug"))
                    .and_then(|v| v.as_str())
                {
                    let clean = name.strip_prefix("models/").unwrap_or(name);
                    models.push(clean.to_string());
                }
            }
        }

        models.retain(|id| {
            !id.is_empty()
                && id.len() <= 256
                && !id.contains(api_key.trim())
                && (provider != "openrouter" || free_only != Some(true) || id.ends_with(":free"))
        });
        models.truncate(2_000);
        Ok(ValidateKeyResult { ok: true, models })
    }
}
