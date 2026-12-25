//! Saving a generated PDF through the chunked print stage (`target: save`): the bytes go to a
//! new file the person picks, and the open session, recent list, recovery copies, and the
//! original document stay exactly as they were.

use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use ieumoffice_mobile_lib::error::MobileErrorCode;
use ieumoffice_mobile_lib::storage::{MobileFileService, PdfStageTarget};
use std::sync::Arc;
use tauri_plugin_ieum_mobile::fs::{HostFileBridge, MockPickedDoc};

const ORIGINAL_URI: &str = "content://docs/notes.md";
const ORIGINAL_BYTES: &[u8] = b"# Notes\n\nhello\n";

fn sample_pdf() -> Vec<u8> {
    b"%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n".to_vec()
}

fn open_env() -> (tempfile::TempDir, Arc<HostFileBridge>, MobileFileService, String) {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = Arc::new(HostFileBridge::new());
    bridge.set_cache_dir(tmp.path().join("cache"));
    let files = MobileFileService::new(tmp.path().join("data"), bridge.clone()).unwrap();
    bridge.set_next_pick_open(MockPickedDoc {
        uri: ORIGINAL_URI.into(),
        name: "notes.md".into(),
        bytes: ORIGINAL_BYTES.to_vec(),
        writable: true,
        ephemeral: false,
    });
    let session = files.pick_open_file(&["md".into()]).unwrap();
    files.commit_session(&session.session_id);
    (tmp, bridge, files, session.session_id)
}

fn recent_uris(files: &MobileFileService) -> Vec<String> {
    let json = serde_json::to_value(files.list_recent_docs().unwrap()).unwrap();
    json.as_array()
        .unwrap()
        .iter()
        .map(|e| e.to_string())
        .collect()
}

#[test]
fn save_target_writes_pdf_to_picked_file_and_leaves_session_untouched() {
    let (_tmp, bridge, files, session_id) = open_env();
    let recents_before = recent_uris(&files);
    let recovery_before = files.recovery_list().unwrap().len();

    let pdf = sample_pdf();
    let stage_id = files
        .print_stage_begin(&session_id, "notes.md", PdfStageTarget::Save, Some(pdf.len()))
        .unwrap();
    files.print_stage_append(&stage_id, &B64.encode(&pdf)).unwrap();
    let saved = files.print_stage_finish(&stage_id, &session_id).unwrap();
    assert_eq!(saved.as_deref(), Some("notes.pdf"));

    assert_eq!(bridge.read_stored_uri("host://saved/notes.pdf").unwrap(), pdf);
    assert_eq!(bridge.read_stored_uri(ORIGINAL_URI).unwrap(), ORIGINAL_BYTES);
    assert_eq!(recent_uris(&files), recents_before);
    assert_eq!(files.recovery_list().unwrap().len(), recovery_before);

    // The same session is still the active one and can stage again.
    let again = files
        .print_stage_begin(&session_id, "notes.md", PdfStageTarget::Print, None)
        .unwrap();
    files.print_stage_abort(&again);
}

#[test]
fn save_target_refuses_the_open_original_as_destination() {
    let (_tmp, bridge, files, session_id) = open_env();
    bridge.set_next_save_as_uri(ORIGINAL_URI);

    let stage_id = files
        .print_stage_begin(&session_id, "notes.md", PdfStageTarget::Save, None)
        .unwrap();
    files.print_stage_append(&stage_id, &B64.encode(sample_pdf())).unwrap();
    let err = files.print_stage_finish(&stage_id, &session_id).unwrap_err();
    assert_eq!(err.code, MobileErrorCode::InvalidArgument);
    assert_eq!(err.message_key, "mobile.saveAs.sameAsOriginal");
    assert_eq!(bridge.read_stored_uri(ORIGINAL_URI).unwrap(), ORIGINAL_BYTES);
}

#[test]
fn print_and_share_targets_report_no_saved_name() {
    let (_tmp, _bridge, files, session_id) = open_env();
    for target in [PdfStageTarget::Print, PdfStageTarget::Share] {
        let stage_id = files
            .print_stage_begin(&session_id, "notes.md", target, None)
            .unwrap();
        files.print_stage_append(&stage_id, &B64.encode(sample_pdf())).unwrap();
        assert_eq!(files.print_stage_finish(&stage_id, &session_id).unwrap(), None);
    }
}
