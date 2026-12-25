use std::ffi::{CString, OsStr};
use std::io::{self, Read, Write};
use std::mem::MaybeUninit;
use std::net::Shutdown;
use std::os::fd::AsRawFd;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::time::Duration;

#[cfg(target_os = "linux")]
use super::linux as system;
#[cfg(target_os = "macos")]
use super::macos as system;
use super::{Connection, random_name};

pub use system::Power;

// ---- this process -----------------------------------------------------------

/// Milliseconds on a clock that counts through sleep.
pub fn boot_ms() -> i64 {
    let mut t = MaybeUninit::<libc::timespec>::zeroed();
    // SAFETY: the call fills the structure, for which zeros are valid too.
    let t = unsafe {
        libc::clock_gettime(system::CLOCK, t.as_mut_ptr());
        t.assume_init()
    };
    #[allow(clippy::useless_conversion)]
    let (s, ns) = (i64::from(t.tv_sec), i64::from(t.tv_nsec));
    s * 1000 + ns / 1_000_000
}

/// The app opens its files in a way that hands them on: dozens of them, its
/// mounted image among them. Call it before anything here is open.
pub fn leave_inherited_files() {
    system::close_from(3);
}

pub fn raise_process() {
    // SAFETY: plain calls on this process. Without the right to it, nothing
    // happens.
    unsafe { libc::setpriority(libc::PRIO_PROCESS as _, 0, -10) };
    system::raise_process();
}

/// The system has seen to it: a real-time thread on a Mac, a server that keeps
/// the sound meanwhile on Linux.
pub fn raise_sound_thread() {}

pub fn free_bytes(dir: &Path) -> Option<u64> {
    let path = CString::new(dir.as_os_str().as_bytes()).ok()?;
    let mut s = MaybeUninit::<libc::statvfs>::zeroed();
    // SAFETY: the path ends with a zero and the call fills the structure.
    let s = unsafe {
        if libc::statvfs(path.as_ptr(), s.as_mut_ptr()) != 0 {
            return None;
        }
        s.assume_init()
    };
    #[allow(clippy::useless_conversion)]
    Some(u64::from(s.f_bavail) * u64::from(s.f_frsize))
}

// ---- other processes --------------------------------------------------------

/// A running process.
pub struct Process(u32);

impl Process {
    /// `None` when there is none any more.
    pub fn open(pid: u32) -> Option<Self> {
        system::is_running(pid).then_some(Process(pid))
    }

    pub fn wait(&self) {
        while system::is_running(self.0) {
            std::thread::sleep(Duration::from_millis(250));
        }
    }
}

/// A program started by [`launch_free`].
pub struct Launched {
    process: Option<Child>,
    pub pid: u32,
}

impl Launched {
    /// Its exit code, once it has ended.
    pub fn ended(&mut self) -> Option<i32> {
        let status = self.process.as_mut()?.try_wait().ok()??;
        Some(status.code().unwrap_or(-1))
    }
}

impl Drop for Launched {
    fn drop(&mut self) {
        if let Some(mut process) = self.process.take() {
            // Somebody has to ask for its end, or its number is never free.
            std::thread::spawn(move || process.wait());
        }
    }
}

/// Starts a program that lives on when this one, its parents or all of them
/// together are ended.
pub fn launch_free(program: &OsStr, args: &[impl AsRef<OsStr>]) -> io::Result<Launched> {
    let mut command = Command::new(program);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    // SAFETY: `setsid` may be called between fork and exec.
    unsafe {
        command.pre_exec(|| {
            libc::setsid();
            Ok(())
        });
    }
    let process = command.spawn()?;
    Ok(Launched {
        pid: process.id(),
        process: Some(process),
    })
}

// ---- the end of the system --------------------------------------------------

static GOING: AtomicBool = AtomicBool::new(false);

pub fn going_down() -> bool {
    GOING.load(Ordering::Acquire)
}

/// Calls `end` when the system, or anybody, asks this program to end. Call it
/// before any other thread starts: they take over what is set here.
pub fn on_system_end(end: impl Fn() + Send + Sync + 'static) {
    let mut set = MaybeUninit::<libc::sigset_t>::zeroed();
    // SAFETY: the set is filled before it is read.
    let set = unsafe {
        libc::sigemptyset(set.as_mut_ptr());
        for signal in [libc::SIGTERM, libc::SIGINT, libc::SIGHUP] {
            libc::sigaddset(set.as_mut_ptr(), signal);
        }
        let set = set.assume_init();
        libc::pthread_sigmask(libc::SIG_BLOCK, &set, std::ptr::null_mut());
        set
    };
    std::thread::spawn(move || {
        loop {
            let mut signal = 0;
            // SAFETY: waits for the signals of a set that is filled.
            if unsafe { libc::sigwait(&set, &mut signal) } == 0 {
                GOING.store(true, Ordering::Release);
                end();
            }
        }
    });
}

/// Hands the news to the loop. The system waits for the process, not for this.
pub fn tell_and_wait(tell: impl Fn(Sender<()>) + Send + Sync + 'static) -> impl Fn() + Send + Sync {
    move || tell(channel().0)
}

// ---- the channel ------------------------------------------------------------

/// A socket in a folder of its own that only this user may enter.
pub struct Listener {
    socket: UnixListener,
    dir: PathBuf,
    address: String,
}

impl Listener {
    pub fn new() -> io::Result<Self> {
        // The name of a socket has to be short, so it cannot lie with the notes.
        let base = std::env::var_os("XDG_RUNTIME_DIR")
            .map(PathBuf::from)
            .filter(|d| d.is_dir())
            .unwrap_or_else(std::env::temp_dir);
        let dir = base.join(format!("ieum-voice-{}", random_name()?));
        std::fs::DirBuilder::new().mode(0o700).create(&dir)?;
        let path = dir.join("app");
        let socket = UnixListener::bind(&path)?;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600))?;
        let address = path.to_str().ok_or(io::ErrorKind::InvalidInput)?.to_owned();
        Ok(Listener {
            socket,
            dir,
            address,
        })
    }

    /// What an app connects to.
    pub fn address(&self) -> &str {
        &self.address
    }

    /// What has to be removed when the recorder goes.
    pub fn leaves_behind(&self) -> Option<PathBuf> {
        Some(self.dir.clone())
    }

    pub fn accept(&mut self) -> io::Result<Connection> {
        loop {
            let (stream, _) = self.socket.accept()?;
            let (user, pid) = system::peer(stream.as_raw_fd());
            // SAFETY: reads a number.
            if user != Some(unsafe { libc::geteuid() }) {
                continue;
            }
            let end = stream.try_clone()?;
            return Ok(Connection {
                reader: Box::new(stream.try_clone()?),
                writer: Box::new(Half(stream)),
                hang_up: Arc::new(move || {
                    let _ = end.shutdown(Shutdown::Both);
                }),
                pid,
            });
        }
    }
}

/// Closing one of the copies of a socket ends nothing; this says it is over.
struct Half(UnixStream);

impl Write for Half {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.0.write(buf)
    }

    /// Returns when the other end has read everything, or has gone.
    fn flush(&mut self) -> io::Result<()> {
        self.0.shutdown(Shutdown::Write)?;
        while self.0.read(&mut [0; 256])? > 0 {}
        Ok(())
    }
}
