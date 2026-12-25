//! Writing down a sound a piece at a time, by the rules of
//! `packages/speech/host/pieces.mjs`.
//!
//! Where a piece ends depends only on where it begins and on its sound, and a
//! piece is heard on its own. So whoever goes on at the end of a finished piece
//! gets the very pieces an uninterrupted run would have given.

use serde::{Deserialize, Serialize};

use crate::Trouble;
use crate::sound::{PER_MS, RATE};

/// The most a piece has. On a computer it is 90 seconds; here less is lost when a
/// phone stops, and the engine asks whether to stop more often.
pub const PIECE_MS: u64 = 30_000;
/// Seconds at the end of a piece in which a quiet place is looked for.
const LOOK: f64 = 20.0;
/// Samples judged together when looking for a quiet place: 0.3 seconds.
const HUSH: usize = RATE * 3 / 10;
/// Seconds of the pieces that are heard again when the engine ran in circles.
const AGAIN: [usize; 2] = [12, 5];
/// The same words said this many times in a row are the engine's, not a person's.
const LOOP: usize = 12;
/// The longest run of characters that counts as "the same words".
const UNIT: usize = 40;
/// Shorter than this the engine does not take.
const LEAST: usize = RATE / 10;

/// Samples from and up to.
pub type Span = (usize, usize);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Word {
    pub text: String,
    pub from: usize,
    pub to: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Said {
    pub text: String,
    pub words: Vec<Word>,
}

/// What the engine gives: the text in stretches of its own, and words that name
/// the stretch they are in. Times are milliseconds.
#[derive(Debug, Clone, Default)]
pub struct Heard {
    pub text: String,
    pub stretches: Vec<(i64, i64, String)>,
    pub words: Vec<(i64, i64, String, i32)>,
}

/// A finished piece, as it stands in `heard.json`. Times are note time.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Piece {
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
    pub words: Vec<PieceWord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PieceWord {
    pub text: String,
    pub start_ms: u64,
    pub end_ms: u64,
}

/// The engine for words, and the one that finds where somebody speaks.
pub trait Ear {
    fn transcribe(&mut self, pcm: &[f32]) -> Result<Heard, Trouble>;
    fn find_speech(&mut self, pcm: &[f32]) -> Result<Vec<Span>, Trouble>;
}

/// Where to end a piece: the middle of the quietest moment of its last seconds.
fn quiet_end(samples: &[f32], look: f64) -> usize {
    let reach = (look * RATE as f64).min(samples.len() as f64 / 3.0);
    let mut at = (samples.len() as f64 - reach).ceil() as usize;
    let (mut best, mut least) = (samples.len(), f64::INFINITY);
    while at + HUSH <= samples.len() {
        let sum = samples[at..at + HUSH]
            .iter()
            .fold(0f64, |sum, x| sum + f64::from(*x).powi(2));
        if sum < least {
            least = sum;
            best = at + HUSH / 2;
        }
        at += HUSH / 3;
    }
    best
}

/// The same set as `\s` in JavaScript.
fn is_space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

/// Finds the first run of the same few words, as the characters from and up to it,
/// and where its third time ends.
fn find_run(text: &[char], from: usize) -> Option<(usize, usize, usize)> {
    for start in from..text.len() {
        if is_space(text[start]) {
            continue;
        }
        for length in 1..=UNIT.min((text.len() - start) / LOOP) {
            let unit = &text[start..start + length];
            let (mut end, mut times, mut third) = (start + length, 1, 0);
            loop {
                let spaces = text[end..].iter().take_while(|c| is_space(**c)).count();
                if !text[end + spaces..].starts_with(unit) {
                    break;
                }
                end += spaces + length;
                times += 1;
                if times == 3 {
                    third = end;
                }
            }
            if times >= LOOP {
                return Some((start, end, third));
            }
        }
    }
    None
}

/// Whether the same few words come again and again.
fn runs_in_circles(text: &str) -> bool {
    find_run(&text.chars().collect::<Vec<_>>(), 0).is_some()
}

/// Each run of the same words cut to three of them.
fn shortened(text: &str) -> String {
    let text: Vec<char> = text.chars().collect();
    let (mut out, mut at) = (String::new(), 0);
    while let Some((_, end, third)) = find_run(&text, at) {
        out.extend(&text[at..third]);
        at = end;
    }
    out.extend(&text[at..]);
    out
}

/// Characters of languages that put no space between words.
fn is_unspaced(c: char) -> bool {
    matches!(c,
        '\u{2e80}'..='\u{2fd5}' | '\u{3000}'..='\u{30ff}' | '\u{31f0}'..='\u{31ff}'
        | '\u{32d0}'..='\u{32fe}' | '\u{3300}'..='\u{3357}' | '\u{3400}'..='\u{4dbf}'
        | '\u{4e00}'..='\u{9fff}' | '\u{f900}'..='\u{fad9}' | '\u{ff00}'..='\u{ffef}')
}

/// Texts that follow each other, as the engine joins its own.
fn joined(texts: &[String]) -> String {
    let mut out = String::new();
    for text in texts
        .iter()
        .map(|t| t.trim_matches(is_space))
        .filter(|t| !t.is_empty())
    {
        let close = out.ends_with(is_unspaced) && text.starts_with(is_unspaced);
        if !out.is_empty() && !close {
            out.push(' ');
        }
        out.push_str(text);
    }
    out
}

fn readable(text: &str) -> String {
    text.replace('\u{fffd}', "")
        .trim_matches(is_space)
        .to_owned()
}

fn sample(ms: i64) -> usize {
    usize::try_from(ms).unwrap_or(0).saturating_mul(PER_MS)
}

/// Hears a piece. The engine can fall into saying the same thing over and over,
/// which costs it everything else in that stretch of sound: then what it heard of
/// the other stretches is kept, and that one is heard again in smaller pieces. A
/// small piece that still fails gives what there is of it.
///
/// Only when not one part of the piece could be heard is it an error: then it is
/// the engine that does not work, and the note must not end up empty and done.
pub fn hear_piece(pcm: &[f32], ear: &mut dyn Ear) -> Result<Said, Trouble> {
    match hear_parts(pcm, ear, &AGAIN)? {
        (_, Some(failure)) => Err(failure),
        (said, None) => Ok(said),
    }
}

/// The second value is there when nothing of it could be heard. `Err` is only for
/// what ends the whole piece at once.
fn hear_parts(
    pcm: &[f32],
    ear: &mut dyn Ear,
    again: &[usize],
) -> Result<(Said, Option<Trouble>), Trouble> {
    if pcm.len() < LEAST {
        return Ok((Said::default(), None));
    }
    let (heard, cut, failure) = match ear.transcribe(pcm) {
        Ok(heard) => (heard, false, None),
        Err(Trouble::Cut(heard)) => (*heard, true, None),
        Err(failure @ Trouble::Engine) => (Heard::default(), true, Some(failure)),
        Err(other) => return Err(other),
    };
    let stretches = if heard.stretches.is_empty() {
        vec![(0, (pcm.len() / PER_MS) as i64, heard.text.clone())]
    } else {
        heard.stretches
    };
    let mut bad: Vec<bool> = stretches
        .iter()
        .map(|(_, _, text)| runs_in_circles(text))
        .collect();
    if cut && !bad.contains(&true) {
        // It ran out of room without a pattern we know: the stretch with the most text is the one.
        let lengths: Vec<usize> = stretches
            .iter()
            .map(|(_, _, text)| text.encode_utf16().count())
            .collect();
        let most = lengths.iter().max();
        if let Some(i) = lengths.iter().position(|n| Some(n) == most) {
            bad[i] = true;
        }
    }
    let words = heard
        .words
        .into_iter()
        .filter_map(|(from, to, text, stretch)| {
            let text = readable(&text);
            (!text.is_empty()).then(|| {
                (
                    Word {
                        text,
                        from: sample(from),
                        to: sample(to),
                    },
                    stretch,
                )
            })
        });
    let words: Vec<(Word, i32)> = words.collect();
    if !bad.contains(&true) {
        let words = words.into_iter().map(|(word, _)| word).collect();
        return Ok((
            Said {
                text: readable(&heard.text),
                words,
            },
            None,
        ));
    }

    let again = &again[again.iter().take_while(|s| **s * RATE >= pcm.len()).count()..];
    if again.is_empty() && failure.is_some() {
        return Ok((Said::default(), failure));
    }
    let (mut texts, mut out) = (Vec::new(), Vec::new());
    let mut any = failure.is_none();
    for (i, (from, to, text)) in stretches.iter().enumerate() {
        if !bad[i] {
            texts.push(readable(text));
            let own = words
                .iter()
                .filter(|(_, stretch)| usize::try_from(*stretch) == Ok(i));
            out.extend(own.map(|(word, _)| word.clone()));
            continue;
        }
        let Some((size, smaller)) = again.split_first() else {
            // The times of words said in circles mean nothing; the text has what is left of them.
            texts.push(readable(&shortened(text)));
            continue;
        };
        let start = sample(*from).min(pcm.len());
        let end = sample(*to).clamp(start, pcm.len());
        for (at, part) in small_parts(&pcm[start..end], *size) {
            let (said, failed) = hear_parts(part, ear, smaller)?;
            any |= failed.is_none();
            let by = start + at;
            texts.push(said.text);
            out.extend(said.words.into_iter().map(|w| Word {
                text: w.text,
                from: w.from + by,
                to: w.to + by,
            }));
        }
    }
    let said = Said {
        text: joined(&texts),
        words: out,
    };
    Ok((said, if any { None } else { failure }))
}

fn small_parts(pcm: &[f32], seconds: usize) -> Vec<(usize, &[f32])> {
    let (mut out, mut from) = (Vec::new(), 0);
    while from < pcm.len() {
        let part = &pcm[from..pcm.len().min(from + seconds * RATE)];
        let last = from + part.len() >= pcm.len();
        let end = if last {
            part.len()
        } else {
            quiet_end(part, seconds as f64 / 3.0)
        };
        out.push((from, &part[..end]));
        from += end;
    }
    out
}

/// The note that is written down.
pub struct Note<'a> {
    pub duration_ms: u64,
    /// Where the recording was interrupted; no piece goes across.
    pub gaps: &'a [u64],
    /// Whether only the stretches with speech are heard, or all of a piece that has any. Held to one
    /// language, the engine makes up words for a long silence. Left to itself it does not.
    pub skip_silence: bool,
}

