//! The voice note recorder: passes on what the web side asks, after a look at what comes from it.
//! A rejection is one of `RecorderRefusal`'s words.

use std::sync::Arc;

use serde_json::Value;
use tauri::{AppHandle, Runtime};
use tauri_plugin_ieum_mobile::recorder::{
    BeginRecording, NativeRecorderBridge, RecorderRefusal, RecorderRequest, RecorderState,
    is_session_id,
};
use tauri_plugin_ieum_mobile::resolve_recorder_bridge;

type Answer<T> = Result<T, RecorderRefusal>;

/// The native call blocks until the phone answers, and that may be a person.
async fn ask<R: Runtime, T: Send + 'static>(
    app: &AppHandle<R>,
    question: impl FnOnce(&dyn NativeRecorderBridge) -> Answer<T> + Send + 'static,
) -> Answer<T> {
    with(resolve_recorder_bridge(app), question).await
}

async fn with<T: Send + 'static>(
    bridge: Arc<dyn NativeRecorderBridge>,
    question: impl FnOnce(&dyn NativeRecorderBridge) -> Answer<T> + Send + 'static,
) -> Answer<T> {
    tauri::async_runtime::spawn_blocking(move || question(bridge.as_ref()))
        .await
        .unwrap_or(Err(RecorderRefusal::Failed))
}

fn checked(session: &str) -> Answer<()> {
    if is_session_id(session) {
        Ok(())
    } else {
        Err(RecorderRefusal::Damaged)
    }
}

#[tauri::command]
pub async fn mobile_voice_state<R: Runtime>(app: AppHandle<R>) -> Answer<RecorderState> {
    ask(&app, |b| b.state()).await
}

#[tauri::command]
pub async fn mobile_voice_begin<R: Runtime>(app: AppHandle<R>, what: BeginRecording) -> Answer<()> {
    checked(&what.session)?;
    ask(&app, move |b| b.begin(&what)).await
}

#[tauri::command]
pub async fn mobile_voice_send<R: Runtime>(
    app: AppHandle<R>,
    request: RecorderRequest,
) -> Answer<()> {
    ask(&app, move |b| b.send(request)).await
}

#[tauri::command]
pub async fn mobile_voice_recover<R: Runtime>(app: AppHandle<R>, session: String) -> Answer<Value> {
    checked(&session)?;
    ask(&app, move |b| b.recover(&session)).await
}

#[tauri::command]
pub async fn mobile_voice_meter<R: Runtime>(
    app: AppHandle<R>,
    on: bool,
    microphone: Option<String>,
) -> Answer<()> {
    ask(&app, move |b| b.meter(on, microphone.as_deref())).await
}

#[tauri::command]
pub async fn mobile_voice_open_settings<R: Runtime>(app: AppHandle<R>) -> Answer<()> {
    ask(&app, |b| b.open_settings()).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_plugin_ieum_mobile::recorder::HostRecorderBridge;

    #[test]
    fn a_device_without_a_recorder_says_so() {
        let bridge = Arc::new(HostRecorderBridge::default());
        let state = tauri::async_runtime::block_on(with(bridge.clone(), |b| b.state())).unwrap();
        assert!(!state.available);
        let refused =
            tauri::async_runtime::block_on(with(bridge, |b| b.begin(&BeginRecording::default())));
        assert_eq!(refused, Err(RecorderRefusal::NotAvailable));
    }

    #[test]
    fn a_path_is_not_a_session() {
        assert_eq!(checked("../../databases"), Err(RecorderRefusal::Damaged));
        assert_eq!(checked("0b9e6f3a-7f0e"), Ok(()));
    }
}
