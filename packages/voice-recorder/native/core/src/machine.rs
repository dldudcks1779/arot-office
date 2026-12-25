//! What a recording does when something happens to it: a break, a sleep, an
//! answer, a disk that fills up. Pure: time comes in, commands go out.
//!
//! Two questions exist, and they differ on purpose. After a long call or a
//! missing microphone the person is there, so recording goes on first and then
//! asks ([`Notice::AskAfterBreak`], `confirmFromMs`). After a long sleep the
//! laptop may be somewhere else, so it asks first ([`State::Asking`]).

use serde::{Deserialize, Serialize};

use crate::PER_MS;
use crate::clock::Now;
use crate::session::{Device, FinishReason, Reason, State};

/// The times and sizes that may be tuned.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Limits {
    /// A break up to and including this long goes on by itself.
    pub long_break_ms: i64,
    /// How long the recording goes on without the app.
    pub app_absent_ms: i64,
    /// Nothing but zeros for longer than this is worth a notice, as long as the
    /// microphone has not given any real sound in this recording.
    pub zero_sound_ms: u64,
    /// The same once it has. Many microphones give exact zeros while the room
    /// is quiet.
    pub zero_after_sound_ms: u64,
    /// No speech, or a pause, for this long is worth a notice.
    pub forgotten_ms: u64,
    /// How long the chosen microphone must be back before it is used again.
    pub chosen_back_ms: i64,
    /// While another microphone records although the chosen one is there: time
    /// to the next try of the chosen one. Doubles up to sixteen times this.
    pub chosen_retry_ms: i64,
    /// Time between tries while the system holds the microphone and has not
    /// said that it gives it back.
    pub held_retry_ms: i64,
    /// A microphone tried beside another takes over only after this much real
    /// sound, and is given up after this much of nothing but zeros. So is one that
    /// has given nothing else while another is known to give sound.
    pub trial_sound_ms: i64,
    pub trial_zero_ms: i64,
    /// While the end of an interruption has not been told, zeros for this long
    /// mean that the system still has the microphone.
    pub hold_zero_ms: i64,
    /// Sound missing inside a running stream for longer than this is a break.
    pub skip_ms: i64,
    /// A microphone that gives nothing for this long is opened anew.
    pub stall_ms: i64,
    /// A stream that ends before it has brought sound for this long died young. A
    /// microphone whose streams do so twice in a row gives way to another one.
    pub short_life_ms: i64,
    /// How long opening a microphone may take. Bluetooth takes seconds.
    pub open_ms: i64,
    /// Time between tries while no microphone works.
    pub retry_ms: i64,
    /// Sound may take this long to come after a pause or a sleep and still belong
    /// to it. What is missing after that is a break of its own.
    pub going_on_ms: i64,
    /// Nothing at all ran for this long: the computer, or the app, was asleep.
    pub hole_ms: i64,
    /// Free bytes below which to warn, and below which to finish.
    pub disk_warn: u64,
    pub disk_stop: u64,
    /// The same for a recording that was started on a disk fuller than that.
    pub disk_floor: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            long_break_ms: 10 * 60_000,
            app_absent_ms: 10 * 60_000,
            zero_sound_ms: 10_000,
            zero_after_sound_ms: 60_000,
            forgotten_ms: 30 * 60_000,
            chosen_back_ms: 10_000,
            chosen_retry_ms: 60_000,
            held_retry_ms: 30_000,
            trial_sound_ms: 200,
            trial_zero_ms: 3_000,
            hold_zero_ms: 1_000,
            skip_ms: 250,
            stall_ms: 2_000,
            short_life_ms: 5_000,
            open_ms: 8_000,
            retry_ms: 3_000,
            going_on_ms: 5_000,
            hole_ms: 10_000,
            disk_warn: 400 << 20,
            disk_stop: 200 << 20,
            disk_floor: 20 << 20,
        }
    }
}

/// Free bytes below which the start screen should warn: three hours of sound
/// and what [`Limits::disk_stop`] leaves untouched.
pub const LOW_AT_START: u64 = (200 << 20) + (45 << 20);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Platform {
    Computer,
    /// No sleep question: a phone that stops the app is a break like a call.
    Phone,
}

/// What the platform and the person tell the recorder. As JSON the name is in
/// `type`: `{"type":"open-failed","number":3,"why":"needs-person"}`.
///
/// `number` is that of the [`Command::Open`] the event is about. Events about an
/// older one are late news and change nothing.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    tag = "type"
)]
pub enum Event {
    /// The microphones there are now, the system's default first.
    Devices {
        devices: Vec<Device>,
    },
    /// The microphone that was opened. Say it again when the system moves the
    /// stream to another one. `restarted`: the system had stopped the stream and
    /// it was started again, so sound may be missing in between.
    Opened {
        number: u64,
        device: Device,
        #[serde(default)]
        restarted: bool,
    },
    OpenFailed {
        number: u64,
        why: OpenError,
    },
    /// The stream ended with an error, or its microphone is gone.
    Lost {
        number: u64,
    },
    /// The system took the microphone away (a call, another app). Some systems
    /// go on with zeros meanwhile, so until [`Event::InterruptionEnded`] only
    /// real sound counts as the microphone being back, and zeros as it being
    /// gone again. The end is not always told, so now and then the microphone is
    /// asked for all the same.
    Interrupted {
        reason: Reason,
    },
    InterruptionEnded,
    /// A person wants this microphone (`null`: the system's default). The one that
    /// records goes on until that one gives real sound, and for good when it does
    /// not: see [`Pick`].
    Pick {
        device: Option<String>,
    },
    /// Resume after a pause, go on after a sleep, or a person wants the
    /// microphone tried again now.
    Resume,
    Pause,
    Finish {
        reason: FinishReason,
    },
    /// The program is about to be ended by the system, and nothing can stop it.
    /// Finishes like [`Event::Finish`], and is the only thing that makes the
    /// recorder give up on a disk that takes nothing. Also valid after `Finish`.
    SystemEnding,
    /// The answers to [`Notice::AskAfterBreak`]. `confirm_from_ms` says which
    /// question is answered: an answer to an older one does nothing.
    KeepRecording {
        confirm_from_ms: u64,
    },
    DiscardAndFinish {
        confirm_from_ms: u64,
    },
    AppLeft,
    /// The app is there again, or came to the front of a phone.
    AppCame,
    DiskFree {
        bytes: u64,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OpenError {
    /// Missing, busy, broken.
    Failed,
    /// The system does not let this app use the microphone.
    NotAllowed,
    /// The phone does it only while the app is in front.
    NeedsPerson,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    tag = "type"
)]
pub enum Command {
    /// Open this microphone (`null`: the system's default) and say what came of
    /// it under this `number`. It takes the place of every earlier `Open` that
    /// has not given sound yet.
    ///
    /// Without `keep_current` any running stream is closed first. With it the
    /// running one stays open, and **both are pushed**, each under its own
    /// number. The recorder decides which one it uses and closes the other with
    /// [`Command::Close`]. If the new one fails, the old one simply goes on.
    Open {
        number: u64,
        device: Option<String>,
        keep_current: bool,
    },
    /// Close the stream of this number, or every stream (`null`).
    Close {
        number: Option<u64>,
    },
    Notify {
        notice: Notice,
    },
    /// The recorder is done and takes nothing more. `complete`: every sample and
    /// the finished `session.json` are on disk. `false` comes only after
    /// [`Event::SystemEnding`], when the disk did not take the rest.
    Finished {
        reason: FinishReason,
        complete: bool,
    },
}

/// Something a person should know. All but `Switched` are also in
/// [`crate::recorder::Status::notices`] for as long as they are true, so a screen
/// that comes later learns them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    tag = "type"
)]
pub enum Notice {
    /// Recording went on after a long break. Keep it, or cut it off there?
    AskAfterBreak {
        confirm_from_ms: u64,
        reason: Reason,
        length_ms: u64,
    },
    /// The computer slept for long. Go on, or finish here?
    AskAfterSleep {
        length_ms: u64,
    },
    /// Recording goes on with another microphone.
    Switched {
        device: Device,
    },
    /// No microphone works. Waiting for one.
    NoMicrophone,
    MicrophoneNotAllowed,
    /// Open the app to go on.
    OpenApp,
    /// Nothing has been recorded for longer than a short break, and it is not
    /// known when it will go on. Said once in a break.
    NotRecording {
        reason: Reason,
        length_ms: u64,
    },
    /// The microphone gives nothing but zeros.
    NoSound,
    NoSpeech,
    PausedLong,
    DiskLow,
    /// The disk has not taken the sound for seconds, or has not answered at all
    /// for ten. The sound is kept in memory and tried again. Said again every
    /// minute while it lasts.
    CannotWrite,
}

