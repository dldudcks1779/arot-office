//! Microphones: which there are, opening them, and fetching their sound.
//!
//! Everything that asks the system for a microphone runs on a thread of its
//! own. Drivers take seconds, or never answer, and none of that may hold up the
//! loop that records.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{BufferSize, Data, ErrorKind, I24, Sample, SampleFormat, SupportedBufferSize, U24};
use ieum_voice_core::clock::Now;
use ieum_voice_core::machine::{Event, OpenError};
use ieum_voice_core::session::Device;

use crate::clock::now;
use crate::ring::{Intake, Sound, ring};

/// How often the list of microphones is read.
const LOOK_EVERY: Duration = Duration::from_secs(2);
/// How long a driver may take to open.
const OPEN_WITHIN: Duration = Duration::from_secs(8);
/// So many opens may hang before no more are started.
const MOST_HANGING: usize = 8;

/// What the threads here tell.
pub enum News {
    Opened {
        number: u64,
        device: Device,
        sound: Sound,
    },
    Failed {
        number: u64,
        why: OpenError,
    },
    Lost {
        number: u64,
    },
    /// The microphones there are now, the system's default first.
    List(Vec<Device>),
}

pub type Tell = Arc<dyn Fn(News) + Send + Sync>;

/// The streams that are open, or on their way.
pub struct Microphones {
    streams: Vec<Stream>,
    tell: Tell,
    values: Vec<f32>,
}

struct Stream {
    number: u64,
    /// Dropping it closes the stream.
    keep: Option<Sender<()>>,
    sound: Option<Sound>,
    device: Option<Device>,
    /// It has been in the list.
    listed: bool,
}

impl Microphones {
    pub fn new(tell: Tell) -> Self {
        Self {
            streams: Vec::new(),
            tell,
            values: Vec::new(),
        }
    }

    /// Opens a microphone, or the system's default, beside those that are open.
    pub fn open(&mut self, number: u64, device: Option<String>) {
        let (keep, closed) = channel();
        let tell = Arc::clone(&self.tell);
        let work = move || hold(number, device.as_deref(), &tell, &closed);
        if std::thread::Builder::new().spawn(work).is_err() {
            (self.tell)(News::Failed {
                number,
                why: OpenError::Failed,
            });
        }
        self.streams.push(Stream {
            number,
            keep: Some(keep),
            sound: None,
            device: None,
            listed: false,
        });
    }

    /// Closes one, or all. What they have brought so far can still be fetched.
    pub fn close(&mut self, number: Option<u64>) {
        for s in &mut self.streams {
            if number.is_none_or(|n| n == s.number) {
                s.keep = None;
            }
        }
    }

    /// Takes in what a thread told, and gives what the core should hear of it.
    pub fn news(&mut self, news: News) -> Vec<Event> {
        match news {
            News::Opened {
                number,
                device,
                sound,
            } => {
                let stream = self.streams.iter_mut().find(|s| s.number == number);
                if let Some(s) = stream {
                    s.sound = Some(sound);
                    s.device = Some(device.clone());
                }
                vec![Event::Opened {
                    number,
                    device,
                    restarted: false,
                }]
            }
            News::Failed { number, why } => {
                self.streams.retain(|s| s.number != number);
                vec![Event::OpenFailed { number, why }]
            }
            News::Lost { number } => vec![Event::Lost { number }],
            News::List(devices) => {
                let mut events = self.moved(&devices);
                events.push(Event::Devices { devices });
                events
            }
        }
    }

    /// On Linux the sound server carries on with another microphone when one is
    /// unplugged, and says nothing. The person is to know which one it is.
    fn moved(&mut self, devices: &[Device]) -> Vec<Event> {
        let mut gone = Vec::new();
        for s in &mut self.streams {
            let there = devices
                .iter()
                .any(|d| s.device.as_ref().is_some_and(|o| o.id == d.id));
            if cfg!(target_os = "linux") && s.listed && !there && s.keep.is_some() {
                gone.push(Event::Lost { number: s.number });
            }
            s.listed = there;
        }
        gone
    }

