//! Report this problem: when something goes wrong that shouldn't, the person can send a report to Sentry, and sees all
//! of it first. A reportable failure is logged as a problem (`Reports::keep`), which notes where the log ended right
//! after it; a report is built from the log up to there, cleaned of anything the person read (`clean`), and holds the
//! plain message, its detail, the lines, the versions and the person's note. Nothing is sent unless they click Send.
//! A build without the Sentry key (VOISYNK_SENTRY_DSN, read when the app is built) keeps no problems and can't report.

use std::collections::VecDeque;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{mpsc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::download::{self, Failure};
use crate::setup;

/// What a reportable problem is: it groups reports in Sentry (their fingerprint) and labels them. Each reportable
/// message is given its kind where it's written; a message without one can't be reported.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Kind {
    EngineStopped,
    EngineStart,
    EngineSetup,
    EngineRemoveOld,
    MissingPart,
    EngineRead,
    AudioPlay,
    CacheRead,
    CacheClear,
    Voices,
    VoiceDownload,
    UpdateVerify,
    UpdateGet,
    HelperSelection,
    HelperScreen,
    HelperPermissions,
    SettingsLoad,
    VoiceStatus,
    LaunchAtLogin,
    Crash,
}

impl Kind {
    /// Its name in reports: "engine-stopped", …
    pub fn name(self) -> String {
        serde_json::to_value(self).ok().and_then(|name| name.as_str().map(String::from)).unwrap_or_default()
    }
}

/// The kind of a setup or download failure (download::Failure), which reaches the windows as one of a few messages,
/// each written once as a constant: only these three can be reported. Any other (the disk full, the internet out of
/// reach, or a message added later) can't be until it's added here.
pub fn failure_kind(shown: &str) -> Option<Kind> {
    match shown {
        setup::SETUP_FAILED => Some(Kind::EngineSetup),
        setup::MISSING => Some(Kind::MissingPart),
        download::VOICE_FAILED => Some(Kind::VoiceDownload),
        _ => None,
    }
}

/// A problem's number, which the windows hold beside its message (no number: no Report button).
pub type ProblemId = u64;

/// What the report window says for a problem no longer kept, and when a report couldn't be stored to send.
pub const TOO_OLD: &str = "This problem is too old to report. If it happens again, report it then.";
pub const STORE_FAILED: &str = "Couldn't send the report. Try again.";

/// A reportable failure, as it was when it happened: a report clicked ten minutes later is still about it.
#[derive(Clone, Debug, PartialEq)]
pub struct Problem {
    pub id: ProblemId,
    pub kind: Kind,
    /// What the window said, in plain words.
    pub shown: String,
    /// Its details, as logged.
    pub detail: String,
    pub at: SystemTime,
    /// The log its lines are in, and where it ended right after the problem was logged.
    pub log: PathBuf,
    pub log_end: u64,
}

/// How many problems are kept: an older one's button says it's too old to report.
const KEPT: usize = 20;

/// The Sentry project reports go to: where to send them, and the public key that lets them in.
#[derive(Clone, Debug, PartialEq)]
pub struct Dsn {
    /// "https", or "http" for a test's fake Sentry.
    pub scheme: String,
    pub key: String,
    /// The host, with its port if the DSN has one.
    pub host: String,
    /// What comes between the host and the project, for a self-hosted Sentry under a path ("/sentry"); usually "".
    pub path: String,
    pub project: String,
}

impl Dsn {
    /// "https://<key>@<host>/<project>", as Sentry shows it; None if it isn't one.
    pub fn parse(dsn: &str) -> Option<Dsn> {
        let (scheme, rest) = dsn.trim().split_once("://")?;
        let (key, place) = rest.split_once('@')?;
        let key = key.split(':').next()?; // an old DSN's ":secret" isn't needed
        let (host, path) = place.split_once('/')?;
        let (prefix, project) = path.trim_end_matches('/').rsplit_once('/').unwrap_or(("", path.trim_end_matches('/')));
        let fine = |part: &str| !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || "-._:".contains(c));
        if !["https", "http"].contains(&scheme) || !fine(key) || !fine(host) || !fine(project) || !prefix.split('/').all(|part| part.is_empty() || fine(part)) {
            return None;
        }
        let path = if prefix.is_empty() { String::new() } else { format!("/{}", prefix.trim_matches('/')) };
        Some(Dsn { scheme: scheme.into(), key: key.into(), host: host.into(), path, project: project.into() })
    }

    /// The Sentry key this copy of the app was built with, if any.
    pub fn built_in() -> Option<Dsn> {
        option_env!("VOISYNK_SENTRY_DSN").and_then(Dsn::parse)
    }

    /// Where an envelope is posted.
    pub fn url(&self) -> String {
        format!("{}://{}{}/api/{}/envelope/", self.scheme, self.host, self.path, self.project)
    }

    /// The X-Sentry-Auth header.
    pub fn auth(&self, version: &str) -> String {
        format!("Sentry sentry_version=7, sentry_key={}, sentry_client=voisynk/{version}", self.key)
    }

    /// What answering means the host is online: its port 443 (or the DSN's own port).
    pub fn address(&self) -> String {
        if self.host.contains(':') { self.host.clone() } else { format!("{}:443", self.host) }
    }
}

/// The problems logged since launch (the last 20), and the Sentry key, without which none are kept.
pub struct Reports {
    pub dsn: Option<Dsn>,
    problems: Mutex<VecDeque<Problem>>,
    next: Mutex<ProblemId>,
    /// The report the window last showed: Send stores exactly it, whatever happens to the log since.
    shown: Mutex<Option<(ProblemId, Report)>>,
}

impl Reports {
    pub fn new(dsn: Option<Dsn>) -> Reports {
        Reports { dsn, problems: Mutex::new(VecDeque::new()), next: Mutex::new(1), shown: Mutex::new(None) }
    }

    /// Keep a problem just logged (`log_end`: where `log` ended right after it); its id, or None in a build that
    /// can't report.
    pub fn keep(&self, kind: Kind, shown: &str, detail: &str, log: PathBuf, log_end: u64) -> Option<ProblemId> {
        self.keep_at(kind, shown, detail, SystemTime::now(), log, log_end)
    }

    /// `keep`, for a problem that happened `at`.
    pub fn keep_at(&self, kind: Kind, shown: &str, detail: &str, at: SystemTime, log: PathBuf, log_end: u64) -> Option<ProblemId> {
        self.dsn.as_ref()?;
        let id = {
            let mut next = self.next.lock().unwrap();
            *next += 1;
            *next - 1
        };
        let problem = Problem { id, kind, shown: shown.into(), detail: detail.into(), at, log, log_end };
        let mut problems = self.problems.lock().unwrap();
        problems.push_back(problem);
        if problems.len() > KEPT {
            problems.pop_front();
        }
        Some(id)
    }

    /// Problem `id`, while it's among the last 20.
    pub fn problem(&self, id: ProblemId) -> Option<Problem> {
        self.problems.lock().unwrap().iter().find(|problem| problem.id == id).cloned()
    }

    /// The report for problem `id`, from its log as it is now (its lines end where they ended at the problem), or None
    /// when it's too old.
    pub fn report(&self, id: ProblemId, versions: &Versions) -> Option<Report> {
        let problem = self.problem(id)?;
        let report = Report::build(&problem, fs::read(&problem.log), versions);
        *self.shown.lock().unwrap() = Some((id, report.clone()));
        Some(report)
    }

    /// Store the report for problem `id`, with the person's `note`, in `outbox` for the sender; its event id. It's the
    /// report the window showed, kept as it was, so what's sent is what was shown even if the log changed since. Err:
    /// what the window says, and the reason for the log.
    pub fn store(&self, id: ProblemId, note: &str, versions: &Versions, outbox: &Outbox, development: bool) -> Result<String, Failure> {
        self.problem(id).ok_or_else(|| Failure::new(TOO_OLD, ""))?;
        let shown = self.shown.lock().unwrap().clone().filter(|(shown, _)| *shown == id).map(|(_, report)| report);
        let report = shown.or_else(|| self.report(id, versions)).ok_or_else(|| Failure::new(TOO_OLD, ""))?.with_note(note);
        let event_id = new_event_id();
        outbox.store(&report.event(&event_id, development)).map_err(|err| Failure::new(STORE_FAILED, format!("Couldn't store a report: {err}")))?;
        Ok(event_id)
    }
}

/// How many log lines before a problem a report holds, and how many bytes of lines at most.
const LINES: usize = 80;
const LINES_LIMIT: usize = 16 * 1024;
/// How far before the 80 lines a report looks for an error whose message runs into them.
const MESSAGE_LOOKBACK: usize = 1000;

/// What replaces read text, and what's left out of the lines when the log couldn't be read.
const TEXT: &str = "[text]";
const UNREADABLE: &str = "(the log couldn't be read)";

/// The home folder, which a report says as "~".
fn home() -> String {
    std::env::var("HOME").unwrap_or_default()
}

/// A log line (or a detail, or a crash's message) as a report holds it, or None to leave it out: never anything the
/// person read. `clean_in` with the home folder.
pub fn clean(line: &str) -> Option<String> {
    clean_in(line, &home())
}

/// `clean`, with `home` as the home folder:
/// 1. everything between « and » becomes [text] (what the app and the engine read, marked where it's written), and a
///    line that opens « but never closes it is cut at the «;
/// 2. a reading header's quote line (three spaces, then «) is left out;
/// 3. in what's left, anything in "…" or '…' becomes [text]: lines we didn't write (Python's errors, libraries'
///    warnings) might hold a piece of the text. A traceback's frame lines keep their file;
/// 4. an error's message becomes [text], after its kind (`ValueError: [text]`), except the engine's own;
/// 5. the home folder becomes ~.
pub fn clean_in(line: &str, home: &str) -> Option<String> {
    clean_marked(line, home).map(|(line, _)| line)
}

/// `clean_in`, and whether an error's message was left out: the lines after it may hold the rest of that message.
fn clean_marked(line: &str, home: &str) -> Option<(String, bool)> {
    if line.starts_with("   «") {
        return None;
    }
    let mut kept = String::new();
    let mut rest = line;
    while let Some(open) = rest.find('«') {
        kept.push_str(&unquoted(&rest[..open]));
        match rest[open..].find('»') {
            Some(close) => {
                kept.push_str(TEXT);
                rest = &rest[open + close + '»'.len_utf8()..];
            }
            None => {
                rest = "";
                break;
            }
        }
    }
    kept.push_str(&unquoted(rest));
    let (kept, blanked) = error_kind_only(&kept);
    Some((without_home(&kept, home), blanked))
}

