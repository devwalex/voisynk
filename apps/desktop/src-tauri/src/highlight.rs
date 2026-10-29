//! One reading's in-place highlighting: runs `voisynk-mac highlight` for as long as the reading is open, writes it the
//! text and then each spoken word (lines of JSON), and hands each of its answers to `on_state`.


use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::settings::{HighlightSettings, HighlightStyle};

/// Core's Range: from `start` up to `end` (not included), in UTF-16 units of the copied text.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Span {
    pub start: usize,
    pub end: usize,
}

/// What the session says, passed on to the panel as "highlight-state".
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum HighlightState {
    /// The words are found: the way, and how many words, of which how many weren't matched.
    Placed { way: String, words: usize, unmatched: usize },
    /// The words couldn't be placed; the session draws nothing.
    NotPlaced { reason: String },
    OnScreen,
    OffScreen,
    /// The text went away (the app quit, the window closed) or the helper stopped.
    Lost { reason: String },
}

/// The style part of a line: how the helper draws.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Style<'a> {
    kind: HighlightStyle,
    color: &'a str,
    sentence_band: bool,
}

fn style(settings: &HighlightSettings) -> serde_json::Value {
    serde_json::to_value(Style { kind: settings.style, color: &settings.color, sentence_band: settings.sentence_band })
        .unwrap_or_default()
}

/// The first line: the copied text and how to draw.
pub fn start_line(text: &str, settings: &HighlightSettings) -> String {
    json!({ "text": text, "style": style(settings) }).to_string()
}

/// The current word and sentence; None hides that part.
pub fn word_line(word: Option<Span>, sentence: Option<Span>) -> String {
    json!({ "word": word, "sentence": sentence }).to_string()
}

/// A change of style during the reading.
pub fn style_line(settings: &HighlightSettings) -> String {
    json!({ "style": style(settings) }).to_string()
}

#[derive(Deserialize)]
struct FailureJson {
    error: String,
}

/// One of the helper's lines: a state, or a failure to start (a missing permission), which means the words can't be
/// placed. None for anything else.
pub fn parse_line(line: &str) -> Option<HighlightState> {
    serde_json::from_str::<HighlightState>(line)
        .ok()
        .or_else(|| serde_json::from_str::<FailureJson>(line).ok().map(|failure| HighlightState::NotPlaced { reason: failure.error }))
}

/// A running session. Ending it (or dropping it) closes the helper's input: the helper clears the highlight, puts
/// back any switch it set, and exits.
pub struct HighlightSession {
    input: Option<ChildStdin>,
    ended: Arc<AtomicBool>,
}

impl HighlightSession {
    /// Start the helper at `helper` on `text`. `on_state` gets each of its answers, on another thread; a helper that
    /// stops before it's ended is Lost (or NotPlaced, if it never said whether it placed the words).
    pub fn start(helper: &Path, text: &str, settings: &HighlightSettings, on_state: impl Fn(HighlightState) + Send + 'static) -> Result<Self, String> {
        let mut child = Command::new(helper)
            .arg("highlight")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|err| format!("Could not run the macOS helper: {err}"))?;
        let output = child.stdout.take().ok_or("The macOS helper has no output")?;
        let mut session = HighlightSession { input: child.stdin.take(), ended: Arc::new(AtomicBool::new(false)) };
        session.write(&start_line(text, settings));
        let ended = session.ended.clone();
        thread::spawn(move || {
            let mut answered = false;
            let mut placed = false;
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                if let Some(state) = parse_line(&line) {
                    answered = true;
                    placed |= matches!(state, HighlightState::Placed { .. });
                    on_state(state);
                }
            }
            let _ = child.wait();
            if !ended.load(Ordering::SeqCst) {
                if placed {
                    on_state(HighlightState::Lost { reason: "the macOS helper stopped".into() });
                } else if !answered {
                    on_state(HighlightState::NotPlaced { reason: "the macOS helper stopped before answering".into() });
                }
            }
        });
        Ok(session)
    }

    /// The current word and sentence.
    pub fn word(&mut self, word: Option<Span>, sentence: Option<Span>) {
        self.write(&word_line(word, sentence));
    }

    /// The highlight settings changed.
    pub fn style(&mut self, settings: &HighlightSettings) {
        self.write(&style_line(settings));
    }

    /// End the session.
    pub fn end(mut self) {
        self.close();
    }

    fn close(&mut self) {
        self.ended.store(true, Ordering::SeqCst);
        self.input = None; // closing the pipe is the helper's end of input
    }

    /// Write a line; a helper that has stopped is already reported by the reading thread.
    fn write(&mut self, line: &str) {
        if let Some(input) = self.input.as_mut() {
            let _ = writeln!(input, "{line}").and_then(|()| input.flush());
        }
    }
}

