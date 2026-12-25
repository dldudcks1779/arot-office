//! The few things a recording asks of the disk, so that a test can put a worse
//! one in its place, and the lock that keeps a second recorder out.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Seek, Write};
use std::path::Path;
use std::time::Duration;

use crate::{Error, Result};

/// A virus scanner or a backup holds a file for a moment.
const TRIES: usize = 10;
const BETWEEN: Duration = Duration::from_millis(50);

pub(crate) trait Handle: Write + Seek + Send {
    /// Returns once everything written so far survives a power cut.
    fn sync(&self) -> io::Result<()>;
    /// Another handle to the same file, for another thread to sync.
    fn twin(&self) -> io::Result<Box<dyn Handle>>;
}

pub(crate) trait Disk: Send + Sync {
    /// `new`: fails when the file is there. Otherwise it is emptied.
    fn create(&self, path: &Path, new: bool) -> io::Result<Box<dyn Handle>>;
    fn open(&self, path: &Path) -> io::Result<Box<dyn Handle>>;
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()>;
}

impl Handle for File {
    fn sync(&self) -> io::Result<()> {
        self.sync_all()
    }

    fn twin(&self) -> io::Result<Box<dyn Handle>> {
        Ok(Box::new(self.try_clone()?))
    }
}

pub(crate) struct Real;

impl Disk for Real {
    fn create(&self, path: &Path, new: bool) -> io::Result<Box<dyn Handle>> {
        let mut options = OpenOptions::new();
        options.write(true);
        if new {
            options.create_new(true);
        } else {
            options.create(true).truncate(true);
        }
        Ok(Box::new(options.open(path)?))
    }

    fn open(&self, path: &Path) -> io::Result<Box<dyn Handle>> {
        Ok(Box::new(OpenOptions::new().write(true).open(path)?))
    }

    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        fs::rename(from, to)
    }
}

/// Another program has the file open and does not share it. Only Windows does
/// that: access denied, sharing violation, lock violation.
fn held_elsewhere(e: &io::Error) -> bool {
    cfg!(windows) && matches!(e.raw_os_error(), Some(5 | 32 | 33))
}

/// Tries again for half a second while another program holds a file. Only for
/// opening a folder, never while sound comes in.
pub(crate) fn patiently<T>(mut work: impl FnMut() -> Result<T>) -> Result<T> {
    for _ in 1..TRIES {
        match work() {
            Err(Error::Io(e)) if held_elsewhere(&e) => std::thread::sleep(BETWEEN),
            other => return other,
        }
    }
    match work() {
        Err(Error::Io(e)) if held_elsewhere(&e) => Err(Error::Locked),
        other => other,
    }
}

#[cfg(not(target_os = "ios"))]
pub(crate) use by_file::Lock;
#[cfg(target_os = "ios")]
pub(crate) use by_name::Lock;

#[cfg(not(target_os = "ios"))]
mod by_file {
    use std::fs::{File, OpenOptions};
    use std::io;
    use std::path::Path;

    use crate::{Error, Result};

    /// Held for as long as a recorder lives, or a recovery runs. It is empty and
    /// stays in the folder; what counts is the system's lock on it, which goes away
    /// with the process however that ends.
    const LOCK: &str = "recorder.lock";

    /// The lock on a session folder. Dropping it lets the folder go.
    pub struct Lock {
        file: Option<File>,
    }

    impl Lock {
        pub fn take(dir: &Path) -> Result<Lock> {
            let file = super::patiently(|| {
                let mut options = OpenOptions::new();
                options.write(true).create(true).truncate(false);
                Ok(options.open(dir.join(LOCK))?)
            })?;
            match try_lock(&file) {
                Ok(true) => Ok(Lock { file: Some(file) }),
                Ok(false) => Err(Error::InUse),
                // Some network drives know no locks. Recording matters more.
                Err(_) => Ok(Lock { file: None }),
            }
        }
    }

