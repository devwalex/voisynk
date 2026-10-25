//! Runs the speech engine (adapters/speech/kokoro/server.py) for as long as the app runs.
//! It follows the engine's log for its address and readiness, restarts it once if it exits on its own, and
//! stops it with SIGTERM (then SIGKILL after 5 s) when the app quits or the device changes; if the app dies
//! without quitting, the engine notices (--exit-with) and exits by itself.
//! Once the engine is installed (its .venv exists; a partial one fails offline, and the online retry completes it),
//! `uv run --offline` starts it, so a start never waits for the network. A fresh clone's first start, and the one
//! automatic retry after uv itself failed (before the engine printed its address), run online and can download
//! packages; a retry after the engine crashed stays offline.
//!
//! Locks: `lifecycle` is held for the whole of a start or a stop, so two can't interleave and leave an engine
//! running that nobody tracks. `inner` is taken after `lifecycle` (never the other way round) and held only for
//! quick reads and writes: never across an emit, a call into Tauri, a sleep or a wait for the engine. A status
//! change is stored under `inner` and emitted after it's unlocked (`publish`).

use std::collections::VecDeque;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

/// After this many minutes without reading, the engine speaks a short word to stay in memory (about 0.5 s of work).
const KEEP_WARM_MINUTES: &str = "3";

/// What the windows show about the engine; emitted as "engine-status" on every change.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum EngineStatus {
    Starting,
    Ready { url: String },
    Stopped,
    Failed { error: String },
}

/// The engine's address from its start-up line ("engine on http://127.0.0.1:8787 · device …"), if this is it.
pub fn engine_url(line: &str) -> Option<String> {
    let start = line.find("engine on http://127.0.0.1:")? + "engine on ".len();
    let rest = &line[start..];
    let end = rest.find(|c: char| c.is_whitespace()).unwrap_or(rest.len());
    Some(rest[..end].to_string())
}

/// Whether this log line says the engine is ready: warmed up, or its warm-up failed. Ready means the engine
/// answers; a failed warm-up only costs the first request's speed (it loads the model or returns a readable error).
pub fn is_ready(line: &str) -> bool {
    line.contains("warm-up done") || line.contains("warm-up failed")
}

/// How many of the engine's last log lines a failure shows.
const LAST_LINES: usize = 12;

/// How big the engine log grows before a new one starts (the old one is kept as engine.log.1).
const LOG_LIMIT: u64 = 10 * 1024 * 1024;

struct Inner {
    child: Option<Child>,
    status: EngineStatus,
    /// Bumped by every status change, so an older change is never emitted after a newer one.
    version: u64,
    url: Option<String>,
    /// Unexpected exits since the engine was last ready or started by hand.
    restarts: u32,
    /// Bumped by every start and stop; the threads of an older process do nothing.
    generation: u64,
    last_lines: VecDeque<String>,
    /// The app has quit (`shutdown`): no engine starts again.
    closed: bool,
}

/// A status change to emit (with `Engine::publish`) once `inner` is unlocked.
#[must_use]
struct Change {
    version: u64,
    status: EngineStatus,
}

impl Inner {
    /// Store `status`; the caller emits the change after unlocking.
    fn set_status(&mut self, status: EngineStatus) -> Change {
        self.version += 1;
        self.status = status.clone();
        Change { version: self.version, status }
    }
}

#[derive(Clone)]
pub struct Engine {
    app: AppHandle,
    repo: PathBuf,
    origin: String,
    inner: Arc<Mutex<Inner>>,
    /// Held for the whole of a start or a stop.
    lifecycle: Arc<Mutex<()>>,
    /// The version of the last status emitted; locked only in `publish`.
    emitted: Arc<Mutex<u64>>,
    /// ~/Library/Logs/Voisynk/engine.log: the engine's output, and the app's notes on what is being read.
    log: Option<Arc<Mutex<File>>>,
}

