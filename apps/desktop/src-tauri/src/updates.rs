//! Updates: checking the release feed (the updater plugin, with the feed's address and our update key in
//! tauri.conf.json), what Settings and the menu show, installing, and restarting once no window is reading aloud.

use std::collections::BTreeSet;
use std::path::Path;
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

/// How often the app looks for a new version while "Check for updates automatically" is on.
pub const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);
/// The first check waits this long after launch, so it doesn't compete with the engine starting.
const FIRST_CHECK_AFTER: Duration = Duration::from_secs(30);

/// What Settings shows about updates ("update-state" events).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum UpdateState {
    /// Not checked yet.
    Unknown,
    Checking,
    UpToDate,
    Available { version: String, notes: String },
    /// `percent` once the download's size is known.
    Downloading { version: String, percent: Option<u8> },
    /// Installed: Voisynk restarts when no window is reading aloud.
    WaitingForReading { version: String },
    /// `version`: the update being installed when it failed (Retry installs it again); None for a failed check.
    Failed { error: String, version: Option<String> },
}

impl UpdateState {
    /// The menu's update item, or None when it isn't shown.
    pub fn menu_label(&self) -> Option<String> {
        match self {
            UpdateState::Available { version, .. }
            | UpdateState::Downloading { version, .. }
            | UpdateState::Failed { version: Some(version), .. } => Some(format!("Update to {version}…")),
            _ => None,
        }
    }

    /// Whether a check or an install is under way, or done and waiting: another check waits for it to end.
    fn busy(&self) -> bool {
        matches!(self, UpdateState::Checking | UpdateState::Downloading { .. } | UpdateState::WaitingForReading { .. })
    }
}

/// How much of a download is done, once its size is known.
pub fn percent(done: u64, total: Option<u64>) -> Option<u8> {
    let total = total.filter(|total| *total > 0)?;
    Some((done.min(total) * 100 / total) as u8)
}

/// Whether the app at `bundle` can be replaced: not on the disk image, nor the read-only copy macOS runs an app from
/// when it's opened where it was downloaded ("App Translocation").
pub fn replaceable(bundle: &Path) -> bool {
    let path = bundle.to_string_lossy();
    !path.starts_with("/Volumes/") && !path.contains("/AppTranslocation/")
}

/// What Settings says for an updater error.
pub fn failure(err: &tauri_plugin_updater::Error) -> String {
    use tauri_plugin_updater::Error;
    match err {
        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) | Error::SignedVersionMismatch { .. } | Error::MissingSignedVersion => {
            "The update couldn't be verified.".into()
        }
        Error::Reqwest(_) | Error::Network(_) => format!("Couldn't reach GitHub: {err}"),
        _ => err.to_string(),
    }
}

/// The windows reading aloud, as they report it (set_playing).
#[derive(Default)]
pub struct Playing(BTreeSet<String>);

impl Playing {
    /// Record that `window` started or stopped playing; whether no window plays now.
    pub fn report(&mut self, window: &str, playing: bool) -> bool {
        if playing {
            self.0.insert(window.to_string());
        } else {
            self.0.remove(window);
        }
        self.0.is_empty()
    }

    pub fn silent(&self) -> bool {
        self.0.is_empty()
    }
}

/// The update state, the update found, and the windows playing.
pub struct Updates {
    state: Mutex<UpdateState>,
    found: Mutex<Option<Update>>,
    playing: Mutex<Playing>,
}

impl Default for Updates {
    fn default() -> Self {
        Self { state: Mutex::new(UpdateState::Unknown), found: Mutex::new(None), playing: Mutex::new(Playing::default()) }
    }
}

impl Updates {
    pub fn state(&self) -> UpdateState {
        self.state.lock().unwrap().clone()
    }
}

fn set(app: &AppHandle, next: UpdateState) {
    *app.state::<Updates>().state.lock().unwrap() = next.clone();
    let _ = app.emit("update-state", next);
}

/// Look for a new version. `by_hand` ("Check now"): a failure is shown; a timed check's is only logged, and what
/// Settings showed before stays.
pub async fn check(app: &AppHandle, by_hand: bool) {
    let updates = app.state::<Updates>();
    let before = {
        let mut state = updates.state.lock().unwrap();
        if state.busy() {
            return;
        }
        std::mem::replace(&mut *state, UpdateState::Checking)
    };
    let _ = app.emit("update-state", UpdateState::Checking);
    let result = match app.updater() {
        Ok(updater) => updater.check().await,
        Err(err) => Err(err),
    };
    match result {
        Ok(Some(update)) => {
            let next = UpdateState::Available { version: update.version.clone(), notes: update.body.clone().unwrap_or_default() };
            *updates.found.lock().unwrap() = Some(update);
            set(app, next);
        }
        Ok(None) => {
            *updates.found.lock().unwrap() = None;
            set(app, UpdateState::UpToDate);
        }
        Err(err) => {
            eprintln!("Voisynk: updates: couldn't check: {err}");
            set(app, if by_hand { UpdateState::Failed { error: failure(&err), version: None } } else { before });
        }
    }
}

