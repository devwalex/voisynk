//! Installing an engine into the data folder (engines/<id>): its Python environment (`uv sync` from the engine's
//! uv.lock, with a Python that uv downloads) and its files (the catalog's, each checked against its sha256).
//! installed.json records what an install was made from, so an update that changes either sets the engine up again.
//! It's written last, so an interrupted setup simply runs again; setup.lock keeps two copies of the app from setting
//! up at once.
//!
//! An update prepares its engine ahead (`prepare`, while the old version still runs): a new uv.lock is installed into
//! envs/<lock> beside the environment in use, and new files are downloaded into downloads/<sha256>. Setup then takes
//! both, so the new version starts without the internet. installed.json names the environment in use.

use std::fs::{self, File, TryLockError};
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::catalog::{EngineEntry, Environment, Platform};
use crate::download::{self, hex, Failure, Stop};
use crate::paths::Paths;

/// One engine's install: where its code is, and where setup puts its environment and files.
#[derive(Clone, Debug)]
pub struct Install {
    pub name: String,
    pub platform: Platform,
    /// The engine's code: pyproject.toml, uv.lock, server.py, …
    pub source: PathBuf,
    /// The data folder's engines/<id>.
    pub home: PathBuf,
    /// uv's Python installs, shared by the engines.
    pub python: PathBuf,
    /// The macOS helper, which starts the engine's Python and uv without Voisynk's permissions (`run-disclaimed`).
    pub helper: Result<PathBuf, String>,
    pub uv: Result<PathBuf, String>,
    pub uv_cache: PathBuf,
}

/// What an install was made from: the sha256 of the engine's uv.lock and of its file list; and the environment's
/// folder in the engine's folder, None for `env` (as every install was before updates were prepared ahead).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Record {
    pub lock: String,
    pub files: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub env: Option<String>,
}

impl Record {
    /// The environment's folder in the engine's folder.
    fn env_name(&self) -> String {
        self.env.clone().unwrap_or_else(|| ENV.into())
    }
}

/// The environment's folder, unless an update prepared another.
const ENV: &str = "env";

/// In an environment: the sha256 of the uv.lock it holds, written once uv has installed it.
const READY: &str = ".voisynk-ready";

/// Where an update prepares the environment for the uv.lock whose sha256 is `lock`: envs/<its first 16 digits>, or
/// envs/<…>-2 when that's the environment in use, `in_use` (an earlier update's, updated in place to another lock since).
fn prepared_env(lock: &str, in_use: &str) -> String {
    let name = format!("envs/{}", &lock[..lock.len().min(16)]);
    if name == in_use { format!("{name}-2") } else { name }
}

/// Whether the environment at `env` holds the uv.lock whose sha256 is `lock`, installed to the end.
fn ready(env: &Path, lock: &str) -> bool {
    fs::read_to_string(env.join(READY)).is_ok_and(|held| held.trim() == lock) && env.join("bin/python").exists()
}

/// What setup has to do.
#[derive(Debug, PartialEq)]
pub enum Needs {
    Nothing,
    /// Install the files that are missing, and the environment too if `environment`.
    Setup { environment: bool },
}

/// Which step setup is on, for the windows.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Step {
    Environment,
    Files,
}

/// What setup needs from the app.
pub trait Host {
    /// Run `command` to its end with its output in the engine log: Ok(true) if it succeeded. Stopped early (the
    /// app is quitting, or the engine was restarted), it's Err(Stop::Cancelled).
    fn run(&self, command: Command) -> Result<bool, Stop>;
    /// The step under way; for the files, `done` of `total` bytes.
    fn progress(&self, step: Step, done: u64, total: u64);
    fn cancelled(&self) -> bool;
    /// A line for the engine log.
    fn note(&self, line: &str);
}

impl Install {
    pub fn new(paths: &Paths, engine: &EngineEntry, platform: &Platform) -> Install {
        Install {
            name: engine.name.clone(),
            platform: platform.clone(),
            source: paths.engines.join(&engine.source),
            home: paths.data.join("engines").join(&engine.id),
            python: paths.data.join("python"),
            helper: paths.helper.clone(),
            uv: paths.uv.clone(),
            uv_cache: paths.uv_cache.clone(),
        }
    }

    /// The engine's Python environment: the one installed.json names.
    pub fn env(&self) -> PathBuf {
        self.home.join(self.recorded().map_or_else(|| ENV.into(), |record| record.env_name()))
    }

    /// Files an update downloaded ahead, by their sha256.
    fn downloads(&self) -> PathBuf {
        self.home.join("downloads")
    }

    /// Where an update's code for this engine is unpacked, for uv to read while it's prepared.
    pub fn update_source(&self) -> PathBuf {
        self.home.join("update")
    }

    /// The environment in envs/ an update prepared for the uv.lock whose sha256 is `lock`, if one is ready: its name.
    fn prepared(&self, lock: &str) -> Option<String> {
        let mut ready: Vec<String> = fs::read_dir(self.home.join("envs"))
            .into_iter()
            .flatten()
            .flatten()
            .filter(|entry| ready(&entry.path(), lock))
            .map(|entry| format!("envs/{}", entry.file_name().to_string_lossy()))
            .collect();
        ready.sort();
        ready.into_iter().next()
    }

    /// The engine's downloaded files.
    pub fn files(&self) -> PathBuf {
        self.home.join("files")
    }

    /// The Python that runs the engine.
    pub fn interpreter(&self) -> PathBuf {
        self.env().join("bin/python")
    }

    fn record_path(&self) -> PathBuf {
        self.home.join("installed.json")
    }

    /// What this app's copy of the engine would record once installed.
    pub fn wanted(&self) -> io::Result<Record> {
        let lock = fs::read(self.source.join("uv.lock"))?;
        let files = serde_json::to_vec(&self.platform.files).map_err(io::Error::other)?;
        Ok(Record { lock: hex(&Sha256::digest(lock)), files: hex(&Sha256::digest(files)), env: None })
    }

    /// What the last finished setup recorded, if any.
    pub fn recorded(&self) -> Option<Record> {
        serde_json::from_slice(&fs::read(self.record_path()).ok()?).ok()
    }