    /// Hands over the sound that is there, that of the older stream first. What
    /// comes in meanwhile waits for the next time, or a slow disk and a fast
    /// microphone could keep the loop here.
    pub fn fetch(&mut self, mut give: impl FnMut(u64, &[f32], u32, u16, Now)) {
        let values = &mut self.values;
        self.streams.retain_mut(|s| {
            if let Some(sound) = &mut s.sound {
                for _ in 0..sound.waiting() {
                    if let Some(p) = sound.take(values) {
                        give(s.number, values, p.rate, p.channels, p.at);
                    }
                }
            }
            s.keep.is_some() || s.sound.as_ref().is_some_and(|s| !s.is_over())
        });
    }
}

// ---- one stream -------------------------------------------------------------

static HANGING: AtomicUsize = AtomicUsize::new(0);

/// Opens a stream and keeps it until it is no longer wanted.
fn hold(number: u64, wanted: Option<&str>, tell: &Tell, closed: &Receiver<()>) {
    #[cfg(feature = "test-input")]
    if let Some(rig) = crate::test_input::rig() {
        return rig.hold(number, wanted, tell, closed);
    }
    let failed = |why| tell(News::Failed { number, why });
    if HANGING.fetch_add(1, Ordering::AcqRel) >= MOST_HANGING {
        HANGING.fetch_sub(1, Ordering::AcqRel);
        return failed(OpenError::Failed);
    }
    // Parts of cpal panic over a microphone that goes away at the wrong moment.
    let opened = catch_unwind(AssertUnwindSafe(|| open(number, wanted, tell)));
    HANGING.fetch_sub(1, Ordering::AcqRel);
    match opened {
        Ok(Ok((stream, device, sound))) => {
            tell(News::Opened {
                number,
                device,
                sound,
            });
            let _ = closed.recv();
            let _ = catch_unwind(AssertUnwindSafe(|| drop(stream)));
        }
        Ok(Err(e)) if is_refusal(&e) => failed(OpenError::NotAllowed),
        _ => failed(OpenError::Failed),
    }
}

/// The system does not let this app use the microphone.
fn is_refusal(e: &cpal::Error) -> bool {
    // Windows says it in a way cpal does not know: E_ACCESSDENIED.
    let windows = ["-2147024891", "0x80070005", "os error 5)"];
    e.kind() == ErrorKind::PermissionDenied
        || cfg!(windows)
            && e.message()
                .is_some_and(|m| windows.iter().any(|code| m.contains(code)))
}

fn open(
    number: u64,
    wanted: Option<&str>,
    tell: &Tell,
) -> Result<(cpal::Stream, Device, Sound), cpal::Error> {
    let host = cpal::default_host();
    let id = match wanted {
        Some(id) => id.parse()?,
        None => host
            .default_input_device()
            .ok_or(ErrorKind::DeviceNotAvailable)?
            .id()?,
    };
    // The default, too, by its own name: a stream that follows the system to
    // another microphone would not say which one the person is being heard by.
    let device = host
        .device_by_id(&id)
        .filter(is_microphone)
        .ok_or(ErrorKind::DeviceNotAvailable)?;
    let config = device.default_input_config()?;
    let format = config.sample_format();
    let buffers = [buffer(&config), BufferSize::Default];
    let mut error = cpal::Error::new(ErrorKind::UnsupportedConfig);
    for buffer_size in buffers {
        let mut config = config.config();
        config.buffer_size = buffer_size;
        let (mut intake, sound) = ring(config.sample_rate, config.channels);
        let tell = Arc::clone(tell);
        let mut raised = false;
        let made = device.build_input_stream_raw(
            config,
            format,
            move |data, info| {
                if !raised {
                    raised = true;
                    crate::os::raise_sound_thread();
                }
                take(data, info, config, &mut intake);
            },
            move |e| {
                #[cfg(test)]
                println!("the stream says {:?}: {e}", e.kind());
                if !is_passing(e.kind()) {
                    tell(News::Lost { number });
                }
            },
            Some(OPEN_WITHIN),
        );
        match made.and_then(|stream| stream.play().map(|()| stream)) {
            Ok(stream) => return Ok((stream, describe(&device)?, sound)),
            Err(e) => error = e,
        }
        if is_refusal(&error) {
            break;
        }
    }
    Err(error)
}

