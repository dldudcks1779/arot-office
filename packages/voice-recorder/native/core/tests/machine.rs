//! Every row of the tables that say what a break does (spec 3.4 and 3.5),
//! with a clock that is moved by hand.

#![allow(clippy::unwrap_used, clippy::panic)]

use ieum_voice_core::PER_MS;
use ieum_voice_core::clock::Now;
use ieum_voice_core::machine::{
    ClosedBreak, Command, Event, Limits, Machine, Notice, OpenError, Pick, Platform, Saved, Take,
};
use ieum_voice_core::session::{Device, FinishReason, Reason, State};

const MINUTE: i64 = 60_000;
const LONG: i64 = 10 * MINUTE;

struct Sim {
    m: Machine,
    t: i64,
    ms: u64,
    speech: bool,
    zero: bool,
    opens: Vec<Option<String>>,
    /// The number of the last one, and which of them keep the running stream.
    number: u64,
    beside: Vec<bool>,
    /// The last one the platform has answered.
    answered: u64,
    notices: Vec<Notice>,
    closes: usize,
    /// Single streams that were closed, and the one sound comes from.
    closed: Vec<u64>,
    stream: Option<u64>,
    waiting: u64,
}

fn at(t: i64) -> Now {
    Now {
        boot_ms: 5_000_000 + t,
        wall_ms: 1_800_000_000_000 + t,
    }
}

fn device(id: &str) -> Device {
    Device {
        id: id.into(),
        name: format!("Microphone {id}"),
    }
}

fn devices(ids: &[&str]) -> Event {
    Event::Devices {
        devices: ids.iter().map(|i| device(i)).collect(),
    }
}

impl Sim {
    fn new(platform: Platform, chosen: Option<&str>) -> Self {
        Self::with(Machine::start(
            Limits::default(),
            platform,
            chosen.map(Into::into),
            at(0),
        ))
    }

    fn with(m: Machine) -> Self {
        let mut s = Sim {
            m,
            t: 0,
            ms: 0,
            speech: true,
            zero: false,
            opens: vec![],
            number: 0,
            beside: vec![],
            answered: 0,
            notices: vec![],
            closes: 0,
            closed: vec![],
            stream: None,
            waiting: 0,
        };
        s.take();
        s
    }

    fn computer() -> Self {
        let mut s = Self::new(Platform::Computer, None);
        s.record(5_000);
        s.clear();
        s
    }

    fn clear(&mut self) {
        self.opens.clear();
        self.beside.clear();
        self.notices.clear();
        self.closes = 0;
        self.closed.clear();
    }

    fn take(&mut self) {
        for c in self.m.take_commands() {
            match c {
                Command::Open {
                    number,
                    device,
                    keep_current,
                } => {
                    assert_eq!(number, self.number + 1);
                    self.number = number;
                    self.beside.push(keep_current);
                    let running = self.stream.unwrap_or(number - 1);
                    self.stream = keep_current.then_some(running);
                    self.opens.push(device);
                }
                Command::Close { number: None } => self.closes += 1,
                Command::Close { number: Some(n) } => self.closed.push(n),
                Command::Notify { notice } => self.notices.push(notice),
                Command::Finished { .. } => panic!("the machine does not say this"),
            }
        }
    }

    /// One piece of 100 ms that ends now. Says whether it was taken.
    fn piece(&mut self) -> bool {
        self.piece_of(self.stream.unwrap_or(self.number), 100, self.zero)
    }

    /// The same from any stream. Adds up to the note as the recorder does.
    fn piece_of(&mut self, number: u64, ms: i64, zero: bool) -> bool {
        let take = self.m.sound(number, at(self.t), ms, zero);
        let taken = match take {
            Take::No => {
                self.waiting = 0;
                false
            }
            Take::Wait => {
                self.waiting += ms as u64;
                false
            }
            Take::Yes { skip_ms } => {
                self.ms += std::mem::take(&mut self.waiting) + (ms - skip_ms) as u64;
                self.m
                    .recorded(at(self.t), self.ms * PER_MS, zero, self.speech);
                true
            }
        };
        self.take();
        taken
    }

    fn record(&mut self, ms: i64) {
        for _ in 0..ms / 100 {
            self.t += 100;
            self.piece();
            self.m.poll(at(self.t));
            self.take();
        }
    }

    /// Time goes by, the loop runs, no sound comes.
    fn silent(&mut self, ms: i64) {
        let end = self.t + ms;
        while self.t < end {
            self.t = (self.t + 100).min(end);
            self.m.poll(at(self.t));
            self.take();
        }
    }

    /// The computer is asleep: nothing runs at all.
    fn sleep(&mut self, ms: i64) {
        self.t += ms;
        self.m.poll(at(self.t));
        self.take();
    }

    fn event(&mut self, e: Event) {
        self.m.event(e, at(self.t));
        self.take();
    }

    /// Both streams run and are pushed for a while, the older one first.
    fn trial(&mut self, ms: i64) {
        self.both(ms, false, self.zero);
    }

    /// The same, saying which of them gives only zeros.
    fn both(&mut self, ms: i64, old_zero: bool, new_zero: bool) {
        let (old, new) = (self.stream.unwrap(), self.number);
        for _ in 0..ms / 100 {
            self.t += 100;
            self.piece_of(old, 100, old_zero);
            self.piece_of(new, 100, new_zero);
            self.m.poll(at(self.t));
            self.take();
        }
        if self.closed.contains(&old) {
            self.stream = None;
        }
    }

    fn lost(&mut self) {
        self.event(Event::Lost {
            number: self.number,
        });
    }

    fn fails(&mut self, why: OpenError) {
        self.answered = self.number;
        self.event(Event::OpenFailed {
            number: self.number,
            why,
        });
    }

    fn opened(&mut self, id: &str) {
        self.answered = self.number;
        self.event(Event::Opened {
            number: self.number,
            device: device(id),
            restarted: false,
        });
    }

    fn gaps(&self) -> Vec<(u64, u64, Reason)> {
        let one = |g: &ClosedBreak| (g.at / PER_MS, g.length_ms, g.reason.clone());
        self.m.gaps().iter().map(one).collect()
    }
}

fn call() -> Event {
    Event::Interrupted {
        reason: Reason::Call,
    }
}

// ---- calls and microphones (3.4, first row) -------------------------------

#[test]
fn a_call_of_ten_minutes_goes_on_by_itself_and_a_longer_one_asks() {
    for platform in [Platform::Computer, Platform::Phone] {
        for (length, asks) in [
            (1_000, false),
            (LONG - 100, false),
            (LONG, false),
            (LONG + 100, true),
        ] {
            let mut s = Sim::new(platform, None);
            s.record(5_000);
            s.event(call());
            assert_eq!(s.m.state(), State::WaitingMicrophone);
            assert_eq!(s.m.open_break().unwrap().reason, Reason::Call);
            s.clear();
            s.silent(length);
            s.clear();
            s.event(Event::InterruptionEnded);
            assert_eq!(s.opens, [None]);
            s.t += 100;
            assert!(s.piece());
            assert_eq!(s.m.state(), State::Recording);
            assert_eq!(s.gaps(), [(5_000, length as u64, Reason::Call)]);
            assert_eq!(s.m.confirm_from_ms(), asks.then_some(5_000));
            let asked = Notice::AskAfterBreak {
                confirm_from_ms: 5_000,
                reason: Reason::Call,
                length_ms: length as u64,
            };
            assert_eq!(s.notices.contains(&asked), asks);
            // Without an answer it just goes on.
            s.record(3 * LONG);
            assert_eq!(s.m.state(), State::Recording);
            assert_eq!(s.m.samples(), (5_100 + 3 * LONG as u64) * PER_MS);
        }
    }
}

#[test]
fn keep_recording_closes_the_question_and_keeps_everything() {
    let mut s = long_call();
    s.record(60_000);
    s.event(Event::KeepRecording {
        confirm_from_ms: 4_999,
    });
    assert_eq!(
        s.m.confirm_from_ms(),
        Some(5_000),
        "an answer to another question"
    );
    s.event(Event::KeepRecording {
        confirm_from_ms: 5_000,
    });
    assert_eq!(s.m.confirm_from_ms(), None);
    assert_eq!(s.m.state(), State::Recording);
    assert_eq!(s.gaps().len(), 1);
}

/// What was missed at the end is missed all the same, and the note says so.
#[test]
fn a_break_that_the_end_comes_into_is_written_down() {
    let finish = || Event::Finish {
        reason: FinishReason::Person,
    };
    // The call goes on.
    let mut s = Sim::computer();
    s.event(call());
    s.silent(20_000);
    s.event(finish());
    assert_eq!(s.gaps(), [(5_000, 20_000, Reason::Call)]);

    // It is over and the microphone is open again, but no sound has come from it yet.
    let mut s = Sim::computer();
    s.event(call());
    s.silent(20_000);
    s.event(Event::InterruptionEnded);
    s.silent(300);
    s.event(finish());
    assert_eq!(s.gaps(), [(5_000, 20_300, Reason::Call)]);

    // However long it was, nobody is asked about a part that does not exist.
    let mut s = Sim::computer();
    s.event(call());
    s.silent(LONG * 2);
    s.clear();
    s.event(finish());
    assert_eq!(s.gaps(), [(5_000, (LONG * 2) as u64, Reason::Call)]);
    assert!(s.notices.is_empty() && s.m.confirm_from_ms().is_none());

    // It did not come back after a crash either.
    let mut s = resumed(saved(State::Recording, 3_000));
    s.silent(4_000);
    s.event(finish());
    assert_eq!(s.gaps(), [(5_000, 7_000, Reason::Recorder)]);

    // Whoever goes on and ends it before there is sound had paused, no more.
    let mut s = Sim::computer();
    s.event(Event::Pause);
    s.silent(20_000);
    s.event(Event::Resume);
    s.silent(300);
    s.event(finish());
    assert!(s.gaps().is_empty(), "{:?}", s.gaps());
    let mut s = Sim::computer();
    s.sleep(LONG + 1_000);
    s.event(Event::Resume);
    s.silent(300);
    s.event(finish());
    assert!(s.gaps().is_empty(), "{:?}", s.gaps());

    // Whoever pauses and then ends it has missed nothing, and before the first sound there is no note.
    let mut s = Sim::computer();
    s.event(Event::Pause);
    s.silent(20_000);
    s.event(finish());
    assert!(s.gaps().is_empty());
    let mut s = Sim::new(Platform::Phone, None);
    s.event(call());
    s.silent(20_000);
    s.event(finish());
    assert!(s.gaps().is_empty());
}

fn long_call() -> Sim {
    let mut s = Sim::computer();
    s.event(call());
    s.silent(LONG + 100);
    s.event(Event::InterruptionEnded);
    s
}

#[test]
fn discard_goes_back_to_where_it_went_on() {
    let mut s = long_call();
    s.record(60_000);
    s.event(Event::Pause);
    s.silent(5_000);
    s.event(Event::Resume);
    s.record(10_000);
    assert_eq!(s.gaps().len(), 2);
    s.event(Event::DiscardAndFinish {
        confirm_from_ms: 5_000,
    });
    assert_eq!(s.m.finished(), Some(FinishReason::Person));
    assert_eq!(s.m.cut(), Some(5_000 * PER_MS));
    assert_eq!(s.m.samples(), 5_000 * PER_MS);
    assert!(s.gaps().is_empty());
    assert_eq!(s.m.confirm_from_ms(), None);
}

/// The break it ends in lies behind the cut, so it goes as well.
#[test]
fn discard_in_the_middle_of_another_break_leaves_nothing_behind_the_cut() {
    let mut s = long_call();
    s.record(60_000);
    s.event(call());
    s.silent(20_000);
    s.event(Event::DiscardAndFinish {
        confirm_from_ms: 5_000,
    });
    assert_eq!(s.m.samples(), 5_000 * PER_MS);
    assert!(s.gaps().is_empty(), "{:?}", s.gaps());
}

#[test]
fn discard_without_a_question_does_nothing() {
    let mut s = Sim::computer();
    s.event(Event::DiscardAndFinish { confirm_from_ms: 0 });
    s.event(Event::DiscardAndFinish {
        confirm_from_ms: 5_000,
    });
    assert_eq!((s.m.state(), s.m.cut()), (State::Recording, None));
}

#[test]
fn more_breaks_before_the_answer_keep_the_one_question() {
    let mut s = long_call();
    s.record(60_000);
    for length in [1_000, LONG + 5_000] {
        s.event(call());
        s.silent(length);
        s.event(Event::InterruptionEnded);
        s.record(2_000);
    }
    // A short sleep does not change it either.
    s.sleep(LONG - 100);
    s.record(2_000);
    assert_eq!(s.m.state(), State::Recording);
    assert_eq!(s.m.confirm_from_ms(), Some(5_000));
    let asked = |n: &&Notice| matches!(n, Notice::AskAfterBreak { .. });
    assert_eq!(s.notices.iter().filter(asked).count(), 1);
    assert_eq!(s.gaps().len(), 4);
}

