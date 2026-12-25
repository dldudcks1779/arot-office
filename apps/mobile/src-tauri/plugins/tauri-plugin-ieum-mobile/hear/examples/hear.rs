//! Writes notes down on a computer the way the phone does, to look at and to
//! compare with `packages/speech`: `hear <app data> <job.json>...`. The models lie
//! in `<app data>/voice/models`.

#![allow(clippy::expect_used)]

use std::time::{Duration, Instant};
use std::{env, fs};

use ieum_voice_hear::door;

fn main() {
    let mut args = env::args().skip(1);
    let data = args.next().expect("the folder of the app's data");
    door::open(&format!("{data}/voice"));
    let mut left = 0;
    for job in args {
        let refused = door::hear(&fs::read_to_string(job).expect("a job"));
        assert_eq!(refused, None);
        left += 1;
    }
    let begun = Instant::now();
    while left > 0 {
        let line = door::next(Duration::from_secs(60));
        println!("{:7.1} {line}", begun.elapsed().as_secs_f64());
        left -= usize::from(line.contains(r#""type":"ended""#));
    }
}