impl Engine {
    /// `origin`: the app's window origin, which the engine must allow (--allow-origin).
    pub fn new(app: AppHandle, repo: PathBuf, origin: String) -> Self {
        let inner = Inner {
            child: None,
            status: EngineStatus::Stopped,
            version: 0,
            url: None,
            restarts: 0,
            generation: 0,
            last_lines: VecDeque::new(),
            closed: false,
        };
        Self {
            app,
            repo,
            origin,
            inner: Arc::new(Mutex::new(inner)),
            lifecycle: Arc::new(Mutex::new(())),
            emitted: Arc::new(Mutex::new(0)),
            log: open_log(),
        }
    }

    /// Add `text` to the engine log, between the engine's own lines (e.g. where a new reading starts).
    pub fn note(&self, text: &str) {
        if let Some(log) = &self.log {
            let _ = writeln!(log.lock().unwrap(), "{text}");
        }
    }

    pub fn status(&self) -> EngineStatus {
        self.inner.lock().unwrap().status.clone()
    }

    /// Emit "engine-status" for `change`. Call it with `inner` unlocked. Two threads can race between unlocking
    /// and emitting, so a change older than one already emitted is dropped: the windows end on the newest status.
    /// Nothing else is locked under `emitted`, and the app's own listener (the menu-bar label) doesn't wait.
    /// With Tauri's `tracing` feature on, emitting to a window (eval_script) waits for the main thread, which would
    /// deadlock a publish under `lifecycle` against quit (shutdown waits for `lifecycle` there); the feature is off.
    fn publish(&self, change: Change) {
        let mut emitted = self.emitted.lock().unwrap();
        if change.version > *emitted {
            *emitted = change.version;
            let _ = self.app.emit("engine-status", change.status);
        }
    }

    /// Stop any running engine, then start one on `device` ("auto", "cpu" or "mps"). Stopping can take 5 s, so
    /// the app calls this off the main thread (except at launch, when nothing runs yet).
    pub fn start(&self, device: &str) {
        self.start_with(|| device.to_string());
    }

    /// `start`, on the device `device()` names once any start or stop under way has finished: of two quick
    /// changes, the last one wins. A start by hand allows one automatic restart again.
    /// Does nothing once the app has quit (`shutdown`).
    pub fn start_with(&self, device: impl FnOnce() -> String) {
        let _lifecycle = self.lifecycle.lock().unwrap();
        if self.inner.lock().unwrap().closed {
            return;
        }
        self.halt();
        self.inner.lock().unwrap().restarts = 0;
        self.spawn(&device(), false);
    }

    /// Stop the engine for good, when the app quits: a start or restart still waiting for `lifecycle` then does
    /// nothing, so no engine starts after this one has stopped.
    pub fn shutdown(&self) {
        let _lifecycle = self.lifecycle.lock().unwrap();
        self.inner.lock().unwrap().closed = true;
        self.halt();
    }

    /// Restart the engine after it exited on its own, unless it was started or stopped since then, or the app quit.
    /// After `uv_failure` (an exit before the engine printed its address) the retry runs online, so it can download
    /// what an offline start lacked; after a crash it follows the .venv rule.
    fn respawn(&self, device: &str, generation: u64, uv_failure: bool) {
        let _lifecycle = self.lifecycle.lock().unwrap();
        let (current, closed) = {
            let inner = self.inner.lock().unwrap();
            (inner.generation, inner.closed)
        };
        if current == generation && !closed {
            self.spawn(device, uv_failure);
        }
    }

    /// Stop the running engine, if any, and report it stopped. Called with `lifecycle` held; `inner` is held only to
    /// take the engine out, not while it's stopping.
    fn halt(&self) {
        let child = {
            let mut inner = self.inner.lock().unwrap();
            inner.generation += 1; // the old engine's threads stand down
            inner.child.take()
        };
        if let Some(child) = child {
            terminate(child);
        }
        let change = self.inner.lock().unwrap().set_status(EngineStatus::Stopped);
        self.publish(change);
    }

