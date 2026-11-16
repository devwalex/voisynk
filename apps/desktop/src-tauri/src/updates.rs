//! Updates: checking the release feed (the updater plugin, with the feed's address and our update key in
//! tauri.conf.json), what Settings and the menu show, installing, and restarting once no window is reading aloud.
//! Between the download and the install, the new version's speech engine is prepared (prepare.rs), so it starts
//! without the internet.

use std::collections::BTreeSet;
use std::ffi::OsStr;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::engine::Engine;
use crate::paths::Paths;
use crate::prepare::{self, Stopped};
use crate::report::{Kind, ProblemId};

/// How often the app looks for a new version while "Check for updates automatically" is on.
pub const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);
/// The first check waits this long after launch, so it doesn't compete with the engine starting.
const FIRST_CHECK_AFTER: Duration = Duration::from_secs(30);
/// How often the timer looks at the clock: a sleeping thread doesn't count the time the Mac is asleep, the clock does.
const TICK: Duration = Duration::from_secs(15 * 60);
/// How long quitting waits for preparing (which notices within 200 ms, and kills uv or curl at once) or installing to end.
const PREPARE_STOP_WAIT: Duration = Duration::from_secs(3);

/// What Settings shows about updates ("update-state" events).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum UpdateState {
    /// Not checked yet.
    #[default]
    Unknown,
    Checking,
    UpToDate,
    Available { version: String, notes: String },
    /// `percent` once the download's size is known.
    Downloading { version: String, percent: Option<u8> },
    /// Downloaded: the new version's speech engine is being set up beside the one in use.
    Preparing { version: String },
    /// Installed: Voisynk restarts when no window is reading aloud.
    WaitingForReading { version: String },
    /// `version`: the update being installed when it failed (Retry installs it again); None for a failed check.
    /// `problem`: the problem it was logged as, when it can be reported.
    Failed { error: String, version: Option<String>, problem: Option<ProblemId> },
}

impl UpdateState {
    /// The menu's update item, or None when it isn't shown.
    pub fn menu_label(&self) -> Option<String> {
        match self {
            UpdateState::Available { version, .. }
            | UpdateState::Downloading { version, .. }
            | UpdateState::Preparing { version }
            | UpdateState::Failed { version: Some(version), .. } => Some(format!("Update to {version}…")),
            _ => None,
        }
    }

    fn installing(&self) -> bool {
        matches!(self, UpdateState::Downloading { .. } | UpdateState::Preparing { .. } | UpdateState::WaitingForReading { .. })
    }
}

/// What a check found.
#[derive(Debug)]
pub enum Checked {
    Newer { version: String, notes: String },
    Current,
    /// What Settings says, and the problem it was logged as (if it can be reported).
    Failed(String, Option<ProblemId>),
}

/// Everything that decides what Settings shows and when Voisynk restarts, behind one lock: the restart is decided
/// once, by whichever comes last of the install finishing and the last window stopping.
#[derive(Debug, Default)]
pub struct Ledger {
    pub state: UpdateState,
    checking: bool,
    playing: BTreeSet<String>,
    restarting: bool,
}

impl Ledger {
    /// Whether a check may start (not while one runs, nor during an install). One by hand shows "Checking…"; a timed
    /// one leaves what Settings shows (and the menu item) as it is until it has an answer.
    pub fn start_check(&mut self, by_hand: bool) -> bool {
        if self.checking || self.state.installing() {
            return false;
        }
        self.checking = true;
        if by_hand {
            self.state = UpdateState::Checking;
        }
        true
    }

    /// A check's answer; whether it's taken. An install started meanwhile keeps its state (and its update, for
    /// Retry); a timed check's failure is only logged.
    pub fn finish_check(&mut self, checked: Checked, by_hand: bool) -> bool {
        self.checking = false;
        if self.state.installing() {
            return false;
        }
        match checked {
            Checked::Newer { version, notes } => self.state = UpdateState::Available { version, notes },
            Checked::Current => self.state = UpdateState::UpToDate,
            Checked::Failed(error, problem) if by_hand => self.state = UpdateState::Failed { error, version: None, problem },
            Checked::Failed(..) => {}
        }
        true
    }