#[test]
fn a_long_sleep_before_the_answer_asks_the_other_question_and_keeps_all() {
    let mut s = long_call();
    s.record(60_000);
    s.sleep(LONG + 1_000);
    assert_eq!(s.m.state(), State::Asking);
    assert_eq!(s.m.confirm_from_ms(), None);
    // The old answer comes too late to throw anything away.
    s.event(Event::DiscardAndFinish {
        confirm_from_ms: 5_000,
    });
    assert_eq!((s.m.state(), s.m.cut()), (State::Asking, None));
    s.event(Event::Finish {
        reason: FinishReason::Person,
    });
    assert_eq!(s.m.samples(), 65_000 * PER_MS);
    assert_eq!(s.gaps().len(), 1);
}

#[test]
fn finishing_with_the_question_open_keeps_everything() {
    for end in [FinishReason::Person, FinishReason::System] {
        let mut s = long_call();
        s.record(60_000);
        s.event(Event::Finish { reason: end });
        assert_eq!((s.m.finished(), s.m.cut()), (Some(end), None));
        assert_eq!(s.m.samples(), 65_000 * PER_MS);
    }
    let mut s = long_call();
    s.event(Event::AppLeft);
    s.record(LONG);
    assert_eq!(
        (s.m.finished(), s.m.cut()),
        (Some(FinishReason::AppAbsent), None)
    );
}

#[test]
fn the_question_can_be_answered_during_a_pause() {
    let mut s = long_call();
    s.record(1_000);
    s.event(Event::Pause);
    s.event(Event::KeepRecording {
        confirm_from_ms: 5_000,
    });
    assert_eq!((s.m.state(), s.m.confirm_from_ms()), (State::Paused, None));
}

// ---- sleep (3.4, second row) ----------------------------------------------

#[test]
fn a_sleep_of_ten_minutes_goes_on_by_itself_and_a_longer_one_waits() {
    for (length, asks) in [
        (11_000, false),
        (LONG - 1, false),
        (LONG, false),
        (LONG + 1, true),
    ] {
        let mut s = Sim::computer();
        s.sleep(length);
        if asks {
            assert_eq!(s.m.state(), State::Asking);
            assert_eq!((s.closes, s.opens.len()), (1, 0));
            assert_eq!(
                s.notices,
                [Notice::AskAfterSleep {
                    length_ms: length as u64
                }]
            );
            // No answer: it waits, and a stream that is still open adds nothing.
            s.t += 100;
            assert!(!s.piece());
            s.silent(LONG);
            s.sleep(LONG * 60);
            assert_eq!(s.m.state(), State::Asking);
            assert_eq!(s.notices.len(), 1);
            assert_eq!(s.m.samples(), 5_000 * PER_MS);
        } else {
            assert_eq!(s.opens, [None], "the microphone is opened anew");
            s.record(1_000);
            assert_eq!(s.m.state(), State::Recording);
            assert_eq!(s.gaps(), [(5_000, length as u64, Reason::Sleep)]);
            assert_eq!(s.m.confirm_from_ms(), None);
        }
    }
}

#[test]
fn both_answers_after_a_long_sleep() {
    let mut s = Sim::computer();
    s.sleep(LONG * 60);
    s.silent(30_000);
    s.event(Event::Resume);
    assert_eq!(s.opens, [None]);
    s.record(1_000);
    let length = (LONG * 60 + 30_000) as u64;
    assert_eq!(s.gaps(), [(5_000, length, Reason::Sleep)]);
    assert_eq!(s.m.confirm_from_ms(), None, "a person has just answered");

    let mut s = Sim::computer();
    s.sleep(LONG * 60);
    s.event(Event::Finish {
        reason: FinishReason::Person,
    });
    assert_eq!(s.m.finished(), Some(FinishReason::Person));
    assert!(s.gaps().is_empty(), "nothing follows the break");
}

#[test]
fn sound_that_comes_before_the_clock_is_looked_at_is_not_recorded_after_a_long_sleep() {
    let mut s = Sim::computer();
    s.t += LONG * 6;
    assert!(!s.piece());
    assert_eq!(s.m.state(), State::Asking);
    // A short one: the stream lives on, so it is not opened again.
    let mut s = Sim::computer();
    s.t += LONG;
    assert!(s.piece());
    assert!(s.opens.is_empty());
    assert_eq!(s.gaps(), [(5_000, LONG as u64 - 100, Reason::Sleep)]);
}

#[test]
fn naps_with_nothing_recorded_between_them_add_up() {
    let mut s = Sim::computer();
    s.sleep(LONG - 1_000);
    s.silent(900);
    assert_eq!(s.m.state(), State::Recording);
    s.sleep(60_000);
    assert_eq!(s.m.state(), State::Asking);
}

#[test]
fn a_sleep_while_the_microphone_is_missing_asks_first_too() {
    let mut s = Sim::computer();
    s.event(call());
    s.silent(60_000);
    s.sleep(LONG + 1_000);
    assert_eq!(s.m.state(), State::Asking);
}

#[test]
fn a_pause_sleeps_through() {
    let mut s = Sim::computer();
    s.event(Event::Pause);
    s.clear();
    s.sleep(LONG * 60);
    assert_eq!(s.m.state(), State::Paused);
    s.event(Event::Resume);
    s.record(1_000);
    assert_eq!(s.gaps(), [(5_000, LONG as u64 * 60, Reason::Pause)]);
    assert_eq!(s.m.confirm_from_ms(), None);
}

#[test]
fn a_phone_that_stopped_the_app_goes_on_and_then_asks() {
    for (length, asks) in [(LONG, false), (LONG + 100, true)] {
        let mut s = Sim::new(Platform::Phone, None);
        s.record(5_000);
        s.clear();
        s.sleep(length);
        assert_eq!(s.opens, [None]);
        s.t += 100;
        assert!(s.piece());
        assert_eq!(s.gaps(), [(5_000, length as u64, Reason::System)]);
        assert_eq!(s.m.confirm_from_ms().is_some(), asks);
    }
}

#[test]
fn changing_the_clock_is_not_a_sleep() {
    let mut s = Sim::computer();
    let mut now = at(s.t + 100);
    now.wall_ms += 48 * 3_600_000;
    s.m.poll(now);
    s.take();
    assert_eq!((s.m.state(), s.opens.len()), (State::Recording, 0));
}

// ---- the phone wants a person (3.4, third row) -----------------------------

#[test]
fn a_phone_that_needs_a_person_waits_and_then_goes_on_without_a_question() {
    for length in [60_000, LONG * 3] {
        let mut s = Sim::new(Platform::Phone, None);
        s.record(5_000);
        s.event(call());
        s.silent(1_000);
        s.event(Event::InterruptionEnded);
        s.fails(OpenError::NeedsPerson);
        assert_eq!(s.m.state(), State::WaitingUser);
        assert_eq!(s.notices, [Notice::OpenApp]);
        s.clear();
        s.silent(length);
        assert!(s.opens.is_empty());
        s.event(Event::Resume);
        assert_eq!(s.opens, [None]);
        s.t += 100;
        assert!(s.piece());
        assert_eq!(s.gaps(), [(5_000, length as u64 + 1_000, Reason::Call)]);
        assert_eq!(s.m.confirm_from_ms(), None);
    }
}

#[test]
fn a_person_can_take_the_microphone_back_when_the_system_says_nothing() {
    let mut s = Sim::new(Platform::Phone, None);
    s.record(5_000);
    s.event(call());
    s.silent(LONG * 2);
    s.clear();
    s.event(Event::Resume);
    assert_eq!(s.opens, [None]);
    s.record(100);
    assert_eq!((s.gaps().len(), s.m.confirm_from_ms()), (1, None));
}

#[test]
fn a_call_whose_end_nobody_tells_does_not_stop_it_for_good() {
    // The system goes on with zeros, as Android does.
    let mut s = Sim::new(Platform::Phone, None);
    s.record(5_000);
    s.clear();
    s.event(call());
    s.zero = true;
    s.record(3 * LONG);
    assert_eq!(s.m.samples(), 5_000 * PER_MS);
    assert_eq!(s.opens.len(), 60, "asked for every half minute");
    let told = |s: &Sim| {
        s.notices
            .iter()
            .filter(|n| matches!(n, Notice::NotRecording { .. }))
            .count()
    };
    assert_eq!(told(&s), 1);
    let expected = Notice::NotRecording {
        reason: Reason::Call,
        length_ms: 3 * LONG as u64,
    };
    assert_eq!(s.m.standing(), [expected]);
    // Real sound ends it.
    s.zero = false;
    s.record(1_000);
    assert_eq!(s.m.state(), State::Recording);
    assert_eq!(s.gaps(), [(5_000, 3 * LONG as u64, Reason::Call)]);
    assert_eq!(s.m.confirm_from_ms(), Some(5_000));
}

#[test]
fn a_moment_of_sound_does_not_end_a_call() {
    let mut s = Sim::new(Platform::Phone, None);
    s.record(5_000);
    s.clear();
    s.event(call());
    s.zero = true;
    s.record(6 * MINUTE);
    // One piece that is not all zeros, then zeros again.
    s.zero = false;
    s.record(100);
    s.zero = true;
    s.record(900);
    assert_eq!(s.m.state(), State::Recording);
    s.record(100);
    assert_eq!(s.m.state(), State::WaitingMicrophone);
    s.record(6 * MINUTE);
    assert_eq!(s.m.samples(), 5_100 * PER_MS, "no zeros are sound");
    let long = |n: &&Notice| matches!(n, Notice::NotRecording { .. });
    assert_eq!(
        s.notices.iter().filter(long).count(),
        1,
        "twelve minutes in all"
    );
    s.event(Event::InterruptionEnded);
    s.zero = false;
    s.record(1_000);
    // Both halves were shorter than ten minutes, the call was not.
    let gaps = s.gaps();
    assert_eq!(gaps.len(), 2);
    assert!(gaps.iter().all(|g| g.2 == Reason::Call));
    assert_eq!(gaps[0].1 + gaps[1].1 + 100, 12 * MINUTE as u64 + 1_100);
    assert_eq!(s.m.confirm_from_ms(), Some(5_100));
    // From here on zeros are silence.
    s.zero = true;
    let before = s.m.samples();
    s.record(5_000);
    assert_eq!(s.m.samples() - before, 5_000 * PER_MS);
}

#[test]
fn short_silence_after_a_call_is_sound() {
    let mut s = Sim::new(Platform::Phone, None);
    s.record(5_000);
    s.event(call());
    s.silent(60_000);
    s.record(1_000);
    for _ in 0..50 {
        s.zero = true;
        s.record(900);
        s.zero = false;
        s.record(100);
    }
    assert_eq!(s.gaps().len(), 1);
    assert_eq!(s.m.samples(), (6_000 + 50 * 1_000) * PER_MS);
}

#[test]
fn a_call_whose_end_was_never_told_is_over_after_ten_seconds_of_sound() {
    for (seconds, over) in [(9, false), (11, true), (3_600, true)] {
        let mut s = Sim::new(Platform::Phone, None);
        s.record(5_000);
        s.event(call());
        s.silent(60_000);
        s.record(seconds * 1_000);
        // A headset that somebody has muted.
        s.zero = true;
        s.record(5_000);
        let state = if over {
            State::Recording
        } else {
            State::WaitingMicrophone
        };
        assert_eq!(s.m.state(), state, "{seconds} s");
        s.zero = false;
        s.record(1_000);
        assert_eq!(s.m.state(), State::Recording);
        assert_eq!(s.m.confirm_from_ms(), None);
        let reasons: Vec<_> = s.gaps().into_iter().map(|g| g.2).collect();
        assert_eq!(reasons, vec![Reason::Call; if over { 1 } else { 2 }]);
    }
}

#[test]
fn a_microphone_that_breaks_long_after_a_call_is_no_call() {
    let mut s = Sim::new(Platform::Phone, None);
    s.record(5_000);
    s.event(call());
    s.silent(60_000);
    s.record(20_000);
    s.lost();
    s.silent(1_000);
    s.record(1_000);
    let reasons: Vec<_> = s.gaps().into_iter().map(|g| g.2).collect();
    assert_eq!(reasons, [Reason::Call, Reason::Microphone]);
}

#[test]
fn a_stream_that_stops_in_a_call_is_still_the_call() {
    let mut s = Sim::new(Platform::Phone, None);
    s.record(5_000);
    s.event(call());
    s.record(100);
    s.clear();
    s.silent(2_100);
    assert_eq!((s.m.state(), s.opens.len()), (State::WaitingMicrophone, 1));
    s.fails(OpenError::Failed);
    s.silent(10_000);
    assert_eq!(s.opens.len(), 1);
    assert!(s.notices.is_empty());
    // Paused and resumed meanwhile, zeros are still no sound.
    s.event(Event::Pause);
    s.event(Event::Resume);
    s.zero = true;
    s.record(5_000);
    assert_eq!(s.m.samples(), 5_100 * PER_MS);
    s.event(Event::InterruptionEnded);
    s.record(1_000);
    assert_eq!(s.m.samples(), 6_100 * PER_MS);
}

#[test]
fn whatever_fails_during_a_call_it_stays_a_call() {
    for why in [
        OpenError::NeedsPerson,
        OpenError::Failed,
        OpenError::NotAllowed,
    ] {
        let mut s = Sim::new(Platform::Phone, None);
        s.record(5_000);
        s.lost();
        s.event(call());
        s.clear();
        s.fails(why);
        for _ in 0..4 {
            s.silent(30_000);
            s.fails(why);
        }
        assert_eq!(s.opens.len(), 4, "{why:?}");
        assert!(s.notices.is_empty());
        assert_eq!(s.m.state(), State::WaitingMicrophone);
        s.clear();
        s.event(Event::AppCame);
        assert_eq!(s.opens.len(), 1);
        s.fails(why);
        s.event(Event::Resume);
        assert_eq!(s.opens.len(), 2);
        s.fails(why);
        s.event(Event::InterruptionEnded);
        assert_eq!(s.opens.len(), 3);
        s.record(1_000);
        assert_eq!(s.gaps().len(), 1);
        assert_eq!(s.gaps()[0].2, Reason::Call);
    }
}

