//! The program as the app calls it: arguments, answers, exit codes.

#![allow(clippy::unwrap_used, clippy::panic)]

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

use serde_json::{Value, json};

fn tool(args: &[&str]) -> Command {
    let mut c = Command::new(env!("CARGO_BIN_EXE_ieum-voice-tool"));
    c.args(args);
    c
}

fn run(args: &[&str]) -> Output {
    tool(args).stdin(Stdio::null()).output().unwrap()
}

fn ok(args: &[&str]) -> Value {
    let o = run(args);
    assert_eq!(
        o.status.code(),
        Some(0),
        "{args:?}: {}",
        String::from_utf8_lossy(&o.stderr)
    );
    assert!(o.stderr.is_empty());
    serde_json::from_slice(&o.stdout).unwrap()
}

/// Fails with one line that names the kind of failure and no file.
fn fails(args: &[&str], code: i32, kind: &str) {
    let o = run(args);
    assert_eq!(
        o.status.code(),
        Some(code),
        "{args:?}: {}",
        String::from_utf8_lossy(&o.stderr)
    );
    assert!(o.stdout.is_empty());
    let text = String::from_utf8(o.stderr).unwrap();
    assert_eq!(text.lines().count(), 1, "{text}");
    let line: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(line["error"], kind);
    for a in args.iter().filter(|a| a.contains(['/', '\\'])) {
        let name = Path::new(a).file_name().unwrap().to_str().unwrap();
        assert!(!text.contains(name), "{text}");
    }
}

fn tone(n: usize) -> Vec<u8> {
    (0..n)
        .map(|i| ((i as f64 * 0.06).sin() * (8_000.0 + (i as f64 * 0.0007).sin() * 4_000.0)) as i16)
        .flat_map(i16::to_le_bytes)
        .collect()
}

struct Place(tempfile::TempDir);

impl Place {
    fn new() -> Self {
        // A name no code page but UTF-8 can hold.
        let dir = tempfile::Builder::new()
            .prefix("녹음 é ")
            .tempdir()
            .unwrap();
        Place(dir)
    }

    fn at(&self, name: &str) -> String {
        self.0.path().join(name).to_str().unwrap().to_owned()
    }

