//! Recording into a real folder, and what is left of it after a sudden end.

#![allow(clippy::unwrap_used, clippy::panic)]

mod common;

use std::fs;
use std::io::Write;

use common::*;
use ieum_voice_core::machine::{Command, Event, Notice, OpenError};
use ieum_voice_core::recorder::{Options, Pcm, Recorder, SyncJob};
use ieum_voice_core::session::{Device, FinishReason, Gap, Reason, State, recover};
use ieum_voice_core::{Error, PER_MS};
use tempfile::tempdir;

const LONG: i64 = 10 * 60_000;

#[test]
fn what_goes_in_is_what_comes_out() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    assert!(matches!(r.commands[0], Command::Open { device: None, .. }));
    r.record(12_340);
    let s = r.finish();
    assert_eq!(s.state, State::Finished);
    assert_eq!(s.finish_reason, Some(FinishReason::Person));
    assert_eq!(s.duration_ms, 12_340);
    assert_eq!(s.started_at, ieum_voice_core::clock::to_iso(WALL));
    assert_eq!(s.audio.len(), 1);
    assert!(s.gaps.is_empty() && s.open_gap.is_none());
    let x = sound(dir.path(), &s);
    assert_eq!(x.len() as u64, 12_340 * PER_MS);
    assert_is_input(&x, 0);
    // Nothing is left to do, and a recovery finds nothing to change.
    let before = fs::read(dir.path().join("session.json")).unwrap();
    assert_eq!(recover(dir.path()).unwrap(), s);
    assert_eq!(fs::read(dir.path().join("session.json")).unwrap(), before);
}

#[test]
fn rate_and_channels_may_change_at_any_time() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    let mut exact = 0f64;
    for (rate, channels) in [
        (48_000u32, 4u16),
        (44_100, 2),
        (16_000, 1),
        (96_000, 2),
        (44_100, 1),
    ] {
        for _ in 0..100 {
            r.t += 10;
            let frames = rate as usize / 100;
            let x: Vec<i16> = (0..frames)
                .flat_map(|i| {
                    let at = exact + i as f64 * 48_000.0 / f64::from(rate);
                    let v = (voice(at.round() as u64) * 32_767.0) as i16;
                    std::iter::repeat_n(v, usize::from(channels))
                })
                .collect();
            exact += frames as f64 * 48_000.0 / f64::from(rate);
            r.rec.push(r.number, Pcm::I16(&x), rate, channels, now(r.t));
            r.poll();
        }
    }
    let s = r.finish();
    assert_eq!(s.duration_ms, 5_000);
    assert!(s.gaps.is_empty());
    let x = sound(dir.path(), &s);
    assert_eq!(x.len(), 5 * 48_000);
    assert_is_input(&x, 0);
}

#[test]
fn a_crash_at_any_moment_costs_less_than_a_second() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    for step in 0..60 {
        r.record(10 + step * 7 / 10 * 10);
        let copy = tempdir().unwrap();
        copy_dir(dir.path(), copy.path());
        let s = recover(copy.path()).unwrap();
        let recorded = r.given / PER_MS;
        assert!(
            recorded - s.duration_ms < 560,
            "{recorded} {}",
            s.duration_ms
        );
        assert_eq!(
            (s.state, s.finish_reason),
            (State::Finished, Some(FinishReason::Recovered))
        );
        let x = sound(copy.path(), &s);
        assert_eq!(x.len() as u64 / PER_MS, s.duration_ms);
        if x.len() > 48_000 {
            assert_is_input(&x, 0);
        }
    }
}

#[test]
fn a_power_cut_costs_less_than_five_seconds() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    for step in 0..40u64 {
        r.record(970);
        let copy = tempdir().unwrap();
        copy_dir(dir.path(), copy.path());
        // What was not synced may be missing, half there, or full of zeros.
        for (path, len) in &r.synced {
            let path = copy.path().join("audio").join(path.file_name().unwrap());
            let all = fs::read(&path).unwrap();
            let mut f = fs::File::create(&path).unwrap();
            f.write_all(&all[..*len as usize]).unwrap();
            let tail = &all[*len as usize..];
            match step % 4 {
                0 => {}
                1 => f.write_all(&tail[..tail.len() / 2]).unwrap(),
                2 => f.write_all(&vec![0; tail.len()]).unwrap(),
                _ => f.write_all(&vec![0xff; 70_000]).unwrap(),
            }
        }
        let s = recover(copy.path()).unwrap();
        let lost = r.given / PER_MS - s.duration_ms;
        assert!(lost < 5_000, "{lost}");
        let x = sound(copy.path(), &s);
        assert_eq!(x.len() as u64 / PER_MS, s.duration_ms);
    }
    assert!(r.jobs <= 12, "synced {} times in 39 seconds", r.jobs);
}

