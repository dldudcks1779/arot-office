//! Finding voices that are one person: which pairs are played side by side, with
//! which moments, and what the result means.
//!
//! The rules and the numbers are those of `packages/speech/src/alike.ts`, which
//! says how they were found, and the hearing is that of `host/alike.mjs`. Whoever
//! changes one changes the other. Nothing is merged because of it: a person is
//! asked.

use std::cmp::Reverse;
use std::collections::{BTreeMap, HashSet};

use crate::heard::Stretch;
use crate::sound::PER_MS;

// Which pairs: two people who talk with each other are two people.
const WINDOW_MS: u64 = 30_000;
/// Somebody who speaks this long in a window is there.
const THERE_MS: u64 = 1500;
/// Both are there in at least this many windows.
const LEAST_WINDOWS: usize = 10;
/// Of the windows of the rarer one, so many may have the other one as well.
const MOST_TOGETHER: f64 = 0.15;

// Which moments: nobody else speaks, and they are spread over all of the time.
const CLEAN_MS: u64 = 2000;
/// Taken off at both ends of a stretch.
const EDGE_MS: u64 = 100;
/// A voice with less clean sound than this is not compared.
const LEAST_CLEAN_MS: u64 = 8000;
const CLIPS: usize = 4;
const CLIP_MS: u64 = 10_000;
/// A clip that lacks less than this is full.
const FULL_MS: u64 = 50;
/// Silence between two clips.
const PAUSE_MS: u64 = 500;

/// So much of what is recognised of both has to be one and the same voice.
const SAME_VOICE: f64 = 0.95;

/// From and to, in note time.
pub type Span = (u64, u64);

/// What is played of each voice, and which voices are played together, the most telling pairs first.
#[derive(Debug, PartialEq, Eq)]
pub struct Plan {
    pub pairs: Vec<(i32, i32)>,
    pub clips: BTreeMap<i32, Vec<Vec<Span>>>,
}

/// How long each voice of a short sound was heard where one of the two was played.
pub type Heard = Vec<(i32, u64)>;

/// Two voices that were heard side by side.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Comparison {
    /// The place in `Plan::pairs`.
    pub pair: usize,
    pub a: Heard,
    pub b: Heard,
}

/// `None` when no two voices could be one person.
pub fn plan(stretches: &[Stretch]) -> Option<Plan> {
    let mut in_order = stretches.to_vec();
    in_order.sort_by_key(|s| s.start_ms);
    let windows = windows_of(&in_order);
    let clips = clips_of(&in_order);
    let spoken = spoken_time(&in_order);
    let voices = by_speech(clips.keys().copied().collect(), &spoken);
    let mut pairs = Vec::new();
    for (i, a) in voices.iter().enumerate() {
        for b in &voices[i + 1..] {
            if seldom_together(&windows[a], &windows[b]) {
                pairs.push((*a, *b));
            }
        }
    }
    pairs.sort_by_key(|(a, b)| Reverse(spoken[a] + spoken[b]));
    (!pairs.is_empty()).then_some(Plan { pairs, clips })
}

/// The windows in which each voice is there.
fn windows_of(stretches: &[Stretch]) -> BTreeMap<i32, HashSet<u64>> {
    let mut there: BTreeMap<i32, HashSet<u64>> = BTreeMap::new();
    let mut times: BTreeMap<(i32, u64), u64> = BTreeMap::new();
    for s in stretches {
        let own = there.entry(s.voice).or_default();
        let mut at = s.start_ms / WINDOW_MS;
        while at * WINDOW_MS < s.end_ms {
            let from = s.start_ms.max(at * WINDOW_MS);
            let time = times.entry((s.voice, at)).or_default();
            *time += s.end_ms.min((at + 1) * WINDOW_MS) - from;
            if *time >= THERE_MS {
                own.insert(at);
            }
            at += 1;
        }
    }
    there
}

fn seldom_together(a: &HashSet<u64>, b: &HashSet<u64>) -> bool {
    let rarer = a.len().min(b.len());
    let together = a.intersection(b).count();
    rarer >= LEAST_WINDOWS && together as f64 <= rarer as f64 * MOST_TOGETHER
}

/// Takes stretches in order. Voices without enough clean sound are not in the result.
fn clips_of(stretches: &[Stretch]) -> BTreeMap<i32, Vec<Vec<Span>>> {
    let mut clean: BTreeMap<i32, Vec<Span>> = BTreeMap::new();
    let mut before = 0;
    for (i, s) in stretches.iter().enumerate() {
        let from = s.start_ms.max(before);
        let next = stretches.get(i + 1).map_or(u64::MAX, |next| next.start_ms);
        let to = s.end_ms.min(next);
        before = before.max(s.end_ms);
        if to >= from + CLEAN_MS {
            let own = clean.entry(s.voice).or_default();
            own.push((from + EDGE_MS, to - EDGE_MS));
        }
    }
    clean.retain(|_, spans| spans.iter().map(length).sum::<u64>() >= LEAST_CLEAN_MS);
    let clips = clean.into_iter().map(|(voice, spans)| {
        let count = CLIPS.min(spans.len());
        let part = |i: usize| spans.len() * i / count;
        let own = (0..count).map(|i| clip_from(&spans[part(i)..part(i + 1)]));
        (voice, own.collect())
    });
    clips.collect()
}

