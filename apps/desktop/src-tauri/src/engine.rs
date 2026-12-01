//! Runs the speech engine for as long as the app runs: it sets the engine up first if it isn't (or this copy of the
//! app brings a new one), then starts it with the engine's own Python, so a start never touches the network.
//! It follows the engine's log for its address and readiness, restarts it once if it exits on its own, and stops it
//! with SIGTERM (then SIGKILL after 5 s) when the app quits or the device changes; if the app dies without quitting,
//! the engine notices (--exit-with) and exits by itself.
//!
//! Locks: `lifecycle` is held for the whole of a start or a stop, so two can't interleave and leave an engine
//! running that nobody tracks. Setup runs on a thread of its own without it (it can take minutes), and starts the
//! engine under it only if nothing was started or stopped meanwhile. `inner` is taken after `lifecycle` (never the
//! other way round) and held only for quick reads and writes: never across an emit, a call into Tauri, a sleep or a
//! wait for the engine. A status change is stored under `inner` and emitted after it's unlocked (`publish`).

use std::collections::VecDeque;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::catalog::{self, FileEntry};
use crate::download::{self, Failure, Stop};
use crate::report::{self, Kind, ProblemId, Reports};
use crate::setup::{self, Install, Needs, Step};

/// After this many minutes without reading, the engine speaks a short word to stay in memory (about 0.5 s of work).
const KEEP_WARM_MINUTES: &str = "3";

/// What the windows show about the engine; emitted as "engine-status" on every change. A failure carries the problem
/// it was logged as (`problem`), when it can be reported: the windows then offer Report.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum EngineStatus {
    /// Setting the engine up: `step`, and for the files `done` of `total` bytes. `update`: an earlier install existed.
    Installing { step: Step, done: u64, total: u64, update: bool },
    InstallFailed { error: String, problem: Option<ProblemId> },
    /// Setup couldn't reach the internet: it runs again by itself once the Mac is online. `update`: as for Installing.
    WaitingForInternet { update: bool },
    Starting,
    Ready { url: String, key: EngineKey },
    Stopped,
    Failed { error: String, problem: Option<ProblemId> },
}

/// The key the engine answers to (VOISYNK_ENGINE_KEY; `Authorization: Bearer <key>`), new at each start: other
/// programs on the Mac can reach its port too. Sent to the windows with the address; never written to a log, so its
/// Debug doesn't show it.
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct EngineKey(pub String);

impl std::fmt::Debug for EngineKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("EngineKey(…)")
    }
}

/// 32 random bytes, in hex.
fn new_key() -> std::io::Result<EngineKey> {
    let mut bytes = [0u8; 32];
    File::open("/dev/urandom")?.read_exact(&mut bytes)?;
    Ok(EngineKey(crate::download::hex(&bytes)))
}

/// What an engine log line says, after its "HH:MM:SS  " time; None for anything else (a traceback's lines, what
/// libraries print). The app trusts only these lines' starts: what a request sent is marked «…» further along.
fn message(line: &str) -> Option<&str> {
    let (time, rest) = line.split_at_checked(8)?;
    let is_time = time.bytes().enumerate().all(|(i, byte)| if i == 2 || i == 5 { byte == b':' } else { byte.is_ascii_digit() });
    if is_time { rest.strip_prefix("  ") } else { None }
}

/// The engine's address from its start-up line ("18:40:52  engine on http://127.0.0.1:8787 · device …"), if this is
/// it: the whole line's start, the port 1–65535, the address rebuilt from it.
pub fn engine_url(line: &str) -> Option<String> {
    let rest = message(line)?.strip_prefix("engine on http://127.0.0.1:")?;
    let (port, after) = rest.split_once(' ')?;
    if !after.starts_with("· device ") || port.is_empty() || !port.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    let port: u16 = port.parse().ok().filter(|port| *port != 0)?;
    Some(format!("http://127.0.0.1:{port}"))
}

/// The address to keep: the first start-up line's, never replaced while this engine runs.
fn keep_url(kept: &mut Option<String>, line: &str) {
    if kept.is_none() {
        *kept = engine_url(line);
    }
}

/// Whether this log line says the engine is ready: warmed up, or its warm-up failed (logged as a warning). Ready means
/// the engine answers; a failed warm-up only costs the first request's speed (it loads the model or returns a
/// readable error).
pub fn is_ready(line: &str) -> bool {
    let Some(message) = message(line) else { return false };
    let message = message.strip_prefix("WARNING  ").unwrap_or(message);
    message.starts_with("warm-up done") || message.starts_with("warm-up failed")
}

/// How many of the engine's last log lines (or uv's) are kept, to tell why setup failed.
pub const LAST_LINES: usize = 12;

/// How big the engine log grows before a new one starts (the old one is kept as engine.log.1).
pub const LOG_LIMIT: u64 = 10 * 1024 * 1024;

/// How often setup's progress reaches the windows at most.
const PROGRESS_EVERY: Duration = Duration::from_millis(250);

/// How long quitting waits for a cancelled setup to end (a download notices within 200 ms).
const SETUP_STOP_WAIT: Duration = Duration::from_secs(3);

/// How often setup waiting for the internet looks (see `online_checks`), and for how long each time.
const ONLINE_EVERY: Duration = Duration::from_secs(30);
const ONLINE_TIMEOUT: Duration = Duration::from_secs(3);

struct Inner {
    /// The engine, or uv while setup installs the environment.
    child: Option<Child>,
    status: EngineStatus,
    /// Bumped by every status change, so an older change is never emitted after a newer one.
    version: u64,
    url: Option<String>,
    /// The key of the engine started last (see `EngineKey`).
    key: Option<EngineKey>,
    /// Unexpected exits since the engine was last ready or started by hand.
    restarts: u32,
    /// Bumped by every start and stop; the threads of an older process (or setup) do nothing.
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
    /// The engine to set up and run, or why there's none (no catalog, or no entry for this Mac).
    install: Result<Install, Failure>,
    origin: String,
    inner: Arc<Mutex<Inner>>,
    /// Held for the whole of a start or a stop.
    lifecycle: Arc<Mutex<()>>,
    /// The version of the last status emitted; locked only in `publish`.
    emitted: Arc<Mutex<u64>>,
    /// The engine log (`Paths::log`): setup's and the engine's output, and the app's notes on what is read.
    log: Option<Arc<Mutex<File>>>,
    log_path: PathBuf,
    /// The problems logged, which the windows can report.
    reports: Arc<Reports>,
    /// The setup threads that may still be running (a cancelled one can outlast the next one's start by a moment),
    /// so quitting can wait for them (`shutdown`). Nothing else is locked under it.
    setup_threads: Arc<Mutex<Vec<thread::JoinHandle<()>>>>,
    /// The voice the user reads in (--voice): the engine warms its language up first and keeps warm with it. Each
    /// start takes the current one; "" leaves it to the engine.
    voice: Arc<Mutex<String>>,
}

