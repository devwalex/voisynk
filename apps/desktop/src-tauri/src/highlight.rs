//! One reading's in-place highlighting: runs `voisynk-mac highlight` for as long as the reading is open, writes it the
//! text and then each spoken word (lines of JSON), and hands each of its answers to `on_state`.

use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::helper::CapturedWord;
use crate::placement::Rect;
use crate::settings::{HighlightSettings, HighlightStyle};

/// Core's Range: from `start` up to `end` (not included), in UTF-16 units of the copied text.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Span {
    pub start: usize,
    pub end: usize,
}

/// What the session says.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum HighlightState {
    /// The words are found: the way, and how many words, of which how many weren't matched; how taking the app's
    /// selection away went ("removed with ←", "kept (why)"), so its colour doesn't mix with the word's.
    Placed {
        way: String,
        words: usize,
        unmatched: usize,
        #[serde(default)]
        selection: String,
        /// Placed after the start, this many seconds in (the session kept trying); None at the start.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        after: Option<f64>,
    },
    /// The words couldn't be placed; the session draws nothing. `retrying`: not placed at the start, and the session
    /// keeps trying for a while (a late Placed may follow).
    NotPlaced {
        reason: String,
        #[serde(default)]
        retrying: bool,
    },
    OnScreen,
    OffScreen,
    /// The text went away (the app quit, the window closed) or the helper stopped.
    Lost { reason: String },
    /// The user ⌥-clicked this word of the copied text in the app: the panel reads from there.
    Clicked { word: Span },
    /// An ⌥-click the helper left to the app, and why.
    ClickMissed { reason: String },
}

/// A state for the panel ("highlight-state"), with the session it's about: the panel ignores another reading's.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HighlightEvent {
    pub session: u64,
    #[serde(flatten)]
    pub state: HighlightState,
}

/// The style part of a line: how the helper draws.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Style<'a> {
    kind: HighlightStyle,
    color: &'a str,
    sentence_band: bool,
}

fn style_value(settings: &HighlightSettings) -> serde_json::Value {
    serde_json::to_value(Style { kind: settings.style, color: &settings.color, sentence_band: settings.sentence_band })
        .unwrap_or_default()
}

/// The first line: the copied text, how to draw, and the app it was copied from (None: the app in front).
pub fn start_line(text: &str, settings: &HighlightSettings, pid: Option<i32>) -> String {
    json!({ "text": text, "style": style_value(settings), "pid": pid }).to_string()
}

/// A screen pick's first line: the picked box, the words text recognition found in it, and how to draw.
pub fn screen_start_line(area: Rect, words: &[CapturedWord], settings: &HighlightSettings) -> String {
    json!({ "area": area, "words": words, "style": style_value(settings) }).to_string()
}

/// The current word and sentence; None hides that part.
pub fn word_line(word: Option<Span>, sentence: Option<Span>) -> String {
    json!({ "word": word, "sentence": sentence }).to_string()
}

/// A change of style during the reading.
pub fn style_line(settings: &HighlightSettings) -> String {
    json!({ "style": style_value(settings) }).to_string()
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
        .or_else(|| {
            serde_json::from_str::<FailureJson>(line)
                .ok()
                .map(|failure| HighlightState::NotPlaced { reason: failure.error, retrying: false })
        })
}

/// A running session. Its lines go through a writer thread, so a busy helper never blocks the caller. Ending it (or
/// dropping it) closes the helper's input: the helper clears the highlight, puts back any switch it set, and exits.
pub struct HighlightSession {
    lines: Option<mpsc::Sender<String>>,
    ended: Arc<AtomicBool>,
    exited: Option<mpsc::Receiver<()>>,
}

/// A session being ended, whose helper may still be clearing up.
pub struct Ending {
    exited: Option<mpsc::Receiver<()>>,
}

