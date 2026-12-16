//! Whether a pick from the screen is under way: from the picker showing until its capture has been read (or the pick
//! is cancelled). While it is, a reopen (macOS sends one when its screen-capture prompt is allowed) doesn't show
//! Settings, which would come in front of the text being picked.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

#[derive(Clone, Default)]
pub struct PickFlag(Arc<AtomicBool>);

/// Held while the pick is under way; dropping it ends that.
pub struct Raised(Arc<AtomicBool>);

impl PickFlag {
    pub fn raise(&self) -> Raised {
        self.0.store(true, Ordering::SeqCst);
        Raised(self.0.clone())
    }

    pub fn is_raised(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

impl Drop for Raised {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_raised_while_held() {
        let flag = PickFlag::default();
        assert!(!flag.is_raised());
        let raised = flag.raise();
        assert!(flag.is_raised());
        drop(raised);
        assert!(!flag.is_raised());
    }
}
