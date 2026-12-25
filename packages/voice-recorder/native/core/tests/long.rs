//! Three hours pushed through at once: no sound missing, and memory that does
//! not grow. Alone in its file because it counts every allocation.

#![allow(clippy::unwrap_used, clippy::panic)]

mod common;

use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering};

use common::*;
use ieum_voice_core::recorder::Pcm;

static HELD: AtomicUsize = AtomicUsize::new(0);
static MOST: AtomicUsize = AtomicUsize::new(0);

struct Counting;

// SAFETY: only counts, and passes every call on.
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let held = HELD.fetch_add(layout.size(), Ordering::Relaxed) + layout.size();
        MOST.fetch_max(held, Ordering::Relaxed);
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        HELD.fetch_sub(layout.size(), Ordering::Relaxed);
        unsafe { System.dealloc(ptr, layout) }
    }
}

#[global_allocator]
static MEMORY: Counting = Counting;

#[test]
fn three_hours_take_no_more_memory_than_ten_minutes() {
    const HOURS: i64 = 3;
    let dir = tempfile::tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    // A second of stereo at the rate that does not divide evenly.
    let x: Vec<f32> = (0..44_100u64)
        .flat_map(|i| [voice(i * 160 / 147); 2])
        .collect();
    let mut early = 0;
    for tenth in 1..=HOURS * 36_000 {
        r.t += 100;
        let from = (tenth as usize - 1) % 10 * 8_820;
        r.rec.push(
            r.number,
            Pcm::F32(&x[from..from + 8_820]),
            44_100,
            2,
            now(r.t),
        );
        r.poll();
        r.commands.clear();
        if tenth == 6_000 {
            early = MOST.load(Ordering::Relaxed);
        }
    }
    let late = MOST.load(Ordering::Relaxed);
    assert!(
        late <= early + (64 << 10),
        "{early} bytes after ten minutes, {late} at the end"
    );
    let s = r.finish();
    assert_eq!(s.duration_ms, HOURS as u64 * 3_600_000);
    assert_eq!(s.audio.len(), 1);
    let file = std::fs::File::open(dir.path().join(&s.audio[0].file)).unwrap();
    let length = ieum_voice_core::opus_file::measure(file).unwrap();
    assert_eq!(length.samples, HOURS as u64 * 3_600 * 48_000);
}
