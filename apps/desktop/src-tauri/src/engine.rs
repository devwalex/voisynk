//! Runs the speech engine (adapters/speech/kokoro/server.py) for as long as the app runs.
//! It follows the engine's log for its address and readiness, restarts it once if it exits on its own, and
//! stops it with SIGTERM (then SIGKILL after 5 s) when the app quits or the device changes; if the app dies
//! without quitting, the engine notices (--exit-with) and exits by itself.

use std::collections::VecDeque;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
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

/// Whether this log line says the engine has warmed up and answers at full speed.
pub fn is_ready(line: &str) -> bool {
    line.contains("warm-up done")
}

/// How many of the engine's last log lines a failure shows.
const LAST_LINES: usize = 12;

struct Inner {
    child: Option<Child>,
    status: EngineStatus,
    url: Option<String>,
    /// Unexpected exits since the engine was last ready.
    restarts: u32,
    /// Bumped by every start; a watcher of an older process does nothing.
    generation: u64,
    last_lines: VecDeque<String>,
}

#[derive(Clone)]
pub struct Engine {
    app: AppHandle,
    repo: PathBuf,
    origin: String,
    inner: Arc<Mutex<Inner>>,
    /// ~/Library/Logs/Voisynk/engine.log: the engine's output, and the app's notes on what is being read.
    log: Option<Arc<Mutex<File>>>,
}

impl Engine {
    /// `origin`: the app's window origin, which the engine must allow (--allow-origin).
    pub fn new(app: AppHandle, repo: PathBuf, origin: String) -> Self {
        let inner = Inner {
            child: None,
            status: EngineStatus::Stopped,
            url: None,
            restarts: 0,
            generation: 0,
            last_lines: VecDeque::new(),
        };
        Self { app, repo, origin, inner: Arc::new(Mutex::new(inner)), log: open_log() }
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

    fn set_status(&self, inner: &mut Inner, status: EngineStatus) {
        inner.status = status.clone();
        let _ = self.app.emit("engine-status", status);
    }

    /// Stop any running engine, then start one on `device` ("auto", "cpu" or "mps").
    pub fn start(&self, device: &str) {
        self.stop();
        let mut inner = self.inner.lock().unwrap();
        inner.generation += 1;
        inner.url = None;
        inner.last_lines.clear();
        let Some(uv) = find_uv() else {
            self.set_status(&mut inner, EngineStatus::Failed {
                error: "Install uv to run the speech engine: https://docs.astral.sh/uv/".into(),
            });
            return;
        };
        let app_pid = std::process::id().to_string();
        let mut command = Command::new(uv);
        command
            // --exit-with: if the app crashes or is killed, the engine (about 1 GB) doesn't stay behind.
            // --keep-warm: macOS pages an idle engine out, and the next reading would wait seconds for it.
            .args(["run", "server.py", "--port", "0", "--device", device, "--allow-origin", &self.origin, "--exit-with", &app_pid])
            .args(["--keep-warm", KEEP_WARM_MINUTES])
            .current_dir(self.repo.join("adapters/speech/kokoro"))
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        match command.spawn() {
            Ok(mut child) => {
                let stdout = child.stdout.take();
                let stderr = child.stderr.take();
                inner.child = Some(child);
                self.set_status(&mut inner, EngineStatus::Starting);
                let generation = inner.generation;
                drop(inner);
                let log = self.log.clone();
                if let Some(stdout) = stdout {
                    self.follow(stdout, log.clone(), generation);
                }
                if let Some(stderr) = stderr {
                    self.follow(stderr, log, generation);
                }
                self.watch(device.to_string(), generation);
            }
            Err(err) => self.set_status(&mut inner, EngineStatus::Failed { error: format!("Could not start the speech engine: {err}") }),
        }
    }

    /// Read the engine's output line by line: log it, and pick out its address and readiness.
    fn follow(&self, output: impl std::io::Read + Send + 'static, log: Option<Arc<Mutex<File>>>, generation: u64) {
        let engine = self.clone();
        thread::spawn(move || {
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                if let Some(log) = &log {
                    let _ = writeln!(log.lock().unwrap(), "{line}");
                }
                let mut inner = engine.inner.lock().unwrap();
                if inner.generation != generation {
                    continue;
                }
                inner.last_lines.push_back(line.clone());
                if inner.last_lines.len() > LAST_LINES {
                    inner.last_lines.pop_front();
                }
                if let Some(url) = engine_url(&line) {
                    inner.url = Some(url);
                }
                if is_ready(&line) {
                    if let Some(url) = inner.url.clone() {
                        inner.restarts = 0;
                        engine.set_status(&mut inner, EngineStatus::Ready { url });
                    }
                }
            }
        });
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
            if inner.restarts == 0 {
                inner.restarts += 1;
                drop(inner);
                engine.start(&device);
            } else {
                let lines: Vec<String> = inner.last_lines.iter().cloned().collect();
                engine.set_status(&mut inner, EngineStatus::Failed {
                    error: format!("The speech engine stopped. Its last log lines:\n{}", lines.join("\n")),
                });
            }
            return;
        });
    }

    /// Stop the engine: SIGTERM, then SIGKILL if it hasn't exited within 5 s.
    pub fn stop(&self) {
        let mut inner = self.inner.lock().unwrap();
        inner.generation += 1;
        if let Some(mut child) = inner.child.take() {
            let _ = Command::new("kill").args(["-TERM", &child.id().to_string()]).status();
            let deadline = Instant::now() + Duration::from_secs(5);
            while Instant::now() < deadline {
                if let Ok(Some(_)) = child.try_wait() {
                    break;
                }
                thread::sleep(Duration::from_millis(50));
            }
            if let Ok(None) = child.try_wait() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
        self.set_status(&mut inner, EngineStatus::Stopped);
    }
}