/// The microphone a person picked in the place of one that gives no sound.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Pick {
    pub device: Device,
    /// It has been tried, and gives nothing either. Before that it is being tried,
    /// and once it has given sound it is simply the one that records.
    pub silent: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mode {
    Running,
    Paused,
    Asking,
    Finished(FinishReason),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mic {
    Closed,
    /// Asked for at this time.
    Opening(i64),
    Live,
    /// None works; try again at this time.
    Waiting(i64),
    /// The system has it. Ask for it all the same at this time.
    Held(i64),
    NeedsPerson,
}

/// A break that is still going on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Break {
    pub reason: Reason,
    /// Where the sound stopped, in samples and on both clocks.
    pub at: u64,
    pub since: Now,
    /// When a person last said to go on. Only what comes after that is worth a
    /// question.
    person_at: Option<i64>,
    /// When it really began, if a moment of sound lay in between.
    counts_from: Option<i64>,
    told_long: bool,
    /// Up to this long it was no break: the stamps of a stream started again are no more exact.
    least_ms: u64,
    /// When recording went on after the pause or the sleep this break is.
    went_on: Option<Now>,
    /// When the computer first fell asleep since the last sound, unless a person paused after that.
    slept_from: Option<i64>,
    /// It is a pause or a sleep that was over when the recorder died, and nobody knows since when:
    /// written down also when the recording ends in it.
    keep: bool,
}

/// A stream the system started again without missing anything still shows a millisecond or two
/// between its stamps. Below the 12 ms a ruler for missing sound can tell.
const RESTARTED_LEAST_MS: u64 = 10;

/// Nothing is missed in these: a person wanted it, or the computer was off.
pub(crate) fn is_rest(reason: &Reason) -> bool {
    matches!(reason, Reason::Pause | Reason::Sleep)
}

impl Break {
    fn began(&self) -> i64 {
        self.counts_from.unwrap_or(self.since.boot_ms)
    }

    /// How long nobody who was there has heard of it.
    fn unattended(&self, now: Now) -> i64 {
        let began = self.began();
        now.boot_ms - self.person_at.map_or(began, |p| p.max(began))
    }

    /// From its beginning, or that of the part that is still open, to `end`.
    fn length_ms(&self, end: Now) -> u64 {
        (end.boot_ms - self.since.boot_ms).max(0) as u64
    }

    /// The same for a sleep, from the first of several with nothing recorded between them.
    fn slept_ms(&self, end: Now) -> u64 {
        (end.boot_ms - self.slept_from.unwrap_or(self.since.boot_ms)).max(0) as u64
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClosedBreak {
    pub at: u64,
    pub length_ms: u64,
    pub reason: Reason,
}

/// What a machine needs to go on where another one stopped.
pub struct Saved {
    pub samples: u64,
    pub state: State,
    pub gaps: Vec<ClosedBreak>,
    /// The break it was in, if any.
    pub open: Option<(Reason, Now)>,
    /// When the last sound was recorded, reckoned back from now because only
    /// the wall clock lived through the crash, and why there is none since.
    pub last_sound: Now,
    pub why: Reason,
    /// The last moment that recorder is known to have been alive.
    pub alive: Now,
    pub confirm_from: Option<u64>,
}

/// What to do with a piece of sound.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Take {
    No,
    /// All zeros, and not yet clear whether they are sound. The next `Yes` says
    /// that they were.
    Wait,
    /// Record it without its first `skip_ms`, which another stream has brought.
    Yes {
        skip_ms: i64,
    },
}

/// Another microphone being tried beside the running one: the chosen one, or the system's default if
/// none is, or any other while nothing is heard (see [`Machine::deaf`]), or one that a person picked.
struct Trial {
    number: u64,
    asked: Option<String>,
    picked: bool,
    since: i64,
    device: Option<Device>,
    /// Milliseconds of each that it gave.
    sound: i64,
    zeros: i64,
}

/// An interruption whose end has not been told.
struct Hold {
    reason: Reason,
    since: i64,
    /// Real sound in milliseconds since it last seemed to be over, and since
    /// when there have been zeros again.
    sound: i64,
    zeros_since: Option<i64>,
    /// What the break before that sound knew.
    person_at: Option<i64>,
    told_long: bool,
}

/// Less sound than this is only a moment in an interruption, and the breaks before
/// and after it are one when it comes to asking about a long one. After more of it
/// the interruption is over, whether that was told or not.
const BLIP_MS: i64 = 10_000;

/// Compares the stamps of a running stream with the sound it brought, to find
/// sound that was lost on the way. A late stamp is made up for by the next ones,
/// lost sound never is. Slow changes are the microphone's own clock.
struct Pace {
    start: Now,
    samples: u64,
    seen: i64,
    /// How late sound is when nothing is missing, in milliseconds.
    usual: f64,
    late: Option<Late>,
}

struct Late {
    /// Where the missing sound would have been, since when, and how much of it
    /// is missing at the least.
    at: u64,
    since: i64,
    least: f64,
}

/// How long sound has to stay late before it is lost and not just late.
const SETTLE_MS: i64 = 1_000;
/// The most a microphone's clock may run apart from the computer's: 0.1%.
const DRIFT: f64 = 0.001;

pub struct Machine {
    limits: Limits,
    platform: Platform,
    chosen: Option<String>,
    mode: Mode,
    mic: Mic,
    /// Note position in samples, and the end of the last sound.
    samples: u64,
    last_sound: Option<Now>,
    open: Option<Break>,
    gaps: Vec<ClosedBreak>,
    confirm_from: Option<u64>,
    cut: Option<u64>,
    /// The last time anything ran.
    seen: Now,

    devices: Option<Vec<Device>>,
    device: Option<Device>,
    /// The microphone sound last came from, to notice a switch.
    heard_from: Option<Device>,
    /// The microphones that did not work in this round. By name: the list may change meanwhile.
    tried: Vec<Option<String>>,
    /// When the stream in use gave its first sound.
    first_sound: Option<i64>,
    /// The microphone whose last stream died young.
    died_young: Option<Option<String>>,
    /// Asked for only after the others until this time: those that keep dying young, and what did
    /// not work in their place.
    aside: Vec<(Option<String>, i64)>,
    told_no_microphone: bool,
    told_not_allowed: bool,
    told_open_app: bool,

    /// The number of the last `Open`, and of the stream in use or on its way.
    number: u64,
    current: u64,
    /// The stream before that one. Its last pieces may come late.
    previous: u64,
    /// No sound of the stream in use has been taken yet, and how many
    /// milliseconds of zeros were not (see [`Machine::knows_better`]).
    fresh: bool,
    empty_ms: i64,
    trial: Option<Trial>,
    /// When the stream in use was opened again by the system's side, if it has given no sound since.
    opened_again: Option<i64>,
    /// Every listed microphone failed once and the rest began: a chosen one the system no longer lists
    /// is asked for too from then on, until sound comes.
    rested: bool,
    hold: Option<Hold>,
    /// What the stream in use was asked for, and the microphone other than the
    /// chosen one that worked last: it comes first when it has to be reopened.
    asked: Option<String>,
    worked: Option<String>,
    /// The stream in use is the chosen microphone's.
    on_chosen: bool,
    /// The stream in use has said which microphone it is.
    named: bool,
    /// When to try the chosen one beside another, and how long to wait after.
    chosen_at: Option<i64>,
    chosen_wait: i64,
    /// While nothing is heard: those still to try beside it, one after another, the next one last.
    round: Vec<Option<String>>,
    pick: Option<Pick>,
    chosen_since: Option<i64>,
    held_since: i64,
    pace: Option<Pace>,

