//! Note files: the person's documents, the copies that are read, and how a new one is put together.
//!
//! A document of another app cannot be exchanged for a new one: it is emptied and written anew, and an
//! app that dies meanwhile leaves half of it, with the only sound there was. So the new note lies whole
//! in `voice/open`, and `voice/unwritten.json` says where it goes, before the document is touched, and
//! both stay until the document was read back and is the same. What was cut short is finished when the
//! app starts or the note is opened ([`Notes::finish`]). When that cannot be, the note is read from
//! what lies here (`behind`) until the person has put it somewhere else.

use super::{failed, refused, sync_folder_of, write_whole};
use crate::error::{MobileErrorCode, MobileResult};
use crate::storage::{MobileDocFormat, MobileDocSession, MobileFileService, map_fs_error};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use flate2::Crc;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, TryLockError, mpsc};
use std::time::{Duration, Instant};
use tauri_plugin_ieum_mobile::fs::{NativeFileBridge, PickedFile, write_new_uri_from_file};
use tauri_plugin_ieum_mobile::recorder::is_session_id;

/// At most this much goes to the web view at once.
const PIECE: u64 = 1 << 20;

/// A copy of a note file. `file` lies in the app's data, like the names the engine is given.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteCopy {
    /// Names the document, in this app only.
    pub key: String,
    pub name: String,
    pub file: String,
    pub size: u64,
    /// The document could not be written to its end: all of the note is only here.
    pub behind: bool,
}

/// A document that is being written. `file` is all that it will be, `old` all that it was.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Unwritten {
    uri: String,
    name: String,
    file: String,
    /// Null for a new document.
    old: Option<String>,
}

