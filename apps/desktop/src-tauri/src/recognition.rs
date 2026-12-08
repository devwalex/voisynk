//! Whether the accurate text recognition is ready on this Mac. The first time it's asked, macOS prepares the accurate
//! model (a download or a local preparation; Apple doesn't say which), and that seems to progress only while a process
//! keeps waiting. Once ready, it stays ready for every process. So the app warms it up at launch, in a patient helper
//! of its own, and a pick from screen waits for that rather than reading with the fast pass, whose text is jumbled.
//! This holds only the warm-up's state; lib.rs runs the helper. It isn't kept across launches, so a macOS update that
//! resets the model is caught at the next launch.

use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

/// Where the warm-up is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Warmth {
    NotStarted,
    Warming,
    Ready,
    /// It didn't answer within the app's limit; the next pick starts another.
    TimedOut,
    /// It failed (the helper couldn't start, or answered with an error); the next pick starts another.
    Failed,
}

/// The warm-up's state, shared by the thread that runs it and the picks that wait for it.
pub struct Recognition {
    state: Mutex<Warmth>,
    changed: Condvar,
}

impl Recognition {
    pub fn new() -> Self {
        Recognition { state: Mutex::new(Warmth::NotStarted), changed: Condvar::new() }
    }

    /// Nothing panics while holding the lock, but a poisoned one still holds a good state.
    fn locked(&self) -> MutexGuard<'_, Warmth> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// NotStarted, TimedOut or Failed become Warming, and the answer is true: the caller starts a warm-up. While one
    /// is running, or once it's ready, the answer is false, so there's never a second accurate pass beside it.
    pub fn begin(&self) -> bool {
        let mut state = self.locked();
        match *state {
            Warmth::NotStarted | Warmth::TimedOut | Warmth::Failed => {
                *state = Warmth::Warming;
                true
            }
            Warmth::Warming | Warmth::Ready => false,
        }
    }

    /// Warming becomes `outcome` (Ready, TimedOut or Failed), and every waiting pick wakes.
    pub fn finish(&self, outcome: Warmth) {
        let mut state = self.locked();
        if *state == Warmth::Warming {
            *state = outcome;
        }
        self.changed.notify_all();
    }

    /// While a warm-up runs, waits for it at most `limit`; the state then. Any other state comes back at once.
    pub fn wait(&self, limit: Duration) -> Warmth {
        let state = self.locked();
        let (state, _) = self
            .changed
            .wait_timeout_while(state, limit, |state| *state == Warmth::Warming)
            .unwrap_or_else(PoisonError::into_inner);
        *state
    }

    pub fn state(&self) -> Warmth {
        *self.locked()
    }
}

/// How long a warm-up may take before the log says how long it took: a normal launch's takes well under a second, so
/// adds nothing.
const WORTH_SAYING: f64 = 2.0;