    /// An Opus file of `ms`, made by the tool from its standard input.
    fn opus(&self, name: &str, ms: usize) -> String {
        let path = self.at(name);
        let args = [
            "convert",
            "--pcm",
            "s16",
            "--rate",
            "48000",
            "--channels",
            "1",
            "--opus",
            &path,
        ];
        let mut child = tool(&args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(&tone(ms * 48))
            .unwrap();
        let o = child.wait_with_output().unwrap();
        let v: Value = serde_json::from_slice(&o.stdout).unwrap();
        assert_eq!(
            v,
            json!({"durationMs": ms, "sampleRate": 48_000, "channels": 1, "damaged": false})
        );
        path
    }
}

fn fixture(name: &str) -> String {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../core/tests/fixtures");
    dir.join(name).to_str().unwrap().to_owned()
}

#[test]
fn encodes_measures_and_reads_a_stretch() {
    let p = Place::new();
    let (a, b) = (p.opus("a.opus", 4_000), p.opus("b.opus", 2_500));
    assert_eq!(
        ok(&["probe", "--in", &a]),
        json!({"format": "ogg-opus", "durationMs": 4_000, "sampleRate": 48_000, "channels": 1, "needsPlatformDecoder": false, "video": false, "holes": false})
    );
    assert_eq!(
        ok(&["measure", "--in", &a, "--in", &b]),
        json!({"durationMs": 6_500, "sounds": [
            {"startMs": 0, "durationMs": 4_000}, {"startMs": 4_000, "durationMs": 2_500}]})
    );
    let whole = run(&[
        "range",
        "--in",
        &a,
        "--in",
        &b,
        "--from-ms",
        "0",
        "--to-ms",
        "6500",
    ])
    .stdout;
    assert_eq!(whole.len(), 6_500 * 32);
    let part = run(&[
        "range",
        "--in",
        &a,
        "--in",
        &b,
        "--from-ms",
        "3900",
        "--to-ms",
        "4200",
    ])
    .stdout;
    assert_eq!(part.len(), 300 * 32);
    let value = |b: &[u8], i: usize| i32::from(i16::from_le_bytes([b[i * 2], b[i * 2 + 1]]));
    for i in 0..300 * 16 {
        assert!((value(&part, i) - value(&whole, 3_900 * 16 + i)).abs() < 400);
    }
    let float = run(&[
        "range",
        "--in",
        &a,
        "--from-ms",
        "0",
        "--to-ms",
        "10",
        "--format",
        "f32",
        "--rate",
        "48000",
    ]);
    assert_eq!(float.stdout.len(), 480 * 4);
    let past = run(&["range", "--in", &a, "--from-ms", "9000", "--to-ms", "9100"]);
    assert_eq!((past.status.code(), past.stdout.len()), (Some(0), 0));
}

#[test]
fn reads_a_sound_where_it_lies_in_a_bigger_file() {
    let p = Place::new();
    let a = p.opus("a.opus", 1_500);
    let sound = fs::read(&a).unwrap();
    let note = p.at("n.voicenote");
    fs::write(&note, [&[7u8; 1_234][..], &sound, &[9; 99]].concat()).unwrap();
    let len = sound.len().to_string();
    let inside = [
        "--in",
        &note,
        "--at",
        "1234",
        "--len",
        &len,
        "--from-ms",
        "200",
        "--to-ms",
        "900",
    ];
    let alone = ["range", "--in", &a, "--from-ms", "200", "--to-ms", "900"];
    let inside: Vec<&str> = std::iter::once("range").chain(inside).collect();
    assert_eq!(run(&inside).stdout, run(&alone).stdout);
    fails(
        &["probe", "--in", &note, "--at", "1234", "--len", "99999999"],
        3,
        "io",
    );
    fails(&["probe", "--in", &note], 4, "unsupported");
}

#[test]
fn converts_opened_files_in_one_pass() {
    let p = Place::new();
    for (i, name) in [
        "vbr.mp3",
        "mono.flac",
        "stereo.ogg",
        "stereo.webm",
        "lossless.m4a",
    ]
    .iter()
    .enumerate()
    {
        let (speech, opus) = (p.at(&format!("{i}.s16")), p.at(&format!("{i}.opus")));
        let v = ok(&[
            "convert",
            "--in",
            &fixture(name),
            "--speech",
            &speech,
            "--opus",
            &opus,
        ]);
        assert_eq!(v["damaged"], false);
        let ms = v["durationMs"].as_u64().unwrap();
        assert!(ms.abs_diff(3_000) < 25, "{name}: {ms}");
        assert!((fs::metadata(&speech).unwrap().len() / 32).abs_diff(ms) <= 1);
        let opus = ok(&["measure", "--in", &opus]);
        assert!(opus["durationMs"].as_u64().unwrap().abs_diff(ms) <= 1);
    }
}

#[test]
fn says_what_is_wrong_without_naming_the_file() {
    let p = Place::new();
    let a = p.opus("a.opus", 1_000);
    let out = p.at("secret-out.s16");
    fails(&[], 2, "usage");
    fails(&["dance"], 2, "usage");
    fails(&["probe"], 2, "usage");
    fails(&["probe", "--in"], 2, "usage");
    fails(&["probe", "--at", "3"], 2, "usage");
    fails(&["range", "--in", &a, "--from-ms", "x"], 2, "usage");
    fails(
        &[
            "range",
            "--in",
            &a,
            "--from-ms",
            "0",
            "--to-ms",
            "9",
            "--rate",
            "7",
        ],
        2,
        "usage",
    );
    fails(&["convert", "--in", &a], 2, "usage");
    fails(&["probe", "--in", &p.at("missing.mp3")], 3, "io");
    fails(&["recover", "--dir", &p.at("missing")], 3, "io");
    fails(
        &["convert", "--in", &fixture("amr.3gp"), "--speech", &out],
        4,
        "unsupported",
    );
    fails(
        &["convert", "--in", &fixture("aac.m4a"), "--speech", &out],
        5,
        "needs-platform",
    );
    // What old phones recorded is told by its own name, bare as well.
    fails(&["probe", "--in", &fixture("amr.3gp")], 15, "amr");
    let bare = p.at("bare.amr");
    fs::write(&bare, b"#!AMR\n\x3c").unwrap();
    fails(&["probe", "--in", &bare], 15, "amr");
    for (name, video) in [
        ("aac.m4a", false),
        ("stereo.webm", false),
        ("film.mp4", true),
    ] {
        let info = ok(&["probe", "--in", &fixture(name)]);
        assert_eq!(info["video"], video, "{name}");
    }
    let broken = p.at("broken.m4a");
    let m4a = fs::read(fixture("lossless.m4a")).unwrap();
    fs::write(&broken, &m4a[..20_000]).unwrap();
    fails(
        &["convert", "--in", &broken, "--speech", &out],
        6,
        "damaged",
    );
    assert!(!Path::new(&out).exists(), "nothing half made is left");
    // It never writes over a file.
    fails(&["convert", "--in", &a, "--speech", &a], 3, "io");
    assert_eq!(ok(&["measure", "--in", &a])["durationMs"], 1_000);
}

#[test]
fn a_file_that_asks_for_too_much_memory_stops_only_this_program() {
    let p = Place::new();
    // A FLAC whose tags claim to be as large as they may be, many times over,
    // is refused by its reader; a Vorbis packet that never ends is not.
    let bad = p.at("endless.ogg");
    let head = fs::read(fixture("stereo.ogg")).unwrap();
    let pages = endless(&head[..58], &head[58..85], 1);
    fs::write(&bad, pages).unwrap();
    fails(&["probe", "--in", &bad], 10, "memory");
    // The same after some sound has been written: nothing half made stays.
    let late = p.at("late.ogg");
    let start = head.windows(4).rposition(|w| w == b"OggS").unwrap();
    fs::write(&late, endless(&head[..start], &head[start..start + 27], 5)).unwrap();
    let (speech, opus) = (p.at("half.s16"), p.at("half.opus"));
    let args = [
        "convert", "--in", &late, "--speech", &speech, "--opus", &opus,
    ];
    fails(&args, 10, "memory");
    assert!(!Path::new(&speech).exists() && !Path::new(&opus).exists());
}

/// `before`, and then a packet that goes on for 5000 pages.
fn endless(before: &[u8], page: &[u8], first: u32) -> Vec<u8> {
    let mut pages = before.to_vec();
    for n in 0..5_000u32 {
        let mut page = page.to_vec();
        page[5] = u8::from(n > 0);
        page[6..14].copy_from_slice(&u64::MAX.to_le_bytes());
        page[18..22].copy_from_slice(&(first + n).to_le_bytes());
        page[22..26].fill(0);
        page[26] = 255;
        page.resize(27 + 255 * 256, 255);
        let sum = crc(&page);
        page[22..26].copy_from_slice(&sum.to_le_bytes());
        pages.extend(page);
    }
    pages
}

fn crc(bytes: &[u8]) -> u32 {
    bytes.iter().fold(0, |r, b| {
        (0..8).fold(r ^ u32::from(*b) << 24, |r, _| {
            if r >> 31 == 1 {
                r << 1 ^ 0x04c1_1db7
            } else {
                r << 1
            }
        })
    })
}

#[test]
fn cuts_recovers_and_makes_the_mp3_head() {
    let p = Place::new();
    let a = p.opus("0001.opus", 3_000);
    let cut = p.at("cut.opus");
    assert_eq!(
        ok(&["cut", "--in", &a, "--to-ms", "1234", "--out", &cut])["durationMs"],
        1_234
    );
    assert_eq!(ok(&["measure", "--in", &cut])["durationMs"], 1_234);

    let dir = p.at("session");
    fs::create_dir_all(Path::new(&dir).join("audio")).unwrap();
    let bytes = fs::read(&a).unwrap();
    fs::write(
        Path::new(&dir).join("audio/0001.opus"),
        &bytes[..bytes.len() - 5],
    )
    .unwrap();
    let s = ok(&["recover", "--dir", &dir]);
    assert_eq!(
        (&s["state"], &s["finishReason"]),
        (&json!("finished"), &json!("recovered"))
    );
    let ms = s["durationMs"].as_u64().unwrap();
    assert!((2_400..3_000).contains(&ms));
    assert_eq!(ok(&["recover", "--dir", &dir]), s);

    let head = p.at("head.bin");
    let v = ok(&["mp3-head", "--in", &fixture("vbr.mp3"), "--out", &head]);
    assert_eq!(
        v["bytes"].as_u64().unwrap(),
        fs::metadata(&head).unwrap().len()
    );
    fails(
        &["mp3-head", "--in", &a, "--out", &p.at("h2")],
        4,
        "unsupported",
    );
}

#[test]
fn leaves_a_folder_alone_that_a_recorder_writes() {
    use ieum_voice_core::clock::Now;
    use ieum_voice_core::machine::{Limits, Platform};
    use ieum_voice_core::recorder::{Options, Recorder};
    let p = Place::new();
    let dir = p.at("live");
    let options = Options {
        platform: Platform::Computer,
        microphone: None,
        complexity: 0,
        limits: Limits::default(),
    };
    let now = Now {
        boot_ms: 0,
        wall_ms: 0,
    };
    let live = Recorder::start(Path::new(&dir), &options, now).unwrap();
    fails(&["recover", "--dir", &dir], 12, "in-use");
    drop(live);
    assert_eq!(ok(&["recover", "--dir", &dir])["state"], "finished");
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        let file = Path::new(&dir).join("session.json");
        let mut hold = fs::OpenOptions::new();
        let _held = hold.read(true).share_mode(0).open(file).unwrap();
        fails(&["recover", "--dir", &dir], 13, "locked");
    }
}
