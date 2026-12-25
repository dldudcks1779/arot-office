use super::folders::{Folders, Remove};
use super::notes::{Compared, NoteCopy, Notes};
use crate::storage::{MobileDocFormat, MobileFileService};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use std::fs;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::Path;
use std::sync::Arc;
use tauri_plugin_ieum_mobile::fs::{HostFileBridge, MockPickedDoc, NativeFileBridge};

struct Phone {
    dir: tempfile::TempDir,
    bridge: Arc<HostFileBridge>,
    service: Arc<MobileFileService>,
    notes: Notes,
    folders: Folders,
}

impl Phone {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let bridge = Arc::new(HostFileBridge::new());
        bridge.set_cache_dir(dir.path().join("cache"));
        bridge.set_data_dir(dir.path().join("data"));
        let service =
            Arc::new(MobileFileService::new(dir.path().join("data"), bridge.clone()).unwrap());
        let data = dir.path().join("data");
        Self {
            notes: Notes::new(&data, service.clone()),
            folders: Folders::new(&data.join("voice")),
            dir,
            bridge,
            service,
        }
    }

    /// The app begins anew on the same phone.
    fn start_again(&mut self) {
        self.notes = Notes::new(&self.path(""), self.service.clone());
        self.notes.forget(&[]);
    }

    /// A note file that is ready to be written.
    fn built(&self, bytes: &[u8]) -> String {
        let build = self.notes.build().unwrap();
        self.notes.add(&build, &B64.encode(bytes)).unwrap();
        build
    }

    fn all_of(&self, copy: &NoteCopy) -> Vec<u8> {
        fs::read(self.path(&copy.file)).unwrap()
    }

    fn path(&self, file: &str) -> std::path::PathBuf {
        self.dir.path().join("data").join(file)
    }

    /// A recording that has ended.
    fn recorded(&self, name: &str) {
        self.folders
            .write(name, "note.json", r#"{"id":"n","kind":"recording"}"#)
            .unwrap();
        let dir = self.path(&format!("voice/sessions/{name}"));
        fs::create_dir_all(dir.join("audio")).unwrap();
        fs::write(dir.join("audio/0001.opus"), b"sound").unwrap();
        fs::write(dir.join("session.json"), r#"{"state":"finished","durationMs":3000}"#).unwrap();
        fs::write(dir.join("recorder.lock"), b"").unwrap();
        fs::write(dir.join("heard.json"), "\n{}\n").unwrap();
    }

    fn opened(&self, bytes: &[u8]) -> crate::storage::MobileDocSession {
        self.bridge.set_next_pick_open(MockPickedDoc {
            uri: "content://docs/회의.voicenote".into(),
            name: "회의.voicenote".into(),
            bytes: bytes.to_vec(),
            writable: true,
            ephemeral: false,
        });
        self.service.pick_open_file(&["voicenote".into()]).unwrap()
    }
}

fn has(path: &Path, file: &str) -> bool {
    path.join(file).exists()
}

#[test]
fn a_folder_tells_what_it_holds_and_goes_only_when_nobody_holds_it() {
    let phone = Phone::new();
    assert_eq!(phone.folders.list().unwrap(), []);
    phone.recorded("a");
    let [a] = &phone.folders.list().unwrap()[..] else {
        panic!("one folder");
    };
    assert_eq!((a.name.as_str(), a.sound_bytes, a.finished_ms), ("a", 5, Some(3000)));
    assert_eq!(a.sounds.len(), 1);
    assert_eq!((a.sounds[0].file.as_str(), a.sounds[0].size), ("audio/0001.opus", 5));
    assert!(a.created_ms > 1_700_000_000_000);
    assert!(a.note.as_ref().unwrap().contains("recording"));

    let dir = phone.path("voice/sessions/a");
    let recorder = fs::File::open(dir.join("recorder.lock")).unwrap();
    recorder.lock().unwrap();
    for what in [Remove::Folder, Remove::Sound] {
        let refused = phone.folders.remove("a", what).unwrap_err();
        assert_eq!(refused.message_key, "mobile.voice.inUse");
    }
    phone.folders.remove("a", Remove::Text).unwrap();
    assert!(has(&dir, "audio/0001.opus") && has(&dir, "note.json"));
    drop(recorder);

    phone.folders.write("a", "draft.json", "{}").unwrap();
    phone.folders.remove("a", Remove::Draft).unwrap();
    assert!(!has(&dir, "draft.json"));
    phone.folders.remove("a", Remove::Sound).unwrap();
    assert!(!has(&dir, "audio") && !has(&dir, "session.json") && has(&dir, "heard.json"));
    phone.folders.remove("a", Remove::Text).unwrap();
    assert!(!dir.exists());
    phone.folders.remove("a", Remove::Folder).unwrap();
}

#[test]
fn nothing_outside_of_the_folders_can_be_named() {
    let phone = Phone::new();
    for name in ["", "..", "a/../b", "C:", "a.b"] {
        assert!(phone.folders.write(name, "note.json", "{}").is_err(), "{name}");
        assert!(phone.folders.remove(name, Remove::Folder).is_err(), "{name}");
    }
    for file in ["session.json", "heard.json", "../note.json", "audio/0001.opus"] {
        assert!(phone.folders.write("a", file, "{}").is_err(), "{file}");
    }
    for file in [
        "voice/places.json",
        "voice/sessions/a/note.json",
        "voice/sessions/../audio/x",
        "../x",
        "voice/open/../places.json",
        "voice/open/a:b",
    ] {
        assert!(phone.notes.bytes(file, 0, 1).is_err(), "{file}");
    }
}

#[test]
fn a_deletion_that_was_cut_short_is_finished() {
    let phone = Phone::new();
    for (name, note) in [
        ("gone", r#"{"gone":true,"kind":"recording"}"#),
        ("text", r#"{"kind":"transcribe"}"#),
        ("kept", r#"{"kind":"recording"}"#),
    ] {
        phone.recorded(name);
        phone.folders.write(name, "note.json", note).unwrap();
    }
    phone.folders.tidy();
    let mut left = phone.folders.list().unwrap();
    left.sort_by(|a, b| a.name.cmp(&b.name));
    let left: Vec<_> = left.iter().map(|f| (f.name.as_str(), f.sound_bytes)).collect();
    assert_eq!(left, [("kept", 5), ("text", 0)]);
}

#[test]
fn a_note_is_read_from_a_copy_and_written_back_whole() {
    let phone = Phone::new();
    phone.recorded("a");
    let session = phone.opened(b"0123456789");
    let copy = phone.notes.open(&session.session_id).unwrap();
    assert_eq!((copy.key.as_str(), copy.size), (session.doc_key.as_str(), 10));
    assert_eq!(phone.notes.bytes(&copy.file, 2, 3).unwrap(), B64.encode(b"234"));
    assert!(phone.notes.bytes(&copy.file, 8, 3).is_err());
    let same = |file: &str| phone.notes.compare(&copy.key, file).unwrap();
    assert_eq!(same(&copy.file), Compared::Same);

    let build = phone.notes.build().unwrap();
    phone.notes.add(&build, &B64.encode(b"head ")).unwrap();
    let sound = "voice/sessions/a/audio/0001.opus";
    let crc = phone.notes.add_part(&build, sound, 0, 5).unwrap();
    assert_eq!(crc, phone.notes.checksum(sound, 0, 5).unwrap());
    phone.notes.add_part(&build, &copy.file, 7, 3).unwrap();
    // The old note stays when the new one does not get there.
    phone.bridge.corrupt_next_stream();
    assert!(phone.notes.write(&copy.key, &build).is_err());
    assert_eq!(same(&copy.file), Compared::Same);

    let written = phone.notes.write(&copy.key, &build).unwrap();
    let uri = "content://docs/회의.voicenote";
    assert_eq!(phone.bridge.read_stored_uri(uri).unwrap(), b"head sound789");
    assert_eq!((written.size, written.name.as_str()), (13, "회의.voicenote"));
    assert_eq!(same(&written.file), Compared::Same);
    assert_eq!(same(&copy.file), Compared::Changed);

    phone.notes.forget(std::slice::from_ref(&written.file));
    assert!(phone.notes.bytes(&written.file, 0, 1).is_ok());
    assert!(phone.notes.bytes(&copy.file, 0, 1).is_err());
    assert_eq!(phone.notes.names()[&copy.key], "회의.voicenote");
    assert!(phone.notes.exists(&copy.key) && !phone.notes.exists("other"));
    phone.bridge.revoke_uri(uri);
    assert!(!phone.notes.exists(&copy.key));
    assert_eq!(same(&written.file), Compared::Gone);
}

const URI: &str = "content://docs/회의.voicenote";
const OLD: &[u8] = b"old text and the only sound";
const NEW: &[u8] = b"new text, longer than before, and the only sound";

/// Whether the app got to the end of it.
fn lives(work: impl FnOnce()) -> bool {
    catch_unwind(AssertUnwindSafe(work)).is_ok()
}

#[test]
fn a_write_is_finished_wherever_the_app_dies() {
    // Every call to the phone in turn, and then every call while that is being finished.
    for first in 0.. {
        let mut is_over = false;
        for second in 0.. {
            let mut phone = Phone::new();
            let session = phone.opened(OLD);
            let key = phone.notes.open(&session.session_id).unwrap().key;
            let build = phone.built(NEW);
            phone.bridge.die_after(first, 7);
            is_over = lives(|| drop(phone.notes.write(&key, &build)));
            phone.bridge.live_on();
            // The copies of the old one and the new one are in the app before anything is written.
            let begun = phone.bridge.stream_count() > 0;

            phone.start_again();
            phone.bridge.die_after(second, 3);
            let finished = lives(|| assert!(phone.notes.finish_all().is_empty()));
            phone.bridge.live_on();
            phone.start_again();
            assert!(phone.notes.finish_all().is_empty());

            let there = phone.bridge.read_stored_uri(URI).unwrap();
            let expected = if begun { NEW } else { OLD };
            assert_eq!(there, expected, "died at {first}, then at {second}");
            let copy = phone.notes.copy(&key).unwrap();
            assert!(!copy.behind && phone.all_of(&copy) == expected);
            phone.notes.forget(&[]);
            assert_eq!(fs::read_dir(phone.path("voice/open")).unwrap().count(), 0);
            if finished {
                break;
            }
        }
        if is_over {
            assert!(first >= 3, "copied, written and read back");
            break;
        }
    }
}

#[test]
fn a_note_that_cannot_be_written_to_its_end_is_read_from_the_app() {
    let mut phone = Phone::new();
    let session = phone.opened(OLD);
    let copy = phone.notes.open(&session.session_id).unwrap();
    let build = phone.built(NEW);
    phone.bridge.die_after(1, 7);
    assert!(!lives(|| drop(phone.notes.write(&copy.key, &build))));
    phone.start_again();

    // Not while the place takes nothing, and not when it cannot even be read.
    phone.bridge.set_writable(URI, false);
    let behind = phone.notes.finish_all();
    assert_eq!((behind.len(), behind[0].name.as_str()), (1, "회의.voicenote"));
    phone.bridge.revoke_uri(URI);
    phone.start_again();
    assert_eq!(phone.notes.finish_all(), behind);
    assert!(phone.notes.exists(&copy.key));
    let copy = phone.notes.copy(&copy.key).unwrap();
    assert!(copy.behind && phone.all_of(&copy) == NEW);
    assert_eq!(phone.notes.compare(&copy.key, &copy.file).unwrap(), Compared::Same);

    // The person saves it somewhere else.
    phone.bridge.set_next_save_as_uri("content://docs/other.voicenote");
    let picked = phone.notes.pick("other.voicenote").unwrap().unwrap();
    let build = phone.notes.build().unwrap();
    phone.notes.add_part(&build, &copy.file, 0, copy.size).unwrap();
    phone.notes.write(&picked.key, &build).unwrap();
    phone.notes.let_go(&copy.key).unwrap();
    let there = phone.bridge.read_stored_uri("content://docs/other.voicenote");
    assert_eq!(there.unwrap(), NEW);
    phone.start_again();
    assert_eq!(phone.notes.finish_all(), []);
    assert!(phone.notes.copy(&copy.key).is_err());
}

#[test]
fn a_document_that_does_not_come_keeps_nobody_waiting() {
    let mut phone = Phone::new();
    let session = phone.opened(OLD);
    let key = phone.notes.open(&session.session_id).unwrap().key;
    let build = phone.built(NEW);
    phone.bridge.die_after(1, 7);
    assert!(!lives(|| drop(phone.notes.write(&key, &build))));
    phone.start_again();
    phone.notes.set_patience(std::time::Duration::from_millis(300));
    phone.bridge.stall(URI, true);

    let began = std::time::Instant::now();
    let copy = phone.notes.open(&session.session_id).unwrap();
    assert!(copy.behind && phone.all_of(&copy) == NEW);
    assert_eq!(phone.notes.copy(&key).unwrap().behind, true);
    assert_eq!(phone.notes.finish_all().len(), 1);
    assert!(began.elapsed() < std::time::Duration::from_secs(5));
    // Copies that are left waiting keep what they copy into.
    phone.notes.forget(&[]);

    phone.bridge.stall(URI, false);
    assert_eq!(phone.notes.finish_all(), []);
    assert_eq!(phone.bridge.read_stored_uri(URI).unwrap(), NEW);
}

#[test]
fn what_another_app_wrote_meanwhile_is_not_written_over() {
    let mut phone = Phone::new();
    let session = phone.opened(OLD);
    let copy = phone.notes.open(&session.session_id).unwrap();
    let build = phone.built(NEW);
    phone.bridge.die_after(1, 7);
    assert!(!lives(|| drop(phone.notes.write(&copy.key, &build))));
    phone.start_again();
    phone.bridge.change_document(URI, b"theirs");
    assert_eq!(phone.notes.finish_all().len(), 1);
    let behind = phone.notes.open(&session.session_id).unwrap();
    assert!(behind.behind && phone.all_of(&behind) == NEW);
    let refused = phone.notes.write(&copy.key, &phone.built(b"newer")).unwrap_err();
    assert_eq!(refused.message_key, "mobile.voice.cutShort");
    assert_eq!(phone.bridge.read_stored_uri(URI).unwrap(), b"theirs");
    phone.notes.let_go(&copy.key).unwrap();
    let theirs = phone.notes.open(&session.session_id).unwrap();
    assert!(!theirs.behind && phone.all_of(&theirs) == b"theirs");
}

#[test]
fn a_write_that_fails_leaves_the_old_note_or_a_way_to_go_on() {
    let phone = Phone::new();
    let session = phone.opened(OLD);
    let copy = phone.notes.open(&session.session_id).unwrap();
    let build = phone.built(NEW);

    // The old one is put back, and nothing is left to finish.
    phone.bridge.fail_next_stream_after(7);
    assert!(phone.notes.write(&copy.key, &build).is_err());
    assert_eq!(phone.bridge.read_stored_uri(URI).unwrap(), OLD);
    assert_eq!(phone.notes.finish_all(), []);

    // A document that takes nothing is not touched, and nothing is left either.
    phone.bridge.set_writable(URI, false);
    let refused = phone.notes.write(&copy.key, &build).unwrap_err();
    assert_eq!(refused.message_key, "mobile.voice.readOnly");
    assert_eq!(phone.bridge.read_stored_uri(URI).unwrap(), OLD);
    assert_eq!(phone.notes.finish_all(), []);
    phone.bridge.set_writable(URI, true);

    // Not even the old one can be put back: the note goes on, and the next write has another try.
    phone.bridge.fail_next_stream_after(7);
    phone.bridge.fail_stream_after_next(2);
    let refused = phone.notes.write(&copy.key, &build).unwrap_err();
    assert_eq!(refused.message_key, "mobile.voice.cutShort");
    assert_eq!(phone.bridge.read_stored_uri(URI).unwrap(), &OLD[..2]);
    assert_eq!(phone.notes.compare(&copy.key, &copy.file).unwrap(), Compared::Same);
    phone.notes.write(&copy.key, &phone.built(b"newest")).unwrap();
    assert_eq!(phone.bridge.read_stored_uri(URI).unwrap(), b"newest");
    assert_eq!(phone.notes.finish_all(), []);
}

#[test]
fn a_place_that_was_picked_is_written_the_same_way() {
    for old in [b"".as_slice(), OLD] {
        for dies_at in 0..4 {
            let mut phone = Phone::new();
            phone.opened(old);
            phone.bridge.set_next_save_as_uri(URI);
            let picked = phone.notes.pick("회의.voicenote").unwrap().unwrap();
            let build = phone.built(NEW);
            phone.bridge.die_after(dies_at, 7);
            lives(|| drop(phone.notes.write(&picked.key, &build)));
            phone.bridge.live_on();
            let begun = phone.bridge.stream_count() > 0;
            phone.start_again();
            assert_eq!(phone.notes.finish_all(), []);
            let there = phone.bridge.read_stored_uri(URI).unwrap();
            assert_eq!(there, if begun { NEW } else { old }, "{dies_at}");
            assert_eq!(phone.notes.names().contains_key(&picked.key), begun);
        }
    }
}

#[test]
fn documents_are_copied_to_and_from_the_places_that_phones_allow() {
    let phone = Phone::new();
    phone.opened(OLD);
    let bridge: &dyn NativeFileBridge = phone.bridge.as_ref();
    fs::create_dir_all(phone.path("voice/open")).unwrap();
    fs::create_dir_all(phone.dir.path().join("cache")).unwrap();
    assert!(bridge.copy_uri_to_file(URI, &phone.path("voice/open/a.voicenote")).is_ok());
    assert!(bridge.stream_file_to_uri(URI, &phone.path("voice/open/a.voicenote")).is_ok());
    let cache = phone.dir.path().join("cache/a");
    assert!(bridge.copy_uri_to_file(URI, &cache).is_ok());
    for file in [
        "voice/open/a.json",
        "voice/build/a.voicenote",
        "voice/places.json",
        "voice/open/../a.voicenote",
        "a.voicenote",
    ] {
        assert!(bridge.copy_uri_to_file(URI, &phone.path(file)).is_err(), "{file}");
        assert!(bridge.stream_file_to_uri(URI, &phone.path(file)).is_err(), "{file}");
    }
}

#[test]
fn a_new_note_goes_where_the_person_wants_it() {
    let phone = Phone::new();
    let untitled = phone
        .service
        .create_untitled_session(MobileDocFormat::Voicenote)
        .unwrap();
    phone.bridge.set_next_save_as_uri("content://docs/new.voicenote");
    let picked = phone.notes.pick("new.voicenote").unwrap().unwrap();
    let build = phone.notes.build().unwrap();
    phone.notes.add(&build, &B64.encode(b"note")).unwrap();
    phone.bridge.corrupt_next_stream();
    assert!(phone.notes.write(&picked.key, &build).is_err());
    phone.notes.write(&picked.key, &build).unwrap();
    let saved = phone
        .notes
        .saved_as(&untitled.session_id, &picked.key)
        .unwrap();
    assert_eq!(saved.doc_key, picked.key);
    assert_eq!(saved.format, MobileDocFormat::Voicenote);
    assert!(phone.notes.exists(&picked.key));
    // From now on it is written like any other.
    let build = phone.notes.build().unwrap();
    phone.notes.add(&build, &B64.encode(b"again")).unwrap();
    phone.notes.write(&picked.key, &build).unwrap();
    let there = phone.bridge.read_stored_uri("content://docs/new.voicenote");
    assert_eq!(there.unwrap(), b"again");
}

#[test]
fn a_copy_goes_to_another_app_under_the_name_of_the_note() {
    let phone = Phone::new();
    let build = phone.notes.build().unwrap();
    phone.notes.add(&build, &B64.encode(b"note")).unwrap();
    phone.notes.share(&build, "../회의.voicenote").unwrap();
    let (name, mime, bytes) = phone.bridge.last_shared_meta().unwrap();
    assert_eq!((name.as_str(), bytes.as_slice()), ("회의.voicenote", &b"note"[..]));
    assert_eq!(mime, MobileDocFormat::Voicenote.mime());
    assert!(phone.notes.share(&build, "회의.voicenote").is_err());
    // A document that was made of it is sent as what it is.
    for (name, mime) in [
        ("회의.hwpx", MobileDocFormat::Hwpx.mime()),
        ("회의.srt", "application/x-subrip"),
    ] {
        let build = phone.notes.build().unwrap();
        phone.notes.share(&build, name).unwrap();
        assert_eq!(phone.bridge.last_shared_meta().unwrap().1, mime);
    }
}
