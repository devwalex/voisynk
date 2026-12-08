//! Runs the macOS helper (adapters/macos: voisynk-mac) and reads its one line of JSON. A run is stopped after 15 s,
//! so the app's "a reading is under way" flag can't stick.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::placement::Rect;

/// What `voisynk-mac selection` returns.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Selection {
    pub text: String,
    pub bounds: Option<Rect>,
    pub app: String,
    /// The app's process id: its highlight session works in that app.
    #[serde(default)]
    pub pid: Option<i32>,
}

/// What `voisynk-mac capture-text` returns.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Capture {
    pub text: String,
    /// Each word of `text` and where it is on the screen, for highlighting it there.
    #[serde(default)]
    pub words: Vec<CapturedWord>,
    /// The accurate pass got stuck or failed on this Mac and the fast one answered (false from an older helper).
    #[serde(default, rename = "fellBack")]
    pub fell_back: bool,
}

/// `voisynk-mac capture-text`'s arguments for `area` (screen points), with `--fast` to skip the accurate pass.
pub fn capture_args(area: &Rect, fast: bool) -> Vec<String> {
    let mut args = vec![
        "capture-text".to_string(),
        "--rect".to_string(),
        format!("{},{},{},{}", area.x, area.y, area.width, area.height),
    ];
    if fast {
        args.push("--fast".to_string());
    }
    args
}

/// A word of a capture's text: its start and end in the text (UTF-16 units) and its rectangles on the screen (two for
/// a word rejoined across a hyphen at a line end).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CapturedWord {
    pub start: usize,
    pub end: usize,
    pub rects: Vec<Rect>,
}

/// What `voisynk-mac warm-recognition` returns: how long the accurate text recognition took on a sample sentence.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Warm {
    pub seconds: f64,
}

/// How long the warm-up may take before it's stopped. The first time on a Mac, macOS prepares the accurate model,
/// which may be a download, and it seems to progress only while a process keeps waiting, so it gets a long time.
pub const WARM_LIMIT: Duration = Duration::from_secs(10 * 60);

/// How long a pick from screen waits for a running warm-up before it reads with the fast pass instead.
pub const PICK_WAIT: Duration = Duration::from_secs(60);

/// What `voisynk-mac permissions` returns.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Permissions {
    pub accessibility: bool,
    pub screen_recording: bool,
}

/// Why a helper command didn't give a result.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum HelperError {
    /// A permission is missing (exit code 2): `code` is "accessibility" or "screen-recording".
    Permission { code: String, error: String },
    Failed { error: String },
}

#[derive(Deserialize)]
struct FailureJson {
    error: String,
    code: Option<String>,
}

/// How long the helper may take before it's stopped (reading a selection takes well under a second).
const TIME_LIMIT: Duration = Duration::from_secs(15);

/// How many of the helper's last stderr lines a failure keeps for the log.
const STDERR_LINES: usize = 5;

/// Turn the helper's exit code (None: stopped by a signal) and output into its result.
pub fn parse<T: for<'de> Deserialize<'de>>(code: Option<i32>, stdout: &str, stderr: &str) -> Result<T, HelperError> {
    let line = stdout.trim();
    if code == Some(0) {
        return serde_json::from_str(line)
            .map_err(|err| HelperError::Failed { error: format!("The macOS helper gave an unexpected answer: {err}") });
    }
    match serde_json::from_str::<FailureJson>(line) {
        Ok(FailureJson { error, code: Some(permission) }) => Err(HelperError::Permission { code: permission, error }),
        Ok(FailureJson { error, code: None }) => Err(HelperError::Failed { error }),
        Err(_) => Err(HelperError::Failed { error: failure(code, line, stderr) }),
    }
}

/// How much of the helper's stdout a failure keeps for the log.
const STDOUT_BYTES: usize = 200;

/// What the helper said when it failed without its JSON: its stdout, else the end of its stderr, else how it ended.
/// An answer it printed before failing (a selection's or a capture's JSON) holds the text the user reads, which stays
/// out of the log, even when only its start came out: only its size is said. Other stdout is cut to its first 200 bytes.
fn failure(code: Option<i32>, stdout: &str, stderr: &str) -> String {
    if stdout.starts_with('{') || serde_json::from_str::<serde_json::Value>(stdout).is_ok() {
        return format!("The macOS helper failed with an answer of {} bytes", stdout.len());
    }
    if !stdout.is_empty() {
        let kept = crate::truncate(stdout, STDOUT_BYTES);
        return format!("The macOS helper failed: {kept}{}", if kept.len() < stdout.len() { "…" } else { "" });
    }
    let lines: Vec<&str> = stderr.lines().map(str::trim_end).filter(|line| !line.is_empty()).collect();
    if !lines.is_empty() {
        return format!("The macOS helper failed: {}", lines[lines.len().saturating_sub(STDERR_LINES)..].join("\n"));
    }
    match code {
        Some(code) => format!("The macOS helper failed (exit code {code})"),
        None => "The macOS helper failed (stopped by a signal)".into(),
    }
}

