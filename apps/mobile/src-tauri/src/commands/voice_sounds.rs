//! Sound files for voice notes: taking one that the person picks into a note, and stretches of any
//! sound for the player. A rejection is one of `SoundRefusal`'s words.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{RecvTimeoutError, channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::Response;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_ieum_mobile::fs::{NativeFileBridge, NativeFsErrorKind};
use tauri_plugin_ieum_mobile::recorder::is_session_id;
use tauri_plugin_ieum_mobile::sounds::{
    Answer, NativeSoundsBridge, PICKED, Prepared, SoundRefusal, SoundStretch, free_space,
};
use tauri_plugin_ieum_mobile::{resolve_file_bridge, resolve_sounds_bridge};

/// What may hold a sound. Videos are here for the sound in them.
const KINDS: [&str; 16] = [
    "m4a", "mp3", "wav", "aac", "flac", "ogg", "oga", "opus", "webm", "weba", "mp4", "m4b", "m4v",
    "mov", "3gp", "3g2",
];
const WORK_DIR: &str = "ieum-tmp/voice";
const LOOK: Duration = Duration::from_millis(100);
/// A player asks for minutes, not for hours.
const LONGEST_MS: u64 = 10 * 60 * 1000;
/// What a copy leaves free. A recording ends by itself below 200 MB, and one may begin while a copy
/// that nobody wants any more still writes its last piece.
const SPARE: u64 = 500 << 20;

/// What somebody waits for.
static IMPORTS: Mutex<Vec<Import>> = Mutex::new(Vec::new());
#[derive(Clone)]
struct Import {
    session: String,
    to: PathBuf,
    stop: Arc<AtomicBool>,
}

fn lock<T>(what: &Mutex<T>) -> MutexGuard<'_, T> {
    what.lock().unwrap_or_else(PoisonError::into_inner)
}

fn size(file: &Path) -> u64 {
    fs::metadata(file).map_or(0, |m| m.len())
}

/// In [`IMPORTS`] as long as it lives.
struct Waiting(Import);

impl Waiting {
    fn new(session: String, to: PathBuf) -> Self {
        let import = Import {
            session,
            to,
            stop: Arc::default(),
        };
        lock(&IMPORTS).push(import.clone());
        Self(import)
    }

    fn is_stopped(&self) -> bool {
        self.0.stop.load(Ordering::SeqCst)
    }
}

impl Drop for Waiting {
    fn drop(&mut self) {
        lock(&IMPORTS).retain(|i| i.to != self.0.to);
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Picked {
    /// As the person knows it.
    pub name: String,
    pub bytes: u64,
}

/// `copying` counts bytes and does not know how many there will be; `reading` counts samples.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct ImportState {
    pub step: &'static str,
    pub done: u64,
    pub whole: u64,
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Answer<T> + Send + 'static,
) -> Answer<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .unwrap_or(Err(SoundRefusal::Failed))
}

fn folder_of(data: &Path, session: &str) -> Answer<PathBuf> {
    if is_session_id(session) {
        Ok(data.join("voice/sessions").join(session))
    } else {
        Err(SoundRefusal::Failed)
    }
}

/// The web side makes it first, with a note that says it is not whole yet.
fn folder(data: &Path, session: &str) -> Answer<PathBuf> {
    let folder = folder_of(data, session)?;
    if folder.is_dir() {
        Ok(folder)
    } else {
        Err(SoundRefusal::Gone)
    }
}

fn data<R: Runtime>(app: &AppHandle<R>) -> Answer<PathBuf> {
    app.path().app_data_dir().map_err(|_| SoundRefusal::Failed)
}

fn work_dir<R: Runtime>(app: &AppHandle<R>) -> Answer<PathBuf> {
    let cache = app.path().app_cache_dir();
    Ok(cache.map_err(|_| SoundRefusal::Failed)?.join(WORK_DIR))
}

/// A new name in the app's cache, where the file bridge may write.
fn work_file(dir: &Path, ending: &str) -> Answer<PathBuf> {
    fs::create_dir_all(dir).map_err(|_| SoundRefusal::Disk)?;
    Ok(dir.join(format!("{}.{ending}", uuid::Uuid::new_v4())))
}

/// Once, when the app starts: what it was copying when it ended the last time is of no use, and can be
/// as large as a film.
pub fn tidy<R: Runtime>(app: &AppHandle<R>) {
    if let Ok(dir) = work_dir(app) {
        let _ = fs::remove_dir_all(dir);
    }
}

