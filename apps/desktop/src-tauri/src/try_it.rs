//! A reading of Voisynk's own window: the helper refuses Voisynk's windows ("the text is in Voisynk itself"), so setup's
//! Try it sentence marks the spoken word itself. Rust sends setup the reading ("try-reading"), its words ("try-word") and
//! its end ("try-end"); setup answers whether the text is its sentence (try_it_answer), and the answer becomes the
//! highlight states the panel already understands. Spec: docs/superpowers/specs/2026-11-29-try-it-highlight-design.md.

use serde::Serialize;

use crate::highlight::{HighlightState, Span};

/// The reading setup is asked about: its highlight session, and how many words its text has (for the log's line).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TryItSession {
    pub session: u64,
    pub words: usize,
}

/// "try-reading": a reading of Voisynk's own window; setup answers whether `text` is in its sentence.
#[derive(Clone, Serialize)]
pub struct TryReading {
    pub session: u64,
    pub text: String,
}

/// "try-word": the spoken word and its sentence, as the panel sent them (spans in the copied text; null hides that part).
#[derive(Clone, Serialize)]
pub struct TryWord {
    pub session: u64,
    pub word: Option<Span>,
    pub sentence: Option<Span>,
}

/// "try-end": the reading's highlight ended (the panel closed, a new reading): setup clears its marks.
#[derive(Clone, Serialize)]
pub struct TryEnd {
    pub session: u64,
}

/// What the panel hears for a reading of Voisynk's own window with setup closed: as before, nothing can mark it.
pub fn in_voisynk() -> HighlightState {
    HighlightState::NotPlaced { reason: "the text is in Voisynk itself".into(), retrying: false }
}

/// What the panel hears once setup answered: found, the words are placed (setup marks them, with the page's selection
/// taken away) and on screen, so the bar stays; not found, they're not placed, so the panel shows in full.
pub fn answer_states(found: bool, words: usize) -> Vec<HighlightState> {
    if found {
        vec![
            HighlightState::Placed { way: "setup's own marks".into(), words, unmatched: 0, selection: "removed".into(), after: None },
            HighlightState::OnScreen,
        ]
    } else {
        vec![HighlightState::NotPlaced { reason: "the text isn't Try it's sentence".into(), retrying: false }]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn found_is_placed_by_setup_and_on_screen() {
        let placed = HighlightState::Placed { way: "setup's own marks".into(), words: 15, unmatched: 0, selection: "removed".into(), after: None };
        assert_eq!(answer_states(true, 15), vec![placed, HighlightState::OnScreen]);
    }

    #[test]
    fn not_found_is_not_placed() {
        assert_eq!(answer_states(false, 15), vec![HighlightState::NotPlaced { reason: "the text isn't Try it's sentence".into(), retrying: false }]);
    }

    #[test]
    fn with_setup_closed_it_is_not_placed_as_before() {
        assert_eq!(in_voisynk(), HighlightState::NotPlaced { reason: "the text is in Voisynk itself".into(), retrying: false });
    }
}
