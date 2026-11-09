//! Where things are: the engine catalog and the engines' code, the macOS helper, uv, the data folder and the log.
//! Run from the repository (`tauri dev`), they come from the repository and the data folder and the log's folder are
//! "Voisynk Dev", so a development copy and an installed Voisynk never share an engine or its log. Packaged, they come
//! from inside Voisynk.app.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

#[derive(Clone, Debug)]
pub struct Paths {
    /// catalog.json and the engines' folders: adapters/speech, or Voisynk.app's Resources/engines.
    pub engines: PathBuf,
    /// The macOS helper (voisynk-mac), or why it's missing.
    pub helper: Result<PathBuf, String>,
    /// uv, which installs the engines' environments, or why it's missing.
    pub uv: Result<PathBuf, String>,
    /// Application Support/Voisynk (or "Voisynk Dev"): uv's Python and the installed engines.
    pub data: PathBuf,
    /// Caches/Voisynk/uv: uv's download cache, safe to delete.
    pub uv_cache: PathBuf,
    /// Logs/Voisynk/engine.log (or "Voisynk Dev"): setup's and the engine's output, and the app's notes.
    pub log: PathBuf,
}

impl Paths {
    /// Running from the repository at `repo`: the helper from its `swift build` (the newer of the release and debug
    /// builds, so one left from before isn't taken over a fresh one), uv from `path_var` (the PATH) or where uv's
    /// installers put it.
    pub fn development(repo: &Path, home: &Path, path_var: Option<&OsStr>) -> Paths {
        let helper = ["release", "debug"]
            .iter()
            .map(|config| repo.join("adapters/macos/.build").join(config).join("voisynk-mac"))
            .filter(|path| path.is_file())
            .max_by_key(|path| path.metadata().and_then(|metadata| metadata.modified()).ok())
            .ok_or_else(|| "The macOS helper isn't built. Run: cd adapters/macos && swift build -c release".to_string());
        let uv = find_uv(home, path_var)
            .ok_or_else(|| "Install uv to set up the speech engine: https://docs.astral.sh/uv/".to_string());
        Paths {
            engines: repo.join("adapters/speech"),
            helper,
            uv,
            data: data_dir(home, true),
            uv_cache: uv_cache(home),
            log: log_file(home, true),
        }
    }

    /// Running from Voisynk.app: the helper and uv beside the app's executable (Contents/MacOS), the engines in
    /// `resources` (Contents/Resources).
    pub fn packaged(executables: &Path, resources: &Path, home: &Path) -> Paths {
        // What's missing goes to the log (stderr); the windows say it plainly.
        let bundled = |name: &str| {
            let path = executables.join(name);
            if path.is_file() {
                return Ok(path);
            }
            eprintln!("Voisynk: Voisynk.app is missing {name}");
            Err("Part of Voisynk is missing. Install Voisynk again.".to_string())
        };
        Paths {
            engines: resources.join("engines"),
            helper: bundled("voisynk-mac"),
            uv: bundled("uv"),
            data: data_dir(home, false),
            uv_cache: uv_cache(home),
            log: log_file(home, false),
        }
    }

    pub fn catalog(&self) -> PathBuf {
        self.engines.join("catalog.json")
    }
}

/// The data folder: ~/Library/Application Support/Voisynk, or "Voisynk Dev" when running from the repository.
fn data_dir(home: &Path, development: bool) -> PathBuf {
    home.join("Library/Application Support").join(if development { "Voisynk Dev" } else { "Voisynk" })
}

/// The engine log: ~/Library/Logs/Voisynk/engine.log, or in "Voisynk Dev" when running from the repository.
fn log_file(home: &Path, development: bool) -> PathBuf {
    home.join("Library/Logs").join(if development { "Voisynk Dev" } else { "Voisynk" }).join("engine.log")
}

fn uv_cache(home: &Path) -> PathBuf {
    home.join("Library/Caches/Voisynk/uv")
}