/// The words of an error's kinds: `ValueError: …`, `misaki.en.TokenError: …`, `UserWarning: …`.
const ERROR_KINDS: [&str; 5] = ["Error", "Exception", "Warning", "Exit", "Interrupt"];
/// The engine's own error, whose message says only the voice and the kind of failure (kokoro_engine.py).
const OUR_ERROR: &str = "SynthesisError";

/// `line` with an error's message as [text], after its kind, and whether one was: Kokoro's and misaki's own messages
/// can hold words of the text without quotes, so only where it failed (the traceback) and what kind of error it was
/// stay. The engine's own error keeps its message (the voice and the kind of failure), but not another error after it.
fn error_kind_only(line: &str) -> (String, bool) {
    let mut from = 0;
    while let Some(at) = line[from..].find(": ").map(|at| from + at) {
        // Where the name before ": " starts: just after the last character that can't be in one (which may take
        // more than one byte: é, 日).
        let kind_start = line[..at]
            .char_indices()
            .rev()
            .find(|&(_, c)| !(c.is_ascii_alphanumeric() || c == '_' || c == '.'))
            .map_or(0, |(i, c)| i + c.len_utf8());
        let kind = &line[kind_start..at];
        let name = kind.rsplit('.').next().unwrap_or(kind);
        let starts_as_a_name = name.chars().next().is_some_and(|c| c.is_ascii_uppercase());
        if starts_as_a_name && name != OUR_ERROR && ERROR_KINDS.iter().any(|ending| name.ends_with(ending)) {
            return (format!("{}: {TEXT}", &line[..at]), true);
        }
        from = at + 2;
    }
    (line.to_string(), false)
}

/// Where a part of the log starts that isn't the rest of an error's message: a line of the engine (its time), a
/// traceback and its frames, the line between two chained errors, or the app's own note.
fn starts_a_part(line: &str) -> bool {
    let timed = line.len() >= 10 && line.as_bytes()[..8].iter().enumerate().all(|(i, b)| if i % 3 == 2 { *b == b':' } else { b.is_ascii_digit() });
    timed
        || line.starts_with("Traceback (most recent call last):")
        || line.starts_with("  File \"")
        || line.starts_with("During handling of the above exception")
        || line.starts_with("The above exception was the direct cause")
        || line.starts_with("── ")
}

/// Quotes, each with what closes it: Python's and the shell's, Markdown's and serde's backticks, and curly ones.
const QUOTES: [(char, char); 5] = [('"', '"'), ('\'', '\''), ('`', '`'), ('“', '”'), ('‘', '’')];
/// What can come just before a Python string's quote (b'…', u"…", rb'…', f"…").
const STRING_PREFIXES: &str = "bBuUrRfF";

/// `part` with anything quoted as [text], unless it's a traceback's frame line (`  File "…", line 3, in x`), whose
/// quotes hold a file. A quote opens where a word doesn't go on before it (so "couldn't" isn't one), or after a
/// Python string's prefix, and closes at the line's last matching mark where a word doesn't go on after it and no \
/// comes before it. One that never closes cuts the line there, as an unclosed « does.
fn unquoted(part: &str) -> String {
    if part.trim_start().starts_with("File \"") && part.contains("\", line ") {
        return part.to_string();
    }
    let chars: Vec<char> = part.chars().collect();
    let word = |i: usize| chars.get(i).is_some_and(|c| c.is_alphanumeric());
    let mut out: Vec<char> = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let Some(&(_, closer)) = QUOTES.iter().find(|(opener, _)| *opener == c) else {
            out.push(c);
            i += 1;
            continue;
        };
        // A Python string's prefix: 1 or 2 of its letters, with no word before them.
        let prefix = (1..=2)
            .find(|&n| i >= n && chars[i - n..i].iter().all(|p| STRING_PREFIXES.contains(*p)) && (i == n || !word(i - n - 1)))
            .filter(|_| c == '"' || c == '\'');
        // After a word and no string's prefix (don't, users'), it's no quote: nothing to look for.
        if prefix.is_none() && i > 0 && word(i - 1) {
            out.push(c);
            i += 1;
            continue;
        }
        let escaped = |j: usize| chars[..j].iter().rev().take_while(|p| **p == '\\').count() % 2 == 1;
        // The last closing mark on the line, not the first: a text holding the same mark ("` then", "' and") would
        // otherwise end the quote early and leave its own end in the line.
        let close = (i + 1..chars.len()).rev().find(|&j| chars[j] == closer && !escaped(j) && !word(j + 1));
        // A prefix counts only for a string that closes: "B's grade" is a word and an apostrophe.
        let prefix = prefix.filter(|_| close.is_some());
        if prefix.is_none() && i > 0 && word(i - 1) {
            out.push(c);
            i += 1;
            continue;
        }
        match close {
            Some(close) => {
                out.truncate(out.len() - prefix.unwrap_or(0));
                out.extend(TEXT.chars());
                i = close + 1;
            }
            None => {
                out.truncate(out.len() - prefix.unwrap_or(0));
                break;
            }
        }
    }
    out.into_iter().collect()
}

/// `text` with the home folder, and any other /Users/<name>, as ~.
fn without_home(text: &str, home: &str) -> String {
    let mut text = text.to_string();
    if home.len() > 1 {
        // Only where the folder's name ends: /Users/sam isn't the start of /Users/samantha.
        let mut from = 0;
        while let Some(at) = text[from..].find(home).map(|at| from + at) {
            let after = text[at + home.len()..].chars().next();
            if after.is_none_or(|c| c == '/' || c.is_whitespace() || "\"':,;)]".contains(c)) {
                text.replace_range(at..at + home.len(), "~");
                from = at + 1;
            } else {
                from = at + home.len();
            }
        }
    }
    while let Some(start) = text.find("/Users/") {
        let name = &text[start + "/Users/".len()..];
        let end = name.find(|c: char| c == '/' || c.is_whitespace() || "\"':,;)]".contains(c)).unwrap_or(name.len());
        text.replace_range(start..start + "/Users/".len() + end, "~");
    }
    text
}

/// The lines a report holds: up to 80 cleaned lines that end where the problem was logged, the engine's last start
/// line before them (if it isn't among them), and the device that start used. `lines` is None when the log couldn't
/// be read.
#[derive(Clone, Debug, PartialEq)]
pub struct Lines {
    pub start: Option<String>,
    pub lines: Option<Vec<String>>,
    pub device: Option<String>,
}

/// The lines for a problem whose log ended at `end`, from the log's bytes (`log`), at most 16 KB of them (cut from
/// the top of the 80).
pub fn choose_lines(log: std::io::Result<Vec<u8>>, end: u64) -> Lines {
    let Ok(bytes) = log else { return Lines { start: None, lines: None, device: None } };
    let end = (end as usize).min(bytes.len());
    let text = String::from_utf8_lossy(&bytes[..end]);
    let all: Vec<&str> = text.lines().collect();
    let home = home();
    let first = all.len().saturating_sub(LINES);
    // The engine's last start: a line that's still one once cleaned (read text that looks like one is marked).
    let started = |line: &&str| crate::engine::engine_url(line).is_some() && clean_in(line, &home).is_some_and(|line| crate::engine::engine_url(&line).is_some());
    let last_start = all.iter().rposition(started);
    let start_line = last_start.and_then(|i| clean_in(all[i], &home));
    let device = start_line.as_deref().and_then(device_of);
    // Each line cleaned; after an error's message, the lines that go on with it are left out too.
    // Read from a little before the 80, so a message that began before them is known as one.
    let mut lines: Vec<(usize, String)> = Vec::new();
    let mut in_message = false;
    for (i, line) in all.iter().enumerate().skip(first.saturating_sub(MESSAGE_LOOKBACK)) {
        if in_message && !starts_a_part(line) {
            continue;
        }
        in_message = false;
        if let Some((cleaned, blanked)) = clean_marked(line, &home) {
            if i >= first {
                lines.push((i, cleaned));
            }
            in_message = blanked;
        }
    }
    let size = |lines: &[(usize, String)]| start_line.as_ref().map_or(0, |start| start.len() + 1) + lines.iter().map(|(_, line)| line.len() + 1).sum::<usize>();
    while !lines.is_empty() && size(&lines) > LINES_LIMIT {
        lines.remove(0);
    }
    // Before the 80, or cut from them: shown on its own, so the device sent is one the report shows.
    let start = last_start.filter(|i| !lines.iter().any(|(j, _)| j == i)).and(start_line);
    Lines { start, lines: Some(lines.into_iter().map(|(_, line)| line).collect()), device }
}

/// The device ("mps", "cpu", "auto") in the engine's start line ("engine on http://… · device mps · cache …").
fn device_of(line: &str) -> Option<String> {
    let rest = &line[line.find(" · device ")? + " · device ".len()..];
    Some(rest.split(" · ").next()?.trim().to_string())
}

/// What a report says about the app and the Mac.
#[derive(Clone, Debug, PartialEq)]
pub struct Versions {
    pub voisynk: String,
    pub macos: String,
    pub model: String,
    pub chip: String,
}

impl Versions {
    /// This Mac's, from sysctl ("unknown" for anything it doesn't say).
    pub fn of_this_mac(voisynk: &str) -> Versions {
        let sysctl = |name: &str| {
            Command::new("/usr/sbin/sysctl")
                .args(["-n", name])
                .output()
                .ok()
                .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_string())
                .filter(|said| !said.is_empty())
                .unwrap_or_else(|| "unknown".into())
        };
        Versions {
            voisynk: voisynk.into(),
            macos: sysctl("kern.osproductversion"),
            model: sysctl("hw.model"),
            chip: sysctl("machdep.cpu.brand_string"),
        }
    }
}

/// The most of a note a report takes, in characters.
pub const NOTE_LIMIT: usize = 1000;

/// A report, as the person sees it and as it's sent.
#[derive(Clone, Debug, PartialEq)]
pub struct Report {
    pub kind: Kind,
    pub at: SystemTime,
    pub message: String,
    pub detail: String,
    pub lines: Lines,
    pub versions: Versions,
    pub note: String,
}

impl Report {
    /// The report for `problem`, from the bytes of its log, without a note.
    pub fn build(problem: &Problem, log: std::io::Result<Vec<u8>>, versions: &Versions) -> Report {
        Report {
            kind: problem.kind,
            at: problem.at,
            message: clean(&problem.shown).unwrap_or_default(),
            detail: clean(&problem.detail).unwrap_or_default(),
            lines: choose_lines(log, problem.log_end),
            versions: versions.clone(),
            note: String::new(),
        }
    }