    /// Whether an install may start (not during another).
    pub fn start_install(&mut self, version: &str) -> bool {
        if self.state.installing() {
            return false;
        }
        self.state = UpdateState::Downloading { version: version.into(), percent: None };
        true
    }

    pub fn progress(&mut self, percent: Option<u8>) {
        if let UpdateState::Downloading { percent: shown, .. } = &mut self.state {
            *shown = percent;
        }
    }

    /// The download is done and the new version's engine has something to set up.
    pub fn preparing(&mut self) {
        if let UpdateState::Downloading { version, .. } = &self.state {
            self.state = UpdateState::Preparing { version: version.clone() };
        }
    }

    pub fn install_failed(&mut self, version: &str, error: String, problem: Option<ProblemId>) {
        self.state = UpdateState::Failed { error, version: Some(version.into()), problem };
    }

    /// The update is installed; whether to restart now (no window is reading aloud).
    pub fn installed(&mut self, version: &str) -> bool {
        self.state = UpdateState::WaitingForReading { version: version.into() };
        self.restart_if_silent()
    }

    /// A window started or stopped reading aloud; whether to restart now (an update is installed, and this was the last
    /// window reading).
    pub fn report_playing(&mut self, window: &str, playing: bool) -> bool {
        if playing {
            self.playing.insert(window.to_string());
        } else {
            self.playing.remove(window);
        }
        matches!(self.state, UpdateState::WaitingForReading { .. }) && self.restart_if_silent()
    }

    fn restart_if_silent(&mut self) -> bool {
        let now = self.playing.is_empty() && !self.restarting;
        self.restarting |= now;
        now
    }
}

/// How much of a download is done, once its size is known.
pub fn percent(done: u64, total: Option<u64>) -> Option<u8> {
    let total = total.filter(|total| *total > 0)?;
    Some((done.min(total) * 100 / total) as u8)
}

/// Why the app at `bundle` can't be replaced, or None. Only a built Voisynk.app can be (a development build's
/// "app" is its build folder), and not on Voisynk's disk image, nor the read-only copy macOS runs an app from when
/// it's opened where it was downloaded ("App Translocation").
pub fn refusal(bundle: &Path) -> Option<&'static str> {
    let path = bundle.to_string_lossy();
    if bundle.extension() != Some(OsStr::new("app")) {
        Some("Updates install only into a built Voisynk.app, not a development build.")
    } else if path.starts_with("/Volumes/Voisynk") || path.contains("/AppTranslocation/") {
        Some("Move Voisynk to Applications to update.")
    } else {
        None
    }
}

/// Whether a timed check is due: never checked, CHECK_EVERY since the last, or a clock set back.
pub fn due(last: Option<SystemTime>, now: SystemTime) -> bool {
    last.is_none_or(|last| now.duration_since(last).map_or(true, |since| since >= CHECK_EVERY))
}

/// What Settings says for an updater error, in plain words, and its kind when it can be reported (not when the cause
/// is known: the internet, a full disk). The caller logs the error itself: `logged`.
pub fn failure(err: &tauri_plugin_updater::Error) -> (&'static str, Option<Kind>) {
    use tauri_plugin_updater::Error;
    match err {
        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) | Error::SignedVersionMismatch { .. } | Error::MissingSignedVersion => {
            ("The update couldn't be verified.", Some(Kind::UpdateVerify))
        }
        Error::Reqwest(_) | Error::Network(_) => ("Couldn't reach the update server. Check your internet connection.", None),
        Error::Io(err) if err.kind() == std::io::ErrorKind::StorageFull => (crate::download::DISK_FULL, None),
        _ => ("Couldn't get the update. Try again later.", Some(Kind::UpdateGet)),
    }
}

/// Log the updater error `err` (`doing`: what was being done) as a problem when it can be reported, else as a detail;
/// what Settings says, and the problem's id.
fn logged(app: &AppHandle, err: &tauri_plugin_updater::Error, doing: &str) -> (String, Option<ProblemId>) {
    let (shown, kind) = failure(err);
    let detail = format!("Updates: {doing}: {err}");
    let problem = match kind {
        Some(kind) => crate::note_problem(app, kind, shown, &detail),
        None => {
            crate::log_detail(app, &detail);
            None
        }
    };
    (shown.into(), problem)
}