/// How much the system keeps while this program does not get to run.
fn buffer(config: &cpal::SupportedStreamConfig) -> BufferSize {
    let rate = config.sample_rate();
    let frames = if cfg!(windows) {
        // A second. The sound still comes every ten milliseconds.
        rate
    } else if cfg!(target_os = "macos") {
        4_096
    } else {
        // With none given, a second's worth comes at a time, or two.
        rate / 10
    };
    BufferSize::Fixed(match *config.buffer_size() {
        SupportedBufferSize::Range { min, max } => frames.clamp(min, max.max(min)),
        SupportedBufferSize::Unknown => frames,
    })
}

/// The stream goes on after these.
fn is_passing(kind: ErrorKind) -> bool {
    matches!(
        kind,
        ErrorKind::Xrun | ErrorKind::RealtimeDenied | ErrorKind::DeviceChanged
    )
}

/// The callback: puts a time on the sound and takes it along.
fn take(data: &Data, info: &cpal::InputCallbackInfo, config: cpal::StreamConfig, to: &mut Intake) {
    let frames = data.len() as u64 / u64::from(config.channels.max(1));
    let length_ms = (frames * 1000 / u64::from(config.sample_rate.max(1))) as i64;
    let t = info.timestamp();
    // `capture` is when its first sample was. Some systems only guess it.
    let age_ms = t.callback.saturating_duration_since(t.capture).as_millis() as i64;
    let at = now().earlier((age_ms - length_ms).clamp(0, 2_000));

    fn put<T: Sample + cpal::SizedSample>(data: &Data, at: Now, to: &mut Intake)
    where
        f32: cpal::FromSample<T>,
    {
        if let Some(x) = data.as_slice::<T>() {
            to.put(x.iter().map(|v| v.to_sample::<f32>()), at);
        }
    }
    match data.sample_format() {
        SampleFormat::F32 => put::<f32>(data, at, to),
        SampleFormat::I16 => put::<i16>(data, at, to),
        SampleFormat::I32 => put::<i32>(data, at, to),
        SampleFormat::I24 => put::<I24>(data, at, to),
        SampleFormat::F64 => put::<f64>(data, at, to),
        SampleFormat::I8 => put::<i8>(data, at, to),
        SampleFormat::U8 => put::<u8>(data, at, to),
        SampleFormat::U16 => put::<u16>(data, at, to),
        SampleFormat::U24 => put::<U24>(data, at, to),
        SampleFormat::U32 => put::<u32>(data, at, to),
        // No system offers the others for a microphone.
        _ => {}
    }
}

// ---- the list ---------------------------------------------------------------

fn describe(device: &cpal::Device) -> Result<Device, cpal::Error> {
    let name = device.description()?;
    Ok(Device {
        id: device.id()?.to_string(),
        // ALSA puts a second line behind it.
        name: name.name().lines().next().unwrap_or("").to_owned(),
    })
}

/// Linux calls more things a source of sound: what the loudspeakers play, and
/// with ALSA a dozen converters and one that gives nothing but silence.
fn is_microphone(device: &cpal::Device) -> bool {
    if !cfg!(target_os = "linux") {
        return true;
    }
    device
        .id()
        .is_ok_and(|id| is_linux_microphone(&id.to_string()))
}

fn is_linux_microphone(id: &str) -> bool {
    match id.split_once(':') {
        Some(("alsa", name)) => name == "default" || name.starts_with("plughw:"),
        _ => !id.ends_with(".monitor"),
    }
}

/// `None` when the system cannot say just now.
fn list() -> Option<Vec<Device>> {
    let host = cpal::default_host();
    let default = host.default_input_device().and_then(|d| d.id().ok());
    let mut devices: Vec<Device> = host
        .input_devices()
        .ok()?
        .filter(is_microphone)
        .filter_map(|d| describe(&d).ok())
        .collect();
    let default = default.map(|id| id.to_string());
    // `false` sorts first, and the rest keeps its order.
    devices.sort_by_key(|d| Some(&d.id) != default.as_ref());
    Some(devices)
}

