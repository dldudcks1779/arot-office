//! Where recordings lie, and the two files beside them.
//!
//! ```text
//! <home>/sessions/<name>/   one recording; its inside belongs to the core
//! <home>/recorder.json      how to reach the recorder that is running
//! <home>/recorder.lock      held while one is running: there is only one
//! <home>/app-left.json      the process of an app that ended on purpose
//! ```
//!
//! `app-left.json`, `{"pid":4711}`, is the app's. It says the same as `leave` on
//! the channel to a recorder that was not there yet, or did not listen.
//!
//! `recorder.json` is written once the recorder can be reached, and removed when
//! it ends. After a crash it stays, and what it says leads nowhere.
//!
//! ```json
//! {"version":1,"session":"0f4c…","pid":4711,"channel":"\\\\.\\pipe\\ieum-voice-…"}
//! ```

use std::fs::{self, File, OpenOptions, TryLockError};
use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::Failure;

const VERSION: u32 = 1;

#[derive(Debug, Serialize, Deserialize)]
pub struct Reach {
    pub version: u32,
    pub session: String,
    pub pid: u32,
    pub channel: String,
}

#[derive(Debug)]
pub struct Home(PathBuf);

/// The right to record. Goes with the process, however that ends.
#[derive(Debug)]
pub struct OnlyOne {
    _file: File,
}

impl Home {
    pub fn new(path: PathBuf) -> Result<Self, Failure> {
        if path.is_absolute() && path.is_dir() {
            Ok(Home(path))
        } else {
            Err(Failure::Usage)
        }
    }

    pub fn path(&self) -> &Path {
        &self.0
    }

    /// The folder of a recording. A name is a name: it leads nowhere else, not
    /// with dots and slashes and not through a link.
    pub fn session(&self, name: &str, new: bool) -> Result<PathBuf, Failure> {
        let plain = |c: char| c.is_ascii_alphanumeric() || c == '-';
        if name.is_empty() || name.len() > 64 || !name.chars().all(plain) {
            return Err(Failure::Usage);
        }
        let sessions = self.0.join("sessions");
        let dir = sessions.join(name);
        if new {
            fs::create_dir_all(&dir).map_err(|_| Failure::Io)?;
        }
        for place in [&sessions, &dir] {
            // Of the place itself, not of what it leads to.
            let what = fs::symlink_metadata(place).map_err(|_| Failure::Io)?;
            if !what.is_dir() {
                return Err(Failure::Usage);
            }
        }
        Ok(dir)
    }

    pub fn only_one(&self) -> Result<OnlyOne, Failure> {
        let file = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(false)
            .open(self.0.join("recorder.lock"))
            .map_err(|_| Failure::Io)?;
        match file.try_lock() {
            Err(TryLockError::WouldBlock) => Err(Failure::Busy),
            // A drive that knows no locks: recording matters more.
            Ok(()) | Err(TryLockError::Error(_)) => Ok(OnlyOne { _file: file }),
        }
    }

    fn reach_file(&self) -> PathBuf {
        self.0.join("recorder.json")
    }

    pub fn reach(&self) -> Option<Reach> {
        serde_json::from_slice(&fs::read(self.reach_file()).ok()?).ok()
    }

    pub fn say_how_to_reach(&self, session: &str, channel: &str) -> io::Result<()> {
        let reach = Reach {
            version: VERSION,
            session: session.to_owned(),
            pid: std::process::id(),
            channel: channel.to_owned(),
        };
        let temporary = self.0.join("recorder.json.tmp");
        fs::write(&temporary, serde_json::to_vec(&reach)?)?;
        // On Windows somebody who reads the old one is in the way for a moment.
        let mut tries = 0;
        while let Err(e) = fs::rename(&temporary, self.reach_file()) {
            tries += 1;
            if tries > 20 {
                return Err(e);
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        Ok(())
    }

    /// This app said, not on the channel, that it ended on purpose.
    pub fn has_left(&self, pid: u32) -> bool {
        #[derive(Deserialize)]
        struct Left {
            pid: u32,
        }
        fs::read(self.0.join("app-left.json"))
            .ok()
            .and_then(|b| serde_json::from_slice::<Left>(&b).ok())
            .is_some_and(|l| l.pid == pid)
    }

    pub fn cannot_be_reached(&self) {
        let _ = fs::remove_file(self.reach_file());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_leads_nowhere_else() {
        let dir = tempfile::tempdir().unwrap();
        let home = Home::new(dir.path().to_owned()).unwrap();
        let made = home.session("0f4c-a1", true).unwrap();
        assert_eq!(made, dir.path().join("sessions").join("0f4c-a1"));
        assert_eq!(home.session("0f4c-a1", false).unwrap(), made);
        let long = "a".repeat(65);
        for bad in [
            "", ".", "..", "../x", r"..\x", "a/b", "C:", "a b", "a\0", &long,
        ] {
            assert_eq!(home.session(bad, true), Err(Failure::Usage), "{bad:?}");
        }
        assert_eq!(home.session("missing", false), Err(Failure::Io));
        assert!(Home::new("relative".into()).is_err());
    }

    #[test]
    fn a_link_is_not_a_folder_of_ours() {
        let dir = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        let home = Home::new(dir.path().to_owned()).unwrap();
        home.session("one", true).unwrap();
        let link = dir.path().join("sessions").join("two");
        #[cfg(unix)]
        std::os::unix::fs::symlink(elsewhere.path(), &link).unwrap();
        #[cfg(windows)]
        assert!(
            std::process::Command::new("cmd")
                .args(["/c", "mklink", "/J"])
                .args([&link, elsewhere.path()])
                .output()
                .unwrap()
                .status
                .success()
        );
        assert_eq!(home.session("two", true), Err(Failure::Usage));
        // The link itself, never what it leads to.
        #[cfg(unix)]
        fs::remove_file(link).unwrap();
        #[cfg(windows)]
        fs::remove_dir(link).unwrap();
    }

    #[test]
    fn there_is_only_one() {
        let dir = tempfile::tempdir().unwrap();
        let home = Home::new(dir.path().to_owned()).unwrap();
        let first = home.only_one().unwrap();
        assert!(matches!(home.only_one(), Err(Failure::Busy)));
        drop(first);
        assert!(home.only_one().is_ok());
    }
}