#[test]
fn opens_after_a_cut_at_random_places_of_a_long_recording() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(120_000);
    let path = &sound_files(dir.path())[0];
    let all = fs::read(path).unwrap();
    let copy = tempdir().unwrap();
    copy_dir(dir.path(), copy.path());
    let target = copy.path().join("audio/0001.opus");
    let mut seed = 12_345u64;
    for _ in 0..300 {
        seed = seed
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        let end = (seed >> 33) as usize % all.len();
        fs::write(&target, &all[..end]).unwrap();
        let s = recover(copy.path()).unwrap();
        // 4 kB a second, and less than a page is lost.
        let there = end as f64 / all.len() as f64 * 120_000.0;
        assert!(
            (s.duration_ms as f64 - there).abs() < 2_500.0,
            "{} {there}",
            s.duration_ms
        );
        fs::remove_file(copy.path().join("session.json")).unwrap();
    }
}

#[test]
fn a_folder_without_a_readable_session_file_still_gives_its_sound() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(3_000);
    drop(r);
    fs::write(dir.path().join("session.json"), b"{\"version\":1,\"sta").unwrap();
    fs::write(dir.path().join("session.json.tmp"), b"half").unwrap();
    fs::write(dir.path().join("audio/0002.opus"), b"").unwrap();
    fs::write(dir.path().join("audio/notes.txt"), b"?").unwrap();
    let s = recover(dir.path()).unwrap();
    assert!((2_480..3_000).contains(&s.duration_ms));
    assert_eq!(s.audio.len(), 1);
    assert!(s.started_at.starts_with("20"), "{}", s.started_at);
    assert_eq!(session(dir.path()), s);
    let empty = tempdir().unwrap();
    assert_eq!(recover(empty.path()).unwrap().duration_ms, 0);
}

#[test]
fn a_newer_session_file_is_read_and_not_written() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(3_000);
    drop(r);
    let text = br#"{"version":2,"state":"levitating","startedAt":"2026-12-20T05:30:00.000Z"}"#;
    fs::write(dir.path().join("session.json"), text).unwrap();
    let bytes = fs::read(dir.path().join("audio/0001.opus")).unwrap();
    let s = recover(dir.path()).unwrap();
    assert!(s.duration_ms > 2_400);
    assert_eq!(fs::read(dir.path().join("session.json")).unwrap(), text);
    assert_eq!(fs::read(dir.path().join("audio/0001.opus")).unwrap(), bytes);
    let again = Recorder::resume(dir.path(), &options(), Reason::Recorder, now(0));
    assert!(matches!(again, Err(Error::Closed)));
}

#[test]
fn never_starts_over_a_recording_that_is_there() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(1_000);
    drop(r);
    assert!(Recorder::start(dir.path(), &options(), now(0)).is_err());
    fs::remove_file(dir.path().join("session.json")).unwrap();
    assert!(Recorder::start(dir.path(), &options(), now(0)).is_err());
}

#[test]
fn goes_on_in_a_second_file_after_the_recorder_died() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(7_300);
    r.call(3_000);
    r.record(5_200);
    let t = r.t;
    drop(r);

    let rec = Recorder::resume(dir.path(), &options(), Reason::Recorder, now(t + 900)).unwrap();
    let mut r = Rig::with(rec, dir.path(), t + 900);
    r.given = 12_500 * PER_MS;
    r.record(4_000);
    let s = r.finish();
    assert_eq!(s.audio.len(), 2);
    assert_eq!(s.audio[1].file, "audio/0002.opus");
    assert_eq!(s.audio[1].start_ms, s.audio[0].duration_ms);
    let first = s.audio[0].duration_ms;
    assert!((12_000..=12_500).contains(&first));
    assert_eq!(s.gaps.len(), 2);
    assert_eq!(
        s.gaps[0],
        Gap {
            at_ms: 7_300,
            length_ms: 3_000,
            reason: Reason::Call
        }
    );
    let gap = &s.gaps[1];
    assert_eq!((gap.at_ms, &gap.reason), (first, &Reason::Recorder));
    // Time away, and the sound that was lost: the whole is as long as the clock.
    assert_eq!(gap.length_ms + first, 12_500 + 900);
    assert_eq!(s.started_at, ieum_voice_core::clock::to_iso(WALL));
    let x = sound(dir.path(), &s);
    assert_eq!(x.len() as u64 / PER_MS, s.duration_ms);
    assert_is_input(&x[x.len() - 4_000 * PER_MS as usize..], 12_500 * PER_MS);
}

