//! The models, the same files as on a computer (`packages/speech/src/models.ts`),
//! and the small speech detector that a computer gets with the installer. Each is
//! pinned by the commit it is in and by its hash. The platform side fetches them
//! into `<file>.part` and goes on there after a break; what does not hash to the
//! pinned value is never used.

use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use serde_json::{Value, json};
use sha2::{Digest, Sha256};

pub struct Model {
    pub file: &'static str,
    /// Without `https://huggingface.co/handy-computer/`.
    place: &'static str,
    /// There is a copy at [`MIRROR`], asked when the first place does not answer.
    mirrored: bool,
    pub bytes: u64,
    pub sha256: &'static str,
}

pub const TRANSCRIBE: Model = Model {
    file: "cohere-transcribe-2.0-nano-Q5_K_M.gguf",
    place: "cohere-transcribe-2.0-nano-gguf/resolve/e964315c3683c5c767418452ccce0819f455ac11",
    mirrored: true,
    bytes: 385_788_960,
    sha256: "b4777c482d026ef4f9b9df26692e41abf0a214cf4324ebbee86756e97c16286f",
};
pub const DIARIZE: Model = Model {
    file: "Nemotron-3-Diarization-Q8_0.gguf",
    place: "Nemotron-3-Diarization-gguf/resolve/dfb4385f5adcd8a108821404b787dbf3835b4590",
    mirrored: true,
    bytes: 108_664_384,
    sha256: "8bb6dbb3de10c94f2b413e83e0219f6a7c4a86e3a9be3074e2b46e17b9770028",
};
/// Silero VAD (MIT), as in `vendor/speech-kit/kit.json`.
pub const DETECT: Model = Model {
    file: "silero-vad-v6.2-F32.gguf",
    place: "silero-vad-v6.2-gguf/resolve/a9b2d61c20ae4ddf3644edb34969e8185a485448",
    mirrored: true,
    bytes: 1_241_056,
    sha256: "0d871a800c420fdd5d1b17a3aea4296d1c39608f0ff4a9295eb76457eb1c88e6",
};
const ALL: [&Model; 3] = [&DETECT, &DIARIZE, &TRANSCRIBE];
/// The copies, as on a computer.
const MIRROR: &str =
    "https://github.com/pblsketch/ieumoffice-models/releases/download/voice-models-1";

/// The languages the transcription model knows, as the engine reports them.
const LANGUAGES: [&str; 14] = [
    "en", "fr", "de", "it", "es", "pt", "el", "nl", "pl", "zh", "ja", "ko", "vi", "ar",
];

/// The model's code for a language of the app or a note (`zh-TW` is `zh`), or
/// `None` when the model does not know it and for `auto`.
pub fn language(code: &str) -> Option<&'static str> {
    let base = code.split(['-', '_']).next()?.to_lowercase();
    LANGUAGES.into_iter().find(|known| *known == base)
}

/// What a note says about the models it was written down with.
pub fn names() -> Value {
    let name = |m: &Model| json!({ "file": m.file, "sha256": m.sha256 });
    json!({ "transcribe": name(&TRANSCRIBE), "diarize": name(&DIARIZE) })
}

fn size(path: &Path) -> Option<u64> {
    fs::metadata(path)
        .ok()
        .filter(fs::Metadata::is_file)
        .map(|m| m.len())
}

/// What became of a fetched file, and what to do next. The phones get the number.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(i32)]
pub enum Accepted {
    Taken = 0,
    /// It was not the right one, and is gone: the next place is asked.
    Next = 1,
    /// It was the right one, and could not be put in its place: the disk.
    Unwritten = 2,
    /// It was not the right one, and had gone on from bytes that were there before. Those may be
    /// another place's, or wrong themselves: the same place once more, from nothing.
    Again = 3,
    /// It came wrong twice: nothing more is asked.
    Damaged = 4,
}

/// How many times a model came wrong, as on a computer: for each model.
const TRIES: u32 = 2;

#[derive(Default)]
struct Tally {
    file: &'static str,
    wrong: u32,
    again: bool,
}

pub struct Models {
    folder: PathBuf,
    tally: Mutex<Tally>,
}

impl Models {
    pub fn new(voice: &Path) -> Self {
        Self {
            folder: voice.join("models"),
            tally: Mutex::default(),
        }
    }

    /// The file, if it is there. It was checked when it came.
    pub fn find(&self, model: &Model) -> Option<PathBuf> {
        let path = self.folder.join(model.file);
        (size(&path) == Some(model.bytes)).then_some(path)
    }

