use std::ffi::OsStr;
use std::io::{self, Read, Write};
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use windows_sys::Win32::Foundation::{
    CloseHandle, ERROR_BROKEN_PIPE, ERROR_IO_PENDING, ERROR_NO_DATA, ERROR_PIPE_CONNECTED,
    ERROR_PIPE_NOT_CONNECTED, GetLastError, HANDLE, HWND, INVALID_HANDLE_VALUE, LPARAM, LRESULT,
    LocalFree, WPARAM,
};
use windows_sys::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows_sys::Win32::Security::{
    GetTokenInformation, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER,
    TokenUser,
};
use windows_sys::Win32::Storage::FileSystem::{
    FILE_FLAG_FIRST_PIPE_INSTANCE, FILE_FLAG_OVERLAPPED, FlushFileBuffers, GetDiskFreeSpaceExW,
    PIPE_ACCESS_DUPLEX, ReadFile, WriteFile,
};
use windows_sys::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, GetNamedPipeClientProcessId, PIPE_REJECT_REMOTE_CLIENTS,
    PIPE_UNLIMITED_INSTANCES,
};
use windows_sys::Win32::System::Power::{
    CallNtPowerInformation, GetSystemPowerStatus, POWER_REQUEST_TYPE, PowerClearRequest,
    PowerCreateRequest, PowerRequestDisplayRequired, PowerRequestExecutionRequired,
    PowerRequestSystemRequired, PowerSetRequest, SYSTEM_POWER_CAPABILITIES, SYSTEM_POWER_STATUS,
    SystemPowerCapabilities,
};
use windows_sys::Win32::System::Threading::{
    AvSetMmThreadCharacteristicsW, CREATE_BREAKAWAY_FROM_JOB, CREATE_NEW_PROCESS_GROUP,
    CreateEventW, CreateProcessW, DETACHED_PROCESS, GetCurrentProcess, GetExitCodeProcess,
    HIGH_PRIORITY_CLASS, INFINITE, OpenProcess, OpenProcessToken, PROCESS_INFORMATION,
    PROCESS_POWER_THROTTLING_EXECUTION_SPEED, PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION,
    PROCESS_POWER_THROTTLING_STATE, PROCESS_SYNCHRONIZE, ProcessPowerThrottling, REASON_CONTEXT,
    REASON_CONTEXT_0, STARTUPINFOW, SetPriorityClass, SetProcessInformation,
    SetProcessShutdownParameters, WaitForSingleObject,
};
use windows_sys::Win32::System::WindowsProgramming::QueryInterruptTime;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, ENDSESSION_CLOSEAPP, GetMessageW,
    GetSystemMetrics, MSG, RegisterClassW, SM_SHUTTINGDOWN, WM_CLOSE, WM_ENDSESSION,
    WM_QUERYENDSESSION, WNDCLASSW, WS_OVERLAPPED,
};

use super::{Connection, PowerStatus, random_name};

fn wide(s: impl AsRef<OsStr>) -> Vec<u16> {
    s.as_ref().encode_wide().chain([0]).collect()
}

/// A handle that is closed once.
struct Owned(HANDLE);

// SAFETY: a kernel handle may be used from any thread.
unsafe impl Send for Owned {}
// SAFETY: as above; the kernel guards what stands behind it.
unsafe impl Sync for Owned {}

impl Owned {
    fn new(h: HANDLE) -> io::Result<Self> {
        if h.is_null() || h == INVALID_HANDLE_VALUE {
            Err(io::Error::last_os_error())
        } else {
            Ok(Owned(h))
        }
    }
}

impl Drop for Owned {
    fn drop(&mut self) {
        // SAFETY: the handle is ours and still open.
        unsafe { CloseHandle(self.0) };
    }
}

// ---- this process -----------------------------------------------------------

/// Milliseconds on a clock that counts through sleep.
pub fn boot_ms() -> i64 {
    let mut hundred_ns = 0u64;
    // SAFETY: writes one u64.
    unsafe { QueryInterruptTime(&mut hundred_ns) };
    (hundred_ns / 10_000) as i64
}

/// Nothing to let go: handles are not inherited unless asked for.
pub fn leave_inherited_files() {}

