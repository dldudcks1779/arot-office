//! Contract of the read-only input access query: unknown stays unknown, on every platform.

use tauri_plugin_ieum_mobile::fs::{HostFileBridge, NativeFileBridge};
use tauri_plugin_ieum_mobile::input_access::InputAccess;

#[test]
fn host_reports_unknown() {
    assert_eq!(HostFileBridge::new().input_access(), InputAccess::UNKNOWN);
    assert_eq!(InputAccess::default(), InputAccess::UNKNOWN);
}

#[test]
fn host_reports_the_simulated_state() {
    let bridge = HostFileBridge::new();
    let state = InputAccess {
        screen_reader: Some(true),
        hardware_keyboard: Some(false),
    };
    bridge.set_input_access(state);
    assert_eq!(bridge.input_access(), state);
}

#[test]
fn unknown_is_null_in_json() {
    assert_eq!(
        serde_json::to_value(InputAccess::UNKNOWN).unwrap(),
        serde_json::json!({ "screenReader": null, "hardwareKeyboard": null })
    );
}

#[test]
fn a_key_the_native_side_leaves_out_is_unknown() {
    let read = |value: serde_json::Value| serde_json::from_value::<InputAccess>(value).unwrap();
    assert_eq!(read(serde_json::json!({})), InputAccess::UNKNOWN);
    assert_eq!(
        read(serde_json::json!({ "screenReader": false, "hardwareKeyboard": null })),
        InputAccess {
            screen_reader: Some(false),
            hardware_keyboard: None,
        }
    );
    assert_eq!(
        read(serde_json::json!({ "hardwareKeyboard": true })),
        InputAccess {
            screen_reader: None,
            hardware_keyboard: Some(true),
        }
    );
}