impl Engine {
    /// `origin`: the app's window origin, which the engine must allow (--allow-origin). `log`: the engine log.
    /// `reports`: where problems are kept.
    pub fn new(app: AppHandle, install: Result<Install, Failure>, origin: String, log: &Path, reports: Arc<Reports>) -> Self {
        let inner = Inner {
            child: None,
            status: EngineStatus::Stopped,
            version: 0,
            url: None,
            key: None,
            restarts: 0,
            generation: 0,
            last_lines: VecDeque::new(),
            closed: false,
        };
        Self {
            app,
            install,
            origin,
            inner: Arc::new(Mutex::new(inner)),
            lifecycle: Arc::new(Mutex::new(())),
            emitted: Arc::new(Mutex::new(0)),
            log: open_log(log),
            log_path: log.to_path_buf(),
            reports,
            setup_threads: Arc::new(Mutex::new(Vec::new())),
            voice: Arc::new(Mutex::new(String::new())),
        }
    }

    /// Whether the engine has never been set up here: the voice was never installed.
    pub fn first_run(&self) -> bool {
        self.install.as_ref().is_ok_and(|install| !install.ever_installed())
    }

    /// Add `text` to the engine log, between the engine's own lines (e.g. where a new reading starts).
    pub fn note(&self, text: &str) {
        if let Some(log) = &self.log {
            let _ = writeln!(log.lock().unwrap(), "{text}");
        }
    }

    /// Log `detail` (as a note: "── detail ──") for a failure the windows show as `shown`, and keep it as a problem of
    /// `kind` that can be reported, noting where the log ends right after it. Its id, or None in a build that can't
    /// report.
    pub fn problem(&self, kind: Kind, shown: &str, detail: &str) -> Option<ProblemId> {
        let end = self.log.as_ref().and_then(|log| append_line(&mut log.lock().unwrap(), &format!("── {detail} ──")).ok());
        self.reports.keep(kind, shown, detail, self.log_path.clone(), end.unwrap_or(0))
    }

    /// `problem` when the failure has a kind (it shouldn't happen), else only the note.
    fn logged(&self, kind: Option<Kind>, shown: &str, detail: &str) -> Option<ProblemId> {
        match kind {
            Some(kind) => self.problem(kind, shown, detail),
            None => {
                self.note(&format!("── {detail} ──"));
                None
            }
        }
    }

    pub fn status(&self) -> EngineStatus {
        self.inner.lock().unwrap().status.clone()
    }

    /// Emit "engine-status" for `change`. Call it with `inner` unlocked. Two threads can race between unlocking
    /// and emitting, so a change older than one already emitted is dropped: the windows end on the newest status.
    /// Nothing else is locked under `emitted`: the app's own listener (lib.rs change_tray, for the menu-bar icon)
    /// takes its own TrayInputs lock briefly and only posts to the main thread, never waiting on it.
    /// With Tauri's `tracing` feature on, emitting to a window (eval_script) waits for the main thread, which would
    /// deadlock a publish under `lifecycle` against quit (shutdown waits for `lifecycle` there); the feature is off.
    fn publish(&self, change: Change) {
        let mut emitted = self.emitted.lock().unwrap();
        if change.version > *emitted {
            *emitted = change.version;
            let _ = self.app.emit("engine-status", change.status);
        }
    }

    /// Store `status` and emit it.
    fn report(&self, status: EngineStatus) {
        let change = self.inner.lock().unwrap().set_status(status);
        self.publish(change);
    }

    /// The voice the user reads in, from the engine's next start on.
    pub fn set_voice(&self, voice: &str) {
        *self.voice.lock().unwrap() = voice.to_string();
    }

    /// Stop any running engine (or setup), then set it up if needed and start it on `device` ("auto", "cpu" or
    /// "mps"). Stopping can take 5 s, so the app calls this off the main thread (except at launch, when nothing
    /// runs yet).
    pub fn start(&self, device: &str) {
        self.start_with(|| device.to_string());
    }

    /// `start`, on the device `device()` names once any start or stop under way has finished: of two quick
    /// changes, the last one wins. A start by hand allows one automatic restart again, and retries a failed setup.
    /// Does nothing once the app has quit (`shutdown`).
    pub fn start_with(&self, device: impl FnOnce() -> String) {
        let _lifecycle = self.lifecycle.lock().unwrap();
        if self.inner.lock().unwrap().closed {
            return;
        }
        self.halt();
        self.inner.lock().unwrap().restarts = 0;
        self.begin(&device(), false);
    }

    /// Repair: stop the engine, forget its environment (the downloaded files are kept), and set it up again.
    pub fn repair_with(&self, device: impl FnOnce() -> String) {
        let _lifecycle = self.lifecycle.lock().unwrap();
        if self.inner.lock().unwrap().closed {
            return;
        }
        self.halt();
        // Read before forgetting (which removes installed.json), so setup shows as an update.
        let mut was_installed = false;
        if let Ok(install) = &self.install {
            was_installed = install.ever_installed();
            self.note("── Repairing the speech engine: its environment is installed again ──");
            if let Err(err) = install.forget_environment() {
                // Busy: a setup (perhaps this app's own, cancelled just now) still holds setup.lock, and says so itself.
                let (error, problem) = match err.kind() {
                    std::io::ErrorKind::WouldBlock => (err.to_string(), None),
                    _ => {
                        let shown = "Couldn't remove the old speech engine. Try again.";
                        (shown.into(), self.problem(Kind::EngineRemoveOld, shown, &format!("Couldn't remove the old environment: {err}")))
                    }
                };
                return self.report(EngineStatus::InstallFailed { error, problem });
            }
        }
        self.inner.lock().unwrap().restarts = 0;
        self.begin(&device(), was_installed);
    }