/// High priority, out of the system's power saving, and told of a shutdown
/// before the app is, so that it neither takes the app's end for a crash nor
/// has to share its time.
pub fn raise_process() {
    let state = PROCESS_POWER_THROTTLING_STATE {
        Version: 1,
        ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED
            | PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION,
        StateMask: 0,
    };
    // SAFETY: plain calls on this process; the structure outlives its call.
    unsafe {
        SetPriorityClass(GetCurrentProcess(), HIGH_PRIORITY_CLASS);
        SetProcessInformation(
            GetCurrentProcess(),
            ProcessPowerThrottling,
            (&raw const state).cast(),
            size_of_val(&state) as u32,
        );
        SetProcessShutdownParameters(0x300, 0);
    }
}

/// Called once on the thread that brings the sound.
pub fn raise_sound_thread() {
    let mut index = 0;
    // SAFETY: the name ends with a zero. The system undoes it with the thread.
    unsafe { AvSetMmThreadCharacteristicsW(wide("Pro Audio").as_ptr(), &mut index) };
}

pub fn free_bytes(dir: &Path) -> Option<u64> {
    let mut free = 0u64;
    let path = wide(dir);
    // SAFETY: the path ends with a zero, and null stands for "not wanted".
    let ok = unsafe { GetDiskFreeSpaceExW(path.as_ptr(), &mut free, null_mut(), null_mut()) };
    (ok != 0).then_some(free)
}

// ---- other processes --------------------------------------------------------

/// A running process, held so that its number cannot become another's.
pub struct Process(Owned);

impl Process {
    /// `None` when there is none any more.
    pub fn open(pid: u32) -> Option<Self> {
        // SAFETY: asks for a handle that only waits.
        let h = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, pid) };
        Owned::new(h).ok().map(Process)
    }

    pub fn wait(&self) {
        // SAFETY: the handle is open.
        unsafe { WaitForSingleObject(self.0.0, INFINITE) };
    }
}

/// One argument as `CommandLineToArgvW` reads it back.
fn quoted(arg: &OsStr, line: &mut Vec<u16>) {
    const QUOTE: u16 = b'"' as u16;
    const SLASH: u16 = b'\\' as u16;
    if !line.is_empty() {
        line.push(b' ' as u16);
    }
    line.push(QUOTE);
    let mut slashes = 0;
    for c in arg.encode_wide() {
        if c == SLASH {
            slashes += 1;
        } else {
            if c == QUOTE {
                // Those before a quote count double, and the quote needs one.
                line.extend(std::iter::repeat_n(SLASH, slashes + 1));
            }
            slashes = 0;
        }
        line.push(c);
    }
    line.extend(std::iter::repeat_n(SLASH, slashes));
    line.push(QUOTE);
}

/// A program started by [`launch_free`].
pub struct Launched {
    process: Owned,
    pub pid: u32,
}

impl Launched {
    /// Its exit code, once it has ended.
    pub fn ended(&mut self) -> Option<i32> {
        let mut code = 0;
        // SAFETY: the handle is open.
        unsafe {
            (WaitForSingleObject(self.process.0, 0) == 0
                && GetExitCodeProcess(self.process.0, &mut code) != 0)
                .then_some(code as i32)
        }
    }
}

/// Starts a program that lives on when this one, its parents or all of them
/// together are ended: no handles, no console, and out of the job it would be
/// ended with.
pub fn launch_free(program: &OsStr, args: &[impl AsRef<OsStr>]) -> io::Result<Launched> {
    let path = wide(program);
    let mut line = Vec::new();
    quoted(program, &mut line);
    for arg in args {
        quoted(arg.as_ref(), &mut line);
    }
    line.push(0);
    let base = DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP;
    let mut error = None;
    // Not every job lets its processes go.
    for flags in [base | CREATE_BREAKAWAY_FROM_JOB, base] {
        let mut line = line.clone();
        // SAFETY: plain structures for which all zeros is a valid start.
        let mut start: STARTUPINFOW = unsafe { std::mem::zeroed() };
        start.cb = size_of::<STARTUPINFOW>() as u32;
        // SAFETY: as above.
        let mut made: PROCESS_INFORMATION = unsafe { std::mem::zeroed() };
        // SAFETY: every pointer outlives the call; the line may be written to.
        let ok = unsafe {
            CreateProcessW(
                path.as_ptr(),
                line.as_mut_ptr(),
                null(),
                null(),
                0,
                flags,
                null(),
                null(),
                &start,
                &mut made,
            )
        };
        if ok != 0 {
            // SAFETY: both handles are ours now.
            unsafe { CloseHandle(made.hThread) };
            return Ok(Launched {
                process: Owned(made.hProcess),
                pid: made.dwProcessId,
            });
        }
        error = Some(io::Error::last_os_error());
    }
    Err(error.unwrap_or_else(|| io::ErrorKind::Other.into()))
}