/// The ledger, the update the last check found (the plugin's, to install), whether an update's engine is being
/// prepared or the update installed (`busy`: quitting waits for it), and whether the app is quitting (which stops them).
#[derive(Default)]
pub struct Updates {
    ledger: Mutex<Ledger>,
    found: Mutex<Option<Update>>,
    busy: AtomicBool,
    quitting: AtomicBool,
}

/// Clears a flag however the work it marks ends, a panic included, so quitting doesn't wait for it.
struct ClearOnDrop<'a>(&'a AtomicBool);

impl Drop for ClearOnDrop<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl Updates {
    pub fn state(&self) -> UpdateState {
        self.ledger.lock().unwrap().state.clone()
    }

    /// Change the ledger, then tell the windows and the menu if what Settings shows changed.
    fn change<T>(&self, app: &AppHandle, change: impl FnOnce(&mut Ledger) -> T) -> T {
        let (result, before, after) = {
            let mut ledger = self.ledger.lock().unwrap();
            let before = ledger.state.clone();
            let result = change(&mut ledger);
            (result, before, ledger.state.clone())
        };
        if after != before {
            let _ = app.emit("update-state", after);
        }
        result
    }
}

/// Look for a new version. `by_hand` ("Check now"): a failure is shown; a timed check's is only logged.
pub async fn check(app: &AppHandle, by_hand: bool) {
    let updates = app.state::<Updates>();
    if !updates.change(app, |ledger| ledger.start_check(by_hand)) {
        return;
    }
    let result = match app.updater() {
        Ok(updater) => updater.check().await,
        Err(err) => Err(err),
    };
    // The update found, to install: replaced only when the answer is taken, and kept when a check fails.
    let (checked, found) = match result {
        Ok(Some(update)) => {
            let checked = Checked::Newer { version: update.version.clone(), notes: update.body.clone().unwrap_or_default() };
            (checked, Some(Some(update)))
        }
        Ok(None) => (Checked::Current, Some(None)),
        Err(err) => {
            let (shown, problem) = logged(app, &err, "couldn't check");
            (Checked::Failed(shown, problem), None)
        }
    };
    if updates.change(app, |ledger| ledger.finish_check(checked, by_hand)) {
        if let Some(found) = found {
            *updates.found.lock().unwrap() = found;
        }
    }
}

/// Download the update found, prepare its speech engine (`paths`: this app's, whose data folder it shares; `engine`:
/// for the log), install it, then restart once no window is reading aloud. If preparing fails, nothing is installed.
pub async fn install(app: &AppHandle, bundle: &Path, paths: Paths, engine: Engine) {
    let updates = app.state::<Updates>();
    let Some(update) = updates.found.lock().unwrap().clone() else { return };
    let version = update.version.clone();
    if !updates.change(app, |ledger| ledger.start_install(&version)) {
        return;
    }
    if let Some(reason) = refusal(bundle) {
        return updates.change(app, |ledger| ledger.install_failed(&version, reason.into(), None));
    }
    let mut done = 0u64;
    let progress = |chunk: usize, total: Option<u64>| {
        done += chunk as u64;
        updates.change(app, |ledger| ledger.progress(percent(done, total)));
    };
    let archive = match update.download(progress, || {}).await {
        Ok(archive) => archive,
        Err(err) => {
            let (shown, problem) = logged(app, &err, &format!("couldn't download {version}"));
            return updates.change(app, |ledger| ledger.install_failed(&version, shown, problem));
        }
    };
    let prepared = {
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let prepared = prepare_engines(&app, &archive, &paths, &engine);
            (prepared, archive)
        })
        .await
    };
    let archive = match prepared {
        Ok((Ok(()), archive)) => archive,
        Ok((Err(None), _)) => return, // quitting
        Ok((Err(Some(error)), _)) => return updates.change(app, |ledger| ledger.install_failed(&version, error, None)),
        Err(err) => {
            crate::log_detail(app, &format!("Updates: preparing {version} stopped: {err}"));
            return updates.change(app, |ledger| ledger.install_failed(&version, "Preparing the speech engine stopped unexpectedly. Try again.".into(), None));
        }
    };
    // Marked busy before looking at `quitting`, so a quit either stops the install here or waits for it to end: the
    // app never exits halfway through replacing itself.
    updates.busy.store(true, Ordering::SeqCst);
    let _busy = ClearOnDrop(&updates.busy);
    if updates.quitting.load(Ordering::SeqCst) {
        return;
    }
    match update.install(&archive) {
        Ok(()) => {
            *updates.found.lock().unwrap() = None;
            if updates.change(app, |ledger| ledger.installed(&version)) {
                app.request_restart(); // through the app's exit, which stops the engine
            }
        }
        Err(err) => {
            let (shown, problem) = logged(app, &err, &format!("couldn't install {version}"));
            updates.change(app, |ledger| ledger.install_failed(&version, shown, problem));
        }
    }
}