/// uv on the PATH, or in the places its installers use (an app started from Finder gets a short PATH).
fn find_uv() -> Option<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    let mut places: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    places.extend([home.join(".local/bin"), home.join(".cargo/bin"), "/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    places.into_iter().map(|dir| dir.join("uv")).find(|path| path.is_file())
}

/// ~/Library/Logs/Voisynk/engine.log, appended to (None if it can't be opened: logging is best effort).
fn open_log() -> Option<Arc<Mutex<File>>> {
    let dir = Path::new(&std::env::var_os("HOME")?).join("Library/Logs/Voisynk");
    fs::create_dir_all(&dir).ok()?;
    let file = OpenOptions::new().create(true).append(true).open(dir.join("engine.log")).ok()?;
    Some(Arc::new(Mutex::new(file)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_engine_address_in_its_start_up_line() {
        let line = "18:40:52 INFO    engine on http://127.0.0.1:61234 · device auto · cache /Users/x/Library/Caches/voisynk/speech";
        assert_eq!(engine_url(line), Some("http://127.0.0.1:61234".to_string()));
        assert_eq!(engine_url("18:40:57 INFO    model loaded on mps in 5.0s (imports included)"), None);
    }

    #[test]
    fn knows_when_the_engine_is_ready() {
        assert!(is_ready("18:41:06 INFO    warm-up done in 14.0s"));
        assert!(!is_ready("18:41:00 INFO    pronunciation for language 'a' ready in 2.7s"));
    }

    #[test]
    fn reports_its_status_as_tagged_json() {
        let ready = serde_json::to_value(EngineStatus::Ready { url: "http://127.0.0.1:1".into() }).unwrap();
        assert_eq!(ready, serde_json::json!({ "state": "ready", "url": "http://127.0.0.1:1" }));
        assert_eq!(serde_json::to_value(EngineStatus::Starting).unwrap(), serde_json::json!({ "state": "starting" }));
    }
}
