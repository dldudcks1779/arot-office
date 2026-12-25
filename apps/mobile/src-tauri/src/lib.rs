pub mod ai;
pub mod commands;
pub mod error;
pub mod hwp;
pub mod scan_ffi;
pub mod search;
pub mod secrets;
pub mod sheets;
pub mod storage;
pub mod voice;

use crate::ai::MobileAiService;
use crate::search::DocSearchService;
use crate::storage::MobileFileService;
use std::sync::Arc;
use tauri::Manager;
use tauri_plugin_ieum_mobile::fs::NativeFileBridge;
use tauri_plugin_ieum_mobile::{resolve_auth_bridge, resolve_file_bridge};

/// Forwards `file://` URLs delivered by platform open events (such as iOS `RunEvent::Opened`)
/// to the native file bridge's incoming queue. Non-file URLs (OAuth callbacks, web links) are
/// ignored. Returns the number of URLs accepted by the bridge.
pub fn handle_opened_urls(bridge: &dyn NativeFileBridge, urls: &[url::Url]) -> usize {
    let mut queued = 0;
    for url in urls {
        if url.scheme() != "file" {
            continue;
        }
        if bridge.enqueue_incoming_url(url.as_str(), false) {
            queued += 1;
        }
    }
    queued
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_ieum_mobile::init_file())
        .plugin(tauri_plugin_ieum_mobile::init_auth())
        .plugin(tauri_plugin_ieum_mobile::init_scan())
        .plugin(tauri_plugin_ieum_mobile::init_voice())
        .plugin(tauri_plugin_ieum_mobile::init_hearing())
        .plugin(tauri_plugin_ieum_mobile::init_sounds())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("ieumoffice-mobile"));
            let file_bridge = resolve_file_bridge(app.handle());
            let auth_bridge = resolve_auth_bridge(app.handle());
            let file_service = Arc::new(
                MobileFileService::new(app_data_dir.clone(), file_bridge)
                    .map_err(|e| std::io::Error::other(e.to_string()))?,
            );
            let ai_service = Arc::new(MobileAiService::new(app_data_dir.clone(), auth_bridge));
            let (voice_data, voice_service) = (app_data_dir.clone(), file_service.clone());
            let search_service = Arc::new(DocSearchService::new(
                app_data_dir,
                file_service.clone(),
            ));
            app.manage(file_service);
            app.manage(ai_service);
            app.manage(search_service);

            // T1 sheets state
            app.manage(crate::sheets::SheetsState::for_app(app.handle())?);

            commands::voice_sounds::tidy(app.handle());

            // Voice notes state
            app.manage(Arc::new(commands::voice_notes::VoiceFiles {
                folders: crate::voice::folders::Folders::new(&voice_data.join("voice")),
                notes: crate::voice::notes::Notes::new(&voice_data, voice_service),
            }));

            // T2 pdf state

            // T3 pdf tools state

            // T4 html state
            app.manage(Arc::new(commands::html::MobileWebState::new(resolve_file_bridge(app.handle()))));

            // T7 AI conversations (shared with MobileFileService: they follow a rename and a delete)
            app.manage(app.state::<Arc<MobileFileService>>().chat_store());

            // T5 readers state (shared with MobileFileService so renames rekey reading positions)
            app.manage(app.state::<Arc<MobileFileService>>().reader_store());

            // T6 home state
            let home_files = app.state::<Arc<MobileFileService>>().inner().clone();
            let home_version = app.package_info().version.to_string();
            let home_service = crate::storage::home::HomeService::new(home_files, home_version)
                .map_err(|e| std::io::Error::other(e.to_string()))?;
            app.manage(Arc::new(home_service));

            // T7 ai state

            // V1 mindmap state
            app.manage(Arc::new(commands::mindmap::MobileMindmapState::new(
                resolve_file_bridge(app.handle()),
            )));

            // V2 scan state
            let scan_file_bridge = resolve_file_bridge(app.handle());
            let scan_app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("ieumoffice-mobile"));
            app.manage(Arc::new(commands::scan::MobileScanState::for_bridge(
                scan_file_bridge.as_ref(),
            )));
            app.manage(Arc::new(commands::scan::ScanDraftStore::new(
                scan_app_data_dir,
                Some(scan_file_bridge.as_ref()),
            )));

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::files::mobile_create_untitled_session,
            commands::files::mobile_clipboard_text,
            commands::files::mobile_pick_open_file,
            commands::files::mobile_open_recent_doc,
            commands::files::mobile_consume_pending_open_intent,
            commands::files::mobile_read_file_bytes,
            commands::files::mobile_text_probe,
            commands::files::mobile_text_read_range,
            commands::files::mobile_hwp_unlock,
            commands::files::mobile_hwp_new_tabs,
            commands::files::mobile_save_file_bytes,
            commands::files::mobile_save_as_file_bytes,
            commands::files::mobile_share_file,
            commands::files::mobile_list_recent_docs,
            commands::files::mobile_remove_recent_doc,
            commands::files::mobile_recovery_write,
            commands::files::mobile_recovery_list,
            commands::files::mobile_recovery_read,
            commands::files::mobile_recovery_discard,
            commands::files::mobile_hwp_backup_list,
            commands::files::mobile_hwp_backup_restore,
            commands::files::mobile_hwp_backup_delete,
            commands::files::mobile_set_openable_formats,
            commands::files::mobile_commit_session,
            commands::files::mobile_discard_session,
            commands::files::mobile_print_stage_begin,
            commands::files::mobile_print_stage_append,
            commands::files::mobile_print_stage_finish,
            commands::files::mobile_print_stage_abort,
            commands::files::mobile_print_session_pdf,
            commands::prefs::mobile_get_app_prefs,
            commands::prefs::mobile_set_app_prefs,
            commands::input_access::mobile_input_access,
            commands::voice::mobile_voice_state,
            commands::voice::mobile_voice_begin,
            commands::voice::mobile_voice_send,
            commands::voice::mobile_voice_recover,
            commands::voice::mobile_voice_meter,
            commands::voice::mobile_voice_open_settings,
            commands::voice_hear::mobile_voice_hear_state,
            commands::voice_hear::mobile_voice_hear,
            commands::voice_hear::mobile_voice_hear_stop,
            commands::voice_hear::mobile_voice_models_remove,
            commands::voice_hear::mobile_voice_heard,
            commands::voice_hear::mobile_voice_heard_drop,
            commands::voice_hear::mobile_voice_heard_adopt,
            commands::voice_notes::mobile_voice_folders,
            commands::voice_notes::mobile_voice_folder_read,
            commands::voice_notes::mobile_voice_folder_write,
            commands::voice_notes::mobile_voice_folder_remove,
            commands::voice_notes::mobile_voice_tidy,
            commands::voice_notes::mobile_voice_note_names,
            commands::voice_notes::mobile_voice_note_open,
            commands::voice_notes::mobile_voice_note_copy,
            commands::voice_notes::mobile_voice_note_exists,
            commands::voice_notes::mobile_voice_note_compare,
            commands::voice_notes::mobile_voice_bytes,
            commands::voice_notes::mobile_voice_size,
            commands::voice_notes::mobile_voice_checksum,
            commands::voice_notes::mobile_voice_build,
            commands::voice_notes::mobile_voice_build_add,
            commands::voice_notes::mobile_voice_build_add_part,
            commands::voice_notes::mobile_voice_build_share,
            commands::voice_notes::mobile_voice_note_pick,
            commands::voice_notes::mobile_voice_note_write,
            commands::voice_notes::mobile_voice_note_finish,
            commands::voice_notes::mobile_voice_note_let_go,
            commands::voice_notes::mobile_voice_note_saved_as,
            commands::voice_sounds::mobile_voice_import,
            commands::voice_sounds::mobile_voice_import_prepare,
            commands::voice_sounds::mobile_voice_import_state,
            commands::voice_sounds::mobile_voice_import_stop,
            commands::voice_sounds::mobile_voice_sound,
            commands::ai::mobile_get_ai_settings,
            commands::ai::mobile_set_ai_settings,
            commands::ai::mobile_ai_validate_key,
            commands::ai::mobile_ai_stream_start,
            commands::ai::mobile_ai_stream_cancel,
            commands::ai::mobile_ai_vault_check,
            commands::ai::mobile_ai_ack_vault_reset_notice,
            commands::ai::mobile_chatgpt_status,
            commands::ai::mobile_chatgpt_sign_in,
            commands::ai::mobile_chatgpt_complete_callback,
            commands::ai::mobile_chatgpt_sign_out,
            // T1 sheets
            commands::sheets::mobile_sheets_request,
            commands::sheets::mobile_sheets_crypto,
            commands::sheets::mobile_sheets_copy_session_to_temp,
            commands::sheets::mobile_sheets_temp_create_dir,
            commands::sheets::mobile_sheets_temp_new_path,
            commands::sheets::mobile_sheets_temp_read_text,
            commands::sheets::mobile_sheets_temp_read_bytes,
            commands::sheets::mobile_sheets_temp_write_text,
            commands::sheets::mobile_sheets_temp_write_bytes,
            commands::sheets::mobile_sheets_temp_delete,
            commands::sheets::mobile_sheets_temp_clear,
            commands::sheets::mobile_sheets_temp_root,
            commands::sheets::mobile_sheets_temp_mkdir,
            commands::sheets::mobile_sheets_temp_rename,
            commands::sheets::mobile_sheets_temp_copy,
            commands::sheets::mobile_sheets_temp_stat,
            commands::sheets::mobile_sheets_temp_read_raw,
            commands::sheets::mobile_sheets_temp_append_text,
            commands::sheets::mobile_sheets_temp_append_bytes,
            commands::sheets::mobile_sheets_temp_sha256,
            commands::sheets::mobile_sheets_save_to_original,
            commands::sheets::mobile_sheets_save_as,
            commands::sheets::mobile_sheets_share_file,
            commands::sheets::mobile_sheets_write_recovery,
            commands::sheets::mobile_sheets_write_copy,

            // T2 pdf

            // T3 pdf tools
            commands::pdf_tools::mobile_pdf_tools_share,
            commands::pdf_tools::mobile_pdf_tools_save_copy,

            // T4 html
            commands::html::mobile_web_save_new_file,

            // T5 readers
            commands::readers::mobile_readers_get_state,
            commands::readers::mobile_readers_set_position,
            commands::readers::mobile_readers_set_settings,

            // T6 home
            commands::home::update::mobile_app_update_check,
            commands::home::update::mobile_app_update_start,
            commands::home::mobile_home_list_folders,
            commands::home::mobile_home_link_folder,
            commands::home::mobile_home_unlink_folder,
            commands::home::mobile_home_count_folder_entries,
            commands::home::mobile_home_list_folder,
            commands::home::mobile_home_open_folder_entry,
            commands::home::mobile_home_device_docs_access,
            commands::home::mobile_home_request_device_docs_access,
            commands::home::mobile_home_list_device_docs,
            commands::home::mobile_home_open_device_doc,
            commands::home::mobile_home_open_favorite,
            commands::home::mobile_home_list_favorites,
            commands::home::mobile_home_set_favorite,
            commands::home::mobile_home_list_groups,
            commands::home::mobile_home_save_group,
            commands::home::mobile_home_delete_group,
            commands::home::mobile_home_move_to_group,
            commands::home::mobile_home_rename,
            commands::home::mobile_home_duplicate,
            commands::home::mobile_home_delete,
            commands::home::mobile_home_share_files,
            commands::home::mobile_home_read_bytes,
            commands::home::mobile_home_recent_meta,
            commands::home::mobile_home_take_incoming,
            commands::home::mobile_home_open_incoming_entry,
            commands::home::mobile_home_storage_usage,
            commands::home::mobile_home_interrupted_saf_write,
            commands::home::mobile_home_clear_storage,
            commands::home::mobile_home_app_info,
            commands::home::mobile_home_keep_screen_on,
            commands::home::mobile_home_open_external_url,
            commands::home::mobile_home_get_thumbnail,

            // T7 ai
            commands::ai::relay::mobile_ai_relay_start,
            commands::ai::relay::mobile_ai_relay_cancel,
            commands::ai::relay::mobile_ai_get_custom_endpoint,
            commands::ai::relay::mobile_ai_set_custom_endpoint,
            commands::ai::relay::mobile_ai_clear_custom_endpoint,
            commands::ai::free_partner::mobile_free_solar_token_present,
            commands::ai::free_partner::mobile_free_solar_token_clear,
            commands::ai::free_partner::mobile_free_solar_pow,
            commands::ai::web::mobile_ai_search_start,
            commands::ai::web::mobile_ai_web_fetch_start,
            commands::ai::web::mobile_ai_web_cancel,
            commands::ai::tools::mobile_ai_get_tool_settings,
            commands::ai::tools::mobile_ai_set_tool_settings,
            commands::ai::tools::mobile_ai_results_size,
            commands::ai::tools::mobile_ai_results_clear,
            commands::ai::tools::mobile_ai_results_put_image,
            commands::ai::tools::mobile_ai_results_read_image,
            commands::ai::report::mobile_ai_report_send,
            commands::ai::chats::mobile_ai_chat_read,
            commands::ai::chats::mobile_ai_chat_write,
            commands::ai::chats::mobile_ai_chats_count,
            commands::ai::chats::mobile_ai_chats_clear,

            // V1 mindmap
            commands::mindmap::mobile_mindmap_save_export,
            commands::mindmap::mobile_mindmap_share_export,

            // V2 scan
            commands::scan::mobile_scan_capability,
            commands::scan::mobile_scan_launch,
            commands::scan::mobile_scan_import_image,
            commands::scan::mobile_scan_read_page,
            commands::scan::mobile_scan_recognize_page,
            commands::scan::mobile_scan_discard_session,
            commands::scan::mobile_scan_save_copy,
            commands::scan::mobile_scan_share,
            commands::scan::mobile_scan_stage_jpeg_output,
            commands::scan::mobile_scan_save_page_copy,
            commands::scan::mobile_scan_share_page,
            commands::scan::mobile_scan_export_pages_zip,
            commands::scan::mobile_scan_draft_list,
            commands::scan::mobile_scan_draft_adopt_session,
            commands::scan::mobile_scan_draft_open,
            commands::scan::mobile_scan_draft_close,
            commands::scan::mobile_scan_draft_create_temp,
            commands::scan::mobile_scan_draft_rename,
            commands::scan::mobile_scan_draft_add_from_session,
            commands::scan::mobile_scan_draft_add_photo,
            commands::scan::mobile_scan_draft_prepare_incoming,
            commands::scan::mobile_scan_draft_ingest_incoming,
            commands::scan::mobile_scan_draft_update_source_settings,
            commands::scan::mobile_scan_draft_update_page_settings,
            commands::scan::mobile_scan_draft_batch_update_pages,
            commands::scan::mobile_scan_draft_reorder_pages,
            commands::scan::mobile_scan_draft_delete_pages,
            commands::scan::mobile_scan_draft_render_page,
            commands::scan::mobile_scan_draft_stage_jpeg_output,
            commands::scan::mobile_scan_draft_read_source,
            commands::scan::mobile_scan_draft_thumbnail,
            commands::scan::mobile_scan_draft_read_ocr,
            commands::scan::mobile_scan_draft_write_ocr,
            commands::scan::mobile_scan_draft_recognize_page,
            commands::scan::mobile_scan_draft_mark_exported,
            commands::scan::mobile_scan_draft_recent_names,
            commands::scan::mobile_scan_draft_record_recent_name,
            commands::scan::mobile_scan_draft_delete,
            commands::scan::mobile_scan_draft_delete_all,
            commands::scan::mobile_scan_draft_storage_usage,
            commands::scan::mobile_scan_book_camera_launch,

            // Multi-document folder search
            commands::search::mobile_doc_search_start,
            commands::search::mobile_doc_search_cancel,
            commands::search::mobile_doc_search_page,
            commands::search::mobile_doc_search_open_doc,
            commands::search::mobile_doc_search_read_pdf,
            commands::search::mobile_doc_search_read_pdf_range,
            commands::search::mobile_doc_search_submit_pdf_pages,
            commands::search::mobile_doc_search_get_presets,
            commands::search::mobile_doc_search_save_presets,
            commands::search::mobile_doc_search_index_stats,
            commands::search::mobile_doc_search_clear_index,
        ])
        .build(tauri::generate_context!())
        .expect("error while building IeumOffice mobile application")
        .run(|app_handle, event| {
            #[cfg(target_os = "ios")]
            if let tauri::RunEvent::Opened { urls } = event {
                let bridge = resolve_file_bridge(app_handle);
                handle_opened_urls(bridge.as_ref(), &urls);
            }
            #[cfg(not(target_os = "ios"))]
            let _ = (app_handle, event);
        });
}