/// Tells the list now and whenever it changes, for as long as the program runs.
pub fn watch(tell: Tell) {
    std::thread::spawn(move || {
        let mut last = None;
        loop {
            #[cfg(feature = "test-input")]
            if let Some(rig) = crate::test_input::rig() {
                return rig.watch(&tell);
            }
            let found = catch_unwind(list).ok().flatten();
            if let Some(devices) = found.filter(|d| last.as_ref() != Some(d)) {
                last = Some(devices.clone());
                tell(News::List(devices));
            }
            std::thread::sleep(LOOK_EVERY);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_a_refusal_from_a_failure() {
        let says = |m: &'static str| cpal::Error::with_message(ErrorKind::BackendError, m);
        assert!(is_refusal(&ErrorKind::PermissionDenied.into()));
        assert!(!is_refusal(&ErrorKind::DeviceBusy.into()));
        assert!(!is_refusal(&says("broken (os error -2004287480)")));
        if cfg!(windows) {
            assert!(is_refusal(&says(
                "Access is denied. (os error -2147024891)"
            )));
        }
    }

    /// What there is to open, and what comes of opening the system's choice.
    fn explain() {
        let host = cpal::default_host();
        println!("host {:?}", host.id());
        for d in host.input_devices().into_iter().flatten() {
            let what = match is_microphone(&d) {
                true => "a microphone",
                false => "not a microphone",
            };
            println!("{:?} {:?}: {what}", d.id(), d.default_input_config());
        }
        let default = host.default_input_device();
        println!("the system's choice: {:?}", default.map(|d| d.id()));
        match open(0, None, &(Arc::new(|_| {}) as Tell)) {
            Ok((_, device, _)) => println!("opens now: {}", device.id),
            Err(e) => println!("does not open: {:?}: {e}", e.kind()),
        }
    }

    /// Opens the real microphone for ten seconds and counts. Nothing is kept.
    #[test]
    #[ignore = "opens the microphone of this computer"]
    fn a_real_microphone_keeps_time() {
        let (give, news) = channel();
        let tell: Tell = Arc::new(move |n| drop(give.send(n)));
        let mut all = Microphones::new(Arc::clone(&tell));
        watch(tell);
        all.open(1, None);
        let start = std::time::Instant::now();
        let mut heard_ms = 0.0;
        let (mut first, mut last, mut widest) = (None, None, 0);
        while start.elapsed() < Duration::from_secs(10) {
            std::thread::sleep(Duration::from_millis(40));
            for n in news.try_iter() {
                if let News::List(list) = &n {
                    println!("{} microphones", list.len());
                }
                if let News::Failed { .. } | News::Lost { .. } = &n {
                    explain();
                    panic!("no microphone after {} ms", start.elapsed().as_millis());
                }
                all.news(n);
            }
            all.fetch(|_, values, rate, channels, at| {
                let ms = values.len() as f64 * 1000.0 / f64::from(rate) / f64::from(channels);
                heard_ms += ms;
                first.get_or_insert(at.boot_ms as f64 - ms);
                if let Some(last) = last.replace(at.boot_ms) {
                    widest = widest.max(at.boot_ms - last);
                }
            });
        }
        all.close(None);
        let passed = last.unwrap() as f64 - first.unwrap();
        let late = now().boot_ms - last.unwrap();
        println!("heard {heard_ms:.0} ms in {passed:.0} ms, widest {widest} ms, late {late} ms");
        assert!(heard_ms > 8_000.0 && (passed - heard_ms).abs() < 150.0);
        assert!((0..500).contains(&late) && widest < 500);
    }

    #[test]
    fn the_loudspeakers_are_no_microphone() {
        assert!(is_linux_microphone("pulseaudio:alsa_input.usb-Blue_Yeti"));
        assert!(!is_linux_microphone("pulseaudio:alsa_output.pci.monitor"));
        assert!(is_linux_microphone("alsa:default"));
        assert!(is_linux_microphone("alsa:plughw:CARD=0,DEV=0"));
        assert!(!is_linux_microphone("alsa:null"));
    }
}