/// Prepare the speech engines of the update in `archive` (prepare.rs), showing "Preparing…" once there's something to
/// set up. Err: what Settings says when the internet was out of reach (in plain words: the log has the details), or
/// None when it was stopped by quitting. Any other problem is only logged: the update installs, and the new version
/// sets its engine up itself.
fn prepare_engines(app: &AppHandle, archive: &[u8], paths: &Paths, engine: &Engine) -> Result<(), Option<String>> {
    let updates = app.state::<Updates>();
    updates.busy.store(true, Ordering::SeqCst);
    let _busy = ClearOnDrop(&updates.busy);
    let note = |line: &str| engine.note(line);
    let cancelled = || updates.quitting.load(Ordering::SeqCst);
    let working = || updates.change(app, Ledger::preparing);
    let host = prepare::Preparing::new(&note, &cancelled, &working);
    let Err(stop) = prepare::prepare_update(archive, paths, &host) else { return Ok(()) };
    match host.stopped(stop) {
        Stopped::Quitting => Err(None),
        Stopped::Offline(failure) => {
            engine.note(&format!("── Couldn't prepare the update, offline: {} ──", failure.detail));
            Err(Some(failure.shown))
        }
        Stopped::Other(detail) => {
            engine.note(&format!("── Couldn't prepare the update ({detail}): the new version sets its engine up when it starts ──"));
            Ok(())
        }
    }
}

/// When the app starts quitting: stop preparing an update's engine (its uv or curl is killed within 200 ms).
pub fn cancel(app: &AppHandle) {
    app.state::<Updates>().quitting.store(true, Ordering::SeqCst);
}

/// When the app quits, after `cancel`: wait up to 3 s for preparing or installing to end, so neither uv nor curl
/// outlives the app, and the app isn't left half replaced.
pub fn shutdown(app: &AppHandle) {
    let updates = app.state::<Updates>();
    updates.quitting.store(true, Ordering::SeqCst);
    let deadline = Instant::now() + PREPARE_STOP_WAIT;
    while updates.busy.load(Ordering::SeqCst) && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(50));
    }
}

/// A window started or stopped reading aloud; the last one to stop lets an installed update restart the app.
pub fn set_playing(app: &AppHandle, window: &str, playing: bool) {
    if app.state::<Updates>().change(app, |ledger| ledger.report_playing(window, playing)) {
        app.request_restart();
    }
}

