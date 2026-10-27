//! Installing an engine into the data folder (engines/<id>): its Python environment (`uv sync` from the engine's
//! uv.lock, with a Python that uv downloads) and its files (the catalog's, each checked against its sha256).
//! installed.json records what an install was made from, so an update that changes either sets the engine up again.
//! It's written last, so an interrupted setup simply runs again; setup.lock keeps two copies of the app from setting
//! up at once.

use std::fs::{self, File, TryLockError};
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::catalog::{EngineEntry, Environment, Platform};
use crate::download::{self, hex, Stop};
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
    pub uv: Result<PathBuf, String>,
    pub uv_cache: PathBuf,
}

/// What an install was made from: the sha256 of the engine's uv.lock and of its file list.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Record {
    pub lock: String,
    pub files: String,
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
            uv: paths.uv.clone(),
            uv_cache: paths.uv_cache.clone(),
        }
    }

    /// The engine's Python environment.
    pub fn env(&self) -> PathBuf {
        self.home.join("env")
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
        Ok(Record { lock: hex(&Sha256::digest(lock)), files: hex(&Sha256::digest(files)) })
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

    /// For Repair: forget the environment, so the next setup installs it again (the files are kept: they're checked).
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
        self.discard_environment()
    }

    /// Move the environment out of uv's way, then remove it if it can be. A rename can't be stopped halfway, as a
    /// removal can (Finder writes .DS_Store files into folders it shows, and uv won't install over what's left).
    /// What can't be removed now, setup removes later (sweep_discarded).
    fn discard_environment(&self) -> io::Result<()> {
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |time| time.as_nanos());
        let aside = self.home.join(format!(".env-discarded-{nanos}"));
        match fs::rename(self.env(), &aside) {
            Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(()),
            result => result?,
        }
        let _ = fs::remove_dir_all(aside);
        Ok(())
    }

    /// Remove the environments Repair couldn't remove when it set them aside.
    fn sweep_discarded(&self) {
        for entry in fs::read_dir(&self.home).into_iter().flatten().flatten() {
            if entry.file_name().to_string_lossy().starts_with(".env-discarded-") {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }
}

/// What setup has to do, given what was `recorded` and what's `wanted`.
pub fn needs(recorded: Option<&Record>, wanted: &Record) -> Needs {
    match recorded {
        Some(recorded) if recorded == wanted => Needs::Nothing,
        Some(recorded) if recorded.lock == wanted.lock => Needs::Setup { environment: false },
        _ => Needs::Setup { environment: true },
    }
}

/// `uv sync` of the engine's uv.lock into its environment, with a Python uv downloads into the data folder (never
/// Homebrew's or the system's, which can change under it). The engine's folder isn't written to: inside the app it
/// is part of the signed bundle. The packages are compiled to bytecode here, in setup (about 3 s), so the engine, which
/// runs with PYTHONDONTWRITEBYTECODE, never has to compile them at each start.
pub fn uv_sync(install: &Install, uv: &Path) -> Command {
    let mut command = Command::new(uv);
    command
        .args(["sync", "--frozen", "--no-dev", "--compile-bytecode", "--python-preference", "only-managed"])
        .args(["--no-progress", "--color", "never"])
        .current_dir(&install.source)
        .env("UV_PROJECT_ENVIRONMENT", install.env())
        .env("UV_PYTHON_INSTALL_DIR", &install.python)
        .env("UV_CACHE_DIR", &install.uv_cache)
        // Not the user's uv settings (~/.config/uv/uv.toml: `python-downloads = "never"`, say, would break setup).
        // An empty config file rather than UV_NO_CONFIG, which would also drop the engine's .python-version pin.
        .env("UV_CONFIG_FILE", "/dev/null");
    command
}

/// Why setup failed when `uv sync` did (the engine adds uv's last words: see engine::setup_failure).
pub const PACKAGES_FAILED: &str = "Couldn't install the speech engine's packages. The log has uv's messages.";

/// Set the engine up: its environment if its uv.lock changed (or it was never installed), then any file that's
/// missing or damaged, then installed.json.
pub fn set_up(install: &Install, host: &dyn Host) -> Result<(), Stop> {
    let failed = |what: &str, err: io::Error| Stop::Failed(format!("Couldn't {what}: {err}"));
    fs::create_dir_all(&install.home).map_err(|err| failed("make the engine's folder", err))?;
    let lock = File::create(install.home.join("setup.lock")).map_err(|err| failed("make the setup lock", err))?;
    let mut waiting = false;
    loop {
        match lock.try_lock() {
            Ok(()) => break,
            Err(TryLockError::WouldBlock) => {
                if !waiting {
                    host.note("── Waiting for another setup to finish ──");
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
    // A cancel is also noticed here, after uv and before recording: Repair may have removed the environment by then.
    let cancelled = || if host.cancelled() { Err(Stop::Cancelled) } else { Ok(()) };
    cancelled()?;
    // Checked under the lock: another copy may have just finished.
    let wanted = install.wanted().map_err(|err| Stop::Failed(format!("Couldn't read the speech engine's uv.lock ({err}). Install Voisynk again.")))?;
    let environment = match needs(install.recorded().as_ref(), &wanted) {
        Needs::Nothing => return Ok(()),
        Needs::Setup { environment } => environment,
    };
    host.note(&format!("── Setting up {} ──", install.name));
    install.sweep_discarded();
    if environment {
        match install.platform.environment {
            Environment::UvLock => {
                host.progress(Step::Environment, 0, 0);
                let uv = install.uv.clone().map_err(Stop::Failed)?;
                // uv updates a working environment in place, but won't install over one without its Python (left
                // half-removed, or its Python deleted): that one starts over.
                if install.env().exists() && !install.interpreter().exists() {
                    install.discard_environment().map_err(|err| failed("remove the broken speech engine environment", err))?;
                }
                if !host.run(uv_sync(install, &uv))? {
                    return Err(Stop::Failed(PACKAGES_FAILED.into()));
                }
                cancelled()?;
            }
        }
    }
    let files = install.files();
    let missing: Vec<_> = install.platform.files.iter().filter(|file| !download::is_present(&files.join(&file.path), &file.sha256)).collect();
    let total: u64 = missing.iter().map(|file| file.size).sum();
    let mut done = 0;
    for file in missing {
        host.progress(Step::Files, done, total);
        download::fetch(file, &files.join(&file.path), &mut |bytes| host.progress(Step::Files, done + bytes, total), &|| host.cancelled())?;
        done += file.size;
    }
    cancelled()?;
    let record = serde_json::to_vec_pretty(&wanted).map_err(|err| failed("record the install", io::Error::other(err)))?;
    let temporary = install.home.join("installed.json.tmp");
    fs::write(&temporary, record).and_then(|_| fs::rename(&temporary, install.record_path())).map_err(|err| failed("record the install", err))?;
    host.note(&format!("── {} is set up ──", install.name));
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
        let wanted = Record { lock: "l".into(), files: "f".into() };
        assert_eq!(needs(None, &wanted), Needs::Setup { environment: true });
        assert_eq!(needs(Some(&wanted), &wanted), Needs::Nothing);
        let new_lock = Record { lock: "old".into(), files: "f".into() };
        assert_eq!(needs(Some(&new_lock), &wanted), Needs::Setup { environment: true });
        let new_files = Record { lock: "l".into(), files: "old".into() };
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
        let command = uv_sync(&install, Path::new("/bin/uv"));
        assert_eq!(command.get_program(), "/bin/uv");
        let args: Vec<_> = command.get_args().collect();
        let expected = ["sync", "--frozen", "--no-dev", "--compile-bytecode", "--python-preference", "only-managed", "--no-progress", "--color", "never"];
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
        assert_eq!(err, Stop::Failed(PACKAGES_FAILED.into()));
        assert!(!install.ever_installed());

        let cancelled = Fake { uv_succeeds: true, cancel: true.into(), ..Fake::default() };
        assert_eq!(set_up(&install, &cancelled), Err(Stop::Cancelled));
        assert!(!install.ever_installed());

        let mut no_uv = install.clone();
        no_uv.uv = Err("Install uv to set up the speech engine: https://docs.astral.sh/uv/".into());
        assert_eq!(set_up(&no_uv, &uv_works()), Err(Stop::Failed("Install uv to set up the speech engine: https://docs.astral.sh/uv/".into())));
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
        assert!(!install.env().exists(), "uv gets an empty place to install into"); // the fake uv makes nothing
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
        assert!(host.runs.lock().unwrap().is_empty() && host.progress.lock().unwrap().is_empty());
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
}