/// Copies the picked file. When somebody stops this it is over at once for whoever waits. The copy
/// itself may have to wait for another app first, and then takes itself away.
fn copy(
    bridge: &Arc<dyn NativeSoundsBridge>,
    uri: &str,
    mine: &Waiting,
    free: impl Fn() -> Option<u64>,
) -> Answer<u64> {
    let to = &mine.0.to;
    let (done, ended) = channel();
    let (system, uri, its) = (Arc::clone(bridge), uri.to_owned(), mine.0.clone());
    thread::spawn(move || {
        let copied = system.copy(&uri, &its.to, SPARE);
        if copied.is_err() || its.stop.load(Ordering::SeqCst) {
            let _ = fs::remove_file(&its.to);
        }
        let _ = done.send(copied);
    });
    let copied = loop {
        let heard = ended.recv_timeout(LOOK);
        if mine.is_stopped() {
            bridge.stop_copy(to);
            // Both do this: it may have come to its end in this moment.
            let _ = fs::remove_file(to);
            return Err(SoundRefusal::Stopped);
        }
        match heard {
            Ok(copied) => break copied,
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return Err(SoundRefusal::Failed),
        }
    };
    match copied {
        // Not every system says which of the two it was.
        Err(SoundRefusal::Gone) if free().is_some_and(|n| n < SPARE) => Err(SoundRefusal::Disk),
        copied => copied,
    }
}

/// Puts the copy where the library looks for it.
fn take_in(copy: &Path, folder: &Path) -> Answer<()> {
    let place = folder.join(PICKED);
    let moved = || {
        if let Some(audio) = place.parent() {
            fs::create_dir_all(audio)?;
        }
        fs::rename(copy, &place)
    };
    moved().map_err(|e| match e.kind() {
        ErrorKind::NotFound => SoundRefusal::Gone,
        _ => SoundRefusal::Disk,
    })
}

fn import(
    files: &dyn NativeFileBridge,
    sounds: &Arc<dyn NativeSoundsBridge>,
    folder: &Path,
    mine: &Waiting,
    free: impl Fn() -> Option<u64>,
) -> Answer<Option<Picked>> {
    let file = match files.pick_open_file(&KINDS.map(String::from)) {
        Ok(file) => file,
        Err(e) if e.kind == NativeFsErrorKind::UserCancelled => return Ok(None),
        Err(_) => return Err(SoundRefusal::Gone),
    };
    // A person may take long to pick one.
    sounds.ready()?;
    if mine.is_stopped() {
        return Err(SoundRefusal::Stopped);
    }
    let bytes = copy(sounds, &file.uri, mine, free)?;
    let taken = take_in(&mine.0.to, folder);
    let _ = fs::remove_file(&mine.0.to);
    taken?;
    if mine.is_stopped() {
        let _ = fs::remove_file(folder.join(PICKED));
        return Err(SoundRefusal::Stopped);
    }
    let name = file.name;
    Ok(Some(Picked { name, bytes }))
}

/// Asks the person for a sound file and copies it into the folder of the note, which has to be there.
/// `null`: they picked none.
#[tauri::command]
pub async fn mobile_voice_import<R: Runtime>(
    app: AppHandle<R>,
    session: String,
) -> Answer<Option<Picked>> {
    let folder = folder(&data(&app)?, &session)?;
    let dir = work_dir(&app)?;
    let (files, sounds) = (resolve_file_bridge(&app), resolve_sounds_bridge(&app));
    blocking(move || {
        sounds.ready()?;
        let mine = Waiting::new(session, work_file(&dir, "sound")?);
        import(files.as_ref(), &sounds, &folder, &mine, || free_space(&dir))
    })
    .await
}

/// Reads the copied file from end to end, and says what the note has to know about it. What is not
/// compressed is compressed on the way.
#[tauri::command]
pub async fn mobile_voice_import_prepare<R: Runtime>(
    app: AppHandle<R>,
    session: String,
) -> Answer<Prepared> {
    let folder = folder(&data(&app)?, &session)?;
    let bridge = resolve_sounds_bridge(&app);
    blocking(move || {
        bridge.ready()?;
        bridge.prepare(&folder)
    })
    .await
}

