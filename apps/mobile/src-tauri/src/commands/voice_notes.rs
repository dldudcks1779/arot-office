//! The files of voice notes for the web side: see `crate::voice`.

use crate::error::{MobileError, MobileErrorCode, MobileResult};
use crate::storage::MobileDocSession;
use crate::voice::folders::{Folder, Folders, Remove};
use crate::voice::notes::{Behind, Compared, NoteCopy, Notes};
use std::collections::HashMap;
use std::sync::Arc;
use tauri::State;

pub struct VoiceFiles {
    pub folders: Folders,
    pub notes: Notes,
}

type Files<'a> = State<'a, Arc<VoiceFiles>>;

async fn with<T: Send + 'static>(
    files: Files<'_>,
    work: impl FnOnce(&VoiceFiles) -> MobileResult<T> + Send + 'static,
) -> MobileResult<T> {
    let files = files.inner().clone();
    tauri::async_runtime::spawn_blocking(move || work(&files))
        .await
        .map_err(|e| {
            let key = "mobile.internalError";
            MobileError::with_detail(MobileErrorCode::InternalError, key, e.to_string())
        })?
}

#[tauri::command]
pub async fn mobile_voice_folders(files: Files<'_>) -> MobileResult<Vec<Folder>> {
    with(files, |f| f.folders.list()).await
}

#[tauri::command]
pub async fn mobile_voice_folder_read(
    files: Files<'_>,
    name: String,
    file: String,
) -> MobileResult<Option<String>> {
    with(files, move |f| f.folders.read(&name, &file)).await
}

#[tauri::command]
pub async fn mobile_voice_folder_write(
    files: Files<'_>,
    name: String,
    file: String,
    text: String,
) -> MobileResult<()> {
    with(files, move |f| f.folders.write(&name, &file, &text)).await
}

#[tauri::command]
pub async fn mobile_voice_folder_remove(
    files: Files<'_>,
    name: String,
    what: Remove,
) -> MobileResult<()> {
    with(files, move |f| f.folders.remove(&name, what)).await
}

/// Once, when the app starts: goes on with deletions that were cut short. `keep` names the copies that
/// somebody still reads, like the engine on Android, which outlives the app.
#[tauri::command]
pub async fn mobile_voice_tidy(files: Files<'_>, keep: Vec<String>) -> MobileResult<()> {
    with(files, move |f| {
        f.folders.tidy();
        f.notes.forget(&keep);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn mobile_voice_note_names(files: Files<'_>) -> MobileResult<HashMap<String, String>> {
    with(files, |f| Ok(f.notes.names())).await
}

#[tauri::command]
pub async fn mobile_voice_note_open(
    files: Files<'_>,
    session_id: String,
) -> MobileResult<NoteCopy> {
    with(files, move |f| f.notes.open(&session_id)).await
}

#[tauri::command]
pub async fn mobile_voice_note_copy(files: Files<'_>, key: String) -> MobileResult<NoteCopy> {
    with(files, move |f| f.notes.copy(&key)).await
}

#[tauri::command]
pub async fn mobile_voice_note_exists(files: Files<'_>, key: String) -> MobileResult<bool> {
    with(files, move |f| Ok(f.notes.exists(&key))).await
}

#[tauri::command]
pub async fn mobile_voice_note_compare(
    files: Files<'_>,
    key: String,
    file: String,
) -> MobileResult<Compared> {
    with(files, move |f| f.notes.compare(&key, &file)).await
}

#[tauri::command]
pub async fn mobile_voice_bytes(
    files: Files<'_>,
    file: String,
    at: u64,
    length: u64,
) -> MobileResult<String> {
    with(files, move |f| f.notes.bytes(&file, at, length)).await
}

#[tauri::command]
pub async fn mobile_voice_size(files: Files<'_>, file: String) -> MobileResult<u64> {
    with(files, move |f| f.notes.size(&file)).await
}

#[tauri::command]
pub async fn mobile_voice_checksum(
    files: Files<'_>,
    file: String,
    at: u64,
    length: u64,
) -> MobileResult<u32> {
    with(files, move |f| f.notes.checksum(&file, at, length)).await
}

#[tauri::command]
pub async fn mobile_voice_build(files: Files<'_>) -> MobileResult<String> {
    with(files, |f| f.notes.build()).await
}

#[tauri::command]
pub async fn mobile_voice_build_add(
    files: Files<'_>,
    build: String,
    bytes_base64: String,
) -> MobileResult<()> {
    with(files, move |f| f.notes.add(&build, &bytes_base64)).await
}

#[tauri::command]
pub async fn mobile_voice_build_add_part(
    files: Files<'_>,
    build: String,
    file: String,
    at: u64,
    length: u64,
) -> MobileResult<u32> {
    with(files, move |f| f.notes.add_part(&build, &file, at, length)).await
}

#[tauri::command]
pub async fn mobile_voice_note_pick(
    files: Files<'_>,
    name: String,
) -> MobileResult<Option<NoteCopy>> {
    with(files, move |f| f.notes.pick(&name)).await
}

#[tauri::command]
pub async fn mobile_voice_note_write(
    files: Files<'_>,
    key: String,
    build: String,
) -> MobileResult<NoteCopy> {
    with(files, move |f| f.notes.write(&key, &build)).await
}

/// Once, when the app starts: goes on with documents that were being written when it died. Gives the notes
/// for which that is not possible; all of them lies in the app.
#[tauri::command]
pub async fn mobile_voice_note_finish(files: Files<'_>) -> MobileResult<Vec<Behind>> {
    with(files, |f| Ok(f.notes.finish_all())).await
}

/// The person has saved such a note somewhere else.
#[tauri::command]
pub async fn mobile_voice_note_let_go(files: Files<'_>, key: String) -> MobileResult<()> {
    with(files, move |f| f.notes.let_go(&key)).await
}

#[tauri::command]
pub async fn mobile_voice_build_share(
    files: Files<'_>,
    build: String,
    name: String,
) -> MobileResult<()> {
    with(files, move |f| f.notes.share(&build, &name)).await
}

#[tauri::command]
pub async fn mobile_voice_note_saved_as(
    files: Files<'_>,
    session_id: String,
    key: String,
) -> MobileResult<MobileDocSession> {
    with(files, move |f| f.notes.saved_as(&session_id, &key)).await
}
