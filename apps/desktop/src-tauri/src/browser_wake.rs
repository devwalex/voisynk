//! Starts `voisynk-mac wake-browsers` at launch and logs what it woke (spec §10a). Its stdin is kept open in the
//! child, so it runs until Voisynk quits.

use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{ChildStdin, Command, Stdio};
use std::thread;

/// The log line for one of the helper's lines, or None for a line it doesn't know.
pub fn wake_note(line: &str) -> Option<String> {
    #[derive(serde::Deserialize)]
    struct Woke {
        woke: String,
        seconds: f64,
    }
    let woke: Woke = serde_json::from_str(line).ok()?;
    Some(format!("Asked {} early for its Accessibility tree ({:.2} s)", woke.woke, woke.seconds))
}

/// Start the helper at `helper` with `wake-browsers`. `on_note` gets the log line for each browser it wakes, and one
/// when the helper stops, on another thread (which also reaps it). Keep the returned input: it stays open while kept,
/// and closes when Voisynk quits, which ends the helper.
pub fn start(helper: &Path, on_note: impl Fn(String) + Send + 'static) -> Result<ChildStdin, String> {
    let mut child = Command::new(helper)
        .arg("wake-browsers")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|err| format!("Could not run the macOS helper to wake browsers: {err}"))?;
    let Some(output) = child.stdout.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return Err("The macOS helper has no output".into());
    };
    let Some(input) = child.stdin.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return Err("The macOS helper has no input".into());
    };
    thread::spawn(move || {
        for line in BufReader::new(output).lines().map_while(Result::ok) {
            if let Some(note) = wake_note(&line) {
                on_note(note);
            }
        }
        let _ = child.wait();
        on_note("The browser wake helper stopped".into());
    });
    Ok(input)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notes_each_browser_woken() {
        assert_eq!(
            wake_note(r#"{"woke":"com.google.Chrome","seconds":0.03}"#).as_deref(),
            Some("Asked com.google.Chrome early for its Accessibility tree (0.03 s)")
        );
        assert_eq!(wake_note("not json"), None);
    }

    #[test]
    fn notes_when_the_helper_stops() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("voisynk-wake-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("helper.sh");
        std::fs::write(&script, "#!/bin/sh\necho '{\"woke\":\"com.x\",\"seconds\":0.01}'\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        let _input = start(&script, move |note| {
            let _ = tx.send(note);
        })
        .unwrap();
        let wait = std::time::Duration::from_secs(5);
        assert_eq!(rx.recv_timeout(wait).unwrap(), "Asked com.x early for its Accessibility tree (0.01 s)");
        assert_eq!(rx.recv_timeout(wait).unwrap(), "The browser wake helper stopped");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
