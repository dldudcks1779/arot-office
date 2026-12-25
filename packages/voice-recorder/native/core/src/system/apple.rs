//! AAC through AudioToolbox. It runs in the app, so whatever it answers to a
//! broken frame ends this decoder and nothing else.
//!
//! It gives the samples of a frame at once. At a damaged one it may give none and
//! not say so; everything behind that would come too early, so what comes out is
//! counted for each frame.

use std::ffi::c_void;
use std::ptr::{self, NonNull};

use crate::formats::aac::{Config, Failed, FrameDecoder, Piece};
use crate::formats::mix;

const AAC: u32 = u32::from_be_bytes(*b"aac ");
const PCM: u32 = u32::from_be_bytes(*b"lpcm");
const FLOAT_PACKED: u32 = 1 | 8;
/// `kAudioFormatProperty_FormatList`
const FORMAT_LIST: u32 = u32::from_be_bytes(*b"flst");
/// `kAudioFormatProperty_FirstPlayableFormatFromList`
const FIRST_PLAYABLE: u32 = u32::from_be_bytes(*b"fpfl");
/// `kAudioConverterDecompressionMagicCookie`
const COOKIE: u32 = u32::from_be_bytes(*b"dmgc");
/// Our own answer to the converter: more will come, but not now.
const LATER: i32 = i32::from_be_bytes(*b"late");

/// Samples asked for at once, which is more than one frame gives.
const ROOM: usize = 1 << 13;
const MAX_FORMS: usize = 16;

#[repr(C)]
struct OpaqueConverter(c_void);
type Converter = *mut OpaqueConverter;

/// `AudioStreamBasicDescription`
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Form {
    rate: f64,
    id: u32,
    flags: u32,
    bytes_per_packet: u32,
    frames_per_packet: u32,
    bytes_per_frame: u32,
    channels: u32,
    bits: u32,
    reserved: u32,
}

/// `AudioFormatInfo`
#[repr(C)]
struct FormInfo {
    form: Form,
    cookie: *const c_void,
    cookie_size: u32,
}

/// `AudioFormatListItem`
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct FormItem {
    form: Form,
    layout: u32,
}

/// `AudioStreamPacketDescription`
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Packet {
    start: i64,
    frames: u32,
    size: u32,
}

/// `AudioBufferList` with the one buffer that interleaved sound has.
#[repr(C)]
struct Buffers {
    count: u32,
    first: Buffer,
}

#[repr(C)]
struct Buffer {
    channels: u32,
    size: u32,
    data: *mut c_void,
}

// As the headers of the system lay them out.
const _: () = {
    assert!(size_of::<Form>() == 40);
    assert!(size_of::<FormItem>() == 48);
    assert!(size_of::<FormInfo>() == 56);
    assert!(size_of::<Packet>() == 16);
    assert!(size_of::<Buffers>() == 24);
    assert!(std::mem::offset_of!(Buffers, first) == 8);
};

type Feed = unsafe extern "C" fn(
    Converter,
    packets: *mut u32,
    data: *mut Buffers,
    described: *mut *mut Packet,
    asker: *mut c_void,
) -> i32;

#[cfg_attr(
    target_vendor = "apple",
    link(name = "AudioToolbox", kind = "framework")
)]
unsafe extern "C" {
    fn AudioFormatGetProperty(
        property: u32,
        asked_size: u32,
        asked: *const c_void,
        size: *mut u32,
        value: *mut c_void,
    ) -> i32;
    fn AudioConverterNew(from: *const Form, to: *const Form, made: *mut Converter) -> i32;
    fn AudioConverterDispose(converter: Converter) -> i32;
    fn AudioConverterSetProperty(
        converter: Converter,
        property: u32,
        size: u32,
        value: *const c_void,
    ) -> i32;
    fn AudioConverterFillComplexBuffer(
        converter: Converter,
        feed: Feed,
        asker: *mut c_void,
        packets: *mut u32,
        out: *mut Buffers,
        described: *mut Packet,
    ) -> i32;
}

/// What the converter is given when it asks.
struct Plate {
    frame: *const u8,
    size: u32,
    packet: Packet,
    /// A frame waits; otherwise `last` says whether there will be another one.
    full: bool,
    last: bool,
}

struct Decoder {
    converter: NonNull<OpaqueConverter>,
    rate: u32,
    channels: usize,
    /// Samples that a frame has to give, where that is known.
    per_frame: Option<usize>,
    room: Vec<f32>,
    /// No frame has come out yet. With the upper half told in the settings, the
    /// system gives less for the first one (seen on a Mac).
    fresh: bool,
}

// SAFETY: a converter may be used from any thread, by one at a time.
unsafe impl Send for Decoder {}

impl Drop for Decoder {
    fn drop(&mut self) {
        // SAFETY: it was made by `decoder` and is not used again.
        unsafe { AudioConverterDispose(self.converter.as_ptr()) };
    }
}