#[test]
fn dies_again_and_again() {
    let dir = tempdir().unwrap();
    let mut t = 0;
    for n in 0..6u32 {
        let mut r = if n == 0 {
            Rig::start(dir.path())
        } else {
            let rec = Recorder::resume(dir.path(), &options(), Reason::Recorder, now(t)).unwrap();
            Rig::with(rec, dir.path(), t)
        };
        // Every third one dies before any sound.
        if n % 3 != 2 {
            r.record(1_500);
        }
        t = r.t + 400;
    }
    let s = recover(dir.path()).unwrap();
    assert_eq!(s.audio.len(), 4);
    assert!(s.duration_ms > 4 * 980);
    let total: u64 = s.gaps.iter().map(|g| g.length_ms).sum();
    // The breaks make up for what each crash lost, but for the last one.
    let clock = 4 * 1_500 + 4 * 400;
    let told = s.duration_ms + total;
    assert!(
        (clock - 560..=clock).contains(&told),
        "{told} of {clock}: {s:?}"
    );
}

#[test]
fn a_pause_and_a_question_live_through_a_crash() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(5_000);
    r.call(LONG + 100);
    r.record(3_000);
    r.event(Event::Pause);
    let s = session(dir.path());
    assert_eq!((s.state, s.confirm_from_ms), (State::Paused, Some(5_000)));
    assert_eq!(s.open_gap.as_ref().unwrap().at_ms, 8_000);
    let t = r.t + 60_000;
    drop(r);
    let rec = Recorder::resume(dir.path(), &options(), Reason::Recorder, now(t)).unwrap();
    let mut r = Rig::with(rec, dir.path(), t);
    assert!(
        r.commands.is_empty(),
        "a pause does not open the microphone"
    );
    r.event(Event::Resume);
    r.record(2_000);
    assert_eq!(r.rec.status().confirm_from_ms, Some(5_000));
    r.event(Event::DiscardAndFinish {
        confirm_from_ms: 5_000,
    });
    let s = r.end();
    assert_eq!((s.duration_ms, s.audio.len(), s.gaps.len()), (5_000, 1, 0));
    assert_eq!(sound_files(dir.path()).len(), 1, "the later file is gone");
    assert_eq!(sound(dir.path(), &s).len() as u64, 5_000 * PER_MS);
}

#[test]
fn discarding_cuts_to_the_sample() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(7_330);
    r.call(LONG + 100);
    r.record(61_230);
    let whole = {
        let copy = tempdir().unwrap();
        copy_dir(dir.path(), copy.path());
        sound(copy.path(), &recover(copy.path()).unwrap())
    };
    r.event(Event::DiscardAndFinish {
        confirm_from_ms: 7_330,
    });
    let s = r.end();
    assert_eq!(
        (s.duration_ms, s.cut_at_sample, s.gaps.len()),
        (7_330, None, 0)
    );
    let x = sound(dir.path(), &s);
    assert_eq!(x.len() as u64, 7_330 * PER_MS);
    assert_eq!(x, whole[..x.len()]);
    assert_eq!(recover(dir.path()).unwrap(), s);
}

#[test]
fn a_cut_that_a_power_cut_stopped_is_finished_later() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(7_330);
    r.call(LONG + 100);
    r.record(10_000);
    // The session file says what to cut, the sound is still whole.
    let mut s = session(dir.path());
    s.cut_at_sample = Some(7_330 * PER_MS);
    s.state = State::Finished;
    drop(r);
    fs::write(
        dir.path().join("session.json"),
        serde_json::to_vec(&s).unwrap(),
    )
    .unwrap();
    let s = recover(dir.path()).unwrap();
    assert_eq!((s.duration_ms, s.cut_at_sample), (7_330, None));
    assert_eq!(session(dir.path()).cut_at_sample, None);
}

