use super::*;

/// Loud sound, silent in `quiet` (seconds).
fn sound(seconds: usize, quiet: &[(f64, f64)]) -> Vec<f32> {
    let rate = RATE as f64;
    (0..seconds * RATE)
        .map(|i| {
            let still = quiet
                .iter()
                .any(|(a, b)| i as f64 >= a * rate && (i as f64) < b * rate);
            if still {
                0.0
            } else {
                ((i as f64 / 5.0).sin() / 2.0) as f32
            }
        })
        .collect()
}

fn heard(text: &str, samples: usize) -> Heard {
    let words = text.split(' ').filter(|w| !w.is_empty()).enumerate();
    Heard {
        text: text.into(),
        stretches: vec![(0, (samples / PER_MS) as i64, text.into())],
        words: words
            .map(|(i, w)| (i as i64 * 100, i as i64 * 100 + 50, w.into(), 0))
            .collect(),
    }
}

type Transcribe<'a> = Box<dyn FnMut(&[f32], usize) -> Result<Heard, Trouble> + 'a>;

/// `transcribe` is also told how often it was asked before.
struct Fake<'a> {
    asked: Vec<usize>,
    speech: Option<Vec<Span>>,
    transcribe: Transcribe<'a>,
}

impl Fake<'_> {
    fn new<'a>(f: impl FnMut(&[f32], usize) -> Result<Heard, Trouble> + 'a) -> Fake<'a> {
        Fake {
            asked: vec![],
            speech: None,
            transcribe: Box::new(f),
        }
    }
    fn parts<'a>() -> Fake<'a> {
        Fake::new(|pcm, n| Ok(heard(&format!("part {}", n + 1), pcm.len())))
    }
    fn saying(text: &str) -> Fake<'_> {
        Fake::new(move |pcm, _| Ok(heard(text, pcm.len())))
    }
}

impl Ear for Fake<'_> {
    fn transcribe(&mut self, pcm: &[f32]) -> Result<Heard, Trouble> {
        self.asked.push(pcm.len());
        (self.transcribe)(pcm, self.asked.len() - 1)
    }
    fn find_speech(&mut self, pcm: &[f32]) -> Result<Vec<Span>, Trouble> {
        Ok(self.speech.clone().unwrap_or_else(|| vec![(0, pcm.len())]))
    }
}

fn run(pcm: &[f32], from_ms: u64, gaps: &[u64], skip: bool, ear: &mut Fake) -> Vec<Piece> {
    let duration_ms = (pcm.len() / PER_MS) as u64;
    let note = Note {
        duration_ms,
        gaps,
        skip_silence: skip,
    };
    let mut read = |a: u64, b: u64| Ok(pcm[a as usize * PER_MS..b as usize * PER_MS].to_vec());
    let (mut at, mut out) = (from_ms, Vec::new());
    while at < duration_ms {
        out.push(next_piece(&note, at, &mut read, ear).unwrap());
        at = out.last().unwrap().end_ms;
    }
    out
}

#[test]
fn a_piece_ends_where_it_is_quiet() {
    let at = quiet_end(&sound(30, &[(21.0, 21.5)]), LOOK) as f64 / RATE as f64;
    assert!(at > 21.0 && at < 21.5, "{at}");
}

#[test]
fn pieces_leave_no_hole_and_the_last_ends_with_the_note() {
    let pcm = sound(100, &[(25.0123, 25.4), (50.0, 50.4)]);
    let whole = run(&pcm, 0, &[], false, &mut Fake::parts());
    assert_eq!(whole[0].start_ms, 0);
    assert!(whole.windows(2).all(|two| two[0].end_ms == two[1].start_ms));
    assert_eq!(whole.last().unwrap().end_ms, 100_000);
    assert!(whole[0].end_ms > 25_000 && whole[0].end_ms < 25_400);
    assert!(whole.iter().all(|p| p.end_ms - p.start_ms <= PIECE_MS));

    // The same for whoever begins at the end of an earlier one.
    for (i, piece) in whole.iter().enumerate().take(whole.len() - 1) {
        let rest = run(&pcm, piece.end_ms, &[], false, &mut Fake::parts());
        let ends = |pieces: &[Piece]| pieces.iter().map(|p| p.end_ms).collect::<Vec<_>>();
        assert_eq!(ends(&rest), ends(&whole[i + 1..]));
    }
}

#[test]
fn no_piece_goes_across_a_break() {
    let gaps = [0, 20_000, 20_040, 45_000, 60_000];
    let pieces = run(&sound(60, &[]), 0, &gaps, false, &mut Fake::parts());
    let ends: Vec<u64> = pieces.iter().map(|p| p.end_ms).collect();
    assert_eq!(ends, [20_000, 20_040, 45_000, 60_000]);
    assert_eq!(pieces[1].text, "");
}

#[test]
fn silence_gives_no_text() {
    for skip in [true, false] {
        let mut ear = Fake::parts();
        ear.speech = Some(vec![]);
        let pieces = run(&sound(30, &[]), 0, &[], skip, &mut ear);
        assert_eq!((pieces.len(), pieces[0].text.as_str()), (1, ""));
        assert!(ear.asked.is_empty());
    }
}