    /// With the person's note (its first 1,000 characters, without the spaces around it).
    pub fn with_note(mut self, note: &str) -> Report {
        self.note = note.trim().chars().take(NOTE_LIMIT).collect::<String>().trim_end().to_string();
        self
    }

    /// The lines as one text: the engine's last start, then the log before the problem.
    pub fn lines_text(&self) -> String {
        let mut text = String::new();
        if let Some(start) = &self.lines.start {
            text.push_str(&format!("── The engine's last start ──\n{start}\n\n"));
        }
        match &self.lines.lines {
            Some(lines) => text.push_str(&format!("── The log before it ({} lines) ──\n{}", lines.len(), lines.join("\n"))),
            None => text.push_str(&format!("── The log before it ──\n{UNREADABLE}")),
        }
        text
    }

    /// The report as the window shows it, without the note: what's sent is exactly this, and the note.
    pub fn preview(&self) -> String {
        let v = &self.versions;
        let detail = if self.detail.is_empty() { String::new() } else { format!("\nDetail: {}", self.detail) };
        format!(
            "{}{detail}\n\nVoisynk {} · macOS {} · {} ({})\n\n{}",
            self.message,
            v.voisynk,
            v.macos,
            v.model,
            v.chip,
            self.lines_text()
        )
    }

    /// The whole report as text: the preview, then the note, if there is one. The window adds the note as it's typed,
    /// the same way (reportText in report.ts); the tests check this is what it shows.
    #[cfg(test)]
    pub fn text(&self) -> String {
        if self.note.is_empty() { self.preview() } else { format!("{}\n\n── Your note ──\n{}", self.preview(), self.note) }
    }

    /// The Sentry event for this report, with id `event_id`; `development`: a dev build. Nothing about the person or
    /// the Mac beyond the versions: no user, server name, contexts or request.
    pub fn event(&self, event_id: &str, development: bool) -> Value {
        let v = &self.versions;
        json!({
            "event_id": event_id,
            "timestamp": rfc3339(self.at),
            "level": if self.kind == Kind::Crash { "fatal" } else { "error" },
            "platform": "other",
            "release": format!("voisynk@{}", v.voisynk),
            "environment": if development { "development" } else { "production" },
            "message": self.message,
            "fingerprint": [self.kind.name()],
            "tags": {
                "kind": self.kind.name(),
                "macos": v.macos,
                "mac_model": v.model,
                "chip": v.chip,
                "device": self.lines.device.clone().unwrap_or_else(|| "unknown".into()),
            },
            "extra": { "detail": self.detail, "lines": self.lines_text(), "note": self.note },
        })
    }
}

/// The envelope that carries `event` to Sentry, sent at `sent_at`: its header, the item's header, the event.
pub fn envelope(event: &Value, sent_at: SystemTime) -> Vec<u8> {
    let header = json!({ "event_id": event["event_id"], "sent_at": rfc3339(sent_at) });
    format!("{header}\n{}\n{event}\n", json!({ "type": "event" })).into_bytes()
}

/// A new event id: 32 random hex characters.
pub fn new_event_id() -> String {
    let mut bytes = [0u8; 16];
    let read = std::fs::File::open("/dev/urandom").and_then(|mut random| std::io::Read::read_exact(&mut random, &mut bytes));
    if read.is_err() {
        // Not expected on a Mac; the time and the process still make a different id for each report.
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
        bytes = (now ^ ((std::process::id() as u128) << 64)).to_le_bytes();
    }
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// `time` as RFC 3339 in UTC, to the second: "2026-11-14T18:43:36Z".
pub fn rfc3339(time: SystemTime) -> String {
    let secs = time.duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs());
    let (days, rest) = (secs / 86_400, secs % 86_400);
    // Days since 1970-01-01 to a date (Howard Hinnant's civil_from_days).
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + if month <= 2 { 1 } else { 0 };
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z", rest / 3600, rest % 3600 / 60, rest % 60)
}

// MARK: - the waiting list and the sender

/// How long a report waits to be sent at most (Sentry doesn't take events much older), how many wait at most, and how
/// long a try may take.
const EXPIRY: Duration = Duration::from_secs(30 * 24 * 60 * 60);
const WAITING_LIMIT: usize = 10;
const SEND_TIMEOUT: Duration = Duration::from_secs(15);
/// How often the sender looks whether Sentry's host answers while reports wait, and for how long each time.
const RETRY_EVERY: Duration = Duration::from_secs(30);
const ONLINE_TIMEOUT: Duration = Duration::from_secs(3);
/// How long a 429 without a readable Retry-After keeps the sender waiting.
const RETRY_AFTER_DEFAULT: Duration = Duration::from_secs(60);
/// The longest wait Sentry can ask for: a later time than the clock can hold would stop the sender.
const RETRY_AFTER_LIMIT: Duration = Duration::from_secs(3600);
/// How much of Sentry's reason for refusing a report goes to the log.
const REASON_LIMIT: usize = 200;

/// The reports waiting to be sent: one file per report, `<event id>.json` in `<app data>/reports`, holding the Sentry
/// event exactly as it will be sent. Clicking Send stores it here; the sender sends it when it can.
#[derive(Clone, Debug)]
pub struct Outbox {
    pub dir: PathBuf,
}

impl Outbox {
    pub fn new(dir: PathBuf) -> Outbox {
        Outbox { dir }
    }

    /// Store `event`: written to a .part file, then renamed, so a half-written report is never sent.
    pub fn store(&self, event: &Value) -> io::Result<()> {
        let id = event["event_id"].as_str().filter(|id| id.chars().all(|c| c.is_ascii_hexdigit()) && !id.is_empty());
        let id = id.ok_or_else(|| io::Error::other("the event has no id"))?;
        fs::create_dir_all(&self.dir)?;
        let part = self.dir.join(format!("{id}.json.part"));
        let mut file = fs::File::create(&part)?;
        io::Write::write_all(&mut file, &serde_json::to_vec(event)?)?;
        file.sync_all()?; // on disk before its name says it's whole: a power cut can't leave an empty report
        fs::rename(&part, self.dir.join(format!("{id}.json")))
    }

    /// The reports waiting, oldest first.
    pub fn waiting(&self) -> Vec<PathBuf> {
        let Ok(entries) = fs::read_dir(&self.dir) else { return vec![] };
        let mut found: Vec<(SystemTime, PathBuf)> = entries
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .filter(|path| path.extension().is_some_and(|extension| extension == "json"))
            .map(|path| (modified(&path), path))
            .collect();
        found.sort();
        found.into_iter().map(|(_, path)| path).collect()
    }

    /// Delete the reports that waited 30 days, the oldest beyond 10, and .part files left by a quit mid-write.
    pub fn tidy(&self, now: SystemTime) {
        let old = |path: &Path, age: Duration| now.duration_since(modified(path)).is_ok_and(|waited| waited > age);
        if let Ok(entries) = fs::read_dir(&self.dir) {
            for path in entries.filter_map(Result::ok).map(|entry| entry.path()) {
                if path.extension().is_some_and(|extension| extension == "part") && old(&path, Duration::from_secs(3600)) {
                    let _ = fs::remove_file(path);
                }
            }
        }
        let waiting: Vec<PathBuf> = self.waiting().into_iter().filter(|path| !old(path, EXPIRY) || fs::remove_file(path).is_err()).collect();
        for path in waiting.iter().take(waiting.len().saturating_sub(WAITING_LIMIT)) {
            let _ = fs::remove_file(path);
        }
    }
}

/// When the file at `path` was last written (the epoch if that can't be read).
fn modified(path: &Path) -> SystemTime {
    fs::metadata(path).and_then(|meta| meta.modified()).unwrap_or(UNIX_EPOCH)
}

/// What came of trying to send a report.
#[derive(Debug, PartialEq)]
pub enum Sent {
    /// Sentry has it: it's deleted.
    Delivered,
    /// No connection, a timeout, 429 or 5xx: kept for the next try, not before `after` if Sentry asked.
    Later { after: Option<Duration> },
    /// Any other answer: Sentry won't take it, so it's deleted; the status and reason go to the log.
    Refused(String),
}

/// What Sentry's answer (`status`, its Retry-After and its body) means for the report.
pub fn outcome(status: u16, retry_after: Option<&str>, body: &[u8]) -> Sent {
    match status {
        200..=299 => Sent::Delivered,
        429 => {
            let after = retry_after.and_then(|after| after.trim().parse().ok()).map_or(RETRY_AFTER_DEFAULT, Duration::from_secs);
            Sent::Later { after: Some(after.min(RETRY_AFTER_LIMIT)) }
        }
        500..=599 => Sent::Later { after: None },
        _ => {
            let reason = String::from_utf8_lossy(body);
            let reason = reason.trim();
            let mut end = reason.len().min(REASON_LIMIT);
            while !reason.is_char_boundary(end) {
                end -= 1;
            }
            Sent::Refused(format!("{status}: {}", &reason[..end]))
        }
    }
}

/// Post `event` to Sentry (`dsn`), as this `version` of the app: one try of at most 15 s.
pub fn send(dsn: &Dsn, version: &str, event: &Value) -> Sent {
    // Installed once for the whole app, as the updater does before its first request.
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let body = envelope(event, SystemTime::now());
    let request = async {
        // No redirects: a report goes to the Sentry the app was built with, and nowhere else.
        let client = reqwest::Client::builder()
            .timeout(SEND_TIMEOUT)
            .redirect(reqwest::redirect::Policy::none())
            .user_agent(format!("voisynk/{version}"))
            .build()?;
        let response = client
            .post(dsn.url())
            .header("X-Sentry-Auth", dsn.auth(version))
            .header("Content-Type", "application/x-sentry-envelope")
            .body(body)
            .send()
            .await?;
        let status = response.status().as_u16();
        let retry_after = response.headers().get("retry-after").and_then(|value| value.to_str().ok()).map(String::from);
        let body = response.bytes().await.unwrap_or_default();
        Ok::<_, reqwest::Error>(outcome(status, retry_after.as_deref(), &body))
    };
    tauri::async_runtime::block_on(request).unwrap_or(Sent::Later { after: None })
}