#[tauri::command]
pub async fn mobile_voice_import_state<R: Runtime>(app: AppHandle<R>) -> Answer<ImportState> {
    let bridge = resolve_sounds_bridge(&app);
    blocking(move || Ok(state(bridge.as_ref()))).await
}

fn state(bridge: &dyn NativeSoundsBridge) -> ImportState {
    let copying = lock(&IMPORTS).last().map(|i| size(&i.to));
    if let Some(done) = copying.filter(|n| *n > 0) {
        return ImportState {
            step: "copying",
            done,
            whole: 0,
        };
    }
    let now = bridge.progress();
    ImportState {
        step: "reading",
        done: now.done,
        whole: now.whole,
    }
}

/// Ends either step, also one that is only about to begin. The command that waits is rejected with
/// `stopped`, and the folder is the web side's to delete.
#[tauri::command]
pub async fn mobile_voice_import_stop<R: Runtime>(
    app: AppHandle<R>,
    session: String,
) -> Answer<()> {
    let folder = folder_of(&data(&app)?, &session)?;
    let bridge = resolve_sounds_bridge(&app);
    blocking(move || {
        stop(bridge.as_ref(), &session, &folder);
        Ok(())
    })
    .await
}

fn stop(bridge: &dyn NativeSoundsBridge, session: &str, folder: &Path) {
    let mut copying = false;
    for import in lock(&IMPORTS).iter().filter(|i| i.session == session) {
        import.stop.store(true, Ordering::SeqCst);
        copying = true;
    }
    if !copying {
        bridge.stop(folder);
    }
}

/// A sound of ours: in a session folder, or a copy of a note.
fn is_ours(file: &str) -> bool {
    let parts: Vec<&str> = file.split('/').collect();
    match parts[..] {
        ["voice", "open" | "build", name] => !matches!(name, "" | "." | ".."),
        ["voice", "sessions", session, "audio", name] => {
            is_session_id(session) && !matches!(name, "" | "." | "..")
        }
        _ => false,
    }
}

fn wav(
    bridge: &dyn NativeSoundsBridge,
    data: &Path,
    what: &SoundStretch,
    to: &Path,
) -> Answer<Vec<u8>> {
    let long = what.to_ms.saturating_sub(what.from_ms) > LONGEST_MS;
    if long || !is_ours(&what.file) || what.file.contains([':', '\\']) {
        return Err(SoundRefusal::Failed);
    }
    let played = bridge.play(data, what, to);
    let bytes = played.and_then(|()| fs::read(to).map_err(|_| SoundRefusal::Disk));
    let _ = fs::remove_file(to);
    bytes
}

