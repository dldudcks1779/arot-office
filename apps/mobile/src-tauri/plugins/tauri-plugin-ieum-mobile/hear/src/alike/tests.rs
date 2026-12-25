//! The cases of `packages/speech/tests/alike.test.ts`.

use std::ops::Range;

use super::*;

const HALF_MINUTE: u64 = 30_000;

fn stretch(voice: i32, start_ms: u64, end_ms: u64) -> Stretch {
    Stretch {
        voice,
        start_ms,
        end_ms,
    }
}

/// A voice that speaks at the same place of several half minutes.
fn during(voice: i32, windows: Range<u64>, from: u64, length: u64) -> Vec<Stretch> {
    let at = |window| window * HALF_MINUTE + from;
    windows
        .map(|w| stretch(voice, at(w), at(w) + length))
        .collect()
}

/// The pairs among the first voice and more of them.
fn pairs(more: &[Vec<Stretch>]) -> Option<Vec<(i32, i32)>> {
    let all = [during(1, 0..10, 0, 5000), more.concat()].concat();
    plan(&all).map(|plan| plan.pairs)
}

#[test]
fn voices_that_are_compared_hardly_ever_speak_in_the_same_half_minute() {
    let yes = Some(vec![(1, 2)]);
    assert_eq!(pairs(&[during(2, 10..20, 0, 4000)]), yes);
    // One of ten together, and two of ten.
    assert_eq!(pairs(&[during(2, 9..19, 6000, 4000)]), yes);
    assert_eq!(pairs(&[during(2, 8..18, 6000, 4000)]), None);
    // A word now and then does not count as being there.
    let murmur = during(2, 0..5, 6000, 1400);
    assert_eq!(pairs(&[during(2, 10..20, 0, 4000), murmur]), yes);
}

#[test]
fn voices_that_are_compared_both_speak_often_and_alone() {
    assert_eq!(pairs(&[during(2, 10..19, 0, 9000)]), None);
    assert_eq!(plan(&[]), None);
    let second = during(2, 10..20, 0, 4000);
    // The third speaks under the second nearly all the time.
    let third = during(3, 10..20, 1500, 9000);
    assert_eq!(pairs(&[second.clone(), third]), Some(vec![(3, 1)]));
    // Only three stretches of two seconds are left.
    let short = second[..3].iter().map(|s| Stretch {
        end_ms: s.start_ms + 2100,
        ..*s
    });
    assert_eq!(pairs(&[short.collect()]), None);
}

#[test]
fn those_who_speak_most_come_first() {
    let more = [during(2, 10..20, 0, 3000), during(3, 20..30, 0, 8000)];
    assert_eq!(pairs(&more), Some(vec![(3, 1), (3, 2), (1, 2)]));
}

#[test]
fn clips_are_spread_over_the_whole_time_the_longest_stretches_first() {
    // The one stretch that fills a clip comes last.
    let all = [
        during(1, 0..12, 0, 5000),
        during(2, 12..23, 0, 3000),
        vec![stretch(2, 800_000, 820_000)],
    ];
    let clips = plan(&all.concat()).unwrap().clips;
    let windows = |clip: &Vec<Span>| clip.iter().map(|s| s.0 / HALF_MINUTE).collect::<Vec<_>>();
    let in_windows: Vec<_> = clips[&1].iter().map(windows).collect();
    assert_eq!(in_windows, [[0, 1, 2], [3, 4, 5], [6, 7, 8], [9, 10, 11]]);
    assert_eq!(
        clips[&1][0],
        [(100, 4900), (30_100, 34_900), (60_100, 60_500)]
    );
    assert_eq!(clips[&2][3], [(800_100, 810_100)]);
}

#[test]
fn clips_leave_out_where_somebody_else_speaks() {
    let all = [
        during(1, 0..10, 0, 9000),
        // Begins under the end of what 1 says.
        vec![stretch(3, 5000, 11_000)],
        during(2, 10..20, 0, 9000),
    ];
    let clips = plan(&all.concat()).unwrap().clips;
    assert!(!clips[&1].concat().contains(&(100, 8900)));
    assert!(!clips.contains_key(&3));
}

#[test]
fn two_voices_are_played_by_turns() {
    let clip = |ms: usize, x: f32| vec![x; ms * PER_MS];
    let (a, b) = ([clip(30, 0.1), clip(10, 0.2)], [clip(20, 0.3)]);
    let (sound, places) = by_turns([&a, &b]);
    assert_eq!(places, [vec![(0, 30), (1050, 1060)], vec![(530, 550)]]);
    let at = |ms: usize| sound[ms * PER_MS];
    assert_eq!((at(29), at(30), at(530), at(1059)), (0.1, 0.0, 0.3, 0.2));
    assert_eq!(sound.len(), 1560 * PER_MS);
    // What is heard in a pause belongs to nobody.
    let found = [stretch(0, 10, 540), stretch(4, 545, 5000)];
    assert_eq!(heard_in(&places[0], &found), [(0, 20), (4, 10)]);
    assert_eq!(heard_in(&places[1], &found), [(0, 10), (4, 5)]);
}

fn compared(pair: usize, a: &[(i32, u64)], b: &[(i32, u64)]) -> Comparison {
    Comparison {
        pair,
        a: a.to_vec(),
        b: b.to_vec(),
    }
}
fn same(pair: usize, ms: u64) -> Comparison {
    compared(pair, &[(0, ms), (1, 1000 - ms)], &[(0, 1000)])
}
fn differ(pair: usize) -> Comparison {
    compared(pair, &[(0, 1000)], &[(1, 1000)])
}

#[test]
fn it_is_one_person_when_nearly_all_of_both_goes_to_the_same_voice() {
    assert_eq!(sureness(&same(0, 1000)), 1.0);
    // The least of one person, read back from Opus, and two people who came near it.
    assert_eq!(sureness(&same(0, 967)), 0.967);
    assert_eq!(sureness(&same(0, 949)), 0.0);
    assert_eq!(sureness(&same(0, 950)), 0.95);
    assert_eq!(sureness(&differ(0)), 0.0);
    // Nothing was recognised of one of them.
    assert_eq!(sureness(&compared(0, &[], &[(0, 1000)])), 0.0);
    assert_eq!(sureness(&compared(0, &[(0, 1000)], &[])), 0.0);
}

fn groups(list: &[Comparison]) -> Vec<Vec<i32>> {
    let stretches: Vec<Stretch> = (1..=5)
        .map(|voice| {
            let from = voice as u64 * 10_000;
            let length = if voice == 3 {
                9000
            } else {
                1000 + voice as u64
            };
            stretch(voice, from, from + length)
        })
        .collect();
    groups_of(&[(1, 2), (1, 3), (2, 3), (4, 5)], list, &stretches)
}

#[test]
fn everybody_who_is_the_same_comes_together_whoever_spoke_most_first() {
    let all = [same(0, 1000), same(1, 1000), same(2, 1000), differ(3)];
    assert_eq!(groups(&all), [[3, 2, 1]]);
    assert_eq!(groups(&[same(0, 1000), same(3, 1000)]), [[5, 4], [2, 1]]);
    assert!(groups(&[differ(0), differ(3)]).is_empty());
}

#[test]
fn the_surest_pair_stays_when_not_every_two_of_them_are_the_same() {
    assert_eq!(groups(&[same(0, 985), same(1, 995), differ(2)]), [[3, 1]]);
    // 2 and 3 were not compared before the time was up.
    assert_eq!(groups(&[same(0, 999), same(1, 990)]), [[2, 1]]);
}