    /// Stop the engine (or setup) for good, when the app quits: a start or restart still waiting for `lifecycle`
    /// then does nothing, so no engine starts after this one has stopped. Waits up to 3 s for setup to end.
    pub fn shutdown(&self) {
        {
            let _lifecycle = self.lifecycle.lock().unwrap();
            self.inner.lock().unwrap().closed = true;
            self.halt();
        }
        // halt cancelled setup (and stopped uv), but the app exits as soon as this returns, and a download's curl is
        // a process of its own: it would outlive the app and keep writing its .part while the next launch starts on
        // it. So wait for setup to notice the cancel (within 200 ms), kill curl and end. Not under `lifecycle`: a
        // setup that just succeeded takes it to start the engine (and then sees `closed`, and starts nothing).
        // At most 3 s, so quitting can't hang.
        let threads = std::mem::take(&mut *self.setup_threads.lock().unwrap());
        let deadline = Instant::now() + SETUP_STOP_WAIT;
        while threads.iter().any(|handle| !handle.is_finished()) && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(50));
        }
    }

    /// Restart the engine after it exited on its own, unless it was started or stopped since then, or the app quit.
    fn respawn(&self, device: &str, generation: u64) {
        let _lifecycle = self.lifecycle.lock().unwrap();
        let (current, closed) = {
            let inner = self.inner.lock().unwrap();
            (inner.generation, inner.closed)
        };
        if current == generation && !closed {
            if let Ok(install) = &self.install {
                self.spawn(install, device);
            }
        }
    }

    /// Stop the running engine (or uv, during setup), if any, and report it stopped. Called with `lifecycle` held;
    /// `inner` is held only to take the process out, not while it's stopping.
    fn halt(&self) {
        let child = {
            let mut inner = self.inner.lock().unwrap();
            inner.generation += 1; // the old engine's threads, and setup, stand down
            inner.child.take()
        };
        if let Some(child) = child {
            terminate(child);
        }
        self.report(EngineStatus::Stopped);
    }

    /// Set the engine up if it needs it, else start it. Called with `lifecycle` held and nothing running.
    /// `was_installed`: an earlier install existed even if installed.json is gone (Repair has just forgotten it).
    fn begin(&self, device: &str, was_installed: bool) {
        let install = match &self.install {
            Ok(install) => install,
            Err(failure) => {
                let problem = self.logged(report::failure_kind(&failure.shown), &failure.shown, &format!("No speech engine: {}", failure.detail));
                return self.report(EngineStatus::Failed { error: failure.shown.clone(), problem });
            }
        };
        match install.needs() {
            Ok(Needs::Nothing) => self.spawn(install, device),
            Ok(Needs::Setup { .. }) => self.set_up(install, device, was_installed || install.ever_installed()),
            Err(err) => {
                let problem = self.problem(Kind::MissingPart, setup::MISSING, &format!("Couldn't read the speech engine's uv.lock: {err}"));
                self.report(EngineStatus::InstallFailed { error: setup::MISSING.into(), problem })
            }
        }
    }

    /// Set the engine up on a thread of its own, then start it, unless it was started, stopped or repaired meanwhile.
    /// Called with `lifecycle` held. `update`: an earlier install existed.
    fn set_up(&self, install: &Install, device: &str, update: bool) {
        let generation = {
            let mut inner = self.inner.lock().unwrap();
            inner.generation += 1;
            inner.last_lines.clear(); // from here on, only setup's (uv's) lines: a failure reads the last of them
            inner.generation
        };
        self.report(EngineStatus::Installing { step: Step::Environment, done: 0, total: 0, update });
        let (engine, install, device) = (self.clone(), install.clone(), device.to_string());
        let setup_thread = thread::spawn(move || {
            let host = SetupHost { engine: &engine, generation, update, throttle: Mutex::new(Throttle::default()) };
            match setup::set_up(&install, &host) {
                Ok(()) => {
                    let _lifecycle = engine.lifecycle.lock().unwrap();
                    if engine.current(generation) {
                        engine.spawn(&install, &device);
                    }
                }
                Err(stop) => {
                    let last_lines = engine.inner.lock().unwrap().last_lines.clone();
                    let stop = setup_failure(stop, &last_lines);
                    let problem = match &stop {
                        Stop::Failed(failure) => engine.logged(report::failure_kind(&failure.shown), &failure.shown, &format!("Setup failed: {}", failure.detail)),
                        Stop::Offline(failure) => engine.logged(None, &failure.shown, &format!("Setup failed: {}", failure.detail)),
                        Stop::Cancelled => None,
                    };
                    let mut inner = engine.inner.lock().unwrap();
                    if inner.generation != generation || inner.closed {
                        return;
                    }
                    let Some(status) = after_setup(stop, update, problem) else { return };
                    let waiting = matches!(status, EngineStatus::WaitingForInternet { .. });
                    let change = inner.set_status(status);
                    drop(inner);
                    engine.publish(change);
                    if waiting {
                        engine.wait_for_internet(device, generation, update);
                    }
                }
            }
        });
        let mut threads = self.setup_threads.lock().unwrap();
        threads.retain(|handle| !handle.is_finished());
        threads.push(setup_thread);
    }

    /// While setup waits for the internet: every 30 s, see whether the Mac is online, and once it is, set up again,
    /// unless the engine was started, stopped or repaired meanwhile, or the app quit. `update`: as for set_up.
    fn wait_for_internet(&self, device: String, generation: u64, update: bool) {
        let engine = self.clone();
        let checks = online_checks(self.install.as_ref().map_or(&[][..], |install| &install.platform.files));
        thread::spawn(move || loop {
            let waited = Instant::now();
            while waited.elapsed() < ONLINE_EVERY {
                if !engine.current(generation) {
                    return;
                }
                thread::sleep(Duration::from_millis(500));
            }
            if checks.iter().all(|address| reachable(address, ONLINE_TIMEOUT)) {
                let _lifecycle = engine.lifecycle.lock().unwrap();
                if engine.current(generation) {
                    engine.note("── Online again: setting up ──");
                    engine.begin(&device, update);
                }
                return;
            }
        });
    }

    /// Whether `generation` is still the current one and the app hasn't quit.
    fn current(&self, generation: u64) -> bool {
        let inner = self.inner.lock().unwrap();
        inner.generation == generation && !inner.closed
    }

    /// Start the installed engine on `device`, and the threads that follow it. Called with `lifecycle` held and no
    /// engine running; `inner` isn't held yet.
    fn spawn(&self, install: &Install, device: &str) {
        self.note("── Starting the speech engine ──");
        let voice = self.voice.lock().unwrap().clone();
        let fail = |shown: &str, detail: String| (shown.to_string(), self.problem(Kind::EngineStart, shown, &detail));
        let started = new_key()
            .map_err(|err| {
                let shown = "Couldn't start the speech engine. Repair installs it again.";
                fail(shown, format!("Couldn't start the speech engine: no key: {err}"))
            })
            .and_then(|key| {
                match engine_command(install, device, &voice, &self.origin, std::process::id(), &key) {
                    Ok(mut command) => command.spawn().map_err(|err| {
                        let shown = "Couldn't start the speech engine. Repair installs it again.";
                        fail(shown, format!("Couldn't start the speech engine: {err}"))
                    }),
                    // No helper: its error is for the windows already (paths.rs).
                    Err(err) => Err(fail(&err, format!("Couldn't start the speech engine: {err}"))),
                }
                .map(|child| (child, key))
            });
        let (spawned, key) = match started {
            Ok((child, key)) => (Ok(child), Some(key)),
            Err(failure) => (Err(failure), None),
        };
        let mut inner = self.inner.lock().unwrap();
        inner.generation += 1;
        inner.url = None;
        inner.key = key;
        inner.last_lines.clear();
        let generation = inner.generation;
        let mut child = match spawned {
            Ok(child) => child,
            Err((error, problem)) => {
                let change = inner.set_status(EngineStatus::Failed { error, problem });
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

    /// Read a process's output line by line: log it, and pick out the engine's address and readiness.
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
        // Once per start (`spawn` sets it to None, for every start and restart): the engine logs this line before it
        // answers any request, so no request can come first, and none can move the app to another address later.
        keep_url(&mut inner.url, line);
        if !is_ready(line) {
            return None;
        }
        let url = inner.url.clone()?;
        let key = inner.key.clone()?;
        inner.restarts = 0;
        Some(inner.set_status(EngineStatus::Ready { url, key }))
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
            // How it ended, for the log: "exit status: 1", "signal: 9 (SIGKILL)", …
            let ended = match inner.child.as_mut().map(|child| child.try_wait()) {
                Some(Ok(None)) => continue,
                Some(Ok(Some(status))) => status.to_string(),
                Some(Err(err)) => format!("unknown: {err}"),
                None => "unknown".into(),
            };
            inner.child = None;
            match after_exit(inner.restarts) {
                AfterExit::Restart => {
                    inner.restarts += 1;
                    drop(inner);
                    engine.note(&format!("── The speech engine stopped ({ended}); starting it again ──"));
                    engine.respawn(&device, generation);
                }
                AfterExit::Fail => {
                    // Its last lines are in the log, just above. (Logging only takes the log's lock and the problems'.)
                    let shown = "The speech engine stopped unexpectedly.";
                    let problem = engine.problem(Kind::EngineStopped, shown, &format!("The speech engine stopped again after a restart ({ended})"));
                    let change = inner.set_status(EngineStatus::Failed { error: shown.into(), problem });
                    drop(inner);
                    engine.publish(change);
                }
            }
            return;
        });
    }
}

