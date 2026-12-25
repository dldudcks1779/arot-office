//! A run of bytes inside a file. Sounds lie uncompressed inside a note's ZIP,
//! so they are read where they are.

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;

pub struct Span {
    file: File,
    start: u64,
    len: u64,
    at: u64,
}

impl Span {
    /// The whole file when `part` is `None`.
    pub fn open(path: &Path, part: Option<(u64, u64)>) -> io::Result<Self> {
        Self::new(File::open(path)?, part)
    }

    pub fn new(mut file: File, part: Option<(u64, u64)>) -> io::Result<Self> {
        let size = file.metadata()?.len();
        let (start, len) = part.unwrap_or((0, size));
        if start.checked_add(len).is_none_or(|end| end > size) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        file.seek(SeekFrom::Start(start))?;
        Ok(Self {
            file,
            start,
            len,
            at: 0,
        })
    }
}

impl Read for Span {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let left = self.len.saturating_sub(self.at);
        let want = buf.len().min(usize::try_from(left).unwrap_or(usize::MAX));
        let n = self.file.read(&mut buf[..want])?;
        self.at += n as u64;
        Ok(n)
    }
}

impl Seek for Span {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let target = match to {
            SeekFrom::Start(n) => Some(n),
            SeekFrom::Current(n) => self.at.checked_add_signed(n),
            SeekFrom::End(n) => self.len.checked_add_signed(n),
        };
        let place = target.and_then(|t| Some((t, t.checked_add(self.start)?)));
        let Some((target, in_file)) = place else {
            return Err(io::ErrorKind::InvalidInput.into());
        };
        self.file.seek(SeekFrom::Start(in_file))?;
        self.at = target;
        Ok(target)
    }
}
