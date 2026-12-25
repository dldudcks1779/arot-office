use serde_json::json;
use tauri_plugin_ieum_mobile::recorder::{
    MicrophonePermission, RecorderRefusal, RecorderRequest, RecorderState, is_session_id,
};

#[test]
fn reads_what_the_phone_answers() {
    let state: RecorderState = serde_json::from_value(json!({
        "available": true,
        "session": "a-1",
        "status": { "state": "recording", "durationMs": 1200, "level": 0.4 },
        "interrupted": null,
        "news": [{ "type": "no-sound" }],
        "permission": "prompt-with-rationale",
        "microphones": [{ "id": "phone", "name": "Phone microphone" }],
        "level": null,
        "lowSpace": true,
    }))
    .unwrap();
    assert_eq!(state.session.as_deref(), Some("a-1"));
    assert_eq!(state.status.as_ref().unwrap()["state"], "recording");
    assert_eq!(state.permission, MicrophonePermission::Prompt);
    assert!(state.low_space);
    let none: RecorderState = serde_json::from_value(json!({ "available": false })).unwrap();
    assert_eq!(none, RecorderState::default());
}

#[test]
fn lets_only_a_persons_wishes_through() {
    let event = |v| serde_json::from_value::<RecorderRequest>(v).map(RecorderRequest::event);
    assert_eq!(
        event(json!({ "type": "finish" })).unwrap(),
        json!({ "type": "finish", "reason": "person" })
    );
    assert_eq!(
        event(json!({ "type": "discard-and-finish", "confirmFromMs": 7 })).unwrap(),
        json!({ "type": "discard-and-finish", "confirmFromMs": 7 })
    );
    assert_eq!(
        event(json!({ "type": "pick", "device": "usb-1" })).unwrap(),
        json!({ "type": "pick", "device": "usb-1" })
    );
    // Without the time it answers no question, so it must not reach the core.
    assert!(event(json!({ "type": "discard-and-finish" })).is_err());
    for system in ["system-ending", "interrupted", "app-left", "lost"] {
        assert!(event(json!({ "type": system })).is_err(), "{system}");
    }
}

#[test]
fn a_session_id_is_never_a_path() {
    assert!(is_session_id("0b9e6f3a-7f0e-4a55-9d2c-0a1b2c3d4e5f"));
    for bad in ["", "..", "a/b", "a\\b", "a.b", "가", &"a".repeat(65)] {
        assert!(!is_session_id(bad), "{bad}");
    }
}

#[test]
fn finds_the_word_in_a_rejection() {
    let of = RecorderRefusal::from_message;
    assert_eq!(of("[ieum-voice] not-in-front"), RecorderRefusal::NotInFront);
    assert_eq!(of("in-use"), RecorderRefusal::InUse);
    assert_eq!(of("something else"), RecorderRefusal::Failed);
}
