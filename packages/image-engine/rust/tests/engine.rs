use image_engine::bitmap::{Bitmap, Rect};
use image_engine::codec::{self, Format, Source};
use image_engine::command::Command;
use image_engine::error::ErrorCode;
use image_engine::filters;
use image_engine::geometry;
use image_engine::session::Session;

/// Every pixel different, so a wrong order shows.
fn numbered(width: usize, height: usize) -> Bitmap {
    let px = (0..width * height)
        .flat_map(|i| [(i % 251) as u8, (i / 251) as u8, (i * 7 % 256) as u8, 255])
        .collect();
    Bitmap::from_rgba(width, height, px).unwrap()
}

fn flat(width: usize, height: usize, color: [u8; 4]) -> Bitmap {
    Bitmap::from_rgba(width, height, color.repeat(width * height)).unwrap()
}

fn pixel(b: &Bitmap, x: usize, y: usize) -> [u8; 4] {
    b.row(y)[x * 4..x * 4 + 4].try_into().unwrap()
}

fn list(json: &str) -> Vec<Command> {
    serde_json::from_str(json).unwrap()
}

fn run(s: &mut Session, json: &str) {
    s.apply("test", list(json)).unwrap();
}

fn shown(s: &Session) -> Bitmap {
    s.composite().unwrap().try_clone().unwrap()
}

#[test]
fn quarter_turns_are_clockwise_and_add_up() {
    let b = numbered(5, 3);
    let once = geometry::quarter_turns(&b, 1).unwrap();
    assert_eq!((once.width, once.height), (3, 5));
    assert_eq!(pixel(&once, 2, 0), pixel(&b, 0, 0));
    assert_eq!(pixel(&once, 0, 0), pixel(&b, 0, 2));
    assert_eq!(
        geometry::quarter_turns(&once, 1).unwrap(),
        geometry::quarter_turns(&b, 2).unwrap()
    );
    assert_eq!(geometry::quarter_turns(&once, 3).unwrap(), b);
}

#[test]
fn turn_by_an_angle_goes_the_same_way_as_quarter_turns() {
    let b = numbered(8, 6);
    let turned = geometry::turn(&b, 90.0).unwrap();
    assert_eq!(turned, geometry::quarter_turns(&b, 1).unwrap());
}

#[test]
fn flips_undo_themselves() {
    let mut b = numbered(5, 4);
    geometry::flip_horizontal(&mut b);
    assert_eq!(pixel(&b, 0, 0), pixel(&numbered(5, 4), 4, 0));
    geometry::flip_horizontal(&mut b);
    geometry::flip_vertical(&mut b);
    assert_eq!(pixel(&b, 0, 0), pixel(&numbered(5, 4), 0, 3));
    geometry::flip_vertical(&mut b);
    assert_eq!(b, numbered(5, 4));
}

#[test]
fn resize_keeps_flat_colours_and_ignores_the_colour_of_transparent_pixels() {
    let b = flat(40, 30, [10, 200, 90, 255]);
    for (w, h) in [(7, 5), (40, 11), (93, 64), (1, 1)] {
        assert_eq!(
            geometry::resize(&b, w, h).unwrap(),
            flat(w, h, [10, 200, 90, 255])
        );
    }
    // Left half red, right half see-through green: no green may bleed in.
    let mut b = flat(40, 8, [255, 0, 0, 255]);
    for y in 0..8 {
        for p in b.row_mut(y)[20 * 4..].as_chunks_mut::<4>().0.iter_mut() {
            p.copy_from_slice(&[0, 255, 0, 0]);
        }
    }
    let small = geometry::resize(&b, 10, 2).unwrap();
    for p in small.px.as_chunks::<4>().0.iter().filter(|p| p[3] > 0) {
        assert_eq!(&p[..3], &[255, 0, 0]);
    }
}