#[test]
fn the_end_of_a_call_is_heard_while_a_person_is_waited_for() {
    let mut s = Sim::new(Platform::Phone, None);
    s.record(5_000);
    s.lost();
    s.fails(OpenError::NeedsPerson);
    assert_eq!(s.m.standing(), [Notice::OpenApp]);
    for e in [Event::InterruptionEnded, Event::AppCame] {
        s.clear();
        s.event(e);
        assert_eq!(s.opens, [None]);
        s.fails(OpenError::NeedsPerson);
        assert!(s.notices.is_empty(), "said once");
    }
}

#[test]
fn a_long_wait_after_a_person_went_on_is_asked_about() {
    let mut s = Sim::computer();
    s.event(Event::Pause);
    s.silent(6 * LONG);
    s.event(Event::Resume);
    s.fails(OpenError::Failed);
    s.silent(LONG + 1_000);
    assert!(matches!(
        s.notices.last(),
        Some(Notice::NotRecording { .. })
    ));
    // Taken from the next try on.
    s.record(5_000);
    assert_eq!(s.m.confirm_from_ms(), Some(5_000));
}

#[test]
fn a_screen_that_comes_later_learns_what_is_still_true() {
    let mut s = long_call();
    s.record(100);
    let asked = s.notices.last().unwrap().clone();
    assert!(matches!(asked, Notice::AskAfterBreak { .. }));
    assert_eq!(s.m.standing(), [asked]);
    s.event(Event::DiskFree { bytes: 300 << 20 });
    s.event(Event::KeepRecording {
        confirm_from_ms: 5_000,
    });
    assert_eq!(s.m.standing(), [Notice::DiskLow]);
    s.event(Event::DiskFree { bytes: 900 << 20 });
    assert!(s.m.standing().is_empty());
    s.sleep(2 * LONG);
    assert_eq!(
        s.m.standing(),
        [Notice::AskAfterSleep {
            length_ms: 2 * LONG as u64
        }]
    );
    s.event(Event::Resume);
    s.record(100);
    s.event(Event::Pause);
    s.silent(30 * MINUTE);
    assert_eq!(s.m.standing(), [Notice::PausedLong]);
}

// ---- microphones (3.5) -----------------------------------------------------

fn with_usb() -> Sim {
    let mut s = Sim::new(Platform::Computer, Some("usb"));
    s.event(devices(&["built-in", "usb"]));
    assert_eq!(s.opens, [Some("usb".into())]);
    s.opened("usb");
    s.record(5_000);
    s.clear();
    s
}

#[test]
fn another_microphone_takes_over_and_the_chosen_one_comes_back_after_ten_seconds() {
    let mut s = with_usb();
    s.event(devices(&["built-in"]));
    assert!(
        s.opens.is_empty(),
        "sound still comes, so nothing is touched"
    );
    s.lost();
    assert_eq!(s.opens, [Some("built-in".into())]);
    s.record(5_000);
    assert_eq!(
        s.notices,
        [Notice::Switched {
            device: device("built-in")
        }]
    );
    assert_eq!(s.m.device(), Some(&device("built-in")));
    s.clear();

    s.event(devices(&["built-in", "usb"]));
    s.record(9_900);
    assert!(s.opens.is_empty());
    // Gone again before the ten seconds: the count starts anew.
    s.event(devices(&["built-in"]));
    s.event(devices(&["built-in", "usb"]));
    s.record(9_900);
    assert!(s.opens.is_empty());
    s.record(100);
    let old = s.number - 1;
    assert_eq!(s.opens, [Some("usb".into())]);
    assert_eq!(
        s.beside,
        [true],
        "the other one goes on until this one works"
    );
    // Nothing is told and nothing is lost while it opens and proves itself.
    s.record(1_000);
    s.opened("usb");
    assert!(s.notices.is_empty() && s.closed.is_empty());
    s.trial(400);
    assert_eq!(s.closed, [old], "only the one that is not needed any more");
    let usb = Notice::Switched {
        device: device("usb"),
    };
    assert_eq!(s.notices, [usb]);
    assert_eq!(s.gaps().len(), 0, "the first switch took no time here");
}

#[test]
fn a_new_microphone_is_not_used_while_the_chosen_one_works() {
    let mut s = with_usb();
    s.event(devices(&["headset", "built-in", "usb"]));
    s.record(60_000);
    assert!(s.opens.is_empty() && s.notices.is_empty() && s.gaps().is_empty());
}

#[test]
fn waits_when_there_is_no_microphone_and_goes_on_when_one_appears() {
    let mut s = with_usb();
    s.event(devices(&[]));
    s.lost();
    s.fails(OpenError::Failed);
    assert_eq!(s.m.state(), State::WaitingMicrophone);
    assert_eq!(s.notices, [Notice::NoMicrophone]);
    s.silent(60_000);
    s.fails(OpenError::Failed);
    assert_eq!(s.notices.len(), 1, "said once");
    s.clear();
    s.event(devices(&["built-in"]));
    assert_eq!(s.opens, [Some("built-in".into())]);
    s.record(1_000);
    assert_eq!(s.m.state(), State::Recording);
    assert_eq!(
        s.notices,
        [Notice::Switched {
            device: device("built-in")
        }]
    );
    assert_eq!(s.gaps(), [(5_000, 60_000, Reason::Microphone)]);
}

#[test]
fn a_microphone_away_for_more_than_ten_minutes_asks() {
    let mut s = with_usb();
    s.event(devices(&[]));
    s.lost();
    s.fails(OpenError::Failed);
    s.silent(LONG + 100);
    s.event(devices(&["usb"]));
    s.t += 100;
    assert!(s.piece());
    assert_eq!(s.m.confirm_from_ms(), Some(5_000));
}

#[test]
fn a_stream_that_stands_still_is_opened_again_without_an_error() {
    let mut s = Sim::computer();
    s.silent(2_000);
    assert!(s.opens.is_empty());
    s.silent(100);
    assert_eq!(s.opens, [None]);
    s.record(1_000);
    assert_eq!(s.gaps(), [(5_000, 2_100, Reason::Microphone)]);
}

#[test]
fn a_microphone_that_never_answers_gives_way_to_the_next() {
    let mut s = Sim::new(Platform::Computer, Some("usb"));
    s.event(devices(&["built-in", "usb"]));
    s.clear();
    s.silent(2_500);
    assert_eq!(
        s.m.state(),
        State::WaitingMicrophone,
        "not called recording"
    );
    s.silent(6_000);
    assert_eq!(s.opens, [Some("built-in".into())]);
    s.record(1_000);
    assert!(s.gaps().is_empty(), "there was no sound to break");
}

#[test]
fn says_once_that_the_microphone_is_not_allowed() {
    let mut s = Sim::computer();
    s.lost();
    for _ in 0..5 {
        s.fails(OpenError::NotAllowed);
        s.silent(3_500);
    }
    assert_eq!(s.notices, [Notice::MicrophoneNotAllowed]);
    assert_eq!(s.m.state(), State::WaitingMicrophone);
}

#[test]
fn the_default_microphone_moving_is_told() {
    let mut s = Sim::computer();
    s.opened("a");
    s.record(1_000);
    s.opened("b");
    assert_eq!(
        s.notices,
        [Notice::Switched {
            device: device("b")
        }]
    );
    s.clear();
    s.lost();
    s.record(500);
    s.opened("a");
    s.record(500);
    assert_eq!(
        s.notices,
        [Notice::Switched {
            device: device("a")
        }]
    );
}

#[test]
fn a_chosen_microphone_that_failed_is_tried_again_without_losing_sound() {
    let mut s = with_usb();
    s.lost();
    s.fails(OpenError::Failed);
    assert_eq!(s.opens, [Some("usb".into()), Some("built-in".into())]);
    s.record(100);
    s.opened("built-in");
    s.clear();
    let before = s.m.samples();
    // After one minute, then two, four, and never less often than every 16.
    let mut tries = vec![];
    for minute in 1..=60 {
        s.record(MINUTE);
        if !s.opens.is_empty() {
            assert_eq!(
                (&s.opens[..], &s.beside[..]),
                (&[Some("usb".into())][..], &[true][..])
            );
            tries.push(minute);
            s.fails(OpenError::Failed);
            s.clear();
        }
    }
    assert_eq!(tries, [1, 3, 7, 15, 31, 47]);
    assert_eq!(s.m.samples() - before, 60 * MINUTE as u64 * PER_MS);
    assert_eq!(s.m.state(), State::Recording);
    assert_eq!(s.gaps().len(), 0);
    s.record(3 * MINUTE);
    assert_eq!(s.opens.len(), 1);
    s.opened("usb");
    s.trial(400);
    s.record(20 * MINUTE);
    assert_eq!(s.opens.len(), 1, "it is in use");
    assert_eq!(s.m.device(), Some(&device("usb")));
}

#[test]
fn late_news_about_an_older_stream_changes_nothing() {
    let mut s = with_usb();
    let old = s.number;
    s.silent(2_100);
    assert_eq!(s.opens, [Some("usb".into())]);
    s.clear();
    for e in [
        Event::Lost { number: old },
        Event::OpenFailed {
            number: old,
            why: OpenError::NeedsPerson,
        },
        Event::Opened {
            number: old,
            device: device("ghost"),
            restarted: false,
        },
    ] {
        s.event(e);
    }
    assert!(s.opens.is_empty() && s.notices.is_empty());
    assert_eq!(s.m.device(), Some(&device("usb")));
    s.record(1_000);
    assert_eq!(s.m.state(), State::Recording);
    // A try beside the running one that comes to nothing leaves it alone too.
    s.lost();
    s.fails(OpenError::Failed);
    s.record(MINUTE + 1_000);
    assert_eq!(s.beside.last(), Some(&true));
    let running = s.gaps().len();
    s.lost();
    s.record(5_000);
    assert_eq!((s.gaps().len(), s.m.state()), (running, State::Recording));
}

/// The built-in microphone records, the chosen one is being tried.
fn on_trial() -> Sim {
    let mut s = with_usb();
    s.lost();
    s.fails(OpenError::Failed);
    s.record(100);
    s.opened("built-in");
    s.record(MINUTE);
    assert_eq!(s.beside.last(), Some(&true));
    s.clear();
    s
}

#[test]
fn a_chosen_microphone_that_gives_only_zeros_does_not_replace_a_working_one() {
    let mut s = on_trial();
    let (old, trial) = (s.number - 1, s.number);
    let before = s.m.samples();
    s.opened("usb");
    s.zero = true;
    s.trial(2_900);
    assert!(s.closed.is_empty());
    s.trial(100);
    assert_eq!(s.closed, [trial]);
    assert!(s.notices.is_empty() && s.opens.is_empty());
    assert_eq!(s.m.device(), Some(&device("built-in")));
    // Not for good: tried again later, and the sound was whole all the time.
    s.zero = false;
    s.stream = Some(old);
    s.record(2 * MINUTE);
    assert_eq!(s.beside, [true]);
    assert_eq!(s.m.samples() - before, (3_000 + 2 * MINUTE as u64) * PER_MS);
    assert!(s.gaps().is_empty());
    assert_eq!(s.m.state(), State::Recording);
}

#[test]
fn a_click_is_no_proof_that_a_microphone_works() {
    let mut s = on_trial();
    let trial = s.number;
    s.trial(100);
    s.zero = true;
    s.trial(3_000);
    assert_eq!(s.closed, [trial]);
    assert_eq!(s.m.device(), Some(&device("built-in")));
    // One that opens and never says a word is closed as well.
    let mut s = on_trial();
    let trial = s.number;
    s.record(11_100);
    assert_eq!(s.closed, [trial]);
}

#[test]
fn a_hiccup_of_the_working_microphone_does_not_bring_back_the_silent_one() {
    for hiccup in [0, 1, 2] {
        let mut s = on_trial();
        s.zero = true;
        s.trial(3_000);
        s.zero = false;
        s.clear();
        match hiccup {
            0 => s.event(Event::Lost {
                number: s.number - 1,
            }),
            1 => s.silent(2_100),
            _ => s.sleep(60_000),
        }
        assert_eq!(s.opens, [Some("built-in".into())], "{hiccup}");
        s.stream = None;
        // Gone for good: then the chosen one is better than nothing.
        s.fails(OpenError::Failed);
        assert_eq!(s.opens.last(), Some(&Some("usb".into())));
    }
}

