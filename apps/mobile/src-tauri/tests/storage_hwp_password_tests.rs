//! Opening a password-protected HWP/HWPX document and saving it locked again.
//! Samples: `tests/fixtures/hwp-password/` (see the notes in `src/hwp/password_tests.rs`).

use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use ieumoffice_mobile_lib::error::MobileErrorCode;
use ieumoffice_mobile_lib::hwp::{HwpPassword, HwpPasswordKind, hwp_password_kind, unlock_hwp};
use ieumoffice_mobile_lib::storage::{MobileDocFormat, MobileFileService, MobileShareMode};
use std::path::Path;
use std::sync::Arc;
use tauri_plugin_ieum_mobile::fs::{HostFileBridge, MockPickedDoc};

const PASSWORD: &str = "비밀 1234";

fn sample(name: &str) -> Vec<u8> {
    std::fs::read(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/hwp-password")
            .join(name),
    )
    .unwrap()
}

fn open(
    name: &str,
    file: &str,
) -> (
    tempfile::TempDir,
    Arc<HostFileBridge>,
    MobileFileService,
    String,
    String,
) {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = Arc::new(HostFileBridge::new());
    let svc = MobileFileService::new(tmp.path().to_path_buf(), bridge.clone()).unwrap();
    let uri = format!("content://docs/{name}");
    bridge.set_next_pick_open(MockPickedDoc {
        uri: uri.clone(),
        name: name.into(),
        bytes: sample(file),
        writable: true,
        ephemeral: false,
    });
    let ext = name.rsplit('.').next().unwrap().to_string();
    let session = svc.pick_open_file(&[ext]).unwrap();
    (tmp, bridge, svc, session.session_id, uri)
}

fn check_locked(bytes: &[u8], format: MobileDocFormat) {
    assert_eq!(hwp_password_kind(bytes, format), HwpPasswordKind::Protected);
    unlock_hwp(bytes, format, &HwpPassword::new(PASSWORD.into())).expect("opens with the password");
}

#[test]
fn hwpx_opens_with_its_password_and_every_save_is_locked_again() {
    let format = MobileDocFormat::Hwpx;
    let (_tmp, bridge, svc, session_id, uri) = open("plan.hwpx", "memo.app-locked.hwpx");

    let read = svc.read_file_bytes(&session_id).unwrap();
    assert_eq!(read.encrypted, Some(true));

    let wrong = svc.hwp_unlock(&session_id, "wrong".into()).unwrap_err();
    assert_eq!(wrong.code, MobileErrorCode::PasswordProtected);
    assert_eq!(wrong.message_key, "mobile.hwp.wrongPassword");
    assert!(
        !format!("{wrong:?}").contains("wrong\""),
        "the typed text is not echoed"
    );

    let opened = svc.hwp_unlock(&session_id, PASSWORD.into()).unwrap();
    assert_eq!(opened.encrypted, Some(false));
    let plain = B64.decode(&opened.bytes_base64).unwrap();
    assert_eq!(hwp_password_kind(&plain, format), HwpPasswordKind::Plain);

    // no recovery copy of the plain document
    let key = doc_key(&svc);
    svc.recovery_write(&key, format, "plan.hwpx", &opened.bytes_base64)
        .unwrap();
    assert!(
        svc.recovery_read(&key)
            .map(|copy| copy.is_empty())
            .unwrap_or(true)
    );

    // save in place: written locked
    svc.save_file_bytes(&session_id, &opened.bytes_base64, None)
        .unwrap();
    check_locked(&bridge.read_stored_uri(&uri).unwrap(), format);

    // edited share: locked; original share: the file as it is
    svc.share_file(
        &session_id,
        "plan.hwpx",
        MobileShareMode::Edited,
        Some(&opened.bytes_base64),
    )
    .unwrap();
    check_locked(&bridge.last_shared_bytes().unwrap(), format);

    // save as: the new file is locked, and so are the next saves of it
    bridge.set_next_save_as_uri("content://docs/plan-copy.hwpx");
    let copy = svc
        .save_as_file_bytes(
            Some(&session_id),
            "plan-copy.hwpx",
            format,
            &opened.bytes_base64,
            None,
        )
        .unwrap();
    check_locked(
        &bridge
            .read_stored_uri("content://docs/plan-copy.hwpx")
            .unwrap(),
        format,
    );
    svc.save_file_bytes(&copy.session_id, &opened.bytes_base64, None)
        .unwrap();
    check_locked(
        &bridge
            .read_stored_uri("content://docs/plan-copy.hwpx")
            .unwrap(),
        format,
    );
}

#[test]
fn hwp_opens_with_its_password_and_saves_locked() {
    let format = MobileDocFormat::Hwp;
    let (_tmp, bridge, svc, session_id, uri) = open("form.hwp", "nested-form.app-locked.hwp");
    assert_eq!(
        svc.read_file_bytes(&session_id).unwrap().encrypted,
        Some(true)
    );
    // before the password: saving is still refused
    let refused = svc
        .save_file_bytes(
            &session_id,
            &B64.encode(sample("nested-form.app-locked.hwp")),
            None,
        )
        .unwrap_err();
    assert_eq!(refused.code, MobileErrorCode::PasswordProtected);

    let opened = svc.hwp_unlock(&session_id, PASSWORD.into()).unwrap();
    let plain = B64.decode(&opened.bytes_base64).unwrap();
    assert_eq!(hwp_password_kind(&plain, format), HwpPasswordKind::Plain);
    svc.save_file_bytes(&session_id, &opened.bytes_base64, None)
        .unwrap();
    check_locked(&bridge.read_stored_uri(&uri).unwrap(), format);
}

#[test]
fn plain_documents_are_not_unlocked() {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = Arc::new(HostFileBridge::new());
    let svc = MobileFileService::new(tmp.path().to_path_buf(), bridge.clone()).unwrap();
    bridge.set_next_pick_open(MockPickedDoc {
        uri: "content://docs/memo.hwpx".into(),
        name: "memo.hwpx".into(),
        bytes: std::fs::read(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../hwp/tests/fixtures/memo.hwpx"),
        )
        .unwrap(),
        writable: true,
        ephemeral: false,
    });
    let session = svc.pick_open_file(&["hwpx".into()]).unwrap();
    let err = svc
        .hwp_unlock(&session.session_id, PASSWORD.into())
        .unwrap_err();
    assert_eq!(err.message_key, "mobile.hwp.passwordUnsupported");
}

fn doc_key(svc: &MobileFileService) -> String {
    svc.list_recent_docs().unwrap()[0].doc_key.clone()
}