/// Try every waiting report, oldest first, until one has to wait (Sentry is out of reach, or asks to wait). Refusals
/// go to `log`. Returns how long Sentry asked to wait, if it did.
pub fn send_waiting(outbox: &Outbox, dsn: &Dsn, version: &str, log: &dyn Fn(&str)) -> Option<Duration> {
    outbox.tidy(SystemTime::now());
    for path in outbox.waiting() {
        let Some(event) = fs::read(&path).ok().and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok()) else {
            let _ = fs::remove_file(&path); // unreadable: it could never be sent
            continue;
        };
        match send(dsn, version, &event) {
            Sent::Delivered => {
                let _ = fs::remove_file(&path);
            }
            Sent::Refused(reason) => {
                let _ = fs::remove_file(&path);
                log(&format!("Sentry refused a report ({reason})"));
            }
            Sent::Later { after } => return after,
        }
    }
    None
}

/// Wakes the sender when a report is stored.
#[derive(Clone)]
pub struct Sender(mpsc::Sender<()>);

impl Sender {
    pub fn wake(&self) {
        let _ = self.0.send(());
    }
}

/// Start the sender: one thread that sends the waiting reports at launch, when one is stored (`Sender::wake`), and
/// every 30 s while any wait once Sentry's host answers. Quitting doesn't wait for it: what's left goes at the next
/// launch.
pub fn start_sender(outbox: Outbox, dsn: Dsn, version: String, log: impl Fn(&str) + Send + 'static) -> Sender {
    let (wake, woken) = mpsc::channel();
    thread::spawn(move || {
        // Not before: when Sentry asked to wait (a 429's Retry-After).
        let mut not_before = Instant::now();
        let mut due = true; // at launch
        loop {
            if due && Instant::now() >= not_before {
                if let Some(after) = send_waiting(&outbox, &dsn, &version, &log) {
                    not_before = Instant::now() + after;
                }
            }
            // While reports wait, look every 30 s whether Sentry's host answers; else sleep until one is stored.
            let woke = if outbox.waiting().is_empty() { woken.recv().map_err(|_| mpsc::RecvTimeoutError::Disconnected) } else { woken.recv_timeout(RETRY_EVERY) };
            due = match woke {
                Ok(()) => true,
                Err(mpsc::RecvTimeoutError::Timeout) => crate::engine::reachable(&dsn.address(), ONLINE_TIMEOUT),
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            };
        }
    });
    Sender(wake)
}

// MARK: - crashes

/// What the report window says about a run that ended unexpectedly.
pub const CRASHED: &str = "Voisynk quit unexpectedly last time.";

/// The note a run keeps in the data folder while it runs (`running`: its process and when it started). A normal quit
/// removes it, so a launch that finds it knows the last run ended some other way: a panic, a native crash, being
/// killed for memory, a Force Quit or a power cut.
pub struct Running {
    path: PathBuf,
    /// When the last run started, if it ended unexpectedly.
    pub crashed: Option<SystemTime>,
}

impl Running {
    /// At launch, before anything writes to the log: look for the last run's note, then write this run's.
    pub fn begin(data: &Path) -> Running {
        let path = data.join("running");
        let crashed = fs::read(&path).ok().map(|bytes| {
            let started = serde_json::from_slice::<Value>(&bytes).ok().and_then(|note| note["started"].as_u64());
            started.map_or(UNIX_EPOCH, |secs| UNIX_EPOCH + Duration::from_secs(secs))
        });
        let started = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs());
        let _ = fs::create_dir_all(data);
        let _ = fs::write(&path, json!({ "pid": std::process::id(), "started": started }).to_string());
        Running { path, crashed }
    }

    /// A normal quit (RunEvent::Exit).
    pub fn end(&self) {
        let _ = fs::remove_file(&self.path);
    }
}

/// Write down a panic in Voisynk's Rust as `<data>/crash.json`: when, where in the code (file and line), and its
/// message, cleaned as a report's lines are. Only the first: the panics that follow (a lock it poisoned) aren't the
/// cause. Then the default hook runs (release builds unwind, so this always runs).
pub fn catch_panics(data: PathBuf) {
    static WRITTEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if WRITTEN.swap(true, std::sync::atomic::Ordering::SeqCst) {
            return default(info);
        }
        let place = info.location().map(|at| format!("{}:{}", at.file(), at.line())).unwrap_or_default();
        let payload = info.payload();
        let message = payload.downcast_ref::<&str>().map(|said| said.to_string()).or_else(|| payload.downcast_ref::<String>().cloned()).unwrap_or_default();
        let time = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs());
        // Up to its first quote: a panic quotes the string it failed on (Rust's slicing does, unescaped), which could be
        // text being read; where in the code it happened is what matters.
        let message = clean(&message).unwrap_or_default();
        let message = message.find(TEXT).map_or(message.clone(), |at| message[..at + TEXT.len()].to_string());
        let note = json!({ "time": time, "place": place, "message": message });
        let _ = fs::create_dir_all(&data);
        // Whole or not at all: written aside, then renamed.
        let part = data.join("crash.json.part");
        if fs::write(&part, note.to_string()).is_ok() {
            let _ = fs::rename(&part, data.join("crash.json"));
        }
        default(info);
    }));
}