#[test]
fn the_app_gone_for_ten_minutes_ends_it_with_all_the_sound() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(5_000);
    r.event(Event::AppLeft);
    r.record(LONG);
    let s = r.end();
    assert_eq!(s.finish_reason, Some(FinishReason::AppAbsent));
    assert_eq!(s.duration_ms, 5_000 + LONG as u64);
}

#[test]
fn a_silent_microphone_is_told_and_recorded() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    for _ in 0..1_200 {
        r.t += 10;
        r.rec
            .push(r.number, Pcm::I16(&[0; 441]), 44_100, 1, now(r.t));
        r.poll();
    }
    assert_eq!(r.notices(), [Notice::NoSound]);
    assert!(r.rec.status().no_sound);
    assert_eq!(r.finish().duration_ms, 12_000);
}

#[test]
fn a_job_that_was_never_run_is_handed_out_again() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(1_000);
    r.rec.event(Event::Pause, now(r.t));
    assert!(
        r.rec.poll(now(r.t)).sync.is_some(),
        "dropped without running"
    );
    r.silent(1_000);
    assert_eq!(session(dir.path()).state, State::Paused);
}

#[test]
fn a_rate_that_makes_no_sense_is_not_recorded() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.rec
        .push(r.number, Pcm::F32(&[0.5; 480]), 4_000_000_000, 1, now(10));
    r.rec.push(r.number, Pcm::F32(&[0.5; 480]), 0, 0, now(10));
    assert_eq!(r.finish().duration_ms, 0);
}

#[test]
fn status_tells_level_and_time() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(1_000);
    let s = r.rec.status();
    assert_eq!((s.duration_ms, s.state), (1_000, State::Recording));
    assert!(s.level > 0.1 && s.level <= 1.0);
    assert!(r.rec.status().level < f32::EPSILON);
}

/// Another program that reads the file without sharing it, as some virus
/// scanners do.
#[cfg(windows)]
#[test]
fn a_locked_session_file_is_written_later() {
    use std::os::windows::fs::OpenOptionsExt;
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(1_000);
    let lock = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(dir.path().join("session.json"))
        .unwrap();
    r.rec.event(Event::Pause, now(r.t));
    let mut failed = 0;
    for _ in 0..40 {
        r.t += 100;
        let step = r.rec.poll(now(r.t));
        r.commands.extend(step.commands);
        failed += usize::from(step.sync.is_some_and(|j| j.run().is_err()));
    }
    assert!((5..=9).contains(&failed), "{failed}");
    assert_eq!(r.notices(), [Notice::CannotWrite]);
    assert_eq!(r.rec.status().notices, [Notice::CannotWrite]);
    drop(lock);
    r.silent(1_000);
    assert!(r.rec.status().notices.is_empty());
    assert_eq!(session(dir.path()).state, State::Paused);
    assert_eq!(r.finish().duration_ms, 1_000);
}

/// A scanner that holds the file for a moment, again and again.
#[cfg(windows)]
#[test]
fn a_short_hold_of_the_session_file_is_nobodys_business() {
    use std::os::windows::fs::OpenOptionsExt;
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.tolerant = true;
    for _ in 0..5 {
        r.record(3_900);
        let hold = fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(dir.path().join("session.json"))
            .unwrap();
        r.record(300);
        drop(hold);
        r.record(600);
    }
    assert!(r.notices().is_empty(), "{:?}", r.notices());
    assert_eq!(r.finish().duration_ms, 24_000);
}

