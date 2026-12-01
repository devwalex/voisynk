//! Preparing an update's speech engines before the update replaces the app (updates::install): the new version's
//! catalog and engine code are read from the downloaded Voisynk.app.tar.gz, and setup::prepare installs what changed
//! beside the engine in use, so the new version starts without the internet. Preparing is a head start: only the
//! internet out of reach stops the update (installed anyway, the new version would start without speech); any other
//! problem, such as a catalog this version can't read, is left to the new version's own setup when it starts.

use std::collections::{BTreeMap, VecDeque};
use std::fs;
use std::io::{self, BufRead, BufReader, Read};
use std::path::{Component, Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use crate::catalog;
use crate::download::{Failure, Stop};
use crate::engine::{self, LAST_LINES};
use crate::paths::Paths;
use crate::setup::{self, Host, Install, Step};

/// Where the engines are in the app: Voisynk.app/Contents/Resources/engines.
const ENGINES: &str = "Contents/Resources/engines/";

/// The engines' files in the update's archive (catalog.json and each engine's folder), by their path in engines/.
pub fn read_archive(archive: &[u8]) -> Result<BTreeMap<PathBuf, Vec<u8>>, String> {
    let unreadable = |err: io::Error| format!("The update couldn't be read: {err}");
    let mut engines = BTreeMap::new();
    let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(archive));
    for entry in tar.entries().map_err(unreadable)? {
        let mut entry = entry.map_err(unreadable)?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let path = entry.path().map_err(unreadable)?.to_string_lossy().into_owned();
        let Some((_, inside)) = path.split_once(ENGINES) else { continue };
        let inside = PathBuf::from(inside);
        if !inside.components().all(|part| matches!(part, Component::Normal(_))) {
            continue;
        }
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).map_err(unreadable)?;
        engines.insert(inside, bytes);
    }
    Ok(engines)
}

/// Write the files of `engines` under `source/` (one engine's folder) into `dest`, which is emptied first (or it's an
/// error: uv would read files the update doesn't have).
pub fn unpack(engines: &BTreeMap<PathBuf, Vec<u8>>, source: &str, dest: &Path) -> io::Result<()> {
    match fs::remove_dir_all(dest) {
        Err(err) if err.kind() != io::ErrorKind::NotFound => return Err(err),
        _ => {}
    }
    fs::create_dir_all(dest)?;
    for (path, bytes) in engines {
        if let Ok(inside) = path.strip_prefix(source) {
            let file = dest.join(inside);
            fs::create_dir_all(file.parent().unwrap_or(dest))?;
            fs::write(file, bytes)?;
        }
    }
    Ok(())
}

/// Prepare each engine in the update at `archive` that was set up here (setup::prepare: only what changed), its code
/// unpacked for uv to read into the engine's update/ folder.
pub fn prepare_update(archive: &[u8], paths: &Paths, host: &dyn Host) -> Result<(), Stop> {
    // For the log only (Stopped::Other): the update installs anyway.
    let incomplete = |detail: String| Stop::Failed(Failure::new(setup::SETUP_FAILED, detail));
    let engines = read_archive(archive).map_err(incomplete)?;
    let catalog = engines.get(Path::new("catalog.json")).ok_or_else(|| incomplete("The update is incomplete: it has no speech engine catalog.".into()))?;
    let catalog = catalog::parse(&String::from_utf8_lossy(catalog)).map_err(|err| incomplete(format!("The update is incomplete: {err}")))?;
    for engine in &catalog.engines {
        let Some(platform) = engine.platform(&catalog::this_platform()) else { continue };
        let mut next = Install::new(paths, engine, platform);
        if !next.ever_installed() {
            continue; // the new version sets it up (and nothing is made in its folder meanwhile)
        }
        next.source = next.update_source();
        setup::prepare(&next, host, || unpack(&engines, &engine.source, &next.source))?;
    }
    Ok(())
}