    fn part(&self, model: &Model) -> PathBuf {
        self.folder.join(format!("{}.part", model.file))
    }

    /// `{ready, bytes, have, missing: [{url, mirror, part, file, bytes, have}]}`. `mirror` is asked
    /// only when `url` does not answer, and is empty where there is none. Makes the folder `part` lies in.
    pub fn state(&self) -> Value {
        let _ = fs::create_dir_all(&self.folder);
        let mut have = 0;
        let mut missing = Vec::new();
        for model in ALL {
            if self.find(model).is_some() {
                have += model.bytes;
                continue;
            }
            let part = self.part(model);
            let mut begun = size(&part).unwrap_or(0);
            if begun > model.bytes {
                let _ = fs::remove_file(&part);
                begun = 0;
            }
            have += begun;
            missing.push(json!({
                "url": format!(
                    "https://huggingface.co/handy-computer/{}/{}", model.place, model.file
                ),
                "mirror": if model.mirrored {
                    format!("{MIRROR}/{}", model.file)
                } else {
                    String::new()
                },
                "part": part,
                "file": model.file,
                "bytes": model.bytes,
                "have": begun,
            }));
        }
        let bytes: u64 = ALL.iter().map(|m| m.bytes).sum();
        json!({ "ready": missing.is_empty(), "bytes": bytes, "have": have, "missing": missing })
    }

    /// A download begins: what came wrong before counts no more, as each time on a computer.
    pub fn begin(&self) {
        *self.tally.lock().unwrap_or_else(PoisonError::into_inner) = Tally::default();
    }

    /// Takes a fetched file into use. `went_on`: what is there went on from bytes that were there
    /// before this was fetched.
    pub fn accept(&self, file: &str, went_on: bool) -> Accepted {
        let Some(model) = ALL.into_iter().find(|m| m.file == file) else {
            return Accepted::Damaged;
        };
        let Some(right) = self.check(model) else {
            return Accepted::Unwritten;
        };
        let mut tally = self.tally.lock().unwrap_or_else(PoisonError::into_inner);
        if tally.file != model.file {
            *tally = Tally {
                file: model.file,
                ..Tally::default()
            };
        }
        if right {
            *tally = Tally::default();
            Accepted::Taken
        } else if went_on && !tally.again {
            tally.again = true;
            Accepted::Again
        } else {
            tally.wrong += 1;
            if tally.wrong >= TRIES {
                // Asked again later, it begins anew.
                *tally = Tally::default();
                Accepted::Damaged
            } else {
                Accepted::Next
            }
        }
    }

    /// Whether it was the right one: it is in its place then. A wrong one is gone. `None`: right,
    /// and the disk would not take it.
    fn check(&self, model: &Model) -> Option<bool> {
        let part = self.part(model);
        let right = size(&part) == Some(model.bytes)
            && hash(&part).is_ok_and(|found| found == model.sha256);
        if !right {
            let _ = fs::remove_file(&part);
            return Some(false);
        }
        fs::rename(&part, self.folder.join(model.file))
            .ok()
            .map(|()| true)
    }

    /// Looks again at a model the engine would not take. One that went bad is deleted, so that it is
    /// fetched again. `true`: it was bad.
    pub fn drop_damaged(&self, model: &Model) -> bool {
        let path = self.folder.join(model.file);
        let bad = hash(&path).is_ok_and(|found| found != model.sha256);
        bad && fs::remove_file(&path).is_ok()
    }

    /// Deletes all of it, also what is only half there.
    pub fn remove(&self) -> bool {
        let gone = |path: PathBuf| !path.exists() || fs::remove_file(path).is_ok();
        ALL.into_iter()
            .all(|m| gone(self.part(m)) & gone(self.folder.join(m.file)))
    }
}