/// What a helper has written so far, filled by `collect`'s thread as it reads.
type Written = Arc<Mutex<Vec<u8>>>;

/// Read all of `output` on another thread (so a chatty helper can't fill a pipe and stall). What it has read so far
/// can be taken from the buffer at any time, which a stopped helper needs: a child it started may hold the pipe open,
/// so the thread may not end when the helper does.
fn collect(output: Option<impl Read + Send + 'static>) -> (thread::JoinHandle<()>, Written) {
    let written = Written::default();
    let kept = written.clone();
    let reader = thread::spawn(move || {
        let Some(mut output) = output else { return };
        let mut chunk = [0u8; 4096];
        while let Ok(read) = output.read(&mut chunk) {
            if read == 0 {
                break;
            }
            kept.lock().unwrap().extend_from_slice(&chunk[..read]);
        }
    });
    (reader, written)
}

/// The text a reader read, once it has ended.
fn text_of(written: &Written) -> String {
    String::from_utf8_lossy(&written.lock().unwrap()).into_owned()
}

/// What the windows say when the helper failed reading the selection, reading the screen, or checking permissions.
pub const SELECTION_FAILED: &str = "Couldn't get the selected text. Try again.";
pub const SCREEN_FAILED: &str = "Couldn't read the screen. Try again.";
pub const PERMISSIONS_FAILED: &str = "Couldn't check the permissions. Try again.";

/// Run the helper at `helper` with `args` and return its result; a helper still running after 15 s is killed. A
/// failure is said in plain words: `shown` (what the user was doing went wrong), with the helper's own words given to
/// `log` (the engine log). A missing permission is plain already (the helper's words), and so is a helper missing from
/// the app (paths.rs).
pub fn run<T: for<'de> Deserialize<'de>>(helper: &Result<PathBuf, String>, args: &[&str], shown: &str, log: &dyn Fn(&str)) -> Result<T, HelperError> {
    let path = helper.as_ref().map_err(|error| HelperError::Failed { error: error.clone() })?;
    attempt(path, args, TIME_LIMIT).map_err(|error| plainly(error, shown, args, log))
}

/// Run the helper at `helper` with `args`, stopping it after `limit`: its result, or its failure in its own words, for
/// the log. For work the user isn't waiting on (the warm-up), whose failure no window shows.
pub fn run_within<T: for<'de> Deserialize<'de>>(helper: &Result<PathBuf, String>, args: &[&str], limit: Duration) -> Result<T, HelperError> {
    let path = helper.as_ref().map_err(|error| HelperError::Failed { error: error.clone() })?;
    attempt(path, args, limit)
}

/// A helper failure for the windows: `shown` in place of the helper's words (a missing permission's are kept), which
/// go to `log`.
fn plainly(error: HelperError, shown: &str, args: &[&str], log: &dyn Fn(&str)) -> HelperError {
    match error {
        HelperError::Failed { error } => {
            log(&format!("The macOS helper ({}) failed: {error}", args.first().unwrap_or(&"")));
            HelperError::Failed { error: shown.into() }
        }
        permission => permission,
    }
}

/// How long to wait for a stopped helper's pipes to close, to read what it last said.
const LAST_WORDS_WAIT: Duration = Duration::from_secs(1);