    app_left: Option<i64>,
    paused_at: Option<i64>,
    /// The microphones that gave real sound, and whether the one in use has.
    /// It may have no name yet.
    gave_sound: Vec<String>,
    proven: bool,
    /// Samples of the one in use since its last one that was not zero, and
    /// samples since the last speech.
    zeros: u64,
    speechless: u64,
    told_no_sound: bool,
    told_no_speech: bool,
    told_paused: bool,
    told_disk: bool,
    disk_low: bool,
    disk_stop: Option<u64>,

    commands: Vec<Command>,
    /// Counts the breaks, so the writer knows when one stream of sound ended.
    breaks: u64,
}

impl Machine {
    pub fn start(limits: Limits, platform: Platform, chosen: Option<String>, now: Now) -> Self {
        let mut m = Self::idle(limits, platform, chosen, now);
        m.open_microphone(now);
        m
    }

    /// Goes on in a folder after the recorder was gone.
    pub fn resume(
        limits: Limits,
        platform: Platform,
        chosen: Option<String>,
        saved: Saved,
        now: Now,
    ) -> Self {
        let mut m = Self::idle(limits, platform, chosen, now);
        m.samples = saved.samples;
        m.gaps = saved.gaps;
        m.confirm_from = saved.confirm_from;
        let slept = saved.why == Reason::Sleep;
        let (reason, since) = saved.open.unwrap_or((saved.why, saved.last_sound));
        m.last_sound = Some(since);
        m.begin_break(reason, now);
        m.last_sound = Some(saved.last_sound);
        let rests = matches!(saved.state, State::Paused | State::Asking);
        if let Some(open) = &mut m.open {
            open.person_at = (saved.state == State::WaitingUser).then_some(now.boot_ms);
            if is_rest(&open.reason) && !rests {
                open.went_on = Some(now);
                open.keep = true;
            }
        }
        match saved.state {
            State::Paused => {
                m.mode = Mode::Paused;
                m.paused_at = Some(now.boot_ms);
            }
            State::Asking => m.mode = Mode::Asking,
            // The recorder died in a sleep: the same question as if it had not.
            _ if platform == Platform::Computer && m.slept_long(slept, now) => {
                // What was missing before is not a part of the sleep, however little is known of it.
                if let Some(open) = m.open.as_ref().filter(|b| !is_rest(&b.reason)) {
                    let known = (saved.alive.boot_ms - open.since.boot_ms).max(1);
                    m.turn_break(Reason::Sleep, open.since.earlier(-known));
                }
                m.ask_after_sleep(now);
            }
            _ => m.open_microphone(now),
        }
        m
    }

    fn idle(limits: Limits, platform: Platform, chosen: Option<String>, now: Now) -> Self {
        let chosen_wait = limits.chosen_retry_ms;
        Self {
            limits,
            platform,
            chosen,
            mode: Mode::Running,
            mic: Mic::Closed,
            samples: 0,
            last_sound: None,
            open: None,
            gaps: Vec::new(),
            confirm_from: None,
            cut: None,
            seen: now,
            devices: None,
            device: None,
            heard_from: None,
            tried: Vec::new(),
            first_sound: None,
            died_young: None,
            aside: Vec::new(),
            told_no_microphone: false,
            told_not_allowed: false,
            told_open_app: false,
            number: 0,
            current: 0,
            previous: 0,
            fresh: true,
            empty_ms: 0,
            trial: None,
            opened_again: None,
            rested: false,
            hold: None,
            asked: None,
            worked: None,
            on_chosen: false,
            named: false,
            chosen_at: None,
            chosen_wait,
            round: Vec::new(),
            pick: None,
            chosen_since: None,
            held_since: now.boot_ms,
            pace: None,
            app_left: None,
            paused_at: None,
            gave_sound: Vec::new(),
            proven: false,
            zeros: 0,
            speechless: 0,
            told_no_sound: false,
            told_no_speech: false,
            told_paused: false,
            told_disk: false,
            disk_low: false,
            disk_stop: None,
            commands: Vec::new(),
            breaks: 0,
        }
    }

    #[must_use]
    pub fn state(&self) -> State {
        match (self.mode, self.mic) {
            (Mode::Finished(_), _) => State::Finished,
            (Mode::Paused, _) => State::Paused,
            (Mode::Asking, _) => State::Asking,
            (Mode::Running, Mic::NeedsPerson) => State::WaitingUser,
            (Mode::Running, Mic::Waiting(_) | Mic::Held(_)) => State::WaitingMicrophone,
            // Not called a recording while it only tries again and again.
            (Mode::Running, Mic::Opening(since))
                if self.told_no_microphone
                    || self.told_not_allowed
                    || self.seen.boot_ms - since > self.limits.stall_ms =>
            {
                State::WaitingMicrophone
            }
            (Mode::Running, _) => State::Recording,
        }
    }

    #[must_use]
    pub fn finished(&self) -> Option<FinishReason> {
        match self.mode {
            Mode::Finished(reason) => Some(reason),
            _ => None,
        }
    }

    /// Where the sound has to be cut after a discard.
    #[must_use]
    pub fn cut(&self) -> Option<u64> {
        self.cut
    }

    #[must_use]
    pub fn samples(&self) -> u64 {
        self.samples
    }

    #[must_use]
    pub fn gaps(&self) -> &[ClosedBreak] {
        &self.gaps
    }

    #[must_use]
    pub fn open_break(&self) -> Option<&Break> {
        // Before the first sound there is nothing to break.
        self.open.as_ref().filter(|b| b.at > 0)
    }

    #[must_use]
    pub fn confirm_from_ms(&self) -> Option<u64> {
        self.confirm_from.map(|s| s / PER_MS)
    }

    #[must_use]
    pub fn device(&self) -> Option<&Device> {
        self.device.as_ref()
    }

    #[must_use]
    pub fn no_sound(&self) -> bool {
        self.told_no_sound
    }

    /// The microphone to come back to: a person chose it. `None` is the system's default.
    #[must_use]
    pub fn chosen(&self) -> Option<&str> {
        self.chosen.as_deref()
    }

    /// While nothing is heard: the microphones a person may pick in the place of this one.
    #[must_use]
    pub fn others(&self) -> Vec<Device> {
        if !self.told_no_sound || self.mode != Mode::Running {
            return Vec::new();
        }
        let [_, own] = self.in_use();
        let others = (self.devices.iter().flatten()).filter(|d| Some(&d.id) != self.id(&own));
        others.cloned().collect()
    }

    #[must_use]
    pub fn pick(&self) -> Option<&Pick> {
        self.pick.as_ref()
    }

    /// Everything that is worth telling and still true.
    #[must_use]
    pub fn standing(&self) -> Vec<Notice> {
        let mut list = Vec::new();
        let length = |b: &Break| b.length_ms(self.seen);
        if let Some(confirm_from_ms) = self.confirm_from_ms() {
            // Of several at one place the last one: that is where it went on.
            let gap = (self.gaps.iter().rev()).find(|g| g.at / PER_MS == confirm_from_ms);
            list.push(Notice::AskAfterBreak {
                confirm_from_ms,
                reason: gap.map_or(Reason::Microphone, |g| g.reason.clone()),
                length_ms: gap.map_or(0, |g| g.length_ms),
            });
        }
        match self.mode {
            Mode::Asking => list.push(Notice::AskAfterSleep {
                length_ms: self.open.as_ref().map_or(0, |b| b.slept_ms(self.seen)),
            }),
            Mode::Paused if self.told_paused => list.push(Notice::PausedLong),
            Mode::Running => {
                let open = self.open.as_ref().filter(|b| b.told_long);
                let facts = [
                    (self.mic == Mic::NeedsPerson, Notice::OpenApp),
                    (self.told_not_allowed, Notice::MicrophoneNotAllowed),
                    (self.told_no_microphone, Notice::NoMicrophone),
                    (self.told_no_sound, Notice::NoSound),
                    (self.told_no_speech, Notice::NoSpeech),
                ];
                list.extend(facts.into_iter().filter(|f| f.0).map(|f| f.1));
                list.extend(open.map(|b| Notice::NotRecording {
                    reason: b.reason.clone(),
                    length_ms: length(b),
                }));
            }
            _ => {}
        }
        if self.disk_low && self.finished().is_none() {
            list.push(Notice::DiskLow);
        }
        list
    }