/// What a preparation that stopped means for the update.
#[derive(Debug, PartialEq)]
pub enum Stopped {
    /// The app is quitting.
    Quitting,
    /// The internet was out of reach: the update waits (Settings shows the failure's plain words, the log its
    /// details), as installing it would leave the new version without speech until the Mac is online.
    Offline(Failure),
    /// Anything else (a message for the log): the update installs, and the new version sets its engine up itself.
    Other(String),
}

/// Setup's view of preparing an update: uv's output goes to the engine log (its last lines are kept, to tell whether a
/// failure was the internet out of reach), any progress means there's work to show, and a quit cancels.
pub struct Preparing<'a> {
    note: &'a (dyn Fn(&str) + Sync),
    cancelled: &'a (dyn Fn() -> bool + Sync),
    working: &'a (dyn Fn() + Sync),
    last_lines: Mutex<VecDeque<String>>,
}

impl<'a> Preparing<'a> {
    pub fn new(note: &'a (dyn Fn(&str) + Sync), cancelled: &'a (dyn Fn() -> bool + Sync), working: &'a (dyn Fn() + Sync)) -> Self {
        Self { note, cancelled, working, last_lines: Mutex::new(VecDeque::new()) }
    }

    fn keep(&self, line: &str) {
        (self.note)(line);
        let mut last_lines = self.last_lines.lock().unwrap();
        last_lines.push_back(line.to_string());
        if last_lines.len() > LAST_LINES {
            last_lines.pop_front();
        }
    }

    /// What stopping with `stop` means for the update, as setup reads it (see engine::setup_failure).
    pub fn stopped(&self, stop: Stop) -> Stopped {
        match engine::setup_failure(stop, &self.last_lines.lock().unwrap()) {
            Stop::Cancelled => Stopped::Quitting,
            Stop::Offline(failure) => Stopped::Offline(failure),
            Stop::Failed(failure) => Stopped::Other(failure.detail),
        }
    }
}

impl Host for Preparing<'_> {
    /// Run uv to its end, in its own process group so a cancel stops all of it. A cancel means the app is quitting:
    /// uv is killed at once (the environment it leaves isn't marked ready, and the next preparation finishes it), as
    /// the app waits for it only briefly.
    fn run(&self, mut command: Command) -> Result<bool, Stop> {
        command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut command, 0);
        let mut child = command.spawn().map_err(|err| Stop::Failed(Failure::new(setup::SETUP_FAILED, format!("Couldn't run uv: {err}"))))?;
        let outputs: [Option<Box<dyn Read + Send>>; 2] =
            [child.stdout.take().map(|out| Box::new(out) as Box<dyn Read + Send>), child.stderr.take().map(|err| Box::new(err) as Box<dyn Read + Send>)];
        thread::scope(|scope| {
            for output in outputs.into_iter().flatten() {
                scope.spawn(move || {
                    for line in BufReader::new(output).lines().map_while(Result::ok) {
                        self.keep(&line);
                    }
                });
            }
            loop {
                match child.try_wait() {
                    Ok(Some(status)) => return Ok(status.success()),
                    Ok(None) if (self.cancelled)() => {
                        kill(child);
                        return Err(Stop::Cancelled);
                    }
                    Ok(None) => thread::sleep(Duration::from_millis(200)),
                    Err(err) => {
                        engine::terminate(child);
                        return Err(Stop::Failed(Failure::new(setup::SETUP_FAILED, format!("Lost track of uv: {err}"))));
                    }
                }
            }
        })
    }

    fn progress(&self, _step: Step, _done: u64, _total: u64) {
        (self.working)();
    }

    fn cancelled(&self) -> bool {
        (self.cancelled)()
    }

    fn note(&self, line: &str) {
        (self.note)(line);
    }
}