/// A note whose document could not be written to its end.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Behind {
    pub key: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Place {
    uri: String,
    pub name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Compared {
    Same,
    Changed,
    Gone,
}

pub struct Notes {
    /// The app's data.
    data: PathBuf,
    service: Arc<MobileFileService>,
    /// Where the person wants a new note, until it is written there.
    picked: Mutex<HashMap<String, PickedFile>>,
    places: Mutex<()>,
    unwritten: Mutex<()>,
    /// One writer at a time for each document; others do not wait for a cloud that does not answer.
    writers: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    /// Files of a write that is not in `unwritten.json` yet.
    held: Arc<Mutex<HashSet<String>>>,
    /// How long opening a note waits for its document, in milliseconds. A cloud may not answer.
    patience_ms: AtomicU64,
}

impl Notes {
    pub fn new(data: &Path, service: Arc<MobileFileService>) -> Self {
        Self {
            data: data.to_path_buf(),
            service,
            picked: Mutex::default(),
            places: Mutex::default(),
            unwritten: Mutex::default(),
            writers: Mutex::default(),
            held: Arc::default(),
            patience_ms: AtomicU64::new(PATIENCE.as_millis() as u64),
        }
    }

    /// A file of ours that may be read: a copy, one that is being put together, or a sound.
    fn inside(&self, file: &str) -> MobileResult<PathBuf> {
        let path = Path::new(file);
        let plain = path.components().all(|c| matches!(c, Component::Normal(_)));
        let parts: Vec<&str> = file.split('/').collect();
        let ours = match parts[..] {
            ["voice", "open" | "build", _] => true,
            ["voice", "sessions", session, "audio", _] => is_session_id(session),
            _ => false,
        };
        if plain && ours && !file.contains([':', '\\']) {
            Ok(self.data.join(path))
        } else {
            Err(refused("mobile.voice.notAFile"))
        }
    }

    fn fresh(&self, folder: &str) -> MobileResult<(String, PathBuf)> {
        let dir = self.data.join("voice").join(folder);
        fs::create_dir_all(&dir).map_err(failed)?;
        let name = format!("{}.voicenote", uuid::Uuid::new_v4());
        Ok((format!("voice/{folder}/{name}"), dir.join(name)))
    }

    // ---- which document a key means --------------------------------------------

    fn places_file(&self) -> PathBuf {
        self.data.join("voice/places.json")
    }

    fn read_places(&self) -> HashMap<String, Place> {
        fs::read(self.places_file())
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    /// The names of the note files this app has seen, by their keys.
    pub fn names(&self) -> HashMap<String, String> {
        let _one = self.places.lock().unwrap();
        let places = self.read_places();
        places.into_iter().map(|(key, p)| (key, p.name)).collect()
    }

    fn remember(&self, key: &str, uri: &str, name: &str) -> MobileResult<()> {
        let _one = self.places.lock().unwrap();
        let mut places = self.read_places();
        let place = Place {
            uri: uri.to_owned(),
            name: name.to_owned(),
        };
        if places.get(key) == Some(&place) {
            return Ok(());
        }
        places.insert(key.to_owned(), place);
        fs::create_dir_all(self.data.join("voice")).map_err(failed)?;
        let json = serde_json::to_vec(&places).map_err(|e| failed(e.into()))?;
        write_whole(&self.places_file(), &json)
    }

    fn place(&self, key: &str) -> MobileResult<Place> {
        let _one = self.places.lock().unwrap();
        self.read_places()
            .remove(key)
            .ok_or_else(|| refused("mobile.voice.gone"))
    }

    /// Whether the document is still there, as far as the app may know.
    pub fn exists(&self, key: &str) -> bool {
        if self.read_unwritten().contains_key(key) {
            return true;
        }
        self.place(key)
            .is_ok_and(|place| self.service.bridge().open_persistent_uri(&place.uri).is_ok())
    }

    // ---- reading ---------------------------------------------------------------

    /// Copies the document of a session that is being opened, to read from.
    pub fn open(&self, session_id: &str) -> MobileResult<NoteCopy> {
        let (session, uri) = self.service.session_place(session_id)?;
        if let (Some(uri), false) = (&uri, session.ephemeral) {
            self.remember(&session.doc_key, uri, &session.name)?;
        }
        if let Some(behind) = self.finish(&session.doc_key, self.patience())? {
            return Ok(behind);
        }
        let (file, path) = self.fresh("open")?;
        let size = self.service.copy_session_to_file(session_id, &path)?;
        Ok(NoteCopy {
            key: session.doc_key,
            name: session.name,
            file,
            size,
            behind: false,
        })
    }

    /// Copies a document that is known, open or not.
    pub fn copy(&self, key: &str) -> MobileResult<NoteCopy> {
        if let Some(behind) = self.finish(key, self.patience())? {
            return Ok(behind);
        }
        let place = self.place(key)?;
        let (file, path) = self.fresh("open")?;
        let bridge = self.service.bridge();
        let size = bridge
            .copy_uri_to_file(&place.uri, &path)
            .map_err(map_fs_error)?;
        Ok(NoteCopy {
            key: key.to_owned(),
            name: place.name,
            file,
            size,
            behind: false,
        })
    }

    /// Whether the document is still what the copy is. One that was cut short is what it was before, or
    /// would be: it was this app that cut it.
    pub fn compare(&self, key: &str, file: &str) -> MobileResult<Compared> {
        let ours = self.inside(file)?;
        if let Some(cut) = self.read_unwritten().remove(key) {
            for known in [Some(cut.file), cut.old].into_iter().flatten() {
                if same_bytes(&ours, &self.data.join(known)).unwrap_or(false) {
                    return Ok(Compared::Same);
                }
            }
            return Ok(Compared::Changed);
        }
        let place = self.place(key)?;
        let bridge = self.service.bridge();
        let (_, path) = self.fresh("open")?;
        let copied = bridge.copy_uri_to_file(&place.uri, &path);
        let same = copied.is_ok() && same_bytes(&ours, &path).map_err(failed)?;
        let _ = fs::remove_file(&path);
        match copied {
            Ok(_) if same => Ok(Compared::Same),
            Ok(_) => Ok(Compared::Changed),
            Err(_) if bridge.open_persistent_uri(&place.uri).is_err() => Ok(Compared::Gone),
            Err(e) => Err(map_fs_error(e)),
        }
    }

    pub fn bytes(&self, file: &str, at: u64, length: u64) -> MobileResult<String> {
        if length > PIECE {
            return Err(refused("mobile.voice.tooMuch"));
        }
        let mut bytes = Vec::with_capacity(length as usize);
        part(&self.inside(file)?, at, length)
            .and_then(|mut part| part.read_to_end(&mut bytes))
            .map_err(failed)?;
        Ok(B64.encode(bytes))
    }

    /// The CRC-32 of a part of a file, so that sound is compared without leaving its place.
    pub fn checksum(&self, file: &str, at: u64, length: u64) -> MobileResult<u32> {
        through(
            part(&self.inside(file)?, at, length).map_err(failed)?,
            io::sink(),
        )
    }

    pub fn size(&self, file: &str) -> MobileResult<u64> {
        let meta = fs::metadata(self.inside(file)?).map_err(failed)?;
        Ok(meta.len())
    }

    /// Copies nobody reads any more. What is named stays, and what a document is still written from.
    pub fn forget(&self, keep: &[String]) {
        let held = self.held.lock().unwrap();
        let unwritten = self.read_unwritten();
        let mut keep: HashSet<&str> = keep.iter().map(String::as_str).collect();
        keep.extend(held.iter().map(String::as_str));
        for cut in unwritten.values() {
            keep.insert(&cut.file);
            keep.extend(cut.old.as_deref());
        }
        for folder in ["open", "build"] {
            let dir = self.data.join("voice").join(folder);
            for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
                let name = format!("voice/{folder}/{}", entry.file_name().to_string_lossy());
                if !keep.contains(name.as_str()) {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
    }

    // ---- writing ---------------------------------------------------------------

    /// Begins a note file. What is added goes to its end.
    pub fn build(&self) -> MobileResult<String> {
        let (file, path) = self.fresh("build")?;
        File::create_new(path).map_err(failed)?;
        Ok(file)
    }

    fn end_of(&self, build: &str) -> MobileResult<File> {
        if !build.starts_with("voice/build/") {
            return Err(refused("mobile.voice.notAFile"));
        }
        let path = self.inside(build)?;
        OpenOptions::new().append(true).open(path).map_err(failed)
    }

    pub fn add(&self, build: &str, bytes_base64: &str) -> MobileResult<()> {
        let bytes = B64
            .decode(bytes_base64)
            .map_err(|_| refused("mobile.decode.base64"))?;
        self.end_of(build)?.write_all(&bytes).map_err(failed)
    }

    /// Adds a part of another of our files.
    pub fn add_part(&self, build: &str, file: &str, at: u64, length: u64) -> MobileResult<u32> {
        let from = part(&self.inside(file)?, at, length).map_err(failed)?;
        through(from, self.end_of(build)?)
    }

    /// Asks where a new note is to go, or gives null when the person thinks better of it.
    pub fn pick(&self, name: &str) -> MobileResult<Option<NoteCopy>> {
        let format = MobileDocFormat::Voicenote;
        let picked = match self.service.bridge().create_save_file(name, format.mime()) {
            Ok(picked) => picked,
            Err(e) => {
                let e = map_fs_error(e);
                return match e.code {
                    MobileErrorCode::UserCancelled => Ok(None),
                    _ => Err(e),
                };
            }
        };
        let key = crate::storage::persistent_doc_key(&picked.uri);
        let name = picked.name.clone();
        self.picked.lock().unwrap().insert(key.clone(), picked);
        let (file, size) = (String::new(), 0);
        Ok(Some(NoteCopy {
            key,
            name,
            file,
            size,
            behind: false,
        }))
    }

    fn unwritten_file(&self) -> PathBuf {
        self.data.join("voice/unwritten.json")
    }

    fn read_unwritten(&self) -> HashMap<String, Unwritten> {
        fs::read(self.unwritten_file())
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    /// On the disk when this returns. Null: the document is as it should be, or nothing to wait for.
    fn note_down(&self, key: &str, cut: Option<&Unwritten>) -> MobileResult<()> {
        let _one = self.unwritten.lock().unwrap();
        let mut all = self.read_unwritten();
        let known = match cut {
            Some(cut) => all.insert(key.to_owned(), cut.clone()),
            None => all.remove(key),
        };
        if known.as_ref() == cut {
            return Ok(());
        }
        let json = serde_json::to_vec(&all).map_err(|e| failed(e.into()))?;
        write_whole(&self.unwritten_file(), &json)
    }

    fn writer(&self, key: &str) -> Arc<Mutex<()>> {
        let mut writers = self.writers.lock().unwrap();
        writers.entry(key.to_owned()).or_default().clone()
    }

    /// Puts a finished note file in the place of the document, which is read back and compared before
    /// this returns. Otherwise the old one is put back; when even that is not possible, the refusal is
    /// `cutShort`. The build then is the copy to read from.
    pub fn write(&self, key: &str, build: &str) -> MobileResult<NoteCopy> {
        let end = self.end_of(build)?;
        end.sync_all().map_err(failed)?;
        let size = end.metadata().map_err(failed)?.len();
        drop(end);
        let writer = self.writer(key);
        let _one = writer.lock().unwrap();
        // It stays picked until it is written, so that the person is not asked again.
        let picked = self.picked.lock().unwrap().get(key).cloned();
        let (uri, name) = match &picked {
            Some(picked) => (picked.uri.clone(), picked.name.clone()),
            None => {
                let place = self.place(key)?;
                (place.uri, place.name)
            }
        };
        let (file, path) = self.fresh("open")?;
        let (old, old_path) = self.fresh("open")?;
        let held = Held::new(&self.held, [&file, &old]);
        fs::rename(self.inside(build)?, &path).map_err(failed)?;
        let written = (|| {
            let old = match self.read_unwritten().remove(key) {
                // What lies there now is half of something, and this is what it was before that.
                Some(cut) => {
                    let ours: Vec<&String> = [&cut.file].into_iter().chain(&cut.old).collect();
                    if self.is_there(&uri, &ours) == There::Other {
                        return Err(refused("mobile.voice.cutShort"));
                    }
                    cut.old
                }
                None => self.take_old(&uri, picked.is_some(), &old_path)?.then_some(old),
            };
            sync_folder_of(&path).map_err(failed)?;
            let cut = Unwritten { uri, name, file, old };
            self.note_down(key, Some(&cut))?;
            self.put(key, &cut)?;
            Ok(cut)
        })();
        drop(held);
        match written {
            Ok(Unwritten { name, file, .. }) => Ok(NoteCopy {
                key: key.to_owned(),
                name,
                file,
                size,
                behind: false,
            }),
            Err(e) => {
                if self.read_unwritten().contains_key(key) {
                    return Err(refused("mobile.voice.cutShort"));
                }
                let _ = fs::remove_file(&old_path);
                let _ = fs::rename(&path, self.inside(build)?);
                Err(e)
            }
        }
    }

    /// Copies what the document is before it is written. False: it is a new one, with nothing in it. One
    /// that was picked may be an old one all the same, but a new one can refuse to be read.
    fn take_old(&self, uri: &str, is_picked: bool, path: &Path) -> MobileResult<bool> {
        let bridge = self.service.bridge();
        if !is_picked && !bridge.open_persistent_uri(uri).map_err(map_fs_error)?.writable {
            return Err(refused("mobile.voice.readOnly"));
        }
        match bridge.copy_uri_to_file(uri, path) {
            Err(e) if !is_picked => return Err(map_fs_error(e)),
            Err(_) | Ok(0) if is_picked => {
                let _ = fs::remove_file(path);
                return Ok(false);
            }
            _ => {}
        }
        let file = OpenOptions::new().write(true).open(path);
        file.and_then(|file| file.sync_all()).map_err(failed)?;
        Ok(true)
    }

    /// Writes the document that `unwritten.json` tells of, and crosses it out when the document is whole,
    /// be it the new one or, with an error, the old one.
    fn put(&self, key: &str, cut: &Unwritten) -> MobileResult<()> {
        let bridge = self.service.bridge().as_ref();
        let work = self.service.write_work_dir()?;
        let write = |file: &str| write_new_uri_from_file(bridge, &cut.uri, &self.data.join(file), &work);
        let written = write(&cut.file);
        let whole = match (&written, &cut.old) {
            (Ok(()), _) => {
                self.remember(key, &cut.uri, &cut.name)?;
                true
            }
            // Its sound still lies where it was: it goes into a file for the first time.
            (Err(_), None) => true,
            (Err(_), Some(old)) => {
                self.is_there(&cut.uri, &[old]) == There::Same || write(old).is_ok()
            }
        };
        if whole {
            self.note_down(key, None)?;
            if let Some(old) = &cut.old {
                let _ = fs::remove_file(self.data.join(old));
            }
        }
        written.map_err(map_fs_error)
    }

    /// What is in a document, next to files of ours.
    fn is_there(&self, uri: &str, ours: &[&String]) -> There {
        let Ok((name, path)) = self.fresh("open") else {
            return There::Unknown;
        };
        let _held = Held::new(&self.held, [&name]);
        let ours: Vec<PathBuf> = ours.iter().map(|file| self.data.join(file)).collect();
        compare_with(self.service.bridge().as_ref(), uri, &ours, &path)
    }

    /// The same, as long as there is time: `None` when the document did not come by then.
    fn is_there_before(&self, until: Instant, uri: &str, ours: &[&String]) -> Option<There> {
        let Ok((name, path)) = self.fresh("open") else {
            return Some(There::Unknown);
        };
        let (bridge, held, uri) = (self.service.bridge().clone(), self.held.clone(), uri.to_owned());
        let ours: Vec<PathBuf> = ours.iter().map(|file| self.data.join(file)).collect();
        let (told, answer) = mpsc::channel();
        // It is left to itself when it takes too long: a copy cannot be called off.
        std::thread::spawn(move || {
            let _held = Held::new(&held, [&name]);
            let _ = told.send(compare_with(bridge.as_ref(), &uri, &ours, &path));
        });
        answer.recv_timeout(until.saturating_duration_since(Instant::now())).ok()
    }

    #[cfg(test)]
    pub fn set_patience(&self, patience: Duration) {
        self.patience_ms.store(patience.as_millis() as u64, Ordering::Relaxed);
    }

    fn patience(&self) -> Duration {
        Duration::from_millis(self.patience_ms.load(Ordering::Relaxed))
    }

    /// Goes on with a write that was cut short. Gives the copy to read from when that is not possible,
    /// or somebody else has changed the document since, whose version is not written over.
    /// A document that does not come in `patience`, like one in a cloud without a network, is not waited
    /// for; neither is another opening that is still waiting for it.
    fn finish(&self, key: &str, patience: Duration) -> MobileResult<Option<NoteCopy>> {
        let until = Instant::now() + patience;
        let Some(cut) = self.read_unwritten().remove(key) else {
            return Ok(None);
        };
        let Ok(meta) = fs::metadata(self.data.join(&cut.file)) else {
            if let Some(_one) = lock_before(until, &self.writer(key)) {
                self.note_down(key, None)?;
            }
            return Ok(None);
        };
        let ours: Vec<&String> = [&cut.file].into_iter().chain(&cut.old).collect();
        let there = self.is_there_before(until, &cut.uri, &ours);
        let writer = self.writer(key);
        if let Some(_one) = there.and_then(|_| lock_before(until, &writer)) {
            // Somebody else may have finished it meanwhile, or written it anew.
            if self.read_unwritten().get(key) == Some(&cut) {
                if matches!(there, Some(There::Same | There::Part)) {
                    let _ = self.put(key, &cut);
                } else if cut.old.is_none() {
                    self.note_down(key, None)?;
                }
            }
        }
        if !self.read_unwritten().contains_key(key) {
            return Ok(None);
        }
        Ok(Some(NoteCopy {
            key: key.to_owned(),
            name: cut.name,
            file: cut.file,
            size: meta.len(),
            behind: true,
        }))
    }

    /// Once, when the app starts. Gives the notes that still could not be written.
    pub fn finish_all(&self) -> Vec<Behind> {
        let keys: Vec<String> = self.read_unwritten().into_keys().collect();
        // Nobody waits for this, yet it holds those who open such a note.
        let patience = self.patience() * 4;
        let left = keys.into_iter().filter_map(|key| self.finish(&key, patience).ok()?);
        left.map(|NoteCopy { key, name, .. }| Behind { key, name }).collect()
    }

    /// The person has put all of the note somewhere else, so the document stays as it is.
    pub fn let_go(&self, key: &str) -> MobileResult<()> {
        let writer = self.writer(key);
        let _one = writer.lock().unwrap();
        self.note_down(key, None)
    }

    /// Hands a finished note file to another app under `name`. The document stays as it is.
    pub fn share(&self, build: &str, name: &str) -> MobileResult<()> {
        self.end_of(build)?.sync_all().map_err(failed)?;
        let bridge = self.service.bridge();
        let dirs = bridge.native_dirs().map_err(|_| refused("mobile.voice.disk"))?;
        let dir = dirs
            .share_temp_dir
            .join(format!("voice-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).map_err(failed)?;
        let name = Path::new(name)
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("voice.voicenote");
        let copy = dir.join(name);
        fs::rename(self.inside(build)?, &copy).map_err(failed)?;
        // Subtitles are no document of the app's.
        let mime = MobileDocFormat::from_known_name(name)
            .map_or("application/x-subrip", MobileDocFormat::mime);
        bridge
            .share_file_from_path(&copy, name, mime)
            .map_err(map_fs_error)
    }

    /// The session goes on in the new document.
    pub fn saved_as(&self, session_id: &str, key: &str) -> MobileResult<MobileDocSession> {
        let picked = self.picked.lock().unwrap().remove(key);
        let picked = picked.ok_or_else(|| refused("mobile.voice.gone"))?;
        self.service.saved_as(session_id, picked)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum There {
    Same,
    /// The beginning of it, or nothing at all.
    Part,
    Other,
    /// It cannot be read.
    Unknown,
}

/// How long opening a note waits for its document.
const PATIENCE: Duration = Duration::from_secs(15);

fn lock_before(until: Instant, lock: &Mutex<()>) -> Option<MutexGuard<'_, ()>> {
    loop {
        match lock.try_lock() {
            Ok(one) => return Some(one),
            Err(TryLockError::Poisoned(e)) => return Some(e.into_inner()),
            Err(TryLockError::WouldBlock) if Instant::now() >= until => return None,
            Err(TryLockError::WouldBlock) => std::thread::sleep(Duration::from_millis(20)),
        }
    }
}

/// Copies the document to `path` and compares it with our files. The copy goes again.
fn compare_with(bridge: &dyn NativeFileBridge, uri: &str, ours: &[PathBuf], path: &Path) -> There {
    let there = if bridge.copy_uri_to_file(uri, path).is_err() {
        There::Unknown
    } else {
        let mut there = There::Other;
        for file in ours {
            match begins_with(file, path) {
                Ok(Some(true)) => {
                    there = There::Same;
                    break;
                }
                Ok(Some(false)) => there = There::Part,
                _ => {}
            }
        }
        there
    };
    let _ = fs::remove_file(path);
    there
}

/// Files that `forget` leaves alone as long as this lives.
struct Held {
    all: Arc<Mutex<HashSet<String>>>,
    files: Vec<String>,
}

impl Held {
    fn new<const N: usize>(all: &Arc<Mutex<HashSet<String>>>, files: [&String; N]) -> Self {
        let files: Vec<String> = files.into_iter().cloned().collect();
        all.lock().unwrap().extend(files.iter().cloned());
        Self { all: all.clone(), files }
    }
}

impl Drop for Held {
    fn drop(&mut self) {
        if let Ok(mut all) = self.all.lock() {
            all.retain(|file| !self.files.contains(file));
        }
    }
}

fn part(path: &Path, at: u64, length: u64) -> io::Result<io::Take<File>> {
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    if at.checked_add(length).is_none_or(|end| end > size) {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    file.seek(SeekFrom::Start(at))?;
    Ok(file.take(length))
}

fn through(mut from: impl Read, mut to: impl Write) -> MobileResult<u32> {
    let mut crc = Crc::new();
    let mut some = vec![0; 1 << 16];
    loop {
        let n = from.read(&mut some).map_err(failed)?;
        if n == 0 {
            break;
        }
        crc.update(&some[..n]);
        to.write_all(&some[..n]).map_err(failed)?;
    }
    Ok(crc.sum())
}

fn same_bytes(a: &Path, b: &Path) -> io::Result<bool> {
    Ok(begins_with(a, b)? == Some(true))
}

/// Whether `whole` begins with everything that is in `part`, and then whether that is all of it.
fn begins_with(whole: &Path, part: &Path) -> io::Result<Option<bool>> {
    let (there, all) = (fs::metadata(part)?.len(), fs::metadata(whole)?.len());
    if there > all {
        return Ok(None);
    }
    let (mut whole, mut part) = (File::open(whole)?, File::open(part)?);
    let (mut x, mut y) = (vec![0; 1 << 16], vec![0; 1 << 16]);
    loop {
        let n = part.read(&mut x)?;
        if n == 0 {
            return Ok(Some(there == all));
        }
        whole.read_exact(&mut y[..n])?;
        if x[..n] != y[..n] {
            return Ok(None);
        }
    }
}