fn hash(path: &Path) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hash = Sha256::new();
    let mut bytes = vec![0; 1 << 20];
    loop {
        let n = file.read(&mut bytes)?;
        if n == 0 {
            break;
        }
        hash.update(&bytes[..n]);
    }
    Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pins_are_those_of_the_computer() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../../..");
        let computer = fs::read_to_string(root.join("packages/speech/src/models.ts")).unwrap();
        for model in [TRANSCRIBE, DIARIZE] {
            let url = format!("/{}/{}'", model.place, model.file);
            let bytes = format!("bytes: {},", model.bytes);
            let mirror = format!("'{MIRROR}/{}'", model.file);
            for pin in [url.as_str(), &bytes, model.sha256, &mirror] {
                assert!(computer.contains(pin), "{pin}");
            }
        }
        for language in LANGUAGES {
            assert!(computer.contains(&format!("'{language}',")));
        }
        let kit = fs::read_to_string(root.join("vendor/speech-kit/kit.json")).unwrap();
        assert!(kit.contains(&format!("/{}/{}\"", DETECT.place, DETECT.file)));
    }

    #[test]
    fn a_language_is_known_by_its_first_part() {
        assert_eq!(language("zh-TW"), Some("zh"));
        assert_eq!(language("KO"), Some("ko"));
        assert_eq!(language("auto"), None);
        assert_eq!(language("tr"), None);
    }

    #[test]
    fn says_what_comes_after_a_wrong_file_for_each_model_on_its_own() {
        let dir = tempfile::tempdir().unwrap();
        let models = Models::new(dir.path());
        fs::create_dir_all(&models.folder).unwrap();
        let wrong = |model: &Model, went_on: bool| {
            fs::write(models.part(model), "not it").unwrap();
            let next = models.accept(model.file, went_on);
            assert!(!models.part(model).exists());
            next
        };
        // One wrong of each asks the next place for each, and does not end the second one.
        assert_eq!(wrong(&TRANSCRIBE, false), Accepted::Next);
        assert_eq!(wrong(&DIARIZE, false), Accepted::Next);
        assert_eq!(wrong(&DIARIZE, false), Accepted::Damaged);
        // One that went on from bytes there before is fetched again from nothing first, once.
        assert_eq!(wrong(&DETECT, true), Accepted::Again);
        assert_eq!(wrong(&DETECT, true), Accepted::Next);
        assert_eq!(wrong(&DETECT, false), Accepted::Damaged);
        // Asked again, the copy and a fresh start are tried again.
        assert_eq!(wrong(&DETECT, true), Accepted::Again);
        assert_eq!(wrong(&DETECT, false), Accepted::Next);
        models.begin();
        assert_eq!(wrong(&DETECT, false), Accepted::Next);
        assert_eq!(wrong(&DETECT, false), Accepted::Damaged);
    }

    #[test]
    fn the_right_file_that_the_disk_does_not_take_is_the_disk() {
        let dir = tempfile::tempdir().unwrap();
        let models = Models::new(dir.path());
        let small = Model {
            file: "a",
            place: "",
            mirrored: false,
            bytes: 3,
            sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        };
        fs::create_dir_all(models.folder.join("a").join("in the way")).unwrap();
        fs::write(models.part(&small), "abc").unwrap();
        assert_eq!(models.check(&small), None);
    }

    #[test]
    fn only_the_right_bytes_are_taken() {
        let dir = tempfile::tempdir().unwrap();
        let models = Models::new(dir.path());
        assert_eq!(models.state()["missing"].as_array().unwrap().len(), 3);
        let small = Model {
            file: "a",
            place: "",
            mirrored: false,
            bytes: 3,
            sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        };
        for (bytes, right) in [("abd", false), ("ab", false), ("abc", true)] {
            fs::write(models.part(&small), bytes).unwrap();
            assert_eq!(models.check(&small), Some(right));
            assert!(!models.part(&small).exists());
            assert_eq!(models.find(&small).is_some(), right);
        }
        assert!(!models.drop_damaged(&small));
        fs::write(models.folder.join("a"), "abx").unwrap();
        assert!(models.drop_damaged(&small));
        assert_eq!(models.accept("../a", false), Accepted::Damaged);

        fs::write(models.part(&DETECT), "ab").unwrap();
        let state = models.state();
        let mirrors: Vec<&str> = (0..3)
            .map(|i| state["missing"][i]["mirror"].as_str().unwrap())
            .collect();
        assert!(mirrors[0].ends_with("/voice-models-1/silero-vad-v6.2-F32.gguf"));
        assert!(mirrors[1].ends_with("/voice-models-1/Nemotron-3-Diarization-Q8_0.gguf"));
        assert!(
            mirrors[2]
                .starts_with("https://github.com/pblsketch/ieumoffice-models/releases/download/")
        );
        assert_eq!(state["have"], 2);
        assert_eq!(state["missing"][0]["have"], 2);
        assert!(models.remove());
        assert!(!models.part(&DETECT).exists());
    }
}
