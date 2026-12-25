//! Hours of random calls, pauses, naps, lost and half-broken microphones, and what must hold
//! whatever happens: the note accounts for every moment, and no microphone is asked for in a loop.
//!
//! `IEUM_SEEDS=20000` runs more of them, and `IEUM_SEED=17` one, with all that happened in it.

#![allow(clippy::unwrap_used, clippy::panic)]

use std::collections::BTreeMap;

use ieum_voice_core::PER_MS;
use ieum_voice_core::clock::Now;
use ieum_voice_core::machine::{Command, Event, Limits, Machine, OpenError, Platform, Take};
use ieum_voice_core::session::{Device, FinishReason, Reason, State};

const STEP: i64 = 20;
const IDS: [&str; 3] = ["usb", "in", "head"];

fn at(t: i64) -> Now {
    Now {
        boot_ms: 5_000_000 + t,
        wall_ms: 1_800_000_000_000 + t,
    }
}

fn device(i: usize) -> Device {
    Device {
        id: IDS[i].into(),
        name: IDS[i].into(),
    }
}

struct Random(u64);

impl Random {
    fn below(&mut self, n: i64) -> i64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        ((self.0 >> 11) % n as u64) as i64
    }

    fn one_in(&mut self, n: i64) -> bool {
        self.below(n) == 0
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Health {
    Good,
    /// Does not open.
    Broken,
    /// Opens and never says a word.
    Mute,
    /// Gives a moment of sound each time, and then ends, or just stands still.
    Dying,
    /// Opens and gives nothing but zeros: a virtual cable, or one that is switched off.
    Zeros,
}

struct Mic {
    there: bool,
    health: Health,
    /// Stands still until then.
    still_until: i64,
}

struct Stream {
    number: u64,
    mic: usize,
    /// When it is open, and when it ends if it does.
    ready: i64,
    ends: i64,
    told: bool,
    dead: bool,
}

/// Time without sound at one place of the note.
#[derive(Default, Debug)]
struct Hole {
    ms: i64,
    /// How much of that the person had paused it or the computer slept, and how often.
    rest: i64,
    rests: i64,
}

struct World {
    m: Machine,
    random: Random,
    /// What the person chose, and chance for the others that are tried beside one in use: what else
    /// happens does not depend on how many of those there are.
    chosen: Option<usize>,
    others: Random,
    limits: Limits,
    phone: bool,
    eventful: bool,
    t: i64,
    /// The note, in milliseconds, and how much of it is more than zeros.
    ms: i64,
    real: i64,
    /// Zeros that are sound only if more follows, and the stream they came from.
    waiting: i64,
    waits: u64,
    streams: Vec<Stream>,
    mics: Vec<Mic>,
    /// Another app has the microphone: zeros come.
    taken: bool,
    /// Not any more, but nobody has said so.
    untold: bool,
    list_due: bool,
    disturbed: i64,
    well_since: i64,
    /// Which microphones gave real sound, and since when that has been in vain (see
    /// [`World::zeros_do_not_stay`]).
    gave: [bool; 3],
    vain_since: i64,
    holes: BTreeMap<i64, Hole>,
    /// The end of the last sound, and what of the time since then was rest.
    last: Option<i64>,
    rest: (i64, i64),
    /// When the last rest began and ended. One that follows within seconds is the same one.
    rested: (i64, i64),
    /// When a microphone was asked for last, and when something new happened.
    asked: BTreeMap<Option<usize>, i64>,
    news: i64,
    log: Vec<String>,
}

impl World {
    fn new(seed: u64) -> Self {
        let phone = seed.is_multiple_of(2);
        let platform = if phone {
            Platform::Phone
        } else {
            Platform::Computer
        };
        let chosen = (!seed.is_multiple_of(3)).then(|| IDS[0].to_owned());
        let limits = Limits::default();
        let mut w = Self {
            m: Machine::start(limits.clone(), platform, chosen, at(0)),
            random: Random(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1),
            chosen: (!seed.is_multiple_of(3)).then_some(0),
            others: Random(seed.wrapping_mul(0x2545_f491_4f6c_dd1d) | 1),
            limits,
            phone,
            eventful: true,
            t: 0,
            ms: 0,
            real: 0,
            waiting: 0,
            waits: 0,
            streams: vec![],
            mics: vec![],
            taken: false,
            untold: false,
            list_due: false,
            disturbed: 0,
            well_since: 0,
            gave: [false; 3],
            vain_since: 0,
            holes: BTreeMap::new(),
            last: None,
            rest: (0, 0),
            rested: (-1_000_000, -1_000_000),
            asked: BTreeMap::new(),
            news: -1,
            log: vec![],
        };
        w.mics = (0..3)
            .map(|_| Mic {
                there: true,
                health: Health::Good,
                still_until: 0,
            })
            .collect();
        w.obey();
        w.tell_list();
        w
    }

    fn note(&mut self, what: String) {
        self.log.push(format!("{:>7} {what}", self.t));
    }

    fn event(&mut self, e: Event) {
        self.note(format!("event {e:?}"));
        self.m.event(e, at(self.t));
        self.obey();
    }

    fn tell_list(&mut self) {
        // The system's default is the built-in one.
        let there = [1, 2, 0].into_iter().filter(|i| self.mics[*i].there);
        let devices = there.map(device).collect();
        self.news = self.t;
        self.event(Event::Devices { devices });
    }

    fn obey(&mut self) {
        for c in self.m.take_commands() {
            self.note(format!("   -> {c:?}"));
            match c {
                Command::Open {
                    number,
                    device,
                    keep_current,
                } => self.open(number, device, keep_current),
                Command::Close { number } => {
                    let closed = |s: &Stream| number.is_none_or(|n| n == s.number);
                    self.streams.retain(|s| !closed(s));
                }
                _ => {}
            }
        }
    }

    fn open(&mut self, number: u64, device: Option<String>, keep_current: bool) {
        let wanted = device.map(|d| IDS.iter().position(|id| *id == d).unwrap());
        if let Some(before) = self.asked.get(&wanted) {
            assert!(
                self.t - before >= self.limits.retry_ms || self.news >= *before,
                "asked for {wanted:?} at {before} and again at {}, and nothing new in between",
                self.t
            );
        }
        // Nobody closes a stream the machine has forgotten.
        let open = self.streams.iter().filter(|s| !s.dead).count();
        assert!(!keep_current || open <= 1, "a third stream is opened");
        // One tried beside another, which has its own waits, may have to take over at once.
        if !keep_current {
            self.asked.insert(wanted, self.t);
            self.streams.clear();
        }
        let default = [1, 2, 0].into_iter().find(|i| self.mics[*i].there);
        let mic = wanted.or(default).unwrap_or(0);
        let random = if keep_current && wanted != self.chosen {
            &mut self.others
        } else {
            &mut self.random
        };
        let slow = if random.one_in(20) { 20_000 } else { 600 };
        let ready = self.t + 40 + random.below(slow);
        let ends = match self.mics[mic].health {
            Health::Dying => ready + STEP + random.below(3_000),
            _ => i64::MAX,
        };
        self.streams.push(Stream {
            number,
            mic,
            ready,
            ends,
            told: false,
            dead: false,
        });
    }

    fn step(&mut self) {
        self.t += STEP;
        self.sound();
        self.news_of_streams();
        if self.eventful {
            self.something_happens();
        }
        self.m.poll(at(self.t));
        self.obey();
        if matches!(self.m.state(), State::Paused | State::Asking) {
            self.rest.0 += STEP;
            self.rests(self.t - STEP);
        }
        self.somebody_is_heard();
        self.zeros_do_not_stay();
    }

    /// While one microphone works and nobody holds it, sound comes before long, be it zeros where no
    /// other one works. After a call whose end was not told only the best one is asked for, and this
    /// does not hold.
    fn somebody_is_heard(&mut self) {
        let rests = matches!(self.m.state(), State::Paused | State::Asking);
        let gives = |h| matches!(h, Health::Good | Health::Zeros);
        let works = |m: &Mic| m.there && gives(m.health) && m.still_until <= self.t;
        if rests || self.taken || self.untold || self.list_due || !self.mics.iter().any(works) {
            self.well_since = self.t;
        }
        let heard = self.last.unwrap_or(0).max(self.well_since);
        assert!(self.t - heard < 180_000, "nothing since {heard}");
    }

    /// One that never gave more than zeros in the place of one that was heard is not kept for long
    /// while another one works, whichever that is.
    fn zeros_do_not_stay(&mut self) {
        let works = |m: &Mic| m.there && m.health == Health::Good && m.still_until <= self.t;
        let zeros = |s: &&Stream| s.told && !s.dead && self.mics[s.mic].health == Health::Zeros;
        let in_use = self.streams.first().filter(zeros).map(|s| s.mic);
        let vain = self.m.state() == State::Recording
            && in_use.is_some_and(|i| !self.gave[i])
            && self.gave.contains(&true)
            && self.mics.iter().any(works)
            && !(self.taken || self.untold || self.list_due);
        if !vain {
            self.vain_since = self.t;
        }
        let since = self.vain_since;
        assert!(self.t - since < 180_000, "nothing but zeros since {since}");
    }

    fn rests(&mut self, since: i64) {
        if since - self.rested.1 > self.limits.going_on_ms {
            self.rested.0 = since;
        }
        self.rested.1 = self.t;
    }

    fn sound(&mut self) {
        let t = self.t;
        let gives = |s: &&Stream, mics: &[Mic]| {
            let mic = &mics[s.mic];
            let works = mic.there && mic.still_until <= t && mic.health != Health::Mute;
            s.told && !s.dead && works && t - STEP >= s.ready && t <= s.ends
        };
        let pieces: Vec<(u64, usize, bool)> = (self.streams.iter())
            .filter(|s| gives(s, &self.mics))
            .map(|s| (s.number, s.mic, self.mics[s.mic].health == Health::Zeros))
            .collect();
        for (number, mic, mute) in pieces {
            let zeros = self.taken || mute;
            match self.m.sound(number, at(t), STEP, zeros) {
                Take::No => self.waiting = 0,
                Take::Wait => {
                    self.waiting += STEP;
                    self.waits = number;
                }
                Take::Yes { skip_ms } => {
                    // Another stream's are forgotten with the break between the two.
                    let hole = self.last.map_or(0, |last| t - STEP - last);
                    if number != self.waits && hole > self.limits.skip_ms {
                        self.waiting = 0;
                    }
                    let more = std::mem::take(&mut self.waiting) + STEP - skip_ms;
                    self.hole_before(t - more);
                    self.ms += more;
                    self.real += if zeros { 0 } else { more };
                    self.gave[mic] |= !zeros;
                    self.last = Some(t);
                    self.news = t;
                    let samples = self.ms as u64 * PER_MS;
                    self.m.recorded(at(t), samples, zeros, true);
                }
            }
            self.obey();
        }
    }

    /// Sound begins at `start`: writes down for the test what was missing since the last one.
    fn hole_before(&mut self, start: i64) {
        let (rest, rests) = std::mem::take(&mut self.rest);
        if let Some(last) = self.last
            && start > last
        {
            let hole = self.holes.entry(self.ms).or_default();
            hole.ms += start - last;
            hole.rest += rest;
            hole.rests += rests;
        }
    }

    fn news_of_streams(&mut self) {
        let (t, mics) = (self.t, &self.mics);
        let mut news = vec![];
        for s in &mut self.streams {
            let mic = &mics[s.mic];
            if !s.told && t >= s.ready {
                s.told = true;
                let opens = mic.there && mic.health != Health::Broken;
                news.push(if opens {
                    Event::Opened {
                        number: s.number,
                        device: device(s.mic),
                        restarted: false,
                    }
                } else {
                    s.dead = true;
                    Event::OpenFailed {
                        number: s.number,
                        why: OpenError::Failed,
                    }
                });
            } else if s.told && !s.dead && (!mic.there || (t > s.ends && s.ends % 40 == 0)) {
                s.dead = true;
                news.push(Event::Lost { number: s.number });
            }
        }
        for e in news {
            self.event(e);
        }
    }

    fn something_happens(&mut self) {
        let i = self.random.below(3) as usize;
        // Sound lost twice in a moment is told as one, or a little beside its place.
        let calm = self.t - self.disturbed > 3_000;
        match self.random.below(8_000) {
            0..=2 => {
                self.mics[i].there = !self.mics[i].there;
                self.note(format!("{} there: {}", IDS[i], self.mics[i].there));
                // Its streams hear of it before the list says so, or after.
                if self.random.one_in(2) {
                    self.tell_list();
                } else {
                    self.list_due = true;
                }
            }
            3 if calm => {
                self.mics[i].still_until = self.t + self.random.below(5_000);
                self.disturbed = self.mics[i].still_until;
                self.note(format!("{} stands still", IDS[i]));
            }
            4 | 5 => {
                use Health::{Broken, Dying, Good, Mute, Zeros};
                self.mics[i].health =
                    [Good, Good, Good, Broken, Mute, Dying, Zeros][self.random.below(7) as usize];
                self.note(format!("{} is {:?}", IDS[i], self.mics[i].health));
            }
            6 | 7 if self.m.state() != State::Paused => {
                self.event(Event::Pause);
                if self.m.state() == State::Paused {
                    self.rest.1 += 1;
                }
            }
            8..=11 => {
                self.news = self.t;
                self.event(Event::Resume);
            }
            12 if self.phone && !self.taken => {
                self.taken = true;
                self.event(Event::Interrupted {
                    reason: Reason::Call,
                });
            }
            13..=15 if self.taken => {
                self.taken = false;
                self.untold = self.random.one_in(3);
                if !self.untold {
                    self.news = self.t;
                    self.event(Event::InterruptionEnded);
                }
            }
            16 if calm => {
                let long = if self.random.one_in(6) { 40 } else { 1 };
                let ms = self.random.below(30_000 * long);
                self.note(format!("nothing runs for {ms}"));
                self.t += ms;
                self.disturbed = self.t;
                self.well_since = self.t;
                self.news = self.t;
                self.rest.0 += ms;
                self.rest.1 += 1;
                self.rests(self.t - ms);
            }
            17 if calm => self.system_opens_again(),
            _ => {}
        }
        if self.list_due && self.random.one_in(60) {
            self.list_due = false;
            self.tell_list();
        }
    }

    /// As an iPhone does when earphones are plugged in.
    fn system_opens_again(&mut self) {
        let live = |s: &&Stream| s.told && !s.dead && self.mics[s.mic].there;
        if let Some((number, mic)) = self.streams.iter().find(live).map(|s| (s.number, s.mic)) {
            self.t += self.random.below(1_500);
            self.disturbed = self.t;
            self.event(Event::Opened {
                number,
                device: device(mic),
                restarted: true,
            });
        }
    }

    /// The note says what was missing: where, how long, and whose doing it was.
    fn check(&self) {
        let gaps = self.m.gaps();
        assert!(gaps.is_sorted_by_key(|g| g.at), "{gaps:?}");
        assert!(gaps.iter().all(|g| g.length_ms > 0));
        let mut told: BTreeMap<i64, (i64, i64)> = BTreeMap::new();
        for g in gaps {
            assert!(g.at > 0 && g.at <= self.m.samples());
            let (all, rest) = told.entry((g.at / PER_MS) as i64).or_default();
            *all += g.length_ms as i64;
            if matches!(g.reason, Reason::Pause | Reason::Sleep) {
                *rest += g.length_ms as i64;
            }
        }
        // Below a quarter of a second it may go unsaid, and is said with a later one.
        let mut unsaid = 0;
        for (place, hole) in &self.holes {
            let (all, rest) = told.remove(place).unwrap_or_default();
            if all == 0 && hole.ms <= self.limits.skip_ms {
                unsaid += hole.ms;
                continue;
            }
            assert!(
                (hole.ms..=hole.ms + unsaid).contains(&all),
                "at {place}: {hole:?} and {unsaid} before, and the note says {all}"
            );
            unsaid -= all - hole.ms;
            // The last sound may be a while ago when it begins, and it goes on for a few seconds.
            let around = self.limits.stall_ms + self.limits.going_on_ms + 100;
            assert!(
                rest <= hole.rest + hole.rests * around,
                "at {place}: {hole:?}, and the note calls {rest} a rest"
            );
        }
        assert!(told.is_empty(), "nothing is missing there: {told:?}");
    }

    /// Ends it. What is missing at its end is a hole like any other, but whoever ends it in a rest,
    /// or right after one, missed nothing since that began.
    fn finish(&mut self) {
        self.event(Event::Finish {
            reason: FinishReason::Person,
        });
        let end = self.m.samples();
        let told = (self.m.gaps().iter()).filter(|g| g.at == end);
        let told: i64 = told.map(|g| g.length_ms as i64).sum();
        let since = self.last.map_or(0, |last| self.t - last);
        if told == 0 && since <= self.limits.stall_ms {
            // It may just be late: nobody knows yet that the microphone stands still.
        } else if self.t - self.rested.1 <= self.limits.going_on_ms + STEP {
            let unsaid = since - told;
            let rest = self.t - self.rested.0 + self.limits.stall_ms + 100;
            assert!((0..=rest).contains(&unsaid), "{unsaid} of at most {rest}");
            self.hole_before(self.t - unsaid);
        } else {
            self.hole_before(self.t);
        }
        self.check();
    }
}

fn seeds() -> Vec<u64> {
    let read = |name| std::env::var(name).ok()?.parse::<u64>().ok();
    match (read("IEUM_SEED"), read("IEUM_SEEDS")) {
        (Some(one), _) => vec![one],
        (_, many) => (1..=many.unwrap_or(400)).collect(),
    }
}

#[test]
fn whatever_happens_the_note_says_what_is_missing() {
    let all = seeds();
    for &seed in &all {
        let mut w = World::new(seed);
        let done = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            for step in 0..60_000 {
                w.step();
                // It takes a second to tell sound that is lost from sound that is late.
                let settled = w.ms - w.holes.keys().last().unwrap_or(&0) > 1_500;
                if step % 500 == 0 && settled && w.m.open_break().is_none() {
                    w.check();
                }
            }
            w.finish();
        }));
        if done.is_err() || all.len() == 1 {
            println!("{}\n{:?}", w.log.join("\n"), w.m.gaps());
        }
        assert!(done.is_ok(), "seed {seed}");
    }
}