/// The settings wrapped as MP4 wraps them, which is what the converter wants.
fn cookie(settings: &[u8]) -> Option<Vec<u8>> {
    let n = u8::try_from(settings.len()).ok().filter(|n| *n < 90)?;
    let mut b = vec![3, n + 23, 0, 0, 0, 4, n + 15, 0x40, 0x15];
    b.extend([0; 11]);
    b.extend([5, n]);
    b.extend(settings);
    b.extend([6, 1, 2]);
    Some(b)
}

/// The kind of AAC that a frame really is: one kind says the half of its rate.
fn form_of(config: &Config, cookie: &[u8]) -> Form {
    let plain = Form {
        rate: f64::from(config.rate),
        id: AAC,
        frames_per_packet: 1024,
        channels: config.channels.max(1),
        ..Form::default()
    };
    let info = FormInfo {
        form: plain,
        cookie: cookie.as_ptr().cast(),
        cookie_size: cookie.len() as u32,
    };
    let mut items = [FormItem::default(); MAX_FORMS];
    let mut size = size_of_val(&items) as u32;
    let mut which = 0u32;
    let mut which_size = size_of::<u32>() as u32;
    // SAFETY: every pointer goes with the size of what it points to, and all of
    // it outlives the calls.
    let found = unsafe {
        AudioFormatGetProperty(
            FORMAT_LIST,
            size_of::<FormInfo>() as u32,
            (&raw const info).cast(),
            &raw mut size,
            items.as_mut_ptr().cast(),
        ) == 0
            && size > 0
            && AudioFormatGetProperty(
                FIRST_PLAYABLE,
                size,
                items.as_ptr().cast(),
                &raw mut which_size,
                (&raw mut which).cast(),
            ) == 0
    };
    let best = items.get(which as usize).filter(|_| found);
    best.map(|item| item.form)
        .filter(|f| f.rate >= 1.0 && f.channels > 0)
        .unwrap_or(plain)
}

pub fn decoder(config: &Config) -> Option<Box<dyn FrameDecoder>> {
    open(config).map(|d| Box::new(d) as Box<dyn FrameDecoder>)
}

fn open(config: &Config) -> Option<Decoder> {
    let cookie = cookie(&config.settings)?;
    let from = form_of(config, &cookie);
    let size = 4 * from.channels;
    let to = Form {
        rate: from.rate,
        id: PCM,
        flags: FLOAT_PACKED,
        bytes_per_packet: size,
        frames_per_packet: 1,
        bytes_per_frame: size,
        channels: from.channels,
        bits: 32,
        reserved: 0,
    };
    let mut made = ptr::null_mut();
    // SAFETY: both descriptions outlive the call.
    let status = unsafe { AudioConverterNew(&from, &to, &mut made) };
    let decoder = Decoder {
        converter: NonNull::new(made).filter(|_| status == 0)?,
        rate: from.rate as u32,
        channels: from.channels as usize,
        per_frame: config
            .bare_form()
            .map(|(rate, _)| 1024 * from.rate as usize / rate as usize),
        room: vec![0.0; ROOM * from.channels as usize],
        fresh: true,
    };
    // SAFETY: the converter copies the settings.
    let status = unsafe {
        AudioConverterSetProperty(made, COOKIE, cookie.len() as u32, cookie.as_ptr().cast())
    };
    (status == 0).then_some(decoder)
}

/// # Safety
/// The converter calls it with pointers that may be written to, and with the
/// [`Plate`] that [`Decoder::turn`] gave it.
unsafe extern "C" fn feed(
    _: Converter,
    packets: *mut u32,
    data: *mut Buffers,
    described: *mut *mut Packet,
    asker: *mut c_void,
) -> i32 {
    // SAFETY: the converter's promise; the plate and the frame on it live until
    // the call that led here is over.
    unsafe {
        let plate = &mut *asker.cast::<Plate>();
        if !plate.full {
            *packets = 0;
            return if plate.last { 0 } else { LATER };
        }
        plate.full = false;
        *packets = 1;
        (*data).count = 1;
        (*data).first.size = plate.size;
        (*data).first.data = plate.frame.cast_mut().cast();
        if !described.is_null() {
            *described = &raw mut plate.packet;
        }
        0
    }
}

