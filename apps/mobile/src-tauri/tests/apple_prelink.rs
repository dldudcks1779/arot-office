//! The one bit `apple_prelink.rs` sets in an object for the iPhone. What it is for
//! needs a Mac: `ios-unwind-check`.

#[allow(dead_code)]
#[path = "../apple_prelink.rs"]
mod apple_prelink;

use apple_prelink::weaken;

/// A Mach-O object with nothing but these symbols: name, `n_type`, `n_desc`.
fn object(symbols: &[(&str, u8, u16)]) -> Vec<u8> {
    let mut names = vec![0];
    let mut table = Vec::new();
    for (name, kind, flags) in symbols {
        table.extend_from_slice(&(names.len() as u32).to_le_bytes());
        table.extend_from_slice(&[*kind, 1]);
        table.extend_from_slice(&flags.to_le_bytes());
        table.extend_from_slice(&[0; 8]);
        names.extend_from_slice(name.as_bytes());
        names.push(0);
    }
    let words = [
        // The header: magic, two for the processor, an object, one command.
        0xfeed_facf_u32,
        0,
        0,
        1,
        1,
        24,
        0,
        0,
        // LC_SYMTAB: its length, where the symbols are and how many, the names.
        2,
        24,
        56,
        symbols.len() as u32,
        56 + table.len() as u32,
        names.len() as u32,
    ];
    let mut bytes: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
    bytes.extend(table);
    bytes.extend(names);
    bytes
}

#[test]
fn only_the_shown_definition_becomes_weak() {
    // Its debugging entry, and a longer name.
    let around = [("_it", 0x24, 0), ("_it_too", 0x0f, 0)];
    let all = |flags| object(&[around[0], ("_it", 0x0f, flags), around[1]]);
    let mut bytes = all(0x0010);
    weaken(&mut bytes, "_it").unwrap();
    assert_eq!(bytes, all(0x0090));
}

#[test]
fn an_object_without_exactly_one_is_refused() {
    for symbols in [
        &[][..],
        // Hidden, only used, twice.
        &[("_it", 0x1e, 0)],
        &[("_it", 0x01, 0)],
        &[("_it", 0x0f, 0), ("_it", 0x0f, 0)],
    ] {
        assert!(weaken(&mut object(symbols), "_it").is_err(), "{symbols:?}");
    }
    let whole = object(&[("_it", 0x0f, 0)]);
    for length in 0..whole.len() - 1 {
        assert!(weaken(&mut whole[..length].to_vec(), "_it").is_err());
    }
    assert!(weaken(&mut b"!<arch>\n".repeat(20), "_it").is_err());
}