    /// Whether this engine was ever set up here (an update then isn't a first launch).
    pub fn ever_installed(&self) -> bool {
        self.record_path().is_file()
    }

    pub fn needs(&self) -> io::Result<Needs> {
        Ok(needs(self.recorded().as_ref(), &self.wanted()?))
    }

    /// For Repair: forget the environments (the one in use, and any an update prepared), so the next setup installs
    /// one again (the files are kept: they're checked).
    /// Waits only about a second for setup.lock: if a setup is running, it's an error and nothing is removed. (A lock
    /// that was just released can linger briefly in a process another thread is starting, so one try isn't enough.) A missing engine
    /// folder is made, so there's always a lock file to take.
    pub fn forget_environment(&self) -> io::Result<()> {
        fs::create_dir_all(&self.home)?;
        let lock = File::create(self.home.join("setup.lock"))?;
        for attempt in 0..50 {
            match lock.try_lock() {
                Ok(()) => break,
                Err(TryLockError::WouldBlock) if attempt < 49 => std::thread::sleep(Duration::from_millis(20)),
                Err(TryLockError::WouldBlock) => return Err(io::Error::new(io::ErrorKind::WouldBlock, "A setup is still finishing: try Repair again in a moment.")),
                Err(TryLockError::Error(err)) => return Err(err),
            }
        }
        match fs::remove_file(self.record_path()) {
            Err(err) if err.kind() != io::ErrorKind::NotFound => return Err(err),
            _ => {}
        }
        for env in self.environments() {
            self.discard(&env)?;
        }
        Ok(())
    }

    /// Every environment folder: `env` and the folders in envs/ (not the files Finder leaves there).
    fn environments(&self) -> Vec<PathBuf> {
        let prepared = fs::read_dir(self.home.join("envs"))
            .into_iter()
            .flatten()
            .flatten()
            .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
            .map(|entry| entry.path());
        std::iter::once(self.home.join(ENV)).chain(prepared).collect()
    }

    /// Move the environment at `env` out of uv's way, then remove it if it can be. A rename can't be stopped halfway,
    /// as a removal can (Finder writes .DS_Store files into folders it shows, and uv won't install over what's left).
    /// What can't be removed now, setup removes later (sweep_discarded).
    fn discard(&self, env: &Path) -> io::Result<()> {
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |time| time.as_nanos());
        let aside = self.home.join(format!(".env-discarded-{nanos}"));
        match fs::rename(env, &aside) {
            Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(()),
            result => result?,
        }
        let _ = fs::remove_dir_all(aside);
        Ok(())
    }

    /// Once an install is recorded: remove the environments other than `in_use` (the one an update replaced, or one
    /// it prepared and never installed), and the downloads and code an update left. (This version's own setup can so remove
    /// what an update prepared before it's installed; the new version then sets up at its start, as without it.)
    fn clean_up(&self, in_use: &Path) {
        for env in self.environments() {
            if env != in_use && env.exists() {
                let _ = self.discard(&env);
            }
        }
        let _ = fs::remove_dir_all(self.downloads());
        let _ = fs::remove_dir_all(self.update_source());
    }

    /// Remove the environments Repair couldn't remove when it set them aside.
    fn sweep_discarded(&self) {
        for entry in fs::read_dir(&self.home).into_iter().flatten().flatten() {
            if entry.file_name().to_string_lossy().starts_with(".env-discarded-") {
                let _ = fs::remove_dir_all(entry.path()).or_else(|_| fs::remove_file(entry.path()));
            }
        }
    }
}

/// What setup has to do, given what was `recorded` and what's `wanted`.
pub fn needs(recorded: Option<&Record>, wanted: &Record) -> Needs {
    match recorded {
        Some(recorded) if recorded.lock == wanted.lock && recorded.files == wanted.files => Needs::Nothing,
        Some(recorded) if recorded.lock == wanted.lock => Needs::Setup { environment: false },
        _ => Needs::Setup { environment: true },
    }
}

/// `program` started by the helper without Voisynk's permissions (`voisynk-mac run-disclaimed`): the engine's Python
/// and uv run from the data folder, which any program of the user's can write to, so code put there mustn't get
/// Voisynk's Accessibility and Screen Recording. The helper becomes the program: the same process, as if started here.
pub fn disclaimed(helper: &Path, program: &Path) -> Command {
    let mut command = Command::new(helper);
    command.arg("run-disclaimed").arg(program);
    command
}

/// `uv sync` of the engine's uv.lock into the environment at `env`, with a Python uv downloads into the data folder (never
/// Homebrew's or the system's, which can change under it). The engine's folder isn't written to: inside the app it
/// is part of the signed bundle. The packages are compiled to bytecode here, in setup (about 3 s), so the engine, which
/// runs with PYTHONDONTWRITEBYTECODE, never has to compile them at each start. An older version prepares an update's
/// environment with this command and marks it ready for the lock alone (`.voisynk-ready`): a change to how
/// environments are built must change the catalog's method or what the marker holds.
pub fn uv_sync(install: &Install, helper: &Path, uv: &Path, env: &Path) -> Command {
    let mut command = disclaimed(helper, uv);
    command
        .args(["sync", "--frozen", "--no-dev", "--compile-bytecode", "--python-preference", "only-managed"])
        .args(["--no-progress", "--color", "never"])
        .current_dir(&install.source)
        .env("UV_PROJECT_ENVIRONMENT", env)
        .env("UV_PYTHON_INSTALL_DIR", &install.python)
        .env("UV_CACHE_DIR", &install.uv_cache)
        // Not the user's uv settings (~/.config/uv/uv.toml: `python-downloads = "never"`, say, would break setup).
        // An empty config file rather than UV_NO_CONFIG, which would also drop the engine's .python-version pin.
        .env("UV_CONFIG_FILE", "/dev/null");
    command
}

/// What the windows say when the speech engine couldn't be set up (uv failed, or a step of setup did): plain words,
/// with the details in the log.
pub const SETUP_FAILED: &str = "Couldn't set up the speech engine. Try again.";
/// … when uv couldn't reach the internet (see engine::setup_failure).
pub const ENGINE_OFFLINE: &str = "Couldn't download the speech engine. Check your internet connection.";
/// … when a file inside the app is missing or can't be read.
pub const MISSING: &str = "Part of Voisynk is missing. Install Voisynk again.";