    pub(crate) fn last_sound(&self) -> Option<Now> {
        self.last_sound
    }

    pub(crate) fn breaks(&self) -> u64 {
        self.breaks
    }

    pub fn take_commands(&mut self) -> Vec<Command> {
        std::mem::take(&mut self.commands)
    }

    pub(crate) fn notify(&mut self, notice: Notice) {
        self.commands.push(Command::Notify { notice });
    }

    // ---- sound ----------------------------------------------------------

    /// A piece of sound of the stream `number` is there, `length_ms` long and
    /// ending at `at`.
    pub fn sound(&mut self, number: u64, at: Now, length_ms: i64, all_zero: bool) -> Take {
        let start = at.earlier(length_ms);
        self.wake(start, true);
        if at.boot_ms > self.seen.boot_ms {
            self.seen = at;
        }
        if self.mode != Mode::Running {
            return Take::No;
        }
        if self.trial.as_ref().is_some_and(|t| t.number == number) {
            if !self.trial_won(length_ms, all_zero) {
                return Take::No;
            }
        } else if number != self.current {
            return self.late_sound(number, at, start, all_zero);
        }
        match self.mic {
            Mic::Live | Mic::Opening(_) => {}
            // Real sound ends a hold whose end nobody told.
            Mic::Held(_) if !all_zero && start.boot_ms >= self.held_since => self.let_go(),
            _ => return Take::No,
        }
        if all_zero {
            self.forget_old_hold();
        }
        if let Some(hold) = &mut self.hold {
            if all_zero {
                let since = *hold.zeros_since.get_or_insert(start.boot_ms);
                if at.boot_ms - since < self.limits.hold_zero_ms {
                    return Take::Wait;
                }
                self.hold_again(at, since);
                return Take::No;
            }
            hold.zeros_since = None;
            hold.sound += length_ms;
        }
        if all_zero && self.fresh && self.knows_better() {
            self.begin_break(Reason::Microphone, at);
            self.empty_ms += length_ms;
            if self.empty_ms >= self.limits.trial_zero_ms {
                self.try_next(at);
            }
            return Take::No;
        }
        // What two streams both heard is recorded once. Within one stream stamps
        // may overlap: they are late, and the sound is not.
        let mut skip_ms = 0;
        if let Some(last) = self.last_sound.filter(|_| self.fresh) {
            if at.boot_ms <= last.boot_ms {
                return Take::No;
            }
            skip_ms = (last.boot_ms - start.boot_ms).max(0);
        }
        let most = if self.fresh {
            self.end_pace();
            self.limits.skip_ms
        } else {
            self.limits.stall_ms
        };
        self.fresh = false;
        if let Some(last) = self.last_sound.filter(|_| self.open.is_none())
            && start.boot_ms - last.boot_ms > most
        {
            // The loop was too busy to see that the microphone stood still, or
            // the new stream began later than the old one ended.
            self.begin_break(Reason::Microphone, at);
        }
        self.end_break(start);
        self.mic = Mic::Live;
        self.tried.clear();
        self.opened_again = None;
        let first = *self.first_sound.get_or_insert(start.boot_ms);
        if at.boot_ms - first >= self.limits.short_life_ms {
            self.died_young = None;
            let used = self.in_use();
            self.aside.retain(|a| !used.contains(&a.0));
        }
        self.rested = false;
        self.told_no_microphone = false;
        self.told_not_allowed = false;
        self.told_open_app = false;
        self.last_sound = Some(at);
        self.hear_device();
        self.plan_chosen(at.boot_ms);
        Take::Yes { skip_ms }
    }

    /// The last pieces of a stream that was given up while they were under way.
    /// They are sound like any other, but the new stream has yet to prove itself.
    fn late_sound(&mut self, number: u64, at: Now, start: Now, all_zero: bool) -> Take {
        let waiting = matches!(self.mic, Mic::Opening(_)) && self.hold.is_none();
        // Not from before a part of the break that is written down already.
        let part = self.open.as_ref().map(|b| b.since);
        let newer = (self.last_sound.into_iter().chain(part)).all(|t| at.boot_ms >= t.boot_ms);
        if number != self.previous || !waiting || !newer || all_zero {
            return Take::No;
        }
        // What came right before the break belongs before it: the break goes on,
        // and only begins that much later (see `recorded`).
        let ends_it = (self.open.as_ref())
            .is_none_or(|b| start.boot_ms - b.since.boot_ms > self.limits.skip_ms);
        if ends_it {
            self.end_break(start);
        }
        self.last_sound = Some(at);
        Take::Yes { skip_ms: 0 }
    }

    /// Sound of the microphone tried beside the running one. `true` when it has
    /// proved itself and is the stream in use from this piece on.
    fn trial_won(&mut self, length_ms: i64, all_zero: bool) -> bool {
        let Some(trial) = &mut self.trial else {
            return false;
        };
        if all_zero {
            trial.zeros += length_ms;
            let (zeros, picked) = (trial.zeros, trial.picked);
            if zeros >= self.patience_ms(picked) {
                self.give_up_trial();
            }
            return false;
        }
        trial.sound += length_ms;
        if trial.sound < self.limits.trial_sound_ms || self.mic != Mic::Live {
            return false;
        }
        let Some(trial) = self.trial.take() else {
            return false;
        };
        if trial.picked {
            self.pick = None;
            self.choose(trial.asked.clone());
        }
        self.commands.push(Command::Close {
            number: Some(self.current),
        });
        self.previous = 0;
        self.current = trial.number;
        self.first_sound = None;
        self.opened_again = None;
        self.fresh = true;
        self.on_chosen = trial.asked == self.chosen;
        self.chosen_at = None;
        self.worked = None;
        self.named = trial.device.is_some();
        let asked = trial.asked.as_ref().map(|id| self.describe(id));
        self.device = trial.device.or(asked);
        self.asked = trial.asked;
        true
    }

    /// How long one that is tried may give nothing but zeros. Whoever picked it has to have the time
    /// to say something.
    fn patience_ms(&self, picked: bool) -> i64 {
        if picked {
            self.limits.zero_sound_ms as i64
        } else {
            self.limits.trial_zero_ms
        }
    }

    /// The running stream goes on, and the next try is already planned.
    fn give_up_trial(&mut self) {
        if let Some(trial) = self.end_trial() {
            self.commands.push(Command::Close {
                number: Some(trial.number),
            });
        }
    }

    /// The one that was tried gave nothing.
    fn end_trial(&mut self) -> Option<Trial> {
        let trial = self.trial.take()?;
        if let Some(pick) = self.pick.as_mut().filter(|_| trial.picked) {
            pick.silent = true;
        }
        Some(trial)
    }

    /// The system seems to have given the microphone back.
    fn let_go(&mut self) {
        if let Some(hold) = &mut self.hold {
            hold.sound = 0;
            hold.zeros_since = None;
            if let Some(open) = &self.open {
                hold.person_at = open.person_at;
                hold.told_long = open.told_long;
            }
        }
    }

    /// After so much sound it was given back, though nobody has said so. From then on zeros are
    /// silence, and a stream that ends is like any other.
    fn forget_old_hold(&mut self) {
        self.hold.take_if(|h| h.sound >= BLIP_MS);
    }

    /// It has not: since `zeros_since` there is nothing again.
    fn hold_again(&mut self, now: Now, zeros_since: i64) {
        let Some(mut hold) = self.hold.take() else {
            return;
        };
        self.begin_break(hold.reason.clone(), now);
        if let Some(open) = &mut self.open {
            open.counts_from = Some(hold.since);
            open.person_at = hold.person_at;
            open.told_long = hold.told_long;
        }
        hold.zeros_since = None;
        self.hold = Some(hold);
        self.held_since = zeros_since;
        self.mic = Mic::Held(now.boot_ms + self.limits.held_retry_ms);
    }

