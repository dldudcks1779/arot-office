//! Commands for Solar Free (`upstage-free`), the no-login free AI.
//!
//! The install token stays in Rust (`crate::ai::free_partner`): the webview only learns
//! whether one is kept, can forget it, and asks Rust to solve the install request's
//! proof of work. Token requests and chats go through the sealed relay.

use super::AiOkResult;
use crate::ai::{MobileAiService, solve_pow, unix_now_secs, validate_pow_challenge};
use crate::error::{MobileError, MobileErrorCode, MobileResult};
use std::sync::Arc;
use tauri::State;

/// Whether an install token for `baseUrl` is kept. A token of another base URL reads
/// as `false`; a device key store failure rejects with its vault error.
#[tauri::command]
pub fn mobile_free_solar_token_present(
    state: State<'_, Arc<MobileAiService>>,
    base_url: String,
) -> MobileResult<bool> {
    state.settings.free_partner_tokens().is_present(&base_url)
}

/// Forgets the install token (fine when there is none).
#[tauri::command]
pub fn mobile_free_solar_token_clear(
    state: State<'_, Arc<MobileAiService>>,
) -> MobileResult<AiOkResult> {
    state.settings.free_partner_tokens().clear()?;
    Ok(AiOkResult { ok: true })
}

/// Solves the install request's proof of work off the webview and the IPC thread:
/// the first decimal solution, or `mobile.ai.freePowExpired` past `expiresAt`.
#[tauri::command]
pub async fn mobile_free_solar_pow(
    challenge: String,
    difficulty_bits: u32,
    expires_at: f64,
) -> MobileResult<String> {
    validate_pow_challenge(&challenge, difficulty_bits, expires_at)?;
    tauri::async_runtime::spawn_blocking(move || {
        solve_pow(&challenge, difficulty_bits, expires_at, unix_now_secs)
    })
    .await
    .map_err(|_| MobileError::new(MobileErrorCode::InternalError, "mobile.ai.freePowFailed"))?
}
