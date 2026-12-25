//! Which microphones there are and how loud they are, for the screen before a
//! recording. Nothing is kept of the sound but its loudest sample.
//!
//! The app starts this as a child of its own and it ends with its input. It says,
//! one line of JSON each:
//!
//! ```json
//! {"type":"microphones","microphones":[{"id":"…","name":"…"}]}
//! {"type":"opened","microphone":{"id":"…","name":"…"}}
//! {"type":"failed","why":"not-allowed"}
//! {"type":"level","level":0.31}
//! {"type":"computer","power":{"battery":true,"screenKeptOn":false},"diskLow":false}
//! ```
//!
//! The system's own choice is the first of the microphones. `level` comes ten
//! times a second while a microphone is open. It may well be exactly 0 for a
//! moment: many microphones give nothing but zeros while it is quiet.
//! `diskLow`: there is room for less than three hours. To another microphone it
//! changes with `{"type":"listen","microphone":"…"}`, `null` for the system's.

use std::io::{BufRead, Write, stdin, stdout};
use std::sync::Arc;
use std::sync::mpsc::{Sender, channel};
use std::time::{Duration, Instant};

use ieum_voice_core::machine::{LOW_AT_START, OpenError};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::Failure;
use crate::home::Home;
use crate::microphone::{self, Microphones};
use crate::os::{self, Power};

const SHOW_EVERY: Duration = Duration::from_millis(100);
const LOOK_EVERY: Duration = Duration::from_secs(2);
/// After a microphone failed or was lost.
const AGAIN: Duration = Duration::from_secs(2);

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case", tag = "type")]
enum Ask {
    Listen { microphone: Option<String> },
}

enum News {
    Microphone(microphone::News),
    Asked(Ask),
    InputClosed,
}

pub fn run(home: &Home, microphone: Option<String>) -> Result<(), Failure> {
    let (tell, news) = channel::<News>();
    let to_loop = tell.clone();
    let mic: microphone::Tell = Arc::new(move |n| drop(to_loop.send(News::Microphone(n))));
    microphone::watch(Arc::clone(&mic));
    read_input(tell);

    let mut microphones = Microphones::new(mic);
    let mut power = Power::new();
    let mut wanted = microphone;
    let mut number = 1;
    microphones.open(number, wanted.clone());
    let mut again: Option<Instant> = None;
    let (mut live, mut peak) = (false, 0f32);
    let (mut show_at, mut look_at) = (Instant::now(), Instant::now());
    loop {
        let heard = news.recv_timeout(SHOW_EVERY / 4).ok();
        for n in heard.into_iter().chain(news.try_iter()) {
            match n {
                News::InputClosed => return Ok(()),
                News::Asked(Ask::Listen { microphone }) => {
                    wanted = microphone;
                    again = Some(Instant::now());
                }
                News::Microphone(n) => {
                    match &n {
                        microphone::News::List(all) => {
                            say(&json!({ "type": "microphones", "microphones": all }))?;
                        }
                        microphone::News::Opened {
                            number: n, device, ..
                        } if *n == number => {
                            live = true;
                            say(&json!({ "type": "opened", "microphone": device }))?;
                        }
                        microphone::News::Failed { number: n, why } if *n == number => {
                            again = Some(Instant::now() + AGAIN);
                            let why = match why {
                                OpenError::NotAllowed => "not-allowed",
                                _ => "failed",
                            };
                            say(&json!({ "type": "failed", "why": why }))?;
                        }
                        microphone::News::Lost { number: n } if *n == number => {
                            live = false;
                            again = Some(Instant::now() + AGAIN);
                            say(&json!({ "type": "failed", "why": "failed" }))?;
                        }
                        _ => {}
                    }
                    microphones.news(n);
                }
            }
        }
        if again.is_some_and(|t| Instant::now() >= t) {
            again = None;
            live = false;
            number += 1;
            microphones.close(None);
            microphones.open(number, wanted.clone());
        }
        microphones.fetch(|n, values, _, _, _| {
            if n == number {
                peak = values.iter().fold(peak, |p, v| p.max(v.abs()));
            }
        });
        if Instant::now() >= show_at {
            show_at = Instant::now() + SHOW_EVERY;
            if live {
                let level = std::mem::take(&mut peak).min(1.0);
                say(&json!({ "type": "level", "level": level }))?;
            }
        }
        if Instant::now() >= look_at {
            look_at = Instant::now() + LOOK_EVERY;
            let low = os::free_bytes(home.path()).is_some_and(|f| f < LOW_AT_START);
            say(&json!({ "type": "computer", "power": power.keep(false), "diskLow": low }))?;
        }
    }
}

/// Fails when nobody listens any more, and then this is over.
fn say(value: &Value) -> Result<(), Failure> {
    let mut out = stdout().lock();
    writeln!(out, "{value}")
        .and_then(|()| out.flush())
        .map_err(|_| Failure::OutputClosed)
}

fn read_input(tell: Sender<News>) {
    std::thread::spawn(move || {
        for line in stdin().lock().lines().map_while(Result::ok) {
            if let Ok(ask) = serde_json::from_str(&line) {
                let _ = tell.send(News::Asked(ask));
            }
        }
        let _ = tell.send(News::InputClosed);
    });
}