/// Download and install the update found, then restart once no window is reading aloud.
pub async fn install(app: &AppHandle, bundle: &Path) {
    let updates = app.state::<Updates>();
    let Some(update) = updates.found.lock().unwrap().clone() else { return };
    let version = update.version.clone();
    {
        let mut state = updates.state.lock().unwrap();
        if matches!(*state, UpdateState::Downloading { .. } | UpdateState::WaitingForReading { .. }) {
            return;
        }
        *state = UpdateState::Downloading { version: version.clone(), percent: None };
    }
    if !replaceable(bundle) {
        let error = "Move Voisynk to Applications to update.".to_string();
        return set(app, UpdateState::Failed { error, version: Some(version) });
    }
    let _ = app.emit("update-state", UpdateState::Downloading { version: version.clone(), percent: None });
    let (mut done, mut shown) = (0u64, None);
    let progress = |chunk: usize, total: Option<u64>| {
        done += chunk as u64;
        let now = percent(done, total);
        if now != shown {
            shown = now;
            set(app, UpdateState::Downloading { version: version.clone(), percent: now });
        }
    };
    match update.download_and_install(progress, || {}).await {
        Ok(()) => {
            *updates.found.lock().unwrap() = None;
            if updates.playing.lock().unwrap().silent() {
                app.restart();
            }
            set(app, UpdateState::WaitingForReading { version });
        }
        Err(err) => {
            eprintln!("Voisynk: updates: couldn't install {version}: {err}");
            set(app, UpdateState::Failed { error: failure(&err), version: Some(version) });
        }
    }
}

/// A window started or stopped reading aloud; the last one to stop lets an installed update restart the app.
pub fn set_playing(app: &AppHandle, window: &str, playing: bool) {
    let updates = app.state::<Updates>();
    let silent = updates.playing.lock().unwrap().report(window, playing);
    if silent && matches!(updates.state(), UpdateState::WaitingForReading { .. }) {
        app.restart();
    }
}

/// Check after launch, then every CHECK_EVERY, while `enabled()` (the setting) says so.
pub fn check_regularly(app: &AppHandle, enabled: impl Fn(&AppHandle) -> bool + Send + 'static) {
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(FIRST_CHECK_AFTER);
        loop {
            if enabled(&app) {
                tauri::async_runtime::block_on(check(&app, false));
            }
            thread::sleep(CHECK_EVERY);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn available(version: &str) -> UpdateState {
        UpdateState::Available { version: version.into(), notes: "Notes.".into() }
    }

    #[test]
    fn the_menu_offers_an_update_from_when_it_is_found_until_it_is_installed() {
        assert_eq!(available("0.2.0").menu_label().as_deref(), Some("Update to 0.2.0…"));
        let downloading = UpdateState::Downloading { version: "0.2.0".into(), percent: Some(40) };
        assert_eq!(downloading.menu_label().as_deref(), Some("Update to 0.2.0…"));
        let failed = UpdateState::Failed { error: "x".into(), version: Some("0.2.0".into()) };
        assert_eq!(failed.menu_label().as_deref(), Some("Update to 0.2.0…"));
        for none in [
            UpdateState::Unknown,
            UpdateState::Checking,
            UpdateState::UpToDate,
            UpdateState::WaitingForReading { version: "0.2.0".into() },
            UpdateState::Failed { error: "x".into(), version: None },
        ] {
            assert_eq!(none.menu_label(), None, "{none:?}");
        }
    }

    #[test]
    fn a_check_waits_for_a_check_or_an_install_under_way() {
        assert!(UpdateState::Checking.busy());
        assert!(UpdateState::Downloading { version: "0.2.0".into(), percent: None }.busy());
        assert!(UpdateState::WaitingForReading { version: "0.2.0".into() }.busy());
        for idle in [UpdateState::Unknown, UpdateState::UpToDate, available("0.2.0"), UpdateState::Failed { error: "x".into(), version: None }] {
            assert!(!idle.busy(), "{idle:?}");
        }
    }

    #[test]
    fn says_how_much_is_downloaded_once_the_size_is_known() {
        assert_eq!(percent(0, Some(200)), Some(0));
        assert_eq!(percent(80, Some(200)), Some(40));
        assert_eq!(percent(250, Some(200)), Some(100));
        assert_eq!(percent(80, None), None);
        assert_eq!(percent(80, Some(0)), None);
    }

    #[test]
    fn the_app_can_be_replaced_unless_it_runs_from_the_disk_image_or_a_translocated_copy() {
        assert!(replaceable(Path::new("/Applications/Voisynk.app")));
        assert!(replaceable(Path::new("/Users/x/Applications/Voisynk.app")));
        assert!(!replaceable(Path::new("/Volumes/Voisynk/Voisynk.app")));
        assert!(!replaceable(Path::new("/private/var/folders/ab/T/AppTranslocation/1234/d/Voisynk.app")));
    }

    #[test]
    fn says_what_went_wrong_in_plain_words() {
        use tauri_plugin_updater::Error;
        assert_eq!(failure(&Error::MissingSignedVersion), "The update couldn't be verified.");
        assert_eq!(failure(&Error::Network("timed out".into())), "Couldn't reach GitHub: `timed out`");
        assert_eq!(failure(&Error::ReleaseNotFound), "Could not fetch a valid release JSON from the remote");
    }

    #[test]
    fn the_app_is_silent_only_once_every_window_has_stopped() {
        let mut playing = Playing::default();
        assert!(playing.silent());
        assert!(!playing.report("panel", true));
        assert!(!playing.report("reader", true));
        assert!(!playing.report("panel", false));
        assert!(playing.report("reader", false));
        assert!(playing.report("reader", false)); // a second stop changes nothing
        assert!(playing.silent());
    }
}