// ---- power ------------------------------------------------------------------

/// Keeps the computer awake while it is told to.
pub struct Power {
    request: Option<Owned>,
    /// Without its screen such a computer sleeps on battery whatever is asked.
    modern_standby: bool,
    /// What was asked for, and what the system agreed to.
    wanted: bool,
    awake: bool,
    screen: bool,
}

impl Power {
    pub fn new() -> Self {
        let mut text = wide("Recording sound");
        let context = REASON_CONTEXT {
            Version: 0,
            // A plain text follows.
            Flags: 1,
            Reason: REASON_CONTEXT_0 {
                SimpleReasonString: text.as_mut_ptr(),
            },
        };
        // SAFETY: zeros are valid; the calls write only what they are given.
        let (request, modern_standby) = unsafe {
            let mut can: SYSTEM_POWER_CAPABILITIES = std::mem::zeroed();
            let size = size_of_val(&can) as u32;
            let status = CallNtPowerInformation(
                SystemPowerCapabilities,
                null(),
                0,
                (&raw mut can).cast(),
                size,
            );
            let request = Owned::new(PowerCreateRequest(&context)).ok();
            (request, status == 0 && can.AoAc)
        };
        Power {
            request,
            modern_standby,
            wanted: false,
            awake: false,
            screen: false,
        }
    }

    /// `true` when the system agreed to it.
    fn ask(&self, what: POWER_REQUEST_TYPE) -> bool {
        self.request.as_ref().is_some_and(|request| {
            // SAFETY: the request is open.
            unsafe { PowerSetRequest(request.0, what) != 0 }
        })
    }

    fn let_go(&self, what: POWER_REQUEST_TYPE) {
        if let Some(request) = &self.request {
            // SAFETY: the request is open.
            unsafe { PowerClearRequest(request.0, what) };
        }
    }

    pub fn keep(&mut self, awake: bool) -> PowerStatus {
        // SAFETY: zeros are valid, and the call fills it.
        let battery = unsafe {
            let mut now: SYSTEM_POWER_STATUS = std::mem::zeroed();
            GetSystemPowerStatus(&mut now) != 0 && now.ACLineStatus == 0
        };
        if awake && !self.awake {
            self.awake = self.ask(PowerRequestSystemRequired);
            // Only modern standby knows this one.
            self.ask(PowerRequestExecutionRequired);
        } else if !awake && self.wanted {
            self.awake = false;
            self.let_go(PowerRequestSystemRequired);
            self.let_go(PowerRequestExecutionRequired);
        }
        self.wanted = awake;
        let screen = awake && battery && self.modern_standby;
        if screen && !self.screen {
            self.screen = self.ask(PowerRequestDisplayRequired);
        } else if !screen && self.screen {
            self.screen = false;
            self.let_go(PowerRequestDisplayRequired);
        }
        PowerStatus {
            // Such a computer sleeps on battery once its screen is dark.
            awake: self.awake && (self.screen || !screen),
            battery,
            screen_kept_on: self.screen,
        }
    }
}

// ---- the end of the system --------------------------------------------------

type Ending = Box<dyn Fn() + Send + Sync>;
static ENDING: OnceLock<Ending> = OnceLock::new();
static ASKED: AtomicBool = AtomicBool::new(false);

