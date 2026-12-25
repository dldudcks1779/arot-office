//! Tests for Solar Free (`upstage-free`): the proof of work, the sealed install token,
//! the relay's install interception and token swap, and the settings rules.
//!
//! Network tests talk to a loopback server started here, reached only through a route
//! injected with `allow_test_route` (test builds only). No test touches the outside
//! network or a real token.

use crate::ai::MobileAiService;
use crate::ai::free_partner::{
    FREE_PARTNER_PLACEHOLDER, FreePartnerTokenStore, VAULT_SLOT_FREE_PARTNER,
    is_free_partner_token, leading_zero_bits, solve_pow, validate_pow_challenge,
};
use crate::ai::relay::{
    MobileAiRelay, MobileAiRelayEvent, MobileAiRelayEventKind, MobileAiRelayRequest,
};
use crate::ai::settings::{
    MobileAiSettingsPatch, MobileAiSettingsStore, ModelPatch, ProviderKeyPatch,
    StoredFreePartnerConsent,
};
use crate::error::{MobileError, MobileErrorCode};
use crate::secrets::SealedVault;
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use std::sync::{Arc, Mutex};
use tauri_plugin_ieum_mobile::auth::{HostAuthBridge, NativeAuthBridge};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

const TOKEN: &str = "tok_abcdefgh123";
const OPENAI_KEY: &str = "sk-test-openai-0123456789abcdef";

// ── loopback server ──

struct MockServer {
    origin: String,
    requests: Arc<Mutex<Vec<String>>>,
}

/// Answers every request with `status` and `body` and records the raw requests.
async fn spawn_mock(status: u16, body: &str) -> MockServer {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let requests = Arc::new(Mutex::new(Vec::new()));
    let seen = requests.clone();
    let body = body.to_string();
    tokio::spawn(async move {
        loop {
            let Ok((mut sock, _)) = listener.accept().await else {
                break;
            };
            let seen = seen.clone();
            let body = body.clone();
            tokio::spawn(async move {
                let raw = read_request(&mut sock).await;
                seen.lock().unwrap().push(raw);
                let head = format!(
                    "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = sock.write_all(head.as_bytes()).await;
                let _ = sock.write_all(body.as_bytes()).await;
                let _ = sock.shutdown().await;
            });
        }
    });
    MockServer {
        origin: format!("http://{addr}"),
        requests,
    }
}

async fn read_request(sock: &mut tokio::net::TcpStream) -> String {
    let mut buf = Vec::new();
    let mut tmp = [0u8; 4096];
    loop {
        let n = sock.read(&mut tmp).await.unwrap_or(0);
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&tmp[..n]);
        let text = String::from_utf8_lossy(&buf).to_string();
        if let Some((head, body)) = text.split_once("\r\n\r\n") {
            let len = head
                .lines()
                .find_map(|l| {
                    let (k, v) = l.split_once(':')?;
                    k.trim()
                        .eq_ignore_ascii_case("content-length")
                        .then(|| v.trim().parse::<usize>().ok())
                        .flatten()
                })
                .unwrap_or(0);
            if body.len() >= len {
                break;
            }
        }
    }
    String::from_utf8_lossy(&buf).to_string()
}

// ── fixture ──

struct Fixture {
    _tmp: tempfile::TempDir,
    store: Arc<MobileAiSettingsStore>,
    relay: MobileAiRelay,
}

fn fixture() -> Fixture {
    let tmp = tempfile::tempdir().unwrap();
    let auth = Arc::new(HostAuthBridge::default());
    let vault = Arc::new(SealedVault::new(tmp.path().to_path_buf(), auth));
    let store = Arc::new(MobileAiSettingsStore::new(tmp.path().to_path_buf(), vault));
    let relay = MobileAiRelay::new(store.clone());
    Fixture {
        _tmp: tmp,
        store,
        relay,
    }
}

fn request(
    url: &str,
    method: &str,
    headers: &[(&str, &str)],
    body: Option<&str>,
) -> MobileAiRelayRequest {
    MobileAiRelayRequest {
        request_id: "req-free".into(),
        url: url.into(),
        method: method.into(),
        headers: headers
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect(),
        body: body.map(ToString::to_string),
    }
}

