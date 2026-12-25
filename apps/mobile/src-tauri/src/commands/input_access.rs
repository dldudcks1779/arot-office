//! Read-only query: is a screen reader on, is an external keyboard attached.

use std::sync::Arc;
use tauri::{AppHandle, Runtime};
use tauri_plugin_ieum_mobile::fs::NativeFileBridge;
use tauri_plugin_ieum_mobile::input_access::InputAccess;

/// Never fails: what cannot be read is `null`.
#[tauri::command]
pub async fn mobile_input_access<R: Runtime>(app: AppHandle<R>) -> InputAccess {
    read(tauri_plugin_ieum_mobile::resolve_file_bridge(&app)).await
}

/// The native call blocks until the OS side answers, so it runs off the IPC thread.
async fn read(bridge: Arc<dyn NativeFileBridge>) -> InputAccess {
    tauri::async_runtime::spawn_blocking(move || bridge.input_access())
        .await
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_plugin_ieum_mobile::fs::HostFileBridge;

    #[test]
    fn passes_the_native_state_through() {
        let bridge = Arc::new(HostFileBridge::new());
        let state = InputAccess {
            screen_reader: Some(false),
            hardware_keyboard: Some(true),
        };
        bridge.set_input_access(state);
        assert_eq!(tauri::async_runtime::block_on(read(bridge)), state);
    }

    #[test]
    fn a_platform_that_cannot_tell_is_unknown() {
        let bridge = Arc::new(HostFileBridge::new());
        assert_eq!(
            tauri::async_runtime::block_on(read(bridge)),
            InputAccess::UNKNOWN
        );
    }
}