/// The detail of a failure when `uv sync` did: engine::setup_failure adds uv's last words, and decides whether it
/// couldn't reach the internet.
pub const PACKAGES_FAILED: &str = "uv couldn't install the speech engine's packages";

/// A step of setup that failed with `err`, for the log; the windows say SETUP_FAILED (or that the disk is full).
fn failed(what: &str, err: io::Error) -> Stop {
    Stop::Failed(Failure::io(SETUP_FAILED, format!("Couldn't {what}: {err}"), &err))
}

/// uv failed: the detail engine::setup_failure looks for.
pub fn packages_failed() -> Stop {
    Stop::Failed(Failure::new(SETUP_FAILED, PACKAGES_FAILED))
}

/// Take the engine's setup.lock, waiting for another copy's setup (or an update being prepared) to finish.
fn take_lock(install: &Install, host: &dyn Host) -> Result<File, Stop> {
    fs::create_dir_all(&install.home).map_err(|err| failed("make the engine's folder", err))?;
    let lock = File::create(install.home.join("setup.lock")).map_err(|err| failed("make the setup lock", err))?;
    let mut waiting = false;
    loop {
        match lock.try_lock() {
            Ok(()) => break,
            Err(TryLockError::WouldBlock) => {
                if !waiting {
                    host.note("── Waiting for another setup to finish ──");
                    host.progress(Step::Environment, 0, 0); // work under way, for what the windows show
                    waiting = true;
                }
                if host.cancelled() {
                    return Err(Stop::Cancelled);
                }
                std::thread::sleep(Duration::from_millis(200));
            }
            Err(TryLockError::Error(err)) => return Err(failed("take the setup lock", err)),
        }
    }
    Ok(lock)
}

/// Install the engine's uv.lock (whose sha256 is `lock`) into the environment at `env` with uv, then mark it ready.
/// uv updates a working environment in place, but won't install over one without its Python (left half-removed, or its
/// Python deleted): that one starts over.
fn sync(install: &Install, host: &dyn Host, env: &Path, lock: &str) -> Result<(), Stop> {
    match install.platform.environment {
        Environment::UvLock => {
            host.progress(Step::Environment, 0, 0);
            // Its error is for the windows already (paths.rs): plain in the app, how to install uv in development.
            let uv = install.uv.clone().map_err(|err| Stop::Failed(Failure::new(&err, format!("No uv to run: {err}"))))?;
            let helper = install.helper.clone().map_err(|err| Stop::Failed(Failure::new(&err, format!("No helper to run uv: {err}"))))?;
            if env.exists() && !env.join("bin/python").exists() {
                install.discard(env).map_err(|err| failed("remove the broken speech engine environment", err))?;
            }
            let _ = fs::remove_file(env.join(READY)); // until uv has finished
            if !host.run(uv_sync(install, &helper, &uv, env))? {
                return Err(packages_failed());
            }
            fs::create_dir_all(env).and_then(|()| fs::write(env.join(READY), lock)).map_err(|err| failed("mark the speech engine environment ready", err))
        }
    }
}

/// Set the engine up: its environment if its uv.lock changed (or it was never installed), then any file that's
/// missing or damaged, then installed.json. An environment an update prepared for this uv.lock is taken as it is, and
/// files it downloaded are moved in; otherwise the environment in use is updated in place.
pub fn set_up(install: &Install, host: &dyn Host) -> Result<(), Stop> {
    let _lock = take_lock(install, host)?;
    // A cancel is also noticed here, after uv and before recording: Repair may have removed the environment by then.
    let cancelled = || if host.cancelled() { Err(Stop::Cancelled) } else { Ok(()) };
    cancelled()?;
    // Checked under the lock: another copy may have just finished.
    let wanted = install.wanted().map_err(|err| Stop::Failed(Failure::new(MISSING, format!("Couldn't read the speech engine's uv.lock: {err}"))))?;
    let recorded = install.recorded();
    let environment = match needs(recorded.as_ref(), &wanted) {
        Needs::Nothing => return Ok(()),
        Needs::Setup { environment } => environment,
    };
    host.note(&format!("── Setting up {} ──", install.name));
    install.sweep_discarded();
    let mut env = recorded.as_ref().map_or_else(|| ENV.into(), Record::env_name);
    if environment {
        if let Some(prepared) = install.prepared(&wanted.lock) {
            host.note("── Using the environment the update prepared ──");
            env = prepared;
        } else if !ready(&install.home.join(&env), &wanted.lock) {
            // (Ready already when uv finished and the files didn't: setup then runs again without uv.)
            sync(install, host, &install.home.join(&env), &wanted.lock)?;
            cancelled()?;
        }
    }
    let files = install.files();
    let missing: Vec<_> = install.platform.files.iter().filter(|file| !download::is_present(&files.join(&file.path), &file.sha256)).collect();
    let total: u64 = missing.iter().map(|file| file.size).sum();
    let mut done = 0;
    for file in missing {
        host.progress(Step::Files, done, total);
        let (dest, ahead) = (files.join(&file.path), install.downloads().join(&file.sha256));
        if download::is_present(&ahead, &file.sha256) {
            fs::create_dir_all(dest.parent().unwrap_or(&files)).and_then(|()| fs::rename(&ahead, &dest)).map_err(|err| failed(&format!("move {} into place", file.path), err))?;
        } else {
            download::fetch(file, &dest, &mut |bytes| host.progress(Step::Files, done + bytes, total), &|| host.cancelled())?;
        }
        done += file.size;
    }
    cancelled()?;
    let record = Record { env: (env != ENV).then(|| env.clone()), ..wanted };
    let record = serde_json::to_vec_pretty(&record).map_err(|err| failed("record the install", io::Error::other(err)))?;
    let temporary = install.home.join("installed.json.tmp");
    fs::write(&temporary, record).and_then(|_| fs::rename(&temporary, install.record_path())).map_err(|err| failed("record the install", err))?;
    install.clean_up(&install.home.join(&env));
    host.note(&format!("── {} is set up ──", install.name));
    Ok(())
}