impl Ending {
    /// Wait up to `limit` for the helper to exit (having cleared the highlight and put back any switch); whether it
    /// did.
    pub fn wait(self, limit: Duration) -> bool {
        self.exited.is_none_or(|exited| !matches!(exited.recv_timeout(limit), Err(RecvTimeoutError::Timeout)))
    }
}

impl HighlightSession {
    /// Start the helper at `helper` with `first_line` (`start_line` for a selection, `screen_start_line` for a screen
    /// pick). `on_state` gets each of its answers, on another thread; a helper that stops before it's ended is Lost
    /// (or NotPlaced, if it never said whether it placed the words).
    pub fn start(helper: &Path, first_line: String, on_state: impl Fn(HighlightState) + Send + 'static) -> Result<Self, String> {
        let mut child = Command::new(helper)
            .arg("highlight")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|err| format!("Could not run the macOS helper: {err}"))?;
        let (Some(mut input), Some(output)) = (child.stdin.take(), child.stdout.take()) else {
            let _ = child.kill();
            let _ = child.wait();
            return Err("The macOS helper has no input or output".into());
        };
        let (lines, queue) = mpsc::channel::<String>();
        thread::spawn(move || {
            // Ends when the session is ended (the sender dropped), which drops `input`: the helper's end of input.
            for line in queue {
                if writeln!(input, "{line}").and_then(|()| input.flush()).is_err() {
                    break; // the helper has stopped: the reading thread reports it
                }
            }
        });
        let _ = lines.send(first_line);
        let ended = Arc::new(AtomicBool::new(false));
        let (exit_signal, exited) = mpsc::channel();
        let ended_for_reader = ended.clone();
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
            if !ended_for_reader.load(Ordering::SeqCst) {
                if placed {
                    on_state(HighlightState::Lost { reason: "the macOS helper stopped".into() });
                } else if !answered {
                    on_state(HighlightState::NotPlaced { reason: "the macOS helper stopped before answering".into(), retrying: false });
                }
            }
            let _ = exit_signal.send(());
        });
        Ok(HighlightSession { lines: Some(lines), ended, exited: Some(exited) })
    }

    /// The current word and sentence.
    pub fn word(&self, word: Option<Span>, sentence: Option<Span>) {
        self.write(word_line(word, sentence));
    }

    /// The highlight settings changed.
    pub fn style(&self, settings: &HighlightSettings) {
        self.write(style_line(settings));
    }

    /// End the session; the returned `Ending` can wait for the helper to finish clearing up.
    pub fn end(mut self) -> Ending {
        self.close();
        Ending { exited: self.exited.take() }
    }

    fn close(&mut self) {
        self.ended.store(true, Ordering::SeqCst);
        self.lines = None; // the writer thread ends and closes the helper's input
    }

    fn write(&self, line: String) {
        if let Some(lines) = &self.lines {
            let _ = lines.send(line);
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

    /// The tests that run helpers take turns. On macOS a pipe is made close-on-exec in a second step, so a helper
    /// started by another test in between inherits this one's output pipe, and its end then waits for that helper.
    fn one_at_a_time() -> std::sync::MutexGuard<'static, ()> {
        static TURN: std::sync::Mutex<()> = std::sync::Mutex::new(());
        TURN.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Start a session on `helper` whose answers arrive on the returned receiver.
    fn session(helper: &std::path::Path) -> (HighlightSession, mpsc::Receiver<HighlightState>) {
        let (sender, receiver) = mpsc::channel();
        let session = HighlightSession::start(helper, start_line("Hello world", &HighlightSettings::default(), None), move |state| {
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
        assert_eq!(start_line("Hi", &HighlightSettings::default(), None), format!(r#"{{"pid":null,"style":{STYLE},"text":"Hi"}}"#));
        assert_eq!(start_line("Hi", &HighlightSettings::default(), Some(668)), format!(r#"{{"pid":668,"style":{STYLE},"text":"Hi"}}"#));
        let area = Rect { x: 10.0, y: 20.0, width: 400.0, height: 100.0 };
        let words = [CapturedWord { start: 0, end: 2, rects: vec![Rect { x: 12.0, y: 24.0, width: 30.0, height: 20.0 }] }];
        assert_eq!(
            screen_start_line(area, &words, &HighlightSettings::default()),
            format!(r#"{{"area":{{"height":100.0,"width":400.0,"x":10.0,"y":20.0}},"style":{STYLE},"words":[{{"end":2,"rects":[{{"height":20.0,"width":30.0,"x":12.0,"y":24.0}}],"start":0}}]}}"#)
        );
        let word = Some(Span { start: 0, end: 5 });
        assert_eq!(word_line(word, Some(Span { start: 0, end: 11 })), r#"{"sentence":{"end":11,"start":0},"word":{"end":5,"start":0}}"#);
        assert_eq!(word_line(None, None), r#"{"sentence":null,"word":null}"#);
        assert_eq!(style_line(&HighlightSettings::default()), format!(r#"{{"style":{STYLE}}}"#));
    }

    #[test]
    fn reads_each_answer() {
        assert_eq!(
            parse_line(r#"{"selection":"removed with ←","state":"placed","unmatched":3,"way":"static text","words":212}"#),
            Some(HighlightState::Placed { way: "static text".into(), words: 212, unmatched: 3, selection: "removed with ←".into(), after: None })
        );
        assert_eq!(parse_line(r#"{"reason":"none","state":"notPlaced"}"#), Some(HighlightState::NotPlaced { reason: "none".into(), retrying: false }));
        assert_eq!(
            parse_line(r#"{"state":"clicked","word":{"end":17,"start":12}}"#),
            Some(HighlightState::Clicked { word: Span { start: 12, end: 17 } })
        );
        assert_eq!(
            parse_line(r#"{"reason":"no word of the text there","state":"clickMissed"}"#),
            Some(HighlightState::ClickMissed { reason: "no word of the text there".into() })
        );
        assert_eq!(parse_line(r#"{"state":"onScreen"}"#), Some(HighlightState::OnScreen));
        assert_eq!(parse_line(r#"{"state":"offScreen"}"#), Some(HighlightState::OffScreen));
        assert_eq!(parse_line(r#"{"reason":"gone","state":"lost"}"#), Some(HighlightState::Lost { reason: "gone".into() }));
        // A failure to start (a missing permission) means the words can't be placed.
        assert_eq!(
            parse_line(r#"{"code":"accessibility","error":"Needs Accessibility."}"#),
            Some(HighlightState::NotPlaced { reason: "Needs Accessibility.".into(), retrying: false })
        );
        assert_eq!(parse_line("Segmentation fault"), None);
    }

    #[test]
    fn reads_a_late_placing_and_a_not_placed_yet() {
        assert_eq!(
            parse_line(r#"{"after":4.25,"selection":"kept","state":"placed","unmatched":0,"way":"w","words":5}"#),
            Some(HighlightState::Placed { way: "w".into(), words: 5, unmatched: 0, selection: "kept".into(), after: Some(4.25) })
        );
        assert_eq!(
            parse_line(r#"{"reason":"x","retrying":true,"state":"notPlaced"}"#),
            Some(HighlightState::NotPlaced { reason: "x".into(), retrying: true })
        );
    }

    #[test]
    fn writes_the_text_then_the_words_and_passes_the_answers_on() {
        let _turn = one_at_a_time();
        let helper = stand_in(
            "words",
            "read first\necho \"$first\" > \"$DIR/in.log\"\necho '{\"state\":\"placed\",\"unmatched\":0,\"way\":\"plain ranges\",\"words\":2}'\n\
             while read line; do echo \"$line\" >> \"$DIR/in.log\"; echo '{\"state\":\"onScreen\"}'; done\n",
        );
        let (session, answers) = session(&helper);
        assert_eq!(next(&answers), HighlightState::Placed { way: "plain ranges".into(), words: 2, unmatched: 0, selection: String::new(), after: None });
        session.word(Some(Span { start: 0, end: 5 }), None);
        assert_eq!(next(&answers), HighlightState::OnScreen);
        session.end();
        let log = std::fs::read_to_string(helper.with_file_name("in.log")).unwrap();
        assert_eq!(log, format!("{}\n{}\n", start_line("Hello world", &HighlightSettings::default(), None), word_line(Some(Span { start: 0, end: 5 }), None)));
    }

    #[test]
    fn ending_is_not_losing_and_can_be_waited_for() {
        let _turn = one_at_a_time();
        // The helper takes a moment to clear up after its input closes.
        let helper = stand_in("end", "read first\necho '{\"state\":\"placed\",\"unmatched\":0,\"way\":\"plain ranges\",\"words\":2}'\nwhile read line; do :; done\nsleep 0.3\n");
        let (session, answers) = session(&helper);
        assert!(matches!(next(&answers), HighlightState::Placed { .. }));
        assert!(session.end().wait(Duration::from_secs(5)), "the helper exited");
        assert!(answers.try_recv().is_err(), "no answer after the end");
    }

    #[test]
    fn waiting_for_an_end_has_a_limit() {
        let _turn = one_at_a_time();
        let helper = stand_in("slow", "read first\nwhile read line; do :; done\nsleep 2\n");
        let (session, _answers) = session(&helper);
        assert!(!session.end().wait(Duration::from_millis(200)), "still clearing up");
    }

    #[test]
    fn a_state_for_the_panel_names_its_session() {
        let event = HighlightEvent { session: 3, state: HighlightState::OffScreen };
        assert_eq!(serde_json::to_string(&event).unwrap(), r#"{"session":3,"state":"offScreen"}"#);
        let clicked = HighlightEvent { session: 3, state: HighlightState::Clicked { word: Span { start: 12, end: 17 } } };
        assert_eq!(serde_json::to_string(&clicked).unwrap(), r#"{"session":3,"state":"clicked","word":{"start":12,"end":17}}"#);
    }

    #[test]
    fn a_helper_that_stops_by_itself_is_lost() {
        let _turn = one_at_a_time();
        let helper = stand_in("crash", "read first\necho '{\"state\":\"placed\",\"unmatched\":0,\"way\":\"plain ranges\",\"words\":2}'\nexit 1\n");
        let (_session, answers) = session(&helper);
        assert!(matches!(next(&answers), HighlightState::Placed { .. }));
        assert_eq!(next(&answers), HighlightState::Lost { reason: "the macOS helper stopped".into() });
    }

    #[test]
    fn a_helper_that_stops_before_answering_has_not_placed_the_words() {
        let _turn = one_at_a_time();
        let helper = stand_in("silent", "exit 1\n");
        let (_session, answers) = session(&helper);
        assert_eq!(next(&answers), HighlightState::NotPlaced { reason: "the macOS helper stopped before answering".into(), retrying: false });
        let refused = stand_in("refused", "echo '{\"code\":\"accessibility\",\"error\":\"Needs Accessibility.\"}'\nexit 2\n");
        let (session, answers) = session(&refused);
        assert_eq!(next(&answers), HighlightState::NotPlaced { reason: "Needs Accessibility.".into(), retrying: false });
        assert!(session.end().wait(Duration::from_secs(5)));
        assert!(answers.try_recv().is_err(), "nothing more once it said why");
    }

    #[test]
    fn a_helper_that_cannot_start_is_an_error() {
        let _turn = one_at_a_time();
        let missing = std::env::temp_dir().join("voisynk-no-such-helper");
        assert!(HighlightSession::start(&missing, start_line("Hi", &HighlightSettings::default(), None), |_| {}).is_err());
    }
}