/// Check after launch, then every CHECK_EVERY, while `enabled()` (the setting) says so. Not in a development build,
/// which would offer to replace itself with a release.
pub fn check_regularly(app: &AppHandle, enabled: impl Fn(&AppHandle) -> bool + Send + 'static) {
    if cfg!(debug_assertions) {
        return;
    }
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(FIRST_CHECK_AFTER);
        let mut last = None;
        loop {
            if due(last, SystemTime::now()) && enabled(&app) {
                tauri::async_runtime::block_on(check(&app, false));
                last = Some(SystemTime::now());
            }
            thread::sleep(TICK);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn available(version: &str) -> UpdateState {
        UpdateState::Available { version: version.into(), notes: "Notes.".into() }
    }

    fn newer(version: &str) -> Checked {
        Checked::Newer { version: version.into(), notes: "Notes.".into() }
    }

    #[test]
    fn the_menu_offers_an_update_from_when_it_is_found_until_it_is_installed() {
        assert_eq!(available("0.2.0").menu_label().as_deref(), Some("Update to 0.2.0…"));
        let downloading = UpdateState::Downloading { version: "0.2.0".into(), percent: Some(40) };
        assert_eq!(downloading.menu_label().as_deref(), Some("Update to 0.2.0…"));
        let failed = UpdateState::Failed { error: "x".into(), version: Some("0.2.0".into()), problem: None };
        assert_eq!(failed.menu_label().as_deref(), Some("Update to 0.2.0…"));
        assert_eq!(UpdateState::Preparing { version: "0.2.0".into() }.menu_label().as_deref(), Some("Update to 0.2.0…"));
        for none in [
            UpdateState::Unknown,
            UpdateState::Checking,
            UpdateState::UpToDate,
            UpdateState::WaitingForReading { version: "0.2.0".into() },
            UpdateState::Failed { error: "x".into(), version: None, problem: None },
        ] {
            assert_eq!(none.menu_label(), None, "{none:?}");
        }
    }

    #[test]
    fn a_check_by_hand_shows_checking_and_its_failure() {
        let mut ledger = Ledger::default();
        assert!(ledger.start_check(true));
        assert_eq!(ledger.state, UpdateState::Checking);
        assert!(!ledger.start_check(false), "one check at a time");
        let offline = "Couldn't reach the update server. Check your internet connection.";
        ledger.finish_check(Checked::Failed(offline.into(), None), true);
        assert_eq!(ledger.state, UpdateState::Failed { error: offline.into(), version: None, problem: None });
        assert!(ledger.start_check(true));
        ledger.finish_check(Checked::Failed("Couldn't get the update. Try again later.".into(), Some(5)), true);
        assert_eq!(ledger.state, UpdateState::Failed { error: "Couldn't get the update. Try again later.".into(), version: None, problem: Some(5) });
        assert!(ledger.start_check(true));
        ledger.finish_check(newer("0.2.0"), true);
        assert_eq!(ledger.state, available("0.2.0"));
    }

    #[test]
    fn a_timed_check_keeps_what_settings_shows_until_it_has_an_answer_and_only_logs_a_failure() {
        let mut ledger = Ledger { state: available("0.2.0"), ..Ledger::default() };
        assert!(ledger.start_check(false));
        assert_eq!(ledger.state, available("0.2.0"), "the menu item stays");
        ledger.finish_check(Checked::Failed("offline".into(), None), false);
        assert_eq!(ledger.state, available("0.2.0"));
        assert!(ledger.start_check(false));
        ledger.finish_check(Checked::Current, false);
        assert_eq!(ledger.state, UpdateState::UpToDate);
    }

    #[test]
    fn an_install_started_during_a_check_keeps_its_state() {
        let mut ledger = Ledger { state: available("0.2.0"), ..Ledger::default() };
        assert!(ledger.start_check(false));
        assert!(ledger.start_install("0.2.0"));
        assert!(!ledger.finish_check(newer("0.3.0"), false), "the update being installed stays the one Retry installs");
        assert_eq!(ledger.state, UpdateState::Downloading { version: "0.2.0".into(), percent: None });
        assert!(!ledger.start_check(true), "no check during an install");
        assert!(!ledger.start_install("0.2.0"), "no second install");
    }

    #[test]
    fn an_install_shows_its_progress_and_its_failure() {
        let mut ledger = Ledger::default();
        assert!(ledger.start_install("0.2.0"));
        ledger.progress(Some(40));
        assert_eq!(ledger.state, UpdateState::Downloading { version: "0.2.0".into(), percent: Some(40) });
        ledger.install_failed("0.2.0", "The update couldn't be verified.".into(), Some(4));
        assert_eq!(ledger.state, UpdateState::Failed { error: "The update couldn't be verified.".into(), version: Some("0.2.0".into()), problem: Some(4) });
        let json = serde_json::to_value(&ledger.state).unwrap();
        assert_eq!(json, serde_json::json!({ "state": "failed", "error": "The update couldn't be verified.", "version": "0.2.0", "problem": 4 }));
        assert!(ledger.start_install("0.2.0"), "Retry");
    }

    #[test]
    fn prepares_the_engine_after_the_download_and_keeps_checks_out_meanwhile() {
        let mut ledger = Ledger::default();
        ledger.preparing();
        assert_eq!(ledger.state, UpdateState::Unknown, "only after a download");
        assert!(ledger.start_install("0.2.0"));
        ledger.progress(Some(100));
        ledger.preparing();
        assert_eq!(ledger.state, UpdateState::Preparing { version: "0.2.0".into() });
        assert!(!ledger.start_check(true), "no check while preparing");
        assert!(!ledger.start_install("0.2.0"), "no second install");
        ledger.install_failed("0.2.0", "Couldn't download the speech engine. Check your internet connection.".into(), None);
        assert!(ledger.start_install("0.2.0"), "Retry");
    }

    #[test]
    fn restarts_at_once_when_nothing_plays() {
        let mut ledger = Ledger::default();
        ledger.start_install("0.2.0");
        assert!(ledger.installed("0.2.0"));
        assert!(!ledger.report_playing("panel", false), "only once");
    }

    #[test]
    fn restarts_when_the_last_window_stops_reading_whichever_comes_last() {
        let mut ledger = Ledger::default();
        ledger.report_playing("panel", true);
        ledger.report_playing("reader", true);
        ledger.start_install("0.2.0");
        assert!(!ledger.installed("0.2.0"));
        assert_eq!(ledger.state, UpdateState::WaitingForReading { version: "0.2.0".into() });
        assert!(!ledger.report_playing("panel", false));
        assert!(ledger.report_playing("reader", false));
        assert!(!ledger.report_playing("reader", false), "only once");

        // The reading stops while the install is still finishing: the install restarts.
        let mut ledger = Ledger::default();
        ledger.report_playing("panel", true);
        ledger.start_install("0.2.0");
        assert!(!ledger.report_playing("panel", false), "not installed yet");
        assert!(ledger.installed("0.2.0"));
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
    fn replaces_only_a_built_app_outside_the_disk_image_and_translocation() {
        assert_eq!(refusal(Path::new("/Applications/Voisynk.app")), None);
        assert_eq!(refusal(Path::new("/Users/x/Applications/Voisynk.app")), None);
        assert_eq!(refusal(Path::new("/Volumes/Backup/Applications/Voisynk.app")), None);
        let mv = Some("Move Voisynk to Applications to update.");
        assert_eq!(refusal(Path::new("/Volumes/Voisynk/Voisynk.app")), mv);
        assert_eq!(refusal(Path::new("/Volumes/Voisynk 1/Voisynk.app")), mv);
        assert_eq!(refusal(Path::new("/private/var/folders/ab/T/AppTranslocation/1234/d/Voisynk.app")), mv);
        let dev = Some("Updates install only into a built Voisynk.app, not a development build.");
        assert_eq!(refusal(Path::new("/Users/x/voisynk/apps/desktop")), dev);
        assert_eq!(refusal(Path::new("")), dev);
    }

    #[test]
    fn a_timed_check_is_due_every_six_hours_by_the_clock() {
        let now = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000);
        assert!(due(None, now));
        assert!(!due(Some(now - CHECK_EVERY + Duration::from_secs(60)), now));
        assert!(due(Some(now - CHECK_EVERY), now));
        assert!(due(Some(now + Duration::from_secs(60)), now), "a clock set back");
    }

    #[test]
    fn says_what_went_wrong_in_plain_words() {
        use tauri_plugin_updater::Error;
        // Each with whether it may be reported: not when the cause is known (the internet, a full disk).
        assert_eq!(failure(&Error::MissingSignedVersion), ("The update couldn't be verified.", Some(Kind::UpdateVerify)));
        assert_eq!(failure(&Error::Network("timed out".into())), ("Couldn't reach the update server. Check your internet connection.", None));
        assert_eq!(failure(&Error::ReleaseNotFound), ("Couldn't get the update. Try again later.", Some(Kind::UpdateGet)));
        assert_eq!(failure(&Error::Io(std::io::ErrorKind::StorageFull.into())), ("Your Mac's disk is full. Free some space, then try again.", None));
        assert_eq!(failure(&Error::Io(std::io::ErrorKind::PermissionDenied.into())), ("Couldn't get the update. Try again later.", Some(Kind::UpdateGet)));
    }
}
