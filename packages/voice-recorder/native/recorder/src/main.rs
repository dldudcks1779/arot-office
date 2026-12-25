//! `ieum-voice-recorder`: the program that records on a computer. It has no
//! window, and goes on when the app that started it is closed or crashes.
//!
//! ```text
//! record --home H --session NAME --app PID [--microphone ID] [--resume]
//!        [--relaunch JSON] [--seen MS] [--then JSON]
//! listen --home H [--microphone ID]
//! ```
//!
//! `record` writes `H/sessions/NAME` (see [`home`]) and talks to the app through
//! a channel of its own (see [`channel`]). `--resume` goes on in a folder whose
//! recorder died. `--seen` is then the `at` of the last word the app has of that
//! one, and `--then` what the person last asked of it, as on
//! the channel: `{"type":"finish"}` ends the recording without opening the
//! microphone. `--relaunch` is how to bring the app back after a crash: a
//! list of texts, first the program, then what it is given.
//!
//! It starts itself a second time, out of reach of whatever ends the app and
//! everything that belongs to it, and the first one ends as soon as the second
//! one can be reached. Its exit code says whether that worked (see [`Failure`]);
//! the one that records is a process of its own, named in `recorder.json`.
//!
//! `listen` shows the microphones and how loud they are (see [`listen`]) and
//! keeps no sound.
//!
//! Nothing is logged, and no file or microphone is named in what it says when it
//! fails.

#![cfg_attr(windows, windows_subsystem = "windows")]

mod channel;
mod clock;
mod home;
mod listen;
mod microphone;
mod os;
mod presence;
mod record;
mod ring;
#[cfg(feature = "test-input")]
mod test_input;

use std::ffi::OsString;
use std::process::ExitCode;
use std::time::Duration;

use channel::Ask;
use home::Home;
use record::Order;

/// Exit codes. 0 is success. Where `ieum-voice-tool` has the same one, it is the
/// same number.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Failure {
    /// Wrong arguments, or a folder that is not one of ours.
    Usage = 2,
    Io = 3,
    /// The recording is finished, or from a newer version.
    Closed = 8,
    /// Nobody reads what `listen` says.
    OutputClosed = 9,
    Internal = 11,
    /// Something is at work in the folder.
    InUse = 12,
    /// Another program holds a file of the folder. Trying again later helps.
    Locked = 13,
    /// Another recording is running.
    Busy = 14,
}

/// What the second one is called with, so that it does not start a third.
const ALONE: &str = "--alone";

fn main() -> ExitCode {
    let args: Vec<OsString> = std::env::args_os().skip(1).collect();
    match run(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(code) => ExitCode::from(code),
    }
}

fn run(args: &[OsString]) -> Result<(), u8> {
    let code = |f: Failure| f as u8;
    #[cfg(feature = "test-input")]
    test_input::set_up().ok_or(Failure::Usage as u8)?;
    let (mode, given) = parse(args).map_err(code)?;
    if mode == "listen" {
        return listen::run(&home(&given).map_err(code)?, given.microphone).map_err(code);
    }
    os::leave_inherited_files();
    let order = order(given.clone()).map_err(code)?;
    if given.alone {
        record::listen_to_the_system();
        os::raise_process();
        return record::run(&order).map_err(code);
    }
    start_alone(args, &order)
}

/// Starts the one that records, and waits until it can be reached.
fn start_alone(args: &[OsString], order: &Order) -> Result<(), u8> {
    let program = std::env::current_exe().map_err(|_| Failure::Io as u8)?;
    let mut args = args.to_vec();
    args.push(ALONE.into());
    let mut alone = os::launch_free(program.as_os_str(), &args).map_err(|_| Failure::Io as u8)?;
    loop {
        if order.home.reach().is_some_and(|r| r.pid == alone.pid) {
            return Ok(());
        }
        match alone.ended() {
            // It can have been reached and finished within one look.
            Some(0) => return Ok(()),
            Some(code) => return Err(u8::try_from(code).unwrap_or(Failure::Internal as u8)),
            None => std::thread::sleep(Duration::from_millis(15)),
        }
    }
}

#[derive(Debug, Clone, Default)]
struct Given {
    home: Option<String>,
    session: Option<String>,
    microphone: Option<String>,
    app: Option<u32>,
    relaunch: Vec<String>,
    resume: bool,
    seen: Option<i64>,
    then: Option<Ask>,
    alone: bool,
}

fn parse(args: &[OsString]) -> Result<(String, Given), Failure> {
    let mut args = args.iter().map(|a| a.to_str().ok_or(Failure::Usage));
    let mode = args.next().ok_or(Failure::Usage)??.to_owned();
    if mode != "record" && mode != "listen" {
        return Err(Failure::Usage);
    }
    let mut given = Given::default();
    while let Some(name) = args.next() {
        let name = name?;
        let mut value = || args.next().ok_or(Failure::Usage)?;
        match name {
            "--home" => given.home = Some(value()?.to_owned()),
            "--session" => given.session = Some(value()?.to_owned()),
            "--microphone" => given.microphone = Some(value()?.to_owned()),
            "--app" => given.app = Some(value()?.parse().map_err(|_| Failure::Usage)?),
            "--relaunch" => {
                given.relaunch = serde_json::from_str(value()?).map_err(|_| Failure::Usage)?;
            }
            "--resume" => given.resume = true,
            "--seen" => given.seen = Some(value()?.parse().map_err(|_| Failure::Usage)?),
            "--then" => {
                given.then = Some(serde_json::from_str(value()?).map_err(|_| Failure::Usage)?);
            }
            ALONE => given.alone = true,
            _ => return Err(Failure::Usage),
        }
    }
    Ok((mode, given))
}

fn home(given: &Given) -> Result<Home, Failure> {
    Home::new(given.home.as_ref().ok_or(Failure::Usage)?.into())
}

fn order(given: Given) -> Result<Order, Failure> {
    Ok(Order {
        home: home(&given)?,
        session: given.session.ok_or(Failure::Usage)?,
        microphone: given.microphone,
        resume: given.resume,
        seen: given.seen,
        then: given.then,
        app: given.app.ok_or(Failure::Usage)?,
        relaunch: given.relaunch,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(args: &[&str]) -> Result<(String, Given), Failure> {
        parse(&args.iter().map(OsString::from).collect::<Vec<_>>())
    }

    #[test]
    fn reads_an_order() {
        let (mode, given) = read(&[
            "record",
            "--home",
            "C:\\a b",
            "--session",
            "0f4c",
            "--app",
            "7",
            "--relaunch",
            r#"["C:\\app.exe","--x"]"#,
        ])
        .unwrap();
        assert_eq!(mode, "record");
        assert_eq!(given.relaunch, [r"C:\app.exe", "--x"]);
        assert_eq!(
            (given.app, given.resume, given.alone),
            (Some(7), false, false)
        );
    }

    #[test]
    fn refuses_what_it_does_not_know() {
        for bad in [
            &[][..],
            &["erase"],
            &["record", "--home"],
            &["record", "--app", "x"],
            &["record", "--relaunch", "{}"],
            &["record", "--what"],
        ] {
            assert_eq!(read(bad).unwrap_err(), Failure::Usage, "{bad:?}");
        }
    }
}
