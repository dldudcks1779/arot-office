//! Solar Free (`upstage-free`): the no-login free AI's install token and proof of work.
//!
//! The webview runs the PC client (`packages/ai-provider/src/free-partner/`) unchanged,
//! but the install token never reaches it: the sealed relay takes the token out of the
//! `POST <base>/v1/installs` answer, keeps it in the `free-partner-token` vault slot and
//! hands the webview the placeholder [`FREE_PARTNER_PLACEHOLDER`] instead. Requests that
//! carry the placeholder in a header get the real token from this store, and only on the
//! free AI's own route.
//!
//! - A token counts only for the base URL it came from (a token of another service
//!   reads as none), like the PC token store.
//! - The proof of work (HTTP 428 on the install request) is solved here, off the
//!   webview, with the same search order as the PC (`free-partner/pow.ts`).

use crate::error::{MobileError, MobileErrorCode, MobileResult};
use crate::secrets::{SealedVault, is_master_key_error};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::Arc;

/// The provider id the webview uses for the free AI.
pub const FREE_PARTNER_PROVIDER: &str = "upstage-free";
/// What the webview sees where the install token goes.
pub const FREE_PARTNER_PLACEHOLDER: &str = "__sealed__:upstage-free";
/// The official host of the free AI service.
pub(crate) const FREE_PARTNER_HOST: &str = "partner.api.upstage.ai";
/// The phone app's path on that host (its own partner id segment, with both slashes). The
/// desktop app has another one; a token of one does not work on the other.
pub(crate) const FREE_PARTNER_PATH_PREFIX: &str = "/ieum-office-mobile/";
/// The model the app sends; the service maps it to its real model.
pub const FREE_PARTNER_MODEL: &str = "solar-free";

pub(crate) const VAULT_SLOT_FREE_PARTNER: &str = "free-partner-token";

const TOKEN_MIN: usize = 8;
const TOKEN_MAX: usize = 2048;
const POW_CHALLENGE_MAX: usize = 1024;
const POW_MAX_BITS: u32 = 32;

/// An install token as the service hands it: printable ASCII without spaces, 8 to 2048
/// bytes (`^[\x21-\x7e]{8,2048}$`, the PC `isFreePartnerToken`).
pub fn is_free_partner_token(value: &str) -> bool {
    (TOKEN_MIN..=TOKEN_MAX).contains(&value.len())
        && value.bytes().all(|b| (0x21..=0x7e).contains(&b))
}

#[derive(Serialize, Deserialize)]
struct StoredFreePartnerToken {
    base_url: String,
    token: String,
}

/// The sealed install token, kept beside the base URL it came from.
#[derive(Clone)]
pub struct FreePartnerTokenStore {
    vault: Arc<SealedVault>,
}

impl FreePartnerTokenStore {
    pub fn new(vault: Arc<SealedVault>) -> Self {
        Self { vault }
    }

    /// The token for `base_url`; `None` when there is none, it belongs to another base
    /// URL or its format is not a token's. Vault errors (e.g. the device key store) are
    /// returned.
    pub fn read(&self, base_url: &str) -> MobileResult<Option<String>> {
        let stored: Option<StoredFreePartnerToken> =
            self.vault.read_sealed(VAULT_SLOT_FREE_PARTNER)?;
        Ok(stored
            .filter(|s| s.base_url == base_url && is_free_partner_token(&s.token))
            .map(|s| s.token))
    }

    /// Whether a token for `base_url` is kept. A device key store failure is returned
    /// (`mobile.vault.keystoreUnavailable` / `mobile.vault.keyError`), never read as "no
    /// token": a passing failure must not make the webview ask for a new install token
    /// and spend the network's daily install allowance. Content that opens but cannot be
    /// decoded reads as "no token".
    pub fn is_present(&self, base_url: &str) -> MobileResult<bool> {
        match self.read(base_url) {
            Ok(found) => Ok(found.is_some()),
            Err(e) if is_master_key_error(&e) => Err(e),
            Err(_) => Ok(false),
        }
    }

    /// Keeps `token` for `base_url`, replacing any earlier token. Errors are returned.
    pub fn write(&self, base_url: &str, token: &str) -> MobileResult<()> {
        if !is_free_partner_token(token) {
            return Err(MobileError::new(
                MobileErrorCode::InvalidArgument,
                "mobile.ai.freePartnerInvalidToken",
            ));
        }
        self.vault.write_sealed(
            VAULT_SLOT_FREE_PARTNER,
            &StoredFreePartnerToken {
                base_url: base_url.to_string(),
                token: token.to_string(),
            },
        )
    }

    /// Forgets the token. Clearing an absent token is fine.
    pub fn clear(&self) -> MobileResult<()> {
        self.vault.delete_sealed(VAULT_SLOT_FREE_PARTNER)
    }
}

/// Leading zero bits of a digest, from the first byte's highest bit (PC `leadingZeroBits`).
pub fn leading_zero_bits(digest: &[u8]) -> u32 {
    let mut bits = 0;
    for byte in digest {
        if *byte == 0 {
            bits += 8;
            continue;
        }
        return bits + byte.leading_zeros();
    }
    bits
}

/// Checks a proof-of-work challenge like the PC `powChallengeOf`: a non-empty challenge of
/// at most 1024 UTF-16 units, 0 to 32 difficulty bits and a finite expiry.
pub fn validate_pow_challenge(
    challenge: &str,
    difficulty_bits: u32,
    expires_at: f64,
) -> MobileResult<()> {
    let units = challenge.encode_utf16().count();
    if units == 0
        || units > POW_CHALLENGE_MAX
        || difficulty_bits > POW_MAX_BITS
        || !expires_at.is_finite()
    {
        return Err(MobileError::new(
            MobileErrorCode::InvalidArgument,
            "mobile.ai.freePowInvalid",
        ));
    }
    Ok(())
}

/// The first decimal solution ("0", "1", …) whose SHA-256 of `<challenge>:<solution>` has
/// at least `difficulty_bits` leading zero bits. Every 65536 tries `now_secs` (Unix
/// seconds) is compared with `expires_at`; past it the search stops with
/// `mobile.ai.freePowExpired`. The same order and check points as the PC `solvePow`.
pub fn solve_pow(
    challenge: &str,
    difficulty_bits: u32,
    expires_at: f64,
    now_secs: impl Fn() -> f64,
) -> MobileResult<String> {
    validate_pow_challenge(challenge, difficulty_bits, expires_at)?;
    let prefix = format!("{challenge}:");
    for n in 0u64.. {
        let solution = n.to_string();
        let mut hasher = Sha256::new();
        hasher.update(prefix.as_bytes());
        hasher.update(solution.as_bytes());
        if leading_zero_bits(&hasher.finalize()) >= difficulty_bits {
            return Ok(solution);
        }
        if n & 0xffff == 0 && now_secs() > expires_at {
            return Err(MobileError::new(
                MobileErrorCode::AuthTimeout,
                "mobile.ai.freePowExpired",
            ));
        }
    }
    unreachable!("the u64 search space is never exhausted")
}

/// The wall clock in Unix seconds, for [`solve_pow`].
pub fn unix_now_secs() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}
