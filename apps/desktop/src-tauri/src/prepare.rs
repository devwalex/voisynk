//! Preparing an update's speech engines before the update replaces the app (updates::install): the new version's
//! catalog and engine code are read from the downloaded Voisynk.app.tar.gz, and setup::prepare installs what changed
//! beside the engine in use, so the new version starts without the internet.

use std::collections::{BTreeMap, VecDeque};
use std::fs;
use std::io::{self, BufRead, BufReader, Read};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use crate::catalog;
use crate::download::Stop;
use crate::engine;
use crate::paths::Paths;
use crate::setup::{self, Host, Install, Step};

/// Where the engines are in the app: Voisynk.app/Contents/Resources/engines.
const ENGINES: &str = "Contents/Resources/engines/";

/// How many of uv's last lines a failure's message looks at.
const LAST_LINES: usize = 12;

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

/// Write the files of `engines` under `source/` (one engine's folder) into `dest`, which is emptied first.
pub fn unpack(engines: &BTreeMap<PathBuf, Vec<u8>>, source: &str, dest: &Path) -> io::Result<()> {
    let _ = fs::remove_dir_all(dest);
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

/// Prepare each engine in the update at `archive` (setup::prepare: only those set up here, and only what changed).
/// Each engine's code is unpacked into a folder of its own in the system's temporary folder, for uv to read, and
/// removed afterwards.
pub fn prepare_update(archive: &[u8], paths: &Paths, host: &dyn Host) -> Result<(), Stop> {
    let engines = read_archive(archive).map_err(Stop::Failed)?;
    let catalog = engines.get(Path::new("catalog.json")).ok_or_else(|| Stop::Failed("The update is incomplete: it has no speech engine catalog.".into()))?;
    let catalog = catalog::parse(&String::from_utf8_lossy(catalog)).map_err(|err| Stop::Failed(format!("The update is incomplete: {err}")))?;
    for engine in &catalog.engines {
        let Some(platform) = engine.platform(&catalog::this_platform()) else { continue };
        let source = std::env::temp_dir().join(format!("voisynk-update-{}-{}", engine.id, std::process::id()));
        let next = Install { source: source.clone(), ..Install::new(paths, engine, platform) };
        let prepared = unpack(&engines, &engine.source, &source)
            .map_err(|err| Stop::Failed(format!("Couldn't unpack the update's speech engine: {err}")))
            .and_then(|()| setup::prepare(&next, host));
        let _ = fs::remove_dir_all(&source);
        prepared?;
    }
    Ok(())
}

/// Setup's view of preparing an update: uv's output goes to the engine log (its last lines are kept for a failure's
/// message), any progress means there's work to show, and a quit cancels.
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

    /// What Settings says for `stop` (in setup's words: see engine::setup_failure), or None when it was cancelled.
    pub fn failure(&self, stop: Stop) -> Option<String> {
        match stop {
            Stop::Cancelled => None,
            Stop::Failed(error) | Stop::Offline(error) => Some(engine::setup_failure(error, &self.last_lines.lock().unwrap())),
        }
    }
}

impl Host for Preparing<'_> {
    /// Run uv to its end, in its own process group so a cancel stops all of it.
    fn run(&self, mut command: Command) -> Result<bool, Stop> {
        command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut command, 0);
        let mut child = command.spawn().map_err(|err| Stop::Failed(format!("Couldn't run uv: {err}")))?;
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
                        engine::terminate(child);
                        return Err(Stop::Cancelled);
                    }
                    Ok(None) => thread::sleep(Duration::from_millis(200)),
                    Err(err) => {
                        engine::terminate(child);
                        return Err(Stop::Failed(format!("Lost track of uv: {err}")));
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

#[cfg(test)]
mod tests {
    use super::*;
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

    #[test]
    fn an_update_without_a_catalog_is_incomplete() {
        let paths = Paths {
            engines: PathBuf::from("/nowhere"),
            helper: Err(String::new()),
            uv: Err(String::new()),
            data: std::env::temp_dir().join("voisynk-prepare-test-unused"),
            uv_cache: PathBuf::from("/nowhere"),
            log: PathBuf::from("/nowhere"),
        };
        let (note, cancelled, working) = (|_: &str| {}, || false, || {});
        let host = Preparing::new(&note, &cancelled, &working);
        let update = archive(&[("Voisynk.app/Contents/Info.plist", b"plist")]);
        assert_eq!(prepare_update(&update, &paths, &host), Err(Stop::Failed("The update is incomplete: it has no speech engine catalog.".into())));
    }

    #[test]
    fn runs_uv_with_its_output_in_the_log_and_its_last_lines_kept() {
        let notes = Mutex::new(Vec::new());
        let note = |line: &str| notes.lock().unwrap().push(line.to_string());
        let (cancelled, working) = (|| false, || {});
        let host = Preparing::new(&note, &cancelled, &working);
        let mut command = Command::new("/bin/sh");
        command.args(["-c", "echo 'Resolved 80 packages'; echo '  Caused by: dns error' >&2; exit 2"]);
        assert_eq!(host.run(command), Ok(false));
        assert_eq!(notes.lock().unwrap().len(), 2);
        assert_eq!(
            host.failure(Stop::Failed(setup::PACKAGES_FAILED.into())),
            Some("Couldn't download the speech engine's Python or packages: check your internet connection.".into())
        );
        assert_eq!(host.failure(Stop::Offline("Couldn't reach huggingface.co: check your internet connection.".into())), Some("Couldn't reach huggingface.co: check your internet connection.".into()));
        assert_eq!(host.failure(Stop::Cancelled), None);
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
        let mut command = Command::new("/bin/sleep");
        command.arg("30");
        assert_eq!(host.run(command), Err(Stop::Cancelled));
        assert!(started.elapsed() < Duration::from_secs(5));
    }
}
