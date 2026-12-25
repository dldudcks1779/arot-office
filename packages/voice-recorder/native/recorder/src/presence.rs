//! Whether the app is there, and bringing it back when it crashed. Pure: time
//! comes in, decisions go out.

/// How often it is started in a row before that is given up.
const TRIES: u32 = 3;
/// How long a start may take until the app is attached: slow disks, and a
/// virus scanner that looks at everything first.
const START_MS: i64 = 45_000;
/// The old one may still be leaving when its process is called gone.
const PAUSE_MS: i64 = 1_000;
/// The same when the system is said to end: it takes everything down by then, or
/// somebody has called it off.
const ENDING_MS: i64 = 60_000;
/// An app that is still there so much later outlived an end that was called off.
const CALLED_OFF_MS: i64 = 600_000;
/// An app that stayed for this long did not fail to start.
const STAYED_MS: i64 = 60_000;

#[derive(Debug, Default)]
pub struct Presence {
    /// The processes that are, or started as, the app.
    running: Vec<u32>,
    attached: usize,
    attached_at: i64,
    /// It said that it goes on purpose.
    left: bool,
    /// When it said that the system is about to end.
    ending_at: Option<i64>,
    last_gone: Option<u32>,
    gone_at: Option<i64>,
    tries: u32,
    tried_at: Option<i64>,
}

impl Presence {
    /// This process is the app. `true` when it is a new one to watch.
    pub fn is_app(&mut self, pid: u32) -> bool {
        let new = !self.running.contains(&pid);
        if new {
            self.running.push(pid);
        }
        new
    }

    pub fn process_gone(&mut self, pid: u32, now: i64) {
        self.running.retain(|p| *p != pid);
        self.last_gone = Some(pid);
        self.look(now);
    }

    pub fn attached(&mut self, now: i64) {
        if self.attached == 0 {
            self.attached_at = now;
        }
        self.attached += 1;
        self.left = false;
        self.gone_at = None;
    }

    /// `true` when that was the last one.
    pub fn detached(&mut self, now: i64) -> bool {
        self.attached = self.attached.saturating_sub(1);
        if self.attached == 0 && now - self.attached_at >= STAYED_MS {
            self.tries = 0;
            self.tried_at = None;
        }
        self.look(now);
        self.attached == 0
    }

    pub fn is_attached(&self) -> bool {
        self.attached > 0
    }

    /// The process that ended last.
    pub fn last_gone(&self) -> Option<u32> {
        self.last_gone
    }

    pub fn leaves(&mut self) {
        self.left = true;
    }

    pub fn system_is_ending(&mut self, now: i64) {
        self.ending_at = Some(now);
    }

    fn look(&mut self, now: i64) {
        if self.attached == 0 && self.running.is_empty() {
            self.gone_at.get_or_insert(now);
        }
    }

    /// `true`: start the app now.
    pub fn poll(&mut self, now: i64) -> bool {
        let Some(gone_at) = self.gone_at.filter(|_| !self.left) else {
            return false;
        };
        let ending = (self.ending_at).is_some_and(|t| gone_at - t < CALLED_OFF_MS);
        // Attached since the last try and gone again, or still on its way?
        let due = match self.tried_at {
            Some(t) if t >= gone_at => t + START_MS,
            _ => gone_at + if ending { ENDING_MS } else { PAUSE_MS },
        };
        if self.tries >= TRIES || now < due {
            return false;
        }
        self.tries += 1;
        self.tried_at = Some(now);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn starts(p: &mut Presence, from: i64, to: i64) -> Vec<i64> {
        (from..to).step_by(100).filter(|t| p.poll(*t)).collect()
    }

    fn app(pid: u32) -> Presence {
        let mut p = Presence::default();
        assert!(p.is_app(pid));
        p.attached(0);
        p
    }

    #[test]
    fn a_crash_brings_it_back_once_the_process_is_gone() {
        let mut p = app(7);
        assert!(!p.is_app(7));
        assert!(p.detached(100_000));
        // Cut off, but alive: it will attach again by itself.
        assert!(starts(&mut p, 100_000, 400_000).is_empty());
        p.process_gone(7, 400_000);
        assert_eq!(starts(&mut p, 400_000, 440_000), [401_000]);
        p.is_app(8);
        p.attached(440_000);
        assert!(starts(&mut p, 440_000, 900_000).is_empty());
    }

    #[test]
    fn leaving_on_purpose_is_no_crash() {
        let mut p = app(7);
        p.leaves();
        p.detached(100_000);
        p.process_gone(7, 100_100);
        assert!(starts(&mut p, 100_000, 900_000).is_empty());
        // Back by hand, and then it does crash.
        p.is_app(9);
        p.attached(900_000);
        p.detached(1_000_000);
        p.process_gone(9, 1_000_000);
        assert_eq!(starts(&mut p, 1_000_000, 1_020_000), [1_001_000]);
    }

    #[test]
    fn the_end_of_the_system_is_waited_for_and_can_be_called_off() {
        let mut p = app(7);
        p.system_is_ending(100_000);
        p.detached(103_000);
        p.process_gone(7, 103_000);
        assert_eq!(starts(&mut p, 103_000, 200_000), [163_000]);

        // Called off, and the app is still there. Hours later it crashes.
        let mut p = app(7);
        p.system_is_ending(100_000);
        assert!(starts(&mut p, 100_000, 9_000_000).is_empty());
        p.detached(9_000_000);
        p.process_gone(7, 9_000_000);
        assert_eq!(starts(&mut p, 9_000_000, 9_040_000), [9_001_000]);
    }

    #[test]
    fn three_tries_and_no_more() {
        let mut p = app(7);
        p.detached(100_000);
        p.process_gone(7, 100_000);
        assert_eq!(
            starts(&mut p, 100_000, 900_000),
            [101_000, 146_000, 191_000]
        );
    }

    #[test]
    fn one_that_comes_up_and_dies_at_once_counts_as_a_failed_try() {
        let mut p = app(7);
        p.detached(100_000);
        p.process_gone(7, 100_000);
        let mut t = 100_000;
        let mut tries = 0;
        for pid in 8..20 {
            let started = starts(&mut p, t, t + 5_000);
            tries += started.len();
            if started.is_empty() {
                break;
            }
            p.is_app(pid);
            p.attached(t + 5_000);
            p.detached(t + 8_000);
            p.process_gone(pid, t + 8_000);
            t += 8_000;
        }
        assert_eq!(tries, 3);
        assert!(starts(&mut p, t, t + 600_000).is_empty());
    }

    #[test]
    fn staying_for_a_while_starts_the_count_again() {
        let mut p = app(7);
        let mut t = 100_000;
        for pid in 8..14 {
            p.detached(t);
            p.process_gone(pid - 1, t);
            assert_eq!(starts(&mut p, t, t + 5_000).len(), 1);
            p.is_app(pid);
            p.attached(t + 5_000);
            t += 70_000;
        }
    }

    #[test]
    fn an_app_that_dies_before_it_attached_comes_back_too() {
        let mut p = Presence::default();
        p.is_app(7);
        p.process_gone(7, 500);
        assert_eq!(starts(&mut p, 0, 10_000), [1_500]);
    }

    #[test]
    fn a_second_app_process_keeps_it_from_starting_a_third() {
        let mut p = app(7);
        p.is_app(8);
        p.attached(10);
        assert!(!p.detached(100_000));
        p.process_gone(7, 100_000);
        assert!(starts(&mut p, 100_000, 300_000).is_empty());
    }
}