async fn run(
    relay: &MobileAiRelay,
    req: MobileAiRelayRequest,
) -> (Result<(), MobileError>, Vec<MobileAiRelayEvent>) {
    let events = Arc::new(Mutex::new(Vec::new()));
    let sink = events.clone();
    let res = relay
        .run(req, move |ev| sink.lock().unwrap().push(ev))
        .await;
    let evs = events.lock().unwrap().clone();
    (res, evs)
}

fn body_of(events: &[MobileAiRelayEvent]) -> String {
    let mut out = Vec::new();
    for ev in events {
        if let MobileAiRelayEventKind::Chunk { data_base64 } = &ev.event {
            out.extend(STANDARD.decode(data_base64).unwrap());
        }
    }
    String::from_utf8(out).unwrap()
}

fn patch(f: &Fixture, p: MobileAiSettingsPatch) -> Result<(), MobileError> {
    f.store.set_settings(p, false).map(|_| ())
}

// ── proof of work ──

#[test]
fn pow_matches_known_answers() {
    let far = 4_000_000_000.0;
    let now = || 1_000.0;
    for (challenge, bits, answer) in [
        ("ieum-office.8.1796480000.abc.def", 8, "114"),
        ("ieum-office.8.1796480000.abc.def", 12, "144"),
        ("test-challenge", 8, "44"),
        ("test-challenge", 12, "1202"),
    ] {
        assert_eq!(solve_pow(challenge, bits, far, now).unwrap(), answer);
    }
    // zero bits: the first try
    assert_eq!(solve_pow("x", 0, far, now).unwrap(), "0");
}

#[test]
fn leading_zero_bits_counts_from_the_first_byte() {
    assert_eq!(leading_zero_bits(&[0x00, 0x00, 0x80]), 16);
    assert_eq!(leading_zero_bits(&[0x00, 0x0f]), 12);
    assert_eq!(leading_zero_bits(&[0x01]), 7);
    assert_eq!(leading_zero_bits(&[0xff]), 0);
    assert_eq!(leading_zero_bits(&[0x00, 0x00]), 16);
}

#[test]
fn pow_stops_once_the_challenge_expired() {
    // 32 bits would take hours; the clock is checked on the first try.
    let err = solve_pow("test-challenge", 32, 100.0, || 200.0).unwrap_err();
    assert_eq!(err.message_key, "mobile.ai.freePowExpired");
    assert_eq!(err.code, MobileErrorCode::AuthTimeout);
}

#[test]
fn pow_refuses_malformed_challenges() {
    for (challenge, bits, expires) in [
        (String::new(), 8, 1.0),
        ("a".repeat(1025), 8, 1.0),
        ("ok".to_string(), 33, 1.0),
        ("ok".to_string(), 8, f64::NAN),
        ("ok".to_string(), 8, f64::INFINITY),
    ] {
        let err = validate_pow_challenge(&challenge, bits, expires).unwrap_err();
        assert_eq!(err.message_key, "mobile.ai.freePowInvalid");
        assert_eq!(err.code, MobileErrorCode::InvalidArgument);
        assert!(solve_pow(&challenge, bits, expires, || 0.0).is_err());
    }
    assert!(validate_pow_challenge(&"a".repeat(1024), 32, 1.0).is_ok());
}

// ── token store ──

#[test]
fn token_format_matches_the_pc_rule() {
    assert!(is_free_partner_token(TOKEN));
    assert!(is_free_partner_token(FREE_PARTNER_PLACEHOLDER));
    assert!(!is_free_partner_token("short"));
    assert!(!is_free_partner_token("has space123"));
    assert!(!is_free_partner_token(&"a".repeat(2049)));
    assert!(is_free_partner_token(&"a".repeat(2048)));
    assert!(!is_free_partner_token("tok_\u{e9}abcdefg"));
}