/// Prepare an update's engine while the version in use runs on: `next` is the update's copy of the engine, whose code
/// `unpack` puts in `next.source` (under setup.lock, so two copies of the app never share it; the folder is the
/// engine's update/, which the next setup removes). If this engine was set up here, a changed uv.lock is installed into envs/<lock>, beside
/// the environment in use, and changed files are downloaded into downloads/<sha256>; nothing is recorded, so the
/// version in use is untouched. Setup takes both when the new version starts. The environment in use is never
/// written to, even when it has the name envs/<lock> (an earlier update's, updated in place since): then the new one
/// goes into envs/<lock>-2.
pub fn prepare(next: &Install, host: &dyn Host, unpack: impl FnOnce() -> io::Result<()>) -> Result<(), Stop> {
    let _lock = take_lock(next, host)?;
    let cancelled = || if host.cancelled() { Err(Stop::Cancelled) } else { Ok(()) };
    cancelled()?;
    let Some(recorded) = next.recorded() else { return Ok(()) }; // never set up here: the new version sets it up
    // Only for the log: anything but the internet out of reach is left to the new version's own setup (prepare.rs).
    unpack().map_err(|err| Stop::Failed(Failure::io(SETUP_FAILED, format!("Couldn't unpack the update's speech engine: {err}"), &err)))?;
    let wanted = next.wanted().map_err(|err| Stop::Failed(Failure::new(SETUP_FAILED, format!("The update is incomplete: its speech engine has no uv.lock ({err})."))))?;
    let environment = match needs(Some(&recorded), &wanted) {
        Needs::Nothing => {
            let _ = fs::remove_dir_all(&next.source); // most updates: the unpacked code isn't needed
            return Ok(());
        }
        Needs::Setup { environment } => environment,
    };
    host.note(&format!("── Preparing {} for the update ──", next.name));
    next.sweep_discarded();
    if environment && next.prepared(&wanted.lock).is_none() {
        let env = next.home.join(prepared_env(&wanted.lock, &recorded.env_name()));
        sync(next, host, &env, &wanted.lock)?;
        cancelled()?;
    }
    let (files, downloads) = (next.files(), next.downloads());
    let missing: Vec<_> = next
        .platform
        .files
        .iter()
        .filter(|file| !download::is_present(&files.join(&file.path), &file.sha256) && !download::is_present(&downloads.join(&file.sha256), &file.sha256))
        .collect();
    let total: u64 = missing.iter().map(|file| file.size).sum();
    let mut done = 0;
    for file in missing {
        host.progress(Step::Files, done, total);
        download::fetch(file, &downloads.join(&file.sha256), &mut |bytes| host.progress(Step::Files, done + bytes, total), &|| host.cancelled())?;
        done += file.size;
    }
    host.note(&format!("── {} is prepared ──", next.name));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::FileEntry;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Mutex;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("voisynk-setup-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// An install in `dir`: the engine's code in source/ (with a uv.lock), two files to fetch from served/ (file://).
    fn install(dir: &Path) -> Install {
        fs::create_dir_all(dir.join("source")).unwrap();
        fs::write(dir.join("source/uv.lock"), "version = 1\n").unwrap();
        fs::create_dir_all(dir.join("served/voices")).unwrap();
        let file = |path: &str, body: &[u8]| {
            fs::write(dir.join("served").join(path), body).unwrap();
            FileEntry {
                url: format!("file://{}", dir.join("served").join(path).display()),
                path: path.into(),
                size: body.len() as u64,
                sha256: hex(&Sha256::digest(body)),
            }
        };
        let files = vec![file("config.json", b"{}"), file("voices/af_heart.pt", &[7; 5000])];
        Install {
            name: "Kokoro".into(),
            platform: Platform { environment: Environment::UvLock, files, run: vec!["server.py".into()] },
            source: dir.join("source"),
            home: dir.join("data/engines/kokoro"),
            python: dir.join("data/python"),
            helper: Ok(PathBuf::from("/App/MacOS/voisynk-mac")),
            uv: Ok(PathBuf::from("/bin/uv")),
            uv_cache: dir.join("cache/uv"),
        }
    }

    /// A Host that records what setup asks of it; `run` doesn't run anything, it answers `uv_succeeds`.
    #[derive(Default)]
    struct Fake {
        uv_succeeds: bool,
        cancel: AtomicBool,
        cancel_after_run: bool,
        runs: Mutex<Vec<String>>,
        progress: Mutex<Vec<(Step, u64, u64)>>,
        notes: Mutex<Vec<String>>,
    }

    impl Host for Fake {
        fn run(&self, command: Command) -> Result<bool, Stop> {
            let args: Vec<String> = command.get_args().map(|arg| arg.to_string_lossy().into_owned()).collect();
            self.runs.lock().unwrap().push(args.join(" "));
            if self.cancel_after_run {
                self.cancel.store(true, Ordering::SeqCst);
            }
            Ok(self.uv_succeeds)
        }
        fn progress(&self, step: Step, done: u64, total: u64) {
            self.progress.lock().unwrap().push((step, done, total));
        }
        fn cancelled(&self) -> bool {
            self.cancel.load(Ordering::SeqCst)
        }
        fn note(&self, line: &str) {
            self.notes.lock().unwrap().push(line.into());
        }
    }

    fn uv_works() -> Fake {
        Fake { uv_succeeds: true, ..Fake::default() }
    }

    #[test]
    fn knows_what_an_install_needs() {
        let wanted = Record { lock: "l".into(), files: "f".into(), env: None };
        assert_eq!(needs(None, &wanted), Needs::Setup { environment: true });
        assert_eq!(needs(Some(&wanted), &wanted), Needs::Nothing);
        let prepared = Record { env: Some("envs/l".into()), ..wanted.clone() };
        assert_eq!(needs(Some(&prepared), &wanted), Needs::Nothing, "where it's installed doesn't matter");
        let new_lock = Record { lock: "old".into(), files: "f".into(), env: None };
        assert_eq!(needs(Some(&new_lock), &wanted), Needs::Setup { environment: true });
        let new_files = Record { lock: "l".into(), files: "old".into(), env: None };
        assert_eq!(needs(Some(&new_files), &wanted), Needs::Setup { environment: false });
    }

    #[test]
    fn records_the_lock_and_the_file_list() {
        let dir = scratch("record");
        let mut install = install(&dir);
        let first = install.wanted().unwrap();
        assert_eq!(first.lock, hex(&Sha256::digest(b"version = 1\n")));
        fs::write(dir.join("source/uv.lock"), "version = 2\n").unwrap();
        assert_ne!(install.wanted().unwrap().lock, first.lock);
        install.platform.files.pop();
        assert_ne!(install.wanted().unwrap().files, first.files);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn syncs_the_lock_into_the_data_folder_with_uvs_own_python() {
        let dir = scratch("uv");
        let install = install(&dir);
        let command = uv_sync(&install, Path::new("/App/MacOS/voisynk-mac"), Path::new("/bin/uv"), &install.env());
        assert_eq!(command.get_program(), "/App/MacOS/voisynk-mac");
        let args: Vec<_> = command.get_args().collect();
        let expected = ["run-disclaimed", "/bin/uv", "sync", "--frozen", "--no-dev", "--compile-bytecode", "--python-preference", "only-managed", "--no-progress", "--color", "never"];
        assert_eq!(args, expected);
        assert_eq!(command.get_current_dir(), Some(dir.join("source").as_path()));
        let envs: Vec<_> = command.get_envs().map(|(key, value)| (key.to_owned(), value.map(|v| v.to_owned()))).collect();
        for (key, value) in [("UV_PROJECT_ENVIRONMENT", install.env()), ("UV_PYTHON_INSTALL_DIR", install.python.clone()), ("UV_CACHE_DIR", install.uv_cache.clone())] {
            assert!(envs.contains(&(key.into(), Some(value.into_os_string()))), "{key}");
        }
        assert!(envs.contains(&("UV_CONFIG_FILE".into(), Some("/dev/null".into()))), "UV_CONFIG_FILE");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn runs_nothing_without_the_helper() {
        let dir = scratch("nohelper");
        let message = "Part of Voisynk is missing. Install Voisynk again.";
        let install = Install { helper: Err(message.into()), ..install(&dir) };
        let host = uv_works();
        assert_eq!(set_up(&install, &host), Err(Stop::Failed(Failure::new(message, format!("No helper to run uv: {message}")))));
        assert!(host.runs.lock().unwrap().is_empty());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn sets_up_an_engine_once() {
        let dir = scratch("once");
        let install = install(&dir);
        assert!(!install.ever_installed());
        let host = uv_works();
        set_up(&install, &host).unwrap();
        assert_eq!(host.runs.lock().unwrap().len(), 1);
        assert_eq!(fs::read(install.files().join("voices/af_heart.pt")).unwrap(), [7; 5000]);
        assert_eq!(install.recorded(), Some(install.wanted().unwrap()));
        assert!(install.ever_installed());
        let progress = host.progress.lock().unwrap();
        assert_eq!(progress.first(), Some(&(Step::Environment, 0, 0)));
        assert_eq!(progress.last(), Some(&(Step::Files, 5002, 5002)));
        assert!(progress.iter().all(|&(_, done, total)| done <= total));
        assert_eq!(*host.notes.lock().unwrap(), ["── Setting up Kokoro ──", "── Kokoro is set up ──"]);

        let again = uv_works();
        set_up(&install, &again).unwrap();
        assert!(again.runs.lock().unwrap().is_empty() && again.progress.lock().unwrap().is_empty());
        assert_eq!(install.needs().unwrap(), Needs::Nothing);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_new_lock_installs_the_environment_again_but_not_the_files() {
        let dir = scratch("update");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        fs::write(dir.join("source/uv.lock"), "version = 2\n").unwrap();
        fs::remove_dir_all(dir.join("served")).unwrap(); // a download would now fail
        let host = uv_works();
        set_up(&install, &host).unwrap();
        assert_eq!(host.runs.lock().unwrap().len(), 1);
        assert_eq!(*host.progress.lock().unwrap(), [(Step::Environment, 0, 0)]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn replaces_a_damaged_file() {
        let dir = scratch("damaged");
        let mut install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        fs::write(install.files().join("config.json"), "{broken").unwrap();
        fs::remove_file(dir.join("served/voices/af_heart.pt")).unwrap(); // only config.json may be fetched
        install.platform.run.push("--changed".into()); // not part of the record: still nothing to do
        assert_eq!(install.needs().unwrap(), Needs::Nothing);
        fs::remove_file(install.record_path()).unwrap();
        set_up(&install, &uv_works()).unwrap();
        assert_eq!(fs::read_to_string(install.files().join("config.json")).unwrap(), "{}");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_failed_or_cancelled_setup_records_nothing() {
        let dir = scratch("failed");
        let install = install(&dir);
        let err = set_up(&install, &Fake::default()).unwrap_err();
        assert_eq!(err, Stop::Failed(Failure::new(SETUP_FAILED, PACKAGES_FAILED)));
        assert!(!install.ever_installed());

        let cancelled = Fake { uv_succeeds: true, cancel: true.into(), ..Fake::default() };
        assert_eq!(set_up(&install, &cancelled), Err(Stop::Cancelled));
        assert!(!install.ever_installed());

        let mut no_uv = install.clone();
        no_uv.uv = Err("Install uv to set up the speech engine: https://docs.astral.sh/uv/".into());
        let install_uv = "Install uv to set up the speech engine: https://docs.astral.sh/uv/"; // a development build's
        assert_eq!(set_up(&no_uv, &uv_works()), Err(Stop::Failed(Failure::new(install_uv, format!("No uv to run: {install_uv}")))));

        let mut no_lock = install.clone();
        no_lock.source = dir.join("nowhere");
        let Err(Stop::Failed(failure)) = set_up(&no_lock, &uv_works()) else { panic!("set up without a uv.lock") };
        assert_eq!(failure.shown, MISSING);
        assert!(failure.detail.starts_with("Couldn't read the speech engine's uv.lock: "), "{}", failure.detail);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn repair_forgets_the_environment_but_keeps_the_files() {
        let dir = scratch("repair");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        fs::create_dir_all(install.env().join("bin")).unwrap();
        install.forget_environment().unwrap();
        assert!(!install.env().exists() && !install.ever_installed());
        assert!(install.files().join("config.json").is_file());
        install.forget_environment().unwrap(); // nothing left to forget: fine
        fs::remove_dir_all(dir).unwrap();
    }

    /// An environment Repair can't empty in place: a folder inside it can't be written to. (On the user's Mac it was
    /// Finder, writing .DS_Store files into the folders while they were being removed.)
    fn stuck_environment(install: &Install) -> PathBuf {
        let stuck = install.env().join("lib");
        fs::create_dir_all(&stuck).unwrap();
        fs::write(stuck.join(".DS_Store"), "x").unwrap();
        fs::set_permissions(&stuck, std::os::unix::fs::PermissionsExt::from_mode(0o555)).unwrap();
        stuck
    }

    fn leftovers(install: &Install) -> Vec<String> {
        fs::read_dir(&install.home).unwrap().map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned()).filter(|name| name.starts_with(".env-discarded-")).collect()
    }

    /// Make the stuck folders removable again, then remove `dir`.
    fn clean_up(dir: &Path) {
        for entry in fs::read_dir(dir.join("data/engines/kokoro")).into_iter().flatten().flatten() {
            let lib = entry.path().join("lib");
            if lib.is_dir() {
                fs::set_permissions(&lib, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
            }
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn repair_forgets_an_environment_it_cannot_empty() {
        let dir = scratch("repair-stuck");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        stuck_environment(&install);
        install.forget_environment().unwrap();
        assert!(!install.env().exists() && !install.ever_installed());
        assert_eq!(leftovers(&install).len(), 1); // set aside, out of uv's way, for the next setup to remove
        clean_up(&dir);
    }

    #[test]
    fn setup_starts_over_from_an_environment_without_its_python() {
        let dir = scratch("no-python");
        let install = install(&dir);
        fs::create_dir_all(install.env().join("lib/python3.12/site-packages")).unwrap();
        fs::write(install.env().join(".DS_Store"), "x").unwrap();
        fs::create_dir_all(install.env().join("bin")).unwrap();
        std::os::unix::fs::symlink(dir.join("data/python/gone/bin/python3.12"), install.interpreter()).unwrap(); // its Python was deleted
        let host = uv_works();
        set_up(&install, &host).unwrap();
        assert_eq!(host.runs.lock().unwrap().len(), 1);
        assert!(!install.env().join("lib").exists(), "uv gets an empty place to install into"); // the fake uv makes nothing
        assert!(leftovers(&install).is_empty());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn setup_updates_a_working_environment_in_place() {
        let dir = scratch("in-place");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        fs::create_dir_all(install.env().join("bin")).unwrap();
        fs::write(install.interpreter(), "").unwrap();
        fs::write(dir.join("source/uv.lock"), "version = 2\n").unwrap();
        set_up(&install, &uv_works()).unwrap();
        assert!(install.interpreter().is_file(), "uv updates it: only what changed is installed");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn setup_removes_what_repair_set_aside() {
        let dir = scratch("sweep");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        let stuck = stuck_environment(&install);
        install.forget_environment().unwrap();
        let aside = install.home.join(&leftovers(&install)[0]);
        fs::set_permissions(aside.join("lib"), std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap(); // Finder has let go
        assert!(!stuck.exists());
        set_up(&install, &uv_works()).unwrap();
        assert!(leftovers(&install).is_empty());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_cancel_after_uv_ran_records_nothing() {
        let dir = scratch("cancel-after");
        let install = install(&dir);
        let host = Fake { uv_succeeds: true, cancel_after_run: true, ..Fake::default() };
        assert_eq!(set_up(&install, &host), Err(Stop::Cancelled));
        assert_eq!(host.runs.lock().unwrap().len(), 1);
        assert!(!install.ever_installed());
        fs::remove_dir_all(dir).unwrap();
    }

    /// Holds setup.lock on this thread, as another copy of the app would.
    fn hold_lock(install: &Install) -> File {
        fs::create_dir_all(&install.home).unwrap();
        let lock = File::create(install.home.join("setup.lock")).unwrap();
        lock.lock().unwrap();
        lock
    }

    fn wait_for_note(host: &Fake, note: &str) {
        for _ in 0..500 {
            if host.notes.lock().unwrap().iter().any(|line| line.contains(note)) {
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        panic!("no note containing {note:?}");
    }

    #[test]
    fn a_second_copy_waits_for_the_first_and_finds_it_done() {
        let dir = scratch("waits");
        let install = install(&dir);
        let lock = hold_lock(&install);
        let host = uv_works();
        std::thread::scope(|scope| {
            let waiter = scope.spawn(|| set_up(&install, &host));
            wait_for_note(&host, "Waiting for another setup");
            fs::write(install.record_path(), serde_json::to_vec(&install.wanted().unwrap()).unwrap()).unwrap();
            drop(lock);
            assert_eq!(waiter.join().unwrap(), Ok(()));
        });
        assert!(host.runs.lock().unwrap().is_empty());
        assert_eq!(*host.progress.lock().unwrap(), [(Step::Environment, 0, 0)], "only that it waited");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_cancel_while_waiting_for_the_lock_stops_setup() {
        let dir = scratch("cancel-wait");
        let install = install(&dir);
        let _lock = hold_lock(&install);
        let host = Fake { uv_succeeds: true, cancel: true.into(), ..Fake::default() };
        assert_eq!(set_up(&install, &host), Err(Stop::Cancelled));
        assert!(host.runs.lock().unwrap().is_empty());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_changed_file_list_downloads_only_the_new_file() {
        let dir = scratch("files-only");
        let mut install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        fs::write(dir.join("served/extra.bin"), [3; 100]).unwrap();
        install.platform.files.push(FileEntry {
            url: format!("file://{}", dir.join("served/extra.bin").display()),
            path: "extra.bin".into(),
            size: 100,
            sha256: hex(&Sha256::digest([3; 100])),
        });
        fs::remove_file(dir.join("served/config.json")).unwrap(); // the old files aren't fetched again
        let host = uv_works();
        set_up(&install, &host).unwrap();
        assert!(host.runs.lock().unwrap().is_empty());
        assert_eq!(*host.progress.lock().unwrap().last().unwrap(), (Step::Files, 100, 100));
        assert_eq!(fs::read(install.files().join("extra.bin")).unwrap(), [3; 100]);
        assert_eq!(install.needs().unwrap(), Needs::Nothing);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn repair_does_not_wait_for_a_setup_under_way() {
        let dir = scratch("repair-locked");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        fs::create_dir_all(install.env().join("bin")).unwrap();
        let lock = hold_lock(&install);
        let err = install.forget_environment().unwrap_err();
        assert_eq!(err.kind(), io::ErrorKind::WouldBlock);
        assert_eq!(err.to_string(), "A setup is still finishing: try Repair again in a moment.");
        assert!(install.env().exists() && install.ever_installed());
        drop(lock);
        install.forget_environment().unwrap();
        assert!(!install.env().exists() && !install.ever_installed());
        fs::remove_dir_all(dir).unwrap();
    }

    /// The update's copy of `install`'s engine: its code in next/ with `lock` as its uv.lock.
    fn next(install: &Install, dir: &Path, lock: &str) -> Install {
        fs::create_dir_all(dir.join("next")).unwrap();
        fs::write(dir.join("next/uv.lock"), lock).unwrap();
        Install { source: dir.join("next"), ..install.clone() }
    }

    /// A Python in `env`, as uv leaves one.
    fn python(env: &Path) {
        fs::create_dir_all(env.join("bin")).unwrap();
        fs::write(env.join("bin/python"), "").unwrap();
    }

    fn sha(text: &str) -> String {
        hex(&Sha256::digest(text))
    }

    #[test]
    fn names_the_environment_in_use_only_when_it_is_not_env() {
        let old: Record = serde_json::from_str(r#"{ "lock": "l", "files": "f" }"#).unwrap();
        assert_eq!(old.env, None);
        assert_eq!(old.env_name(), "env");
        assert!(!serde_json::to_string(&old).unwrap().contains("env"));
        let prepared = Record { env: Some("envs/0123456789abcdef".into()), ..old };
        assert_eq!(prepared.env_name(), "envs/0123456789abcdef");
        let name = format!("envs/{}", &sha("version = 2\n")[..16]);
        assert_eq!(prepared_env(&sha("version = 2\n"), "env"), name);
        assert_eq!(prepared_env(&sha("version = 2\n"), &name), format!("{name}-2"), "never the one in use");
    }

    #[test]
    fn an_update_prepares_its_environment_beside_the_one_in_use() {
        let dir = scratch("prepare");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        python(&install.env());
        let next = next(&install, &dir, "version = 2\n");
        let host = uv_works();
        prepare(&next, &host, || Ok(())).unwrap();
        let runs = host.runs.lock().unwrap();
        assert_eq!(runs.len(), 1);
        let prepared = install.home.join(prepared_env(&sha("version = 2\n"), "env"));
        assert_eq!(fs::read_to_string(prepared.join(READY)).unwrap(), sha("version = 2\n"));
        assert_eq!(install.recorded().unwrap().lock, sha("version = 1\n"), "the version in use is untouched");
        assert_eq!(install.env(), install.home.join("env"));
        assert_eq!(*host.notes.lock().unwrap(), ["── Preparing Kokoro for the update ──", "── Kokoro is prepared ──"]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_new_version_starts_from_the_prepared_environment_without_uv() {
        let dir = scratch("prepared");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        python(&install.env());
        let next = next(&install, &dir, "version = 2\n");
        prepare(&next, &uv_works(), || Ok(())).unwrap();
        python(&install.home.join(prepared_env(&sha("version = 2\n"), "env"))); // what uv would have installed
        fs::create_dir_all(install.home.join("update")).unwrap(); // the update's code, unpacked to prepare it
        let offline = Fake::default(); // uv fails: it mustn't be run
        set_up(&next, &offline).unwrap();
        assert!(offline.runs.lock().unwrap().is_empty());
        let name = prepared_env(&sha("version = 2\n"), "env");
        assert_eq!(next.recorded().unwrap(), Record { lock: sha("version = 2\n"), files: next.wanted().unwrap().files, env: Some(name.clone()) });
        assert_eq!(next.interpreter(), install.home.join(&name).join("bin/python"));
        assert!(!install.home.join("env").exists(), "the old environment is removed");
        assert!(!install.home.join("update").exists(), "and the update's unpacked code");
        assert!(offline.notes.lock().unwrap().contains(&"── Using the environment the update prepared ──".to_string()));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn an_update_downloads_its_new_files_ahead_and_setup_moves_them_in() {
        let dir = scratch("prepare-files");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        fs::write(dir.join("served/extra.bin"), [3; 100]).unwrap();
        let mut next = Install { source: install.source.clone(), ..install.clone() };
        next.platform.files.push(FileEntry {
            url: format!("file://{}", dir.join("served/extra.bin").display()),
            path: "extra.bin".into(),
            size: 100,
            sha256: hex(&Sha256::digest([3; 100])),
        });
        let host = uv_works();
        prepare(&next, &host, || Ok(())).unwrap();
        assert!(host.runs.lock().unwrap().is_empty(), "the same lock: no environment to prepare");
        assert_eq!(fs::read(install.home.join("downloads").join(hex(&Sha256::digest([3; 100])))).unwrap(), [3; 100]);
        assert!(!install.files().join("extra.bin").exists(), "the version in use is untouched");

        fs::remove_dir_all(dir.join("served")).unwrap(); // offline now
        set_up(&next, &uv_works()).unwrap();
        assert_eq!(fs::read(install.files().join("extra.bin")).unwrap(), [3; 100]);
        assert!(!install.home.join("downloads").exists());
        assert_eq!(next.needs().unwrap(), Needs::Nothing);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_updates_code_is_unpacked_under_the_lock_and_only_for_an_engine_set_up_here() {
        let dir = scratch("prepare-unpack");
        let install = install(&dir);
        let unpacked = AtomicBool::new(false);
        let unpack = || {
            unpacked.store(true, Ordering::SeqCst);
            Ok(())
        };
        prepare(&next(&install, &dir, "version = 2\n"), &uv_works(), unpack).unwrap();
        assert!(!unpacked.load(Ordering::SeqCst), "never set up here: nothing to unpack");
        set_up(&install, &uv_works()).unwrap();
        let lock = hold_lock(&install);
        let host = uv_works();
        std::thread::scope(|scope| {
            let preparing = scope.spawn(|| prepare(&next(&install, &dir, "version = 2\n"), &host, unpack));
            wait_for_note(&host, "Waiting for another setup");
            assert!(!unpacked.load(Ordering::SeqCst), "not before the lock");
            drop(lock);
            preparing.join().unwrap().unwrap();
        });
        assert!(unpacked.load(Ordering::SeqCst));
        let failing = || Err(io::Error::other("disk full"));
        let full = || Err(io::Error::from(io::ErrorKind::StorageFull));
        let Err(Stop::Failed(failure)) = prepare(&next(&install, &dir, "version = 3\n"), &uv_works(), full) else { panic!("unpacked on a full disk") };
        assert_eq!(failure.shown, download::DISK_FULL);
        assert_eq!(
            prepare(&next(&install, &dir, "version = 3\n"), &uv_works(), failing),
            Err(Stop::Failed(Failure::new(SETUP_FAILED, "Couldn't unpack the update's speech engine: disk full")))
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn nothing_is_prepared_for_an_engine_never_set_up_or_unchanged() {
        let dir = scratch("prepare-nothing");
        let install = install(&dir);
        let host = uv_works();
        prepare(&next(&install, &dir, "version = 2\n"), &host, || Ok(())).unwrap();
        assert!(host.runs.lock().unwrap().is_empty() && !install.home.join("envs").exists());
        set_up(&install, &uv_works()).unwrap();
        let unchanged = next(&install, &dir, "version = 1\n");
        prepare(&unchanged, &host, || Ok(())).unwrap();
        assert!(host.runs.lock().unwrap().is_empty() && host.notes.lock().unwrap().is_empty());
        assert!(!unchanged.source.exists(), "the unpacked code goes at once when there's nothing to prepare");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_half_prepared_environment_is_finished_by_the_next_prepare_and_never_used_unfinished() {
        let dir = scratch("prepare-half");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        python(&install.env());
        let next = next(&install, &dir, "version = 2\n");
        let dropped = Fake::default(); // uv fails partway: the connection dropped
        assert_eq!(prepare(&next, &dropped, || Ok(())), Err(packages_failed()));
        let prepared = install.home.join(prepared_env(&sha("version = 2\n"), "env"));
        python(&prepared); // uv got this far
        assert!(!ready(&prepared, &sha("version = 2\n")));

        let again = uv_works();
        prepare(&next, &again, || Ok(())).unwrap();
        assert_eq!(again.runs.lock().unwrap().len(), 1, "Retry finishes it");
        assert!(ready(&prepared, &sha("version = 2\n")));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_new_version_without_a_prepared_environment_updates_the_one_in_use_and_removes_the_rest() {
        let dir = scratch("unprepared");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        python(&install.env());
        let next = next(&install, &dir, "version = 2\n");
        let prepared = install.home.join(prepared_env(&sha("version = 2\n"), "env"));
        python(&prepared); // a half-done preparation (not ready)
        let host = uv_works();
        set_up(&next, &host).unwrap();
        assert_eq!(host.runs.lock().unwrap().len(), 1);
        assert_eq!(next.recorded().unwrap().env, None);
        assert_eq!(fs::read_to_string(install.home.join("env").join(READY)).unwrap(), sha("version = 2\n"));
        assert!(!prepared.exists() && !install.home.join("envs").read_dir().unwrap().any(|_| true));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn preparing_never_writes_to_the_environment_in_use_even_when_it_has_the_name() {
        let dir = scratch("prepare-in-use");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        // In use: the folder an earlier update prepared for version 2, since updated in place to version 1 (the user
        // went back a version). Now version 2 comes again.
        let name = prepared_env(&sha("version = 2\n"), "env");
        python(&install.home.join(&name));
        fs::write(install.home.join(&name).join(READY), sha("version = 1\n")).unwrap();
        let record = Record { env: Some(name.clone()), ..install.recorded().unwrap() };
        fs::write(install.record_path(), serde_json::to_vec(&record).unwrap()).unwrap();
        let next = next(&install, &dir, "version = 2\n");
        let host = uv_works();
        prepare(&next, &host, || Ok(())).unwrap();
        assert_eq!(host.runs.lock().unwrap().len(), 1);
        assert_eq!(fs::read_to_string(install.home.join(&name).join(READY)).unwrap(), sha("version = 1\n"), "untouched");
        let beside = install.home.join(format!("{name}-2"));
        assert_eq!(fs::read_to_string(beside.join(READY)).unwrap(), sha("version = 2\n"));

        python(&beside); // what uv would have installed
        set_up(&next, &Fake::default()).unwrap();
        assert_eq!(next.recorded().unwrap().env, Some(format!("{name}-2")));
        assert!(!install.home.join(&name).exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_setup_after_one_that_installed_the_lock_but_not_the_files_runs_no_uv() {
        let dir = scratch("ready-in-place");
        let install = install(&dir);
        python(&install.env());
        fs::write(install.env().join(READY), install.wanted().unwrap().lock).unwrap(); // uv finished; then the files failed
        let host = uv_works();
        set_up(&install, &host).unwrap();
        assert!(host.runs.lock().unwrap().is_empty());
        assert!(install.ever_installed());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn finders_files_in_envs_are_not_environments() {
        let dir = scratch("ds-store");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        fs::create_dir_all(install.home.join("envs")).unwrap();
        fs::write(install.home.join("envs/.DS_Store"), "x").unwrap();
        fs::write(install.home.join(".env-discarded-1"), "x").unwrap(); // left by an earlier version
        python(&install.home.join("envs/0123456789abcdef"));
        fs::write(dir.join("source/uv.lock"), "version = 2\n").unwrap();
        set_up(&install, &uv_works()).unwrap();
        assert!(!install.home.join("envs/0123456789abcdef").exists());
        assert!(leftovers(&install).is_empty(), "nothing set aside is left behind");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn repair_forgets_every_environment() {
        let dir = scratch("repair-all");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        python(&install.env());
        python(&install.home.join("envs/0123456789abcdef"));
        install.forget_environment().unwrap();
        assert!(!install.home.join("env").exists() && !install.home.join("envs/0123456789abcdef").exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