#[test]
fn what_two_streams_heard_is_recorded_once() {
    let mut s = on_trial();
    let (old, new) = (s.number - 1, s.number);
    let (start, before) = (s.t, s.ms);
    // The loop was held up: three seconds of the old one, then two of the new.
    for i in 1..=30 {
        s.t = start + i * 100;
        assert!(s.piece_of(old, 100, false));
    }
    for i in 11..=30 {
        s.t = start + i * 100;
        assert!(!s.piece_of(new, 100, false));
    }
    assert_eq!(s.closed, [old]);
    // The next one lies half in what the old one brought.
    s.t = start + 3_050;
    assert_eq!(
        s.m.sound(new, at(s.t), 100, false),
        Take::Yes { skip_ms: 50 }
    );
    s.ms += 50;
    s.m.recorded(at(s.t), s.ms * PER_MS, false, true);
    // Whatever the old one still has is not wanted any more.
    assert!(!s.piece_of(old, 100, false));
    s.stream = None;
    s.record(10_000);
    assert_eq!(s.ms - before, 13_050);
    assert!(s.gaps().is_empty());
}

#[test]
fn a_switch_over_a_hole_leaves_a_break() {
    // The old one stopped a second before the new one had proved itself.
    let mut s = on_trial();
    let new = s.number;
    s.t += 900;
    for _ in 0..4 {
        s.t += 100;
        s.piece_of(new, 100, false);
    }
    assert_eq!(s.gaps().len(), 1);
    assert_eq!(s.gaps()[0].1, 1_000);
}

#[test]
fn the_last_pieces_of_a_stream_that_was_given_up_still_count() {
    let mut s = Sim::computer();
    let old = s.number;
    s.silent(2_100);
    assert_eq!(s.opens.len(), 1);
    // They were under way all the time.
    s.t += 10;
    assert!(s.piece_of(old, 2_110, false));
    assert!(s.gaps().is_empty());
    s.record(1_000);
    assert!(s.gaps().is_empty());
    assert!(!s.piece_of(old, 100, false));
    assert_eq!(s.m.samples(), (5_000 + 2_110 + 1_000) * PER_MS);
}

// ---- sound missing inside a stream ------------------------------------------

/// Pushes pieces of `len` ms whose stamps are late by `late(i)` and whose clock
/// runs apart by `drift`.
fn stream(s: &mut Sim, pieces: i64, drift: f64, late: impl Fn(i64) -> i64) {
    let start = s.t;
    for i in 1..=pieces {
        let end = start + (i as f64 * 20.0 * (1.0 + drift)) as i64;
        s.t = end.max(s.t);
        let stamp = at(end + late(i));
        assert_eq!(s.m.sound(1, stamp, 20, false), Take::Yes { skip_ms: 0 });
        s.ms += 20;
        s.m.recorded(stamp, s.ms * PER_MS, false, true);
        if i % 5 == 0 {
            s.m.poll(at(s.t));
        }
        s.take();
    }
}

#[test]
fn sound_lost_inside_a_running_stream_is_a_break() {
    let mut s = Sim::computer();
    for lost in [400, 1_900, 260] {
        s.t += lost;
        s.record(3_000);
    }
    let found: Vec<(u64, u64)> = s.gaps().iter().map(|g| (g.0, g.1)).collect();
    assert_eq!(found, [(5_000, 400), (8_000, 1_900), (11_000, 260)]);
    // Right before a pause there is no time to see whether it catches up.
    s.t += 700;
    s.record(200);
    s.event(Event::Pause);
    assert_eq!(s.gaps().last().unwrap().1, 700);
    assert_eq!(s.m.samples(), s.ms * PER_MS);
}

#[test]
fn a_little_lost_again_and_again_adds_up() {
    let mut s = Sim::computer();
    for _ in 0..30 {
        s.t += 100;
        s.record(2_000);
    }
    let lost: u64 = s.gaps().iter().map(|g| g.1).sum();
    assert!((2_500..=3_000).contains(&lost), "{lost}");
}

#[test]
fn neither_clocks_nor_late_stamps_make_a_break() {
    for drift in [0.0005, -0.0005] {
        let mut s = Sim::computer();
        // Three hours; stamps up to 200 ms late, and a hold-up of 0.9 s that is
        // made up for at once, as a busy computer does every minute.
        stream(&mut s, 3 * 180_000, drift, |i| {
            (i * 7_919 % 200)
                + if i % 3_000 < 45 {
                    (45 - i % 3_000) * 20
                } else {
                    0
                }
        });
        assert!(s.gaps().is_empty(), "{drift}: {:?}", s.gaps());
        assert_eq!(s.m.state(), State::Recording);
    }
}

#[test]
fn sound_in_big_pieces_makes_no_break() {
    let mut s = Sim::computer();
    for _ in 0..500 {
        s.t += 1_900;
        assert_eq!(
            s.m.sound(1, at(s.t), 1_900, false),
            Take::Yes { skip_ms: 0 }
        );
        s.ms += 1_900;
        s.m.recorded(at(s.t), s.ms * PER_MS, false, true);
        s.m.poll(at(s.t));
    }
    assert!(s.gaps().is_empty());
}

#[test]
fn the_last_sound_before_a_sleep_does_not_hide_it() {
    let mut s = Sim::computer();
    let (old, before) = (s.number, s.ms);
    // The computer fell asleep between the last piece and the loop's next look.
    s.t += 100;
    let last = s.t;
    s.sleep(5 * MINUTE);
    let woke = std::mem::replace(&mut s.t, last);
    assert!(s.piece_of(old, 100, false), "it is sound like any other");
    s.t = woke;
    s.record(1_000);
    let gap = (before + 100, (5 * MINUTE) as u64, Reason::Sleep);
    assert_eq!(s.gaps(), [gap]);
    assert_eq!(s.ms, before + 1_100);
}

#[test]
fn a_loop_that_was_held_up_is_not_a_sleep() {
    let mut s = Sim::computer();
    // Nothing was called for a quarter of an hour, but the sound is all there.
    for _ in 0..9_000 {
        s.t += 100;
        assert!(s.piece());
    }
    s.m.poll(at(s.t));
    s.take();
    assert_eq!(s.m.state(), State::Recording);
    assert!(s.gaps().is_empty() && s.opens.is_empty() && s.notices.is_empty());
}

// ---- notices ---------------------------------------------------------------

/// A computer whose microphone has given nothing yet.
fn nothing_yet(chosen: Option<&str>) -> Sim {
    let mut s = Sim::new(Platform::Computer, chosen);
    s.event(devices(&["a", "b"]));
    s.event(Event::Opened {
        number: s.number,
        device: device("a"),
        restarted: false,
    });
    s.clear();
    s.zero = true;
    s
}

#[test]
fn a_microphone_that_never_gave_sound_is_told_after_ten_seconds() {
    let mut s = nothing_yet(None);
    s.record(10_000);
    assert!(s.notices.is_empty());
    s.record(100);
    assert_eq!(s.notices, [Notice::NoSound]);
    assert!(s.m.no_sound());
    s.record(120_000);
    assert_eq!(s.notices.len(), 1);
    assert_eq!(s.m.state(), State::Recording);
    s.zero = false;
    s.record(100);
    assert!(!s.m.no_sound());
}

#[test]
fn one_that_gave_sound_may_be_silent_for_a_minute() {
    // Some give nothing but zeros while the room is quiet.
    let mut s = nothing_yet(None);
    s.record(9_000);
    s.zero = false;
    s.record(100);
    for _ in 0..3 {
        s.clear();
        s.zero = true;
        s.record(60_000);
        assert!(s.notices.is_empty() && !s.m.no_sound());
        s.record(100);
        assert_eq!(s.notices, [Notice::NoSound]);
        s.record(120_000);
        assert_eq!(s.notices.len(), 1);
        s.zero = false;
        s.record(100);
        assert!(!s.m.no_sound());
    }
}

#[test]
fn another_microphone_is_counted_from_its_own_beginning() {
    let mut s = nothing_yet(Some("a"));
    s.zero = false;
    s.record(1_000);
    s.zero = true;
    s.record(55_000);
    assert!(s.notices.is_empty());
    // "a" is gone. What it did says nothing about "b", good or bad.
    s.event(devices(&["b"]));
    s.lost();
    while s.opens.last() != Some(&Some("b".into())) {
        s.event(Event::OpenFailed {
            number: s.number,
            why: OpenError::Failed,
        });
    }
    let quiet = |s: &Sim| !s.notices.contains(&Notice::NoSound);
    s.record(10_000);
    assert!(quiet(&s));
    s.record(100);
    assert!(!quiet(&s) && s.m.no_sound());
    // Back to "a", which did give sound in this recording.
    s.clear();
    s.event(devices(&["a", "b"]));
    s.record(10_100);
    assert_eq!(s.beside, [true]);
    s.zero = false;
    s.trial(300);
    assert!(s.stream.is_none() && !s.m.no_sound());
    s.clear();
    s.zero = true;
    s.record(60_000);
    assert!(quiet(&s));
    s.record(100);
    assert!(!quiet(&s));
}

#[test]
fn a_notice_about_one_microphone_is_not_held_against_the_next() {
    let mut s = nothing_yet(None);
    s.record(10_100);
    assert!(s.m.no_sound());
    // The system moves the stream to another one.
    s.event(Event::Opened {
        number: s.number,
        device: device("b"),
        restarted: false,
    });
    assert!(!s.m.no_sound());
    s.clear();
    s.record(10_000);
    assert!(s.notices.is_empty());
    s.record(100);
    assert_eq!(s.notices, [Notice::NoSound]);
}

#[test]
fn half_an_hour_without_speech_is_told_once_until_someone_speaks() {
    let mut s = Sim::computer();
    s.speech = false;
    s.record(30 * MINUTE - 100);
    assert!(s.notices.is_empty());
    s.record(100);
    assert_eq!(s.notices, [Notice::NoSpeech]);
    s.record(60 * MINUTE);
    assert_eq!(s.notices.len(), 1);
    s.speech = true;
    s.record(100);
    s.speech = false;
    s.record(30 * MINUTE);
    assert_eq!(s.notices.len(), 2);
    assert_eq!(s.m.state(), State::Recording);
}

#[test]
fn half_an_hour_of_pause_is_told_once_each_time() {
    let mut s = Sim::computer();
    for n in 1..3 {
        s.event(Event::Pause);
        assert_eq!(s.closes, n);
        s.silent(30 * MINUTE - 100);
        assert_eq!(s.notices.len(), n - 1);
        s.silent(60 * MINUTE);
        assert_eq!(s.notices, vec![Notice::PausedLong; n]);
        assert_eq!(s.m.state(), State::Paused);
        s.event(Event::Resume);
        s.record(1_000);
    }
}

#[test]
fn nothing_is_recorded_during_a_pause() {
    let mut s = Sim::computer();
    s.event(Event::Pause);
    s.record(3_000);
    assert_eq!(s.m.samples(), 5_000 * PER_MS);
    s.event(Event::Resume);
    s.record(1_000);
    assert_eq!(s.gaps(), [(5_000, 3_000, Reason::Pause)]);
}

#[test]
fn a_call_during_which_one_pauses_stays_a_call_until_then() {
    let mut s = Sim::computer();
    s.event(call());
    s.silent(LONG * 2);
    s.event(Event::Pause);
    s.silent(1_000);
    s.event(Event::Resume);
    s.record(1_000);
    let missed = (5_000, LONG as u64 * 2, Reason::Call);
    assert_eq!(s.gaps(), [missed, (5_000, 1_000, Reason::Pause)]);
    assert_eq!(s.m.confirm_from_ms(), None);
}

// ---- missing after a pause or a sleep ---------------------------------------

/// The only microphone is gone, and the person goes on after a minute.
fn gone_on_without_a_microphone(rest: Reason) -> Sim {
    let mut s = with_usb();
    if rest == Reason::Pause {
        s.event(Event::Pause);
        s.silent(MINUTE);
        s.event(devices(&[]));
        s.event(Event::Resume);
    } else {
        s.sleep(MINUTE);
        s.event(devices(&[]));
    }
    s.fails(OpenError::Failed);
    s
}

fn finish() -> Event {
    Event::Finish {
        reason: FinishReason::Person,
    }
}

#[test]
fn what_is_missing_after_a_person_went_on_is_no_pause() {
    for rest in [Reason::Pause, Reason::Sleep] {
        for comes_back in [false, true] {
            let mut s = gone_on_without_a_microphone(rest.clone());
            s.silent(9 * MINUTE);
            // Told apart as it happens, so that a crash does not lose it.
            assert_eq!(s.gaps(), [(5_000, MINUTE as u64, rest.clone())]);
            assert_eq!(s.m.open_break().unwrap().reason, Reason::Microphone);
            if comes_back {
                s.event(devices(&["usb"]));
                s.record(1_000);
            } else {
                s.event(finish());
            }
            let missed = (5_000, 9 * MINUTE as u64, Reason::Microphone);
            assert_eq!(s.gaps(), [(5_000, MINUTE as u64, rest.clone()), missed]);
        }
    }
}

#[test]
fn a_microphone_that_takes_seconds_to_open_leaves_one_pause() {
    for seconds in [1, 3, 5] {
        let mut s = Sim::computer();
        s.event(Event::Pause);
        s.silent(MINUTE);
        s.event(Event::Resume);
        s.silent(seconds * 1_000);
        s.record(1_000);
        let length = (MINUTE + seconds * 1_000) as u64;
        assert_eq!(s.gaps(), [(5_000, length, Reason::Pause)]);
        assert_eq!(s.m.confirm_from_ms(), None);
    }
}