/// Setup's view of the engine: uv runs as the engine's child (so a stop or quit ends it), progress becomes the
/// "installing" status, and lines go to the engine log. All of it only while `generation` is current.
struct SetupHost<'a> {
    engine: &'a Engine,
    generation: u64,
    update: bool,
    throttle: Mutex<Throttle>,
}

impl setup::Host for SetupHost<'_> {
    fn run(&self, mut command: Command) -> Result<bool, Stop> {
        command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        // Its own process group, as the engine's, so stopping it (terminate) reaches anything it starts.
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut command, 0);
        let mut child = command.spawn().map_err(|err| Stop::Failed(Failure::new(setup::SETUP_FAILED, format!("Couldn't run uv: {err}"))))?;
        let (stdout, stderr) = (child.stdout.take(), child.stderr.take());
        {
            let mut inner = self.engine.inner.lock().unwrap();
            if inner.generation != self.generation || inner.closed {
                drop(inner);
                terminate(child);
                return Err(Stop::Cancelled);
            }
            inner.child = Some(child);
        }
        if let Some(stdout) = stdout {
            self.engine.follow(stdout, self.generation);
        }
        if let Some(stderr) = stderr {
            self.engine.follow(stderr, self.generation);
        }
        loop {
            thread::sleep(Duration::from_millis(200));
            let mut inner = self.engine.inner.lock().unwrap();
            if inner.generation != self.generation || inner.closed {
                return Err(Stop::Cancelled); // halt took uv and stopped it
            }
            match inner.child.as_mut().map(|child| child.try_wait()) {
                Some(Ok(None)) => continue,
                Some(Ok(Some(status))) => {
                    inner.child = None;
                    return Ok(status.success());
                }
                Some(Err(err)) => {
                    inner.child = None;
                    return Err(Stop::Failed(Failure::new(setup::SETUP_FAILED, format!("Lost track of uv: {err}"))));
                }
                None => return Err(Stop::Cancelled),
            }
        }
    }

    fn progress(&self, step: Step, done: u64, total: u64) {
        if !self.throttle.lock().unwrap().admit(step, done, total, Instant::now()) {
            return;
        }
        let mut inner = self.engine.inner.lock().unwrap();
        if inner.generation == self.generation && !inner.closed {
            let change = inner.set_status(EngineStatus::Installing { step, done, total, update: self.update });
            drop(inner);
            self.engine.publish(change);
        }
    }

    fn cancelled(&self) -> bool {
        !self.engine.current(self.generation)
    }

    fn note(&self, line: &str) {
        self.engine.note(line);
    }
}

/// Lets setup's progress through at most every 250 ms, except a new step and the end of one, which always pass.
#[derive(Default)]
pub struct Throttle {
    last: Option<(Step, Instant)>,
}

impl Throttle {
    pub fn admit(&mut self, step: Step, done: u64, total: u64, now: Instant) -> bool {
        let pass = match self.last {
            Some((last_step, at)) => last_step != step || done == total || now.duration_since(at) >= PROGRESS_EVERY,
            None => true,
        };
        if pass {
            self.last = Some((step, now));
        }
        pass
    }
}

/// The installed engine on `device`, warmed up and kept warm with `voice` ("": the engine's first): its own Python
/// running the catalog's arguments, then the app's. Started through the helper, without the app's permissions (see
/// setup::disclaimed); no helper, no engine.
pub fn engine_command(install: &Install, device: &str, voice: &str, origin: &str, app_pid: u32, key: &EngineKey) -> Result<Command, String> {
    let helper = install.helper.as_ref().map_err(|err| err.clone())?;
    let mut command = crate::setup::disclaimed(helper, &install.interpreter());
    command
        .args(catalog::run_args(&install.platform.run, &install.files()))
        // --exit-with: if the app crashes or is killed, the engine (about 2 GB) doesn't stay behind.
        // --keep-warm: macOS pages an idle engine out, and the next reading would wait seconds for it.
        .args(["--port", "0", "--device", device, "--allow-origin", origin, "--exit-with", &app_pid.to_string()])
        .args(["--keep-warm", KEEP_WARM_MINUTES])
        // Fail closed: without its key (VOISYNK_ENGINE_KEY, below) the engine refuses to start rather than answer anyone.
        .arg("--require-key")
        // One argument, so a voice can't be read as an option of its own.
        .args(if voice.is_empty() { vec![] } else { vec![format!("--voice={voice}")] })
        .current_dir(&install.source)
        // The environment's own Python and packages, whatever the user's shell sets.
        .env_remove("PYTHONHOME")
        .env_remove("PYTHONPATH")
        // No __pycache__ beside the engine's code: inside the app that's the signed bundle, which a new file breaks.
        // The packages' bytecode was compiled at setup.
        .env("PYTHONDONTWRITEBYTECODE", "1")
        // The key in the environment, not an argument: other accounts can read arguments (ps), not the environment.
        .env("VOISYNK_ENGINE_KEY", &key.0)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // Its own process group, so stopping it (see `terminate`) reaches anything it starts too.
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    Ok(command)
}

