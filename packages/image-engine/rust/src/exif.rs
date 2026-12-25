//! Camera data that is carried from the opened file to the saved one.

/// Blanks every small copy of the photo inside the camera data. It shows the picture as it was
/// shot: kept, it would bring back a face the user has just covered.
pub fn drop_thumbnails(exif: &mut [u8]) {
    blank_second_directory(exif);
    blank_embedded_jpegs(exif);
}

struct Tiff {
    big_endian: bool,
}

impl Tiff {
    fn bytes<const N: usize>(&self, data: &[u8], at: usize) -> Option<[u8; N]> {
        let mut b: [u8; N] = data.get(at..at.checked_add(N)?)?.try_into().ok()?;
        if self.big_endian {
            b.reverse();
        }
        Some(b)
    }

    fn u16(&self, data: &[u8], at: usize) -> Option<usize> {
        self.bytes(data, at).map(|b| u16::from_le_bytes(b) as usize)
    }

    fn u32(&self, data: &[u8], at: usize) -> Option<usize> {
        self.bytes(data, at).map(|b| u32::from_le_bytes(b) as usize)
    }
}

/// The second directory of the camera data describes the thumbnail.
fn blank_second_directory(exif: &mut [u8]) -> Option<()> {
    let tiff = Tiff {
        big_endian: match exif.get(..2)? {
            b"II" => false,
            b"MM" => true,
            _ => return None,
        },
    };
    let first = tiff.u32(exif, 4)?;
    let link = first + 2 + tiff.u16(exif, first)? * 12;
    let second = tiff.u32(exif, link)?;
    exif.get_mut(link..link + 4)?.fill(0);
    if second == 0 {
        return Some(());
    }
    let entries = tiff.u16(exif, second)?;
    let value = |exif: &[u8], tag: usize| {
        (0..entries)
            .map(|i| second + 2 + i * 12)
            .find(|at| tiff.u16(exif, *at) == Some(tag))
            .and_then(|at| tiff.u32(exif, at + 8))
    };
    // JPEG thumbnail, then uncompressed strips: where it starts and how long it is.
    for (start, length) in [(0x201, 0x202), (0x111, 0x117)] {
        if let (Some(from), Some(len)) = (value(exif, start), value(exif, length)) {
            let end = from.saturating_add(len).min(exif.len());
            if from < end {
                exif[from..end].fill(0);
            }
        }
    }
    Some(())
}

/// Makers keep further previews in places of their own, always as whole JPEG files.
fn blank_embedded_jpegs(exif: &mut [u8]) {
    let mut at = 0;
    while let Some(found) = exif[at..].windows(3).position(|w| w == [0xFF, 0xD8, 0xFF]) {
        let start = at + found;
        let mut depth = 0;
        let mut end = start;
        while end < exif.len() {
            match exif.get(end..end + 2) {
                Some([0xFF, 0xD8]) => depth += 1,
                Some([0xFF, 0xD9]) => depth -= 1,
                _ => {
                    end += 1;
                    continue;
                }
            }
            end += 2;
            if depth == 0 {
                break;
            }
        }
        exif[start..end].fill(0);
        at = end;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const THUMB: &[u8] = b"\xFF\xD8\xFF\xE0face\xFF\xD9";

    /// One entry in the first directory, then a second one that points at `thumb`.
    fn camera_data(big_endian: bool, thumb: &[u8], tags: (u16, u16)) -> Vec<u8> {
        let b16 = |v: u16| {
            if big_endian {
                v.to_be_bytes()
            } else {
                v.to_le_bytes()
            }
        };
        let b32 = |v: u32| {
            if big_endian {
                v.to_be_bytes()
            } else {
                v.to_le_bytes()
            }
        };
        let entry = |tag: u16, value: u32| [&b16(tag)[..], &b16(4), &b32(1), &b32(value)].concat();
        [
            if big_endian {
                &b"MM\0*"[..]
            } else {
                &b"II*\0"[..]
            },
            &b32(8),
            &b16(1),
            &entry(0x100, 4032),
            &b32(26),
            &b16(2),
            &entry(tags.0, 56),
            &entry(tags.1, thumb.len() as u32),
            &b32(0),
            thumb,
            b"GPS",
        ]
        .concat()
    }

    #[test]
    fn the_thumbnail_goes_and_the_rest_stays() {
        for big_endian in [false, true] {
            for (thumb, tags) in [(THUMB, (0x201, 0x202)), (&b"rawpixels"[..], (0x111, 0x117))] {
                let before = camera_data(big_endian, thumb, tags);
                let mut after = before.clone();
                drop_thumbnails(&mut after);
                assert_eq!(after.len(), before.len());
                assert!(!after.windows(4).any(|w| w == b"face" || w == b"pixe"));
                assert_eq!(after[..22], before[..22]);
                assert_eq!(after[22..26], [0; 4]);
                assert!(after.ends_with(b"GPS"));
            }
        }
    }

    #[test]
    fn previews_in_maker_data_go_even_when_nested_or_cut_short() {
        let nested = [
            b"maker",
            &b"\xFF\xD8\xFF\xE1"[..],
            THUMB,
            b"big\xFF\xD9lens",
        ]
        .concat();
        let mut data = nested.clone();
        drop_thumbnails(&mut data);
        assert_eq!(data[..5], *b"maker");
        assert_eq!(data[data.len() - 4..], *b"lens");
        assert!(data[5..data.len() - 4].iter().all(|b| *b == 0));

        let mut cut = [b"maker", &THUMB[..6]].concat();
        drop_thumbnails(&mut cut);
        assert_eq!(cut, b"maker\0\0\0\0\0\0");
    }

    #[test]
    fn broken_camera_data_does_not_panic() {
        let whole = camera_data(false, THUMB, (0x201, 0x202));
        for cut in 0..whole.len() {
            drop_thumbnails(&mut whole[..cut].to_vec());
            let mut wild = whole.clone();
            wild[cut] = 0xFF;
            drop_thumbnails(&mut wild);
        }
    }
}