#[test]
fn a_dying_microphone_costs_little_while_another_one_works() {
    for (dying, least) in [(&[0][..], 0.98), (&[0, 1], 0.95)] {
        // The usb one is chosen.
        let mut w = World::new(1);
        w.eventful = false;
        for i in dying {
            w.mics[*i].health = Health::Dying;
        }
        w.streams[0].ends = w.streams[0].ready + 1_000;
        while w.t < 60 * 60_000 {
            w.step();
        }
        let share = w.ms as f64 / w.t as f64;
        assert!(share > least, "{dying:?}: {share}");
        w.finish();
    }
}

/// The one the person or the system wants breaks off now and then, twice or more in a moment. The
/// others open well and give nothing.
#[test]
fn a_hiccup_does_not_leave_the_recording_with_zeros() {
    let (mut chosen, mut default) = (0, 0);
    for seed in 1..=60 {
        let mut w = World::new(seed);
        w.eventful = false;
        // Where none was chosen it is the default.
        let wanted = if seed % 3 == 0 { 1 } else { 0 };
        *(if wanted == 0 {
            &mut chosen
        } else {
            &mut default
        }) += 1;
        for i in 0..3 {
            if i != wanted {
                w.mics[i].health = Health::Zeros;
            }
        }
        let mut well_at = 0;
        let mut ill_at = 20_000;
        while w.t < 60 * 60_000 {
            if w.t >= ill_at {
                w.mics[wanted].health = Health::Dying;
                let running = w.streams.iter_mut().filter(|s| s.mic == wanted);
                running.for_each(|s| s.ends = w.t);
                well_at = w.t + 1_000 + w.random.below(8_000);
                ill_at = w.t + 60_000 + w.random.below(600_000);
            }
            if w.t >= well_at {
                w.mics[wanted].health = Health::Good;
            }
            w.step();
        }
        let share = w.real as f64 / w.t as f64;
        assert!(share > 0.95, "seed {seed}: {share}\n{}", w.log.join("\n"));
        // One that failed instead of dying leaves zeros for the ten seconds until the notice, and
        // they are told. What else it does not hear is a break.
        let zeros = w.ms - w.real;
        assert!(zeros < 90_000, "seed {seed}: {zeros}\n{}", w.log.join("\n"));
        w.finish();
    }
    assert!(chosen > 10 && default > 10);
}