/// Being unable to read what is there must never end in writing over it.
#[cfg(windows)]
#[test]
fn held_files_are_waited_for_and_never_taken_for_missing() {
    use std::os::windows::fs::OpenOptionsExt;
    use std::time::Duration;
    let hold = |path: &std::path::Path, share: u32| {
        fs::OpenOptions::new()
            .read(true)
            .share_mode(share)
            .open(path)
            .unwrap()
    };
    for (file, share) in [
        ("session.json", 4),
        ("session.json", 0),
        ("audio/0001.opus", 0),
    ] {
        let dir = tempdir().unwrap();
        let mut r = Rig::start(dir.path());
        r.record(5_000);
        r.call(60_000);
        r.record(5_000);
        r.event(Event::Pause);
        let t = r.t;
        drop(r);
        let path = dir.path().join(file);
        let before = session(dir.path());
        let held = hold(&path, share);
        assert!(matches!(recover(dir.path()), Err(Error::Locked)), "{file}");
        let again = Recorder::resume(dir.path(), &options(), Reason::Recorder, now(t));
        assert!(matches!(again, Err(Error::Locked)), "{file}");
        assert!(Recorder::start(dir.path(), &options(), now(t)).is_err());
        drop(held);
        assert_eq!(session(dir.path()), before);
        // A short hold only makes it take a little longer.
        let held = hold(&path, share);
        let release = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(150));
            drop(held);
        });
        let rec = Recorder::resume(dir.path(), &options(), Reason::Recorder, now(t)).unwrap();
        release.join().unwrap();
        let r = Rig::with(rec, dir.path(), t);
        assert_eq!(session(dir.path()).gaps.len(), 1);
        assert_eq!(session(dir.path()).state, State::Paused);
        drop(r);
    }
}

#[test]
fn one_recorder_holds_the_folder_until_it_is_done() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(5_000);
    let closed_out = |dir: &std::path::Path| {
        matches!(recover(dir), Err(Error::InUse))
            && matches!(
                Recorder::resume(dir, &options(), Reason::Recorder, now(0)),
                Err(Error::InUse)
            )
            && matches!(Recorder::start(dir, &options(), now(0)), Err(Error::InUse))
    };
    assert!(closed_out(dir.path()));
    r.record(5_000);
    // Reading along is fine.
    assert_eq!(session(dir.path()).state, State::Recording);
    assert!(sound(dir.path(), &session(dir.path())).len() > 48_000);
    let s = r.finish();
    assert_eq!(s.duration_ms, 10_000);
    // Finished was said: the folder is free although the recorder still exists.
    assert_eq!(recover(dir.path()).unwrap(), s);
    fs::remove_dir_all(dir.path()).unwrap();
    assert!(!dir.path().exists());
    drop(r);

    // A recorder that dies lets go as well, also with a job still out.
    let dir = tempdir().unwrap();
    let mut rec = Recorder::start(dir.path(), &options(), now(0)).unwrap();
    let job = rec.poll(now(0)).sync.unwrap();
    drop(rec);
    assert!(closed_out(dir.path()), "the job still writes");
    drop(job);
    assert!(Recorder::resume(dir.path(), &options(), Reason::Recorder, now(0)).is_ok());
}

#[test]
fn a_newer_file_of_any_shape_is_left_alone() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(3_000);
    drop(r);
    for text in [
        r#"{"version":2,"state":{"k":"recording"},"gaps":{"a":1}}"#,
        r#"{"version":"2b","gaps":[]}"#,
        r#"{"version":99999999999,"startedAt":7}"#,
    ] {
        fs::write(dir.path().join("session.json"), text).unwrap();
        assert!(recover(dir.path()).unwrap().duration_ms > 2_400);
        assert!(Recorder::resume(dir.path(), &options(), Reason::Recorder, now(0)).is_err());
        assert_eq!(
            fs::read_to_string(dir.path().join("session.json")).unwrap(),
            text
        );
    }
}

#[test]
fn a_night_is_asked_about_also_when_the_recorder_died_in_it() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(5_000);
    let t = r.t + 12 * 3_600_000;
    drop(r);
    let rec = Recorder::resume(dir.path(), &options(), Reason::Sleep, now(t)).unwrap();
    let mut r = Rig::with(rec, dir.path(), t);
    assert!(matches!(
        r.commands[..],
        [Command::Notify {
            notice: Notice::AskAfterSleep { .. }
        }]
    ));
    assert_eq!(session(dir.path()).state, State::Asking);
    r.event(Event::Resume);
    r.record(1_000);
    let s = r.finish();
    assert_eq!(s.gaps.len(), 1);
    assert_eq!(s.gaps[0].reason, Reason::Sleep);
}