/// Writes down the piece that begins at `at`, which lies before the end of the note.
pub fn next_piece(
    note: &Note,
    at: u64,
    read: &mut dyn FnMut(u64, u64) -> Result<Vec<f32>, Trouble>,
    ear: &mut dyn Ear,
) -> Result<Piece, Trouble> {
    let gap = note.gaps.iter().copied().filter(|gap| *gap > at).min();
    let stop = note.duration_ms.min(gap.unwrap_or(u64::MAX));
    let whole = read(at, stop.min(at + PIECE_MS))?;
    let end_ms = if at + PIECE_MS < stop {
        at + (quiet_end(&whole, LOOK) / PER_MS) as u64
    } else {
        stop
    };
    let pcm = &whole[..((end_ms - at) as usize * PER_MS).min(whole.len())];
    let mut spans = ear.find_speech(pcm)?;
    if !note.skip_silence && !spans.is_empty() {
        spans = vec![(0, pcm.len())];
    }
    let said = if spans.is_empty() {
        Said::default()
    } else {
        let heard: Vec<f32> = spans
            .iter()
            .flat_map(|(a, b)| &pcm[*a..*b])
            .copied()
            .collect();
        hear_piece(&heard, ear)?
    };
    let in_note = |sample: usize| at + ((sample + PER_MS / 2) / PER_MS) as u64;
    let words = said.words.into_iter().map(|word| {
        let (from, to) = place_in(&spans, word.from, word.to);
        PieceWord {
            text: word.text,
            start_ms: in_note(from),
            end_ms: in_note(to),
        }
    });
    Ok(Piece {
        start_ms: at,
        end_ms,
        text: said.text,
        words: words.collect(),
    })
}

/// Finds a word's place before the silence was taken out. A word lies in the span
/// it begins in; it cannot reach over the silence behind it.
fn place_in(spans: &[Span], from: usize, to: usize) -> Span {
    let mut before = 0;
    for (i, (start, end)) in spans.iter().enumerate() {
        let size = end - start;
        if from < before + size || i + 1 == spans.len() {
            let place = |x: usize| (start + x.saturating_sub(before)).min(*end);
            return (place(from), place(to).max(place(from)));
        }
        before += size;
    }
    (from, to)
}

#[cfg(test)]
mod tests;
