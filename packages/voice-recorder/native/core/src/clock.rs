//! Time, as the caller reads it.

/// One reading of the two clocks a recording needs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Now {
    /// Milliseconds on a clock that never goes back and **keeps counting while
    /// the computer sleeps**: `QueryInterruptTime` on Windows,
    /// `mach_continuous_time` on Apple systems, `CLOCK_BOOTTIME` on Linux and
    /// Android. Rust's `Instant` stands still during sleep on some of them.
    pub boot_ms: i64,
    /// Milliseconds since 1970. Only written down, and used to measure a break
    /// that a crash left behind; changing the computer's clock does no harm.
    pub wall_ms: i64,
}

impl Now {
    #[must_use]
    pub fn earlier(self, ms: i64) -> Now {
        Now {
            boot_ms: self.boot_ms - ms,
            wall_ms: self.wall_ms - ms,
        }
    }
}

/// `2026-12-20T05:30:00.123Z`
#[must_use]
pub fn to_iso(ms: i64) -> String {
    let (days, rest) = (ms.div_euclid(86_400_000), ms.rem_euclid(86_400_000));
    // Days to a date, with years that start in March (Howard Hinnant's method).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        rest / 3_600_000,
        rest / 60_000 % 60,
        rest / 1000 % 60,
        rest % 1000
    )
}

/// Reads back what [`to_iso`] wrote. Nothing else writes these fields.
#[must_use]
pub fn from_iso(text: &str) -> Option<i64> {
    if text.len() != 24 || !text.is_ascii() || !text.ends_with('Z') {
        return None;
    }
    let n = |from: usize, to: usize| text.get(from..to)?.parse::<i64>().ok();
    let (year, month, day) = (n(0, 4)?, n(5, 7)?, n(8, 10)?);
    if !(1..=12).contains(&month) {
        return None;
    }
    let y = year - i64::from(month <= 2);
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let mp = if month > 2 { month - 3 } else { month + 9 };
    let doy = (153 * mp + 2) / 5 + day - 1;
    let days = era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468;
    Some(
        days * 86_400_000
            + n(11, 13)? * 3_600_000
            + n(14, 16)? * 60_000
            + n(17, 19)? * 1000
            + n(20, 23)?,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_and_reads_dates() {
        assert_eq!(to_iso(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(to_iso(1_582_934_400_000), "2020-02-29T00:00:00.000Z");
        assert_eq!(to_iso(1_797_744_600_123), "2026-12-20T05:30:00.123Z");
        for ms in (0..4_000_000_000_000).step_by(123_456_789_011) {
            assert_eq!(from_iso(&to_iso(ms)), Some(ms));
        }
        for bad in [
            "",
            "2026-12-20",
            "2026-13-20T05:30:00.123Z",
            "가나다라마바사아",
        ] {
            assert_eq!(from_iso(bad), None);
        }
    }
}