    /// Start an engine on `device`, and the threads that follow it: offline when it's installed, unless this retries
    /// after uv itself failed (see `uv_offline`). Called with `lifecycle` held and no engine running; `inner` isn't
    /// held yet.
    fn spawn(&self, device: &str, retrying_after_uv_failure: bool) {
        let offline = uv_offline(self.engine_dir().join(".venv").is_dir(), retrying_after_uv_failure);
        let spawned = match find_uv() {
            Some(uv) => {
                self.note(start_note(offline));
                self.command(&uv, device, offline).spawn().map_err(|err| format!("Could not start the speech engine: {err}"))
            }
            None => Err("Install uv to run the speech engine: https://docs.astral.sh/uv/".to_string()),
        };
        let mut inner = self.inner.lock().unwrap();
        inner.generation += 1;
        inner.url = None;
        inner.last_lines.clear();
        let generation = inner.generation;
        let mut child = match spawned {
            Ok(child) => child,
            Err(error) => {
                let change = inner.set_status(EngineStatus::Failed { error });
                drop(inner);
                return self.publish(change);
            }
        };
        let (stdout, stderr) = (child.stdout.take(), child.stderr.take());
        inner.child = Some(child);
        let change = inner.set_status(EngineStatus::Starting);
        drop(inner);
        self.publish(change);
        if let Some(stdout) = stdout {
            self.follow(stdout, generation);
        }
        if let Some(stderr) = stderr {
            self.follow(stderr, generation);
        }
        self.watch(device.to_string(), generation);
    }

    /// The engine's project, which `uv run` runs in: adapters/speech/kokoro.
    fn engine_dir(&self) -> PathBuf {
        self.repo.join("adapters/speech/kokoro")
    }

    /// `uv run [--offline] server.py …` for `device`, in a process group of its own.
    fn command(&self, uv: &Path, device: &str, offline: bool) -> Command {
        let app_pid = std::process::id().to_string();
        let mut command = Command::new(uv);
        command
            // --offline: uv uses its cache and checks nothing online. Without it, uv re-checks en_core_web_sm (a
            // direct-URL package on GitHub) whenever its cached answer expires, and a slow GitHub failed the start.
            .args(uv_run_args(offline))
            // --exit-with: if the app crashes or is killed, the engine (about 2 GB) doesn't stay behind.
            // --keep-warm: macOS pages an idle engine out, and the next reading would wait seconds for it.
            .args(["--port", "0", "--device", device, "--allow-origin", &self.origin, "--exit-with", &app_pid])
            .args(["--keep-warm", KEEP_WARM_MINUTES])
            .current_dir(self.engine_dir())
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        // Its own process group, so stopping it reaches the Python engine under uv as well (see `terminate`).
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut command, 0);
        command
    }

    /// Read the engine's output line by line: log it, and pick out its address and readiness.
    fn follow(&self, output: impl Read + Send + 'static, generation: u64) {
        let engine = self.clone();
        thread::spawn(move || {
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                engine.note(&line);
                if let Some(change) = engine.keep_line(&line, generation) {
                    engine.publish(change);
                }
            }
        });
    }

    /// Keep a line of the engine's output for a failure to show; the change to emit when it says the engine is ready.
    fn keep_line(&self, line: &str, generation: u64) -> Option<Change> {
        let mut inner = self.inner.lock().unwrap();
        if inner.generation != generation {
            return None;
        }
        inner.last_lines.push_back(line.to_string());
        if inner.last_lines.len() > LAST_LINES {
            inner.last_lines.pop_front();
        }
        if let Some(url) = engine_url(line) {
            inner.url = Some(url);
        }
        if !is_ready(line) {
            return None;
        }
        let url = inner.url.clone()?;
        inner.restarts = 0;
        Some(inner.set_status(EngineStatus::Ready { url }))
    }

    /// Wait for the engine to exit; an exit nobody asked for restarts it once, then counts as a failure.
    fn watch(&self, device: String, generation: u64) {
        let engine = self.clone();
        thread::spawn(move || loop {
            thread::sleep(Duration::from_millis(250));
            let mut inner = engine.inner.lock().unwrap();
            if inner.generation != generation {
                return; // stopped or restarted on purpose
            }
            let exited = match inner.child.as_mut().map(|child| child.try_wait()) {
                Some(Ok(Some(_))) | Some(Err(_)) | None => true,
                Some(Ok(None)) => false,
            };
            if !exited {
                continue;
            }
            inner.child = None;
            match after_exit(inner.restarts) {
                AfterExit::Restart => {
                    inner.restarts += 1;
                    let uv_failure = uv_failed(inner.url.is_some());
                    drop(inner);
                    engine.respawn(&device, generation, uv_failure);
                }
                AfterExit::Fail => {
                    let lines: Vec<String> = inner.last_lines.iter().cloned().collect();
                    let change = inner.set_status(EngineStatus::Failed {
                        error: format!("The speech engine stopped. Its last log lines:\n{}", lines.join("\n")),
                    });
                    drop(inner);
                    engine.publish(change);
                }
            }
            return;
        });
    }
}

