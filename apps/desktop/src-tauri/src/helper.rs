//! Runs the macOS helper (adapters/macos: voisynk-mac) and reads its one line of JSON.

use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::placement::Rect;

/// What `voisynk-mac selection` returns.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Selection {
    pub text: String,
    pub bounds: Option<Rect>,
    pub app: String,
}

/// What `voisynk-mac capture-text` returns.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Capture {
    pub text: String,
}

/// What `voisynk-mac permissions` returns.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Permissions {
    pub accessibility: bool,
    pub screen_recording: bool,
}

/// Why a helper command didn't give a result.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum HelperError {
    /// A permission is missing (exit code 2): `code` is "accessibility" or "screen-recording".
    Permission { code: String, error: String },
    Failed { error: String },
}

#[derive(Deserialize)]
struct FailureJson {
    error: String,
    code: Option<String>,
}

/// The helper: its release build if there is one, else its debug build (`swift build` in adapters/macos).
pub fn helper_path(repo: &Path) -> Option<PathBuf> {
    ["release", "debug"]
        .iter()
        .map(|config| repo.join("adapters/macos/.build").join(config).join("voisynk-mac"))
        .find(|path| path.is_file())
}

/// Turn the helper's exit code and output into its result.
pub fn parse<T: for<'de> Deserialize<'de>>(code: Option<i32>, stdout: &str) -> Result<T, HelperError> {
    let line = stdout.trim();
    if code == Some(0) {
        return serde_json::from_str(line)
            .map_err(|err| HelperError::Failed { error: format!("The macOS helper gave an unexpected answer: {err}") });
    }
    match serde_json::from_str::<FailureJson>(line) {
        Ok(FailureJson { error, code: Some(permission) }) => Err(HelperError::Permission { code: permission, error }),
        Ok(FailureJson { error, code: None }) => Err(HelperError::Failed { error }),
        Err(_) => Err(HelperError::Failed { error: format!("The macOS helper failed: {line}") }),
    }
}

/// Run `voisynk-mac <args>` and return its result.
pub fn run<T: for<'de> Deserialize<'de>>(repo: &Path, args: &[&str]) -> Result<T, HelperError> {
    let Some(path) = helper_path(repo) else {
        return Err(HelperError::Failed {
            error: "The macOS helper isn't built. Run: cd adapters/macos && swift build".into(),
        });
    };
    let output = Command::new(path)
        .args(args)
        .output()
        .map_err(|err| HelperError::Failed { error: format!("Could not run the macOS helper: {err}") })?;
    parse(output.status.code(), &String::from_utf8_lossy(&output.stdout))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_selection_with_and_without_bounds() {
        let with: Selection = parse(
            Some(0),
            r#"{"app":"Safari","bounds":{"height":4,"width":3,"x":1,"y":2},"method":"accessibility","text":"Hi"}"#,
        )
        .unwrap();
        assert_eq!(with.bounds, Some(Rect { x: 1.0, y: 2.0, width: 3.0, height: 4.0 }));
        let without: Selection = parse(Some(0), r#"{"app":"Terminal","bounds":null,"method":"copy","text":""}"#).unwrap();
        assert_eq!((without.text.as_str(), without.bounds), ("", None));
    }

    #[test]
    fn tells_a_missing_permission_from_other_failures() {
        let missing = parse::<Selection>(Some(2), r#"{"code":"accessibility","error":"Needs Accessibility."}"#);
        assert_eq!(missing, Err(HelperError::Permission { code: "accessibility".into(), error: "Needs Accessibility.".into() }));
        let failed = parse::<Selection>(Some(1), r#"{"error":"boom"}"#);
        assert_eq!(failed, Err(HelperError::Failed { error: "boom".into() }));
        assert!(matches!(parse::<Selection>(Some(1), "Segmentation fault"), Err(HelperError::Failed { .. })));
    }

    #[test]
    fn reads_permissions() {
        let permissions: Permissions = parse(Some(0), r#"{"accessibility":true,"screenRecording":false}"#).unwrap();
        assert_eq!(permissions, Permissions { accessibility: true, screen_recording: false });
    }
}
