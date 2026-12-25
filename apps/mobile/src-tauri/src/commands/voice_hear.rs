//! Writing voice notes down: passes on what the web side asks, after a look at what comes from it, and
//! reads what was heard. A rejection is one of `HearRefusal`'s words.

use std::path::PathBuf;

use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_ieum_mobile::recorder::is_session_id;
use tauri_plugin_ieum_mobile::resolve_hearing_bridge;
use tauri_plugin_ieum_mobile::transcribe::{
    FetchModels, HearNote, HearRefusal, HeardText, HearingState, NativeHearingBridge, adopt_redo,
    drop_heard, read_heard,
};

type Answer<T> = Result<T, HearRefusal>;

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Answer<T> + Send + 'static,
) -> Answer<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .unwrap_or(Err(HearRefusal::Failed))
}

/// The native call blocks until the phone answers, and that may be a person.
async fn ask<R: Runtime, T: Send + 'static>(
    app: &AppHandle<R>,
    question: impl FnOnce(&dyn NativeHearingBridge) -> Answer<T> + Send + 'static,
) -> Answer<T> {
    let bridge = resolve_hearing_bridge(app);
    blocking(move || question(bridge.as_ref())).await
}

fn data<R: Runtime>(app: &AppHandle<R>) -> Answer<PathBuf> {
    app.path().app_data_dir().map_err(|_| HearRefusal::Failed)
}

fn checked(session: Option<&str>) -> Answer<()> {
    if session.is_none_or(is_session_id) {
        Ok(())
    } else {
        Err(HearRefusal::Damaged)
    }
}

#[tauri::command]
pub async fn mobile_voice_hear_state<R: Runtime>(app: AppHandle<R>) -> Answer<HearingState> {
    ask(&app, |b| b.state()).await
}

/// `note` goes into the line; without one only the models are fetched. `fetch` is the person's leave
/// to fetch what is missing, and without it that is the answer `no-model`.
#[tauri::command]
pub async fn mobile_voice_hear<R: Runtime>(
    app: AppHandle<R>,
    note: Option<HearNote>,
    fetch: Option<FetchModels>,
    language: Option<String>,
) -> Answer<()> {
    checked(note.as_ref().map(|n| n.session.as_str()))?;
    ask(&app, move |b| {
        b.hear(note.as_ref(), fetch, language.as_deref())
    })
    .await
}

/// Ends one note, or everything. What was heard until then stays.
#[tauri::command]
pub async fn mobile_voice_hear_stop<R: Runtime>(
    app: AppHandle<R>,
    session: Option<String>,
) -> Answer<()> {
    checked(session.as_deref())?;
    ask(&app, move |b| b.stop(session.as_deref())).await
}

#[tauri::command]
pub async fn mobile_voice_models_remove<R: Runtime>(app: AppHandle<R>) -> Answer<()> {
    ask(&app, |b| b.remove_models()).await
}

#[tauri::command]
pub async fn mobile_voice_heard<R: Runtime>(
    app: AppHandle<R>,
    session: String,
    redo: bool,
    from: u64,
) -> Answer<HeardText> {
    let data = data(&app)?;
    blocking(move || read_heard(&data, &session, redo, from)).await
}

#[tauri::command]
pub async fn mobile_voice_heard_drop<R: Runtime>(
    app: AppHandle<R>,
    session: String,
    redo: bool,
) -> Answer<()> {
    let data = data(&app)?;
    blocking(move || drop_heard(&data, &session, redo)).await
}

/// `redo.json` becomes the note's `heard.json` (see `adopt_redo`).
#[tauri::command]
pub async fn mobile_voice_heard_adopt<R: Runtime>(
    app: AppHandle<R>,
    session: String,
) -> Answer<()> {
    let data = data(&app)?;
    blocking(move || adopt_redo(&data, &session)).await
}