/// The loop was held up, and the sound comes before anybody looked at the clock.
#[test]
fn sound_that_comes_late_after_a_pause_tells_the_two_apart_as_well() {
    let mut s = Sim::computer();
    s.event(Event::Pause);
    s.silent(MINUTE);
    s.event(Event::Resume);
    s.t += 7_100;
    assert!(s.piece());
    let missed = (5_000, 7_000, Reason::Microphone);
    assert_eq!(s.gaps(), [(5_000, MINUTE as u64, Reason::Pause), missed]);
}

#[test]
fn sound_from_before_the_person_went_on_does_not_move_what_is_missing_since() {
    let mut s = Sim::computer();
    let old = s.number;
    s.event(Event::Pause);
    s.silent(1_000);
    s.event(Event::Resume);
    s.silent(5_200);
    let pause = (5_000, 1_000, Reason::Pause);
    assert_eq!(s.gaps(), std::slice::from_ref(&pause));
    // A piece of the stream from before the pause, captured in it, comes only now.
    assert_eq!(s.m.sound(old, at(5_500), 100, false), Take::No);
    s.record(1_000);
    assert_eq!(s.gaps(), [pause, (5_000, 5_200, Reason::Microphone)]);
}

#[test]
fn pausing_keeps_what_was_missing_before() {
    // Paused while there is no microphone, and ended there.
    let mut s = with_usb();
    s.event(devices(&[]));
    s.lost();
    s.fails(OpenError::Failed);
    s.silent(4 * MINUTE);
    s.event(Event::Pause);
    s.silent(MINUTE);
    s.event(finish());
    let missed = (5_000, 4 * MINUTE as u64, Reason::Microphone);
    assert_eq!(s.gaps(), std::slice::from_ref(&missed));

    // Gone on, still missing, and paused again: every part is what it was.
    let mut s = gone_on_without_a_microphone(Reason::Pause);
    s.silent(4 * MINUTE);
    s.event(Event::Pause);
    s.silent(2 * MINUTE);
    s.event(Event::Resume);
    s.event(devices(&["usb"]));
    s.record(1_000);
    let pause = |minutes: i64| (5_000, (minutes * MINUTE) as u64, Reason::Pause);
    assert_eq!(s.gaps(), [pause(1), missed, pause(2)]);

    // Gone on by mistake and paused again at once: one pause.
    let mut s = Sim::computer();
    s.event(Event::Pause);
    s.silent(MINUTE);
    s.event(Event::Resume);
    s.silent(1_000);
    s.event(Event::Pause);
    s.silent(MINUTE);
    s.event(finish());
    assert!(s.gaps().is_empty(), "{:?}", s.gaps());
}

#[test]
fn a_long_sleep_does_not_hide_what_was_missing_before_it() {
    let mut s = gone_on_without_a_microphone(Reason::Pause);
    s.silent(4 * MINUTE);
    s.clear();
    s.sleep(LONG * 6);
    assert_eq!(s.m.state(), State::Asking);
    let length_ms = LONG as u64 * 6;
    assert_eq!(s.notices, [Notice::AskAfterSleep { length_ms }]);
    s.silent(MINUTE);
    s.event(finish());
    let pause = (5_000, MINUTE as u64, Reason::Pause);
    let missed = (5_000, 4 * MINUTE as u64, Reason::Microphone);
    assert_eq!(s.gaps(), [pause, missed]);
}

/// A closed laptop wakes now and then, and its microphone may stay away: it is one long sleep.
#[test]
fn naps_add_up_also_while_the_microphone_stays_away_between_them() {
    let mut s = gone_on_without_a_microphone(Reason::Sleep);
    s.clear();
    for _ in 0..3 {
        s.silent(20_000);
        assert_eq!(s.m.state(), State::WaitingMicrophone);
        s.sleep(4 * MINUTE);
    }
    assert_eq!(s.m.state(), State::Asking);
    let length_ms = 14 * MINUTE as u64;
    let asked = Notice::AskAfterSleep { length_ms };
    assert_eq!(s.notices.last(), Some(&asked));
    assert_eq!(s.m.standing(), [asked]);
}

#[test]
fn a_call_that_goes_on_after_a_pause_is_a_call() {
    let mut s = Sim::new(Platform::Phone, None);
    s.record(5_000);
    s.event(Event::Pause);
    s.silent(MINUTE);
    s.event(call());
    s.event(Event::Resume);
    s.silent(3 * MINUTE);
    s.event(finish());
    let missed = (5_000, 3 * MINUTE as u64, Reason::Call);
    assert_eq!(s.gaps(), [(5_000, MINUTE as u64, Reason::Pause), missed]);
}

#[test]
fn a_question_after_a_pause_tells_what_was_missing_and_not_the_pause() {
    let mut s = gone_on_without_a_microphone(Reason::Pause);
    s.silent(LONG + 1_000);
    s.event(devices(&["usb"]));
    s.clear();
    s.t += 100;
    assert!(s.piece());
    let asked = Notice::AskAfterBreak {
        confirm_from_ms: 5_000,
        reason: Reason::Microphone,
        length_ms: LONG as u64 + 1_000,
    };
    assert_eq!(s.notices, std::slice::from_ref(&asked));
    assert_eq!(s.m.standing(), [asked]);
    s.record(1_000);
    s.event(Event::DiscardAndFinish {
        confirm_from_ms: 5_000,
    });
    assert!(s.gaps().is_empty(), "both lie at the cut: {:?}", s.gaps());
}

// ---- the app and the disk --------------------------------------------------

#[test]
fn ends_ten_minutes_after_the_app_is_gone_in_every_state() {
    for before in [None, Some(Event::Pause), Some(call())] {
        let mut s = Sim::computer();
        if let Some(e) = before.clone() {
            s.event(e);
        }
        s.event(Event::AppLeft);
        s.record(LONG - 100);
        assert_eq!(s.m.finished(), None);
        s.event(Event::AppCame);
        s.record(LONG);
        assert_eq!(s.m.finished(), None);
        s.event(Event::AppLeft);
        s.record(1_000);
        s.event(Event::AppLeft);
        s.record(LONG - 1_000);
        assert_eq!(s.m.finished(), Some(FinishReason::AppAbsent), "{before:?}");
        assert_eq!(s.m.state(), State::Finished);
    }
}

#[test]
fn a_filling_disk_warns_once_and_then_ends_safely() {
    let free = |mb: u64| Event::DiskFree { bytes: mb << 20 };
    let mut s = Sim::computer();
    s.event(free(5_000));
    s.event(free(400));
    assert!(s.notices.is_empty());
    s.event(free(399));
    s.event(free(250));
    assert_eq!(s.notices, [Notice::DiskLow]);
    s.event(free(200));
    assert_eq!(s.m.finished(), None);
    s.event(free(199));
    assert_eq!(s.m.finished(), Some(FinishReason::Disk));
    // Started on purpose on a disk that was already fuller than that.
    let mut s = Sim::computer();
    s.event(free(150));
    s.record(60_000);
    s.event(free(21));
    assert_eq!(s.m.finished(), None);
    s.event(free(19));
    assert_eq!(s.m.finished(), Some(FinishReason::Disk));
}

#[test]
fn nothing_happens_after_the_end() {
    let mut s = Sim::computer();
    s.event(Event::Finish {
        reason: FinishReason::Person,
    });
    assert_eq!(s.closes, 1);
    s.clear();
    s.event(Event::Resume);
    s.event(Event::Pause);
    s.event(Event::Finish {
        reason: FinishReason::Disk,
    });
    s.record(1_000);
    s.sleep(LONG * 9);
    assert_eq!(s.m.finished(), Some(FinishReason::Person));
    assert!(s.opens.is_empty() && s.notices.is_empty() && s.closes == 0);
}

// ---- after the recorder died -----------------------------------------------

fn saved(state: State, gone: i64) -> Saved {
    Saved {
        samples: 5_000 * PER_MS,
        state,
        gaps: vec![],
        open: None,
        last_sound: at(0).earlier(gone),
        why: Reason::Recorder,
        alive: at(0).earlier(gone),
        confirm_from: None,
    }
}

fn resumed(saved: Saved) -> Sim {
    let mut s = Sim::with(Machine::resume(
        Limits::default(),
        Platform::Computer,
        None,
        saved,
        at(0),
    ));
    s.ms = 5_000;
    s
}

#[test]
fn goes_on_after_a_crash_with_a_break() {
    for (gone, asks) in [(700, false), (LONG, false), (LONG + 1, true)] {
        let mut s = resumed(saved(State::Recording, gone));
        assert_eq!(s.opens, [None]);
        s.t = 100;
        assert!(s.piece());
        assert_eq!(s.gaps(), [(5_000, gone as u64, Reason::Recorder)]);
        assert_eq!(s.m.confirm_from_ms().is_some(), asks);
    }
}

/// The recorder died over the wish to end. What was missed before counts.
#[test]
fn a_crash_after_the_person_ended_it_misses_nothing() {
    let end = |saved| {
        let mut s = resumed(saved);
        s.m.was_to_end();
        s.event(Event::Finish {
            reason: FinishReason::Person,
        });
        s.gaps()
    };
    assert!(end(saved(State::Recording, 3_000)).is_empty());
    let lost = end(Saved {
        open: Some((Reason::Microphone, at(0).earlier(60_000))),
        ..saved(State::WaitingMicrophone, 60_000)
    });
    assert_eq!(lost, [(5_000, 60_000, Reason::Microphone)]);
}

#[test]
fn a_crash_changes_neither_a_pause_nor_a_question() {
    let mut s = resumed(Saved {
        open: Some((Reason::Pause, at(0).earlier(90_000))),
        ..saved(State::Paused, 90_000)
    });
    assert_eq!(s.m.state(), State::Paused);
    assert!(s.opens.is_empty());
    s.event(Event::Resume);
    s.record(100);
    assert_eq!(s.gaps(), [(5_000, 90_000, Reason::Pause)]);

    let s = resumed(Saved {
        open: Some((Reason::Sleep, at(0).earlier(LONG * 3))),
        ..saved(State::Asking, LONG * 3)
    });
    assert_eq!(s.m.state(), State::Asking);
    assert!(s.opens.is_empty());

    let mut s = resumed(Saved {
        confirm_from: Some(2_000 * PER_MS),
        ..saved(State::Recording, LONG * 3)
    });
    s.record(1_000);
    assert_eq!(s.m.confirm_from_ms(), Some(2_000));
    assert!(s.notices.is_empty());

    let mut s = resumed(Saved {
        open: Some((Reason::Call, at(0).earlier(LONG * 3))),
        ..saved(State::WaitingUser, LONG * 3)
    });
    s.record(1_000);
    assert_eq!(s.gaps(), [(5_000, LONG as u64 * 3, Reason::Call)]);
    assert_eq!(s.m.confirm_from_ms(), None);
}

/// A pause that was over when the recorder died. Nobody knows since when, and older versions wrote
/// all that was missing after it as the pause.
#[test]
fn a_pause_that_was_over_before_a_crash_is_written_down_whatever_comes() {
    for sound in [false, true] {
        let mut s = resumed(Saved {
            open: Some((Reason::Pause, at(0).earlier(9 * MINUTE))),
            ..saved(State::WaitingMicrophone, 9 * MINUTE)
        });
        assert_eq!(s.opens, [None]);
        s.silent(1_000);
        if sound {
            s.record(1_000);
        } else {
            s.event(finish());
        }
        let length = 9 * MINUTE as u64 + 1_000;
        assert_eq!(s.gaps(), [(5_000, length, Reason::Pause)], "{sound}");
    }
    // One that was told apart before the crash stays told apart.
    let pause = ClosedBreak {
        at: 5_000 * PER_MS,
        length_ms: MINUTE as u64,
        reason: Reason::Pause,
    };
    let mut s = resumed(Saved {
        gaps: vec![pause],
        open: Some((Reason::Microphone, at(0).earlier(3 * MINUTE))),
        ..saved(State::WaitingMicrophone, 4 * MINUTE)
    });
    s.record(1_000);
    let missed = (5_000, 3 * MINUTE as u64, Reason::Microphone);
    assert_eq!(s.gaps(), [(5_000, MINUTE as u64, Reason::Pause), missed]);
}

#[test]
fn a_recorder_that_died_in_a_long_sleep_asks_before_it_goes_on() {
    let slept = |gone| Saved {
        why: Reason::Sleep,
        ..saved(State::Recording, gone)
    };
    let mut s = resumed(slept(LONG));
    assert_eq!(s.opens, [None]);
    s.record(100);
    assert_eq!(s.gaps(), [(5_000, LONG as u64, Reason::Sleep)]);
    // Also when the sleep was already known, or began while a question was open.
    let before = Saved {
        open: Some((Reason::Sleep, at(0).earlier(LONG + 1))),
        ..saved(State::Recording, LONG + 1)
    };
    let asked = Saved {
        confirm_from: Some(48_000),
        ..slept(LONG * 70)
    };
    for old in [slept(LONG + 1), before, asked] {
        let mut s = resumed(old);
        assert_eq!(s.m.state(), State::Asking);
        assert!(s.opens.is_empty());
        assert!(matches!(s.notices[..], [Notice::AskAfterSleep { .. }]));
        assert_eq!(s.m.confirm_from_ms(), None);
        s.event(Event::Resume);
        s.record(100);
        assert_eq!(s.gaps()[0].2, Reason::Sleep);
        assert_eq!(s.m.confirm_from_ms(), None);
    }
}