/// The computer is going down, or may be about to: no time to start programs.
pub fn going_down() -> bool {
    // SAFETY: reads a number.
    ASKED.load(Ordering::Acquire) || unsafe { GetSystemMetrics(SM_SHUTTINGDOWN) != 0 }
}

unsafe extern "system" fn on_message(window: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    let end = || {
        if let Some(end) = ENDING.get() {
            end();
        }
    };
    match message {
        WM_QUERYENDSESSION => {
            // An installer that wants the files closed asks the same way, and
            // after that one the app does come back.
            ASKED.store(l as u32 & ENDSESSION_CLOSEAPP == 0, Ordering::Release);
            1
        }
        WM_ENDSESSION => {
            if w != 0 {
                // The process is ended soon after this returns.
                end();
            } else {
                ASKED.store(false, Ordering::Release);
            }
            0
        }
        WM_CLOSE => {
            end();
            0
        }
        // SAFETY: hands on what came in.
        _ => unsafe { DefWindowProcW(window, message, w, l) },
    }
}

/// Calls `end` when the system is about to end this program. It may take its
/// time there: five seconds is what Windows gives.
pub fn on_system_end(end: impl Fn() + Send + Sync + 'static) {
    if ENDING.set(Box::new(end)).is_err() {
        return;
    }
    // A window, because only windows are told; a plain one that is never shown,
    // because windows that exist only for messages are not.
    std::thread::spawn(|| {
        let name = wide("IeumVoiceRecorder");
        // SAFETY: zeros are valid for both structures, the name outlives the
        // calls, and the loop runs on the thread that made the window.
        unsafe {
            let instance = GetModuleHandleW(null());
            let mut class: WNDCLASSW = std::mem::zeroed();
            class.lpfnWndProc = Some(on_message);
            class.hInstance = instance;
            class.lpszClassName = name.as_ptr();
            RegisterClassW(&class);
            CreateWindowExW(
                0,
                name.as_ptr(),
                name.as_ptr(),
                WS_OVERLAPPED,
                0,
                0,
                0,
                0,
                null_mut(),
                null_mut(),
                instance,
                null(),
            );
            let mut message: MSG = std::mem::zeroed();
            while GetMessageW(&mut message, null_mut(), 0, 0) > 0 {
                DispatchMessageW(&message);
            }
        }
    });
}

// ---- the channel ------------------------------------------------------------

/// A security descriptor that lets in this user and nobody else.
struct OnlyMe(PSECURITY_DESCRIPTOR);

// SAFETY: read-only memory that belongs to this value.
unsafe impl Send for OnlyMe {}

impl OnlyMe {
    fn new() -> io::Result<Self> {
        let failed = io::Error::last_os_error;
        // SAFETY: each call gets buffers of the size it is told, and what the
        // system allocates is freed once.
        unsafe {
            let mut token = null_mut();
            if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
                return Err(failed());
            }
            let token = Owned(token);
            let mut size = 0;
            GetTokenInformation(token.0, TokenUser, null_mut(), 0, &mut size);
            // As u64, so that the pointer inside lies as it must.
            let mut user = vec![0u64; (size as usize).div_ceil(8)];
            let at = user.as_mut_ptr().cast();
            if GetTokenInformation(token.0, TokenUser, at, size, &mut size) == 0 {
                return Err(failed());
            }
            let mut text = null_mut();
            let sid = (*user.as_ptr().cast::<TOKEN_USER>()).User.Sid;
            if ConvertSidToStringSidW(sid, &mut text) == 0 {
                return Err(failed());
            }
            let length = (0..).take_while(|i| *text.add(*i) != 0).count();
            let sid = String::from_utf16_lossy(std::slice::from_raw_parts(text, length));
            LocalFree(text.cast());
            let rule = wide(format!("D:P(A;;GA;;;{sid})"));
            let mut descriptor = null_mut();
            let ok = ConvertStringSecurityDescriptorToSecurityDescriptorW(
                rule.as_ptr(),
                SDDL_REVISION_1,
                &mut descriptor,
                null_mut(),
            );
            if ok == 0 {
                return Err(failed());
            }
            Ok(OnlyMe(descriptor))
        }
    }
}

