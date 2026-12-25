use serde_json::json;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use tauri_plugin_ieum_mobile::transcribe::{
    HearNote, HearRefusal, HearStep, HearingState, adopt_redo, drop_heard, read_heard,
};

#[test]
fn reads_what_the_phone_answers() {
    let state: HearingState = serde_json::from_value(json!({
        "available": true,
        "current": { "session": "a", "redo": false, "step": "voices", "atMs": 1, "durationMs": 2 },
        "waiting": [{ "session": "b", "redo": true }],
        "resting": false,
        "models": { "ready": false, "bytes": 9, "have": 3, "missing": [{ "part": "/data/x" }] },
        "fetch": { "bytes": 9, "have": 3, "waiting": null },
        "ended": [{ "type": "ended", "session": null, "redo": false, "why": "no-wifi" }],
    }))
    .unwrap();
    assert_eq!(state.current.as_ref().unwrap().step, HearStep::Voices);
    // A path on the phone goes no further than this.
    assert!(!serde_json::to_string(&state).unwrap().contains("/data/x"));
    let none: HearingState = serde_json::from_value(json!({ "available": false })).unwrap();
    assert_eq!(none, HearingState::default());
}

#[test]
fn a_note_says_what_it_leaves_out() {
    let note: HearNote = serde_json::from_value(json!({
        "session": "a", "run": "r", "durationMs": 5, "language": "auto",
        "sounds": [{ "file": "voice/sessions/a/audio/0001.opus", "startMs": 0, "durationMs": 5 }],
    }))
    .unwrap();
    assert_eq!(
        (note.redo, note.from_ms, note.sounds[0].raw),
        (false, 0, false)
    );
}

#[test]
fn the_voices_of_a_note_are_not_handed_on() {
    let order = json!({
        "session": "a", "run": "r", "durationMs": 5, "language": "auto", "sounds": [],
        "alike": "only", "stretches": [{ "voice": 1, "startMs": 0, "endMs": 5 }],
    });
    let note: HearNote = serde_json::from_value(order).unwrap();
    let given = serde_json::to_value(&note).unwrap();
    assert_eq!(given["alike"], "only");
    assert!(given.get("stretches").is_none());
    assert!(
        serde_json::to_value(HearNote::default())
            .unwrap()
            .get("alike")
            .is_none()
    );
}

#[test]
fn what_was_heard_is_read_as_it_comes() {
    let data = std::env::temp_dir().join(format!("ieum-heard-{}", std::process::id()));
    let folder = data.join("voice/sessions/a");
    fs::create_dir_all(&folder).unwrap();
    let read = |from| read_heard(&data, "a", false, from).unwrap();
    assert_eq!((read(0).text.as_str(), read(0).next), ("", 0));

    let path = folder.join("heard.json");
    let add = |text: &str| {
        let mut file = OpenOptions::new()
            .append(true)
            .create(true)
            .open(&path)
            .unwrap();
        file.write_all(text.as_bytes()).unwrap();
    };
    add("\n{\"말\":1}\n\n{\"말");
    let first = read(0);
    assert_eq!(first.text, "\n{\"말\":1}\n\n");
    assert_eq!(read(first.next).text, "");
    add("\":2}\n");
    let second = read(first.next);
    assert_eq!((second.text.as_str(), second.anew), ("{\"말\":2}\n", false));

    // The engine holds it as long as it writes the note down.
    let held = File::create(folder.join("hearing.lock")).unwrap();
    held.lock().unwrap();
    assert_eq!(drop_heard(&data, "a", false), Err(HearRefusal::InUse));
    assert_eq!(read(second.next).text, "");
    drop(held);
    drop_heard(&data, "a", false).unwrap();
    drop_heard(&data, "a", false).unwrap();
    assert!(read(second.next).anew);
    add("\n{}\n");
    let anew = read(second.next);
    assert_eq!((anew.text.as_str(), anew.anew), ("\n{}\n", true));
    assert_eq!(
        read_heard(&data, "../a", false, 0),
        Err(HearRefusal::Damaged)
    );
    fs::remove_dir_all(&data).unwrap();
}

#[test]
fn the_text_heard_again_becomes_the_notes() {
    let data = std::env::temp_dir().join(format!("ieum-adopt-{}", std::process::id()));
    let folder = data.join("voice/sessions/a");
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("heard.json"), "{\"old\":1}\n").unwrap();
    // Nothing heard again yet: nothing changes, and the app tries again later.
    assert_eq!(adopt_redo(&data, "a"), Err(HearRefusal::Disk));
    fs::write(folder.join("redo.json"), "{\"new\":1}\n").unwrap();

    // Not while the engine is at it.
    let held = File::create(folder.join("hearing.lock")).unwrap();
    held.lock().unwrap();
    assert_eq!(adopt_redo(&data, "a"), Err(HearRefusal::InUse));
    assert!(folder.join("redo.json").exists());
    drop(held);

    adopt_redo(&data, "a").unwrap();
    assert_eq!(
        read_heard(&data, "a", false, 0).unwrap().text,
        "{\"new\":1}\n"
    );
    assert!(!folder.join("redo.json").exists());
    assert_eq!(adopt_redo(&data, "../a"), Err(HearRefusal::Damaged));
    fs::remove_dir_all(&data).unwrap();
}

#[test]
fn finds_the_word_in_a_rejection() {
    let of = HearRefusal::from_message;
    assert_eq!(of("[ieum-voice-hearing] no-model"), HearRefusal::NoModel);
    assert_eq!(of("something else"), HearRefusal::Failed);
    assert_eq!(of("timed out"), HearRefusal::Failed);
    assert_eq!(HearRefusal::NotInFront.to_string(), "not-in-front");
}