    /// The piece [`Machine::sound`] let through is written: the note is this
    /// long now.
    pub fn recorded(&mut self, at: Now, samples: u64, all_zero: bool, speech: bool) {
        let more = samples.saturating_sub(self.samples);
        self.keep_pace(at, samples);
        self.samples = samples;
        if let Some(open) = &mut self.open {
            open.at = samples;
            open.since = at;
        }
        if all_zero {
            self.zeros += more;
            let patience_ms = if self.proven {
                self.limits.zero_after_sound_ms
            } else {
                self.limits.zero_sound_ms
            };
            if self.zeros > patience_ms * PER_MS && !self.told_no_sound {
                self.told_no_sound = true;
                self.notify(Notice::NoSound);
                // There is nothing to lose by trying the others now, and then every minute.
                self.round.clear();
                if self.deaf() {
                    self.chosen_at.get_or_insert(at.boot_ms);
                }
                if let Some(t) = &mut self.chosen_at {
                    *t = at.boot_ms.min(*t);
                    self.chosen_wait = self.limits.chosen_retry_ms;
                }
            }
        } else {
            self.is_heard();
            self.proven = true;
            if let Some(heard) = &self.heard_from
                && !self.gave_sound.contains(&heard.id)
            {
                self.gave_sound.push(heard.id.clone());
            }
        }
        if speech {
            self.speechless = 0;
            self.told_no_speech = false;
        } else {
            self.speechless += more;
            if self.speechless >= self.limits.forgotten_ms * PER_MS && !self.told_no_speech {
                self.told_no_speech = true;
                self.notify(Notice::NoSpeech);
            }
        }
    }

    /// The silence is over, and with it what was tried against it.
    fn is_heard(&mut self) {
        self.zeros = 0;
        self.told_no_sound = false;
        self.pick.take_if(|p| p.silent);
    }

    /// Finds sound that went missing while the stream ran on.
    fn keep_pace(&mut self, at: Now, samples: u64) {
        let before = self.samples;
        let pace = self.pace.get_or_insert(Pace {
            start: at,
            samples,
            seen: at.boot_ms,
            usual: 0.0,
            late: None,
        });
        let brought = samples.saturating_sub(pace.samples) as f64 / PER_MS as f64;
        let behind = (at.boot_ms - pace.start.boot_ms) as f64 - brought;
        let passed = (at.boot_ms - pace.seen).max(0) as f64;
        pace.seen = pace.seen.max(at.boot_ms);
        let settled = |l: &mut Late| at.boot_ms - l.since >= SETTLE_MS;
        let lost = pace.late.take_if(|l| settled(l));
        if let Some(lost) = &lost {
            pace.usual += lost.least;
        }
        let late = behind - pace.usual;
        if late > self.limits.skip_ms as f64 {
            let l = pace.late.get_or_insert(Late {
                at: before,
                since: at.boot_ms,
                least: late,
            });
            l.least = l.least.min(late);
        } else {
            pace.late = None;
            pace.usual += late.min(passed * DRIFT);
        }
        if let Some(lost) = lost {
            self.skipped(&lost);
        }
    }

    fn skipped(&mut self, lost: &Late) {
        self.gaps.push(ClosedBreak {
            at: lost.at,
            length_ms: lost.least.round() as u64,
            reason: Reason::Microphone,
        });
    }

    /// The stream is over, and with it the chance that late sound catches up.
    fn end_pace(&mut self) {
        if let Some(late) = self.pace.take().and_then(|p| p.late) {
            self.skipped(&late);
        }
    }

    fn hear_device(&mut self) {
        // A default microphone has no name until the platform says which it is.
        let Some(device) = self.device.clone() else {
            return;
        };
        if self.heard_from.as_ref().is_some_and(|h| h.id != device.id) {
            self.notify(Notice::Switched {
                device: device.clone(),
            });
            // The silence of the one before says nothing about this one.
            self.is_heard();
            self.proven = self.gave_sound.contains(&device.id);
        }
        self.heard_from = Some(device);
    }

    // ---- breaks ---------------------------------------------------------

    fn begin_break(&mut self, reason: Reason, now: Now) {
        if self.open.is_some() {
            return;
        }
        self.end_pace();
        self.breaks += 1;
        if self.mic == Mic::Live && !self.on_chosen {
            self.worked.clone_from(&self.asked);
        }
        let mut open = Break {
            reason,
            at: self.samples,
            since: self.last_sound.unwrap_or(now),
            person_at: None,
            counts_from: None,
            told_long: false,
            least_ms: 0,
            went_on: None,
            slept_from: None,
            keep: false,
        };
        // No sound since the last break: it is the same one. But what a person wanted and what was
        // missed stay apart.
        let same = |g: &ClosedBreak| {
            g.at == open.at
                && (g.reason == open.reason || !(is_rest(&g.reason) || is_rest(&open.reason)))
        };
        if let Some(last) = self.gaps.pop_if(|g| same(g)) {
            open.since = open.since.earlier(last.length_ms as i64);
            open.reason = last.reason;
        }
        if open.reason == Reason::Sleep {
            open.slept_from = Some(open.since.boot_ms);
        }
        self.open = Some(open);
    }

    /// Writes down a break that is over, or a part of one.
    fn write_down(&mut self, open: &Break, end: Now) {
        let length_ms = open.length_ms(end);
        // Before the first sound there is nothing to break.
        if open.at > 0 && length_ms > open.least_ms {
            self.gaps.push(ClosedBreak {
                at: open.at,
                length_ms,
                reason: open.reason.clone(),
            });
        }
    }

    /// The break goes on, but from `from` on for another reason. What was missed until then is
    /// written down as it was.
    fn turn_break(&mut self, reason: Reason, from: Now) {
        let Some(open) = self.open.take() else {
            return;
        };
        self.write_down(&open, from);
        let slept_from = match reason {
            Reason::Pause => None,
            Reason::Sleep => open.slept_from.or(Some(from.boot_ms)),
            _ => open.slept_from,
        };
        self.open = Some(Break {
            reason,
            since: from,
            slept_from,
            counts_from: Some(open.began()),
            least_ms: 0,
            went_on: None,
            keep: false,
            ..open
        });
    }

    /// The pause or the sleep is over and there is still no sound: what is missing since then is
    /// not a pause any more.
    fn miss_after_rest(&mut self, now: Now) {
        let went_on = self.open.as_ref().and_then(|b| b.went_on);
        if let Some(from) = went_on.filter(|t| now.boot_ms - t.boot_ms > self.limits.going_on_ms) {
            let held = self.hold.as_ref().map(|h| h.reason.clone());
            self.turn_break(held.unwrap_or(Reason::Microphone), from);
        }
    }

    /// Sound is back since `now`.
    fn end_break(&mut self, now: Now) {
        self.miss_after_rest(now);
        let Some(open) = self.open.take().filter(|b| b.at > 0) else {
            return;
        };
        if open.unattended(now) > self.limits.long_break_ms && self.confirm_from.is_none() {
            self.confirm_from = Some(open.at);
            self.notify(Notice::AskAfterBreak {
                confirm_from_ms: open.at / PER_MS,
                reason: open.reason.clone(),
                length_ms: open.length_ms(now),
            });
        }
        self.write_down(&open, now);
    }

    /// Notices that nothing ran for a while.
    fn wake(&mut self, now: Now, sound: bool) {
        let hole = now.boot_ms - self.seen.boot_ms;
        if now.boot_ms > self.seen.boot_ms {
            self.seen = now;
        }
        if hole <= self.limits.hole_ms || self.mode != Mode::Running {
            return;
        }
        let was_live = matches!(self.mic, Mic::Live | Mic::Opening(_));
        if self.platform == Platform::Phone {
            if was_live {
                self.begin_break(Reason::System, now);
                if !sound {
                    self.reopen(now);
                }
            }
            return;
        }
        let slept_from = now.earlier(hole);
        self.begin_break(Reason::Sleep, slept_from);
        let asks = hole > self.limits.long_break_ms || self.slept_long(false, now);
        let reason = self.open.as_ref().map(|b| b.reason.clone());
        if reason == Some(Reason::Pause) || (asks && reason != Some(Reason::Sleep)) {
            // What was missing before is not a part of the sleep.
            self.turn_break(Reason::Sleep, slept_from);
        }
        if asks {
            self.ask_after_sleep(now);
            return;
        }
        if let Some(open) = self.open.as_mut().filter(|b| b.reason == Reason::Sleep) {
            open.went_on = Some(now);
        }
        if !sound && !matches!(self.mic, Mic::Held(_)) {
            // A stream rarely survives a sleep, and does not always say so.
            self.reopen(now);
        }
    }