/// The last run, which started at `started`, ended unexpectedly: keep a crash problem, from its panic note (if it left
/// one during that run) and the log as it ended (`log`, up to `log_end`). The panic note is removed, so the crash is
/// asked about once. Its id, or None in a build that can't report.
pub fn keep_crash(reports: &Reports, data: &Path, started: SystemTime, log: PathBuf, log_end: u64, log_written: Option<SystemTime>) -> Option<ProblemId> {
    let path = data.join("crash.json");
    let note = fs::read(&path).ok().and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok());
    let _ = fs::remove_file(&path);
    let panicked = note.and_then(|note| {
        let at = UNIX_EPOCH + Duration::from_secs(note["time"].as_u64()?);
        let (place, message) = (note["place"].as_str()?, note["message"].as_str()?);
        // A panic on a worker thread doesn't end the app: one from before the last run started isn't this crash.
        (at >= started).then(|| (at, format!("Panicked at {place}: {message}")))
    });
    // When it happened: the panic, else the log's last line (`log_written`, read at launch before this run wrote to
    // it), else the last run's start.
    let at = panicked.as_ref().map(|(at, _)| *at).or(log_written).unwrap_or(started);
    let detail = panicked.map(|(_, detail)| detail).unwrap_or_default();
    reports.keep_at(Kind::Crash, CRASHED, &detail, at, log, log_end)
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOME: &str = "/Users/sam";

    fn cleaned(line: &str) -> Option<String> {
        clean_in(line, HOME)
    }

    #[test]
    fn leaves_out_everything_the_person_read() {
        // Marked where it's written: the engine's lines and the reading header.
        assert_eq!(cleaned("18:43:36  made 82 characters in 0.7s · «Quorvel bramishes the tindl…»").unwrap(), "18:43:36  made 82 characters in 0.7s · [text]");
        assert_eq!(cleaned("from the cache · 3 characters · «Hi.» and «again»").unwrap(), "from the cache · 3 characters · [text] and [text]");
        assert_eq!(cleaned("cut short · «Quorvel bramishes").unwrap(), "cut short · ");
        assert_eq!(cleaned("   «Quorvel bramishes the tindlewort at Plaxmouth»"), None, "the header's quote line");
        // Lines we didn't write: anything quoted.
        assert_eq!(cleaned("WARNING  unknown word 'Quorvel' in \"bramishes it\"").unwrap(), "WARNING  unknown word [text] in [text]");
        // An error's own message can hold words of the text without quotes (Kokoro's, misaki's): only its kind stays.
        assert_eq!(cleaned("ValueError: can't read 'Plaxmouth's tindlewort' at all").unwrap(), "ValueError: [text]");
        assert_eq!(cleaned("misaki.en.TokenError: Quorvel bramishes").unwrap(), "misaki.en.TokenError: [text]");
        assert_eq!(cleaned("RuntimeError").unwrap(), "RuntimeError");
        assert_eq!(
            cleaned("/Users/sam/lib/misaki/en.py:440: UserWarning: Quorvel bramishes").unwrap(),
            "~/lib/misaki/en.py:440: UserWarning: [text]"
        );
        assert_eq!(cleaned("18:43:36  could not keep the voice ready: KeyError: tindlewort").unwrap(), "18:43:36  could not keep the voice ready: KeyError: [text]");
        // The engine's own error says only the voice and the kind of failure: it stays whole, but not what follows it.
        let ours = "kokoro_engine.SynthesisError: Kokoro couldn't make speech in voice af_heart: RuntimeError";
        assert_eq!(cleaned(ours).unwrap(), ours);
        assert_eq!(cleaned(&format!("{ours}: ValueError: Quorvel")).unwrap(), format!("{ours}: [text]"));
        // Python's string prefixes, escaped quotes, curly quotes and backticks are quotes too.
        assert_eq!(cleaned("got b'Quorvel bramishes' from it").unwrap(), "got [text] from it");
        assert_eq!(cleaned("u\"Quorvel\" r'tindlewort' rb'x' f\"y\"").unwrap(), "[text]");
        assert_eq!(cleaned("saw 'it\\' Quorvel\"' here").unwrap(), "saw [text] here");
        assert_eq!(cleaned("said “Quorvel bramishes” and ‘tindlewort’").unwrap(), "said [text] and [text]");
        assert_eq!(cleaned("unknown variant `Quorvel`, expected one of `a`").unwrap(), "unknown variant [text]");
        // A quote whose text holds the same quote mark closes at the last one: none of the text is left after it.
        assert_eq!(
            cleaned("it is inside 'é' (bytes 8..10) of `Run `npm install` then Quorvel bramishes the tindlewort`").unwrap(),
            "it is inside [text] (bytes 8..10) of [text]"
        );
        assert_eq!(cleaned("something said \"Quorvel\" wait\" bramishes tindlewort\"").unwrap(), "something said [text]");
        // A quote that never closes cuts the line, as an unclosed « does; an apostrophe inside a word isn't one.
        assert_eq!(cleaned("unknown word 'Quorvel bramishes").unwrap(), "unknown word ");
        assert_eq!(cleaned("it's the users' turn, isn't it").unwrap(), "it's the users' turn, isn't it");
        // A file's name says what was read: the reading header marks it.
        assert_eq!(
            cleaned("── 18:43:36 · New reading from the file «Letter to my lawyer.txt» · Heart · 12 characters ──").unwrap(),
            "── 18:43:36 · New reading from the file [text] · Heart · 12 characters ──"
        );
        // A traceback keeps its files; the home folder is ~.
        assert_eq!(
            cleaned("  File \"/Users/sam/Voisynk/kokoro_engine.py\", line 190, in synthesize").unwrap(),
            "  File \"~/Voisynk/kokoro_engine.py\", line 190, in synthesize"
        );
        assert_eq!(cleaned("cache /Users/sam/Library/Caches/Voisynk/speech").unwrap(), "cache ~/Library/Caches/Voisynk/speech");
        assert_eq!(cleaned("Couldn't read /Users/alex/notes.txt: denied").unwrap(), "Couldn't read ~/notes.txt: denied");
        assert_eq!(cleaned("Couldn't read /Users/samantha/notes.txt").unwrap(), "Couldn't read ~/notes.txt", "not ~antha");
        // A letter of more than one byte just before ": " is no error's kind, and no reason to stop.
        assert_eq!(cleaned("── Couldn't open ~/Documents/café: denied ──").unwrap(), "── Couldn't open ~/Documents/café: denied ──");
        assert_eq!(cleaned("日本: x").unwrap(), "日本: x");
        // A one-letter word before an apostrophe isn't a Python string's prefix.
        assert_eq!(cleaned("B's grade went up").unwrap(), "B's grade went up");
        assert_eq!(clean_in("cache /home/sam/x and /home/samantha/y", "/home/sam").unwrap(), "cache ~/x and /home/samantha/y");
        // Nothing else changes.
        for line in [
            "── 18:43:36 · New reading from Safari · Heart · 1,204 characters ──",
            "   about: 1,204 characters · Latin · numbers, a web address · longest word 14 letters",
            "── The speech engine stopped (signal: 9 (SIGKILL)); starting it again ──",
            "Couldn't load the settings: it's gone, isn't it",
            "",
        ] {
            assert_eq!(cleaned(line).unwrap(), line);
        }
    }

    /// A log of `count` numbered lines, with the engine's start line as line `start` (counting from 1), if any.
    fn log(count: usize, start: Option<usize>) -> Vec<u8> {
        let line = |n: usize| {
            if Some(n) == start {
                "18:41:02  engine on http://127.0.0.1:53211 · device mps · cache /Users/sam/Library/Caches/Voisynk/speech".to_string()
            } else {
                format!("line {n}")
            }
        };
        (1..=count).map(|n| line(n) + "\n").collect::<String>().into_bytes()
    }

    /// Where line `n` of `log` ends.
    fn end_of(log: &[u8], n: usize) -> u64 {
        log.iter().enumerate().filter(|(_, byte)| **byte == b'\n').nth(n - 1).unwrap().0 as u64 + 1
    }

    #[test]
    fn takes_the_80_lines_that_end_at_the_problem_and_the_engines_last_start_once() {
        let bytes = log(200, Some(5));
        let chosen = choose_lines(Ok(bytes.clone()), end_of(&bytes, 150));
        let lines = chosen.lines.unwrap();
        assert_eq!((lines.len(), lines[0].as_str(), lines[79].as_str()), (80, "line 71", "line 150"));
        assert_eq!(chosen.start.unwrap(), "18:41:02  engine on http://127.0.0.1:53211 · device mps · cache ~/Library/Caches/Voisynk/speech");
        assert_eq!(chosen.device.unwrap(), "mps");
        // Among the 80 already: not added again.
        let chosen = choose_lines(Ok(bytes.clone()), end_of(&bytes, 50));
        assert_eq!((chosen.start, chosen.lines.unwrap().len()), (None, 50), "a log shorter than 80 lines gives them all");
        // No start line at all.
        let bytes = log(10, None);
        assert_eq!(choose_lines(Ok(bytes.clone()), bytes.len() as u64), Lines { start: None, lines: Some((1..=10).map(|n| format!("line {n}")).collect()), device: None });
    }

    #[test]
    fn cleans_a_long_line_of_apostrophes_quickly() {
        // An apostrophe inside a word never opens a quote, so no closing one is looked for.
        let started = std::time::Instant::now();
        let line = "don't ".repeat(20_000);
        assert_eq!(cleaned(&line).unwrap(), line);
        assert!(started.elapsed() < Duration::from_millis(500), "{:?}", started.elapsed());
    }

    #[test]
    fn leaves_out_the_rest_of_an_errors_message_on_the_lines_after_it() {
        let bytes = b"Traceback (most recent call last):\n  File \"/Users/sam/x.py\", line 3, in f\nValueError: Quorvel\nbramishes the\n\n  tindlewort\n\nThe above exception was the direct cause of the following exception:\n\nkokoro_engine.SynthesisError: Kokoro couldn't make speech in voice af_heart: ValueError\n18:43:37  next line\n".to_vec();
        let lines = choose_lines(Ok(bytes.clone()), bytes.len() as u64).lines.unwrap();
        assert_eq!(
            lines,
            [
                "Traceback (most recent call last):",
                "  File \"~/x.py\", line 3, in f",
                "ValueError: [text]",
                "The above exception was the direct cause of the following exception:",
                "",
                "kokoro_engine.SynthesisError: Kokoro couldn't make speech in voice af_heart: ValueError",
                "18:43:37  next line",
            ]
        );
    }

    #[test]
    fn leaves_out_the_rest_of_an_errors_message_that_began_before_the_80_lines() {
        let mut text = String::from("ValueError: Quorvel\n");
        text.push_str(&"bramishes\n".repeat(85));
        text.push_str("18:43:37  next line\n");
        let bytes = text.into_bytes();
        let lines = choose_lines(Ok(bytes.clone()), bytes.len() as u64).lines.unwrap();
        assert_eq!(lines, ["18:43:37  next line"]);
    }

    #[test]
    fn reads_the_device_only_from_the_engines_own_start_line() {
        // A reading whose text looks like a start line is marked, so it's no start line once cleaned.
        let bytes = "18:41:02  engine on http://127.0.0.1:53211 · device mps · cache x\n18:41:05  made 9 characters · «engine on http://127.0.0.1:5 · device Quorvel»\n".as_bytes().to_vec();
        let chosen = choose_lines(Ok(bytes.clone()), bytes.len() as u64);
        assert_eq!(chosen.device.as_deref(), Some("mps"));
        // The start line cut by the 16 KB limit comes back as the engine's last start, so the tag matches the preview.
        let mut bytes = "18:41:02  engine on http://127.0.0.1:53211 · device cpu · cache x\n".as_bytes().to_vec();
        bytes.extend((1..=79).map(|n| format!("{n:03} {}\n", "x".repeat(496))).collect::<String>().into_bytes());
        let chosen = choose_lines(Ok(bytes.clone()), bytes.len() as u64);
        assert_eq!(chosen.start.as_deref(), Some("18:41:02  engine on http://127.0.0.1:53211 · device cpu · cache x"));
        assert_eq!(chosen.device.as_deref(), Some("cpu"));
    }

    #[test]
    fn cuts_the_lines_from_the_top_to_16_kb() {
        let long = |n: usize| format!("{n:03} {}\n", "x".repeat(496)); // 501 bytes with its newline
        let bytes: Vec<u8> = (1..=80).map(long).collect::<String>().into_bytes();
        let lines = choose_lines(Ok(bytes.clone()), bytes.len() as u64).lines.unwrap();
        assert_eq!(lines.len(), 32); // 32 × 501 bytes = 16,032 ≤ 16,384
        assert!(lines[0].starts_with("049 ") && lines[31].starts_with("080 "));
    }

    #[test]
    fn says_so_when_the_log_could_not_be_read() {
        let chosen = choose_lines(Err(std::io::Error::other("gone")), 100);
        assert_eq!(chosen, Lines { start: None, lines: None, device: None });
        let report = Report::build(&problem(Kind::EngineStopped, ""), Err(std::io::Error::other("gone")), &versions());
        assert!(report.preview().ends_with("── The log before it ──\n(the log couldn't be read)"));
    }

    fn versions() -> Versions {
        Versions { voisynk: "0.2.0".into(), macos: "15.6.1".into(), model: "Mac15,3".into(), chip: "Apple M3".into() }
    }

    fn problem(kind: Kind, detail: &str) -> Problem {
        Problem {
            id: 1,
            kind,
            shown: "The speech engine stopped unexpectedly.".into(),
            detail: detail.into(),
            at: UNIX_EPOCH + Duration::from_secs(1_763_145_816),
            log: PathBuf::from("/nowhere/engine.log"),
            log_end: 0,
        }
    }

    fn sample() -> Report {
        let text = [
            "18:41:02  engine on http://127.0.0.1:53211 · device mps · cache /Users/sam/Library/Caches/Voisynk/speech",
            "18:41:09  warm-up done in 6.1s",
            "",
            "── 18:43:36 · New reading from Safari · Heart · 1,204 characters ──",
            "   «Quorvel bramishes the tindlewort at Plaxmouth»",
            "   about: 1,204 characters · Latin · longest word 10 letters",
            "18:43:36  made 82 characters in 0.7s · «Quorvel bramishes»",
            "── The speech engine stopped again after a restart (signal: 9 (SIGKILL)) ──",
            "",
        ]
        .join("\n");
        let mut problem = problem(Kind::EngineStopped, "The engine exited with status 9");
        problem.log_end = text.len() as u64;
        Report::build(&problem, Ok(text.into_bytes()), &versions())
    }

    #[test]
    fn shows_the_report_exactly_as_it_will_be_sent() {
        let report = sample();
        assert_eq!(
            report.preview(),
            "The speech engine stopped unexpectedly.\n\
             Detail: The engine exited with status 9\n\
             \n\
             Voisynk 0.2.0 · macOS 15.6.1 · Mac15,3 (Apple M3)\n\
             \n\
             ── The log before it (7 lines) ──\n\
             18:41:02  engine on http://127.0.0.1:53211 · device mps · cache ~/Library/Caches/Voisynk/speech\n\
             18:41:09  warm-up done in 6.1s\n\
             \n\
             ── 18:43:36 · New reading from Safari · Heart · 1,204 characters ──\n\
             \u{20}  about: 1,204 characters · Latin · longest word 10 letters\n\
             18:43:36  made 82 characters in 0.7s · [text]\n\
             ── The speech engine stopped again after a restart (signal: 9 (SIGKILL)) ──"
        );
        assert_eq!(report.text(), report.preview(), "no note");
        let noted = report.with_note("  It stopped after I switched voices.\n");
        assert_eq!(noted.text(), format!("{}\n\n── Your note ──\nIt stopped after I switched voices.", noted.preview()));
        assert_eq!(sample().with_note(&"é".repeat(1500)).note.chars().count(), NOTE_LIMIT);
    }

    #[test]
    fn the_event_holds_the_report_and_nothing_about_the_person() {
        let report = sample().with_note("After switching voices.");
        let event = report.event("0123456789abcdef0123456789abcdef", false);
        let fields: Vec<&str> = event.as_object().unwrap().keys().map(String::as_str).collect();
        assert_eq!(fields, ["environment", "event_id", "extra", "fingerprint", "level", "message", "platform", "release", "tags", "timestamp"]);
        assert_eq!(event["event_id"], "0123456789abcdef0123456789abcdef");
        assert_eq!(event["timestamp"], "2025-11-14T18:43:36Z", "when it happened, not when it's sent");
        assert_eq!(event["level"], "error");
        assert_eq!(event["platform"], "other");
        assert_eq!(event["release"], "voisynk@0.2.0");
        assert_eq!(event["environment"], "production");
        assert_eq!(event["message"], "The speech engine stopped unexpectedly.");
        assert_eq!(event["fingerprint"], json!(["engine-stopped"]));
        assert_eq!(event["tags"], json!({ "kind": "engine-stopped", "macos": "15.6.1", "mac_model": "Mac15,3", "chip": "Apple M3", "device": "mps" }));
        assert_eq!(event["extra"], json!({ "detail": "The engine exited with status 9", "lines": report.lines_text(), "note": "After switching voices." }));
        for absent in ["user", "server_name", "contexts", "request"] {
            assert!(event.get(absent).is_none(), "{absent}");
        }
        assert!(!event.to_string().contains("Quorvel"));
        let crash = Report { kind: Kind::Crash, ..sample() }.event("x", true);
        assert_eq!((crash["level"].as_str(), crash["environment"].as_str()), (Some("fatal"), Some("development")));
    }

    #[test]
    fn wraps_the_event_in_an_envelope() {
        let event = json!({ "event_id": "0123456789abcdef0123456789abcdef", "message": "x" });
        let sent = UNIX_EPOCH + Duration::from_secs(1_763_150_000);
        let envelope = String::from_utf8(envelope(&event, sent)).unwrap();
        let lines: Vec<&str> = envelope.lines().collect();
        assert_eq!(lines.len(), 3);
        assert_eq!(serde_json::from_str::<Value>(lines[0]).unwrap(), json!({ "event_id": "0123456789abcdef0123456789abcdef", "sent_at": "2025-11-14T19:53:20Z" }));
        assert_eq!(serde_json::from_str::<Value>(lines[1]).unwrap(), json!({ "type": "event" }));
        assert_eq!(serde_json::from_str::<Value>(lines[2]).unwrap(), event);
        assert!(envelope.ends_with('\n'));
    }

    #[test]
    fn reads_the_sentry_key() {
        let dsn = Dsn::parse("https://abc123@o45.ingest.us.sentry.io/678").unwrap();
        assert_eq!(dsn, Dsn { scheme: "https".into(), key: "abc123".into(), host: "o45.ingest.us.sentry.io".into(), path: String::new(), project: "678".into() });
        // A self-hosted Sentry under a path keeps it.
        assert_eq!(Dsn::parse("https://k@example.org/sentry/9").unwrap().url(), "https://example.org/sentry/api/9/envelope/");
        assert_eq!(dsn.url(), "https://o45.ingest.us.sentry.io/api/678/envelope/");
        assert_eq!(dsn.auth("0.2.0"), "Sentry sentry_version=7, sentry_key=abc123, sentry_client=voisynk/0.2.0");
        assert_eq!(dsn.address(), "o45.ingest.us.sentry.io:443");
        let local = Dsn::parse("http://k:secret@127.0.0.1:9000/1").unwrap();
        assert_eq!((local.key.as_str(), local.url(), local.address()), ("k", "http://127.0.0.1:9000/api/1/envelope/".into(), "127.0.0.1:9000".into()));
        for wrong in ["", "abc", "https://o45.ingest.sentry.io/678", "ftp://k@host/1", "https://k@host/", "https://k@ho st/1"] {
            assert_eq!(Dsn::parse(wrong), None, "{wrong}");
        }
    }

    #[test]
    fn keeps_the_last_20_problems_and_none_without_the_sentry_key() {
        let reports = Reports::new(Dsn::parse("https://k@sentry.example/1"));
        let ids: Vec<ProblemId> = (0..25).map(|n| reports.keep(Kind::EngineRead, "x", &format!("detail {n}"), PathBuf::from("/l"), n).unwrap()).collect();
        assert_eq!(reports.problem(ids[4]), None, "too old");
        let kept = reports.problem(ids[5]).unwrap();
        assert_eq!((kept.kind, kept.detail.as_str(), kept.log_end), (Kind::EngineRead, "detail 5", 5));
        assert!(reports.problem(ids[24]).is_some());
        let unkeyed = Reports::new(None);
        assert_eq!(unkeyed.keep(Kind::EngineRead, "x", "y", PathBuf::from("/l"), 0), None);
        assert_eq!(unkeyed.problem(1), None);
    }

    #[test]
    fn names_each_kind_as_reports_group_them() {
        let all = [
            Kind::EngineStopped, Kind::EngineStart, Kind::EngineSetup, Kind::EngineRemoveOld, Kind::MissingPart, Kind::EngineRead,
            Kind::AudioPlay, Kind::CacheRead, Kind::CacheClear, Kind::Voices, Kind::VoiceDownload, Kind::UpdateVerify, Kind::UpdateGet,
            Kind::HelperSelection, Kind::HelperScreen, Kind::HelperPermissions, Kind::SettingsLoad, Kind::VoiceStatus,
            Kind::LaunchAtLogin, Kind::Crash,
        ];
        let names: Vec<String> = all.iter().map(|kind| kind.name()).collect();
        assert_eq!(
            names,
            [
                "engine-stopped", "engine-start", "engine-setup", "engine-remove-old", "missing-part", "engine-read", "audio-play",
                "cache-read", "cache-clear", "voices", "voice-download", "update-verify", "update-get", "helper-selection",
                "helper-screen", "helper-permissions", "settings-load", "voice-status", "launch-at-login", "crash"
            ]
        );
        assert_eq!(serde_json::from_str::<Kind>("\"engine-read\"").unwrap(), Kind::EngineRead);
        assert!(serde_json::from_str::<Kind>("\"anything\"").is_err(), "a window can't make up a kind");
    }

    #[test]
    fn only_the_setup_failures_that_should_not_happen_can_be_reported() {
        use crate::{download, setup};
        assert_eq!(failure_kind(setup::SETUP_FAILED), Some(Kind::EngineSetup));
        assert_eq!(failure_kind(setup::MISSING), Some(Kind::MissingPart));
        assert_eq!(failure_kind(download::VOICE_FAILED), Some(Kind::VoiceDownload));
        for known in [download::DISK_FULL, download::VOICE_OFFLINE, setup::ENGINE_OFFLINE, "Voisynk's voice isn't available on this Mac yet."] {
            assert_eq!(failure_kind(known), None, "{known}");
        }
    }

    #[test]
    fn stores_the_report_the_person_saw_with_their_note() {
        let dir = std::env::temp_dir().join(format!("voisynk-store-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let log = dir.join("engine.log");
        fs::write(&log, "18:43:36  made 3 characters in 0.1s · «Hi.»\n── The speech engine stopped again ──\nlater\n").unwrap();
        let reports = Reports::new(Dsn::parse("https://k@sentry.example/1"));
        let end = fs::metadata(&log).unwrap().len() - "later\n".len() as u64;
        let id = reports.keep(Kind::EngineStopped, "The speech engine stopped unexpectedly.", "The speech engine stopped again", log.clone(), end).unwrap();
        let preview = reports.report(id, &versions()).unwrap();
        assert_eq!(preview.lines.lines.as_deref().unwrap(), ["18:43:36  made 3 characters in 0.1s · [text]", "── The speech engine stopped again ──"]);
        let outbox = Outbox::new(dir.join("reports"));
        // The log changes after the preview (edited in Console, emptied): what's stored is still what was shown.
        fs::write(&log, "something else entirely
").unwrap();
        let event_id = reports.store(id, "After a voice change.", &versions(), &outbox, false).unwrap();
        let event: Value = serde_json::from_slice(&fs::read(outbox.dir.join(format!("{event_id}.json"))).unwrap()).unwrap();
        assert_eq!(event, preview.with_note("After a voice change.").event(&event_id, false), "what was shown, and the note");
        // Too old (or never kept): nothing is stored.
        assert_eq!(reports.store(999, "", &versions(), &outbox, false).unwrap_err().shown, TOO_OLD);
        assert_eq!(Reports::new(None).store(id, "", &versions(), &outbox, false).unwrap_err().shown, TOO_OLD);
        // A reports folder that can't be written: said plainly, the reason for the log.
        let blocked = Outbox::new(log.clone());
        let failed = reports.store(id, "", &versions(), &blocked, false).unwrap_err();
        assert_eq!(failed.shown, "Couldn't send the report. Try again.");
        assert!(failed.detail.starts_with("Couldn't store a report: "), "{}", failed.detail);
        assert_eq!(fs::read_dir(&outbox.dir).unwrap().count(), 1);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn writes_times_and_makes_event_ids_as_sentry_takes_them() {
        assert_eq!(rfc3339(UNIX_EPOCH), "1970-01-01T00:00:00Z");
        assert_eq!(rfc3339(UNIX_EPOCH + Duration::from_secs(951_782_400)), "2000-02-29T00:00:00Z");
        assert_eq!(rfc3339(UNIX_EPOCH + Duration::from_secs(1_798_761_599)), "2026-12-31T23:59:59Z");
        let (a, b) = (new_event_id(), new_event_id());
        assert!(a.len() == 32 && a.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()), "{a}");
        assert_ne!(a, b);
    }

    #[test]
    fn reads_the_versions_of_this_mac() {
        let versions = Versions::of_this_mac("0.2.0");
        assert_eq!(versions.voisynk, "0.2.0");
        assert!(versions.macos.split('.').all(|part| part.parse::<u32>().is_ok()), "{}", versions.macos);
        assert_ne!(versions.model, "unknown");
        assert_ne!(versions.chip, "unknown");
    }

    // MARK: the waiting list and the sender

    /// A fake Sentry on 127.0.0.1: it answers each request with the next of `answers` (a status and its body; a 429
    /// says Retry-After: 120), the last one again once they run out, and keeps each request as (head, body).
    struct FakeSentry {
        dsn: Dsn,
        requests: std::sync::Arc<Mutex<Vec<(String, String)>>>,
    }

    fn fake_sentry(answers: Vec<(u16, String)>) -> FakeSentry {
        use std::io::{BufRead, BufReader, Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let requests = std::sync::Arc::new(Mutex::new(Vec::new()));
        let kept = requests.clone();
        thread::spawn(move || {
            for (n, stream) in listener.incoming().enumerate() {
                let Ok(mut stream) = stream else { return };
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut head = String::new();
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                        break;
                    }
                    head.push_str(&line);
                }
                let length = head.lines().find_map(|line| line.to_lowercase().strip_prefix("content-length:").map(|n| n.trim().parse::<usize>().unwrap())).unwrap_or(0);
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                kept.lock().unwrap().push((head, String::from_utf8(body).unwrap()));
                let (status, said) = answers[n.min(answers.len() - 1)].clone();
                let wait = if status == 429 { "Retry-After: 120\r\n" } else { "" };
                let _ = write!(stream, "HTTP/1.1 {status} X\r\nContent-Length: {}\r\n{wait}Connection: close\r\n\r\n{said}", said.len());
            }
        });
        FakeSentry { dsn: Dsn::parse(&format!("http://k@127.0.0.1:{port}/1")).unwrap(), requests }
    }

    fn outbox(name: &str) -> Outbox {
        let dir = std::env::temp_dir().join(format!("voisynk-reports-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        Outbox::new(dir)
    }

    /// Store an event with a new id, written `age` ago; its id.
    fn stored(outbox: &Outbox, age: Duration) -> String {
        let id = new_event_id();
        outbox.store(&json!({ "event_id": id, "message": "x" })).unwrap();
        let file = fs::File::options().write(true).open(outbox.dir.join(format!("{id}.json"))).unwrap();
        file.set_modified(SystemTime::now() - age).unwrap();
        id
    }

    fn ids(outbox: &Outbox) -> Vec<String> {
        outbox.waiting().iter().map(|path| path.file_stem().unwrap().to_string_lossy().into_owned()).collect()
    }

    #[test]
    fn stores_each_report_whole_and_lists_the_oldest_first() {
        let outbox = outbox("store");
        let newer = stored(&outbox, Duration::from_secs(10));
        let older = stored(&outbox, Duration::from_secs(20));
        assert_eq!(ids(&outbox), [older.clone(), newer]);
        let event: Value = serde_json::from_slice(&fs::read(outbox.dir.join(format!("{older}.json"))).unwrap()).unwrap();
        assert_eq!(event, json!({ "event_id": older, "message": "x" }), "the event exactly as it will be sent");
        assert_eq!(fs::read_dir(&outbox.dir).unwrap().count(), 2, "no .part left behind");
        assert!(outbox.store(&json!({ "message": "no id" })).is_err());
        fs::remove_dir_all(&outbox.dir).unwrap();
    }

    #[test]
    fn sends_the_waiting_reports_and_deletes_what_sentry_took() {
        let sentry = fake_sentry(vec![(200, "{}".into())]);
        let outbox = outbox("delivered");
        let id = stored(&outbox, Duration::from_secs(5));
        assert_eq!(send_waiting(&outbox, &sentry.dsn, "0.2.0", &|_| panic!("nothing to log")), None);
        assert!(outbox.waiting().is_empty());
        let requests = sentry.requests.lock().unwrap();
        let (head, body) = &requests[0];
        assert!(head.starts_with("POST /api/1/envelope/ HTTP/1.1\r\n"), "{head}");
        assert!(head.to_lowercase().contains("x-sentry-auth: sentry sentry_version=7, sentry_key=k, sentry_client=voisynk/0.2.0\r\n"), "{head}");
        assert!(head.to_lowercase().contains("content-type: application/x-sentry-envelope\r\n"), "{head}");
        let lines: Vec<&str> = body.lines().collect();
        assert_eq!(serde_json::from_str::<Value>(lines[0]).unwrap()["event_id"], id.as_str());
        assert_eq!(serde_json::from_str::<Value>(lines[2]).unwrap(), json!({ "event_id": id, "message": "x" }));
        fs::remove_dir_all(&outbox.dir).unwrap();
    }

    #[test]
    fn keeps_a_report_sentry_could_not_take_yet_with_the_same_event_id() {
        let outbox = outbox("later");
        let id = stored(&outbox, Duration::from_secs(5));
        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap(); // closed again at once
        let offline = Dsn::parse(&format!("http://k@{closed}/1")).unwrap();
        assert_eq!(send_waiting(&outbox, &offline, "0.2.0", &|_| panic!("nothing to log")), None);
        assert_eq!(ids(&outbox), std::slice::from_ref(&id), "no connection: kept");
        let sentry = fake_sentry(vec![(503, "down".into()), (429, "slow down".into()), (200, "{}".into())]);
        assert_eq!(send_waiting(&outbox, &sentry.dsn, "0.2.0", &|_| panic!("nothing to log")), None);
        assert_eq!(ids(&outbox), std::slice::from_ref(&id), "503: kept");
        assert_eq!(send_waiting(&outbox, &sentry.dsn, "0.2.0", &|_| panic!("nothing to log")), Some(Duration::from_secs(120)));
        assert_eq!(ids(&outbox), std::slice::from_ref(&id), "429: kept, and Sentry's wait is kept");
        assert_eq!(send_waiting(&outbox, &sentry.dsn, "0.2.0", &|_| panic!("nothing to log")), None);
        assert!(outbox.waiting().is_empty());
        // Every try carried the same event, so Sentry counts it once even if an answer was lost.
        let sent: Vec<Value> = sentry.requests.lock().unwrap().iter().map(|(_, body)| serde_json::from_str(body.lines().nth(2).unwrap()).unwrap()).collect();
        assert_eq!(sent.len(), 3);
        assert!(sent.iter().all(|event| event["event_id"] == id.as_str()));
        fs::remove_dir_all(&outbox.dir).unwrap();
    }

    #[test]
    fn deletes_a_report_sentry_refuses_and_logs_why() {
        let reason = format!("{{\"detail\":\"bad envelope\"}}{}", "é".repeat(200));
        let sentry = fake_sentry(vec![(400, reason.clone())]);
        let outbox = outbox("refused");
        stored(&outbox, Duration::from_secs(5));
        let logged = Mutex::new(Vec::new());
        send_waiting(&outbox, &sentry.dsn, "0.2.0", &|line| logged.lock().unwrap().push(line.to_string()));
        assert!(outbox.waiting().is_empty());
        let logged = logged.into_inner().unwrap();
        let kept = &reason[..199]; // 200 bytes would cut an "é" in half
        assert_eq!(logged, [format!("Sentry refused a report (400: {kept})")]);
        fs::remove_dir_all(&outbox.dir).unwrap();
    }

    #[test]
    fn says_what_each_answer_means() {
        assert_eq!(outcome(200, None, b""), Sent::Delivered);
        assert_eq!(outcome(429, Some(" 30 "), b""), Sent::Later { after: Some(Duration::from_secs(30)) });
        assert_eq!(outcome(429, Some("Wed, 21 Oct 2026 07:28:00 GMT"), b""), Sent::Later { after: Some(Duration::from_secs(60)) });
        assert_eq!(outcome(502, None, b"bad gateway"), Sent::Later { after: None });
        assert_eq!(outcome(413, None, b" too big \n"), Sent::Refused("413: too big".into()));
        // At most an hour, whatever Sentry says: a sum past the end of time would stop the sender.
        assert_eq!(outcome(429, Some("18446744073709551615"), b""), Sent::Later { after: Some(Duration::from_secs(3600)) });
        // A redirect isn't followed: posting a report again elsewhere isn't what the person agreed to.
        assert!(matches!(outcome(307, None, b""), Sent::Refused(_)));
    }

    #[test]
    fn cleans_the_message_shown_too() {
        let mut shown = problem(Kind::EngineStopped, "");
        shown.shown = "Couldn't open «Letter.txt» in /Users/sam/Documents".into();
        let report = Report::build(&shown, Ok(vec![]), &versions());
        assert_eq!(report.message.replace(&home(), "~"), "Couldn't open [text] in ~/Documents");
    }

    #[test]
    fn drops_reports_older_than_30_days_and_beyond_10_and_never_sends_a_part() {
        let outbox = outbox("tidy");
        let expired = stored(&outbox, Duration::from_secs(31 * 24 * 60 * 60));
        let mut ages: Vec<String> = (1..=11).map(|n| stored(&outbox, Duration::from_secs(1000 - n))).collect(); // oldest first
        fs::write(outbox.dir.join("0123456789abcdef0123456789abcdef.json.part"), b"{\"event_id\":\"half").unwrap();
        outbox.tidy(SystemTime::now());
        ages.remove(0);
        assert_eq!(ids(&outbox), ages, "the expired one and the oldest beyond 10 are gone");
        assert!(!ids(&outbox).contains(&expired));
        let sentry = fake_sentry(vec![(200, "{}".into())]);
        send_waiting(&outbox, &sentry.dsn, "0.2.0", &|_| {});
        assert_eq!(sentry.requests.lock().unwrap().len(), 10, "the .part isn't sent");
        assert!(outbox.dir.join("0123456789abcdef0123456789abcdef.json.part").exists(), "a .part being written is left alone");
        fs::remove_dir_all(&outbox.dir).unwrap();
    }

    #[test]
    fn the_sender_sends_at_launch_and_when_a_report_is_stored() {
        let sentry = fake_sentry(vec![(200, "{}".into())]);
        let outbox = outbox("sender");
        stored(&outbox, Duration::from_secs(5));
        let sender = start_sender(outbox.clone(), sentry.dsn.clone(), "0.2.0".into(), |_| {});
        let sent = |count: usize| {
            let deadline = Instant::now() + Duration::from_secs(5);
            while Instant::now() < deadline && (sentry.requests.lock().unwrap().len() < count || !outbox.waiting().is_empty()) {
                thread::sleep(Duration::from_millis(20));
            }
            sentry.requests.lock().unwrap().len() == count && outbox.waiting().is_empty()
        };
        assert!(sent(1), "at launch");
        stored(&outbox, Duration::ZERO);
        sender.wake();
        assert!(sent(2), "once stored");
        fs::remove_dir_all(&outbox.dir).unwrap();
    }

    // MARK: crashes

    fn data_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("voisynk-crash-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_run_that_did_not_quit_normally_is_found_at_the_next_launch() {
        let data = data_dir("running");
        let first = Running::begin(&data);
        assert_eq!(first.crashed, None, "the first launch");
        let note: Value = serde_json::from_slice(&fs::read(data.join("running")).unwrap()).unwrap();
        assert_eq!(note["pid"], std::process::id());
        // It ended some other way: the next launch finds the note, and when that run started.
        let second = Running::begin(&data);
        assert_eq!(second.crashed, Some(UNIX_EPOCH + Duration::from_secs(note["started"].as_u64().unwrap())));
        second.end(); // a normal quit
        assert!(!data.join("running").exists());
        assert_eq!(Running::begin(&data).crashed, None);
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn a_crash_is_reported_from_its_panic_note_and_the_log_as_it_ended() {
        let data = data_dir("problem");
        let log = data.join("engine.log");
        fs::write(&log, "18:41:02  engine on http://127.0.0.1:1 · device cpu · cache /c\n── 18:43:36 · New reading from Safari · Heart · 9 characters ──\n   «Hi there.»\n").unwrap();
        let end = fs::metadata(&log).unwrap().len();
        let started = SystemTime::now() - Duration::from_secs(60);
        let note = json!({ "time": SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs(), "place": "src/lib.rs:12", "message": "index out of bounds" });
        fs::write(data.join("crash.json"), note.to_string()).unwrap();
        let reports = Reports::new(Dsn::parse("https://k@sentry.example/1"));
        let id = keep_crash(&reports, &data, started, log.clone(), end, None).unwrap();
        let problem = reports.problem(id).unwrap();
        assert_eq!((problem.kind, problem.shown.as_str()), (Kind::Crash, "Voisynk quit unexpectedly last time."));
        assert_eq!(problem.detail, "Panicked at src/lib.rs:12: index out of bounds");
        assert!(!data.join("crash.json").exists(), "asked once: it isn't asked about again");
        let report = reports.report(id, &versions()).unwrap();
        assert_eq!(report.lines.lines.as_ref().unwrap().len(), 2, "the log as it ended, without what was read");
        assert_eq!(report.event("x", false)["level"], "fatal");
        // A native crash, a Force Quit or a power cut leaves no panic note; a panic in a run that then quit normally
        // left one that isn't about this crash.
        let stale = json!({ "time": 1, "place": "src/old.rs:1", "message": "old" });
        fs::write(data.join("crash.json"), stale.to_string()).unwrap();
        let id = keep_crash(&reports, &data, started, log.clone(), end, None).unwrap();
        assert_eq!(reports.problem(id).unwrap().detail, "");
        assert!(!data.join("crash.json").exists());
        // Without the Sentry key: nothing to ask.
        assert_eq!(keep_crash(&Reports::new(None), &data, started, log, end, None), None);
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn a_panic_writes_where_it_happened_and_its_cleaned_message() {
        if let Some(data) = std::env::var_os("VOISYNK_TEST_PANIC_INTO") {
            catch_panics(PathBuf::from(data));
            // The first panic is the cause: one that follows (a lock it poisoned) doesn't replace it.
            let _ = std::thread::spawn(|| panic!("couldn't read '/Users/sam/notes.txt' for «Quorvel bramishes» and the rest")).join();
            panic!("a later panic");
        }
        // In a child process (this test again), so the panic ends that process, not this one.
        let data = data_dir("panic");
        let child = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "report::tests::a_panic_writes_where_it_happened_and_its_cleaned_message", "--test-threads=1"])
            .env("VOISYNK_TEST_PANIC_INTO", &data)
            .output()
            .unwrap();
        assert!(!child.status.success());
        let note: Value = serde_json::from_slice(&fs::read(data.join("crash.json")).unwrap()).unwrap();
        assert!(note["place"].as_str().unwrap().starts_with("src/report.rs:"), "{note}");
        assert_eq!(note["message"], "couldn't read [text]");
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
        assert!(now - note["time"].as_u64().unwrap() < 60);
        fs::remove_dir_all(data).unwrap();
    }

    // MARK: the test that proves it

    /// A made-up sentence: none of its words can turn up in a report by chance.
    const SENTENCE: &str = "Quorvel bramishes the tindlewort at Plaxmouth.";

    /// The engine, stopped however the test ends.
    struct EngineRun(std::process::Child);

    impl Drop for EngineRun {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    /// Kokoro's model as the engine loads it (`--models-dir`), from the Hugging Face cache, with `broken` voice's file
    /// replaced by one that can't be read: a piece in that voice fails inside Kokoro, as a real failure does. The other
    /// voices the engine lists are taken from the cache when it has them; one it lacks is never loaded (no warm-up), so
    /// a stand-in will do.
    fn models_with_a_broken_voice(engine_dir: &Path, into: &Path, broken: &str) -> PathBuf {
        let hub = std::env::var_os("HF_HOME").map_or_else(|| PathBuf::from(home()).join(".cache/huggingface"), PathBuf::from).join("hub");
        let snapshots = hub.join("models--hexgrad--Kokoro-82M/snapshots");
        let snapshot = fs::read_dir(&snapshots)
            .ok()
            .and_then(|entries| {
                entries.filter_map(Result::ok).map(|entry| entry.path()).find(|path| path.join("kokoro-v1_0.pth").is_file() && path.join("voices/af_heart.pt").is_file())
            })
            .unwrap_or_else(|| panic!("Kokoro's model isn't in {}: run the engine once and read something (cd adapters/speech/kokoro && uv run server.py)", snapshots.display()));
        let models = into.join("models");
        fs::create_dir_all(models.join("voices")).unwrap();
        for file in ["config.json", "kokoro-v1_0.pth"] {
            std::os::unix::fs::symlink(snapshot.join(file), models.join(file)).unwrap();
        }
        let voices = fs::read_to_string(engine_dir.join("voices.txt")).unwrap();
        for voice in voices.lines().filter_map(|line| line.split('#').next()).map(str::trim).filter(|voice| !voice.is_empty()) {
            let (file, cached) = (models.join("voices").join(format!("{voice}.pt")), snapshot.join("voices").join(format!("{voice}.pt")));
            if voice == broken || !cached.is_file() {
                fs::write(file, "not a voice").unwrap();
            } else {
                std::os::unix::fs::symlink(cached, file).unwrap();
            }
        }
        models
    }

    /// POST `body` to the engine at `address` ("127.0.0.1:port"): its status and its body.
    fn post(address: &str, path: &str, body: &str) -> (u16, String) {
        use std::io::{Read, Write};
        let mut stream = std::net::TcpStream::connect(address).unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(180))).unwrap();
        write!(stream, "POST {path} HTTP/1.1\r\nHost: {address}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        let status = answer.split(' ').nth(1).and_then(|code| code.parse().ok()).unwrap_or(0);
        (status, answer.split_once("\r\n\r\n").map(|(_, body)| body.to_string()).unwrap_or_default())
    }

    /// The test that proves it: the real engine reads a made-up sentence, once well and once with a failure, beside the
    /// app's header for that reading, and the report built from that log holds no word of the sentence.
    #[test]
    fn a_report_from_the_real_engine_holds_no_word_of_what_was_read() {
        let engine_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../adapters/speech/kokoro");
        let python = engine_dir.join(".venv/bin/python");
        assert!(python.is_file(), "the engine's .venv isn't there: link it (the plan's Task 0)");
        let dir = std::env::temp_dir().join(format!("voisynk-proof-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let models = models_with_a_broken_voice(&engine_dir, &dir, "af_bella");
        let log_path = dir.join("engine.log");
        // The reading's header, as the app writes it (logbook.ts readingHeader), then the engine's lines after it.
        let header = format!(
            "\n── 18:43:36 · New reading from Safari · Heart · 46 characters ──\n   «{SENTENCE}»\n   about: 46 characters · Latin · longest word 10 letters\n"
        );
        fs::write(&log_path, header).unwrap();
        let log = fs::OpenOptions::new().append(true).open(&log_path).unwrap();
        let mut command = Command::new(&python);
        command
            .current_dir(&engine_dir)
            .args(["server.py", "--port", "0", "--no-warm-up", "--device", "cpu", "--exit-with", &std::process::id().to_string()])
            .arg("--models-dir")
            .arg(&models)
            .arg("--cache-dir")
            .arg(dir.join("cache"))
            .stdout(log.try_clone().unwrap())
            .stderr(log);
        let _engine = EngineRun(command.spawn().unwrap());
        let deadline = Instant::now() + Duration::from_secs(60);
        let address = loop {
            let text = fs::read_to_string(&log_path).unwrap();
            if let Some(url) = text.lines().find_map(crate::engine::engine_url) {
                break url.trim_start_matches("http://").to_string();
            }
            assert!(Instant::now() < deadline, "the engine didn't start:\n{text}");
            thread::sleep(Duration::from_millis(100));
        };
        let read = |voice: &str| post(&address, "/api/speech", &json!({ "text": SENTENCE, "voice": voice }).to_string());
        assert_eq!(read("af_heart").0, 200);
        let (status, failed) = read("af_bella");
        assert_eq!(status, 500, "{failed}");
        // The failure, as the reading window logs it (plain.ts, through log_problem).
        let error = serde_json::from_str::<Value>(&failed).unwrap()["error"].as_str().unwrap().to_string();
        let detail = format!("The speech engine couldn't read a piece of text: {error}");
        let mut file = fs::OpenOptions::new().append(true).open(&log_path).unwrap();
        std::io::Write::write_all(&mut file, format!("── {detail} ──\n").as_bytes()).unwrap();
        let end = fs::metadata(&log_path).unwrap().len();

        let reports = Reports::new(Dsn::parse("https://k@sentry.example/1"));
        let id = reports.keep(Kind::EngineRead, "The speech engine couldn't read this. Try again.", &detail, log_path.clone(), end).unwrap();
        let report = reports.report(id, &Versions::of_this_mac("0.2.0")).unwrap().with_note("It stopped on the second voice.");
        let sent = format!("{}\n{}", report.text(), report.event(&new_event_id(), false));
        let log = fs::read_to_string(&log_path).unwrap();
        assert!(log.contains("made 46 characters") && log.contains("piece that failed"), "the engine read it, and failed once:\n{log}");
        assert!(log.contains("Quorvel"), "the log on the Mac keeps how each reading starts");
        for word in SENTENCE.trim_end_matches('.').split(' ').filter(|word| word.len() > 3) {
            assert!(!sent.to_lowercase().contains(&word.to_lowercase()), "{word} is in the report:\n{sent}");
        }
        // What stands in for the text is there.
        assert!(sent.contains("made 46 characters in") && sent.contains("· [text]"), "{sent}");
        assert!(sent.contains("piece that failed: about: 46 characters · Latin · longest word 10 letters"), "{sent}");
        assert!(sent.contains("   about: 46 characters · Latin · longest word 10 letters"), "{sent}");
        drop(_engine);
        fs::remove_dir_all(dir).unwrap();
    }
}