#[test]
fn token_counts_only_for_its_base_url_and_clears() {
    let f = fixture();
    let tokens = f.store.free_partner_tokens();
    let base = "https://partner.api.upstage.ai/ieum-office-mobile";
    assert!(!tokens.is_present(base).unwrap());
    tokens.write(base, TOKEN).unwrap();
    assert!(tokens.is_present(base).unwrap());
    assert_eq!(tokens.read(base).unwrap().as_deref(), Some(TOKEN));
    assert!(
        !tokens
            .is_present("https://other.example/ieum-office-mobile")
            .unwrap()
    );
    assert!(tokens.write(base, "bad").is_err());
    tokens.clear().unwrap();
    tokens.clear().unwrap();
    assert!(!tokens.is_present(base).unwrap());
}

/// A bridge whose master key can fail like a locked device key store.
struct FlakyBridge {
    down: Mutex<bool>,
}

impl NativeAuthBridge for FlakyBridge {
    fn get_or_create_master_key(&self) -> Result<[u8; 32], String> {
        if *self.down.lock().unwrap() {
            Err("KEYSTORE_UNAVAILABLE: device locked".to_string())
        } else {
            Ok([7u8; 32])
        }
    }
    fn launch_auth_browser(&self, _auth_url: &str, _callback_scheme: &str) -> Result<(), String> {
        Ok(())
    }
}

#[tokio::test]
async fn key_store_failure_is_an_error_not_a_missing_token() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = Arc::new(FlakyBridge {
        down: Mutex::new(false),
    });
    let vault = Arc::new(SealedVault::new(tmp.path().to_path_buf(), bridge.clone()));
    let tokens = FreePartnerTokenStore::new(vault.clone());
    let store = Arc::new(MobileAiSettingsStore::new(tmp.path().to_path_buf(), vault));
    let relay = MobileAiRelay::new(store);
    let server = spawn_mock(200, "{}").await;
    relay.allow_test_route("upstage-free", &server.origin);
    let base = format!("{}/ieum-office-mobile", server.origin);
    tokens.write(&base, TOKEN).unwrap();

    *bridge.down.lock().unwrap() = true;
    let err = tokens.is_present(&base).unwrap_err();
    assert_eq!(err.message_key, "mobile.vault.keystoreUnavailable");
    let (res, events) = run(
        &relay,
        request(
            &format!("{base}/v1/chat/completions"),
            "POST",
            &[("Authorization", "Bearer __sealed__:upstage-free")],
            Some("{}"),
        ),
    )
    .await;
    assert_eq!(
        res.unwrap_err().message_key,
        "mobile.vault.keystoreUnavailable"
    );
    assert!(events.is_empty());
    assert!(server.requests.lock().unwrap().is_empty());

    // nothing was deleted
    *bridge.down.lock().unwrap() = false;
    assert!(tokens.is_present(&base).unwrap());
}

#[test]
fn vault_check_covers_the_token_slot() {
    let tmp = tempfile::tempdir().unwrap();
    let service = MobileAiService::new(
        tmp.path().to_path_buf(),
        Arc::new(HostAuthBridge::default()),
    );
    let slot = tmp
        .path()
        .join("secrets")
        .join(format!("{VAULT_SLOT_FREE_PARTNER}.sealed"));
    std::fs::create_dir_all(slot.parent().unwrap()).unwrap();
    std::fs::write(&slot, b"ISV1-broken").unwrap();
    let check = service.vault_check();
    assert!(check.reset_notice_pending);
    assert!(!slot.exists());
}

// ── relay: install interception ──