/// The longest stretches until the clip is full.
fn clip_from(spans: &[Span]) -> Vec<Span> {
    let mut longest = spans.to_vec();
    longest.sort_by_key(|span| Reverse(length(span)));
    let mut clip = Vec::new();
    let mut room = CLIP_MS;
    for span in longest {
        let taken = room.min(length(&span));
        clip.push((span.0, span.0 + taken));
        room -= taken;
        if room <= FULL_MS {
            break;
        }
    }
    clip
}

fn length((from, to): &Span) -> u64 {
    to - from
}

type Spoken = BTreeMap<i32, u64>;

fn spoken_time(stretches: &[Stretch]) -> Spoken {
    let mut times = Spoken::new();
    for s in stretches {
        *times.entry(s.voice).or_default() += s.end_ms - s.start_ms;
    }
    times
}

/// Whoever spoke most comes first.
fn by_speech(mut voices: Vec<i32>, spoken: &Spoken) -> Vec<i32> {
    voices.sort_by_key(|voice| (Reverse(spoken.get(voice).copied().unwrap_or(0)), *voice));
    voices
}

/// The clips of two voices by turns, and where those of each came to lie in it.
pub fn by_turns(clips: [&[Vec<f32>]; 2]) -> (Vec<f32>, [Vec<Span>; 2]) {
    let mut sound = Vec::new();
    let mut places = [Vec::new(), Vec::new()];
    let pause = PAUSE_MS as usize * PER_MS;
    for round in 0..clips[0].len().max(clips[1].len()) {
        for (own, places) in clips.iter().zip(&mut places) {
            let Some(clip) = own.get(round) else { continue };
            let at = (sound.len() / PER_MS) as u64;
            sound.extend_from_slice(clip);
            places.push((at, (sound.len() / PER_MS) as u64));
            sound.resize(sound.len() + pause, 0.0);
        }
    }
    (sound, places)
}

/// How long each voice is heard in some places.
pub fn heard_in(places: &[Span], found: &[Stretch]) -> Heard {
    let mut times = Spoken::new();
    for (from, to) in places {
        for s in found {
            let ms = s.end_ms.min(*to).saturating_sub(s.start_ms.max(*from));
            if ms > 0 {
                *times.entry(s.voice).or_default() += ms;
            }
        }
    }
    times.into_iter().collect()
}

/// How surely two voices are one: the share of what was recognised of each that
/// went to one and the same voice, the smaller of the two. Zero when they differ.
pub fn sureness(Comparison { a, b, .. }: &Comparison) -> f64 {
    let whole = |times: &Heard| times.iter().map(|(_, ms)| ms).sum::<u64>() as f64;
    let mut best = 0.0_f64;
    for (voice, ms) in a {
        if let Some((_, other)) = b.iter().find(|(one, _)| one == voice) {
            best = best.max((*ms as f64 / whole(a)).min(*other as f64 / whole(b)));
        }
    }
    if best >= SAME_VOICE { best } else { 0.0 }
}

/// Puts pairs together to groups in which every two were found to be the same.
/// Where that contradicts itself, the surest pairs are joined first and what
/// does not fit all of a group stays out of it.
pub fn groups_of(
    pairs: &[(i32, i32)],
    compared: &[Comparison],
    stretches: &[Stretch],
) -> Vec<Vec<i32>> {
    let sure = compared.iter().map(|one| (sureness(one), one.pair));
    let mut sure: Vec<(f64, usize)> = sure.filter(|(sure, _)| *sure > 0.0).collect();
    sure.sort_by(|x, y| y.0.total_cmp(&x.0).then(x.1.cmp(&y.1)));
    let same: Vec<(i32, i32)> = sure.iter().map(|(_, pair)| pairs[*pair]).collect();
    let is_same = |a: i32, b: i32| same.contains(&(a, b)) || same.contains(&(b, a));
    let mut groups: Vec<Vec<i32>> = Vec::new();
    for (a, b) in &same {
        let of = |voice: &i32| groups.iter().position(|group| group.contains(voice));
        let (one, other) = (of(a), of(b));
        if one.is_some() && one == other {
            continue;
        }
        let members = |at: Option<usize>, voice: i32| at.map_or(vec![voice], |i| groups[i].clone());
        let (mut joined, more) = (members(one, *a), members(other, *b));
        if !joined.iter().all(|x| more.iter().all(|y| is_same(*x, *y))) {
            continue;
        }
        joined.extend(more);
        groups.retain(|group| !group.iter().any(|voice| joined.contains(voice)));
        groups.push(joined);
    }
    let spoken = spoken_time(stretches);
    let groups = groups.into_iter().map(|group| by_speech(group, &spoken));
    let mut groups: Vec<Vec<i32>> = groups.collect();
    groups.sort_by_key(|group| {
        let first = group[0];
        (Reverse(spoken.get(&first).copied().unwrap_or(0)), first)
    });
    groups
}

#[cfg(test)]
mod tests;
