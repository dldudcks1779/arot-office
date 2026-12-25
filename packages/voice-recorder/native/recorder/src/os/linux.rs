use std::io;
use std::os::fd::RawFd;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use super::PowerStatus;

pub const CLOCK: libc::clockid_t = libc::CLOCK_BOOTTIME;

pub fn close_from(first: libc::c_uint) {
    // SAFETY: nothing in this program is open yet.
    unsafe {
        if libc::syscall(libc::SYS_close_range, first, libc::c_uint::MAX, 0) != 0 {
            for fd in first as i32..4096 {
                libc::close(fd);
            }
        }
    }
}

pub fn raise_process() {}

pub fn is_running(pid: u32) -> bool {
    // One that ended and that nobody has asked about yet still has a folder.
    std::fs::read_to_string(format!("/proc/{pid}/stat")).is_ok_and(|s| {
        let state = s.rsplit(')').next().unwrap_or("").trim_start();
        !state.starts_with(['Z', 'X'])
    })
}

/// The user and the process at the other end of a socket.
pub fn peer(fd: RawFd) -> (Option<libc::uid_t>, Option<u32>) {
    let mut who = libc::ucred {
        pid: 0,
        uid: 0,
        gid: 0,
    };
    let mut size = size_of_val(&who) as libc::socklen_t;
    // SAFETY: the call writes at most `size` bytes into `who`.
    let ok = unsafe {
        libc::getsockopt(
            fd,
            libc::SOL_SOCKET,
            libc::SO_PEERCRED,
            (&raw mut who).cast(),
            &mut size,
        )
    } == 0;
    let pid = u32::try_from(who.pid).ok().filter(|p| *p > 0);
    (ok.then_some(who.uid), pid.filter(|_| ok))
}

/// Keeps the computer awake through the login service, which every desktop asks
/// before it sends the computer to sleep.
pub struct Power {
    program: &'static str,
    holder: Option<Child>,
    /// When to ask again after a refusal.
    again: Option<Instant>,
}

const AGAIN: Duration = Duration::from_secs(60);

impl Power {
    pub fn new() -> Self {
        Self::through("systemd-inhibit")
    }

    fn through(program: &'static str) -> Self {
        Power {
            program,
            holder: None,
            again: None,
        }
    }

    pub fn keep(&mut self, awake: bool) -> PowerStatus {
        // It ends at once where there is no such service, or where that says no.
        if let Some(holder) = &mut self.holder
            && !matches!(holder.try_wait(), Ok(None))
        {
            self.holder = None;
        }
        if !awake {
            self.let_go();
        } else if self.holder.is_none() && self.again.is_none_or(|t| Instant::now() >= t) {
            self.again = Some(Instant::now() + AGAIN);
            // `cat` ends when its input does: with this process, however it ends.
            self.holder = Command::new(self.program)
                .args(["--what=sleep:idle", "--mode=block", "--who=IeumOffice"])
                .args(["--why=Recording sound", "cat"])
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .ok();
        }
        PowerStatus {
            awake: self.holder.is_some(),
            battery: on_battery(Path::new("/sys/class/power_supply")).unwrap_or(false),
            screen_kept_on: false,
        }
    }

    fn let_go(&mut self) {
        self.again = None;
        if let Some(mut holder) = self.holder.take() {
            drop(holder.stdin.take());
            std::thread::spawn(move || holder.wait());
        }
    }
}

impl Drop for Power {
    fn drop(&mut self) {
        self.let_go();
    }
}

/// On battery: there is a mains supply, and none is plugged in.
fn on_battery(supplies: &Path) -> io::Result<bool> {
    let mut mains = false;
    for supply in std::fs::read_dir(supplies)? {
        let dir = supply?.path();
        let read = |name| std::fs::read_to_string(dir.join(name)).unwrap_or_default();
        if read("type").trim() == "Mains" {
            if read("online").trim() == "1" {
                return Ok(false);
            }
            mains = true;
        }
    }
    Ok(mains)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_when_the_system_does_not_stay_awake() {
        for program in ["false", "/no/such/program"] {
            let mut power = Power::through(program);
            power.keep(true);
            std::thread::sleep(Duration::from_millis(300));
            assert!(!power.keep(true).awake, "{program}");
        }
        // `yes` goes on, as the real one does.
        let mut power = Power::through("yes");
        assert!(power.keep(true).awake && power.keep(true).awake);
        assert!(!power.keep(false).awake);
    }

    #[test]
    fn knows_when_nothing_is_plugged_in() {
        let dir = tempfile::tempdir().unwrap();
        let put = |supply: &str, kind: &str, online: &str| {
            let supply = dir.path().join(supply);
            std::fs::create_dir_all(&supply).unwrap();
            std::fs::write(supply.join("type"), kind).unwrap();
            std::fs::write(supply.join("online"), online).unwrap();
        };
        assert!(!on_battery(dir.path()).unwrap());
        put("BAT0", "Battery\n", "");
        put("AC", "Mains\n", "0\n");
        assert!(on_battery(dir.path()).unwrap());
        put("AC", "Mains\n", "1\n");
        assert!(!on_battery(dir.path()).unwrap());
    }
}