#[tokio::test]
async fn install_answer_is_sealed_and_the_webview_gets_the_placeholder() {
    let f = fixture();
    let server = spawn_mock(200, &format!(r#"{{"token":"{TOKEN}","daily_limit":100}}"#)).await;
    f.relay.allow_test_route("upstage-free", &server.origin);
    let base = format!("{}/ieum-office-mobile", server.origin);
    let (res, events) = run(
        &f.relay,
        request(
            &format!("{base}/v1/installs"),
            "POST",
            &[("Content-Type", "application/json")],
            Some("{}"),
        ),
    )
    .await;
    res.unwrap();

    assert_eq!(
        f.store
            .free_partner_tokens()
            .read(&base)
            .unwrap()
            .as_deref(),
        Some(TOKEN)
    );
    let body = body_of(&events);
    let value: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(value["token"], FREE_PARTNER_PLACEHOLDER);
    assert_eq!(value["daily_limit"], 100);
    assert!(body.contains(r#""token":"__sealed__:upstage-free""#));
    let all = serde_json::to_string(&events).unwrap();
    assert!(!all.contains(TOKEN), "the token reached the webview: {all}");
    let MobileAiRelayEventKind::Head { status, headers } = &events[0].event else {
        panic!("head first");
    };
    assert_eq!(*status, 200);
    assert!(!headers.iter().any(|(k, _)| k == "content-length"));
    assert!(matches!(
        events.last().map(|e| &e.event),
        Some(MobileAiRelayEventKind::End)
    ));
}

#[tokio::test]
async fn install_challenge_streams_through_unchanged() {
    let f = fixture();
    let challenge = r#"{"error":{"code":"pow_required"},"challenge":{"challenge":"c","difficulty_bits":8,"expires_at":1}}"#;
    let server = spawn_mock(428, challenge).await;
    f.relay.allow_test_route("upstage-free", &server.origin);
    let base = format!("{}/ieum-office-mobile", server.origin);
    let (res, events) = run(
        &f.relay,
        request(&format!("{base}/v1/installs"), "POST", &[], Some("{}")),
    )
    .await;
    res.unwrap();
    assert!(matches!(
        &events[0].event,
        MobileAiRelayEventKind::Head { status: 428, .. }
    ));
    assert_eq!(body_of(&events), challenge);
    assert!(f.store.free_partner_tokens().read(&base).unwrap().is_none());
}

#[tokio::test]
async fn install_answer_without_a_valid_token_stores_nothing() {
    for answer in [
        r#"{"token":"bad"}"#,
        r#"{"daily_limit":100}"#,
        "not json",
        r#"["x"]"#,
    ] {
        let f = fixture();
        let server = spawn_mock(200, answer).await;
        f.relay.allow_test_route("upstage-free", &server.origin);
        let base = format!("{}/ieum-office-mobile", server.origin);
        let (res, events) = run(
            &f.relay,
            request(&format!("{base}/v1/installs"), "POST", &[], Some("{}")),
        )
        .await;
        res.unwrap();
        assert_eq!(body_of(&events), "{}", "answer {answer}");
        assert!(!f.store.free_partner_tokens().is_present(&base).unwrap());
    }
}

#[tokio::test]
async fn oversized_install_answer_reads_as_unavailable() {
    let f = fixture();
    let filler = "x".repeat(70 * 1024);
    let server = spawn_mock(200, &format!(r#"{{"token":"{TOKEN}","pad":"{filler}"}}"#)).await;
    f.relay.allow_test_route("upstage-free", &server.origin);
    let base = format!("{}/ieum-office-mobile", server.origin);
    let (res, events) = run(
        &f.relay,
        request(&format!("{base}/v1/installs"), "POST", &[], Some("{}")),
    )
    .await;
    res.unwrap();
    assert_eq!(body_of(&events), "{}");
    assert!(!f.store.free_partner_tokens().is_present(&base).unwrap());
}

// ── relay: the token on chat requests ──

#[tokio::test]
async fn placeholder_is_swapped_for_the_sealed_token() {
    let f = fixture();
    let server = spawn_mock(200, &format!(r#"{{"echo":"{TOKEN}"}}"#)).await;
    f.relay.allow_test_route("upstage-free", &server.origin);
    let base = format!("{}/ieum-office-mobile", server.origin);
    f.store.free_partner_tokens().write(&base, TOKEN).unwrap();
    let (res, events) = run(
        &f.relay,
        request(
            &format!("{base}/v1/chat/completions"),
            "POST",
            &[
                ("Authorization", "Bearer __sealed__:upstage-free"),
                ("X-Data-Collection", "allow"),
            ],
            Some(r#"{"model":"solar-free"}"#),
        ),
    )
    .await;
    res.unwrap();
    let seen = server
        .requests
        .lock()
        .unwrap()
        .join("\n")
        .to_ascii_lowercase();
    assert!(seen.contains(&format!(
        "authorization: bearer {}",
        TOKEN.to_ascii_lowercase()
    )));
    assert!(seen.contains("x-data-collection: allow"));
    assert!(!seen.contains("__sealed__"));
    // an echoed token is masked like a key
    assert!(body_of(&events).contains("[redacted]"));
    assert!(!serde_json::to_string(&events).unwrap().contains(TOKEN));
}

#[tokio::test]
async fn missing_token_or_another_base_url_is_not_configured() {
    let f = fixture();
    let server = spawn_mock(200, "{}").await;
    f.relay.allow_test_route("upstage-free", &server.origin);
    let base = format!("{}/ieum-office-mobile", server.origin);
    let chat = request(
        &format!("{base}/v1/chat/completions"),
        "POST",
        &[("Authorization", "Bearer __sealed__:upstage-free")],
        Some("{}"),
    );

    let (res, events) = run(&f.relay, chat.clone()).await;
    let err = res.unwrap_err();
    assert_eq!(err.message_key, "mobile.ai.freePartnerNoToken");
    assert_eq!(err.code, MobileErrorCode::AuthNotConfigured);
    assert!(events.is_empty());

    // a token of another service is never sent here
    f.store
        .free_partner_tokens()
        .write(&format!("{}/other-partner", server.origin), TOKEN)
        .unwrap();
    let (res, _) = run(&f.relay, chat).await;
    assert_eq!(res.unwrap_err().message_key, "mobile.ai.freePartnerNoToken");
    assert!(server.requests.lock().unwrap().is_empty());
}

#[tokio::test]
async fn token_placeholder_is_refused_in_the_query_and_on_other_hosts() {
    let f = fixture();
    let server = spawn_mock(200, "{}").await;
    f.relay.allow_test_route("upstage-free", &server.origin);
    let base = format!("{}/ieum-office-mobile", server.origin);
    f.store.free_partner_tokens().write(&base, TOKEN).unwrap();
    let err = f
        .relay
        .plan(&request(
            &format!("{base}/v1/quota?t=__sealed__:upstage-free"),
            "GET",
            &[],
            None,
        ))
        .unwrap_err();
    assert_eq!(err.message_key, "mobile.ai.relayPlaceholderPosition");

    let err = f
        .relay
        .plan(&request(
            "https://api.openai.com/v1/chat/completions",
            "POST",
            &[("Authorization", "Bearer __sealed__:upstage-free")],
            Some("{}"),
        ))
        .unwrap_err();
    assert_eq!(err.message_key, "mobile.ai.relayProviderHostMismatch");
}

#[tokio::test]
async fn data_collection_header_goes_to_solar_free_only() {
    let f = fixture();
    f.store
        .set_settings(
            MobileAiSettingsPatch {
                provider_key_patch: Some(ProviderKeyPatch {
                    provider: "openai".into(),
                    api_key: Some(OPENAI_KEY.into()),
                    free_only: None,
                }),
                ..Default::default()
            },
            false,
        )
        .unwrap();
    let planned = f
        .relay
        .plan(&request(
            "https://api.openai.com/v1/chat/completions",
            "POST",
            &[
                ("Authorization", "Bearer __sealed__:openai"),
                ("X-Data-Collection", "allow"),
            ],
            Some("{}"),
        ))
        .unwrap();
    assert!(
        !planned
            .headers
            .iter()
            .any(|(k, _)| k == "x-data-collection")
    );

    f.store
        .free_partner_tokens()
        .write("https://partner.api.upstage.ai/ieum-office-mobile", TOKEN)
        .unwrap();
    let planned = f
        .relay
        .plan(&request(
            "https://partner.api.upstage.ai/ieum-office-mobile/v1/chat/completions",
            "POST",
            &[
                ("Authorization", "Bearer __sealed__:upstage-free"),
                ("X-Data-Collection", "allow"),
            ],
            Some("{}"),
        ))
        .unwrap();
    assert_eq!(planned.provider.as_deref(), Some("upstage-free"));
    assert!(
        planned
            .headers
            .iter()
            .any(|(k, v)| k == "x-data-collection" && v == "allow")
    );
    assert!(planned.headers.iter().any(|(k, v)| {
        k == "authorization" && v == format!("Bearer {TOKEN}").as_str() && v.is_sensitive()
    }));
}

#[test]
fn solar_free_host_route_is_this_apps_path_only() {
    let f = fixture();
    let ok = f
        .relay
        .plan(&request(
            "https://partner.api.upstage.ai/ieum-office-mobile/v1/chat/completions",
            "POST",
            &[],
            Some("{}"),
        ))
        .unwrap();
    assert!(ok.provider.is_none());
    for (url, key) in [
        (
            "https://partner.api.upstage.ai/other/v1/chat/completions",
            "mobile.ai.relayHostNotAllowed",
        ),
        // the desktop app's address
        (
            "https://partner.api.upstage.ai/ieum-office/v1/chat/completions",
            "mobile.ai.relayHostNotAllowed",
        ),
        (
            "https://partner.api.upstage.ai/ieum-office-mobilex/v1/chat/completions",
            "mobile.ai.relayHostNotAllowed",
        ),
        (
            "http://partner.api.upstage.ai/ieum-office-mobile/v1/installs",
            "mobile.ai.httpsOnly",
        ),
    ] {
        let err = f
            .relay
            .plan(&request(url, "POST", &[], Some("{}")))
            .unwrap_err();
        assert_eq!(err.message_key, key, "{url}");
    }
}

// ── settings ──

fn consent() -> StoredFreePartnerConsent {
    StoredFreePartnerConsent {
        personal: true,
        use_: true,
        at: Some("2026-12-17T00:00:00.000Z".into()),
        version: Some("2026-12-01".into()),
        agreed_at: Some("2026-12-17T00:00:00.000Z".into()),
        withdrawn_at: None,
        withdrawal_pending: Some(false),
    }
}

#[test]
fn settings_snapshot_carries_solar_free_state() {
    let f = fixture();
    let snap = f.store.get_snapshot(false).unwrap();
    assert!(!snap.free_partner_on);
    assert!(snap.free_partner_data_consent.is_none());
    let json = serde_json::to_value(&snap).unwrap();
    assert_eq!(json["freePartnerOn"], false);
    assert!(json.get("freePartnerDataConsent").is_none());

    patch(
        &f,
        MobileAiSettingsPatch {
            free_partner_on: Some(true),
            free_partner_data_consent: Some(consent()),
            ..Default::default()
        },
    )
    .unwrap();
    let snap = f.store.get_snapshot(false).unwrap();
    assert!(snap.free_partner_on);
    let json = serde_json::to_value(&snap).unwrap();
    assert_eq!(json["freePartnerOn"], true);
    let c = &json["freePartnerDataConsent"];
    assert_eq!(c["personal"], true);
    assert_eq!(c["use"], true);
    assert_eq!(c["agreedAt"], "2026-12-17T00:00:00.000Z");
    assert_eq!(c["withdrawalPending"], false);
    assert!(c.get("withdrawnAt").is_none());
    // Solar Free has no key and is never a configured key provider.
    assert!(!snap.configured_providers.contains_key("upstage-free"));
}

#[test]
fn consent_reads_missing_fields_as_false_and_refuses_long_text() {
    let parsed: StoredFreePartnerConsent = serde_json::from_str(r#"{"use":true}"#).unwrap();
    assert!(parsed.use_);
    assert!(!parsed.personal);
    assert!(parsed.at.is_none() && parsed.withdrawal_pending.is_none());

    let f = fixture();
    let mut long = consent();
    long.version = Some("v".repeat(65));
    let err = patch(
        &f,
        MobileAiSettingsPatch {
            free_partner_data_consent: Some(long),
            ..Default::default()
        },
    )
    .unwrap_err();
    assert_eq!(err.message_key, "mobile.ai.freePartnerConsentInvalid");
    assert_eq!(err.code, MobileErrorCode::InvalidArgument);
    assert!(
        f.store
            .get_snapshot(false)
            .unwrap()
            .free_partner_data_consent
            .is_none()
    );
}

#[test]
fn selecting_solar_free_needs_it_on_and_turning_it_off_unselects_it() {
    let f = fixture();
    let err = patch(
        &f,
        MobileAiSettingsPatch {
            selected_provider: Some("upstage-free".into()),
            ..Default::default()
        },
    )
    .unwrap_err();
    assert_eq!(err.message_key, "mobile.ai.freePartnerOff");
    assert_eq!(err.code, MobileErrorCode::InvalidArgument);

    // on and selected in one patch
    patch(
        &f,
        MobileAiSettingsPatch {
            free_partner_on: Some(true),
            selected_provider: Some("upstage-free".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(
        f.store.get_snapshot(false).unwrap().selected_provider,
        "upstage-free"
    );

    // off while selected: back to auto in the same save
    patch(
        &f,
        MobileAiSettingsPatch {
            free_partner_on: Some(false),
            ..Default::default()
        },
    )
    .unwrap();
    let snap = f.store.get_snapshot(false).unwrap();
    assert!(!snap.free_partner_on);
    assert_eq!(snap.selected_provider, "auto");

    // off and selected in one patch is refused
    let err = patch(
        &f,
        MobileAiSettingsPatch {
            free_partner_on: Some(false),
            selected_provider: Some("upstage-free".into()),
            ..Default::default()
        },
    )
    .unwrap_err();
    assert_eq!(err.message_key, "mobile.ai.freePartnerOff");

    // turning it off keeps another selection
    patch(
        &f,
        MobileAiSettingsPatch {
            free_partner_on: Some(true),
            selected_provider: Some("openai".into()),
            ..Default::default()
        },
    )
    .unwrap();
    patch(
        &f,
        MobileAiSettingsPatch {
            free_partner_on: Some(false),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(
        f.store.get_snapshot(false).unwrap().selected_provider,
        "openai"
    );
}

#[tokio::test]
async fn solar_free_has_no_api_key_paths() {
    let f = fixture();
    let err = patch(
        &f,
        MobileAiSettingsPatch {
            provider_key_patch: Some(ProviderKeyPatch {
                provider: "upstage-free".into(),
                api_key: Some("anything-123".into()),
                free_only: None,
            }),
            ..Default::default()
        },
    )
    .unwrap_err();
    assert_eq!(err.message_key, "mobile.ai.unsupportedProvider");

    let err = f
        .store
        .validate_key("upstage-free", "anything-123", None, None)
        .await
        .unwrap_err();
    assert_eq!(err.message_key, "mobile.ai.unsupportedProvider");

    // a model patch is harmless and the provider still stays out of the key list
    patch(
        &f,
        MobileAiSettingsPatch {
            model_patch: Some(ModelPatch {
                provider: "upstage-free".into(),
                model: "solar-free".into(),
            }),
            ..Default::default()
        },
    )
    .unwrap();
    let snap = f.store.get_snapshot(false).unwrap();
    assert!(!snap.configured_providers.contains_key("upstage-free"));
    assert!(f.store.get_api_key("upstage-free").unwrap().is_none());
}

#[test]
fn old_settings_file_without_solar_free_fields_still_loads() {
    let tmp = tempfile::tempdir().unwrap();
    std::fs::write(
        tmp.path().join("ai-settings.json"),
        r#"{
  "selected_provider": "openai",
  "model_by_provider": {"openai": "gpt-x"},
  "providers": {},
  "subscription_notice_version": 2
}"#,
    )
    .unwrap();
    let vault = Arc::new(SealedVault::new(
        tmp.path().to_path_buf(),
        Arc::new(HostAuthBridge::default()),
    ));
    let store = MobileAiSettingsStore::new(tmp.path().to_path_buf(), vault);
    let snap = store.get_snapshot(false).unwrap();
    assert_eq!(snap.selected_provider, "openai");
    assert_eq!(snap.subscription_notice_version, 2);
    assert!(!snap.free_partner_on);
    assert!(snap.free_partner_data_consent.is_none());
}