/// Stop the engine's process group, uv and the Python engine under it (uv passes SIGTERM on, but not SIGKILL):
/// SIGTERM, then SIGKILL if uv hasn't exited within 5 s. The group is signalled only while uv is unreaped, so its
/// number can't belong to anything else yet.
fn terminate(mut child: Child) {
    let group = format!("-{}", child.id());
    // Quietly: a group that has gone already makes kill print "No such process".
    let signal = |name: &str| Command::new("kill").args([name, "--", &group]).stdout(Stdio::null()).stderr(Stdio::null()).status();
    let _ = signal("-TERM");
    let deadline = Instant::now() + Duration::from_secs(5);
    while matches!(child.try_wait(), Ok(None)) && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(50));
    }
    if let Ok(None) = child.try_wait() {
        let _ = signal("-KILL");
        let _ = child.kill();
    }
    let _ = child.wait();
}

/// uv on the PATH, or in the places its installers use (an app started from Finder gets a short PATH).
fn find_uv() -> Option<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    let mut places: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    places.extend([home.join(".local/bin"), home.join(".cargo/bin"), "/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    places.into_iter().map(|dir| dir.join("uv")).find(|path| path.is_file())
}

/// ~/Library/Logs/Voisynk/engine.log, appended to (None if it can't be opened: logging is best effort). Over 10 MB,
/// it becomes engine.log.1 and a new one starts.
fn open_log() -> Option<Arc<Mutex<File>>> {
    let dir = Path::new(&std::env::var_os("HOME")?).join("Library/Logs/Voisynk");
    fs::create_dir_all(&dir).ok()?;
    let path = dir.join("engine.log");
    rotate_log(&path, LOG_LIMIT);
    let file = OpenOptions::new().create(true).append(true).open(path).ok()?;
    Some(Arc::new(Mutex::new(file)))
}

/// What to do when the engine exits on its own.
#[derive(Debug, PartialEq)]
pub enum AfterExit {
    Restart,
    Fail,
}

/// The engine exited on its own after `restarts` such exits since it was last ready or started by hand: the first
/// restarts it, the next is a failure.
pub fn after_exit(restarts: u32) -> AfterExit {
    if restarts == 0 { AfterExit::Restart } else { AfterExit::Fail }
}

/// Whether `uv run` starts the engine offline: when its environment (.venv) exists, except for the automatic retry
/// after uv itself failed (it may need to download packages).
pub fn uv_offline(venv_exists: bool, retrying_after_uv_failure: bool) -> bool {
    venv_exists && !retrying_after_uv_failure
}

/// Whether an exit nobody asked for was uv's (or the install's) rather than the engine's: the engine hadn't printed
/// its address yet.
pub fn uv_failed(printed_address: bool) -> bool {
    !printed_address
}

/// `uv`'s arguments up to the engine's own: `run [--offline] server.py`.
pub fn uv_run_args(offline: bool) -> &'static [&'static str] {
    if offline { &["run", "--offline", "server.py"] } else { &["run", "server.py"] }
}

/// The engine log's note on how the engine is being started, in the style of the windows' headers (without their
/// time: the engine's own lines around it carry one).
pub fn start_note(offline: bool) -> &'static str {
    if offline {
        "── Starting the speech engine (offline: uv checks nothing online) ──"
    } else {
        "── Starting the speech engine (online: uv may download packages) ──"
    }
}