#[test]
fn what_was_missing_before_that_night_stays_in_the_note() {
    for seen in [true, false] {
        let dir = tempdir().unwrap();
        let mut r = Rig::start(dir.path());
        r.record(5_000);
        r.event(Event::OpenFailed {
            number: r.number,
            why: OpenError::Failed,
        });
        r.silent(60_000);
        let (last, t) = (r.t, r.t + 8 * 3_600_000);
        drop(r);
        // Whoever heard of it knows that it lived for a minute; else its own account does.
        let json = fs::File::options()
            .write(true)
            .open(dir.path().join("session.json"));
        let written = now(last - 20_000).wall_ms as u64;
        let written = std::time::UNIX_EPOCH + std::time::Duration::from_millis(written);
        json.unwrap().set_modified(written).unwrap();
        let (seen, known) = if seen {
            (Some(now(last).wall_ms), 60_000)
        } else {
            (None, 40_000)
        };
        let rec =
            Recorder::resume_seen(dir.path(), &options(), Reason::Sleep, seen, now(t)).unwrap();
        let mut r = Rig::with(rec, dir.path(), t);
        assert_eq!(session(dir.path()).state, State::Asking);
        let s = r.finish();
        let gap = Gap {
            at_ms: s.duration_ms,
            length_ms: known,
            reason: Reason::Microphone,
        };
        assert_eq!(s.gaps, [gap]);
    }
}

#[test]
fn a_loop_that_stood_still_loses_nothing() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(5_000);
    r.commands.clear();
    // Twenty seconds without a poll; the sound waited and comes first.
    let x = [0.1f32; 4_800];
    for _ in 0..200 {
        r.t += 100;
        r.rec.push(r.number, Pcm::F32(&x), 48_000, 1, now(r.t));
    }
    r.poll();
    assert!(r.commands.is_empty());
    let s = r.finish();
    assert_eq!((s.duration_ms, s.gaps.len()), (25_000, 0));
}

/// Jobs that run late on another thread, rates that change, pauses, lost
/// microphones, stalls and crashes, in any order: sound, time and breaks agree.
#[test]
fn whatever_happens_the_files_and_the_account_agree() {
    let mut seed = 7u64;
    let mut random = move |n: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed % n
    };
    let rates = [
        8_000u32, 11_025, 16_000, 22_050, 44_100, 48_000, 96_000, 7_999,
    ];
    let device = |id: &str| Device {
        id: id.into(),
        name: id.into(),
    };
    let options = Options {
        microphone: Some("b".into()),
        ..options()
    };
    for round in 0..80 {
        let dir = tempdir().unwrap();
        let mut rec = Recorder::start(dir.path(), &options, now(0)).unwrap();
        let (mut t, mut rate) = (0i64, 48_000);
        // The streams that are open, the older one first.
        let mut open: Vec<u64> = vec![];
        let mut job: Option<SyncJob> = None;
        let mut done = None;
        for step in 0..900 {
            t += 20;
            if step < 500 {
                if random(40) == 0 {
                    rate = rates[random(8) as usize];
                }
                for number in open.clone() {
                    let v = if random(5) == 0 { 0.0 } else { 0.1 };
                    let x = vec![v; rate as usize / 50];
                    rec.push(number, Pcm::F32(&x), rate, 1, now(t));
                }
                let number = open.get(random(2) as usize).copied().unwrap_or(1);
                let event = match random(80) {
                    0 => Some(Event::Pause),
                    1 => Some(Event::Resume),
                    2 => Some(Event::Lost { number }),
                    3 => {
                        t += random(3_000) as i64;
                        None
                    }
                    4 => Some(Event::Interrupted {
                        reason: Reason::Call,
                    }),
                    5 | 6 => Some(Event::InterruptionEnded),
                    7 => Some(Event::AppCame),
                    8 => Some(Event::OpenFailed {
                        number,
                        why: OpenError::Failed,
                    }),
                    9 => Some(Event::Devices {
                        devices: vec![device("a")],
                    }),
                    10 => Some(Event::Devices {
                        devices: vec![device("a"), device("b")],
                    }),
                    11 => Some(Event::Opened {
                        number,
                        device: device("b"),
                        restarted: false,
                    }),
                    _ => None,
                };
                if let Some(Event::Lost { number } | Event::OpenFailed { number, .. }) = &event {
                    open.retain(|n| n != number);
                }
                if let Some(event) = event {
                    rec.event(event, now(t));
                }
                // Without an account the age of the files counts, and this clock is
                // not theirs.
                let account = dir.path().join("session.json").exists();
                if step > 20 && random(150) == 0 && account {
                    drop(job.take());
                    drop(rec);
                    let copy = tempdir().unwrap();
                    copy_dir(dir.path(), copy.path());
                    let there = recover(copy.path()).unwrap().duration_ms;
                    rec = Recorder::resume(dir.path(), &options, Reason::Recorder, now(t)).unwrap();
                    assert_eq!(rec.status().duration_ms, there);
                    open.clear();
                }
            } else if step == 500 {
                rec.event(
                    Event::Finish {
                        reason: FinishReason::Person,
                    },
                    now(t),
                );
            }
            let s = rec.poll(now(t));
            for c in s.commands {
                match c {
                    Command::Open {
                        number,
                        keep_current,
                        ..
                    } => {
                        if !keep_current {
                            open.clear();
                        }
                        open.push(number);
                    }
                    Command::Close { number } => open.retain(|n| number.is_some_and(|c| c != *n)),
                    Command::Finished { complete, .. } => done = Some(complete),
                    Command::Notify { .. } => {}
                }
            }
            if let Some(j) = s.sync {
                assert!(job.replace(j).is_none());
            }
            if random(10) == 0
                && let Some(j) = job.take()
            {
                j.run().unwrap();
            }
        }
        assert_eq!(done, Some(true), "round {round}");
        assert!(open.is_empty());
        let s = session(dir.path());
        let x = sound(dir.path(), &s);
        assert_eq!(x.len() as u64 / PER_MS, s.duration_ms, "round {round}");
        assert!(s.gaps.is_sorted_by_key(|g| g.at_ms));
        assert!(s.gaps.iter().all(|g| g.at_ms <= s.duration_ms));
        // Nothing is counted twice: sound and breaks fit into the time there was.
        let away: u64 = s.gaps.iter().map(|g| g.length_ms).sum();
        assert!(
            s.duration_ms + away <= t as u64 - 400 * 20 + 400,
            "round {round}: {} and {away} in {t}",
            s.duration_ms
        );
        assert_eq!(recover(dir.path()).unwrap(), s, "round {round}");
    }
}