#[test]
fn blur_keeps_flat_colours_and_spreads_evenly() {
    for (w, h, sigma) in [(1, 1, 3.0), (2, 9, 1.0), (13, 7, 2.0), (6, 5, 12.0)] {
        let mut fast = numbered(w, h);
        filters::blur(&mut fast, sigma);
        assert!(fast.is_opaque());
        let flat_one = {
            let mut b = flat(w, h, [33, 66, 99, 255]);
            filters::blur(&mut b, sigma);
            b
        };
        assert_eq!(flat_one, flat(w, h, [33, 66, 99, 255]));
    }
    // A white dot spreads evenly to all four sides.
    let mut b = flat(41, 41, [0, 0, 0, 255]);
    b.row_mut(20)[20 * 4..20 * 4 + 3].fill(255);
    filters::blur(&mut b, 1.5);
    for d in 0..8 {
        assert_eq!(pixel(&b, 20 + d, 20), pixel(&b, 20 - d, 20));
        assert_eq!(pixel(&b, 20, 20 + d), pixel(&b, 20, 20 - d));
        assert_eq!(pixel(&b, 20 + d, 20), pixel(&b, 20, 20 + d));
    }
    assert!(pixel(&b, 20, 20)[0] > pixel(&b, 22, 20)[0]);
    let light: u32 =
        b.px.as_chunks::<4>()
            .0
            .iter()
            .map(|p| u32::from(p[0]))
            .sum();
    assert!((200..=310).contains(&light), "light is {light}");
}

#[test]
fn auto_levels_stretches_to_black_and_white() {
    let px = (0..200u32)
        .flat_map(|i| {
            [
                (60 + i / 2) as u8,
                (60 + i / 2) as u8,
                (60 + i / 2) as u8,
                255,
            ]
        })
        .collect();
    let mut b = Bitmap::from_rgba(200, 1, px).unwrap();
    filters::auto_levels(&mut b);
    assert_eq!(pixel(&b, 0, 0)[0], 0);
    assert_eq!(pixel(&b, 199, 0)[0], 255);
    let mut one = flat(3, 3, [80, 80, 80, 255]);
    filters::auto_levels(&mut one);
    assert_eq!(one, flat(3, 3, [80, 80, 80, 255]));
}

#[test]
fn a_region_changes_nothing_outside_itself() {
    let mut s = Session::from_bitmap(numbered(20, 20));
    run(
        &mut s,
        r#"[{"op":"mosaic","blockSize":4,"region":{"x":-3,"y":5,"width":10,"height":6}}]"#,
    );
    let (before, after) = (numbered(20, 20), shown(&s));
    let mut changed = 0;
    for y in 0..20 {
        for x in 0..20 {
            if pixel(&before, x, y) != pixel(&after, x, y) {
                assert!(x < 7 && (5..11).contains(&y), "changed at {x},{y}");
                changed += 1;
            }
        }
    }
    assert!(changed > 30);
}