impl Drop for HighlightSession {
    fn drop(&mut self) {
        self.close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    const STYLE: &str = r##"{"color":"#ffe066","kind":"fill","sentenceBand":true}"##;

    /// A stand-in helper: the shell script `body`, in its own folder (where it can keep a log), made executable.
    fn stand_in(name: &str, body: &str) -> std::path::PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("voisynk-highlight-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("helper");
        std::fs::write(&script, format!("#!/bin/sh\nDIR=$(dirname \"$0\")\n{body}")).unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        script
    }

    /// Start a session on `helper` whose answers arrive on the returned receiver.
    fn session(helper: &std::path::Path) -> (HighlightSession, mpsc::Receiver<HighlightState>) {
        let (sender, receiver) = mpsc::channel();
        let session = HighlightSession::start(helper, "Hello world", &HighlightSettings::default(), move |state| {
            let _ = sender.send(state);
        })
        .unwrap();
        (session, receiver)
    }

    fn next(receiver: &mpsc::Receiver<HighlightState>) -> HighlightState {
        receiver.recv_timeout(Duration::from_secs(5)).expect("an answer from the session")
    }

    #[test]
    fn writes_each_line() {
        assert_eq!(start_line("Hi", &HighlightSettings::default()), format!(r#"{{"style":{STYLE},"text":"Hi"}}"#));
        let word = Some(Span { start: 0, end: 5 });
        assert_eq!(word_line(word, Some(Span { start: 0, end: 11 })), r#"{"sentence":{"end":11,"start":0},"word":{"end":5,"start":0}}"#);
        assert_eq!(word_line(None, None), r#"{"sentence":null,"word":null}"#);
        assert_eq!(style_line(&HighlightSettings::default()), format!(r#"{{"style":{STYLE}}}"#));
    }

    #[test]
    fn reads_each_answer() {
        assert_eq!(
            parse_line(r#"{"state":"placed","unmatched":3,"way":"static text","words":212}"#),
            Some(HighlightState::Placed { way: "static text".into(), words: 212, unmatched: 3 })
        );
        assert_eq!(parse_line(r#"{"reason":"none","state":"notPlaced"}"#), Some(HighlightState::NotPlaced { reason: "none".into() }));
        assert_eq!(parse_line(r#"{"state":"onScreen"}"#), Some(HighlightState::OnScreen));
        assert_eq!(parse_line(r#"{"state":"offScreen"}"#), Some(HighlightState::OffScreen));
        assert_eq!(parse_line(r#"{"reason":"gone","state":"lost"}"#), Some(HighlightState::Lost { reason: "gone".into() }));
        // A failure to start (a missing permission) means the words can't be placed.
        assert_eq!(
            parse_line(r#"{"code":"accessibility","error":"Needs Accessibility."}"#),
            Some(HighlightState::NotPlaced { reason: "Needs Accessibility.".into() })
        );
        assert_eq!(parse_line("Segmentation fault"), None);
    }

    #[test]
    fn writes_the_text_then_the_words_and_passes_the_answers_on() {
        let helper = stand_in(
            "words",
            "read first\necho \"$first\" > \"$DIR/in.log\"\necho '{\"state\":\"placed\",\"unmatched\":0,\"way\":\"plain ranges\",\"words\":2}'\n\
             while read line; do echo \"$line\" >> \"$DIR/in.log\"; echo '{\"state\":\"onScreen\"}'; done\n",
        );
        let (mut session, answers) = session(&helper);
        assert_eq!(next(&answers), HighlightState::Placed { way: "plain ranges".into(), words: 2, unmatched: 0 });
        session.word(Some(Span { start: 0, end: 5 }), None);
        assert_eq!(next(&answers), HighlightState::OnScreen);
        session.end();
        let log = std::fs::read_to_string(helper.with_file_name("in.log")).unwrap();
        assert_eq!(log, format!("{}\n{}\n", start_line("Hello world", &HighlightSettings::default()), word_line(Some(Span { start: 0, end: 5 }), None)));
    }

    #[test]
    fn ending_is_not_losing() {
        let helper = stand_in("end", "read first\necho '{\"state\":\"placed\",\"unmatched\":0,\"way\":\"plain ranges\",\"words\":2}'\nwhile read line; do :; done\n");
        let (session, answers) = session(&helper);
        assert!(matches!(next(&answers), HighlightState::Placed { .. }));
        session.end();
        assert!(answers.recv_timeout(Duration::from_millis(500)).is_err(), "no answer after the end");
    }

    #[test]
    fn a_helper_that_stops_by_itself_is_lost() {
        let helper = stand_in("crash", "read first\necho '{\"state\":\"placed\",\"unmatched\":0,\"way\":\"plain ranges\",\"words\":2}'\nexit 1\n");
        let (_session, answers) = session(&helper);
        assert!(matches!(next(&answers), HighlightState::Placed { .. }));
        assert_eq!(next(&answers), HighlightState::Lost { reason: "the macOS helper stopped".into() });
    }

    #[test]
    fn a_helper_that_stops_before_answering_has_not_placed_the_words() {
        let helper = stand_in("silent", "exit 1\n");
        let (_session, answers) = session(&helper);
        assert_eq!(next(&answers), HighlightState::NotPlaced { reason: "the macOS helper stopped before answering".into() });
        let refused = stand_in("refused", "echo '{\"code\":\"accessibility\",\"error\":\"Needs Accessibility.\"}'\nexit 2\n");
        let (_session, answers) = session(&refused);
        assert_eq!(next(&answers), HighlightState::NotPlaced { reason: "Needs Accessibility.".into() });
        assert!(answers.recv_timeout(Duration::from_millis(500)).is_err(), "nothing more once it said why");
    }

    #[test]
    fn a_helper_that_cannot_start_is_an_error() {
        let missing = std::env::temp_dir().join("voisynk-no-such-helper");
        assert!(HighlightSession::start(&missing, "Hi", &HighlightSettings::default(), |_| {}).is_err());
    }
}