/// uv on the PATH, or in the places its installers use (an app started from Finder gets a short PATH).
fn find_uv(home: &Path, path_var: Option<&OsStr>) -> Option<PathBuf> {
    let mut places: Vec<PathBuf> = path_var.map(|p| std::env::split_paths(p).filter(|dir| dir.is_absolute()).collect()).unwrap_or_default();
    places.extend([home.join(".local/bin"), home.join(".cargo/bin"), "/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    places.into_iter().map(|dir| dir.join("uv")).find(|path| path.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// A fresh temporary folder for one test.
    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("voisynk-paths-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn touch(path: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "").unwrap();
    }

    #[test]
    fn finds_everything_in_the_repository_when_developing() {
        let (repo, home) = (scratch("repo"), scratch("dev-home"));
        let paths = Paths::development(&repo, &home, None);
        assert_eq!(paths.engines, repo.join("adapters/speech"));
        assert_eq!(paths.catalog(), repo.join("adapters/speech/catalog.json"));
        assert_eq!(paths.data, home.join("Library/Application Support/Voisynk Dev"));
        assert_eq!(paths.uv_cache, home.join("Library/Caches/Voisynk/uv"));
        assert_eq!(paths.log, home.join("Library/Logs/Voisynk Dev/engine.log"));
        assert!(paths.helper.unwrap_err().contains("swift build -c release"));

        let (debug, release) =
            (repo.join("adapters/macos/.build/debug/voisynk-mac"), repo.join("adapters/macos/.build/release/voisynk-mac"));
        let built = |path: &Path, seconds: u64| {
            touch(path);
            let time = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(seconds);
            fs::File::options().write(true).open(path).unwrap().set_modified(time).unwrap();
        };
        built(&debug, 1_000);
        assert_eq!(Paths::development(&repo, &home, None).helper.unwrap(), debug);
        // The newer build: a release build left from before isn't taken over a fresh debug one.
        built(&release, 2_000);
        assert_eq!(Paths::development(&repo, &home, None).helper.unwrap(), release);
        built(&debug, 3_000);
        assert_eq!(Paths::development(&repo, &home, None).helper.unwrap(), debug);
        fs::remove_dir_all(repo).unwrap();
        fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn finds_uv_on_the_path_first_then_where_its_installers_put_it() {
        let (home, bin) = (scratch("uv-home"), scratch("uv-bin"));
        touch(&home.join(".local/bin/uv"));
        assert_eq!(find_uv(&home, None), Some(home.join(".local/bin/uv")));
        touch(&bin.join("uv"));
        assert_eq!(find_uv(&home, Some(bin.as_os_str())), Some(bin.join("uv")));
        // Empty and relative PATH entries are ignored, not searched in the current directory.
        assert_eq!(find_uv(&home, Some(std::ffi::OsString::from(":relative-dir").as_os_str())), Some(home.join(".local/bin/uv")));
        fs::remove_dir_all(home).unwrap();
        fs::remove_dir_all(bin).unwrap();
    }

    #[test]
    fn finds_everything_inside_the_app_when_packaged() {
        let (app, home) = (scratch("app"), scratch("app-home"));
        let (executables, resources) = (app.join("Contents/MacOS"), app.join("Contents/Resources"));
        let missing = Paths::packaged(&executables, &resources, &home);
        assert_eq!(missing.helper.unwrap_err(), "Part of Voisynk is missing. Install Voisynk again.");
        assert_eq!(missing.uv.unwrap_err(), "Part of Voisynk is missing. Install Voisynk again.");

        touch(&executables.join("voisynk-mac"));
        touch(&executables.join("uv"));
        let paths = Paths::packaged(&executables, &resources, &home);
        assert_eq!(paths.helper.as_ref().unwrap(), &executables.join("voisynk-mac"));
        assert_eq!(paths.uv.as_ref().unwrap(), &executables.join("uv"));
        assert_eq!(paths.catalog(), resources.join("engines/catalog.json"));
        assert_eq!(paths.data, home.join("Library/Application Support/Voisynk"));
        assert_eq!(paths.uv_cache, home.join("Library/Caches/Voisynk/uv"));
        assert_eq!(paths.log, home.join("Library/Logs/Voisynk/engine.log"));
        assert_eq!(paths.engines, resources.join("engines"));
        fs::remove_dir_all(app).unwrap();
        fs::remove_dir_all(home).unwrap();
    }
}
