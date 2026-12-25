use serde_json::json;
use tauri_plugin_ieum_mobile::sounds::{
    Prepared, SoundRefusal, SoundStretch, read_answer, read_done,
};

#[test]
fn reads_what_the_library_says() {
    let done = r#"{"ok":{"file":"audio/0001.m4a","durationMs":3000,"damaged":false}}"#;
    let prepared: Prepared = read_answer(done).unwrap();
    assert_eq!(
        (prepared.file.as_str(), prepared.duration_ms),
        ("audio/0001.m4a", 3_000)
    );
    for (word, refusal) in [
        ("not-a-sound", SoundRefusal::NotASound),
        ("amr", SoundRefusal::Amr),
        ("drm", SoundRefusal::Drm),
        ("empty", SoundRefusal::Empty),
        ("damaged", SoundRefusal::Damaged),
        ("no-decoder", SoundRefusal::NoDecoder),
        ("too-long", SoundRefusal::TooLong),
        ("disk", SoundRefusal::Disk),
        ("gone", SoundRefusal::Gone),
        ("stopped", SoundRefusal::Stopped),
        ("memory", SoundRefusal::Memory),
        ("something new", SoundRefusal::Failed),
    ] {
        let text = json!({ "why": word }).to_string();
        assert_eq!(read_answer::<Prepared>(&text), Err(refusal));
        assert_eq!(read_done(&text), Err(refusal));
        if refusal != SoundRefusal::Failed {
            assert_eq!(serde_json::to_value(refusal).unwrap(), word);
        }
    }
    assert_eq!(read_done(r#"{"ok":null}"#), Ok(()));
    assert_eq!(read_done("no answer"), Err(SoundRefusal::Failed));
}

#[test]
fn a_stretch_leaves_out_what_it_does_not_say() {
    let what = SoundStretch {
        file: "voice/open/a".into(),
        at: None,
        length: None,
        from_ms: 1,
        to_ms: 2,
    };
    let want = json!({ "file": "voice/open/a", "fromMs": 1, "toMs": 2 });
    assert_eq!(serde_json::to_value(what).unwrap(), want);
}