    /// Many short sleeps with nothing recorded between them are one long one.
    fn slept_long(&self, slept: bool, now: Now) -> bool {
        self.open.as_ref().is_some_and(|b| {
            (slept || b.slept_from.is_some()) && b.slept_ms(now) as i64 > self.limits.long_break_ms
        })
    }

    fn ask_after_sleep(&mut self, now: Now) {
        if let Some(open) = &mut self.open {
            open.reason = Reason::Sleep;
            open.went_on = None;
            open.keep = false;
        }
        self.mode = Mode::Asking;
        self.confirm_from = None;
        self.close();
        self.notify(Notice::AskAfterSleep {
            length_ms: self.open.as_ref().map_or(0, |b| b.slept_ms(now)),
        });
    }

    // ---- microphones ----------------------------------------------------

    /// What to try, best first. The chosen one is tried even when the list
    /// leaves it out: lists are late and sometimes wrong.
    fn candidates(&self) -> Vec<Option<String>> {
        let listed = self.devices.as_deref().unwrap_or(&[]);
        let others = listed
            .iter()
            .map(|d| Some(d.id.clone()))
            .filter(|id| *id != self.chosen);
        let there = self.chosen.is_none()
            || self.devices.is_none()
            || listed.iter().any(|d| Some(&d.id) == self.chosen.as_ref());
        let mut list = Vec::new();
        if there {
            list.push(self.chosen.clone());
        }
        list.extend(others);
        // One the system no longer lists is asked for only when there is no other, or after a round
        // without it ended in a rest: it would fail, and the rest would only begin then. But some
        // systems leave a microphone that is in use out of their list.
        if !there && (list.is_empty() || self.rested) {
            list.push(self.chosen.clone());
        }
        // One that worked is not left for the chosen one unseen. That is tried
        // beside it.
        if let Some(at) = list.iter().position(|d| d.is_some() && *d == self.worked) {
            list[..=at].rotate_right(1);
        }
        list
    }

    /// The best one that has not failed in this round. One that was put aside comes last.
    fn untried(&self) -> Option<Option<String>> {
        let mut list = self.candidates();
        list.retain(|d| !self.tried.contains(d));
        let aside = |d: &Option<String>| {
            (self.aside.iter()).any(|(id, until)| id == d && self.seen.boot_ms < *until)
        };
        let best = list.iter().position(|d| !aside(d)).unwrap_or(0);
        list.into_iter().nth(best)
    }

    /// The microphone in use has never given real sound, and one that has is there and may work: it
    /// was only put aside. Then zeros are no sound, but one that does not work.
    ///
    /// Not after a round in which none worked, or nothing would ever be recorded while the better
    /// one does not open. Nor for the wanted one when a try of it beside this one is planned: that
    /// costs no sound.
    fn knows_better(&self) -> bool {
        let gave = |d| self.id(d).is_some_and(|id| self.gave_sound.contains(id));
        let tries = !self.on_chosen && self.chosen_at.is_some();
        let planned = |d| tries && self.id(d) == self.id(&self.chosen);
        let better = |d| gave(d) && !planned(d) && !self.tried.contains(d);
        let [asked, own] = self.in_use();
        !self.rested && !gave(&own) && self.candidates().iter().any(|d| *d != asked && better(d))
    }

    /// The person was told that nothing is heard, and the microphone in use has never given real sound:
    /// it stands in for another one, or for one that was heard. The wanted one that is silent from the
    /// beginning may be muted on purpose, and nothing takes its place.
    fn deaf(&self) -> bool {
        self.told_no_sound && !self.proven && (!self.on_wanted() || !self.gave_sound.is_empty())
    }

    /// The default may have been asked for by its own name.
    fn on_wanted(&self) -> bool {
        self.on_chosen
            || self.chosen.is_none() && self.device.as_ref().map(|d| &d.id) == self.default_id()
    }

    /// The name of one that was asked for, also of the default.
    fn id<'a>(&'a self, asked: &'a Option<String>) -> Option<&'a String> {
        asked.as_ref().or_else(|| self.default_id())
    }

    fn default_id(&self) -> Option<&String> {
        self.devices.iter().flatten().next().map(|d| &d.id)
    }

    /// The microphone of the stream in use: as it was asked for, and by its own name.
    fn in_use(&self) -> [Option<String>; 2] {
        let named = self.device.as_ref().map(|d| d.id.clone());
        [self.asked.clone(), named.or_else(|| self.asked.clone())]
    }

    fn put_aside(&mut self, now: Now) {
        let until = now.boot_ms + self.limits.chosen_retry_ms;
        let used = self.in_use();
        self.aside.retain(|a| !used.contains(&a.0));
        self.aside.extend(used.map(|id| (id, until)));
    }

    /// The stream in use has ended by itself. The second one in a row that dies young lets the
    /// others go first. One that the system had just opened again did not die by itself.
    fn notice_early_death(&mut self, now: Now) {
        let (Some(first), Some(last)) = (self.first_sound, self.last_sound) else {
            return;
        };
        let young = last.boot_ms - first < self.limits.short_life_ms;
        if !young || self.hold.is_some() || self.opened_again.is_some() {
            return;
        }
        if self.died_young.as_ref() == Some(&self.asked) {
            self.put_aside(now);
        }
        self.died_young = Some(self.asked.clone());
    }

    /// A person wants this one. While another records it is only tried beside that one, so that
    /// nothing is lost if it does not work.
    fn person_picks(&mut self, device: Option<String>, now: Now) {
        self.give_up_trial();
        self.pick = None;
        let running = self.mode == Mode::Running;
        let [_, own] = self.in_use();
        let in_use = self.id(&device) == self.id(&own);
        if running && self.mic == Mic::Live && !in_use {
            let id = self.id(&device).cloned().unwrap_or_default();
            self.pick = Some(Pick {
                device: self.describe(&id),
                silent: false,
            });
            self.round.clear();
            self.ask_for(device, true);
            if let Some(trial) = &mut self.trial {
                trial.picked = true;
            }
            return;
        }
        self.choose(device);
        match self.mic {
            Mic::Live | Mic::Opening(_) if in_use => self.on_chosen = true,
            Mic::Opening(_) | Mic::Waiting(_) | Mic::NeedsPerson if running => self.reopen(now),
            // Paused, or the system has it: it is asked for next.
            _ => {}
        }
    }

    /// This is the microphone to come back to from now on.
    fn choose(&mut self, device: Option<String>) {
        self.aside.retain(|a| a.0 != device);
        self.chosen = device;
        self.worked = None;
        self.round.clear();
        self.chosen_at = None;
        self.chosen_since = None;
        self.chosen_wait = self.limits.chosen_retry_ms;
    }

    /// The stream in use is over, and what a person picked is still being tried: it is the one to
    /// go on with.
    fn settle_pick(&mut self) {
        if let Some(trial) = self.trial.take_if(|t| t.picked) {
            self.pick = None;
            self.choose(trial.asked);
        }
    }

    fn open_microphone(&mut self, now: Now) {
        self.settle_pick();
        let device = self.untried().flatten();
        self.device = device.as_ref().map(|id| self.describe(id));
        self.on_chosen = device == self.chosen;
        self.asked.clone_from(&device);
        self.named = false;
        self.mic = Mic::Opening(now.boot_ms);
        self.opened_again = None;
        self.ask_for(device, false);
    }

    /// Asks for the wanted microphone beside the one in use. While nothing is heard also for each of
    /// the others, one after another: the next one when this one has not proved itself.
    fn try_beside(&mut self, now_ms: i64) {
        let begins = self.round.is_empty() || !self.deaf();
        if begins {
            self.round = if self.deaf() {
                self.candidates()
            } else {
                vec![self.chosen.clone()]
            };
            self.round.reverse();
            self.chosen_at = None;
        }
        // By its own name: the system may have moved the stream away from the one that was asked for.
        let [_, own] = self.in_use();
        let mut round = std::mem::take(&mut self.round);
        // Not the one in use, nor the default by its own name as well. But the default may be another
        // one by now than the one that was opened as the default.
        round.retain(|d| {
            let twice = self.chosen.is_none() && d.is_some() && d.as_ref() == self.default_id();
            !twice && self.id(d) != self.id(&own)
        });
        let next = round.pop();
        self.round = round;
        let Some(next) = next else {
            return;
        };
        if begins {
            // Not ever later while the one in use gives nothing.
            if !self.told_no_sound {
                let longest = self.limits.chosen_retry_ms * 16;
                self.chosen_wait = (self.chosen_wait * 2).min(longest);
            }
            self.chosen_at = Some(now_ms + self.chosen_wait);
        }
        self.ask_for(next, true);
    }