/// Kill a process group at once, and reap its leader (while unreaped, the group's number can't be anyone else's).
fn kill(mut child: Child) {
    let group = format!("-{}", child.id());
    let _ = Command::new("kill").args(["-KILL", "--", &group]).stdout(Stdio::null()).stderr(Stdio::null()).status();
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::download;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    /// A Voisynk.app.tar.gz holding `files` (path in the archive, contents).
    fn archive(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut tar = tar::Builder::new(flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast()));
        for (path, bytes) in files {
            let mut header = tar::Header::new_gnu();
            header.set_size(bytes.len() as u64);
            header.set_mode(0o644);
            header.set_cksum();
            tar.append_data(&mut header, path, *bytes).unwrap();
        }
        tar.into_inner().unwrap().finish().unwrap()
    }

    #[test]
    fn reads_the_engines_from_the_update() {
        let update = archive(&[
            ("Voisynk.app/Contents/Info.plist", b"plist"),
            ("Voisynk.app/Contents/Resources/engines/catalog.json", b"{}"),
            ("Voisynk.app/Contents/Resources/engines/kokoro/uv.lock", b"version = 2\n"),
            ("Voisynk.app/Contents/Resources/engines/kokoro/.python-version", b"3.12\n"),
            ("Voisynk.app/Contents/MacOS/uv", b"uv"),
        ]);
        let engines = read_archive(&update).unwrap();
        let paths: Vec<_> = engines.keys().map(|path| path.to_string_lossy().into_owned()).collect();
        assert_eq!(paths, ["catalog.json", "kokoro/.python-version", "kokoro/uv.lock"]);
        assert_eq!(engines[Path::new("kokoro/uv.lock")], b"version = 2\n");
        assert!(read_archive(b"not an archive").unwrap_err().starts_with("The update couldn't be read: "));
    }

    #[test]
    fn unpacking_fails_when_what_was_there_can_not_be_removed() {
        let dest = std::env::temp_dir().join(format!("voisynk-unpack-stuck-{}", std::process::id()));
        fs::create_dir_all(dest.join("stuck")).unwrap();
        fs::write(dest.join("stuck/.python-version"), "3.11").unwrap();
        fs::set_permissions(dest.join("stuck"), std::os::unix::fs::PermissionsExt::from_mode(0o555)).unwrap();
        assert!(unpack(&BTreeMap::new(), "kokoro", &dest).is_err(), "uv would read the old files");
        fs::set_permissions(dest.join("stuck"), std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn unpacks_one_engines_folder() {
        let dest = std::env::temp_dir().join(format!("voisynk-unpack-test-{}", std::process::id()));
        fs::create_dir_all(dest.join("stale")).unwrap();
        let engines: BTreeMap<PathBuf, Vec<u8>> = [("catalog.json", "{}"), ("kokoro/uv.lock", "v2"), ("kokoro/sub/x.py", "x"), ("other/uv.lock", "o")]
            .into_iter()
            .map(|(path, text)| (PathBuf::from(path), text.as_bytes().to_vec()))
            .collect();
        unpack(&engines, "kokoro", &dest).unwrap();
        assert_eq!(fs::read_to_string(dest.join("uv.lock")).unwrap(), "v2");
        assert_eq!(fs::read_to_string(dest.join("sub/x.py")).unwrap(), "x");
        assert!(!dest.join("stale").exists() && !dest.join("catalog.json").exists());
        fs::remove_dir_all(dest).unwrap();
    }

    /// Paths with the data folder at `data`, and `uv` as uv.
    fn paths(data: &Path, uv: &str) -> Paths {
        Paths {
            engines: PathBuf::from("/nowhere"),
            helper: Err(String::new()),
            uv: Ok(PathBuf::from(uv)),
            data: data.to_path_buf(),
            uv_cache: PathBuf::from("/nowhere"),
            log: PathBuf::from("/nowhere"),
        }
    }

    #[test]
    fn an_update_without_a_catalog_is_incomplete() {
        let (note, cancelled, working) = (|_: &str| {}, || false, || {});
        let host = Preparing::new(&note, &cancelled, &working);
        let update = archive(&[("Voisynk.app/Contents/Info.plist", b"plist")]);
        let data = std::env::temp_dir().join("voisynk-prepare-test-unused");
        let incomplete = Failure::new(setup::SETUP_FAILED, "The update is incomplete: it has no speech engine catalog.");
        assert_eq!(prepare_update(&update, &paths(&data, "/nowhere"), &host), Err(Stop::Failed(incomplete)));
    }

    #[test]
    fn prepares_an_engine_set_up_here_from_the_update() {
        let data = std::env::temp_dir().join(format!("voisynk-prepare-update-{}", std::process::id()));
        let _ = fs::remove_dir_all(&data);
        let home = data.join("engines/kokoro");
        fs::create_dir_all(&home).unwrap();
        fs::write(home.join("installed.json"), r#"{ "lock": "old", "files": "old" }"#).unwrap();
        let catalog = format!(
            r#"{{ "engines": [
                {{ "id": "kokoro", "name": "Kokoro", "source": "kokoro", "platforms": {{ "{}": {{ "environment": {{ "method": "uv-lock" }}, "files": [], "run": ["server.py"] }} }} }},
                {{ "id": "other", "name": "Other", "source": "other", "platforms": {{ "{}": {{ "environment": {{ "method": "uv-lock" }}, "files": [], "run": ["server.py"] }} }} }}
            ] }}"#,
            catalog::this_platform(),
            catalog::this_platform()
        );
        let update = archive(&[
            ("Voisynk.app/Contents/Resources/engines/catalog.json", catalog.as_bytes()),
            ("Voisynk.app/Contents/Resources/engines/kokoro/uv.lock", b"version = 2\n"),
            ("Voisynk.app/Contents/Resources/engines/other/uv.lock", b"version = 1\n"),
        ]);
        let (note, cancelled, working) = (|_: &str| {}, || false, || {});
        let host = Preparing::new(&note, &cancelled, &working);
        // A helper that runs what it's given (`run-disclaimed <program> …`), and a uv that succeeds and installs nothing.
        let helper = data.join("helper.sh");
        fs::write(&helper, "#!/bin/sh\nshift\nexec \"$@\"\n").unwrap();
        fs::set_permissions(&helper, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        let paths = Paths { helper: Ok(helper), ..paths(&data, "/usr/bin/true") };
        prepare_update(&update, &paths, &host).unwrap();
        let envs: Vec<_> = fs::read_dir(home.join("envs")).unwrap().map(|entry| entry.unwrap().path()).collect();
        assert_eq!(envs.len(), 1);
        assert!(envs[0].join(".voisynk-ready").is_file());
        assert_eq!(fs::read_to_string(home.join("update/uv.lock")).unwrap(), "version = 2\n", "unpacked in the engine's folder, for setup to remove");
        assert!(!data.join("engines/other").exists(), "an engine never set up here is left to the new version");
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn skips_archive_entries_that_would_leave_the_engines_folder() {
        let mut tar = tar::Builder::new(flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast()));
        for name in ["Voisynk.app/Contents/Resources/engines/../../MacOS/evil", "Voisynk.app/Contents/Resources/engines/kokoro/uv.lock"] {
            let mut header = tar::Header::new_gnu();
            header.as_gnu_mut().unwrap().name[..name.len()].copy_from_slice(name.as_bytes()); // as written, unchecked
            header.set_size(1);
            header.set_mode(0o644);
            header.set_entry_type(tar::EntryType::Regular);
            header.set_cksum();
            tar.append(&header, &b"x"[..]).unwrap();
        }
        let engines = read_archive(&tar.into_inner().unwrap().finish().unwrap()).unwrap();
        assert_eq!(engines.keys().collect::<Vec<_>>(), [Path::new("kokoro/uv.lock")]);
    }

    #[test]
    fn only_the_internet_out_of_reach_stops_an_update() {
        let (note, cancelled, working) = (|_: &str| {}, || false, || {});
        let host = Preparing::new(&note, &cancelled, &working);
        assert_eq!(host.stopped(Stop::Cancelled), Stopped::Quitting);
        let offline = || Failure::new(download::VOICE_OFFLINE, "Couldn't reach huggingface.co for config.json (curl exit 7: Failed to connect)");
        assert_eq!(host.stopped(Stop::Offline(offline())), Stopped::Offline(offline()));
        assert_eq!(
            host.stopped(Stop::Failed(Failure::new(setup::SETUP_FAILED, "The update is incomplete: The engine catalog is malformed: unknown variant `conda`"))),
            Stopped::Other("The update is incomplete: The engine catalog is malformed: unknown variant `conda`".into())
        );
        assert_eq!(host.stopped(setup::packages_failed()), Stopped::Other(setup::PACKAGES_FAILED.into()), "uv failed, not for the internet");
    }

    #[test]
    fn a_download_that_timed_out_is_the_internet_out_of_reach() {
        let (note, cancelled, working) = (|_: &str| {}, || false, || {});
        let host = Preparing::new(&note, &cancelled, &working);
        let mut command = Command::new("/bin/sh");
        command.args(["-c", "echo '  × Failed to download `torch==2.8.0`' >&2; echo '  ├─▶ Failed to write to the distribution cache' >&2; echo '  ╰─▶ Failed to download distribution due to network timeout. Try increasing' >&2; echo '      UV_HTTP_TIMEOUT (current value: 30s).' >&2; exit 2"]);
        assert_eq!(host.run(command), Ok(false));
        assert!(matches!(host.stopped(setup::packages_failed()), Stopped::Offline(_)));
    }

    #[test]
    fn runs_uv_with_its_output_in_the_log_and_its_last_lines_kept() {
        let notes = Mutex::new(Vec::new());
        let note = |line: &str| notes.lock().unwrap().push(line.to_string());
        let (cancelled, working) = (|| false, || {});
        let host = Preparing::new(&note, &cancelled, &working);
        let mut command = Command::new("/bin/sh");
        // A pause between the two: stdout and stderr are read by two threads, so lines printed at once can arrive in
        // either order.
        command.args(["-c", "echo 'Resolved 80 packages'; sleep 0.2; echo '  ╰─▶ dns error: failed to lookup address information' >&2; exit 2"]);
        assert_eq!(host.run(command), Ok(false));
        assert_eq!(notes.lock().unwrap().len(), 2);
        // Settings says it plainly; the log line (updates::prepare_engines) keeps what uv said.
        assert_eq!(
            host.stopped(setup::packages_failed()),
            Stopped::Offline(Failure::new(
                "Couldn't download the speech engine. Check your internet connection.",
                "uv couldn't install the speech engine's packages: Resolved 80 packages ╰─▶ dns error: failed to lookup address information"
            ))
        );
    }

    #[test]
    fn a_quit_stops_uv() {
        let quitting = AtomicBool::new(false);
        let worked = AtomicUsize::new(0);
        let (note, cancelled, working) = (|_: &str| {}, || quitting.load(Ordering::SeqCst), || {
            worked.fetch_add(1, Ordering::SeqCst);
        });
        let host = Preparing::new(&note, &cancelled, &working);
        host.progress(Step::Environment, 0, 0);
        assert_eq!(worked.load(Ordering::SeqCst), 1);
        quitting.store(true, Ordering::SeqCst);
        let started = std::time::Instant::now();
        let mut command = Command::new("/bin/sh");
        command.args(["-c", "trap '' TERM; sleep 30"]); // a uv slow to stop
        assert_eq!(host.run(command), Err(Stop::Cancelled));
        assert!(started.elapsed() < Duration::from_secs(2), "stopped at once, so it can't outlive the app");
    }
}