#[test]
fn what_was_missing_before_a_long_sleep_lives_through_a_crash_in_it() {
    // No microphone for 40 minutes, then the lid is closed for 8 hours and the recorder dies.
    let (missing, gone) = (40 * MINUTE, 48 * LONG);
    // Without the last word of it only the break itself is certain.
    for (known, written) in [(missing, missing), (0, 1)] {
        for goes_on in [false, true] {
            let mut s = resumed(Saved {
                open: Some((Reason::Microphone, at(0).earlier(missing + gone))),
                why: Reason::Sleep,
                alive: at(0).earlier(missing + gone - known),
                ..saved(State::WaitingMicrophone, missing + gone)
            });
            let length_ms = (missing + gone - written) as u64;
            assert_eq!(s.notices, [Notice::AskAfterSleep { length_ms }]);
            let before = (5_000, written as u64, Reason::Microphone);
            if goes_on {
                s.event(Event::Resume);
                s.record(100);
                let slept = (5_000, length_ms, Reason::Sleep);
                assert_eq!(s.gaps(), [before, slept]);
            } else {
                s.event(finish());
                assert_eq!(s.gaps(), [before]);
            }
        }
    }
}

#[test]
fn the_names_other_programs_use() {
    let event = |text: &str| serde_json::from_str::<Event>(text).unwrap();
    assert_eq!(
        event(r#"{"type":"open-failed","number":3,"why":"needs-person"}"#),
        Event::OpenFailed {
            number: 3,
            why: OpenError::NeedsPerson
        }
    );
    assert_eq!(
        event(r#"{"type":"discard-and-finish","confirmFromMs":5000}"#),
        Event::DiscardAndFinish {
            confirm_from_ms: 5_000
        }
    );
    assert_eq!(event(r#"{"type":"system-ending"}"#), Event::SystemEnding);
    let told = |c: &Command| serde_json::to_value(c).unwrap();
    assert_eq!(
        told(&Command::Open {
            number: 7,
            device: None,
            keep_current: true
        }),
        serde_json::json!({"type":"open","number":7,"device":null,"keepCurrent":true})
    );
    assert_eq!(
        told(&Command::Close { number: Some(7) }),
        serde_json::json!({"type":"close","number":7})
    );
    assert_eq!(
        told(&Command::Finished {
            reason: FinishReason::AppAbsent,
            complete: false
        }),
        serde_json::json!({"type":"finished","reason":"app-absent","complete":false})
    );
    assert_eq!(
        told(&Command::Notify {
            notice: Notice::NotRecording {
                reason: Reason::Call,
                length_ms: 9
            }
        }),
        serde_json::json!({"type":"notify","notice":
            {"type":"not-recording","reason":"call","lengthMs":9}})
    );
}

#[test]
fn a_chosen_microphone_the_system_no_longer_lists_is_not_asked_for_beside_others() {
    let mut s = with_usb();
    s.event(devices(&["built-in"]));
    s.lost();
    assert_eq!(s.opens, [Some("built-in".into())]);
    // Lost again before it gave sound: the one pulled out is not tried, the rest begins at once.
    s.lost();
    assert_eq!(s.opens, [Some("built-in".into())]);
    assert_eq!(s.m.state(), State::WaitingMicrophone);
    s.silent(3_100);
    assert_eq!(s.opens, [Some("built-in".into()), Some("built-in".into())]);
    s.record(1_000);
    assert_eq!(s.m.state(), State::Recording);
}

#[test]
fn a_stream_opened_again_before_its_sound_gets_the_whole_time_anew() {
    let mut s = Sim::new(Platform::Computer, Some("usb"));
    s.event(devices(&["built-in", "usb"]));
    s.opened("usb");
    s.clear();
    s.silent(7_000);
    // The system's side opened the same stream again.
    s.opened("usb");
    s.silent(7_000);
    assert!(s.opens.is_empty(), "eight seconds from the second time");
    s.silent(1_500);
    assert_eq!(s.opens, [Some("built-in".into())]);
}

#[test]
fn a_microphone_that_names_itself_late_still_gives_way_eight_seconds_after_it_was_asked_for() {
    let mut s = Sim::new(Platform::Computer, Some("usb"));
    s.event(devices(&["built-in", "usb"]));
    s.clear();
    s.silent(3_000);
    s.opened("usb");
    s.silent(5_100);
    assert_eq!(s.opens, [Some("built-in".into())]);
}

#[test]
fn a_stream_opened_again_and_again_without_sound_gives_way_after_twice_the_time() {
    let mut s = Sim::new(Platform::Computer, Some("usb"));
    s.event(devices(&["built-in", "usb"]));
    s.opened("usb");
    s.clear();
    for _ in 0..5 {
        s.silent(3_000);
        s.opened("usb");
    }
    s.silent(900);
    assert!(s.opens.is_empty());
    s.silent(200);
    assert_eq!(
        s.opens,
        [Some("built-in".into())],
        "sixteen seconds after it was asked for"
    );
}

#[test]
fn a_chosen_microphone_the_system_leaves_out_is_asked_for_after_a_rest() {
    let mut s = with_usb();
    s.event(devices(&["built-in"]));
    s.lost();
    assert_eq!(s.opens, [Some("built-in".into())]);
    s.fails(OpenError::Failed);
    assert_eq!(s.m.state(), State::WaitingMicrophone);
    s.silent(3_100);
    s.fails(OpenError::Failed);
    assert_eq!(
        s.opens,
        [
            Some("built-in".into()),
            Some("built-in".into()),
            Some("usb".into())
        ],
        "the one in use that the system does not list"
    );
    s.opened("usb");
    s.record(1_000);
    assert_eq!(s.m.state(), State::Recording);
}

#[test]
fn a_stream_started_again_writes_down_what_it_lost_meanwhile() {
    let mut s = Sim::computer();
    // The system stopped the stream and it was started again, and 43 ms of sound are gone.
    s.event(Event::Opened {
        number: s.number,
        device: device("built-in"),
        restarted: true,
    });
    s.t += 143;
    assert!(s.piece());
    s.record(1_000);
    assert_eq!(s.gaps(), [(5_000, 43, Reason::Microphone)]);
    // Said again of a stream that only moved, nothing is written.
    let mut s = Sim::computer();
    s.event(Event::Opened {
        number: s.number,
        device: device("built-in"),
        restarted: false,
    });
    s.record(1_000);
    assert!(s.gaps().is_empty());
}

#[test]
fn a_stream_started_again_without_missing_anything_is_no_break() {
    let mut s = Sim::computer();
    s.event(Event::Opened {
        number: s.number,
        device: device("built-in"),
        restarted: true,
    });
    s.t += 103;
    assert!(s.piece());
    s.record(1_000);
    assert!(s.gaps().is_empty(), "3 ms is how exact the stamps are");
}

#[test]
fn a_list_that_comes_before_the_failure_skips_no_microphone() {
    // Pulled out: the stream is lost, the list comes without it, and only then the open fails.
    let mut s = with_usb();
    s.lost();
    s.event(devices(&["built-in"]));
    s.fails(OpenError::Failed);
    assert_eq!(s.opens, [Some("usb".into()), Some("built-in".into())]);
    assert!(s.notices.is_empty(), "{:?}", s.notices);

    // It shrinks in the middle of a round, and grows.
    let mut s = Sim::new(Platform::Computer, Some("usb"));
    s.event(devices(&["bad", "good", "usb"]));
    s.opened("usb");
    s.record(5_000);
    s.lost();
    s.fails(OpenError::Failed);
    assert_eq!(s.opens.last(), Some(&Some("bad".into())));
    s.event(devices(&["bad", "good"]));
    s.fails(OpenError::Failed);
    assert_eq!(s.opens.last(), Some(&Some("good".into())));
    s.event(devices(&["new", "bad", "good"]));
    s.fails(OpenError::Failed);
    assert_eq!(s.opens.last(), Some(&Some("new".into())));
    assert!(s.notices.is_empty(), "{:?}", s.notices);
}

#[test]
fn every_microphone_is_asked_for_once_before_a_rest() {
    let mut s = with_usb();
    s.event(devices(&["a", "b", "usb"]));
    s.lost();
    for _ in 0..10 {
        // The list changes all the time, but nothing new is in it.
        for list in [&["b", "usb", "a"][..], &["a", "b"], &["a", "b", "usb"]] {
            s.event(devices(list));
        }
        let left = s.opens.len();
        s.fails(OpenError::Failed);
        if s.opens.len() == left {
            break;
        }
    }
    let mut opens = s.opens.clone();
    opens.sort();
    assert_eq!(opens, ["a", "b", "usb"].map(|id| Some(id.to_owned())));
    assert_eq!(s.notices, [Notice::NoMicrophone]);
    s.clear();
    s.silent(2_900);
    assert!(s.opens.is_empty(), "three seconds of rest");
    s.silent(200);
    assert_eq!(s.opens, [Some("usb".into())]);
}

// ---- microphones that keep dying ---------------------------------------------

/// The stream gives `ms` of sound and ends, or just stands still.
fn dies_after(s: &mut Sim, ms: i64, says_so: bool) {
    let before = s.opens.len();
    s.record(ms);
    if says_so {
        s.lost();
    } else {
        s.silent(2_100);
    }
    assert!(s.opens.len() > before, "it is opened again");
}

#[test]
fn a_microphone_that_keeps_dying_young_gives_way() {
    for says_so in [false, true] {
        let mut s = with_usb();
        s.record(MINUTE);
        dies_after(&mut s, 100, says_so);
        assert_eq!(s.opens, [Some("usb".into())], "it had lived long");
        dies_after(&mut s, 100, says_so);
        assert_eq!(
            s.opens.last(),
            Some(&Some("usb".into())),
            "once is a hiccup"
        );
        s.clear();
        dies_after(&mut s, 100, says_so);
        assert_eq!(s.opens, [Some("built-in".into())]);
        s.opened("built-in");
        s.record(1_000);
        let device = device("built-in");
        assert_eq!(s.notices, [Notice::Switched { device }]);
        // It comes back only beside the one that works, as after any other failure.
        s.record(58_000);
        assert_eq!(s.opens.len(), 1);
        s.record(2_000);
        assert_eq!((s.opens.len(), s.beside.last()), (2, Some(&true)));
    }
}

#[test]
fn the_only_microphone_is_opened_again_however_often_it_dies() {
    for others in [&["usb"][..], &["built-in", "usb"]] {
        let mut s = with_usb();
        s.event(devices(others));
        for _ in 0..20 {
            s.clear();
            s.record(100);
            s.lost();
            // Another one that does not open is asked for now and then, and costs no rest.
            if s.opens.last() == Some(&Some("built-in".into())) {
                s.fails(OpenError::Failed);
            }
            assert_eq!(s.opens.last(), Some(&Some("usb".into())));
            assert_eq!(s.m.state(), State::Recording);
            assert!(s.notices.is_empty(), "{:?}", s.notices);
        }
        assert_eq!(s.gaps().len(), 0);
    }
}

#[test]
fn what_did_not_work_in_its_place_is_not_asked_for_again_at_once() {
    let mut s = with_usb();
    let mut asked = vec![];
    while s.t < 5 * MINUTE {
        let before = s.opens.len();
        s.record(500);
        s.silent(2_100);
        assert!(s.opens.len() > before);
        if s.opens.last() == Some(&Some("built-in".into())) {
            asked.push(s.t);
            s.fails(OpenError::Failed);
        }
    }
    assert!((4..=5).contains(&asked.len()), "{asked:?}");
    assert!(asked.is_sorted_by(|a, b| b - a >= MINUTE), "{asked:?}");
}

#[test]
fn of_three_the_one_that_works_is_found() {
    let mut s = with_usb();
    s.event(devices(&["bad", "good", "usb"]));
    // The first stream had lived for long. Then usb dies young twice, and "bad" twice.
    for _ in 0..5 {
        dies_after(&mut s, 300, false);
    }
    assert_eq!(s.opens.last(), Some(&Some("good".into())));
    s.record(MINUTE);
    assert_eq!(s.m.state(), State::Recording);
}

#[test]
fn a_default_microphone_that_keeps_dying_is_not_followed_by_itself() {
    let mut s = Sim::new(Platform::Computer, None);
    s.event(devices(&["a", "b"]));
    for _ in 0..2 {
        s.opened("a");
        dies_after(&mut s, 300, false);
    }
    assert_eq!(
        s.opens.last(),
        Some(&Some("b".into())),
        "\"a\" is the default"
    );
}

/// None was chosen, "a" is the default. It has worked for a minute and breaks off twice in a moment.
fn default_put_aside() -> Sim {
    let mut s = Sim::new(Platform::Computer, None);
    s.event(devices(&["a", "b"]));
    s.opened("a");
    s.record(MINUTE);
    s.lost();
    for _ in 0..2 {
        s.opened("a");
        dies_after(&mut s, 1_000, true);
    }
    assert_eq!(s.opens.last(), Some(&Some("b".into())));
    s.opened("b");
    s.clear();
    s
}

#[test]
fn a_default_microphone_that_was_put_aside_comes_back_beside_the_other_one() {
    let mut s = default_put_aside();
    s.record(59_900);
    assert!(s.opens.is_empty());
    s.record(200);
    assert_eq!((&s.opens[..], &s.beside[..]), (&[None][..], &[true][..]));
    s.opened("a");
    let before = s.ms;
    s.trial(1_000);
    let switched = |id| Notice::Switched { device: device(id) };
    assert_eq!(s.notices, [switched("b"), switched("a")]);
    assert_eq!((s.stream, s.ms - before), (None, 1_000));
    assert!(s.gaps().is_empty());
    // It is the one in use again, and nothing is tried beside it.
    s.clear();
    s.record(20 * MINUTE);
    assert!(s.opens.is_empty() && s.notices.is_empty());

    // One that gives only zeros does not take over, and is tried ever later.
    let mut s = default_put_aside();
    s.record(MINUTE + 100);
    s.zero = true;
    let before = s.ms;
    s.trial(3_000);
    assert_eq!((s.closed.len(), s.stream.is_some()), (1, true));
    s.zero = false;
    assert_eq!(s.ms - before, 3_000);
    s.record(110_000);
    assert_eq!(s.opens.len(), 1);
    s.record(10_000);
    assert_eq!(s.opens, [None, None]);
}

#[test]
fn a_stand_in_that_gives_only_zeros_gives_way_to_one_that_gave_sound() {
    for chosen in [false, true] {
        let mut s = if chosen {
            let mut s = with_usb();
            dies_after(&mut s, 1_000, true);
            dies_after(&mut s, 1_000, true);
            dies_after(&mut s, 1_000, true);
            s.opened("built-in");
            s.clear();
            s
        } else {
            default_put_aside()
        };
        let (before, since) = (s.ms, s.t);
        s.zero = true;
        s.record(2_900);
        assert!(s.opens.is_empty());
        s.record(100);
        assert_eq!(s.opens, [chosen.then(|| "usb".to_owned())]);
        // Nobody was heard, and the note says so instead of calling it silence.
        assert_eq!(s.ms, before);
        s.zero = false;
        s.record(1_000);
        assert_eq!(s.gaps(), [(before, 3_000, Reason::Microphone)]);
        assert_eq!((s.ms, s.t), (before + 1_000, since + 4_000));
        assert!(s.notices.is_empty(), "{:?}", s.notices);
        // While it goes on dying, the other one has its three seconds once a minute.
        s.clear();
        while s.t < since + 5 * MINUTE {
            let stands_in = s
                .opens
                .last()
                .is_some_and(|o| matches!(o.as_deref(), Some("b" | "built-in")));
            s.zero = stands_in;
            let asked = s.opens.len();
            s.record(if stands_in { 2_900 } else { 500 });
            assert_eq!(s.opens.len(), asked);
            s.record(100);
            if !stands_in {
                s.lost();
            }
        }
        let other = |o: &&Option<String>| matches!(o.as_deref(), Some("b" | "built-in"));
        assert!((4..=5).contains(&s.opens.iter().filter(other).count()));
    }
    // Its first real sound makes it the one in use, wherever it comes.
    let mut s = default_put_aside();
    let before = s.ms;
    s.zero = true;
    s.record(2_000);
    s.zero = false;
    s.record(1_000);
    s.zero = true;
    s.record(20_000);
    assert_eq!(s.gaps(), [(before, 2_000, Reason::Microphone)]);
    assert!(s.opens.is_empty());
}

#[test]
fn a_stand_in_of_zeros_stays_while_nothing_better_opens_and_the_other_is_tried_each_minute() {
    let mut s = default_put_aside();
    s.zero = true;
    s.record(3_000);
    // The default does not open any more, by whatever name.
    s.fails(OpenError::Failed);
    s.fails(OpenError::Failed);
    s.silent(3_100);
    s.fails(OpenError::Failed);
    s.fails(OpenError::Failed);
    assert_eq!(s.opens.last(), Some(&Some("b".into())));
    s.opened("b");
    s.clear();
    let before = s.ms;
    s.record(10_000);
    assert_eq!(s.ms - before, 10_000);
    assert!(s.opens.is_empty());
    // There is no sound to lose, so it is asked for at once, and not ever later.
    for _ in 0..8 {
        s.clear();
        s.record(MINUTE);
        assert_eq!((&s.opens[..], &s.beside[..]), (&[None][..], &[true][..]));
        s.fails(OpenError::Failed);
    }
}

/// Plays the microphones for as long as that: those in `works` open, the others fail.
fn play(s: &mut Sim, ms: i64, works: &[&str]) {
    let end = s.t + ms;
    while s.t < end {
        if s.answered == s.number {
            s.record(100);
            continue;
        }
        // "a" is the default.
        let id = s.opens.last().unwrap().clone().unwrap_or("a".into());
        if works.contains(&id.as_str()) {
            s.opened(&id);
        } else {
            s.fails(OpenError::Failed);
        }
    }
}

/// "a" gave sound and does not open any more, and in "b" nobody speaks yet.
#[test]
fn a_break_does_not_take_away_the_only_microphone_that_opens() {
    for pause in [true, false] {
        for number in [2, 3] {
            let mut s = Sim::new(Platform::Computer, None);
            s.event(devices(&["a", "b", "c"][..number]));
            s.opened("a");
            s.record(MINUTE);
            s.lost();
            s.fails(OpenError::Failed);
            s.fails(OpenError::Failed);
            s.opened("b");
            s.zero = true;
            s.record(5_000);
            assert_eq!(s.ms, 65_000);
            s.clear();
            if pause {
                s.event(Event::Pause);
                s.silent(1_000);
                s.event(Event::Resume);
            } else {
                s.lost();
            }
            assert_eq!(s.opens, [Some("b".into())]);
            s.opened("b");
            let before = s.ms;
            play(&mut s, 10 * MINUTE, &["b"]);
            // From the first moment: the first words may come at any time.
            assert_eq!(s.ms - before, 10 * MINUTE as u64);
            assert!(s.beside[1..].iter().all(|beside| *beside));
            assert!(!s.notices.contains(&Notice::NoMicrophone));
        }
    }
}

/// The default never worked, "b" gave sound for a while and "c" gives zeros. Nobody tries "b"
/// beside "c", so it is asked for once in every break.
#[test]
fn one_that_gave_sound_is_asked_for_once_in_a_break_and_not_for_ever() {
    for back in [false, true] {
        let mut s = Sim::new(Platform::Computer, None);
        s.event(devices(&["a", "b", "c"]));
        play(&mut s, 5_000, &["b"]);
        s.lost();
        s.zero = true;
        play(&mut s, 20_000, &["c"]);
        assert_eq!(s.m.device(), Some(&device("c")));
        let works = if back { &["b", "c"][..] } else { &["c"] };
        s.event(Event::Pause);
        s.silent(1_000);
        s.clear();
        let before = s.ms;
        s.event(Event::Resume);
        s.opened("c");
        s.record(3_000);
        assert_eq!(s.opens, [Some("c".into()), None]);
        // From here on whoever is heard has a voice.
        s.zero = !back;
        play(&mut s, 5 * MINUTE, works);
        assert_eq!(s.m.device(), Some(&device(if back { "b" } else { "c" })));
        let missed = 5 * MINUTE + 3_000 - (s.ms - before) as i64;
        assert!((3_000..=7_000).contains(&missed), "{missed}");
    }
}

/// The default is pulled out for a moment, and the system opens another one in its place. That one
/// is what was asked for, so nothing is tried beside it.
#[test]
fn zeros_of_a_default_that_moved_give_way_to_the_one_that_is_back() {
    let mut s = Sim::new(Platform::Computer, None);
    s.event(devices(&["a", "b"]));
    s.opened("a");
    s.record(MINUTE);
    s.event(devices(&["b"]));
    s.lost();
    s.event(devices(&["a", "b"]));
    s.opened("b");
    s.clear();
    s.zero = true;
    s.record(3_000);
    assert_eq!((s.ms, &s.opens[..]), (60_000, &[Some("a".into())][..]));
}

/// Also when the wait had grown while the other one was heard.
#[test]
fn while_nothing_is_heard_the_wait_is_a_minute_again() {
    let mut s = default_put_aside();
    play(&mut s, 60 * MINUTE, &["b"]);
    assert!(s.opens.len() < 10);
    s.zero = true;
    play(&mut s, MINUTE + 200, &["b"]);
    assert!(s.notices.contains(&Notice::NoSound));
    for _ in 0..5 {
        s.clear();
        play(&mut s, MINUTE, &["b"]);
        assert_eq!((&s.opens[..], &s.beside[..]), (&[None][..], &[true][..]));
    }
}

/// A minute of the wanted "a", which then does not open any more. "b" stands in and gives only zeros.
fn zeros_in_its_place(chosen: Option<&str>, listed: bool) -> Sim {
    let mut s = Sim::new(Platform::Computer, chosen);
    s.event(devices(&["a", "b", "c"]));
    s.opened("a");
    s.record(MINUTE);
    if !listed {
        s.event(devices(&["b", "c"]));
    }
    s.lost();
    while s.opens.last() != Some(&Some("b".into())) && (listed || chosen.is_some()) {
        s.fails(OpenError::Failed);
    }
    s.opened("b");
    s.clear();
    s.zero = true;
    s
}

/// Both streams are pushed, and the one that was asked for last has a voice.
fn wins(s: &mut Sim) {
    let (old, new) = (s.stream.unwrap(), s.number);
    for _ in 0..3 {
        s.t += 100;
        s.piece_of(old, 100, true);
        s.piece_of(new, 100, false);
    }
    assert_eq!(s.closed.last(), Some(&old));
    s.stream = None;
}

#[test]
fn a_third_microphone_takes_over_from_one_that_gives_only_zeros() {
    for (chosen, listed) in [
        (None, true),
        (None, false),
        (Some("a"), true),
        (Some("a"), false),
    ] {
        let mut s = zeros_in_its_place(chosen, listed);
        let wanted = chosen.map(str::to_owned);
        s.record(10_000);
        assert!(s.opens.is_empty());
        let gaps = s.gaps();
        for voice in [false, true] {
            s.clear();
            let next = s.t + MINUTE;
            s.record(100);
            assert!(s.m.no_sound());
            // First the one that is wanted, if it is another one. It fails, and the next one follows.
            if listed {
                assert_eq!(s.opens, std::slice::from_ref(&wanted));
                s.fails(OpenError::Failed);
                s.record(100);
            }
            assert_eq!(s.opens.last(), Some(&Some("c".into())));
            assert!(s.beside.iter().all(|beside| *beside));
            s.opened("c");
            if voice {
                wins(&mut s);
                break;
            }
            // It gives nothing yet, and has its next turn a minute later.
            let (old, new) = (s.stream.unwrap(), s.number);
            for _ in 0..30 {
                s.t += 100;
                s.piece_of(old, 100, true);
                s.piece_of(new, 100, true);
            }
            assert_eq!(s.closed, [new]);
            s.clear();
            s.record(next - s.t);
            assert!(s.opens.is_empty());
        }
        assert_eq!(s.m.device(), Some(&device("c")));
        assert!(!s.m.no_sound());
        assert_eq!(s.gaps(), gaps);
        // What gives real sound is left alone: only the wanted one is tried beside it, also when it is
        // quiet for long.
        s.clear();
        for quiet in [false, true] {
            s.zero = quiet;
            for _ in 0..600 {
                s.record(1_000);
                if s.answered != s.number {
                    s.fails(OpenError::Failed);
                }
            }
        }
        assert!(s.m.no_sound());
        // With none chosen that is the default there is now.
        assert_eq!(s.opens.is_empty(), !listed && chosen.is_some());
        assert!(s.opens.iter().all(|o| *o == wanted), "{:?}", s.opens);
        // A break does not send it away.
        s.clear();
        s.event(Event::Pause);
        s.event(Event::Resume);
        assert_eq!(s.opens, [Some("c".into())]);
    }
}

/// The system opened "b" as its default while "a" was away. "a" is the default again.
#[test]
fn a_default_that_is_back_is_tried_beside_zeros_in_its_place() {
    let mut s = zeros_in_its_place(None, false);
    s.record(5_000);
    s.event(devices(&["a", "b", "c"]));
    s.record(5_100);
    assert_eq!((&s.opens[..], &s.beside[..]), (&[None][..], &[true][..]));
    s.opened("a");
    wins(&mut s);
    assert_eq!(s.m.device(), Some(&device("a")));
}

/// Android moves the running stream to the phone's own microphone when the wanted one is pulled out,
/// and tells it under the number of the wanted one.
#[test]
fn a_wanted_microphone_is_asked_for_again_after_the_system_moved_its_stream() {
    for zero in [false, true] {
        let mut s = Sim::new(Platform::Phone, Some("a"));
        s.event(devices(&["a", "b"]));
        s.opened("a");
        s.record(MINUTE);
        s.event(devices(&["b"]));
        s.opened("b");
        s.zero = zero;
        s.record(2 * MINUTE);
        s.event(devices(&["a", "b"]));
        s.clear();
        while s.opens.is_empty() {
            s.record(100);
        }
        let wanted = Some("a".into());
        assert_eq!(
            (s.opens.first(), s.beside.first()),
            (Some(&wanted), Some(&true)),
            "{zero}"
        );
        s.opened("a");
        wins(&mut s);
        assert_eq!(s.m.device(), Some(&device("a")));
    }
}

/// It may be muted on purpose.
#[test]
fn nothing_takes_the_place_of_a_wanted_microphone_that_is_silent_from_the_beginning() {
    for chosen in [None, Some("a")] {
        let mut s = nothing_yet(chosen);
        s.record(20 * MINUTE);
        assert!(s.m.no_sound() && s.opens.is_empty());
    }
}

/// The platforms close only what they are told to close.
#[test]
fn a_trial_that_takes_its_time_is_not_replaced_by_another_one() {
    // The one in use was heard for `heard`, so the notice about its zeros comes that much after
    // the trial began.
    let on_trial = |heard| {
        let mut s = default_put_aside();
        s.record(heard);
        s.zero = true;
        s.record(MINUTE - heard + 100);
        assert_eq!((&s.opens[..], &s.beside[..]), (&[None][..], &[true][..]));
        s.record(heard + 100);
        assert!(s.notices.contains(&Notice::NoSound));
        assert!((s.opens.len(), s.closed.len()) == (1, 0), "{:?}", s.opens);
        s
    };
    // It still wins.
    let mut s = on_trial(3_000);
    let (old, trial) = (s.stream.unwrap(), s.number);
    s.opened("a");
    for _ in 0..5 {
        s.t += 100;
        s.piece_of(old, 100, true);
        s.piece_of(trial, 100, false);
    }
    assert_eq!((&s.closed[..], s.opens.len()), (&[old][..], 1));
    assert_eq!(s.m.device(), Some(&device("a")));
    // Or it is given up like any other, and the next one follows.
    let mut s = on_trial(3_000);
    let trial = s.number;
    s.record(8_000);
    assert_eq!((&s.closed[..], s.opens.len()), (&[trial][..], 2));
}

#[test]
fn the_default_microphone_by_its_own_name_is_not_opened_twice() {
    // It did not open as the default, and did by its name.
    let mut s = Sim::new(Platform::Computer, None);
    s.event(devices(&["a", "b"]));
    s.fails(OpenError::Failed);
    assert_eq!(s.opens.last(), Some(&Some("a".into())));
    s.opened("a");
    s.clear();
    s.record(20 * MINUTE);
    assert!(s.opens.is_empty());

    // The default is pulled out while another one records: that one is the default now.
    let mut s = default_put_aside();
    s.event(devices(&["b"]));
    s.record(20 * MINUTE);
    assert!(s.opens.is_empty());
    // It is plugged in again.
    s.event(devices(&["a", "b"]));
    s.record(9_900);
    assert!(s.opens.is_empty());
    s.record(200);
    assert_eq!((&s.opens[..], &s.beside[..]), (&[None][..], &[true][..]));
}

#[test]
fn what_the_system_opened_again_did_not_die() {
    // An iPhone starts the stream again for every change of its sound, and sometimes that fails.
    let mut s = with_usb();
    for _ in 0..10 {
        for _ in 0..3 {
            s.event(Event::Opened {
                number: s.number,
                device: device("usb"),
                restarted: true,
            });
            s.record(300);
        }
        s.event(Event::Opened {
            number: s.number,
            device: device("usb"),
            restarted: true,
        });
        s.silent(2_100);
        s.opened("usb");
        assert!(s.opens.iter().all(|o| *o == Some("usb".into())));
    }
}

#[test]
fn what_the_system_opened_again_and_then_gave_sound_can_die() {
    let mut s = with_usb();
    s.record(MINUTE);
    for _ in 0..3 {
        assert_eq!(s.opens.iter().flatten().filter(|o| *o != "usb").count(), 0);
        s.record(300);
        s.event(Event::Opened {
            number: s.number,
            device: device("usb"),
            restarted: true,
        });
        dies_after(&mut s, 300, true);
    }
    assert_eq!(s.opens.last(), Some(&Some("built-in".into())));
}

#[test]
fn a_microphone_that_comes_and_goes_in_a_call_did_not_die() {
    let mut s = with_usb();
    s.record(MINUTE);
    s.event(call());
    // The end of the call is not told, and it is given back only for moments.
    for _ in 0..4 {
        s.silent(30_100);
        s.record(1_000);
        s.lost();
    }
    s.event(Event::InterruptionEnded);
    s.record(1_000);
    assert!(s.opens.len() > 4);
    assert!(
        s.opens.iter().all(|o| *o == Some("usb".into())),
        "{:?}",
        s.opens
    );
}

#[test]
fn a_call_whose_end_was_not_told_does_not_hold_back_the_next_microphone() {
    for sound in [9_000, 10 * MINUTE] {
        let mut s = with_usb();
        s.event(call());
        s.silent(30_100);
        s.record(sound);
        s.clear();
        // The headset breaks and does not open again, but stays in the list.
        s.lost();
        s.fails(OpenError::Failed);
        let mut asked = vec!["usb"];
        let last = if sound > 10_000 {
            asked.push("built-in");
            Reason::Microphone
        } else {
            // The call may well go on: only its microphone is asked for.
            Reason::Call
        };
        assert_eq!(
            s.opens,
            asked
                .iter()
                .map(|a| Some((*a).to_owned()))
                .collect::<Vec<_>>()
        );
        s.silent(3_000);
        s.event(finish());
        assert_eq!(s.gaps().last().unwrap().2, last);
    }
}

/// The chosen "b" was away for a moment, and "a" stood in for it. Then comes a call whose end nobody
/// tells, and after it one of the two has a voice.
#[test]
fn after_a_call_a_stand_in_of_zeros_does_not_hold_back_the_one_with_a_voice() {
    for voice in ["b", "a"] {
        let mut s = Sim::new(Platform::Phone, Some("b"));
        s.event(devices(&["a", "b"]));
        s.opened("b");
        s.record(MINUTE);
        s.lost();
        s.fails(OpenError::Failed);
        s.opened("a");
        s.zero = true;
        s.record(5_000);
        assert_eq!(s.ms, 65_000);
        s.event(call());
        s.record(20_000);
        s.clear();
        while s.t < 5 * MINUTE {
            if s.answered != s.number {
                s.opened(&s.opens.last().unwrap().clone().unwrap());
            }
            // Nobody speaks before "b" has had its turn.
            s.zero = s.t < MINUTE + 50_000 || s.m.device() != Some(&device(voice));
            s.record(100);
        }
        assert_eq!(s.m.device(), Some(&device(voice)));
        let turns = s.beside.iter().filter(|beside| !*beside).count();
        assert_eq!(turns, if voice == "b" { 1 } else { 2 });
        let missed = s.t - s.ms as i64;
        assert!(missed <= 61_000, "{missed}");
        assert_eq!(s.gaps().last().unwrap().2, Reason::Call);
    }
}

/// With no other one it is asked for every time.
#[test]
fn after_a_call_the_only_one_is_asked_for_also_if_it_gave_zeros() {
    let mut s = Sim::new(Platform::Phone, Some("b"));
    s.event(devices(&["a"]));
    s.fails(OpenError::Failed);
    s.opened("a");
    s.zero = true;
    s.record(5_000);
    s.event(call());
    s.clear();
    s.silent(2 * MINUTE);
    assert_eq!(s.opens, vec![Some("a".to_owned()); 4]);
}

#[test]
fn a_stream_that_a_call_or_a_pause_ends_did_not_die() {
    let mut s = with_usb();
    for _ in 0..5 {
        s.event(call());
        s.silent(1_000);
        s.event(Event::InterruptionEnded);
        s.record(300);
        s.event(Event::Pause);
        s.event(Event::Resume);
        s.record(300);
    }
    s.lost();
    assert!(s.opens.iter().all(|o| *o == Some("usb".into())));
}

// ---- a person picks another microphone in the place of a silent one ------------

fn pick(id: &str) -> Event {
    Event::Pick {
        device: Some(id.into()),
    }
}

/// The first of three microphones has given nothing but zeros from the beginning, and the person
/// was told.
fn silent_from_the_start(platform: Platform) -> Sim {
    let mut s = Sim::new(platform, None);
    s.event(devices(&["a", "b", "c"]));
    s.opened("a");
    s.zero = true;
    assert!(s.m.others().is_empty());
    s.record(11_000);
    assert_eq!(s.notices, [Notice::NoSound]);
    s.clear();
    s
}

#[test]
fn one_that_a_person_picks_takes_over_once_it_gives_sound() {
    let mut s = silent_from_the_start(Platform::Computer);
    assert_eq!(s.m.others(), [device("b"), device("c")]);
    s.event(pick("b"));
    assert_eq!(
        (&s.opens[..], &s.beside[..]),
        (&[Some("b".into())][..], &[true][..])
    );
    s.opened("b");
    // Nobody has said anything yet, and what records goes on.
    s.both(5_000, true, true);
    let trying = Pick {
        device: device("b"),
        silent: false,
    };
    assert_eq!(
        (s.m.pick(), s.m.device()),
        (Some(&trying), Some(&device("a")))
    );
    assert_eq!((s.ms, s.closed.len()), (16_000, 0));

    s.both(300, true, false);
    assert_eq!(s.closed, [1]);
    s.zero = false;
    s.record(1_000);
    assert_eq!(
        s.notices,
        [Notice::Switched {
            device: device("b")
        }]
    );
    assert_eq!(
        (s.m.pick(), s.m.chosen(), s.m.no_sound()),
        (None, Some("b"), false)
    );
    assert!(s.m.others().is_empty() && s.gaps().is_empty());

    // It is the one to come back to now.
    s.clear();
    s.lost();
    assert_eq!(s.opens, [Some("b".into())]);
}

#[test]
fn one_that_is_silent_too_changes_nothing() {
    let mut s = silent_from_the_start(Platform::Computer);
    s.event(pick("b"));
    s.opened("b");
    s.both(9_900, true, true);
    assert!(s.m.pick().is_some_and(|p| !p.silent));
    s.both(100, true, true);
    assert_eq!(s.closed, [2]);
    assert!(
        s.m.pick()
            .is_some_and(|p| p.silent && p.device == device("b"))
    );
    assert_eq!((s.m.chosen(), s.m.device()), (None, Some(&device("a"))));

    // Nothing takes the place of the first one by itself, as before.
    s.clear();
    s.stream = Some(1);
    s.record(5 * MINUTE);
    assert!(s.opens.is_empty() && s.notices.is_empty(), "{:?}", s.opens);

    // One that does not even open is told in the same way, and the next one may be picked.
    s.event(pick("c"));
    assert!(
        s.m.pick()
            .is_some_and(|p| !p.silent && p.device == device("c"))
    );
    s.fails(OpenError::Failed);
    assert!(s.m.pick().is_some_and(|p| p.silent));
    assert_eq!(s.m.state(), State::Recording);

    // Of no interest any more once the first one is heard.
    s.zero = false;
    s.record(200);
    assert_eq!((s.m.pick(), s.m.others().len()), (None, 0));
}

#[test]
fn a_phone_that_hears_one_microphone_at_a_time_listens_to_the_one_that_was_picked() {
    let mut s = silent_from_the_start(Platform::Phone);
    s.event(pick("b"));
    s.opened("b");
    let new = s.number;
    for _ in 0..60 {
        s.t += 100;
        s.piece_of(new, 100, true);
        s.m.poll(at(s.t));
        s.take();
    }
    assert_eq!((s.opens.len(), s.closes, s.closed.len()), (1, 0, 0));
    // What was not recorded meanwhile is a break.
    s.both(300, false, false);
    assert_eq!(s.closed, [1]);
    assert_eq!(s.gaps(), [(11_000, 6_000, Reason::Microphone)]);
}

#[test]
fn one_that_was_picked_goes_on_when_the_other_one_ends() {
    let mut s = silent_from_the_start(Platform::Computer);
    s.event(pick("b"));
    s.event(Event::Lost { number: 1 });
    assert_eq!(
        (&s.opens[1..], &s.beside[1..]),
        (&[Some("b".into())][..], &[false][..])
    );
    assert_eq!((s.m.pick(), s.m.chosen()), (None, Some("b")));

    let mut s = silent_from_the_start(Platform::Computer);
    s.event(pick("b"));
    s.event(Event::Pause);
    s.clear();
    s.event(Event::Resume);
    assert_eq!(s.opens, [Some("b".into())]);
}

#[test]
fn what_a_person_picks_while_nothing_records_is_opened_at_once() {
    let mut s = Sim::computer();
    s.event(devices(&["a", "b"]));
    s.lost();
    // The default, and both by their names.
    for _ in 0..3 {
        s.fails(OpenError::Failed);
    }
    assert_eq!(s.m.state(), State::WaitingMicrophone);
    s.clear();
    s.event(pick("b"));
    assert_eq!(
        (&s.opens[..], &s.beside[..]),
        (&[Some("b".into())][..], &[false][..])
    );

    // Paused, it waits for the person to go on.
    let mut s = Sim::computer();
    s.event(devices(&["a", "b"]));
    s.event(Event::Pause);
    s.clear();
    s.event(pick("b"));
    assert!(s.opens.is_empty());
    s.event(Event::Resume);
    assert_eq!(s.opens, [Some("b".into())]);
}

#[test]
fn one_that_only_stood_in_stays_when_a_person_picks_it() {
    let mut s = Sim::new(Platform::Computer, Some("x"));
    s.event(devices(&["a", "b"]));
    s.fails(OpenError::Failed);
    s.opened("a");
    s.record(1_000);
    s.clear();
    s.event(pick("a"));
    s.event(devices(&["a", "b", "x"]));
    s.record(5 * MINUTE);
    assert!(s.opens.is_empty(), "{:?}", s.opens);
    assert_eq!(s.m.chosen(), Some("a"));
}