    impl Drop for Lock {
        /// Closing the file is not enough. A program that another thread starts at this
        /// moment has a copy of every open file until it runs, and holds the lock as long.
        fn drop(&mut self) {
            if let Some(file) = &self.file {
                unlock(file);
            }
        }
    }

    #[cfg(unix)]
    fn try_lock(file: &File) -> io::Result<bool> {
        use std::os::fd::AsRawFd;
        // SAFETY: the descriptor is open for as long as `file` is borrowed.
        if unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } == 0 {
            return Ok(true);
        }
        let e = io::Error::last_os_error();
        if e.kind() == io::ErrorKind::WouldBlock {
            Ok(false)
        } else {
            Err(e)
        }
    }

    #[cfg(unix)]
    fn unlock(file: &File) {
        use std::os::fd::AsRawFd;
        // SAFETY: the descriptor is open for as long as `file` is borrowed.
        unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_UN) };
    }

    #[cfg(not(unix))]
    fn unlock(file: &File) {
        // What cannot be unlocked goes with the file.
        let _ = file.unlock();
    }

    #[cfg(not(unix))]
    fn try_lock(file: &File) -> io::Result<bool> {
        match file.try_lock() {
            Ok(()) => Ok(true),
            Err(std::fs::TryLockError::WouldBlock) => Ok(false),
            Err(std::fs::TryLockError::Error(e)) => Err(e),
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn a_folder_that_is_let_go_is_free_whoever_has_a_copy_of_the_file() {
            let dir = tempfile::tempdir().unwrap();
            let held = Lock::take(dir.path()).unwrap();
            assert!(matches!(Lock::take(dir.path()), Err(Error::InUse)));
            let copy = held.file.as_ref().unwrap().try_clone().unwrap();
            drop(held);
            Lock::take(dir.path()).unwrap();
            drop(copy);
        }
    }
}

/// On an iPhone there is only the app, and the system may end one that it
/// suspends while it has a lock on a file. So the folders in use are kept here,
/// which also goes away with the process.
#[cfg(any(target_os = "ios", test))]
mod by_name {
    use std::collections::BTreeSet;
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::sync::{Mutex, MutexGuard, PoisonError};

    use crate::{Error, Result};

    static IN_USE: Mutex<BTreeSet<PathBuf>> = Mutex::new(BTreeSet::new());

    fn in_use() -> MutexGuard<'static, BTreeSet<PathBuf>> {
        IN_USE.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The lock on a session folder. Dropping it lets the folder go.
    pub struct Lock(PathBuf);

    impl Lock {
        pub fn take(dir: &Path) -> Result<Lock> {
            // An iPhone has two names for the same place.
            let dir = fs::canonicalize(dir)?;
            if in_use().insert(dir.clone()) {
                Ok(Lock(dir))
            } else {
                Err(Error::InUse)
            }
        }
    }

    impl Drop for Lock {
        fn drop(&mut self) {
            in_use().remove(&self.0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_is_held_by_its_name_until_it_is_let_go() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b) = (dir.path().join("a"), dir.path().join("b"));
        assert!(matches!(by_name::Lock::take(&a), Err(Error::Io(_))));
        fs::create_dir(&a).unwrap();
        fs::create_dir(&b).unwrap();
        let held = by_name::Lock::take(&a).unwrap();
        let same = b.join("..").join("a");
        assert!(matches!(by_name::Lock::take(&same), Err(Error::InUse)));
        let other = by_name::Lock::take(&b).unwrap();
        drop(held);
        by_name::Lock::take(&same).unwrap();
        // Nothing lies in the folder, and it may go while it is held.
        assert_eq!(fs::read_dir(&b).unwrap().count(), 0);
        fs::remove_dir(&b).unwrap();
        drop(other);
        fs::create_dir(&b).unwrap();
        by_name::Lock::take(&b).unwrap();
    }
}