impl Drop for OnlyMe {
    fn drop(&mut self) {
        // SAFETY: allocated by the system for us.
        unsafe { LocalFree(self.0) };
    }
}

/// Both directions wait at the same time, which a plain handle does not allow.
struct Pipe {
    handle: Owned,
    hung_up: AtomicBool,
}

impl Pipe {
    /// Starts an operation and waits for it. `None`: the other end is gone.
    fn run(&self, start: impl FnOnce(&Self, *mut OVERLAPPED) -> i32) -> io::Result<Option<usize>> {
        // SAFETY: the event and `o` live until the operation is over, because
        // `GetOverlappedResult` waits for exactly that.
        unsafe {
            let event = Owned::new(CreateEventW(null(), 1, 0, null()))?;
            let mut o: OVERLAPPED = std::mem::zeroed();
            o.hEvent = event.0;
            let mut n = 0;
            let mut error = 0;
            if start(self, &mut o) == 0 {
                error = GetLastError();
            }
            // One that began as the line was cut would wait for ever.
            if self.hung_up.load(Ordering::SeqCst) {
                CancelIoEx(self.handle.0, &o);
            }
            if error == ERROR_PIPE_CONNECTED {
                return Ok(Some(0));
            }
            if (error == 0 || error == ERROR_IO_PENDING)
                && GetOverlappedResult(self.handle.0, &o, &mut n, 1) != 0
            {
                return Ok(Some(n as usize));
            }
            if error == 0 || error == ERROR_IO_PENDING {
                error = GetLastError();
            }
            match error {
                ERROR_BROKEN_PIPE | ERROR_NO_DATA | ERROR_PIPE_NOT_CONNECTED => Ok(None),
                e => Err(io::Error::from_raw_os_error(e as i32)),
            }
        }
    }
}

struct PipeReader(Arc<Pipe>);
struct PipeWriter(Arc<Pipe>);

impl Read for PipeReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let (at, len) = (buf.as_mut_ptr(), buf.len() as u32);
        // SAFETY: `run` does not return before the read is over.
        let n = self
            .0
            .run(|p, o| unsafe { ReadFile(p.handle.0, at, len, null_mut(), o) })?;
        Ok(n.unwrap_or(0))
    }
}

impl Write for PipeWriter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let (at, len) = (buf.as_ptr(), buf.len() as u32);
        // SAFETY: `run` does not return before the write is over.
        let n = self
            .0
            .run(|p, o| unsafe { WriteFile(p.handle.0, at, len, null_mut(), o) })?;
        n.ok_or_else(|| io::ErrorKind::BrokenPipe.into())
    }

    /// Returns when the other end has read everything. Closing a pipe throws
    /// away what is still in it.
    fn flush(&mut self) -> io::Result<()> {
        // SAFETY: the handle is open.
        unsafe { FlushFileBuffers(self.0.handle.0) };
        Ok(())
    }
}

pub struct Listener {
    name: String,
    wide: Vec<u16>,
    only_me: OnlyMe,
    next: Pipe,
}

impl Listener {
    pub fn new() -> io::Result<Self> {
        let name = format!(r"\\.\pipe\ieum-voice-{}", random_name()?);
        let wide = wide(&name);
        let only_me = OnlyMe::new()?;
        let next = Self::instance(&wide, &only_me, FILE_FLAG_FIRST_PIPE_INSTANCE)?;
        Ok(Listener {
            name,
            wide,
            only_me,
            next,
        })
    }

    /// What an app connects to.
    pub fn address(&self) -> &str {
        &self.name
    }

    /// Nothing: a pipe goes with its last handle.
    pub fn leaves_behind(&self) -> Option<std::path::PathBuf> {
        None
    }

    fn instance(name: &[u16], only_me: &OnlyMe, first: u32) -> io::Result<Pipe> {
        let security = SECURITY_ATTRIBUTES {
            nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: only_me.0,
            bInheritHandle: 0,
        };
        // SAFETY: the name ends with a zero and everything outlives the call.
        let h = unsafe {
            CreateNamedPipeW(
                name.as_ptr(),
                PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED | first,
                PIPE_REJECT_REMOTE_CLIENTS,
                PIPE_UNLIMITED_INSTANCES,
                1 << 16,
                1 << 16,
                0,
                &security,
            )
        };
        Ok(Pipe {
            handle: Owned::new(h)?,
            hung_up: AtomicBool::new(false),
        })
    }