/// What a finished warm-up leaves, and what the log says of it (None: nothing worth saying). `answer`: the seconds it
/// took, or why it gave none; `elapsed`: how long the app waited for it, which tells one stopped at `limit` from one
/// that failed. Nothing here goes to a window or a report: the next pick simply tries again.
pub fn outcome(answer: Result<f64, String>, elapsed: Duration, limit: Duration) -> (Warmth, Option<String>) {
    match answer {
        Ok(seconds) if seconds >= WORTH_SAYING => (Warmth::Ready, Some(format!("Text recognition got ready in {seconds:.1} s"))),
        Ok(_) => (Warmth::Ready, None),
        Err(_) if elapsed >= limit => (
            Warmth::TimedOut,
            Some(format!(
                "Text recognition wasn't ready after {} minutes; the next pick from screen tries again",
                limit.as_secs() / 60
            )),
        ),
        Err(error) => (Warmth::Failed, Some(format!("Text recognition couldn't get ready: {error}"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::thread;
    use std::time::Instant;

    #[test]
    fn a_warm_up_that_answered_is_ready_and_logged_only_when_slow() {
        let limit = Duration::from_secs(600);
        assert_eq!(outcome(Ok(0.21), Duration::from_millis(400), limit), (Warmth::Ready, None));
        assert_eq!(outcome(Ok(1.99), Duration::from_secs(2), limit), (Warmth::Ready, None));
        assert_eq!(
            outcome(Ok(28.43), Duration::from_secs(29), limit),
            (Warmth::Ready, Some("Text recognition got ready in 28.4 s".into()))
        );
        assert_eq!(outcome(Ok(2.0), Duration::from_secs(2), limit), (Warmth::Ready, Some("Text recognition got ready in 2.0 s".into())));
    }

    #[test]
    fn a_warm_up_stopped_at_the_limit_timed_out() {
        let limit = Duration::from_secs(600);
        let stopped = Err("The macOS helper didn't answer within 600 s, so it was stopped".to_string());
        assert_eq!(
            outcome(stopped, Duration::from_secs(601), limit),
            (Warmth::TimedOut, Some("Text recognition wasn't ready after 10 minutes; the next pick from screen tries again".into()))
        );
    }

    #[test]
    fn a_warm_up_that_failed_before_the_limit_failed() {
        let limit = Duration::from_secs(600);
        assert_eq!(
            outcome(Err("Part of Voisynk is missing.".into()), Duration::from_millis(1), limit),
            (Warmth::Failed, Some("Text recognition couldn't get ready: Part of Voisynk is missing.".into()))
        );
    }

    #[test]
    fn begins_once_then_not_while_warming() {
        let recognition = Recognition::new();
        assert_eq!(recognition.state(), Warmth::NotStarted);
        assert!(recognition.begin());
        assert_eq!(recognition.state(), Warmth::Warming);
        assert!(!recognition.begin());
        assert_eq!(recognition.state(), Warmth::Warming);
    }

    #[test]
    fn doesnt_begin_once_ready() {
        let recognition = Recognition::new();
        assert!(recognition.begin());
        recognition.finish(Warmth::Ready);
        assert_eq!(recognition.state(), Warmth::Ready);
        assert!(!recognition.begin());
        assert_eq!(recognition.state(), Warmth::Ready);
    }

    #[test]
    fn begins_again_after_a_time_out_or_a_failure() {
        for outcome in [Warmth::TimedOut, Warmth::Failed] {
            let recognition = Recognition::new();
            assert!(recognition.begin());
            recognition.finish(outcome);
            assert_eq!(recognition.state(), outcome);
            assert!(recognition.begin());
            assert_eq!(recognition.state(), Warmth::Warming);
        }
    }

    #[test]
    fn a_wait_ends_when_the_warm_up_finishes() {
        let recognition = Arc::new(Recognition::new());
        assert!(recognition.begin());
        let warming = Arc::clone(&recognition);
        let warm_up = thread::spawn(move || {
            thread::sleep(Duration::from_millis(100));
            warming.finish(Warmth::Ready);
        });
        let started = Instant::now();
        assert_eq!(recognition.wait(Duration::from_secs(10)), Warmth::Ready);
        assert!(started.elapsed() < Duration::from_secs(5), "waited {:?}", started.elapsed());
        warm_up.join().unwrap();
    }

    #[test]
    fn a_wait_gives_up_at_its_limit() {
        let recognition = Recognition::new();
        assert!(recognition.begin());
        let started = Instant::now();
        assert_eq!(recognition.wait(Duration::from_millis(100)), Warmth::Warming);
        assert!(started.elapsed() >= Duration::from_millis(100));
    }

    #[test]
    fn a_wait_ends_at_once_when_no_warm_up_runs() {
        for outcome in [Warmth::Ready, Warmth::TimedOut, Warmth::Failed] {
            let recognition = Recognition::new();
            assert!(recognition.begin());
            recognition.finish(outcome);
            let started = Instant::now();
            assert_eq!(recognition.wait(Duration::from_secs(10)), outcome);
            assert!(started.elapsed() < Duration::from_secs(1));
        }
        let never_started = Recognition::new();
        let started = Instant::now();
        assert_eq!(never_started.wait(Duration::from_secs(10)), Warmth::NotStarted);
        assert!(started.elapsed() < Duration::from_secs(1));
    }
}