#[test]
fn silence_is_taken_out_when_the_language_is_held_and_words_keep_their_places() {
    let speech = vec![(5 * RATE, 7 * RATE), (20 * RATE, 25 * RATE)];
    let mut ear = Fake::new(|_, _| {
        let word = |from, to, text: &str| (from, to, text.to_owned(), 0);
        Ok(Heard {
            text: "a b c".into(),
            stretches: vec![(0, 7000, "a b c".into())],
            words: vec![
                word(500, 900, "a"),
                word(1800, 2300, "b"),
                word(6900, 7200, "c"),
            ],
        })
    });
    ear.speech = Some(speech.clone());
    let pieces = run(&sound(30, &[]), 0, &[], true, &mut ear);
    assert_eq!(ear.asked, [7 * RATE]);
    let places: Vec<_> = pieces[0]
        .words
        .iter()
        .map(|w| (w.start_ms, w.end_ms))
        .collect();
    assert_eq!(places, [(5_500, 5_900), (6_800, 7_000), (24_900, 25_000)]);
    assert_eq!(pieces[0].end_ms, 30_000);

    let mut ear = Fake::parts();
    ear.speech = Some(speech);
    run(&sound(30, &[]), 0, &[], false, &mut ear);
    assert_eq!(ear.asked, [30 * RATE]);
}

fn circles() -> String {
    ["뿡,"; 300].join(" ")
}

#[test]
fn circles_are_recognised_by_what_is_said() {
    assert!(runs_in_circles(&format!("그래서 {}", circles())));
    assert!(runs_in_circles(&"샘플을 또 샘플을 ".repeat(20)));
    assert!(runs_in_circles(&"这个".repeat(15)));
    assert!(!runs_in_circles(
        "네, 네, 네, 네. 맞아요, 맞아요. 하하하하하"
    ));
    assert_eq!(
        shortened(&format!("그래서 {} 끝", circles())),
        "그래서 뿡, 뿡, 뿡, 끝"
    );
}

#[test]
fn the_good_stretches_are_kept_and_the_bad_one_is_heard_again() {
    let mut ear = Fake::new(|pcm, n| {
        if n > 0 {
            return Ok(heard(&format!("again {}", n + 1), pcm.len()));
        }
        Err(Trouble::Cut(Box::new(Heard {
            text: String::new(),
            stretches: vec![
                (0, 30_000, "first".into()),
                (30_000, 60_000, format!("그래서 {}", circles())),
                (60_000, 80_000, "last".into()),
            ],
            words: vec![
                (100, 900, "first".into(), 0),
                (30_100, 30_900, "그래서".into(), 1),
                (60_100, 60_900, "last".into(), 2),
            ],
        })))
    });
    let said = hear_piece(&sound(80, &[]), &mut ear).unwrap();
    assert_eq!(ear.asked[0], 80 * RATE);
    assert_eq!(ear.asked[1..].iter().sum::<usize>(), 30 * RATE);
    assert!(ear.asked[1..].iter().all(|n| *n <= 12 * RATE));
    assert_eq!(said.text, "first again 2 again 3 again 4 again 5 last");
    let words: Vec<_> = said.words.iter().map(|w| w.text.as_str()).collect();
    assert_eq!(words.join(" "), said.text);
    assert!(said.words.windows(2).all(|two| two[0].from <= two[1].from));
    assert_eq!(said.words[1].from, 30 * RATE);
}

#[test]
fn a_piece_is_not_lost_when_nothing_helps() {
    let text = format!("네 {} \u{fffd}", circles());
    let mut ear = Fake::new(|pcm, _| {
        Err(Trouble::Cut(Box::new(Heard {
            words: vec![],
            ..heard(&text, pcm.len())
        })))
    });
    let said = hear_piece(&sound(40, &[]), &mut ear).unwrap();
    assert!(
        said.text.starts_with("네 뿡, 뿡, 뿡, 네 뿡, 뿡, 뿡,"),
        "{}",
        said.text
    );
    assert!(said.text.chars().all(|c| "네뿡, ".contains(c)));

    let mut ear = Fake::new(|_, _| Err(Trouble::Cut(Box::default())));
    assert_eq!(
        hear_piece(&sound(40, &[]), &mut ear).unwrap(),
        Said::default()
    );
}

#[test]
fn an_engine_that_stopped_by_itself_is_asked_again() {
    let text = circles();
    let mut ear = Fake::new(|pcm, n| {
        Ok(heard(
            if n == 0 { text.as_str() } else { "fine" },
            pcm.len(),
        ))
    });
    assert_eq!(
        hear_piece(&sound(10, &[]), &mut ear).unwrap().text,
        "fine fine fine"
    );
}

#[test]
fn an_engine_that_fails_on_a_moment_loses_that_moment_only() {
    let mut ear = Fake::new(|pcm, _| {
        if pcm
            .windows(51)
            .step_by(100)
            .any(|w| w.iter().all(|x| *x == 0.0))
        {
            return Err(Trouble::Engine);
        }
        Ok(heard("fine", pcm.len()))
    });
    let said = hear_piece(&sound(30, &[(10.0, 12.0)]), &mut ear).unwrap();
    assert!(said.text.starts_with("fine fine"));

    let mut ear = Fake::new(|_, _| Err(Trouble::Engine));
    assert!(matches!(
        hear_piece(&sound(30, &[]), &mut ear),
        Err(Trouble::Engine)
    ));
}

#[test]
fn being_stopped_is_not_a_failure_to_work_around() {
    let mut ear = Fake::new(|_, _| Err(Trouble::Stopped));
    assert!(matches!(
        hear_piece(&sound(30, &[]), &mut ear),
        Err(Trouble::Stopped)
    ));
    assert_eq!(ear.asked.len(), 1);
}

#[test]
fn a_word_that_is_none_is_left_out() {
    let mut ear = Fake::saying("yes  ");
    ear.transcribe = Box::new(|pcm, _| {
        let mut odd = heard("yes", pcm.len());
        odd.words.push((1, 2, " ".into(), 0));
        Ok(odd)
    });
    assert_eq!(hear_piece(&sound(5, &[]), &mut ear).unwrap().words.len(), 1);
}