    pub fn accept(&mut self) -> io::Result<Connection> {
        // SAFETY: `run` waits until somebody is there.
        let there = self
            .next
            .run(|p, o| unsafe { ConnectNamedPipe(p.handle.0, o) });
        let next = Self::instance(&self.wide, &self.only_me, 0)?;
        let pipe = Arc::new(std::mem::replace(&mut self.next, next));
        there?;
        let mut pid = 0;
        // SAFETY: the handle is open.
        let known = unsafe { GetNamedPipeClientProcessId(pipe.handle.0, &mut pid) } != 0;
        let end = Arc::clone(&pipe);
        Ok(Connection {
            reader: Box::new(PipeReader(Arc::clone(&pipe))),
            writer: Box::new(PipeWriter(pipe)),
            hang_up: Arc::new(move || {
                end.hung_up.store(true, Ordering::SeqCst);
                // SAFETY: the handle lives as long as the closure.
                unsafe { CancelIoEx(end.handle.0, null()) };
            }),
            pid: known.then_some(pid),
        })
    }
}

/// For [`on_system_end`]: hands the news to the loop and waits until that drops
/// what it got, as long as Windows waits for us.
pub fn tell_and_wait(tell: impl Fn(Sender<()>) + Send + Sync + 'static) -> impl Fn() + Send + Sync {
    move || {
        let (done, wait) = channel();
        tell(done);
        let _ = wait.recv_timeout(Duration::from_millis(4_500));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::Security::Authorization::{
        ConvertSecurityDescriptorToStringSecurityDescriptorW, GetSecurityInfo, SE_KERNEL_OBJECT,
    };
    use windows_sys::Win32::Security::DACL_SECURITY_INFORMATION;

    #[test]
    fn arguments_come_back_as_they_were() {
        let line = |args: &[&str]| {
            let mut line = vec![];
            args.iter().for_each(|a| quoted(OsStr::new(a), &mut line));
            String::from_utf16(&line).unwrap()
        };
        assert_eq!(line(&["a b", ""]), r#""a b" """#);
        assert_eq!(line(&[r"C:\x\"]), r#""C:\x\\""#);
        assert_eq!(line(&[r#"a\"b"#]), r#""a\\\"b""#);
    }

    #[test]
    fn the_channel_lets_in_this_user_only() {
        let listener = Listener::new().unwrap();
        // SAFETY: the strings and descriptors are read before they are freed.
        let text = unsafe {
            let mut d = null_mut();
            let what = DACL_SECURITY_INFORMATION;
            let h = listener.next.handle.0;
            GetSecurityInfo(
                h,
                SE_KERNEL_OBJECT,
                what,
                null_mut(),
                null_mut(),
                null_mut(),
                null_mut(),
                &mut d,
            );
            let (mut text, mut n) = (null_mut(), 0);
            ConvertSecurityDescriptorToStringSecurityDescriptorW(
                d,
                SDDL_REVISION_1,
                what,
                &mut text,
                &mut n,
            );
            let s = String::from_utf16_lossy(std::slice::from_raw_parts(text, n as usize));
            LocalFree(text.cast());
            LocalFree(d);
            s
        };
        assert!(text.starts_with("D:P(A;;FA;;;S-1-5-21-"), "{text}");
        assert_eq!(text.matches('(').count(), 1, "{text}");
        // Nobody can stand in for it under the same name.
        assert!(
            Listener::instance(
                &listener.wide,
                &listener.only_me,
                FILE_FLAG_FIRST_PIPE_INSTANCE
            )
            .is_err()
        );
    }

    #[test]
    fn a_process_that_is_gone_is_gone() {
        let mut child = std::process::Command::new("cmd")
            .args(["/c", "exit 0"])
            .spawn()
            .unwrap();
        let process = Process::open(child.id()).unwrap();
        process.wait();
        child.wait().unwrap();
        assert!(Process::open(std::process::id()).is_some());
    }
}