/// Stop a process group (the engine, or uv during setup): SIGTERM, then SIGKILL if it hasn't exited within 5 s.
/// The group is signalled only while its leader is unreaped, so its number can't belong to anything else yet.
pub fn terminate(mut child: Child) {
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

/// The engine log at `path`, appended to (None if it can't be opened: logging is best effort). Over 10 MB, it becomes
/// engine.log.1 and a new one starts.
fn open_log(path: &Path) -> Option<Arc<Mutex<File>>> {
    fs::create_dir_all(path.parent()?).ok()?;
    rotate_log(path, LOG_LIMIT);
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

/// What uv says when it can't reach the internet: no DNS (Wi-Fi off), no connection, or one that stalled or dropped
/// partway (flaky Wi-Fi; uv 0.11's own words for a download, checked against a server that stalls and one that hangs
/// up). Not "timed out" alone, which is also a slow Mac compiling bytecode, nor "error sending request", which also
/// wraps a certificate a network replaced: neither is fixed by waiting for the internet.
const OFFLINE_SIGNS: [&str; 10] = [
    "dns error",
    "failed to lookup address",
    "tcp connect error",
    "connection refused",
    "network is unreachable",
    "operation timed out",
    "network timeout",
    "connection reset",
    "connection closed",
    "end of file before message length reached",
];

/// What uv says when the disk is full (macOS's ENOSPC).
const DISK_FULL_SIGNS: [&str; 2] = ["no space left on device", "os error 28"];

/// uv's last lines as one text, in lowercase: uv wraps its messages at 80 columns.
fn said(last_lines: &VecDeque<String>) -> String {
    last_lines.iter().map(|line| line.trim()).collect::<Vec<_>>().join(" ").to_lowercase()
}

/// Whether uv's last lines say it couldn't reach the internet.
pub fn offline(last_lines: &VecDeque<String>) -> bool {
    let said = said(last_lines);
    OFFLINE_SIGNS.iter().any(|sign| said.contains(sign))
}

/// Whether uv's last lines say the disk is full.
fn disk_full(last_lines: &VecDeque<String>) -> bool {
    let said = said(last_lines);
    DISK_FULL_SIGNS.iter().any(|sign| said.contains(sign))
}

/// What a setup that stopped with `stop` (as `setup_failure` words it) leaves the windows: waiting for the internet
/// when it couldn't reach it, else its failure in plain words, with the problem it was logged as (`problem`); None
/// when it was cancelled.
pub fn after_setup(stop: Stop, update: bool, problem: Option<ProblemId>) -> Option<EngineStatus> {
    match stop {
        Stop::Cancelled => None,
        Stop::Offline(_) => Some(EngineStatus::WaitingForInternet { update }),
        Stop::Failed(failure) => Some(EngineStatus::InstallFailed { error: failure.shown, problem }),
    }
}

/// What setup waiting for the internet tries to reach: where uv downloads the locked packages from, and each host the
/// engine's files come from (a network that lets one through and not another would otherwise set up again every time).
pub fn online_checks(files: &[FileEntry]) -> Vec<String> {
    let mut checks = vec!["files.pythonhosted.org:443".to_string()];
    for file in files {
        let check = format!("{}:443", download::host(&file.url));
        if !checks.contains(&check) {
            checks.push(check);
        }
    }
    checks
}

/// Whether a connection to `address` ("host:port") opens within `timeout`: the Mac is online.
pub fn reachable(address: &str, timeout: Duration) -> bool {
    address.to_socket_addrs().into_iter().flatten().any(|address| TcpStream::connect_timeout(&address, timeout).is_ok())
}

/// Setup's stop, once uv's last lines (`last_lines`, kept since setup began) are read: when uv failed, they say
/// whether the disk is full, or it couldn't reach the internet (then it's Offline). The windows say so in plain words;
/// the log keeps uv's last line or two (the rest is just above them).
pub fn setup_failure(stop: Stop, last_lines: &VecDeque<String>) -> Stop {
    match stop {
        Stop::Failed(failure) if failure.detail == setup::PACKAGES_FAILED => {
            let said: Vec<&str> = last_lines.iter().map(|line| line.trim()).filter(|line| !line.is_empty()).collect();
            let said = said[said.len().saturating_sub(2)..].join(" ");
            let detail = if said.is_empty() { failure.detail } else { format!("{}: {said}", failure.detail) };
            if disk_full(last_lines) {
                Stop::Failed(Failure::new(download::DISK_FULL, detail))
            } else if offline(last_lines) {
                Stop::Offline(Failure::new(setup::ENGINE_OFFLINE, detail))
            } else {
                Stop::Failed(Failure::new(setup::SETUP_FAILED, detail))
            }
        }
        stop => stop,
    }
}

/// Write `text` as a line at the end of the log `file`; where the log ends after it.
fn append_line(file: &mut File, text: &str) -> std::io::Result<u64> {
    writeln!(file, "{text}")?;
    Ok(file.metadata()?.len())
}

/// Where the log at `path` will be once it's opened (`open_log`, with `limit`): `<path>.1` if that moves it, so the
/// lines of the run before this one can be found after the engine opens the log.
pub fn log_before_open(path: &Path, limit: u64) -> PathBuf {
    if fs::metadata(path).is_ok_and(|meta| meta.len() > limit) {
        let mut old = path.as_os_str().to_owned();
        old.push(".1");
        PathBuf::from(old)
    } else {
        path.to_path_buf()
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
    use crate::catalog::{Environment, Platform};
    use std::path::PathBuf;

    fn install() -> Install {
        Install {
            name: "Kokoro".into(),
            platform: Platform { environment: Environment::UvLock, files: vec![], run: vec!["server.py".into(), "--models-dir".into(), "{files}".into()] },
            source: PathBuf::from("/App/Resources/engines/kokoro"),
            home: PathBuf::from("/Data/engines/kokoro"),
            python: PathBuf::from("/Data/python"),
            helper: Ok(PathBuf::from("/App/MacOS/voisynk-mac")),
            uv: Ok(PathBuf::from("/App/MacOS/uv")),
            uv_cache: PathBuf::from("/Caches/uv"),
        }
    }

    #[test]
    fn restarts_once_then_fails() {
        assert_eq!(after_exit(0), AfterExit::Restart);
        assert_eq!(after_exit(1), AfterExit::Fail);
        assert_eq!(after_exit(7), AfterExit::Fail);
    }

    #[test]
    fn runs_the_installed_engine_with_its_own_python_without_the_apps_permissions() {
        let command = engine_command(&install(), "mps", "af_heart", "tauri://localhost", 4242, &EngineKey("the-key".into())).unwrap();
        assert_eq!(command.get_program(), "/App/MacOS/voisynk-mac");
        let args: Vec<_> = command.get_args().map(|arg| arg.to_string_lossy().into_owned()).collect();
        assert_eq!(
            args,
            [
                "run-disclaimed", "/Data/engines/kokoro/env/bin/python",
                "server.py", "--models-dir", "/Data/engines/kokoro/files", "--port", "0", "--device", "mps",
                "--allow-origin", "tauri://localhost", "--exit-with", "4242", "--keep-warm", "3", "--require-key", "--voice=af_heart",
            ]
        );
        assert_eq!(command.get_current_dir(), Some(Path::new("/App/Resources/engines/kokoro")));
        let envs: Vec<_> = command.get_envs().map(|(key, value)| (key.to_owned(), value.map(|v| v.to_owned()))).collect();
        assert_eq!(
            envs,
            [
                ("PYTHONDONTWRITEBYTECODE".into(), Some("1".into())),
                ("PYTHONHOME".into(), None),
                ("PYTHONPATH".into(), None),
                ("VOISYNK_ENGINE_KEY".into(), Some("the-key".into())),
            ]
        );
        // Other accounts can read arguments (ps), not the environment.
        assert!(!args.iter().any(|arg| arg.contains("the-key")));
    }

    #[test]
    fn a_status_never_shows_its_key_when_printed() {
        let shown = format!("{:?}", EngineStatus::Ready { url: "u".into(), key: EngineKey("secret-key".into()) });
        assert!(!shown.contains("secret-key"));
        assert!(shown.contains("EngineKey(…)"));
    }

    #[test]
    fn makes_a_new_64_hex_key_each_time() {
        let (a, b) = (new_key().unwrap(), new_key().unwrap());
        assert_eq!(a.0.len(), 64);
        assert!(a.0.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)));
        assert_ne!(a, b);
    }

    #[test]
    fn does_not_start_the_engine_without_the_helper() {
        let message = "Part of Voisynk is missing. Install Voisynk again.";
        let install = Install { helper: Err(message.into()), ..install() };
        assert_eq!(engine_command(&install, "mps", "", "tauri://localhost", 4242, &EngineKey("k".into())).unwrap_err(), message);
    }

    /// The real helper (built by `swift build -c release` in adapters/macos), asked through `run-disclaimed` what
    /// it's allowed: nothing, whatever the app (here, whatever ran the tests) holds. And it stays the same process.
    #[test]
    fn the_engine_runs_without_the_apps_permissions() {
        let helper = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../adapters/macos/.build/release/voisynk-mac");
        if !helper.is_file() {
            eprintln!("skipped: no helper at {} (swift build -c release in adapters/macos)", helper.display());
            return;
        }
        let none = serde_json::json!({"accessibility": false, "screenRecording": false});
        // What whatever ran the tests holds: if nothing, the disclaimed answer below can't show a difference.
        let direct = Command::new(&helper).arg("permissions").output().unwrap();
        let held: serde_json::Value = serde_json::from_slice(&direct.stdout).unwrap();
        if held == none {
            eprintln!("note: whatever ran the tests holds neither permission, so this doesn't show they're dropped");
        }
        let asked = crate::setup::disclaimed(&helper, &helper).arg("permissions").output().unwrap();
        let said: serde_json::Value = serde_json::from_slice(&asked.stdout).unwrap();
        assert_eq!(said, none);
        let child = crate::setup::disclaimed(&helper, Path::new("/bin/sh")).args(["-c", "echo $$"]).stdout(Stdio::piped()).spawn().unwrap();
        let pid = child.id();
        let out = child.wait_with_output().unwrap();
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), pid.to_string());
        // The key reaches the engine only because run-disclaimed passes the environment on; the engine's
        // --require-key makes a lost key fail closed, and this test catches it first.
        let out = crate::setup::disclaimed(&helper, Path::new("/bin/sh"))
            .args(["-c", "printf %s \"$VOISYNK_ENGINE_KEY\""]).env("VOISYNK_ENGINE_KEY", "passed")
            .output().unwrap();
        assert_eq!(String::from_utf8_lossy(&out.stdout), "passed");
    }

    #[test]
    fn leaves_the_voice_to_the_engine_when_there_is_none() {
        let command = engine_command(&install(), "mps", "", "tauri://localhost", 4242, &EngineKey("k".into())).unwrap();
        assert!(!command.get_args().any(|arg| arg.to_string_lossy().starts_with("--voice")));
    }

    #[test]
    fn lets_setup_progress_through_four_times_a_second() {
        let mut throttle = Throttle::default();
        let start = Instant::now();
        let at = |ms: u64| start + Duration::from_millis(ms);
        assert!(throttle.admit(Step::Environment, 0, 0, at(0)));
        assert!(throttle.admit(Step::Files, 0, 100, at(10))); // a new step
        assert!(!throttle.admit(Step::Files, 10, 100, at(100)));
        assert!(throttle.admit(Step::Files, 20, 100, at(260)));
        assert!(!throttle.admit(Step::Files, 30, 100, at(300)));
        assert!(throttle.admit(Step::Files, 100, 100, at(310))); // the end of a step
    }

    #[test]
    fn says_in_plain_words_that_setup_failed_and_keeps_what_uv_said_for_the_log() {
        let lines = |lines: &[&str]| lines.iter().map(|line| line.to_string()).collect::<VecDeque<_>>();
        let uv = lines(&["Resolved 80 packages", "error: Failed to build `torch`", "  Caused by: no compiler.", "   "]);
        assert_eq!(
            setup_failure(setup::packages_failed(), &uv),
            Stop::Failed(Failure::new(setup::SETUP_FAILED, "uv couldn't install the speech engine's packages: error: Failed to build `torch` Caused by: no compiler."))
        );
        assert_eq!(setup_failure(setup::packages_failed(), &lines(&["", " "])), Stop::Failed(Failure::new(setup::SETUP_FAILED, setup::PACKAGES_FAILED)));
        // A full disk, as uv says it (wrapped), even beside words that look like the internet: Failed, not Offline.
        let full = lines(&[
            "  × Failed to download `torch==2.8.0`",
            "  ├─▶ Failed to write to the distribution cache: connection reset",
            "  ╰─▶ failed to write to file `/Users/x/Library/Caches/Voisynk/uv/archive-v0/x`: No space left",
            "      on device (os error 28)",
        ]);
        let Stop::Failed(failure) = setup_failure(setup::packages_failed(), &full) else { panic!("a full disk isn't the internet") };
        assert_eq!(failure.shown, "Your Mac's disk is full. Free some space, then try again.");
        assert!(failure.detail.ends_with("No space left on device (os error 28)"), "{}", failure.detail);
        let Stop::Failed(failure) = setup_failure(setup::packages_failed(), &lines(&["  ╰─▶ No space left on device (os error 28)"])) else { panic!() };
        assert_eq!(failure.shown, download::DISK_FULL);
        let other = || Stop::Failed(Failure::new(download::VOICE_FAILED, "127.0.0.1 answered 404 for x"));
        assert_eq!(setup_failure(other(), &uv), other());
        assert_eq!(setup_failure(Stop::Cancelled, &uv), Stop::Cancelled);
    }

    #[test]
    fn says_to_check_the_internet_when_uv_could_not_reach_it() {
        let lines = |lines: &[&str]| lines.iter().map(|line| line.to_string()).collect::<VecDeque<_>>();
        // Offline, in plain words; the log keeps uv's words.
        let offline = |said: &VecDeque<String>| match setup_failure(setup::packages_failed(), said) {
            Stop::Offline(failure) => {
                assert!(failure.detail.starts_with(setup::PACKAGES_FAILED), "{}", failure.detail);
                failure.shown
            }
            stop => format!("{stop:?}"),
        };
        let shown = setup::ENGINE_OFFLINE;
        // What uv said on the user's Mac with Wi-Fi off, and with no route to the internet.
        let no_dns = lines(&[
            "error: Request failed after 3 retries in 11.5s",
            "  Caused by: Failed to download https://github.com/astral-sh/python-build-standalone/releases/download/20260610/cpython-3.12.13.tar.gz",
            "  Caused by: client error (Connect)",
            "  Caused by: dns error",
            "  Caused by: failed to lookup address information: nodename nor servname provided, or not known",
        ]);
        assert_eq!(offline(&no_dns), shown);
        let refused = lines(&["  Caused by: tcp connect error", "  Caused by: Connection refused (os error 61)"]);
        assert_eq!(offline(&refused), shown);
        // What `uv sync` (0.11) said when a download stalled, and when the connection closed partway (flaky Wi-Fi),
        // its lines wrapped at 80 columns.
        let stalled = lines(&[
            "  × Failed to download `foo==1.0`",
            "  ├─▶ Failed to write to the distribution cache",
            "  ╰─▶ Failed to download distribution due to network timeout. Try increasing",
            "      UV_HTTP_TIMEOUT (current value: 3s).",
        ]);
        assert_eq!(offline(&stalled), shown);
        let cut = lines(&[
            "  × Failed to download `foo==1.0`",
            "  ├─▶ error decoding response body",
            "  ├─▶ request or response body error",
            "  ├─▶ error reading a body from connection",
            "  ╰─▶ end of file before message length reached",
        ]);
        assert_eq!(offline(&cut), shown);
        assert_eq!(offline(&lines(&["  ╰─▶ Operation timed out (os error 60)"])), shown);
        assert_eq!(offline(&lines(&["  ╰─▶ Connection reset by peer (os error 54)"])), shown);
        // A sign wrapped across two lines.
        assert_eq!(offline(&lines(&["  ╰─▶ Failed to download distribution due to network", "      timeout. Try increasing UV_HTTP_TIMEOUT"])), shown);
        // Not the internet: a file that isn't there, a certificate this network replaced, a slow Mac.
        let not = |said: &[&str]| assert_ne!(offline(&lines(said)), shown, "{said:?}");
        not(&["error: Failed to download `x`", "  ╰─▶ HTTP status client error (404 Not Found) for url (https://files.pythonhosted.org/x.whl)"]);
        not(&["  ├─▶ error sending request for url (https://files.pythonhosted.org/x.whl)", "  ├─▶ client error (Connect)", "  ╰─▶ invalid peer certificate: UnknownIssuer"]);
        not(&["  ╰─▶ Bytecode timed out (60s) compiling file: /x/site-packages/torch/__init__.py"]);
        not(&["  ╰─▶ Python startup timed out (10s)"]);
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
    fn knows_where_the_last_runs_lines_are_once_the_log_is_opened() {
        let dir = std::env::temp_dir().join(format!("voisynk-log-before-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let log = dir.join("engine.log");
        fs::write(&log, "short").unwrap();
        assert_eq!(log_before_open(&log, 10), log);
        fs::write(&log, "a little too long").unwrap();
        assert_eq!(log_before_open(&log, 10), dir.join("engine.log.1"), "opening it moves it there");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn says_where_the_log_ends_right_after_a_line() {
        let path = std::env::temp_dir().join(format!("voisynk-log-end-{}", std::process::id()));
        fs::write(&path, "earlier\n").unwrap();
        let mut file = OpenOptions::new().append(true).open(&path).unwrap();
        assert_eq!(append_line(&mut file, "── Setup failed: x ──").unwrap(), 8 + "── Setup failed: x ──\n".len() as u64);
        assert_eq!(fs::read_to_string(&path).unwrap(), "earlier\n── Setup failed: x ──\n");
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn finds_the_engine_address_in_its_start_up_line() {
        let line = "18:40:52  engine on http://127.0.0.1:61234 · device auto · cache /Users/x/Library/Caches/voisynk/speech";
        assert_eq!(engine_url(line), Some("http://127.0.0.1:61234".to_string()));
        assert_eq!(engine_url("18:40:57  model loaded on mps in 5.0s (imports included)"), None);
        // Text being read that looks like the line isn't it.
        assert_eq!(engine_url("18:41:05  made 9 characters · «engine on http://127.0.0.1:5 · device x»"), None);
    }

    #[test]
    fn takes_the_address_only_from_the_whole_start_up_line() {
        // What a client could make the engine log (before it marked a voice «…»): not the start-up line.
        let forged = "18:41:05  WARNING  speech request failed: 400 Unknown voice 'engine on http://127.0.0.1:5555 · device x warm-up done'.";
        assert_eq!(engine_url(forged), None);
        assert!(!is_ready(forged));
        assert_eq!(engine_url("engine on http://127.0.0.1:5555 · device auto"), None); // no time
        assert_eq!(engine_url("18:40:52  engine on http://127.0.0.1:1@evil.com · device auto"), None);
        assert_eq!(engine_url("18:40:52  engine on http://127.0.0.1:99999 · device auto"), None);
        assert_eq!(engine_url("18:40:52  engine on http://127.0.0.1:0 · device auto"), None);
        assert_eq!(engine_url("18:40:52  engine on http://127.0.0.1:8787 · device mps"), Some("http://127.0.0.1:8787".to_string()));
    }

    #[test]
    fn keeps_the_first_address_of_a_start() {
        let mut kept = None;
        keep_url(&mut kept, "18:40:52  engine on http://127.0.0.1:61234 · device auto · cache /x");
        keep_url(&mut kept, "18:40:53  engine on http://127.0.0.1:5555 · device auto · cache /x");
        keep_url(&mut kept, "18:41:06  warm-up done in 14.0s");
        assert_eq!(kept, Some("http://127.0.0.1:61234".to_string()));
    }

    #[test]
    fn a_failed_warm_up_is_logged_as_a_warning_and_still_counts() {
        assert!(is_ready("18:41:06  WARNING  warm-up failed: no GPU after all"));
        assert!(!is_ready("18:41:06  WARNING  speech request failed: 400 warm-up done"));
        assert!(!is_ready("printed: «warm-up done»"));
    }

    #[test]
    fn knows_when_the_engine_is_ready() {
        assert!(is_ready("18:41:06  warm-up done in 14.0s"));
        assert!(!is_ready("18:41:00  pronunciation for language 'a' ready in 2.7s"));
        // The steps after the first come once the engine is ready: they mustn't count again.
        assert!(!is_ready("18:41:09  warmed language 'b' in 2.5s"));
        assert!(!is_ready("18:41:09  a later warm-up step failed: no UK voice"));
    }

    #[test]
    fn is_ready_after_a_failed_warm_up_too() {
        // The engine answers anyway; only the first request is slower.
        assert!(is_ready("18:41:06  warm-up failed: no GPU after all"));
    }

    #[test]
    fn reports_its_status_as_tagged_json() {
        let status = EngineStatus::Ready { url: "http://127.0.0.1:1".into(), key: EngineKey("k1".into()) };
        let ready = serde_json::to_value(&status).unwrap();
        assert_eq!(ready, serde_json::json!({ "state": "ready", "url": "http://127.0.0.1:1", "key": "k1" }));
        assert_eq!(serde_json::from_value::<EngineStatus>(ready).unwrap(), status);
        assert_eq!(serde_json::to_value(EngineStatus::Starting).unwrap(), serde_json::json!({ "state": "starting" }));
        let installing = EngineStatus::Installing { step: Step::Files, done: 5, total: 9, update: true };
        let json = serde_json::json!({ "state": "installing", "step": "files", "done": 5, "total": 9, "update": true });
        assert_eq!(serde_json::to_value(&installing).unwrap(), json);
        assert_eq!(serde_json::from_value::<EngineStatus>(json).unwrap(), installing);
        let failed = serde_json::to_value(EngineStatus::InstallFailed { error: "e".into(), problem: Some(7) }).unwrap();
        assert_eq!(failed, serde_json::json!({ "state": "installFailed", "error": "e", "problem": 7 }));
        let failed = serde_json::to_value(EngineStatus::Failed { error: "e".into(), problem: None }).unwrap();
        assert_eq!(failed, serde_json::json!({ "state": "failed", "error": "e", "problem": null }), "no Report button");
        let waiting = serde_json::to_value(EngineStatus::WaitingForInternet { update: false }).unwrap();
        assert_eq!(waiting, serde_json::json!({ "state": "waitingForInternet", "update": false }));
    }

    #[test]
    fn waits_for_the_internet_only_when_setup_could_not_reach_it() {
        let lines = |lines: &[&str]| lines.iter().map(|line| line.to_string()).collect::<VecDeque<_>>();
        let waiting = Some(EngineStatus::WaitingForInternet { update: true });
        let after = |stop, said: &VecDeque<String>, update| after_setup(setup_failure(stop, said), update, Some(3));
        let voice_offline = || Stop::Offline(Failure::new(download::VOICE_OFFLINE, "Couldn't reach huggingface.co for config.json"));
        assert_eq!(after(voice_offline(), &lines(&[]), true), waiting);
        let no_dns = lines(&["  Caused by: dns error", "  Caused by: failed to lookup address information"]);
        assert_eq!(after(setup::packages_failed(), &no_dns, true), waiting);
        let broken = lines(&["error: Failed to build `x`"]);
        let failed = Some(EngineStatus::InstallFailed { error: "Couldn't set up the speech engine. Try again.".into(), problem: Some(3) });
        assert_eq!(after(setup::packages_failed(), &broken, true), failed, "with the problem it was logged as");
        let full = Stop::Failed(Failure::new(download::DISK_FULL, "Couldn't save x (curl exit 23: Failure writing output to destination)"));
        assert_eq!(after(full, &no_dns, false), Some(EngineStatus::InstallFailed { error: "Your Mac's disk is full. Free some space, then try again.".into(), problem: Some(3) }));
        assert_eq!(after(Stop::Cancelled, &no_dns, true), None);
    }

    #[test]
    fn online_means_the_package_index_and_every_host_of_the_files_answer() {
        let file = |url: &str| crate::catalog::FileEntry { url: url.into(), path: "x".into(), size: 1, sha256: "0".repeat(64) };
        let files = [file("https://huggingface.co/a/config.json"), file("https://huggingface.co/a/voices/af.pt"), file("https://example.org/b.bin")];
        assert_eq!(online_checks(&files), ["files.pythonhosted.org:443", "huggingface.co:443", "example.org:443"]);
        assert_eq!(online_checks(&[]), ["files.pythonhosted.org:443"]);
    }

    #[test]
    fn knows_whether_a_connection_opens() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        assert!(reachable(&listener.local_addr().unwrap().to_string(), Duration::from_secs(1)));
        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap(); // closed again at once
        assert!(!reachable(&closed.to_string(), Duration::from_secs(1)));
        assert!(!reachable("no such host, not an address", Duration::from_secs(1)));
    }
}
