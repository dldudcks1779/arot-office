use std::{fmt, io};

pub type Result<T> = std::result::Result<T, Error>;

/// What went wrong, without naming the file: these reach logs.
#[derive(Debug)]
pub enum Error {
    /// Reading or writing failed.
    Io(io::Error),
    /// Not a sound format that can be opened.
    Unsupported,
    /// AAC: only the system's decoder can read it.
    NeedsPlatform,
    /// The right kind of file, but nothing can be taken from it.
    Damaged,
    /// Longer than [`crate::formats::MAX_SECONDS`].
    TooLong,
    /// The session was finished, or written by a newer version.
    Closed,
    /// A recorder or a recovery is at work in this folder.
    InUse,
    /// Another program, such as a virus scanner, keeps a file of the folder to
    /// itself. Trying again later helps.
    Locked,
}

impl Error {
    /// A reader's error on bytes that came from somewhere else: running out of
    /// them, or a size that makes no sense, is damage and not a failing disk.
    pub(crate) fn reading(e: io::Error) -> Self {
        match e.kind() {
            io::ErrorKind::UnexpectedEof
            | io::ErrorKind::InvalidData
            | io::ErrorKind::InvalidInput => Error::Damaged,
            _ => Error::Io(e),
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            // The kind only: the message of an error can carry a path.
            Error::Io(e) => write!(f, "reading or writing failed: {}", e.kind()),
            Error::Unsupported => f.write_str("this sound format cannot be opened"),
            Error::NeedsPlatform => f.write_str("this sound needs the system's decoder"),
            Error::Damaged => f.write_str("the sound is damaged"),
            Error::TooLong => f.write_str("the sound is too long"),
            Error::Closed => f.write_str("the recording cannot be continued"),
            Error::InUse => f.write_str("the recording is being written"),
            Error::Locked => f.write_str("another program holds a file of the recording"),
        }
    }
}

impl std::error::Error for Error {}

impl From<io::Error> for Error {
    fn from(e: io::Error) -> Self {
        Error::Io(e)
    }
}