/// The one that was heard does not open any more, or does not answer, and nobody speaks into the
/// others yet. Then come breaks of every kind.
#[test]
fn breaks_among_zeros_do_not_take_away_the_one_that_opens() {
    for seed in 1..=60 {
        let mut w = World::new(seed);
        w.eventful = false;
        while w.t < 20_000 {
            w.step();
        }
        let heard = w.streams[0].mic;
        let ill = [Health::Broken, Health::Mute][w.random.below(2) as usize];
        for i in 0..3 {
            w.mics[i].health = if i == heard { ill } else { Health::Zeros };
        }
        // Often there is only one other.
        w.mics[(heard + 1) % 3].there = w.random.one_in(3);
        w.tell_list();
        w.streams[0].ends = w.t;
        let mut next = w.t + 40_000;
        let since = w.t;
        let mut paused = 0;
        while w.t < since + 30 * 60_000 {
            w.step();
            if w.t < next {
                continue;
            }
            next = w.t + 20_000 + w.random.below(120_000);
            match w.random.below(3) {
                0 => {
                    w.event(Event::Pause);
                    for _ in 0..50 {
                        w.step();
                    }
                    paused += 1_000;
                    w.rest.1 += 1;
                    w.event(Event::Resume);
                }
                1 => {
                    let ms = 11_000 + w.random.below(20_000);
                    w.t += ms;
                    paused += ms;
                    w.rest.0 += ms;
                    w.rest.1 += 1;
                    w.rests(w.t - ms);
                }
                _ => w.streams.iter_mut().for_each(|s| s.ends = w.t / 40 * 40),
            }
        }
        // Where another one is wanted, the one that was heard has to fail again in every break before
        // zeros count.
        let share = (w.ms - w.real) as f64 / (w.t - since - paused) as f64;
        assert!(share > 0.85, "seed {seed}: {share}\n{}", w.log.join("\n"));
        w.finish();
    }
}

/// The one that was heard does not open any more, does not answer or is gone. One of the others gives
/// only zeros, and the other one works.
#[test]
fn the_one_that_works_is_found_behind_one_that_gives_only_zeros() {
    let mut behind = 0;
    for seed in 1..=60 {
        let mut w = World::new(seed);
        w.eventful = false;
        while w.t < 20_000 {
            w.step();
        }
        let heard = w.streams[0].mic;
        let works = (heard + 1 + w.random.below(2) as usize) % 3;
        w.mics[3 - heard - works].health = Health::Zeros;
        match w.random.below(3) {
            0 => w.mics[heard].health = Health::Broken,
            1 => w.mics[heard].health = Health::Mute,
            _ => {
                w.mics[heard].there = false;
                w.tell_list();
            }
        }
        w.streams[0].ends = w.t;
        let since = w.t;
        let real = w.real;
        while w.t < since + 30 * 60_000 {
            w.step();
        }
        behind += i32::from(w.ms > w.real);
        let share = (w.real - real) as f64 / (w.t - since) as f64;
        assert!(share > 0.94, "seed {seed}: {share}\n{}", w.log.join("\n"));
        w.finish();
    }
    assert!(behind > 20, "{behind}");
}