/// A whole WAV file (one channel, 16 bits, 24 000 Hz) of a stretch of a sound, in times of that
/// sound. What lies behind its end is left out.
#[tauri::command]
pub async fn mobile_voice_sound<R: Runtime>(
    app: AppHandle<R>,
    file: String,
    at: Option<u64>,
    length: Option<u64>,
    from_ms: u64,
    to_ms: u64,
) -> Answer<Response> {
    let (data, dir) = (data(&app)?, work_dir(&app)?);
    let bridge = resolve_sounds_bridge(&app);
    let what = SoundStretch {
        file,
        at,
        length,
        from_ms,
        to_ms,
    };
    let bytes = blocking(move || {
        bridge.ready()?;
        wav(bridge.as_ref(), &data, &what, &work_file(&dir, "wav")?)
    })
    .await?;
    Ok(Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::{Receiver, Sender};
    use tauri_plugin_ieum_mobile::fs::{HostFileBridge, MockPickedDoc};
    use tauri_plugin_ieum_mobile::sounds::{Copies, HostSoundsBridge};

    /// The lists of what is going on are one for the whole program.
    static ONE: Mutex<()> = Mutex::new(());

    const MB: u64 = 1 << 20;

    fn phone(copies: Copies) -> Arc<HostSoundsBridge> {
        Arc::new(HostSoundsBridge {
            copies: Some(copies),
            ..HostSoundsBridge::default()
        })
    }

    /// A file of an app that takes its time: it comes when it is told to, long after nobody waits.
    fn slow(asked: Sender<()>, go: Receiver<()>) -> Copies {
        let go = Mutex::new(go);
        Arc::new(move |uri, to, _| {
            if uri == "content://a" {
                asked.send(()).unwrap();
                go.lock().unwrap().recv().unwrap();
            }
            fs::write(to, "sound").unwrap();
            Ok(5)
        })
    }

    fn picked_one() -> HostFileBridge {
        picked_at("content://a")
    }

    fn picked_at(uri: &str) -> HostFileBridge {
        let files = HostFileBridge::new();
        files.set_next_pick_open(MockPickedDoc {
            uri: uri.into(),
            name: "회의.m4a".into(),
            bytes: Vec::new(),
            writable: false,
            ephemeral: true,
        });
        files
    }

    fn note(dir: &Path) -> PathBuf {
        let folder = dir.join("voice/sessions/a");
        fs::create_dir_all(&folder).unwrap();
        folder
    }

    fn waits_until(what: impl Fn() -> bool) {
        for _ in 0..500 {
            if what() {
                return;
            }
            thread::sleep(Duration::from_millis(10));
        }
        panic!("it never came");
    }

    fn stretch(file: &str) -> SoundStretch {
        SoundStretch {
            file: file.into(),
            at: None,
            length: None,
            from_ms: 0,
            to_ms: 1_000,
        }
    }

    #[test]
    fn a_player_reaches_the_sounds_of_notes_and_nothing_else() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = HostSoundsBridge::default();
        *bridge.wav.lock().unwrap() = Some(b"RIFF".to_vec());
        let to = dir.path().join("x.wav");
        let ask = |what: &SoundStretch| wav(&bridge, dir.path(), what, &to);
        for file in [
            "voice/sessions/a-1/audio/0001.m4a",
            "voice/open/n.voicenote",
        ] {
            assert_eq!(ask(&stretch(file)).unwrap(), b"RIFF");
            assert!(!to.exists());
        }
        for file in [
            "voice/sessions/../audio/a",
            "voice/sessions/a/audio/..",
            "voice/sessions/a/note.json",
            "voice/models/x",
            "voice/open/",
            "/voice/open/x",
            "voice/open/c:x",
            "settings.json",
            "",
        ] {
            assert_eq!(ask(&stretch(file)), Err(SoundRefusal::Failed), "{file}");
        }
        let long = SoundStretch {
            to_ms: LONGEST_MS + 1,
            ..stretch("voice/open/n.voicenote")
        };
        assert_eq!(ask(&long), Err(SoundRefusal::Failed));
    }

    #[test]
    fn a_picked_file_goes_into_the_folder_of_its_note() {
        let _one = lock(&ONE);
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(folder(dir.path(), "a"), Err(SoundRefusal::Gone));
        assert_eq!(folder(dir.path(), "../a"), Err(SoundRefusal::Failed));
        let note = note(dir.path());
        assert_eq!(folder(dir.path(), "a").unwrap(), note);
        let sounds: Arc<dyn NativeSoundsBridge> = phone(Arc::new(|uri, to, spare| {
            // A recording ends by itself when less than 200 MB are free.
            assert!(uri == "content://a" && spare >= 500 * MB);
            fs::write(to, "sound").unwrap();
            Ok(5)
        }));
        let mine = Waiting::new(
            "a".into(),
            work_file(&dir.path().join("work"), "sound").unwrap(),
        );
        let free = || Some(SPARE + 100 * MB);
        let got = import(&picked_one(), &sounds, &note, &mine, free).unwrap();
        let name = "회의.m4a".to_owned();
        assert_eq!(got, Some(Picked { name, bytes: 5 }));
        assert_eq!(fs::read(note.join(PICKED)).unwrap(), b"sound");
        assert!(!mine.0.to.exists());
        drop(mine);
        assert!(lock(&IMPORTS).is_empty());
    }

    #[test]
    fn a_copy_that_nobody_wants_is_in_nobodys_way() {
        let _one = lock(&ONE);
        let dir = tempfile::tempdir().unwrap();
        let note = note(dir.path());
        let work = dir.path().join("work");
        let (asked, asks) = channel();
        let (go, goes) = channel();
        let host = phone(slow(asked, goes));
        let sounds: Arc<dyn NativeSoundsBridge> = host.clone();
        let free = || Some(SPARE + MB);
        let mine = Waiting::new("a".into(), work_file(&work, "sound").unwrap());
        let to = mine.0.to.clone();
        thread::scope(|scope| {
            let work = scope.spawn(|| import(&picked_one(), &sounds, &note, &mine, free));
            asks.recv().unwrap();
            stop(sounds.as_ref(), "a", &note);
            assert_eq!(work.join().unwrap(), Err(SoundRefusal::Stopped));
        });
        assert_eq!(*host.stopped.lock().unwrap(), [to.clone()]);
        drop(mine);
        // It has not come to its end, and the next file goes in all the same.
        let next = Waiting::new("b".into(), work_file(&work, "sound").unwrap());
        let got = import(&picked_at("content://b"), &sounds, &note, &next, free);
        assert!(got.unwrap().is_some());
        assert!(!to.exists());
        go.send(()).unwrap();
        drop(host);
        waits_until(|| Arc::strong_count(&sounds) == 1);
        assert_eq!(size_of_all(&work), 0, "it took itself away");
    }

    fn size_of_all(dir: &Path) -> u64 {
        let files = fs::read_dir(dir).into_iter().flatten().flatten();
        files.map(|f| size(&f.path())).sum()
    }

    #[test]
    fn a_wish_to_stop_is_never_too_early_or_too_late() {
        let _one = lock(&ONE);
        let dir = tempfile::tempdir().unwrap();
        let note = note(dir.path());
        let work = dir.path().join("work");
        let host = phone(Arc::new(|_, to, _| {
            fs::write(to, "sound").unwrap();
            // It comes while the last byte is written.
            stop(&HostSoundsBridge::default(), "a", Path::new(""));
            Ok(5)
        }));
        let sounds: Arc<dyn NativeSoundsBridge> = host.clone();
        let free = || Some(u64::MAX);
        let mine = Waiting::new("a".into(), work_file(&work, "sound").unwrap());
        let got = import(&picked_one(), &sounds, &note, &mine, free);
        assert_eq!(got, Err(SoundRefusal::Stopped));
        waits_until(|| size_of_all(&work) == 0);
        drop(mine);
        // While the person picks.
        let mine = Waiting::new("a".into(), work_file(&work, "sound").unwrap());
        stop(sounds.as_ref(), "a", &note);
        let got = import(&picked_one(), &sounds, &note, &mine, free);
        assert_eq!(got, Err(SoundRefusal::Stopped));
        assert!(!note.join(PICKED).exists());
        drop(mine);
        // Between the two steps and later it is for the library, which keeps it for that folder.
        host.stopped.lock().unwrap().clear();
        stop(sounds.as_ref(), "a", &note);
        assert_eq!(*host.stopped.lock().unwrap(), [note]);
    }

    #[test]
    fn a_copy_says_what_was_wrong() {
        let _one = lock(&ONE);
        let dir = tempfile::tempdir().unwrap();
        let note = note(dir.path());
        let try_one = |answer: SoundRefusal, free: u64| {
            let sounds: Arc<dyn NativeSoundsBridge> = phone(Arc::new(move |_, to, _| {
                fs::write(to, "a part").unwrap();
                Err(answer)
            }));
            let to = work_file(&dir.path().join("work"), "sound").unwrap();
            let mine = Waiting::new("a".into(), to);
            let got = import(&picked_one(), &sounds, &note, &mine, || Some(free)).unwrap_err();
            assert!(!mine.0.to.exists());
            got
        };
        assert_eq!(try_one(SoundRefusal::Disk, MB), SoundRefusal::Disk);
        assert_eq!(try_one(SoundRefusal::Gone, SPARE + MB), SoundRefusal::Gone);
        assert_eq!(try_one(SoundRefusal::Gone, SPARE - 1), SoundRefusal::Disk);
        // Nothing is opened in a build without voice notes, and nothing is asked.
        let without: Arc<dyn NativeSoundsBridge> = Arc::new(HostSoundsBridge::default());
        let mine = Waiting::new("a".into(), dir.path().join("x"));
        let got = import(&picked_one(), &without, &note, &mine, || Some(u64::MAX));
        assert_eq!(got, Err(SoundRefusal::NotAvailable));
    }

    #[test]
    fn the_state_says_which_step_it_is() {
        let _one = lock(&ONE);
        let dir = tempfile::tempdir().unwrap();
        let to = dir.path().join("copy");
        let bridge = HostSoundsBridge::default();
        let mine = Waiting::new("a".into(), to.clone());
        assert_eq!(state(&bridge).done, 0);
        fs::write(&to, "1234567").unwrap();
        let now = state(&bridge);
        assert_eq!((now.step, now.done, now.whole), ("copying", 7, 0));
        drop(mine);
        assert_eq!(state(&bridge).step, "reading");
    }
}