/// Move the log at `path` to `<path>.1` (replacing an older one) when it's over `limit` bytes, so a new one starts.
fn rotate_log(path: &Path, limit: u64) {
    if fs::metadata(path).is_ok_and(|meta| meta.len() > limit) {
        let mut old = path.as_os_str().to_owned();
        old.push(".1");
        let _ = fs::rename(path, old);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restarts_once_then_fails() {
        assert_eq!(after_exit(0), AfterExit::Restart);
        assert_eq!(after_exit(1), AfterExit::Fail);
        assert_eq!(after_exit(7), AfterExit::Fail);
    }

    #[test]
    fn starts_offline_once_the_engine_is_installed() {
        assert!(uv_offline(true, false)); // installed: no network needed
        assert!(!uv_offline(false, false)); // a fresh clone's first start downloads the packages
        assert!(!uv_offline(true, true)); // the automatic retry goes online (e.g. uv.lock needs new packages)
        assert!(!uv_offline(false, true));
    }

    #[test]
    fn retries_online_only_after_uv_itself_failed() {
        // No address yet: uv (or the install) failed, and the retry goes online to download what's missing.
        assert!(uv_failed(false));
        assert!(!uv_offline(true, uv_failed(false)));
        // The engine had printed its address, so it crashed while running: the retry stays offline.
        assert!(!uv_failed(true));
        assert!(uv_offline(true, uv_failed(true)));
        assert!(!uv_offline(false, uv_failed(true))); // no .venv: online, as for any start
    }

    #[test]
    fn puts_offline_right_after_run() {
        assert_eq!(uv_run_args(true), ["run", "--offline", "server.py"]);
        assert_eq!(uv_run_args(false), ["run", "server.py"]);
    }

    #[test]
    fn notes_how_the_engine_was_started() {
        assert_eq!(start_note(true), "── Starting the speech engine (offline: uv checks nothing online) ──");
        assert_eq!(start_note(false), "── Starting the speech engine (online: uv may download packages) ──");
    }

    #[test]
    fn starts_a_new_log_when_the_old_one_is_too_big() {
        let dir = std::env::temp_dir().join(format!("voisynk-log-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let log = dir.join("engine.log");
        let old = dir.join("engine.log.1");
        fs::write(&old, "older").unwrap();

        fs::write(&log, "short").unwrap();
        rotate_log(&log, 10);
        assert_eq!(fs::read_to_string(&log).unwrap(), "short");
        assert_eq!(fs::read_to_string(&old).unwrap(), "older");

        fs::write(&log, "a little too long").unwrap();
        rotate_log(&log, 10);
        assert!(!log.exists());
        assert_eq!(fs::read_to_string(&old).unwrap(), "a little too long");

        rotate_log(&dir.join("missing.log"), 10); // nothing to rotate: no error
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn finds_the_engine_address_in_its_start_up_line() {
        let line = "18:40:52  engine on http://127.0.0.1:61234 · device auto · cache /Users/x/Library/Caches/voisynk/speech";
        assert_eq!(engine_url(line), Some("http://127.0.0.1:61234".to_string()));
        assert_eq!(engine_url("18:40:57  model loaded on mps in 5.0s (imports included)"), None);
    }

    #[test]
    fn knows_when_the_engine_is_ready() {
        assert!(is_ready("18:41:06  warm-up done in 14.0s"));
        assert!(!is_ready("18:41:00  pronunciation for language 'a' ready in 2.7s"));
    }

    #[test]
    fn is_ready_after_a_failed_warm_up_too() {
        // The engine answers anyway; only the first request is slower.
        assert!(is_ready("18:41:06  warm-up failed: no GPU after all"));
    }

    #[test]
    fn reports_its_status_as_tagged_json() {
        let ready = serde_json::to_value(EngineStatus::Ready { url: "http://127.0.0.1:1".into() }).unwrap();
        assert_eq!(ready, serde_json::json!({ "state": "ready", "url": "http://127.0.0.1:1" }));
        assert_eq!(serde_json::to_value(EngineStatus::Starting).unwrap(), serde_json::json!({ "state": "starting" }));
    }
}