#[test]
fn layers_lie_where_they_are_put_and_follow_the_photo() {
    let mut s = Session::from_bitmap(flat(10, 6, [0, 0, 0, 255]));
    let mark = s.add_resource(flat(2, 1, [255, 0, 0, 255]));
    run(
        &mut s,
        &format!(
            r#"[{{"op":"addLayer","resource":{mark},"x":1,"y":2,"name":"mark","meta":"{{}}"}}]"#
        ),
    );
    assert_eq!(pixel(&shown(&s), 1, 2), [255, 0, 0, 255]);
    assert_eq!(pixel(&shown(&s), 3, 2), [0, 0, 0, 255]);

    run(&mut s, r#"[{"op":"updateLayer","layer":2,"opacity":0.5}]"#);
    assert_eq!(pixel(&shown(&s), 1, 2), [128, 0, 0, 255]);
    assert_eq!(s.document().layers[1].meta.as_deref(), Some("{}"));

    // Every turn and flip of the stack has to equal the same turn of the flat picture.
    let whole = shown(&s);
    for (json, expected) in [
        (
            r#"[{"op":"rotate","degrees":90}]"#,
            geometry::quarter_turns(&whole, 1).unwrap(),
        ),
        (
            r#"[{"op":"rotate","degrees":180}]"#,
            geometry::quarter_turns(&whole, 2).unwrap(),
        ),
        (
            r#"[{"op":"rotate","degrees":-90}]"#,
            geometry::quarter_turns(&whole, 3).unwrap(),
        ),
        (
            r#"[{"op":"crop","x":2,"y":1,"width":5,"height":4}]"#,
            whole
                .copy_area(
                    Rect {
                        x: 2,
                        y: 1,
                        width: 5,
                        height: 4,
                    }
                    .clip(10, 6)
                    .unwrap(),
                )
                .unwrap(),
        ),
    ] {
        run(&mut s, json);
        assert_eq!(shown(&s), expected, "{json}");
        s.undo().unwrap();
    }
    run(&mut s, r#"[{"op":"flatten"}]"#);
    assert_eq!(s.document().layers.len(), 1);
    assert_eq!(shown(&s), whole);
}

#[test]
fn a_stamp_becomes_part_of_the_photo_and_stays_under_the_notes() {
    let mut s = Session::from_bitmap(flat(8, 8, [10, 20, 30, 255]));
    let note = s.add_resource(flat(2, 2, [0, 0, 200, 255]));
    let patch = s.add_resource(flat(4, 4, [200, 0, 0, 255]));
    run(
        &mut s,
        &format!(
            r#"[{{"op":"addLayer","resource":{note},"meta":"note"}},
                {{"op":"crop","x":0,"y":0,"width":7,"height":7}},
                {{"op":"stamp","resource":{patch},"x":4,"y":4}},
                {{"op":"invert"}}]"#
        ),
    );
    let out = shown(&s);
    assert_eq!(pixel(&out, 6, 6), [55, 255, 255, 255]);
    assert_eq!(pixel(&out, 3, 3), [245, 235, 225, 255]);
    assert_eq!(pixel(&out, 0, 0), [0, 0, 200, 255]);
    assert_eq!(s.document().layers[1].meta.as_deref(), Some("note"));
}

#[test]
fn straighten_leaves_no_empty_corner() {
    for degrees in [-45.0, -7.5, 0.3, 12.0, 44.0] {
        for (w, h) in [(60, 40), (31, 90)] {
            let mut s = Session::from_bitmap(flat(w, h, [9, 9, 9, 255]));
            run(
                &mut s,
                &format!(r#"[{{"op":"straighten","degrees":{degrees}}}]"#),
            );
            assert!(shown(&s).is_opaque(), "{w}x{h} by {degrees}");
        }
    }
}

#[test]
fn undo_and_redo_give_the_same_pictures_with_and_without_the_cache() {
    let steps = [
        r#"[{"op":"brightnessContrast","brightness":20}]"#,
        r#"[{"op":"rotate","degrees":90},{"op":"sepia"}]"#,
        r#"[{"op":"addLayer","resource":1,"x":3,"y":3}]"#,
        r#"[{"op":"sharpen","amount":2}]"#,
        r#"[{"op":"resize","width":12,"height":30}]"#,
    ];
    for cache in [0, 1 << 30] {
        let mut s = Session::from_bitmap(numbered(24, 16));
        s.set_cache_bytes(cache);
        s.add_resource(flat(4, 4, [1, 2, 3, 200]));
        let mut pictures = vec![shown(&s)];
        for json in steps {
            run(&mut s, json);
            pictures.push(shown(&s));
        }
        assert!(!s.redo().unwrap());
        for expected in pictures.iter().rev().skip(1) {
            assert!(s.undo().unwrap());
            assert_eq!(&shown(&s), expected);
        }
        assert!(!s.undo().unwrap());
        for at in [3, 1, 5, 0, 4] {
            s.go_to(at).unwrap();
            assert_eq!(shown(&s), pictures[at], "cache {cache}, step {at}");
        }
        assert!(s.go_to(6).is_err());
    }
}

#[test]
fn a_new_step_drops_what_could_be_redone_and_gives_a_new_head() {
    let mut s = Session::from_bitmap(numbered(6, 6));
    assert_eq!(s.head(), 0);
    run(&mut s, r#"[{"op":"invert"}]"#);
    let first = s.head();
    s.undo().unwrap();
    assert_eq!(s.head(), 0);
    run(&mut s, r#"[{"op":"sepia"}]"#);
    assert_ne!(s.head(), first);
    assert!(!s.redo().unwrap());
    assert_eq!(s.info().history.len(), 1);
}

#[test]
fn a_failing_list_changes_nothing_and_names_the_command() {
    let mut s = Session::from_bitmap(numbered(6, 6));
    let before = shown(&s);
    for (json, code) in [
        (
            r#"[{"op":"invert"},{"op":"crop","x":9,"y":0,"width":2,"height":2}]"#,
            ErrorCode::OutOfRange,
        ),
        (
            r#"[{"op":"invert"},{"op":"deleteLayer","layer":7}]"#,
            ErrorCode::UnknownLayer,
        ),
        (
            r#"[{"op":"invert"},{"op":"deleteLayer","layer":1}]"#,
            ErrorCode::InvalidCommand,
        ),
        (
            r#"[{"op":"invert"},{"op":"addLayer","resource":5}]"#,
            ErrorCode::UnknownResource,
        ),
        (
            r#"[{"op":"invert"},{"op":"resize","width":0,"height":5}]"#,
            ErrorCode::OutOfRange,
        ),
        (
            r#"[{"op":"invert"},{"op":"gamma","value":0}]"#,
            ErrorCode::OutOfRange,
        ),
        (
            r#"[{"op":"invert"},{"op":"crop","x":9223372036854775807,"y":0,"width":9223372036854775807,"height":2}]"#,
            ErrorCode::OutOfRange,
        ),
    ] {
        let e = s.apply("bad", list(json)).unwrap_err();
        assert_eq!((e.code, e.index), (code, Some(1)), "{json}");
        assert_eq!(shown(&s), before);
        assert_eq!(s.head(), 0);
    }
    assert!(s.apply("empty", Vec::new()).is_err());
    for wrong in [
        r#"[{"op":"explode"}]"#,
        r#"[{"op":"blur"}]"#,
        r#"[{"op":"blur","radius":2,"radios":3}]"#,
    ] {
        assert!(
            serde_json::from_str::<Vec<Command>>(wrong).is_err(),
            "{wrong}"
        );
    }
}

#[test]
fn a_preview_is_small_close_to_the_result_and_changes_nothing() {
    let mut s = Session::from_bitmap(numbered(400, 200));
    let before = shown(&s);
    let commands = list(
        r#"[{"op":"crop","x":100,"y":0,"width":200,"height":200},{"op":"hueSaturation","saturation":-40},{"op":"mosaic","blockSize":40}]"#,
    );
    let small = s.preview(&commands, 100).unwrap();
    assert_eq!((small.width, small.height), (50, 50));
    assert_eq!(shown(&s), before);
    assert_eq!(s.head(), 0);
    s.apply("real", commands).unwrap();
    let real = geometry::resize(&shown(&s), 50, 50).unwrap();
    for (x, y) in [(5, 5), (25, 25), (44, 35)] {
        for c in 0..3 {
            let (a, b) = (pixel(&small, x, y)[c], pixel(&real, x, y)[c]);
            assert!(a.abs_diff(b) <= 6, "{a} and {b} at {x},{y}");
        }
    }
    // After a step the preview starts from the new picture.
    assert_eq!(s.preview(&[], 100).unwrap().width, 100);
    // A picture smaller than the limit is not enlarged.
    assert_eq!(s.preview(&[], 5000).unwrap().width, 200);
}

#[test]
fn png_and_webp_come_back_unchanged_and_jpeg_turns_transparency_white() {
    let mut b = numbered(17, 9);
    b.px[3] = 0;
    b.px[7] = 90;
    for format in [Format::Png, Format::Webp] {
        for picture in [&b, &numbered(17, 9)] {
            let bytes = codec::encode(picture, format, 90, &Source::default(), true).unwrap();
            let (back, source) = codec::decode(&bytes).unwrap();
            assert_eq!(&back, picture);
            assert_eq!(source.format, Some(format));
            assert!(!source.animated && !source.deep);
        }
    }
    let clear = flat(16, 16, [0, 0, 0, 0]);
    let bytes = codec::encode(&clear, Format::Jpeg, 95, &Source::default(), true).unwrap();
    let (back, _) = codec::decode(&bytes).unwrap();
    assert!(back.px.iter().all(|v| *v >= 253));
    assert!(codec::encode(&clear, Format::Gif, 95, &Source::default(), true).is_err());
}

/// "Exif" body with one orientation entry, little endian.
fn exif(orientation: u8) -> Vec<u8> {
    let mut e = b"II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0".to_vec();
    e.extend([orientation, 0, 0, 0, 0, 0, 0, 0]);
    e
}

#[test]
fn a_turned_phone_photo_opens_upright_and_is_saved_upright_once() {
    let source = Source {
        exif: Some(exif(6)),
        icc: Some(b"profile".to_vec()),
        ..Source::default()
    };
    let sideways = numbered(16, 8);
    let file = codec::encode(&sideways, Format::Png, 90, &source, true).unwrap();
    let s = Session::open(&file).unwrap();
    assert_eq!(shown(&s), geometry::quarter_turns(&sideways, 1).unwrap());

    for format in [Format::Jpeg, Format::Png, Format::Webp] {
        let saved = s.encode(format, 100, true).unwrap();
        let again = Session::open(&saved).unwrap();
        assert_eq!((again.info().width, again.info().height), (8, 16));
        assert_eq!(again.source().icc.as_deref(), Some(&b"profile"[..]));
        assert_eq!(again.source().exif, Some(exif(1)));
        let bare = Session::open(&s.encode(format, 100, false).unwrap()).unwrap();
        assert_eq!(bare.source().exif, None);
        assert_eq!(bare.source().icc.as_deref(), Some(&b"profile"[..]));
    }
}

#[test]
fn files_that_are_no_pictures_are_refused_without_a_panic() {
    let code = |bytes: &[u8]| Session::open(bytes).err().map(|e| e.code);
    assert_eq!(code(b""), Some(ErrorCode::UnsupportedFormat));
    assert_eq!(code(b"%PDF-1.7"), Some(ErrorCode::UnsupportedFormat));
    let good = codec::encode(&numbered(30, 30), Format::Png, 90, &Source::default(), true).unwrap();
    assert_eq!(code(&good[..good.len() / 2]), Some(ErrorCode::Damaged));
    // Flip bytes all over the files; any answer is fine, a panic is not.
    for format in [Format::Png, Format::Jpeg, Format::Webp] {
        let good = codec::encode(&numbered(30, 30), format, 90, &Source::default(), true).unwrap();
        for at in 0..good.len() {
            let mut bad = good.clone();
            bad[at] ^= 0x55;
            let _ = Session::open(&bad);
        }
    }
}

#[test]
fn an_animation_is_reported() {
    let mut bytes = Vec::new();
    {
        let mut encoder = image::codecs::gif::GifEncoder::new(&mut bytes);
        for shade in [0u8, 255] {
            let frame = image::RgbaImage::from_pixel(4, 4, image::Rgba([shade, 0, 0, 255]));
            encoder.encode_frame(image::Frame::new(frame)).unwrap();
        }
    }
    let s = Session::open(&bytes).unwrap();
    assert!(s.source().animated);
    assert_eq!(s.source().format, Some(Format::Gif));
}

/// Soft shapes with some grain, so a size is as hard to meet as with a photo.
fn photo(width: usize, height: usize) -> Bitmap {
    let px = (0..width * height)
        .flat_map(|i| {
            let (x, y) = ((i % width) as f32, (i / width) as f32);
            let grain = (i.wrapping_mul(2_654_435_761) >> 13 & 31) as f32;
            let at =
                |p: f32| (110.0 + 90.0 * (x / 37.0 + p).sin() * (y / 23.0).cos() + grain) as u8;
            [at(0.0), at(1.0), at(2.0), 255]
        })
        .collect();
    Bitmap::from_rgba(width, height, px).unwrap()
}

#[test]
fn a_file_stays_under_the_limit_and_gives_up_quality_before_size() {
    let s = Session::from_bitmap(photo(900, 600));
    let best = s.encode(Format::Jpeg, 92, true).unwrap();
    let rough = s.encode(Format::Jpeg, 70, true).unwrap();

    // room enough: the same file as without a limit
    let free = s.encode_within(Format::Jpeg, best.len(), true).unwrap();
    assert_eq!(free.bytes, best);

    let max = (best.len() + rough.len()) / 2;
    let softer = s.encode_within(Format::Jpeg, max, true).unwrap();
    assert_eq!((softer.width, softer.height), (900, 600));
    assert!(softer.bytes.len() <= max && softer.bytes.len() > rough.len());

    for format in [Format::Jpeg, Format::Png, Format::Webp] {
        let max = 40_000;
        let small = s.encode_within(format, max, true).unwrap();
        assert!(small.bytes.len() <= max, "{format:?}");
        assert!(
            small.bytes.len() > max * 3 / 4,
            "{format:?}: {}",
            small.bytes.len()
        );
        assert!(small.width < 900);
        assert!((small.width as f64 / small.height as f64 - 1.5).abs() < 0.02);
        let (back, _) = codec::decode(&small.bytes).unwrap();
        assert_eq!((back.width, back.height), (small.width, small.height));
    }
}

#[test]
fn a_limit_nothing_fits_under_is_refused() {
    let s = Session::from_bitmap(photo(300, 200));
    for max in [0, 100, 700] {
        let failed = s.encode_within(Format::Jpeg, max, true).err().unwrap();
        assert_eq!(failed.code, ErrorCode::CannotFit);
    }
}

#[test]
fn a_stroke_covers_its_width_and_is_no_denser_where_it_crosses_itself() {
    let mut s = Session::from_bitmap(flat(60, 40, [255, 255, 255, 255]));
    run(
        &mut s,
        r##"[{"op":"stroke","points":[[10,20],[50,20]],"width":6,"color":"#ff0000"}]"##,
    );
    let red = [255, 0, 0, 255];
    let b = shown(&s);
    for (x, y, color) in [
        (30, 17, red),
        (30, 22, red),
        (30, 16, [255; 4]),
        (30, 23, [255; 4]),
        (8, 19, red),
        (51, 20, red),
        (6, 20, [255; 4]),
        (53, 20, [255; 4]),
        // the ends are round
        (7, 17, [255; 4]),
    ] {
        assert_eq!(pixel(&b, x, y), color, "{x},{y}");
    }

    s.undo().unwrap();
    run(
        &mut s,
        r##"[{"op":"stroke","points":[[5,5],[55,35],[55,5],[5,35]],"width":4,"color":"#ffff00","opacity":0.4}]"##,
    );
    let b = shown(&s);
    assert_eq!(pixel(&b, 30, 20), [255, 255, 153, 255]);
    assert_eq!(pixel(&b, 55, 20), [255, 255, 153, 255]);
    assert_eq!(pixel(&b, 2, 20), [255; 4]);
}

#[test]
fn a_stroke_may_leave_the_picture_and_shows_on_transparent_parts() {
    let mut s = Session::from_bitmap(flat(20, 20, [0, 0, 0, 0]));
    run(
        &mut s,
        r##"[{"op":"stroke","points":[[-50,10],[900,10.5],[1e6,-1e6]],"width":4,"color":"#0000ff","opacity":0.5},
            {"op":"stroke","points":[[3,17]],"width":4,"color":"#00ff00"}]"##,
    );
    let b = shown(&s);
    assert_eq!(pixel(&b, 10, 10), [0, 0, 255, 128]);
    assert_eq!(pixel(&b, 3, 17), [0, 255, 0, 255]);
    assert_eq!(pixel(&b, 10, 3)[3], 0);
    for bad in [
        r##"[{"op":"stroke","points":[],"width":4,"color":"#0000ff"}]"##,
        r##"[{"op":"stroke","points":[[1,1]],"width":4,"color":"blue"}]"##,
        r##"[{"op":"stroke","points":[[1,1]],"width":0,"color":"#0000ff"}]"##,
    ] {
        assert!(s.apply("bad", list(bad)).is_err(), "{bad}");
    }
}

#[test]
fn a_stroke_lies_in_the_same_place_in_a_preview() {
    let mut s = Session::from_bitmap(flat(200, 100, [255; 4]));
    let preview = s
        .preview(
            &list(
                r##"[{"op":"stroke","points":[[40,60],[160,60]],"width":20,"color":"#000000"}]"##,
            ),
            100,
        )
        .unwrap();
    assert_eq!((preview.width, preview.height), (100, 50));
    assert_eq!(pixel(&preview, 50, 30), [0, 0, 0, 255]);
    assert_eq!(pixel(&preview, 50, 24), [255; 4]);
    assert_eq!(pixel(&preview, 50, 36), [255; 4]);
}

#[test]
fn a_mosaic_brush_covers_its_path_and_meets_a_second_one() {
    let b = numbered(120, 80);
    let mut s = Session::from_bitmap(b.try_clone().unwrap());
    let one = r#"[{"op":"mosaic","blockSize":10,"path":{"points":[[23,40],[60,40]],"width":20}}]"#;
    run(&mut s, one);
    let after = shown(&s);
    // a whole block has one colour, and nothing changes beside the path
    for (x, y) in [(40, 40), (49, 40), (45, 45)] {
        assert_eq!(pixel(&after, x, y), pixel(&after, 40, 40));
    }
    assert_ne!(pixel(&after, 40, 40), pixel(&after, 50, 40));
    for (x, y) in [(40, 28), (40, 52), (5, 40), (90, 40)] {
        assert_eq!(pixel(&after, x, y), pixel(&b, x, y));
    }
    // the same place again: the blocks lie where they lay
    run(&mut s, one);
    assert_eq!(pixel(&shown(&s), 45, 45), pixel(&after, 45, 45));
}

/// How far two pictures are apart on average, inside a box.
fn apart(a: &Bitmap, b: &Bitmap, (x0, y0, x1, y1): (usize, usize, usize, usize)) -> f64 {
    let mut sum = 0.0;
    for y in y0..y1 {
        for x in x0..x1 {
            for (p, q) in pixel(a, x, y).iter().zip(pixel(b, x, y)) {
                sum += (f64::from(*p) - f64::from(q)).abs();
            }
        }
    }
    sum / ((x1 - x0) * (y1 - y0) * 4) as f64
}

#[test]
fn erasing_brings_back_the_pattern_behind() {
    // stripes: a fill that only smears would lose them
    let px = (0..160 * 120)
        .flat_map(|i| {
            let (x, y) = (i % 160, i / 160);
            let light = if (x + y) / 6 % 2 == 0 { 210 } else { 90 };
            [light, light, 120, 255]
        })
        .collect();
    let clean = Bitmap::from_rgba(160, 120, px).unwrap();
    let mut spoiled = Session::from_bitmap(clean.try_clone().unwrap());
    run(
        &mut spoiled,
        r##"[{"op":"stroke","points":[[60,60],[100,60]],"width":8,"color":"#ff00ff"}]"##,
    );
    let hole = (56, 56, 104, 64);
    assert!(apart(&shown(&spoiled), &clean, hole) > 40.0);
    let erase = r#"[{"op":"erase","path":{"points":[[60,60],[100,60]],"width":14}}]"#;
    run(&mut spoiled, erase);
    let filled = shown(&spoiled);
    assert!(
        apart(&filled, &clean, hole) < 8.0,
        "{}",
        apart(&filled, &clean, hole)
    );
    assert_eq!(apart(&filled, &clean, (0, 0, 160, 50)), 0.0);

    // running it again gives the same picture, or undo and redo would change it
    spoiled.undo().unwrap();
    run(&mut spoiled, erase);
    assert_eq!(shown(&spoiled), filled);
}

#[test]
fn erasing_works_at_the_edge_and_refuses_the_whole_picture() {
    let mut s = Session::from_bitmap(flat(90, 60, [40, 90, 160, 255]));
    run(
        &mut s,
        r##"[{"op":"stroke","points":[[0,0]],"width":16,"color":"#ffffff"},
            {"op":"erase","region":{"x":-5,"y":-5,"width":16,"height":16}}]"##,
    );
    assert_eq!(pixel(&shown(&s), 0, 0), [40, 90, 160, 255]);
    assert_eq!(pixel(&shown(&s), 8, 3), [40, 90, 160, 255]);
    for bad in [
        r#"[{"op":"erase","region":{"x":0,"y":0,"width":90,"height":60}}]"#,
        r#"[{"op":"erase"}]"#,
        r#"[{"op":"erase","path":{"points":[[500,500]],"width":4}}]"#,
    ] {
        assert!(s.apply("bad", list(bad)).is_err(), "{bad}");
    }
}