    fn ask_for(&mut self, device: Option<String>, keep_current: bool) {
        self.number += 1;
        self.trial = keep_current.then_some(Trial {
            number: self.number,
            asked: device.clone(),
            picked: false,
            since: self.seen.boot_ms,
            device: None,
            sound: 0,
            zeros: 0,
        });
        if !keep_current {
            self.previous = self.current;
            self.current = self.number;
            self.first_sound = None;
            self.fresh = true;
            self.empty_ms = 0;
        }
        self.commands.push(Command::Open {
            number: self.number,
            device,
            keep_current,
        });
    }

    /// Asks for a microphone the system holds. It stays held until real sound
    /// comes, because some systems open it and give zeros.
    ///
    /// One that has given nothing but zeros may go on with them after the call, and then nobody
    /// could tell that it is over. So it takes turns with the best of the others.
    fn try_held(&mut self, now: Now) {
        self.tried.clear();
        if let Some(id) = &self.worked
            && self.asked == self.worked
            && !self.gave_sound.contains(id)
        {
            self.tried.push(self.asked.clone());
            if self.untried().is_none() {
                self.tried.clear();
            }
        }
        self.open_microphone(now);
        self.mic = Mic::Held(now.boot_ms + self.limits.held_retry_ms);
    }

    /// Opens a microphone from the start of the list, or goes on asking the
    /// system for the one it holds.
    fn reopen(&mut self, now: Now) {
        if self.hold.is_some() {
            self.try_held(now);
        } else {
            self.tried.clear();
            self.open_microphone(now);
        }
    }

    /// The microphone to come back to, as this list has it: the chosen one, or the system's default.
    fn wanted<'a>(&'a self, listed: &'a [Device]) -> Option<&'a Device> {
        match &self.chosen {
            Some(id) => listed.iter().find(|d| d.id == *id),
            None => listed.first(),
        }
    }

    /// Another microphone records, or nothing is heard: when to try the chosen one, or the others.
    fn plan_chosen(&mut self, now_ms: i64) {
        let wanted = self.on_wanted();
        if wanted {
            self.worked = None;
            // One that works for a moment and dies is not tried ever faster.
            let since = *self.chosen_since.get_or_insert(now_ms);
            if now_ms - since >= self.limits.chosen_retry_ms {
                self.chosen_wait = self.limits.chosen_retry_ms;
            }
        } else {
            self.chosen_since = None;
        }
        let there = |l| self.wanted(l).is_some();
        if self.deaf() || !wanted && self.devices.as_deref().is_none_or(there) {
            self.chosen_at.get_or_insert(now_ms + self.chosen_wait);
        } else {
            self.chosen_at = None;
        }
    }

    fn describe(&self, id: &str) -> Device {
        let listed = self.devices.iter().flatten().find(|d| d.id == id);
        listed.cloned().unwrap_or_else(|| Device {
            id: id.to_owned(),
            name: String::new(),
        })
    }

    fn close(&mut self) {
        if self.mic != Mic::Closed {
            self.settle_pick();
            self.mic = Mic::Closed;
            self.trial = None;
            self.commands.push(Command::Close { number: None });
        }
    }

    /// This microphone did not work: the next one, or a rest after the last.
    fn try_next(&mut self, now: Now) {
        self.tried.push(self.asked.clone());
        self.aside.retain(|a| now.boot_ms < a.1);
        if !self.aside.is_empty() {
            self.put_aside(now);
        }
        if self.untried().is_none() {
            if self.mic != Mic::Closed {
                self.commands.push(Command::Close { number: None });
            }
            self.rest(now);
            self.rested = true;
            if !self.told_no_microphone {
                self.told_no_microphone = true;
                self.notify(Notice::NoMicrophone);
            }
        } else {
            self.open_microphone(now);
        }
    }

    /// No microphone is asked for until the next round, unless a new one appears.
    fn rest(&mut self, now: Now) {
        self.mic = Mic::Waiting(now.boot_ms + self.limits.retry_ms);
        self.tried.clear();
    }

    fn set_devices(&mut self, devices: Vec<Device>, now: Now) {
        let wanted = |l| self.wanted(l).map(|d| d.id.clone());
        let after = wanted(&devices);
        let back = (self.devices.as_deref()).is_some_and(|l| wanted(l) != after);
        let new = devices
            .iter()
            .any(|d| !self.devices.iter().flatten().any(|o| o.id == d.id));
        if after.is_none() {
            self.chosen_at = None;
        } else if back {
            self.chosen_wait = self.limits.chosen_retry_ms;
            self.chosen_at = Some(now.boot_ms + self.limits.chosen_back_ms);
        }
        self.devices = Some(devices);
        if let Some(device) = self.device.take() {
            let known = self.devices.iter().flatten().find(|d| d.id == device.id);
            self.device = Some(known.cloned().unwrap_or(device));
        }
        if new && self.mode == Mode::Running && matches!(self.mic, Mic::Waiting(_)) {
            self.open_microphone(now);
        }
    }

    // ---- events ---------------------------------------------------------

    pub fn event(&mut self, event: Event, now: Now) {
        self.poll(now);
        if self.finished().is_some() {
            return;
        }
        let running = self.mode == Mode::Running;
        match event {
            Event::Devices { devices } => self.set_devices(devices, now),
            Event::Opened {
                number,
                device,
                restarted,
            } if running => self.opened(number, device, restarted, now),
            Event::OpenFailed { number, why } if running => self.open_failed(number, why, now),
            Event::Lost { number } if running => {
                if self.trial.as_ref().is_some_and(|t| t.number == number) {
                    self.end_trial();
                } else if number == self.current {
                    match self.mic {
                        Mic::Live => self.stopped(now),
                        Mic::Opening(_) => {
                            self.begin_break(Reason::Microphone, now);
                            self.try_next(now);
                        }
                        _ => {}
                    }
                }
            }
            Event::Interrupted { reason } => {
                let held = matches!(self.mic, Mic::Held(_));
                if !(running && held && self.hold.is_some()) {
                    self.hold = Some(Hold {
                        reason: reason.clone(),
                        since: now.boot_ms,
                        sound: 0,
                        zeros_since: None,
                        person_at: None,
                        told_long: false,
                    });
                }
                if running {
                    self.begin_break(reason.clone(), now);
                    // The sound may have stopped before the system said why.
                    if let Some(open) = &mut self.open
                        && matches!(open.reason, Reason::Microphone | Reason::System)
                    {
                        open.reason = reason;
                    }
                    self.held_since = now.boot_ms;
                    self.mic = Mic::Held(now.boot_ms + self.limits.held_retry_ms);
                }
            }
            Event::InterruptionEnded => {
                self.hold = None;
                if running && matches!(self.mic, Mic::Held(_) | Mic::NeedsPerson) {
                    self.reopen(now);
                }
            }
            Event::Opened { .. } | Event::OpenFailed { .. } | Event::Lost { .. } => {}
            Event::Pick { device } => self.person_picks(device, now),
            Event::Resume => self.resumed(now),
            Event::Pause => {
                if running {
                    self.begin_break(Reason::Pause, now);
                    match &mut self.open {
                        // Paused again before there was sound.
                        Some(open) if open.reason == Reason::Pause => open.went_on = None,
                        // What was missing before stays that.
                        _ => self.turn_break(Reason::Pause, now),
                    }
                    self.mode = Mode::Paused;
                    self.paused_at = Some(now.boot_ms);
                    self.told_paused = false;
                    self.close();
                }
            }
            Event::Finish { reason } => self.finish(reason),
            Event::SystemEnding => self.finish(FinishReason::System),
            Event::KeepRecording { confirm_from_ms } => {
                if self.confirm_from_ms() == Some(confirm_from_ms) {
                    self.confirm_from = None;
                }
            }
            Event::DiscardAndFinish { confirm_from_ms } => {
                if let Some(at) = self.confirm_from
                    && at / PER_MS == confirm_from_ms
                {
                    self.gaps.retain(|g| g.at < at);
                    self.open = None;
                    self.samples = at;
                    self.cut = Some(at);
                    self.finish(FinishReason::Person);
                }
            }
            Event::AppLeft => {
                self.app_left.get_or_insert(now.boot_ms);
            }
            Event::AppCame => {
                self.app_left = None;
                if running && matches!(self.mic, Mic::Held(_) | Mic::NeedsPerson) {
                    self.resumed(now);
                }
            }
            Event::DiskFree { bytes } => self.disk(bytes),
        }
    }

