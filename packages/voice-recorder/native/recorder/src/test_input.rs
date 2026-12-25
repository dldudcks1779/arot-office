//! A sound file in place of the microphone, for tests only.
//!
//! It is a room in which that sound plays on and on, whether somebody listens
//! or not: sound that was missed is missing, as with a real microphone. Its
//! clock can run faster than the real one, and everything here follows it.
//! Commands on the channel unplug microphones, put the computer to sleep and
//! fill the disk.
//!
//! `IEUM_VOICE_TEST_INPUT` holds `{"sound":"…","origin":…,"speed":…}`: a file of
//! bare 48 kHz s16 in one channel, which starts over at its end, the wall clock
//! when it began to play, and how fast time passes. With `slowStartMs` the app
//! takes that long to start, as behind a virus scanner. Without the variable this
//! program does nothing at all: a test must never open a real microphone.

use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::Duration;

use ieum_voice_core::clock::Now;
use ieum_voice_core::machine::OpenError;
use ieum_voice_core::session::Device;
use serde::Deserialize;

use crate::clock::wall_ms;
use crate::microphone::{News, Tell};
use crate::os::boot_ms;
use crate::ring::ring;

const RATE: u32 = 48_000;
const PER_MS: i64 = 48;
const TICK: Duration = Duration::from_millis(5);

/// `{"type":"test","change":"unplug","microphone":"test-1"}`
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    tag = "change"
)]
pub enum Change {
    Unplug {
        microphone: String,
    },
    Plug {
        microphone: String,
    },
    /// It stays, and gives nothing but zeros.
    Mute {
        microphone: String,
    },
    Sleep {
        ms: i64,
    },
    DiskFree {
        bytes: u64,
    },
}

/// How long a new recorder waits for its app here.
pub const PATIENCE: Duration = Duration::from_secs(5);

pub struct Rig {
    sound: Vec<i16>,
    /// The wall clock when the sound began to play.
    origin: i64,
    /// The wall clock less the one that nobody sets. The wall clock of a virtual
    /// computer jumps by seconds now and then.
    wall_ahead: i64,
    speed: f64,
    slow_start: Duration,
    room: Mutex<Room>,
}

struct Room {
    /// Each with whether it is mute.
    microphones: Vec<(Device, bool)>,
    slept_ms: i64,
    sleeps: u32,
    free: Option<u64>,
}

static RIG: OnceLock<Rig> = OnceLock::new();

pub fn rig() -> Option<&'static Rig> {
    RIG.get()
}

fn device(id: &str) -> Device {
    Device {
        id: id.to_owned(),
        name: format!("Microphone {id}"),
    }
}

#[derive(Deserialize)]
struct Input {
    sound: String,
    origin: i64,
    speed: f64,
    #[serde(default, rename = "slowStartMs")]
    slow_start_ms: u64,
}

/// `None` when there is none.
pub fn set_up() -> Option<()> {
    let input = std::env::var("IEUM_VOICE_TEST_INPUT").ok()?;
    let Input {
        sound,
        origin,
        speed,
        slow_start_ms,
    } = serde_json::from_str(&input).ok()?;
    let bytes = std::fs::read(sound).ok()?;
    let (pairs, _) = bytes.as_chunks();
    let sound: Vec<i16> = pairs.iter().map(|b| i16::from_le_bytes(*b)).collect();
    let rig = Rig {
        sound,
        origin,
        wall_ahead: wall_ms() - boot_ms(),
        speed,
        slow_start: Duration::from_millis(slow_start_ms),
        room: Mutex::new(Room {
            microphones: ["test-1", "test-2"].map(|id| (device(id), false)).into(),
            slept_ms: 0,
            sleeps: 0,
            free: None,
        }),
    };
    (!rig.sound.is_empty() && RIG.set(rig).is_ok()).then_some(())
}

impl Rig {
    fn room(&self) -> MutexGuard<'_, Room> {
        self.room.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn now(&self) -> Now {
        self.now_in(&self.room())
    }

    fn now_in(&self, room: &Room) -> Now {
        let real = boot_ms() + self.wall_ahead - self.origin;
        let t = self.origin + (real as f64 * self.speed) as i64 + room.slept_ms;
        Now {
            boot_ms: t,
            wall_ms: t,
        }
    }

    pub fn change(&self, change: Change) {
        let mut room = self.room();
        match change {
            Change::Unplug { microphone } => room.microphones.retain(|m| m.0.id != microphone),
            Change::Plug { microphone } => {
                room.microphones.retain(|m| m.0.id != microphone);
                room.microphones.push((device(&microphone), false));
            }
            Change::Mute { microphone } => {
                for m in room.microphones.iter_mut() {
                    m.1 |= m.0.id == microphone;
                }
            }
            Change::Sleep { ms } => {
                room.slept_ms += ms;
                room.sleeps += 1;
            }
            Change::DiskFree { bytes } => room.free = Some(bytes),
        }
    }

    pub fn slow_start(&self) {
        std::thread::sleep(self.slow_start);
    }

    pub fn free_bytes(&self) -> Option<u64> {
        self.room().free
    }

    pub fn watch(&self, tell: &Tell) {
        let mut last = None;
        loop {
            let there = self.room().microphones.clone();
            let list: Vec<Device> = there.into_iter().map(|m| m.0).collect();
            if last.as_ref() != Some(&list) {
                last = Some(list.clone());
                tell(News::List(list));
            }
            std::thread::sleep(TICK * 10);
        }
    }

    pub fn hold(&self, number: u64, wanted: Option<&str>, tell: &Tell, closed: &Receiver<()>) {
        let (found, mut sleeps) = {
            let room = self.room();
            let mut all = room.microphones.iter();
            let found = all.find(|m| wanted.is_none_or(|w| w == m.0.id));
            (found.map(|m| m.0.clone()), room.sleeps)
        };
        let Some(device) = found else {
            let why = OpenError::Failed;
            tell(News::Failed { number, why });
            return;
        };
        let (mut intake, sound) = ring(RATE, 1);
        tell(News::Opened {
            number,
            device: device.clone(),
            sound,
        });
        let mut at = self.now();
        while closed.recv_timeout(TICK) == Err(RecvTimeoutError::Timeout) {
            // All at once: a sleep must not come in between.
            let (now, mute, slept) = {
                let room = self.room();
                let there = room.microphones.iter().find(|m| m.0.id == device.id);
                let slept = room.sleeps != sleeps;
                sleeps = room.sleeps;
                (self.now_in(&room), there.map(|m| m.1), slept)
            };
            let Some(mute) = mute else {
                tell(News::Lost { number });
                let _ = closed.recv();
                return;
            };
            if slept {
                // Nobody heard what was played meanwhile.
                at = now;
            }
            while at.boot_ms < now.boot_ms {
                let ms = (now.boot_ms - at.boot_ms).min(100);
                let from = (at.wall_ms - self.origin) * PER_MS;
                at = at.earlier(-ms);
                let value = |i: usize| {
                    let i = (from + i as i64).rem_euclid(self.sound.len() as i64);
                    f32::from(self.sound[i as usize]) / 32_768.0
                };
                let frames = 0..(ms * PER_MS) as usize;
                intake.put(frames.map(|i| if mute { 0.0 } else { value(i) }), at);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    /// `main` goes no further than this, so no test opens a real microphone.
    #[test]
    fn without_a_sound_there_is_no_recorder() {
        assert!(std::env::var_os("IEUM_VOICE_TEST_INPUT").is_none());
        assert!(super::set_up().is_none());
    }
}
