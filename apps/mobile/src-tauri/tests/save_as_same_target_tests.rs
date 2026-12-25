//! Tests for guarding Save As against overwriting the currently open original file
//! (used by V7 PDF permanent redaction to enforce Q1: original file stays untouched).

use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use ieumoffice_mobile_lib::error::MobileErrorCode;
use ieumoffice_mobile_lib::storage::{MobileDocFormat, MobileFileService};
use std::sync::Arc;
use tauri_plugin_ieum_mobile::fs::{HostFileBridge, MockPickedDoc};

fn make_env() -> (tempfile::TempDir, Arc<HostFileBridge>, MobileFileService) {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = Arc::new(HostFileBridge::new());
    let files = MobileFileService::new(tmp.path().join("data"), bridge.clone()).unwrap();
    (tmp, bridge, files)
}

#[test]
fn save_as_forbid_same_target_rejects_same_uri_and_preserves_original_bytes() {
    let (_tmp, bridge, files) = make_env();
    let original_bytes = b"%PDF-1.7\nORIGINAL SECRET CONTENT\n";
    let redacted_bytes = b"%PDF-1.7\nREDACTED CONTENT\n";
    let original_uri = "content://docs/contract.pdf";

    bridge.set_next_pick_open(MockPickedDoc {
        uri: original_uri.into(),
        name: "contract.pdf".into(),
        bytes: original_bytes.to_vec(),
        writable: true,
        ephemeral: false,
    });
    let session = files.pick_open_file(&["pdf".into()]).unwrap();
    files.commit_session(&session.session_id);

    // User picks the exact same original file in the OS Save As dialog.
    bridge.set_next_save_as_uri(original_uri);
    let err = files
        .save_as_file_bytes_with_guard(
            Some(&session.session_id),
            "contract-redacted.pdf",
            MobileDocFormat::Pdf,
            &B64.encode(redacted_bytes),
            None,
            true,
        )
        .unwrap_err();

    assert_eq!(err.code, MobileErrorCode::InvalidArgument);
    assert_eq!(err.message_key, "mobile.saveAs.sameAsOriginal");

    // Original file on disk must NOT have been overwritten.
    assert_eq!(
        bridge.read_stored_uri(original_uri).unwrap(),
        original_bytes,
        "original bytes must remain untouched when Save As target equals original",
    );
}

#[test]
fn save_as_forbid_same_target_allows_different_uri_and_preserves_original() {
    let (_tmp, bridge, files) = make_env();
    let original_bytes = b"%PDF-1.7\nORIGINAL SECRET CONTENT\n";
    let redacted_bytes = b"%PDF-1.7\nREDACTED CONTENT\n";
    let original_uri = "content://docs/contract.pdf";
    let copy_uri = "content://docs/contract-redacted.pdf";

    bridge.set_next_pick_open(MockPickedDoc {
        uri: original_uri.into(),
        name: "contract.pdf".into(),
        bytes: original_bytes.to_vec(),
        writable: true,
        ephemeral: false,
    });
    let session = files.pick_open_file(&["pdf".into()]).unwrap();
    files.commit_session(&session.session_id);

    bridge.set_next_save_as_uri(copy_uri);
    let next = files
        .save_as_file_bytes_with_guard(
            Some(&session.session_id),
            "contract-redacted.pdf",
            MobileDocFormat::Pdf,
            &B64.encode(redacted_bytes),
            None,
            true,
        )
        .unwrap();

    assert_eq!(next.name, "contract-redacted.pdf");
    assert_ne!(next.doc_key, session.doc_key);
    assert_eq!(
        bridge.read_stored_uri(original_uri).unwrap(),
        original_bytes,
    );
    assert_eq!(bridge.read_stored_uri(copy_uri).unwrap(), redacted_bytes);
}

#[test]
fn save_as_forbid_same_target_rejects_canonical_same_local_file_path() {
    let (tmp, bridge, files) = make_env();
    let dir = tmp.path().join("docs");
    std::fs::create_dir_all(&dir).unwrap();
    let real_path = dir.join("contract.pdf");
    let original_bytes = b"%PDF-1.7\nORIGINAL\n";
    let redacted_bytes = b"%PDF-1.7\nREDACTED\n";
    std::fs::write(&real_path, original_bytes).unwrap();

    let canonical_uri = real_path.to_string_lossy().into_owned();
    let alias_uri = dir
        .join(".")
        .join("contract.pdf")
        .to_string_lossy()
        .into_owned();

    bridge.set_next_pick_open(MockPickedDoc {
        uri: canonical_uri.clone(),
        name: "contract.pdf".into(),
        bytes: original_bytes.to_vec(),
        writable: true,
        ephemeral: false,
    });
    let session = files.pick_open_file(&["pdf".into()]).unwrap();
    files.commit_session(&session.session_id);

    bridge.set_next_save_as_uri(&alias_uri);
    let err = files
        .save_as_file_bytes_with_guard(
            Some(&session.session_id),
            "contract-redacted.pdf",
            MobileDocFormat::Pdf,
            &B64.encode(redacted_bytes),
            None,
            true,
        )
        .unwrap_err();

    assert_eq!(err.code, MobileErrorCode::InvalidArgument);
    assert_eq!(err.message_key, "mobile.saveAs.sameAsOriginal");
    assert_eq!(
        bridge.read_stored_uri(&canonical_uri).unwrap(),
        original_bytes,
    );
}

#[test]
fn save_as_without_guard_still_allows_same_uri() {
    let (_tmp, bridge, files) = make_env();
    let original_bytes = b"%PDF-1.7\nORIGINAL\n";
    let updated_bytes = b"%PDF-1.7\nUPDATED\n";
    let uri = "content://docs/plain.pdf";

    bridge.set_next_pick_open(MockPickedDoc {
        uri: uri.into(),
        name: "plain.pdf".into(),
        bytes: original_bytes.to_vec(),
        writable: true,
        ephemeral: false,
    });
    let session = files.pick_open_file(&["pdf".into()]).unwrap();
    files.commit_session(&session.session_id);

    bridge.set_next_save_as_uri(uri);
    let next = files
        .save_as_file_bytes(
            Some(&session.session_id),
            "plain.pdf",
            MobileDocFormat::Pdf,
            &B64.encode(updated_bytes),
            None,
        )
        .unwrap();

    assert_eq!(next.doc_key, session.doc_key);
    assert_eq!(bridge.read_stored_uri(uri).unwrap(), updated_bytes);
}