    fn opened(&mut self, number: u64, device: Device, restarted: bool, now: Now) {
        if let Some(trial) = self.trial.as_mut().filter(|t| t.number == number) {
            // Its name only: whether it works, its sound will tell.
            trial.device = Some(device);
            return;
        }
        if number != self.current {
            return;
        }
        // Opened again before it gave sound (the system had stopped it): it gets the whole time anew.
        // Not the first time it says so: that only names it, and the time counts from the asking.
        if self.named || (restarted && self.mic == Mic::Live) {
            self.opened_again = Some(now.boot_ms);
        }
        // What the stream lost while it was stopped is a break like any other, from its last sound
        // to its first one again, by its own stamps.
        if restarted && self.mic == Mic::Live && self.open.is_none() {
            self.begin_break(Reason::Microphone, now);
            if let Some(open) = &mut self.open {
                open.least_ms = RESTARTED_LEAST_MS;
            }
            self.fresh = true;
        }
        if self.named && self.chosen.is_some() {
            // The system moved the stream to another microphone.
            self.on_chosen = Some(&device.id) == self.chosen.as_ref();
        }
        self.named = true;
        self.device = Some(device);
        if self.mic == Mic::Live {
            self.hear_device();
        }
    }

    fn open_failed(&mut self, number: u64, why: OpenError, now: Now) {
        if self.trial.as_ref().is_some_and(|t| t.number == number) {
            // The running one goes on, and the next try is already planned.
            self.end_trial();
            return;
        }
        if number != self.current {
            return;
        }
        self.forget_old_hold();
        if self.mic == Mic::Live && self.hold.is_some() {
            self.hold_again(now, now.boot_ms);
            return;
        }
        if let Mic::Held(_) = self.mic {
            // It is still the system's, whatever this one says.
            self.mic = Mic::Held(now.boot_ms + self.limits.held_retry_ms);
            return;
        }
        if !matches!(self.mic, Mic::Opening(_) | Mic::Live) {
            return;
        }
        self.begin_break(Reason::Microphone, now);
        match why {
            OpenError::NeedsPerson => {
                if !self.told_open_app {
                    self.told_open_app = true;
                    self.notify(Notice::OpenApp);
                }
                self.mic = Mic::NeedsPerson;
            }
            OpenError::NotAllowed => {
                if !self.told_not_allowed {
                    self.told_not_allowed = true;
                    self.notify(Notice::MicrophoneNotAllowed);
                }
                self.rest(now);
            }
            OpenError::Failed => self.try_next(now),
        }
    }

    /// The running stream gives nothing any more.
    fn stopped(&mut self, now: Now) {
        self.forget_old_hold();
        self.notice_early_death(now);
        self.hold_again(now, now.boot_ms);
        self.begin_break(Reason::Microphone, now);
        self.reopen(now);
    }

    fn resumed(&mut self, now: Now) {
        let waits = matches!(self.mic, Mic::NeedsPerson | Mic::Waiting(_) | Mic::Held(_));
        if !matches!(self.mode, Mode::Paused | Mode::Asking)
            && !(self.mode == Mode::Running && waits)
        {
            return;
        }
        if let Some(open) = &mut self.open {
            open.person_at = Some(now.boot_ms);
            open.told_long = false;
            if is_rest(&open.reason) {
                open.went_on.get_or_insert(now);
            }
        }
        self.mode = Mode::Running;
        self.paused_at = None;
        self.reopen(now);
    }

    fn disk(&mut self, bytes: u64) {
        let limits = &self.limits;
        let stop = *self.disk_stop.get_or_insert(if bytes < limits.disk_stop {
            limits.disk_floor
        } else {
            limits.disk_stop
        });
        self.disk_low = bytes < limits.disk_warn;
        if bytes < stop {
            self.finish(FinishReason::Disk);
        } else if self.disk_low && !self.told_disk {
            self.told_disk = true;
            self.notify(Notice::DiskLow);
        }
    }

    /// For a recorder that goes on after one that died: the person had asked that
    /// one to end. Nothing was missed since then.
    pub fn was_to_end(&mut self) {
        self.open.take_if(|b| b.reason == Reason::Recorder);
    }

    pub(crate) fn finish(&mut self, reason: FinishReason) {
        if self.finished().is_none() {
            self.end_pace();
            self.close();
            // What was missed at the end is written down too. Not after a pause
            // or a sleep: then the person ends it where they had left it, also
            // when they had just gone on and there was no sound yet.
            self.miss_after_rest(self.seen);
            let missed = |b: &Break| b.keep || !is_rest(&b.reason);
            if let Some(open) = self.open.take().filter(missed)
                && self.mode == Mode::Running
            {
                self.write_down(&open, self.seen);
            }
            // Whatever is unanswered is kept.
            self.confirm_from = None;
            self.breaks += 1;
            self.mode = Mode::Finished(reason);
        }
    }

    /// Looks at the clock. Call it several times a second, after handing over
    /// the sound that is ready: a long time without any call means sleep.
    pub fn poll(&mut self, now: Now) {
        self.wake(now, false);
        if self.mode == Mode::Running {
            self.miss_after_rest(now);
        }
        let now_ms = now.boot_ms;
        if self.finished().is_some() {
            return;
        }
        if self
            .app_left
            .is_some_and(|t| now_ms - t >= self.limits.app_absent_ms)
        {
            self.finish(FinishReason::AppAbsent);
            return;
        }
        if self.mode == Mode::Paused
            && !self.told_paused
            && self
                .paused_at
                .is_some_and(|t| (now_ms - t) as u64 >= self.limits.forgotten_ms)
        {
            self.told_paused = true;
            self.notify(Notice::PausedLong);
        }
        if self.mode != Mode::Running {
            return;
        }
        match self.mic {
            Mic::Live => {
                let silent = self.last_sound.map_or(0, |t| now_ms - t.boot_ms);
                let picked = self.trial.as_ref().is_some_and(|t| t.picked);
                let trial_ms = self.limits.open_ms + self.patience_ms(picked);
                if (self.trial.as_ref()).is_some_and(|t| now_ms - t.since > trial_ms) {
                    self.give_up_trial();
                }
                // An iPhone hears one microphone at a time: while it listens to the one that was
                // picked, nothing comes from the one in use.
                if silent > self.limits.stall_ms && !picked {
                    self.stopped(now);
                } else if self.trial.is_none()
                    && (self.chosen_at.is_some_and(|t| now_ms >= t)
                        || self.deaf() && !self.round.is_empty())
                {
                    self.try_beside(now_ms);
                }
            }
            Mic::Opening(since)
                // Opened again and again without sound, it still gives way: at most twice the time.
                if now_ms - (self.opened_again)
                    .map_or(since, |t| t.clamp(since, since + self.limits.open_ms))
                    > self.limits.open_ms =>
            {
                self.begin_break(Reason::Microphone, now);
                self.try_next(now);
            }
            Mic::Waiting(until) if now_ms >= until => self.open_microphone(now),
            Mic::Held(until) if now_ms >= until => self.try_held(now),
            _ => {}
        }
        let long = self.limits.long_break_ms;
        if let Some(open) = &mut self.open
            && !open.told_long
            && open.unattended(now) > long
        {
            open.told_long = true;
            let notice = Notice::NotRecording {
                reason: open.reason.clone(),
                length_ms: (now_ms - open.since.boot_ms).max(0) as u64,
            };
            self.notify(notice);
        }
    }
}