#[test]
fn a_pause_that_was_over_does_not_come_back_with_a_crash() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(5_000);
    r.event(Event::Pause);
    let paused = fs::read(dir.path().join("session.json")).unwrap();
    r.silent(3_000);
    r.event(Event::Resume);
    r.record(4_000);
    let t = r.t;
    drop(r);
    // The disk was too slow for the account, not for the sound.
    fs::write(dir.path().join("session.json"), paused).unwrap();
    let rec = Recorder::resume(dir.path(), &options(), Reason::Recorder, now(t + 500)).unwrap();
    let mut r = Rig::with(rec, dir.path(), t + 500);
    r.record(1_000);
    let s = r.finish();
    assert_eq!(s.gaps.len(), 1);
    assert_eq!(s.duration_ms + s.gaps[0].length_ms, 13_500);
}

#[test]
fn what_was_missing_after_a_pause_lives_through_a_crash() {
    for sound_behind_it in [false, true] {
        let dir = tempdir().unwrap();
        let mut r = Rig::start(dir.path());
        r.record(5_000);
        r.event(Event::Pause);
        r.silent(60_000);
        r.event(Event::Resume);
        r.event(Event::OpenFailed {
            number: r.number,
            why: OpenError::Failed,
        });
        r.silent(240_000);
        let s = session(dir.path());
        let pause = Gap {
            at_ms: 5_000,
            length_ms: 60_000,
            reason: Reason::Pause,
        };
        assert_eq!(s.gaps, [pause]);
        let open = s.open_gap.unwrap();
        assert_eq!((open.at_ms, open.reason), (5_000, Reason::Microphone));
        let mut clock = 305_000;
        // Ended there, what is missing is as long as the recorder is known to have lived.
        let mut known = 240_000 - 60_000..=240_000;
        if sound_behind_it {
            // The disk was too slow for the account, not for the sound.
            let old = fs::read(dir.path().join("session.json")).unwrap();
            r.record(4_000);
            clock += 4_000;
            known = 240_000..=240_600;
            r.dies();
            fs::write(dir.path().join("session.json"), old).unwrap();
        } else {
            r.dies();
        }
        let copy = tempdir().unwrap();
        copy_dir(dir.path(), copy.path());
        // Another recorder that died before it could do anything changes nothing.
        let later = now(clock + 200);
        drop(Recorder::resume(copy.path(), &options(), Reason::Recorder, later).unwrap());
        // The last milliseconds of a file that was not finished are lost.
        let at_the_break = |g: &Gap| (4_990..=5_000).contains(&g.at_ms);
        let is_pause =
            |g: &Gap| at_the_break(g) && (g.length_ms, &g.reason) == (60_000, &Reason::Pause);
        let is_missed = |g: &Gap| {
            at_the_break(g) && known.contains(&g.length_ms) && g.reason == Reason::Microphone
        };
        let recovered = recover(copy.path()).unwrap();
        assert!(
            matches!(&recovered.gaps[..], [a, b] if is_pause(a) && is_missed(b)),
            "{:?}",
            recovered.gaps
        );
        assert_eq!(recover(copy.path()).unwrap(), recovered, "only once");

        let t = clock + 500;
        let rec = Recorder::resume(dir.path(), &options(), Reason::Recorder, now(t)).unwrap();
        let mut r = Rig::with(rec, dir.path(), t);
        r.record(1_000);
        let s = r.finish();
        assert!(is_pause(&s.gaps[0]), "{:?}", s.gaps);
        if sound_behind_it {
            let recorder = (s.gaps[2].at_ms, &s.gaps[2].reason);
            assert_eq!(recorder, (recovered.duration_ms, &Reason::Recorder));
            assert!(s.gaps.len() == 3 && is_missed(&s.gaps[1]), "{:?}", s.gaps);
        } else {
            assert_eq!(s.gaps.len(), 2);
        }
        // Nothing is counted twice.
        let away: u64 = s.gaps.iter().map(|g| g.length_ms).sum();
        let clock = t as u64 + 1_000;
        assert!((clock - 10..=clock).contains(&(s.duration_ms + away)));
    }
}