/// Run the helper at `path` with `args`: its result, or its failure in its own words. A helper still running after
/// `limit` is killed, and what it had written to stderr is kept (the last `STDERR_LINES` lines) in the failure, so the
/// log says what it was doing.
fn attempt<T: for<'de> Deserialize<'de>>(path: &Path, args: &[&str], limit: Duration) -> Result<T, HelperError> {
    let mut child = Command::new(path)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|err| HelperError::Failed { error: format!("Could not run the macOS helper: {err}") })?;
    let (stdout_reader, stdout) = collect(child.stdout.take());
    let (stderr_reader, stderr) = collect(child.stderr.take());
    let deadline = Instant::now() + limit;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(20)),
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                // The reader ends once the pipe closes, but a process the helper started may hold it open: wait a
                // moment, then take what was read.
                let waited = Instant::now() + LAST_WORDS_WAIT;
                while !stderr_reader.is_finished() && Instant::now() < waited {
                    thread::sleep(Duration::from_millis(10));
                }
                let said = text_of(&stderr);
                let lines: Vec<&str> = said.lines().map(str::trim_end).filter(|line| !line.is_empty()).collect();
                let mut error = format!("The macOS helper didn't answer within {} s, so it was stopped", limit.as_secs());
                if !lines.is_empty() {
                    error.push_str(&format!(". Its last words: {}", lines[lines.len().saturating_sub(STDERR_LINES)..].join(" / ")));
                }
                return Err(HelperError::Failed { error });
            }
            Err(err) => return Err(HelperError::Failed { error: format!("Lost track of the macOS helper: {err}") }),
        }
    };
    let _ = stdout_reader.join();
    let _ = stderr_reader.join();
    parse(status.code(), &text_of(&stdout), &text_of(&stderr))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_selection_with_and_without_bounds() {
        let with: Selection = parse(
            Some(0),
            r#"{"app":"Safari","bounds":{"height":4,"width":3,"x":1,"y":2},"method":"accessibility","pid":42,"text":"Hi"}"#,
            "",
        )
        .unwrap();
        assert_eq!((with.bounds, with.pid), (Some(Rect { x: 1.0, y: 2.0, width: 3.0, height: 4.0 }), Some(42)));
        let without: Selection = parse(Some(0), r#"{"app":"Terminal","bounds":null,"method":"copy","pid":null,"text":""}"#, "").unwrap();
        assert_eq!((without.text.as_str(), without.bounds, without.pid), ("", None, None));
        // An older helper doesn't say the pid.
        let older: Selection = parse(Some(0), r#"{"app":"Terminal","bounds":null,"method":"copy","text":"Hi"}"#, "").unwrap();
        assert_eq!(older.pid, None);
    }

    #[test]
    fn reads_a_capture_with_its_words() {
        let capture: Capture = parse(
            Some(0),
            r#"{"lines":1,"text":"Hi","words":[{"end":2,"rects":[{"height":4,"width":3,"x":1,"y":2}],"start":0}]}"#,
            "",
        )
        .unwrap();
        let word = CapturedWord { start: 0, end: 2, rects: vec![Rect { x: 1.0, y: 2.0, width: 3.0, height: 4.0 }] };
        assert_eq!((capture.text.as_str(), capture.words), ("Hi", vec![word]));
        // An older helper doesn't give the words.
        let older: Capture = parse(Some(0), r#"{"lines":1,"text":"Hi"}"#, "").unwrap();
        assert!(older.words.is_empty());
    }

    #[test]
    fn reads_whether_a_capture_fell_back() {
        let fell_back: Capture = parse(Some(0), r#"{"fellBack":true,"lines":0,"text":"","words":[]}"#, "").unwrap();
        assert!(fell_back.fell_back);
        let accurate: Capture = parse(Some(0), r#"{"fellBack":false,"lines":0,"text":"","words":[]}"#, "").unwrap();
        assert!(!accurate.fell_back);
        // An older helper doesn't say.
        let older: Capture = parse(Some(0), r#"{"lines":1,"text":"Hi"}"#, "").unwrap();
        assert!(!older.fell_back);
    }

    #[test]
    fn asks_for_the_area_and_for_fast_when_set() {
        let area = Rect { x: 10.0, y: 20.5, width: 300.0, height: 40.0 };
        assert_eq!(capture_args(&area, false), ["capture-text", "--rect", "10,20.5,300,40"]);
        assert_eq!(capture_args(&area, true), ["capture-text", "--rect", "10,20.5,300,40", "--fast"]);
    }

    #[test]
    fn tells_a_missing_permission_from_other_failures() {
        let missing = parse::<Selection>(Some(2), r#"{"code":"accessibility","error":"Needs Accessibility."}"#, "");
        assert_eq!(missing, Err(HelperError::Permission { code: "accessibility".into(), error: "Needs Accessibility.".into() }));
        let failed = parse::<Selection>(Some(1), r#"{"error":"boom"}"#, "");
        assert_eq!(failed, Err(HelperError::Failed { error: "boom".into() }));
        assert!(matches!(parse::<Selection>(Some(1), "Segmentation fault", ""), Err(HelperError::Failed { .. })));
    }

    #[test]
    fn says_why_the_helper_failed_when_it_printed_nothing() {
        let crashed = parse::<Selection>(Some(1), "", "warning: one\nFatal error: no window server\n");
        assert_eq!(
            crashed,
            Err(HelperError::Failed { error: "The macOS helper failed: warning: one\nFatal error: no window server".into() })
        );
        let silent = parse::<Selection>(Some(3), "", "");
        assert_eq!(silent, Err(HelperError::Failed { error: "The macOS helper failed (exit code 3)".into() }));
    }

    #[test]
    fn reports_a_helper_stopped_by_a_signal() {
        // code None: killed by a signal (a crash, or the time limit), even if it printed an answer first
        let killed = parse::<Selection>(None, "", "");
        assert_eq!(killed, Err(HelperError::Failed { error: "The macOS helper failed (stopped by a signal)".into() }));
        let answered = parse::<Selection>(None, r#"{"app":"Safari","bounds":null,"method":"copy","text":"Hi"}"#, "");
        assert!(matches!(answered, Err(HelperError::Failed { .. })));
    }

    #[test]
    fn keeps_the_text_being_read_out_of_a_failure() {
        // It printed the selection, then crashed: the text the user reads isn't the failure's detail.
        let answer = r#"{"app":"Mail","bounds":null,"method":"copy","text":"Dear Sam, my account number is 1234"}"#;
        let Err(HelperError::Failed { error }) = parse::<Selection>(Some(1), answer, "") else { panic!("expected a failure") };
        assert_eq!(error, format!("The macOS helper failed with an answer of {} bytes", answer.len()));
        assert!(matches!(parse::<Selection>(None, answer, ""), Err(HelperError::Failed { error }) if !error.contains("Dear Sam")));
        // Only part of the answer came out before the crash: it isn't JSON, and it's still kept out.
        let cut = &answer[..70];
        let Err(HelperError::Failed { error }) = parse::<Selection>(None, cut, "") else { panic!("expected a failure") };
        assert_eq!(error, "The macOS helper failed with an answer of 70 bytes");
        // Other stdout is cut, at a character boundary.
        let Err(HelperError::Failed { error }) = parse::<Selection>(Some(1), &"é".repeat(150), "") else { panic!("expected a failure") };
        assert_eq!(error, format!("The macOS helper failed: {}…", "é".repeat(100)));
    }

    #[test]
    fn keeps_only_the_end_of_a_long_stderr() {
        let stderr: String = (1..=20).map(|n| format!("line {n}\n")).collect();
        let Err(HelperError::Failed { error }) = parse::<Selection>(Some(1), "", &stderr) else { panic!("expected a failure") };
        assert!(error.ends_with("line 16\nline 17\nline 18\nline 19\nline 20"), "{error}");
        assert!(!error.contains("line 15"), "{error}");
    }

    #[test]
    fn says_a_failure_in_plain_words_but_keeps_a_permissions() {
        let lines = std::sync::Mutex::new(Vec::<String>::new()); // the log
        let note = |line: &str| lines.lock().unwrap().push(line.into());
        let failed = HelperError::Failed { error: "The macOS helper failed: Fatal error: no window server".into() };
        assert_eq!(plainly(failed, SELECTION_FAILED, &["selection"], &note), HelperError::Failed { error: SELECTION_FAILED.into() });
        assert_eq!(*lines.lock().unwrap(), ["The macOS helper (selection) failed: The macOS helper failed: Fatal error: no window server"]);
        let missing = HelperError::Permission { code: "accessibility".into(), error: "Voisynk needs Accessibility permission to read selected text.".into() };
        assert_eq!(plainly(missing.clone(), SELECTION_FAILED, &["selection"], &note), missing);
        assert_eq!(lines.lock().unwrap().len(), 1, "nothing to log: it's plain already");
    }

    #[test]
    fn runs_the_helper_and_says_plainly_when_it_fails() {
        let lines = std::sync::Mutex::new(Vec::<String>::new()); // the log
        let note = |line: &str| lines.lock().unwrap().push(line.into());
        // A helper that fails without its JSON: its words go to the log, the window gets the plain sentence.
        let failed = run::<Selection>(&Ok(PathBuf::from("/usr/bin/false")), &["selection"], SELECTION_FAILED, &note);
        assert_eq!(failed, Err(HelperError::Failed { error: SELECTION_FAILED.into() }));
        assert_eq!(lines.lock().unwrap().last().unwrap(), "The macOS helper (selection) failed: The macOS helper failed (exit code 1)");
        let gone = run::<Capture>(&Ok(PathBuf::from("/nowhere/voisynk-mac")), &["capture-text"], SCREEN_FAILED, &note);
        assert_eq!(gone, Err(HelperError::Failed { error: SCREEN_FAILED.into() }));
        assert!(lines.lock().unwrap().last().unwrap().starts_with("The macOS helper (capture-text) failed: Could not run the macOS helper: "));
        // A helper missing from the app says so itself (plainly; a development build says how to build it).
        let missing = run::<Selection>(&Err("Part of Voisynk is missing. Install Voisynk again.".into()), &["selection"], SELECTION_FAILED, &note);
        assert_eq!(missing, Err(HelperError::Failed { error: "Part of Voisynk is missing. Install Voisynk again.".into() }));
        assert_eq!(lines.lock().unwrap().len(), 2);
    }

    /// A stand-in helper: a shell script with `body`.
    fn stand_in(name: &str, body: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("voisynk-helper-test-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("helper.sh");
        std::fs::write(&script, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        script
    }

    #[test]
    fn a_stopped_helper_leaves_its_last_words() {
        let script = stand_in(
            "words",
            "echo 'capture-text: taking the picture (10×10 pt)' >&2; echo 'capture-text: took the picture in 0.10 s (20×20 px)' >&2; echo 'capture-text: recognising the text' >&2; sleep 30",
        );
        let started = Instant::now();
        // 3 s, not 1: a busy test run can take over a second to start the script and let it write.
        let Err(HelperError::Failed { error }) = attempt::<Capture>(&script, &["capture-text"], Duration::from_secs(3)) else {
            panic!("a helper that sleeps should be stopped");
        };
        assert!(error.starts_with("The macOS helper didn't answer within 3 s, so it was stopped"), "{error}");
        assert!(error.contains("Its last words:"), "{error}");
        assert!(error.contains("recognising the text"), "{error}");
        // Its `sleep` still holds the pipe open; the wait for it is bounded.
        assert!(started.elapsed() < Duration::from_secs(8), "{:?}", started.elapsed());
    }

    #[test]
    fn a_stopped_helper_that_said_nothing_gets_the_plain_message() {
        let script = stand_in("silent", "sleep 30");
        let result = attempt::<Capture>(&script, &["capture-text"], Duration::from_secs(1));
        assert_eq!(result, Err(HelperError::Failed { error: "The macOS helper didn't answer within 1 s, so it was stopped".into() }));
    }

    #[test]
    fn reads_a_warm_up() {
        let warm: Warm = parse(Some(0), r#"{"seconds":28.4}"#, "").unwrap();
        assert_eq!(warm, Warm { seconds: 28.4 });
    }

    #[test]
    fn runs_the_helper_within_a_limit_and_keeps_its_own_words() {
        let answers = stand_in("warm", r#"echo '{"seconds":0.21}'"#);
        assert_eq!(run_within::<Warm>(&Ok(answers), &["warm-recognition"], Duration::from_secs(5)), Ok(Warm { seconds: 0.21 }));
        // A failure is in the helper's own words (for the log), not a window's sentence.
        let failed = run_within::<Warm>(&Ok(PathBuf::from("/usr/bin/false")), &["warm-recognition"], Duration::from_secs(5));
        assert_eq!(failed, Err(HelperError::Failed { error: "The macOS helper failed (exit code 1)".into() }));
        let missing = run_within::<Warm>(&Err("Part of Voisynk is missing.".into()), &["warm-recognition"], Duration::from_secs(5));
        assert_eq!(missing, Err(HelperError::Failed { error: "Part of Voisynk is missing.".into() }));
        let slow = stand_in("warm-slow", "sleep 30");
        let stopped = run_within::<Warm>(&Ok(slow), &["warm-recognition"], Duration::from_secs(1));
        assert_eq!(stopped, Err(HelperError::Failed { error: "The macOS helper didn't answer within 1 s, so it was stopped".into() }));
    }

    #[test]
    fn a_warm_up_gets_ten_minutes_and_a_pick_waits_a_minute_for_it() {
        assert_eq!(WARM_LIMIT, Duration::from_secs(600));
        assert_eq!(PICK_WAIT, Duration::from_secs(60));
    }

    #[test]
    fn reads_permissions() {
        let permissions: Permissions = parse(Some(0), r#"{"accessibility":true,"screenRecording":false}"#, "").unwrap();
        assert_eq!(permissions, Permissions { accessibility: true, screen_recording: false });
    }
}