impl Decoder {
    /// Lets the converter take the frame, if there is one, and gives what it made.
    fn turn(&mut self, frame: Option<&[u8]>, out: &mut Vec<Piece>) -> Result<(), Failed> {
        let bytes = frame.unwrap_or(&[]);
        let size = u32::try_from(bytes.len()).map_err(|_| Failed::Frame)?;
        let mut plate = Plate {
            frame: bytes.as_ptr(),
            size,
            packet: Packet {
                size,
                ..Packet::default()
            },
            full: frame.is_some(),
            last: frame.is_none(),
        };
        // A frame gives its samples at once, so a few rounds are plenty.
        for _ in 0..8 {
            let mut count = ROOM as u32;
            let mut buffers = Buffers {
                count: 1,
                first: Buffer {
                    channels: self.channels as u32,
                    size: size_of_val(&self.room[..]) as u32,
                    data: self.room.as_mut_ptr().cast(),
                },
            };
            // SAFETY: `buffers` describes `room`, which holds `count` samples of
            // every channel; the plate outlives the call.
            let status = unsafe {
                AudioConverterFillComplexBuffer(
                    self.converter.as_ptr(),
                    feed,
                    (&raw mut plate).cast(),
                    &raw mut count,
                    &raw mut buffers,
                    ptr::null_mut(),
                )
            };
            if status != 0 && status != LATER {
                return Err(Failed::Frame);
            }
            let filled = (count as usize).min(ROOM) * self.channels;
            if filled > 0 {
                let mut samples = Vec::new();
                mix(&self.room[..filled], self.channels, &mut samples);
                for v in &mut samples {
                    if !v.is_finite() {
                        *v = 0.0;
                    }
                }
                out.push(Piece {
                    rate: self.rate,
                    samples,
                });
            }
            if status == LATER || filled < self.room.len() {
                return Ok(());
            }
        }
        Err(Failed::Stuck)
    }
}

impl FrameDecoder for Decoder {
    fn put(&mut self, frame: &[u8], out: &mut Vec<Piece>) -> Result<(), Failed> {
        let before = out.len();
        self.turn(Some(frame), out)?;
        let given: usize = out[before..].iter().map(|p| p.samples.len()).sum();
        let fresh = std::mem::take(&mut self.fresh);
        if let Some(whole) = self.per_frame.filter(|whole| fresh && given < *whole) {
            // Silence in front of the first frame keeps every frame at its time.
            out.insert(
                before,
                Piece {
                    rate: self.rate,
                    samples: vec![0.0; whole - given],
                },
            );
            return Ok(());
        }
        if self.per_frame.is_some_and(|whole| given != whole) {
            // What there is of it is of no use: the frame is silent, and the next
            // decoder begins behind it.
            out.truncate(before);
            return Err(Failed::Frame);
        }
        Ok(())
    }

    fn end(&mut self, out: &mut Vec<Piece>) -> Result<(), Failed> {
        self.turn(None, out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_settings_are_wrapped_with_their_lengths() {
        let b = cookie(&[0x12, 0x10]).unwrap_or_default();
        assert_eq!((b[0], b[1] as usize), (3, b.len() - 2));
        assert_eq!((b[5], b[6] as usize), (4, b.len() - 7 - 3));
        assert_eq!(b[20..24], [5, 2, 0x12, 0x10]);
    }

    /// The frames of a bare file.
    fn frames(file: &[u8]) -> Vec<&[u8]> {
        let mut at = 0;
        let mut frames = Vec::new();
        while let Some(head) = file.get(at..at + 7) {
            let size = usize::from(head[3] & 3) << 11
                | usize::from(head[4]) << 3
                | usize::from(head[5] >> 5);
            frames.extend(file.get(at + 7..at + size));
            at += size.max(7);
        }
        frames
    }

    /// Everything that is counted depends on it: no frame keeps another one waiting.
    #[test]
    fn a_frame_gives_all_its_samples_at_once() {
        let bare = include_bytes!("../../tests/fixtures/bare.aac");
        let high = include_bytes!("../../tests/fixtures/high.aac");
        for (file, settings, rate) in [
            (&bare[..], &[0x12, 0x08][..], 44_100),
            (&high[..], &[0x13, 0x08], 24_000),
            (&high[..], &[0x2b, 0x09, 0x88, 0x00], 48_000),
        ] {
            let config = Config {
                settings: settings.to_vec(),
                rate,
                channels: 1,
                alone: false,
            };
            let made = decoder(&config);
            assert!(made.is_some(), "{settings:x?}");
            let mut made = made.into_iter();
            let Some(mut decoder) = made.next() else {
                return;
            };
            let mut given = Vec::new();
            for frame in frames(file) {
                let mut out = Vec::new();
                let went = decoder.put(frame, &mut out);
                let samples: usize = out.iter().map(|p| p.samples.len()).sum();
                given.push((went, samples, out.first().map(|p| p.rate)));
            }
            let first = given.iter().take(6);
            println!("{settings:x?}: {:?}", first.collect::<Vec<_>>());
            // What the system itself gives, before the first frame is filled up.
            use crate::formats::aac::FrameDecoder as _;
            if let Some(mut bare) = open(&config) {
                let mut raw = Vec::new();
                for frame in frames(file).into_iter().take(4) {
                    let mut out = Vec::new();
                    let went = bare.turn(Some(frame), &mut out);
                    raw.push((went, out.iter().map(|p| p.samples.len()).sum::<usize>()));
                }
                let mut out = Vec::new();
                let went = bare.end(&mut out);
                let left: usize = out.iter().map(|p| p.samples.len()).sum();
                println!("{settings:x?} from the system: {raw:?}, at the end {went:?} {left}");
            }
            let whole = if rate == 48_000 { 2_048 } else { 1_024 };
            let want = (Ok(()), whole, Some(rate));
            assert!(given.len() > 70 && given.iter().all(|g| *g == want));
        }
    }
}