/// An iPhone ends an app that has had no sound for half a minute, and the person may want no more
/// of that recording.
#[test]
fn a_recording_that_ends_with_its_recorder_in_a_call_says_so() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(5_000);
    r.event(call());
    let jobs = r.jobs;
    r.silent(15 * 60_000 + 30_000);
    assert_eq!(r.jobs - jobs, 15, "a sign of life every minute");
    r.dies();
    let s = recover(dir.path()).unwrap();
    let gap = &s.gaps[..];
    assert!(
        matches!(gap, [g] if g.at_ms == s.duration_ms && g.reason == Reason::Call),
        "{gap:?}"
    );
    assert!(
        (14 * 60_000..=15 * 60_000 + 100).contains(&gap[0].length_ms),
        "{gap:?}"
    );
    assert_eq!(recover(dir.path()).unwrap(), s);

    // Paused, nothing is missed, and nothing is written again and again.
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(5_000);
    r.event(Event::Pause);
    let jobs = r.jobs;
    r.silent(15 * 60_000);
    assert_eq!(r.jobs, jobs);
    r.dies();
    assert!(recover(dir.path()).unwrap().gaps.is_empty());

    // Files whose age makes no sense: that it broke off is certain all the same.
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(5_000);
    r.event(call());
    r.silent(90_000);
    r.said_at = -600_000;
    r.dies();
    assert_eq!(recover(dir.path()).unwrap().gaps[0].length_ms, 1);
}

/// The half page a crash leaves is cut off, and the file goes on saying when the last sound came.
#[test]
fn opening_a_folder_does_not_make_its_sound_younger() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(5_000);
    r.dies();
    let path = sound_files(dir.path()).pop().unwrap();
    let changed = fs::metadata(&path).unwrap().modified().unwrap();
    let len = fs::metadata(&path).unwrap().len();
    let mut file = fs::File::options().append(true).open(&path).unwrap();
    file.write_all(&[7; 500]).unwrap();
    file.set_modified(changed).unwrap();
    drop(file);
    recover(dir.path()).unwrap();
    let now = fs::metadata(&path).unwrap();
    assert_eq!((now.len(), now.modified().unwrap()), (len, changed));
}

fn call() -> Event {
    Event::Interrupted {
        reason: Reason::Call,
    }
}
