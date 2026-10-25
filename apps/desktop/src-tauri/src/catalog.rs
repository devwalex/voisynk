//! The engine catalog (adapters/speech/catalog.json, bundled as Resources/engines/catalog.json): the speech engines
//! the app can install and run. For each platform an engine names how its Python environment is installed, the
//! files to download (pinned, with their sizes and sha256), and the arguments that run it.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Component, Path};

use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
pub struct Catalog {
    pub engines: Vec<EngineEntry>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct EngineEntry {
    pub id: String,
    pub name: String,
    /// The engine's folder beside catalog.json: its code, pyproject.toml and uv.lock.
    pub source: String,
    /// Keyed by `this_platform()`'s names, such as "macos-arm64".
    pub platforms: BTreeMap<String, Platform>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Platform {
    pub environment: Environment,
    pub files: Vec<FileEntry>,
    /// The engine's arguments after the Python interpreter; "{files}" stands for its files folder.
    pub run: Vec<String>,
}

/// How an engine's Python environment is installed.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(tag = "method", rename_all = "kebab-case")]
pub enum Environment {
    /// `uv sync --frozen` from the engine's uv.lock, with a Python that uv downloads.
    UvLock,
}

/// A file to download into the engine's files folder, at `path` (relative, inside the folder).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FileEntry {
    pub url: String,
    pub path: String,
    pub size: u64,
    pub sha256: String,
}

impl Catalog {
    /// The engine the app runs: the first one (the model picker, which chooses among them, comes later).
    pub fn default_engine(&self) -> Option<&EngineEntry> {
        self.engines.first()
    }
}

impl EngineEntry {
    pub fn platform(&self, key: &str) -> Option<&Platform> {
        self.platforms.get(key)
    }
}

/// This machine's name in the catalog: the OS and the processor, such as "macos-arm64" or "windows-x64".
pub fn this_platform() -> String {
    let arch = match std::env::consts::ARCH {
        "aarch64" => "arm64",
        "x86_64" => "x64",
        other => other,
    };
    format!("{}-{arch}", std::env::consts::OS)
}

/// Read and check the catalog at `path`.
pub fn load(path: &Path) -> Result<Catalog, String> {
    let text = fs::read_to_string(path).map_err(|err| format!("Couldn't read the engine catalog {}: {err}", path.display()))?;
    parse(&text)
}

/// Parse a catalog, refusing paths that would leave their folder and hashes that aren't sha256.
pub fn parse(text: &str) -> Result<Catalog, String> {
    let catalog: Catalog = serde_json::from_str(text).map_err(|err| format!("The engine catalog is malformed: {err}"))?;
    for engine in &catalog.engines {
        inside(&engine.source)?;
        for file in engine.platforms.values().flat_map(|platform| &platform.files) {
            inside(&file.path)?;
            if file.sha256.len() != 64 || !file.sha256.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
                return Err(format!("The engine catalog's sha256 for {} isn't 64 lowercase hex digits", file.path));
            }
        }
    }
    Ok(catalog)
}

/// `path` names something inside its folder: relative, not empty, and with no "..".
fn inside(path: &str) -> Result<(), String> {
    let ok = !path.is_empty() && Path::new(path).components().all(|part| matches!(part, Component::Normal(_)));
    if ok { Ok(()) } else { Err(format!("The engine catalog's path {path:?} leaves its folder")) }
}

/// The engine's arguments from the catalog's `run`, with "{files}" replaced by `files_dir`.
pub fn run_args(run: &[String], files_dir: &Path) -> Vec<String> {
    let files = files_dir.to_string_lossy();
    run.iter().map(|arg| arg.replace("{files}", &files)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const CATALOG: &str = include_str!("../../../../adapters/speech/catalog.json");
    const VOICES: &str = include_str!("../../../../adapters/speech/kokoro/voices.txt");

    fn with_file_path(path: &str) -> String {
        format!(
            r#"{{"engines":[{{"id":"x","name":"X","source":"x","platforms":{{"macos-arm64":{{"environment":{{"method":"uv-lock"}},
            "files":[{{"url":"https://example.com/f","path":{path:?},"size":1,"sha256":"{}"}}],"run":["server.py"]}}}}}}]}}"#,
            "a".repeat(64)
        )
    }

    #[test]
    fn reads_the_real_catalog() {
        let catalog = parse(CATALOG).unwrap();
        let kokoro = catalog.default_engine().unwrap();
        assert_eq!((kokoro.id.as_str(), kokoro.source.as_str()), ("kokoro", "kokoro"));
        let mac = kokoro.platform("macos-arm64").unwrap();
        assert_eq!(mac.environment, Environment::UvLock);
        assert_eq!(mac.run, ["server.py", "--models-dir", "{files}"]);
        let paths: Vec<&str> = mac.files.iter().map(|file| file.path.as_str()).collect();
        assert!(paths.contains(&"config.json") && paths.contains(&"kokoro-v1_0.pth"));
        // Every voice the engine offers is downloaded, so none is fetched on first use.
        for voice in VOICES.lines().filter_map(|line| line.split('#').next()).map(str::trim).filter(|v| !v.is_empty()) {
            assert!(paths.contains(&format!("voices/{voice}.pt").as_str()), "{voice} has no file in the catalog");
        }
        // All from one pinned revision of the model's repository.
        let revision = "/resolve/f3ff3571791e39611d31c381e3a41a3af07b4987/";
        assert!(mac.files.iter().all(|file| file.url.contains(revision) && file.url.ends_with(&file.path)));
    }

    #[test]
    fn names_this_platform() {
        #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
        assert_eq!(this_platform(), "macos-arm64");
        assert!(this_platform().contains('-'));
    }

    #[test]
    fn refuses_paths_that_leave_their_folder() {
        for bad in ["../evil", "/etc/passwd", "voices/../../x", "", "./x"] {
            let err = parse(&with_file_path(bad)).unwrap_err();
            assert!(err.contains("leaves its folder"), "{bad}: {err}");
        }
        assert!(parse(&with_file_path("voices/af_heart.pt")).is_ok());
    }

    #[test]
    fn refuses_a_hash_that_is_not_sha256() {
        let short = with_file_path("f").replace(&"a".repeat(64), "abc");
        assert!(parse(&short).unwrap_err().contains("sha256"));
        let upper = with_file_path("f").replace(&"a".repeat(64), &"A".repeat(64));
        assert!(parse(&upper).unwrap_err().contains("sha256"));
    }

    #[test]
    fn refuses_a_malformed_catalog_or_an_unknown_install_method() {
        assert!(parse("{").unwrap_err().contains("malformed"));
        assert!(parse(&with_file_path("f").replace("uv-lock", "pip")).unwrap_err().contains("malformed"));
    }

    #[test]
    fn puts_the_files_folder_into_the_run_arguments() {
        let run = vec!["server.py".to_string(), "--models-dir".to_string(), "{files}".to_string()];
        assert_eq!(run_args(&run, Path::new("/data/engines/kokoro/files")), ["server.py", "--models-dir", "/data/engines/kokoro/files"]);
    }
}
