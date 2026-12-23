//! Voisynk's desktop app: a menu-bar app that reads text from anywhere into a floating panel.
//! The windows (React, src/) do the reading with @voisynk/core; this side runs the speech engine and the macOS
//! helper, owns the menu-bar icon, the windows, the global shortcuts and the settings.

mod browser_wake;
mod catalog;
mod download;
mod engine;
mod helper;
mod highlight;
mod menu_dot;
mod paths;
mod pick_flag;
mod placement;
mod prepare;
mod recognition;
mod report;
mod settings;
mod setup;
mod shortcuts;
mod tray_motion;
mod tray_status;
mod try_it;
mod updates;

use std::cell::Cell;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Listener, LogicalPosition, LogicalSize, Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};
use tauri_plugin_store::StoreExt;

use download::Failure;
use engine::{Engine, EngineStatus};
use helper::{Capture, HelperError, Permissions, Selection, Warm};
use highlight::{screen_start_line, start_line, Ending, HighlightEvent, HighlightSession, HighlightState, Span};
use paths::Paths;
use placement::{place, Rect};
use recognition::{Recognition, Warmth};
use report::{Kind, Outbox, ProblemId, Reports, Versions};
use settings::{Action, HighlightSettings, Settings, Shown};
use shortcuts::Registry;
use tray_status::{LineAction, SettingsTab, TrayStatus};
use setup::Install;
use try_it::{TryEnd, TryItSession, TryReading, TryWord};
use updates::{UpdateState, Updates};

struct AppState {
    paths: Paths,
    engine: Engine,
    settings: Mutex<Settings>,
    /// A reading is under way (reading a selection, or picking from the screen and reading it): another press is
    /// ignored, so two helper runs can't overlap and garble the clipboard they each save and restore.
    reading: AtomicBool,
    /// A restart or repair the user asked for is still being handled on its worker thread: another request is dropped,
    /// not queued (each click used to queue a full stop and start).
    engine_request: Arc<AtomicBool>,
    /// While the picker is open: the reading it belongs to, with the held pick flag (so a reopen doesn't show Settings
    /// mid-pick), ended by picker_done or by closing the picker.
    picking: Mutex<Option<(Reading, pick_flag::Raised)>>,
    /// A pick from the screen is under way: raised from the picker showing until its capture has been read.
    pick_flag: pick_flag::PickFlag,
    /// The panel was showing when the picker opened, and was put away: it comes back if the pick is cancelled.
    panel_away: AtomicBool,
    /// The wake-browsers helper (browser_wake.rs): kept so its stdin stays open; it ends when Voisynk quits.
    wake: Mutex<Option<std::process::ChildStdin>>,
    /// The reading's highlight in the app it came from, while a selection reading is open in the panel.
    highlight: Mutex<Option<HighlightSession>>,
    /// Counts highlight sessions: an answer from a session that has since ended (or been replaced) isn't passed on.
    highlight_generation: AtomicU64,
    /// The reading of Voisynk's own window whose words go to setup's Try it sentence instead of the helper (try_it.rs).
    try_it: Mutex<Option<TryItSession>>,
    /// Whether the accurate text recognition is ready on this Mac (recognition.rs): warmed up at launch, and waited for
    /// by a pick. Kept in memory only, so a macOS update that resets it is caught at the next launch.
    recognition: Recognition,
    /// The panel was placed in a bottom corner or above the picked text: it keeps its bottom edge as it resizes.
    panel_grows_up: AtomicBool,
    /// The panel was placed in a right corner: it keeps its right edge as it resizes.
    panel_grows_left: AtomicBool,
    /// The bar's size (width, height) when it last showed: a reading in the app shows as the bar from the start
    /// (fit_panel).
    bar_size: Mutex<(f64, f64)>,
    /// The global shortcuts registered, and those another app has. Locked after `settings` when both are.
    shortcuts: Mutex<Registry>,
    /// The menu-bar items that show the two shortcuts.
    read_item: MenuItem<Wry>,
    pick_item: MenuItem<Wry>,
    /// The problems that can be reported, the reports waiting to be sent, and the sender (None without the Sentry
    /// key). The versions a report names, read from the Mac the first time one is built.
    reports: Arc<Reports>,
    outbox: Outbox,
    sender: Option<report::Sender>,
    versions: OnceLock<Versions>,
    /// The problem the report window shows.
    report_open: Mutex<Option<ProblemId>>,
    /// This run's note in the data folder, removed by a normal quit (report::Running).
    running: report::Running,
}

/// A reading under way (AppState.reading); dropping it, however the work ends, lets the next one start.
struct Reading(AppHandle);

impl Drop for Reading {
    fn drop(&mut self) {
        self.0.state::<AppState>().reading.store(false, Ordering::SeqCst);
    }
}

/// A detail the windows leave out (they say what happened in plain words): to the engine log, which a packaged app
/// keeps (its stderr goes nowhere), and to stderr, which `tauri dev` shows.
fn log_detail(app: &AppHandle, detail: &str) {
    let detail = log_detail_text(detail);
    eprintln!("Voisynk: {detail}");
    if let Some(state) = app.try_state::<AppState>() {
        state.engine.note(&format!("── {detail} ──"));
    }
}

/// A failure that shouldn't happen, which the windows show as `shown` and may offer to report: its detail goes to the log
/// as `log_detail`'s does, and it's kept as a problem of `kind`. Its id, or None in a build without the Sentry key.
/// (The windows' command for this is `log_problem`.)
fn note_problem(app: &AppHandle, kind: Kind, shown: &str, detail: &str) -> Option<ProblemId> {
    let detail = log_detail_text(detail);
    eprintln!("Voisynk: {detail}");
    app.try_state::<AppState>()?.engine.problem(kind, shown, &detail)
}

/// A detail as the log takes it: its first 4 KB, should one ever carry much more than an error (what's read, say).
fn log_detail_text(detail: &str) -> String {
    let kept = truncate(detail, LOG_NOTE_LIMIT);
    if kept.len() < detail.len() { format!("{kept}…") } else { kept.to_string() }
}

/// Start a reading, or None if one is under way already (the press is then ignored).
fn begin_reading(app: &AppHandle) -> Option<Reading> {
    let state = app.state::<AppState>();
    state.reading.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).ok()?;
    Some(Reading(app.clone()))
}

/// What the panel reads: emitted to it as "read".
#[derive(Clone, Serialize)]
struct ReadPayload {
    text: String,
    format: &'static str,
    /// Where the text came from, shown as "From …".
    source: String,
    /// The highlight-in-the-app session this reading's words go to, if it has one: "highlight-state" names it too.
    highlight: Option<u64>,
    /// When the shortcut was pressed or the box drawn, in ms since the epoch: the panel logs the reading's timings from it.
    asked: Option<u64>,
}

/// Now, in ms since the epoch.
fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// The repository `tauri dev` runs the engine and helper from: $VOISYNK_REPO, else the one it was built from.
fn repo_dir() -> PathBuf {
    std::env::var_os("VOISYNK_REPO")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../.."))
}

/// Where the engines, the helper, uv and the data folder are: in the repository under `tauri dev`, else in the app.
fn app_paths(app: &AppHandle) -> Paths {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    if tauri::is_dev() {
        return Paths::development(&repo_dir(), &home, std::env::var_os("PATH").as_deref());
    }
    let executables = std::env::current_exe().ok().and_then(|exe| exe.parent().map(Path::to_path_buf)).unwrap_or_default();
    let resources = app.path().resource_dir().unwrap_or_default();
    Paths::packaged(&executables, &resources, &home)
}

/// The engine to set up and run: the catalog's first, for this Mac. Or why there's none, in plain words, with the
/// details for the log.
fn engine_install(paths: &Paths) -> Result<Install, Failure> {
    let catalog = catalog::load(&paths.catalog()).map_err(|err| Failure::new(setup::MISSING, err))?;
    let engine = catalog.default_engine().ok_or_else(|| Failure::new(setup::MISSING, "The engine catalog lists no engine."))?;
    let platform = engine.platform(&catalog::this_platform()).ok_or_else(|| {
        Failure::new("Voisynk's voice isn't available on this Mac yet.", format!("The engine catalog has nothing for {}", catalog::this_platform()))
    })?;
    Ok(Install::new(paths, engine, platform))
}

/// The origin of the app's windows, which the engine must allow.
fn window_origin() -> String {
    if tauri::is_dev() { "http://localhost:1420".into() } else { "tauri://localhost".into() }
}

// MARK: - windows

fn window(app: &AppHandle, label: &str) -> Option<WebviewWindow> {
    app.get_webview_window(label)
}

/// Keep a floating window on every desktop (Space) and above every other window, full-screen apps included. Set again
/// each time the window shows: when another app leaves full screen, macOS keeps Voisynk's hidden floating windows on
/// the desktop it goes back to only, while they still say they're on every desktop. The panel then showed on that
/// desktop alone, out of view, so the reading went on with nothing to show it (and the word in the app stopped moving,
/// as the hidden panel's ticks stopped).
#[cfg(target_os = "macos")]
fn float_everywhere(window: &WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};
    let floating = NSWindowCollectionBehavior::FullScreenAuxiliary
        | NSWindowCollectionBehavior::Stationary
        | NSWindowCollectionBehavior::IgnoresCycle;
    let set = |window: &WebviewWindow, behavior: NSWindowCollectionBehavior| {
        let Ok(pointer) = window.ns_window() else { return };
        // SAFETY: Tauri's NSWindow, used on the main thread.
        let ns_window = unsafe { &*(pointer as *const NSWindow) };
        ns_window.setCollectionBehavior(behavior);
        ns_window.setLevel(25); // NSStatusWindowLevel: above full-screen apps
    };
    // Off, then on in a later turn of the main thread: both in one turn don't reach macOS, which leaves the window
    // where it is (reproduced in a test app). The main dispatch queue, as run_on_main_thread runs at once when it's
    // called on the main thread.
    let target = window.clone();
    let _ = window.run_on_main_thread(move || {
        set(&target, floating);
        dispatch2::DispatchQueue::main()
            .exec_async(move || set(&target, floating | NSWindowCollectionBehavior::CanJoinAllSpaces));
    });
}

#[cfg(not(target_os = "macos"))]
fn float_everywhere(_window: &WebviewWindow) {}

/// The panel's corner (app.css .panel-box).
const PANEL_RADIUS: f64 = 12.0;

/// Rounds the panel's corners while its page stays solid: macOS clips the window's content to them and leaves the
/// window around them clear (its shadow follows). A see-through page would round them too, but macOS then draws its
/// text thinner and softer, as it can't smooth text over what it can't see.
#[cfg(target_os = "macos")]
fn round_corners(window: &WebviewWindow) {
    use objc2_app_kit::{NSColor, NSWindow};
    let target = window.clone();
    let _ = window.run_on_main_thread(move || {
        let Ok(pointer) = target.ns_window() else { return };
        // SAFETY: Tauri's NSWindow, used on the main thread.
        let ns_window = unsafe { &*(pointer as *const NSWindow) };
        ns_window.setOpaque(false);
        ns_window.setBackgroundColor(Some(&NSColor::clearColor()));
        let Some(view) = ns_window.contentView() else { return };
        view.setWantsLayer(true);
        if let Some(layer) = view.layer() {
            layer.setCornerRadius(PANEL_RADIUS);
            layer.setMasksToBounds(true);
        }
        ns_window.invalidateShadow();
    });
}

#[cfg(not(target_os = "macos"))]
fn round_corners(_window: &WebviewWindow) {}

// The panel's class: a floating NSPanel that never becomes key. With the non-activating style (make_panel), a click on
// it doesn't activate Voisynk, which closed a <select>'s menu as it opened; and it never takes the focus from the app
// being read, where the highlight is. It stays when another app is active (a panel's default is to hide then), and
// its level is float_everywhere's, set after the conversion (a floating panel's own level is lower).
// The picker's class: the same, but it becomes key, so the drag and Esc reach it while the app being picked from stays
// the active one. Activating Voisynk for them brought all its windows forward: an open Settings came in front of the
// text being picked, and stayed there. (A borderless window can't become key by default: it must say it can.)
// (A plain comment: rustdoc can't document a macro invocation.)
#[cfg(target_os = "macos")]
tauri_nspanel::tauri_panel! {
    panel!(BarPanel {
        config: {
            can_become_key_window: false,
            is_floating_panel: true,
            hides_on_deactivate: false
        }
    })
    panel!(PickerPanel {
        config: {
            can_become_key_window: true,
            is_floating_panel: true,
            hides_on_deactivate: false
        }
    })
}

/// The panel as a non-activating NSPanel that can't become key (BarPanel): a click on it doesn't activate Voisynk,
/// which closed a <select>'s menu as it opened, and it never takes the focus from the app being read, where the
/// highlight is. The same window, its class changed; if that fails it stays an ordinary window (the menus then
/// need a second click), and what failed is returned for the log (which isn't open yet when the windows are made).
#[cfg(target_os = "macos")]
fn make_panel(window: &WebviewWindow) -> Result<(), String> {
    use tauri_nspanel::WebviewWindowExt;
    let panel = window.to_panel::<BarPanel>().map_err(|err| format!("Couldn't make the panel a panel: {err}"))?;
    panel
        .add_style_mask(objc2_app_kit::NSWindowStyleMask::NonactivatingPanel)
        .map_err(|err| format!("Couldn't make the panel non-activating: {err:?}"))
}

#[cfg(not(target_os = "macos"))]
fn make_panel(_window: &WebviewWindow) -> Result<(), String> {
    Ok(())
}

/// The picker as a non-activating NSPanel that can become key (PickerPanel): shown with show_picker, it takes the
/// pointer and the keys without activating Voisynk, so its other windows stay where they are. If that fails it stays
/// an ordinary window, shown as before (activating Voisynk), and what failed is returned for the log.
#[cfg(target_os = "macos")]
fn make_picker_panel(window: &WebviewWindow) -> Result<(), String> {
    use tauri_nspanel::WebviewWindowExt;
    let panel = window.to_panel::<PickerPanel>().map_err(|err| format!("Couldn't make the picker a panel: {err}"))?;
    panel
        .add_style_mask(objc2_app_kit::NSWindowStyleMask::NonactivatingPanel)
        .map_err(|err| format!("Couldn't make the picker non-activating: {err:?}"))
}

#[cfg(not(target_os = "macos"))]
fn make_picker_panel(_window: &WebviewWindow) -> Result<(), String> {
    Ok(())
}

/// Show the picker in front, taking the pointer and the keys, without activating Voisynk: activating an app brings
/// all its windows forward, so an open Settings came in front of the text being picked. Ordered front regardless,
/// as Voisynk isn't the active app, then made key. Not the panel's show_and_make_key: that makes the window's content
/// view the first responder, taking the keys (Esc) from the web view in it. An ordinary window (make_picker_panel
/// failed) is shown and focused as before.
#[cfg(target_os = "macos")]
fn show_picker(app: &AppHandle, picker: &WebviewWindow) {
    use tauri_nspanel::ManagerExt;
    let Ok(panel) = app.get_webview_panel("picker") else {
        let _ = picker.show();
        let _ = picker.set_focus();
        return;
    };
    let _ = app.run_on_main_thread(move || {
        panel.order_front_regardless();
        panel.make_key_window();
    });
}

#[cfg(not(target_os = "macos"))]
fn show_picker(_app: &AppHandle, picker: &WebviewWindow) {
    let _ = picker.show();
    let _ = picker.set_focus();
}

/// The app's windows, hidden; what went wrong making the panel and the picker panels, if anything, for the log.
fn create_windows(app: &AppHandle) -> tauri::Result<Vec<String>> {
    // The panel takes the click that activates it as a click on the page too (macOS gives it only to the window by
    // default), so pause and play work on the first click.
    let panel = WebviewWindowBuilder::new(app, "panel", WebviewUrl::App("panel.html".into()))
        .title("Voisynk")
        .inner_size(PANEL_WIDTH, 220.0)
        .accept_first_mouse(true)
        .decorations(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .build()?;
    let panel_problem = make_panel(&panel).err();
    float_everywhere(&panel);
    round_corners(&panel);
    // Its first click starts the drag, should it not be key by then.
    let picker = WebviewWindowBuilder::new(app, "picker", WebviewUrl::App("picker.html".into()))
        .title("Pick from screen")
        .accept_first_mouse(true)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .resizable(false)
        .visible(false)
        .build()?;
    let picker_problem = make_picker_panel(&picker).err();
    float_everywhere(&picker);
    WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("settings.html".into()))
        .title("Voisynk Settings")
        .inner_size(520.0, 600.0)
        .resizable(false)
        .visible(false)
        .build()?;
    WebviewWindowBuilder::new(app, "welcome", WebviewUrl::App("welcome.html".into()))
        .title("Welcome to Voisynk")
        .inner_size(520.0, 560.0)
        .resizable(false)
        .visible(false)
        .build()?;
    WebviewWindowBuilder::new(app, "report", WebviewUrl::App("report.html".into()))
        .title("Report this problem")
        .inner_size(440.0, 420.0)
        .resizable(false)
        .visible(false)
        .build()?;
    Ok([panel_problem, picker_problem].into_iter().flatten().collect())
}

fn show_and_focus(app: &AppHandle, label: &str) {
    if let Some(w) = window(app, label) {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Show Settings; at `tab` when it's opened for a reason (the menu's top line, an update). Without one it keeps the
/// tab it was on.
fn open_settings(app: &AppHandle, tab: Option<SettingsTab>) {
    if let Some(tab) = tab {
        let _ = app.emit_to("settings", "show-tab", tab);
    }
    show_and_focus(app, "settings");
}

/// Show setup (the welcome window), with a Dock icon while it shows (setup_window_shown).
fn show_setup(app: &AppHandle) {
    setup_window_shown(app, true);
    show_and_focus(app, "welcome");
}

/// Voisynk lives in the menu bar, with no Dock icon, except while setup shows: clicked away, the setup window is
/// then easy to find again (a click on the Dock icon brings it back: open_voisynk). Called as setup shows
/// (show_setup) and as it hides (its close button in on_window_event, Finish or Done in finish_setup). Back in the
/// menu bar, another Voisynk window that's showing (Settings, a report) keeps the focus.
fn setup_window_shown(app: &AppHandle, shown: bool) {
    #[cfg(target_os = "macos")]
    {
        let policy = if shown { tauri::ActivationPolicy::Regular } else { tauri::ActivationPolicy::Accessory };
        if let Err(err) = app.set_activation_policy(policy) {
            log_detail(app, &format!("Couldn't {} the Dock icon: {err}", if shown { "show" } else { "hide" }));
        }
        if !shown {
            let showing = ["settings", "report"].into_iter().filter_map(|label| window(app, label)).find(|w| w.is_visible().unwrap_or(false));
            if let Some(w) = showing {
                let _ = w.set_focus();
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, shown);
}

/// Voisynk opened again (its Dock icon clicked, or opened from Finder or Spotlight while it runs): setup while it isn't
/// finished, Settings once it is.
fn open_voisynk(app: &AppHandle) {
    let setup_finished = app.try_state::<Mutex<TrayInputs>>().is_none_or(|inputs| inputs.lock().unwrap().setup_finished);
    if setup_finished {
        show_and_focus(app, "settings");
    } else {
        show_setup(app);
    }
}

/// The display holding point (x, y), in logical points: its whole area, and its usable area (without the menu
/// bar and Dock). The first display if none holds the point.
fn display_at(app: &AppHandle, x: f64, y: f64) -> (Rect, Rect) {
    let monitors = app.available_monitors().unwrap_or_default();
    let rects: Vec<(Rect, Rect)> = monitors
        .iter()
        .map(|m| {
            let scale = m.scale_factor();
            let whole = Rect {
                x: m.position().x as f64 / scale,
                y: m.position().y as f64 / scale,
                width: m.size().width as f64 / scale,
                height: m.size().height as f64 / scale,
            };
            let work = m.work_area();
            let usable = Rect {
                x: work.position.x as f64 / scale,
                y: work.position.y as f64 / scale,
                width: work.size.width as f64 / scale,
                height: work.size.height as f64 / scale,
            };
            (whole, usable)
        })
        .collect();
    let fallback = Rect { x: 0.0, y: 0.0, width: 1440.0, height: 900.0 };
    rects
        .iter()
        .copied()
        .find(|(whole, _)| whole.contains(x, y))
        .or_else(|| rects.first().copied())
        .unwrap_or((fallback, fallback))
}

/// The mouse pointer in logical points (cursor_position is scaled by the primary display's scale: see
/// placement::pointer_in_points).
fn pointer(app: &AppHandle) -> (f64, f64) {
    let Ok(position) = app.cursor_position() else { return (0.0, 0.0) };
    let scale = app.primary_monitor().ok().flatten().map(|m| m.scale_factor()).unwrap_or(1.0);
    placement::pointer_in_points((position.x, position.y), scale)
}

/// The full panel's width (app.css .panel-box).
const PANEL_WIDTH: f64 = 360.0;
/// The bar's size before it has shown once: about its controls' width; the 30-point play button, its padding and border.
const BAR_SIZE: (f64, f64) = (240.0, 44.0);

/// Show the panel in its corner of the screen the pointer is on, without taking focus from the app. `bar`:
/// shown as the bar, at its last size; otherwise as the full panel, at its width and last height.
fn show_panel(app: &AppHandle, bar: bool) {
    let Some(panel) = window(app, "panel") else { return };
    // Whatever it shows now replaces a panel put away for the picker: a cancelled pick mustn't bring that back.
    app.state::<AppState>().panel_away.store(false, Ordering::SeqCst);
    float_everywhere(&panel);
    // The full panel keeps the height it had (fit_panel corrects it once the page has laid out); the bar the size it had.
    let height = panel.inner_size().ok().zip(panel.scale_factor().ok()).map(|(s, scale)| s.height as f64 / scale).unwrap_or(220.0);
    let size = if bar { *app.state::<AppState>().bar_size.lock().unwrap() } else { (PANEL_WIDTH, height) };
    let _ = panel.set_size(LogicalSize::new(size.0, size.1));
    let pointer = pointer(app);
    let position = app.state::<AppState>().settings.lock().unwrap().panel_position;
    let (_, work_area) = display_at(app, pointer.0, pointer.1);
    let spot = place(position, size, work_area);
    app.state::<AppState>().panel_grows_up.store(spot.grows_up, Ordering::SeqCst);
    app.state::<AppState>().panel_grows_left.store(spot.grows_left, Ordering::SeqCst);
    let _ = panel.set_position(LogicalPosition::new(spot.x, spot.y));
    let _ = panel.show();
}

/// Show the panel with `text` to read (its words going to highlight session `highlight`, if any: the
/// panel then shows as the bar), or with a short notice when there's nothing to read. The last reading's highlight
/// must already be ended.
fn read_in_panel(app: &AppHandle, text: String, source: String, empty_notice: &str, highlight: Option<u64>, asked: Option<u64>) {
    show_panel(app, highlight.is_some());
    if text.trim().is_empty() {
        let _ = app.emit_to("panel", "notice", empty_notice);
    } else {
        let _ = app.emit_to("panel", "read", ReadPayload { text, format: "text", source, highlight, asked });
    }
}

/// A helper failure as the windows get it: the helper's error, and the problem it was logged as (when it can be
/// reported: not a missing permission).
#[derive(Clone, Debug, Serialize)]
struct HelperFailure {
    #[serde(flatten)]
    error: HelperError,
    problem: Option<ProblemId>,
}

/// Run the helper with `args` (helper::run): its failure said as `shown`, and logged as a problem of `kind`, or of
/// missing-part when the helper isn't in the app.
fn run_helper<T: for<'de> serde::Deserialize<'de>>(app: &AppHandle, args: &[&str], shown: &str, kind: Kind) -> Result<T, HelperFailure> {
    let helper = app.state::<AppState>().paths.helper.clone();
    if let Err(missing) = &helper {
        let problem = note_problem(app, Kind::MissingPart, missing, &format!("The macOS helper is missing: {missing}"));
        return Err(HelperFailure { error: HelperError::Failed { error: missing.clone() }, problem });
    }
    let problem = Cell::new(None);
    let result = helper::run::<T>(&helper, args, shown, &|detail| problem.set(note_problem(app, kind, shown, detail)));
    result.map_err(|error| HelperFailure { error, problem: problem.get() })
}

/// A helper failure, shown in the panel: a missing permission offers to open System Settings.
fn report(app: &AppHandle, error: HelperFailure) {
    // A reading that failed for lack of Accessibility: the icon says so too.
    if matches!(&error.error, HelperError::Permission { code, .. } if code == "accessibility") {
        change_tray(app, |inputs| inputs.accessibility = Some(false));
    }
    show_panel(app, false);
    let _ = app.emit_to("panel", "helper-error", error);
}

// MARK: - highlighting in the app

/// A number for a new reading's highlight session (a selection or a screen pick), when the setting is on and there's
/// text: the "read" event, the panel's words and the session's answers all carry it. `start_highlight` starts it.
fn new_highlight(app: &AppHandle, text: &str) -> Option<u64> {
    let state = app.state::<AppState>();
    let enabled = state.settings.lock().unwrap().highlight.enabled;
    (enabled && !text.trim().is_empty()).then(|| state.highlight_generation.fetch_add(1, Ordering::SeqCst) + 1)
}

/// Start highlight session `session` with the first line `first_line` makes from the highlight settings (`start_line`
/// for a selection, `screen_start_line` for a screen pick). Its answers go to the panel as "highlight-state" while it's
/// the current session; one that can't start is NotPlaced, so the panel stays full.
fn start_highlight(app: &AppHandle, session: u64, first_line: impl FnOnce(&HighlightSettings) -> String) {
    let state = app.state::<AppState>();
    let settings = state.settings.lock().unwrap().highlight.clone();
    let handle = app.clone();
    let on_state = move |answer: HighlightState| {
        if handle.state::<AppState>().highlight_generation.load(Ordering::SeqCst) == session {
            let _ = handle.emit_to("panel", "highlight-state", HighlightEvent { session, state: answer });
        }
    };
    let started = match &state.paths.helper {
        Ok(helper) => HighlightSession::start(helper, first_line(&settings), on_state),
        Err(error) => Err(error.clone()),
    };
    match started {
        Ok(started) => {
            // Ended while it started (the panel closed, the setting turned off): end it rather than leave it running.
            let mut slot = state.highlight.lock().unwrap();
            if state.highlight_generation.load(Ordering::SeqCst) == session {
                *slot = Some(started);
            } else {
                drop(slot);
                started.end();
            }
        }
        Err(reason) => {
            let event = HighlightEvent { session, state: HighlightState::NotPlaced { reason, retrying: false } };
            let _ = app.emit_to("panel", "highlight-state", event);
        }
    }
}

/// Start highlight session `session` for a reading of Voisynk's own window (`text`): its words go to setup, which marks
/// them on its Try it sentence when the text is there, and answers (try_it_answer). With setup closed, the panel shows in
/// full, as before.
fn start_try_it(app: &AppHandle, session: u64, text: &str) {
    let open = window(app, "welcome").is_some_and(|setup| setup.is_visible().unwrap_or(false));
    if !open {
        let _ = app.emit_to("panel", "highlight-state", HighlightEvent { session, state: try_it::in_voisynk() });
        return;
    }
    {
        let state = app.state::<AppState>();
        let mut slot = state.try_it.lock().unwrap();
        if state.highlight_generation.load(Ordering::SeqCst) != session {
            return; // the reading already ended
        }
        *slot = Some(TryItSession { session, words: text.split_whitespace().count() });
    }
    let _ = app.emit_to("welcome", "try-reading", TryReading { session, text: text.to_string() });
}

/// End the highlight in the app, if there is one: its helper clears it, puts back any switch, and exits. The `Ending`
/// can wait for that. A reading marked by setup's Try it ends there too.
fn end_highlight(app: &AppHandle) -> Option<Ending> {
    let state = app.state::<AppState>();
    state.highlight_generation.fetch_add(1, Ordering::SeqCst);
    let ended = state.try_it.lock().unwrap().take();
    if let Some(ended) = ended {
        let _ = app.emit_to("welcome", "try-end", TryEnd { session: ended.session });
    }
    let session = state.highlight.lock().unwrap().take();
    session.map(HighlightSession::end)
}

/// End the highlight in the app for a reason other than a new reading, and tell the panel, so it shows in full.
fn end_highlight_telling(app: &AppHandle, reason: &str) {
    let state = app.state::<AppState>();
    let session = state.highlight_generation.load(Ordering::SeqCst);
    let in_setup = state.try_it.lock().unwrap().is_some(); // a Try it reading has no helper session, but the panel waits on it too
    if end_highlight(app).is_some() || in_setup {
        let event = HighlightEvent { session, state: HighlightState::Lost { reason: reason.into() } };
        let _ = app.emit_to("panel", "highlight-state", event);
    }
}

/// Setup was closed or finished: a reading it was marking ends, and the panel shows in full.
fn end_try_it(app: &AppHandle) {
    let marking = app.state::<AppState>().try_it.lock().unwrap().is_some();
    if marking {
        end_highlight_telling(app, "setup closed");
    }
}

/// How long a new reading waits for the last one's helper to clear up. It puts back a Chromium switch as it exits, and
/// the new reading, often in the same app, must not start before that or the switch could go off under it.
const HIGHLIGHT_END_WAIT: Duration = Duration::from_secs(2);

// MARK: - the three ways to read

fn read_selection(app: AppHandle) {
    let asked = now_ms();
    let Some(reading) = begin_reading(&app) else { return };
    thread::spawn(move || {
        let _reading = reading;
        if let Some(ending) = end_highlight(&app) {
            ending.wait(HIGHLIGHT_END_WAIT);
        }
        match run_helper::<Selection>(&app, &["selection"], helper::SELECTION_FAILED, Kind::HelperSelection) {
            Ok(selection) => {
                // Reading a selection worked, so Accessibility is allowed (an orange dot for it goes).
                change_tray(&app, |inputs| inputs.accessibility = Some(true));
                let text = selection.text.clone();
                let session = new_highlight(&app, &text);
                read_in_panel(&app, selection.text, selection.app, "Nothing selected", session, Some(asked));
                // With or without a highlight in the app: the panel taking the front takes the app's keyboard too.
                if let Some(pid) = selection.pid {
                    give_front_back(&app, pid);
                }
                if let Some(session) = session {
                    if selection.pid == Some(std::process::id() as i32) {
                        start_try_it(&app, session, &text); // the helper refuses Voisynk's own windows
                    } else {
                        start_highlight(&app, session, |settings| start_line(&text, settings, selection.pid));
                    }
                }
            }
            Err(error) => report(&app, error),
        }
    });
}

/// Use up the activation Tauri's web views ask for at launch (wry asks for each one, "to keep the window on top").
/// macOS doesn't grant it then, but holds it, and grants it the first time Voisynk shows a window while the app that
/// launched it is in front: with `tauri dev` in VS Code's terminal, the first reading in VS Code brought Voisynk to the
/// front, and VS Code lost its selection. Showing the panel unseen for a moment now spends it at launch, and the front
/// goes back to the app that had it. Not while setup shows: its window comes to the front anyway.
#[cfg(target_os = "macos")]
fn spend_launch_activation(app: &AppHandle) {
    use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication, NSWindow, NSWorkspace};
    let Some(panel) = window(app, "panel") else { return };
    // Runs on the main thread (setup does too, so nothing here waits for it).
    let _ = panel.clone().run_on_main_thread(move || {
        let previous = NSWorkspace::sharedWorkspace().frontmostApplication().map(|app| app.processIdentifier());
        let Ok(pointer) = panel.ns_window() else { return };
        // SAFETY: Tauri's NSWindow, used on the main thread.
        let ns_window = unsafe { &*(pointer as *const NSWindow) };
        ns_window.setAlphaValue(0.0);
        ns_window.orderFrontRegardless();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(200)); // the grant comes within about 50 ms of the window showing
            let _ = panel.clone().run_on_main_thread(move || {
                if let Ok(pointer) = panel.ns_window() {
                    // SAFETY: as above.
                    let ns_window = unsafe { &*(pointer as *const NSWindow) };
                    ns_window.orderOut(None);
                    ns_window.setAlphaValue(1.0);
                }
                if !NSRunningApplication::currentApplication().isActive() {
                    return;
                }
                if let Some(target) = previous.and_then(NSRunningApplication::runningApplicationWithProcessIdentifier) {
                    #[allow(deprecated)]
                    target.activateWithOptions(NSApplicationActivationOptions::empty());
                }
            });
        });
    });
}

#[cfg(not(target_os = "macos"))]
fn spend_launch_activation(_app: &AppHandle) {}

/// How long after the panel shows Voisynk watches for having taken the front.
const FRONT_WATCH: Duration = Duration::from_secs(1);

/// Hand the front back to app `pid` if showing the panel took it: the activation the web views ask for at launch can
/// still be granted then when spend_launch_activation didn't use it up (macOS brought Voisynk to the front about 50 ms
/// after its panel first showed, 2026-11-01). The app being read would lose the keyboard, and its highlight session
/// the front it needs to take the selection away. Watched for FRONT_WATCH.
#[cfg(target_os = "macos")]
fn give_front_back(app: &AppHandle, pid: i32) {
    use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication};
    if pid == std::process::id() as i32 {
        return; // the text was in Voisynk itself
    }
    let handle = app.clone();
    thread::spawn(move || {
        let deadline = Instant::now() + FRONT_WATCH;
        while Instant::now() < deadline {
            let (sender, took) = mpsc::channel();
            let _ = handle.run_on_main_thread(move || {
                let active = NSRunningApplication::currentApplication().isActive();
                if active {
                    if let Some(target) = NSRunningApplication::runningApplicationWithProcessIdentifier(pid) {
                        #[allow(deprecated)]
                        target.activateWithOptions(NSApplicationActivationOptions::empty());
                    }
                }
                let _ = sender.send(active);
            });
            if took.recv_timeout(FRONT_WATCH).unwrap_or(false) {
                return;
            }
            thread::sleep(Duration::from_millis(20));
        }
    });
}

#[cfg(not(target_os = "macos"))]
fn give_front_back(_app: &AppHandle, _pid: i32) {}

/// Open the picker over the pointer's screen. The reading lasts until picker_done has read the picked box, or the
/// picker is cancelled or closed. Pressed again while the picker is open, it closes the picker as cancelling does:
/// so a picker page that never answers (it failed to load, or crashed) can't keep both shortcuts dead.
fn pick_from_screen(app: &AppHandle) {
    let open = app.state::<AppState>().picking.lock().unwrap().take();
    if let Some(held) = open {
        if let Some(picker) = window(app, "picker") {
            let _ = picker.hide();
        }
        drop(held);
        bring_panel_back(app);
        return;
    }
    let Some(reading) = begin_reading(app) else { return };
    // The highlight would show in the picked box's capture.
    end_highlight(app);
    let Some(picker) = window(app, "picker") else { return };
    put_panel_away(app);
    float_everywhere(&picker);
    *app.state::<AppState>().picking.lock().unwrap() = Some((reading, app.state::<AppState>().pick_flag.raise()));
    let (px, py) = pointer(app);
    let (display, _) = display_at(app, px, py);
    let _ = picker.set_position(LogicalPosition::new(display.x, display.y));
    let _ = picker.set_size(LogicalSize::new(display.width, display.height));
    show_picker(app, &picker);
}

/// Put the panel away while the picker is open: it would cover the screen being picked from, and show in the capture.
/// Its reading pauses, as when it's closed.
fn put_panel_away(app: &AppHandle) {
    let Some(panel) = window(app, "panel") else { return };
    if panel.is_visible().unwrap_or(false) {
        let _ = app.emit_to("panel", "picking", ());
        let _ = panel.hide();
        app.state::<AppState>().panel_away.store(true, Ordering::SeqCst);
    }
}

/// The pick was cancelled: the panel put away for it comes back as it was.
fn bring_panel_back(app: &AppHandle) {
    if !app.state::<AppState>().panel_away.swap(false, Ordering::SeqCst) {
        return;
    }
    if let Some(panel) = window(app, "panel") {
        float_everywhere(&panel);
        let _ = panel.show();
    }
}

fn read_clipboard(app: &AppHandle) {
    let text = app.clipboard().read_text().unwrap_or_default();
    end_highlight(app);
    read_in_panel(app, text, "Clipboard".into(), "The clipboard has no text", None, None);
}

fn on_shortcut(app: &AppHandle, shortcut: &Shortcut, event: ShortcutEvent) {
    if event.state() != ShortcutState::Pressed {
        return;
    }
    let keys = app.state::<AppState>().settings.lock().unwrap().shortcuts.clone();
    if Shortcut::from_str(&keys.read_selection).ok().as_ref() == Some(shortcut) {
        read_selection(app.clone());
    } else if Shortcut::from_str(&keys.pick_from_screen).ok().as_ref() == Some(shortcut) {
        pick_from_screen(app);
    }
}

// MARK: - commands for the windows

#[tauri::command]
fn engine_status(state: State<AppState>) -> EngineStatus {
    state.engine.status()
}

/// Restart the engine on a worker thread (stopping the old one can take 5 s), on the device in the settings when it
/// starts. This one always runs: it's the restart after the device changed.
fn restart_engine_in_background(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || restart_engine_now(&app));
}

fn restart_engine_now(app: &AppHandle) {
    let state = app.state::<AppState>();
    state.engine.start_with(|| state.settings.lock().unwrap().device.clone());
}

/// Clears the flag it holds when dropped, so a `work` that panics doesn't leave requests dropped for good.
struct ClearOnDrop(Arc<AtomicBool>);

impl Drop for ClearOnDrop {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Runs `work` on a worker thread unless the last one started with `busy` is still running; returns whether it runs.
fn one_at_a_time(busy: &Arc<AtomicBool>, work: impl FnOnce() + Send + 'static) -> bool {
    if busy.swap(true, Ordering::SeqCst) {
        return false;
    }
    let clear = ClearOnDrop(busy.clone());
    thread::spawn(move || {
        let _clear = clear;
        work();
    });
    true
}

/// A restart the user asked for (a button, the menu line): dropped while an earlier request is still being handled.
fn restart_engine_requested(app: &AppHandle) {
    let handle = app.clone();
    one_at_a_time(&app.state::<AppState>().engine_request, move || restart_engine_now(&handle));
}

#[tauri::command]
fn restart_engine(app: AppHandle) {
    restart_engine_requested(&app);
}

/// Repair: install the engine's environment again, then start it (on a worker thread, as a restart; dropped, like one,
/// while an earlier request is still being handled).
#[tauri::command]
fn repair_engine(app: AppHandle) {
    let handle = app.clone();
    one_at_a_time(&app.state::<AppState>().engine_request, move || {
        let state = handle.state::<AppState>();
        state.engine.repair_with(|| state.settings.lock().unwrap().device.clone());
    });
}

/// The most of a window's note the engine log takes: 4 KB.
const LOG_NOTE_LIMIT: usize = 4096;

/// At most `limit` bytes of `text`, cut at a character boundary.
fn truncate(text: &str, limit: usize) -> &str {
    let mut end = text.len().min(limit);
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

/// A note from a window for the engine log, such as the header of a new reading (its first 4 KB).
#[tauri::command]
fn log_note(state: State<AppState>, text: String) {
    state.engine.note(truncate(&text, LOG_NOTE_LIMIT));
}

/// A window's failure that shouldn't happen (`note_problem`): its detail to the log, and the problem's id, or None in
/// a build that can't report. A kind the app doesn't know is refused.
#[tauri::command]
fn log_problem(app: AppHandle, kind: Kind, shown: String, detail: String) -> Option<ProblemId> {
    // Only the launch says the last run quit unexpectedly.
    if kind == Kind::Crash {
        return None;
    }
    // What a window says is a sentence; a longer one is cut, as a detail is.
    note_problem(&app, kind, truncate(&shown, SHOWN_LIMIT), &detail)
}

/// The most of a window's message a problem keeps, in bytes.
const SHOWN_LIMIT: usize = 500;

/// The versions a report names: this Voisynk's, and the Mac's (read once).
fn versions(app: &AppHandle) -> Versions {
    let state = app.state::<AppState>();
    state.versions.get_or_init(|| Versions::of_this_mac(&app.package_info().version.to_string())).clone()
}

/// What the report window shows for a problem: the report as it will be sent (without the note, which the window adds
/// as it's typed; `crash`: it asks about the last run, with Not now), that it's too old, or nothing yet.
#[derive(Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
enum Preview {
    Shown { problem: ProblemId, message: String, text: String, crash: bool },
    TooOld { message: String },
    Nothing,
}

/// The report for problem `problem` (None: the one the window was opened for), as the report window shows it.
#[tauri::command(async)]
fn report_preview(app: AppHandle, problem: Option<ProblemId>) -> Preview {
    let state = app.state::<AppState>();
    let Some(problem) = problem.or(*state.report_open.lock().unwrap()) else { return Preview::Nothing };
    match state.reports.report(problem, &versions(&app)) {
        Some(report) => Preview::Shown { problem, message: report.message.clone(), text: report.preview(), crash: report.kind == Kind::Crash },
        None => Preview::TooOld { message: report::TOO_OLD.into() },
    }
}

/// Show the report window for problem `problem`, in place of whatever it showed.
fn show_report(app: &AppHandle, problem: ProblemId) {
    *app.state::<AppState>().report_open.lock().unwrap() = Some(problem);
    let _ = app.emit_to("report", "report-open", problem);
    show_and_focus(app, "report");
}

/// A Report button: the report window, for problem `problem`.
#[tauri::command]
fn open_report(app: AppHandle, problem: ProblemId) {
    show_report(&app, problem);
}

/// Send the report for problem `problem` with the person's `note`: it's stored for the sender, which sends it now or
/// once the Mac is online, and this returns at once. Err: what the window says (the reason goes to the log).
#[tauri::command(async)]
fn send_report(app: AppHandle, problem: ProblemId, note: String) -> Result<(), String> {
    let state = app.state::<AppState>();
    match state.reports.store(problem, &note, &versions(&app), &state.outbox, tauri::is_dev()) {
        Ok(_) => {
            if let Some(sender) = &state.sender {
                sender.wake();
            }
            // Its Report buttons go away.
            let _ = app.emit("report-sent", problem);
            Ok(())
        }
        Err(failure) => {
            if !failure.detail.is_empty() {
                log_detail(&app, &failure.detail);
            }
            Err(failure.shown)
        }
    }
}

/// The spoken word and its sentence, from the panel, for highlight session `session`: words from another reading's
/// panel, still on their way, are dropped. A reading marked by setup's Try it gets them there.
#[tauri::command]
fn highlight_word(app: AppHandle, state: State<AppState>, session: u64, word: Option<Span>, sentence: Option<Span>) {
    if state.highlight_generation.load(Ordering::SeqCst) != session {
        return;
    }
    if state.try_it.lock().unwrap().is_some_and(|reading| reading.session == session) {
        let _ = app.emit_to("welcome", "try-word", TryWord { session, word, sentence });
        return;
    }
    if let Some(current) = state.highlight.lock().unwrap().as_ref() {
        current.word(word, sentence);
    }
}

/// The panel closed: the highlight in the app ends with it.
#[tauri::command]
fn highlight_end(app: AppHandle) {
    end_highlight(&app);
}

/// Setup's answer for a reading of Voisynk's own window: whether the text is its Try it sentence. The panel hears it as
/// the highlight's states (try_it::answer_states); an answer about an older reading is dropped.
#[tauri::command]
fn try_it_answer(app: AppHandle, session: u64, found: bool) {
    let state = app.state::<AppState>();
    let words = {
        let mut slot = state.try_it.lock().unwrap();
        let Some(reading) = *slot else { return };
        if reading.session != session {
            return;
        }
        if !found {
            *slot = None; // nothing marks it: its words stay with the panel
        }
        reading.words
    };
    if state.highlight_generation.load(Ordering::SeqCst) != session {
        return;
    }
    for answer in try_it::answer_states(found, words) {
        let _ = app.emit_to("panel", "highlight-state", HighlightEvent { session, state: answer });
    }
}

/// The panel's new size (it follows what it shows, the bar or the full panel): it's resized keeping its bottom edge
/// when it was placed growing up (a bottom corner, above the text), else its top; its right edge in a right corner, else
/// its left; and kept inside its screen's usable area. `bar`: it shows the bar, whose size is kept for the next reading
/// in the app.
#[tauri::command]
fn fit_panel(app: AppHandle, width: f64, height: f64, bar: bool) {
    if bar {
        *app.state::<AppState>().bar_size.lock().unwrap() = (width, height);
    }
    let Some(panel) = window(&app, "panel") else { return };
    let (Ok(scale), Ok(position), Ok(size)) = (panel.scale_factor(), panel.outer_position(), panel.inner_size()) else { return };
    let (x, y) = (position.x as f64 / scale, position.y as f64 / scale);
    let old_size = (size.width as f64 / scale, size.height as f64 / scale);
    let (_, work_area) = display_at(&app, x + old_size.0 / 2.0, y);
    let state = app.state::<AppState>();
    let (grows_up, grows_left) = (state.panel_grows_up.load(Ordering::SeqCst), state.panel_grows_left.load(Ordering::SeqCst));
    let (fitted_x, fitted_y) = placement::resized((x, y), old_size, (width, height), grows_up, grows_left, work_area);
    let _ = panel.set_size(LogicalSize::new(width, height));
    // Always placed again, even where it was: on macOS a resize keeps the window's bottom edge (AppKit's setContentSize,
    // through tao 0.37), so without this a panel in a top corner grows up and off the screen.
    let _ = panel.set_position(LogicalPosition::new(fitted_x, fitted_y));
}

/// The global-shortcut plugin, as the shortcut registry takes it.
struct GlobalKeys<'a>(&'a AppHandle);

impl shortcuts::Keys for GlobalKeys<'_> {
    fn register(&self, keys: &str) -> Result<(), String> {
        let shortcut = Shortcut::from_str(keys).map_err(|err| err.to_string())?;
        self.0.global_shortcut().register(shortcut).map_err(|err| err.to_string())
    }

    fn unregister(&self, keys: &str) {
        if let Ok(shortcut) = Shortcut::from_str(keys) {
            let _ = self.0.global_shortcut().unregister(shortcut);
        }
    }
}

/// `settings` as the windows get them, with the shortcuts that are unavailable.
fn shown(state: &AppState, settings: Settings) -> Shown {
    Shown { settings, unavailable: state.shortcuts.lock().unwrap().unavailable() }
}

/// The menu-bar items for the two shortcuts: each with its keys, or saying it's unavailable. Posted to the main thread
/// (run there and then if this is it), with no lock held.
fn show_shortcuts(app: &AppHandle, shown: &Shown) {
    // The menu bar icon says so too when another app has a shortcut's keys.
    let taken = shown.unavailable.first().map(|action| shortcuts::label(shown.settings.shortcuts.keys(*action)));
    change_tray(app, |inputs| inputs.unavailable = taken);
    let state = app.state::<AppState>();
    let items = [(state.read_item.clone(), Action::ReadSelection), (state.pick_item.clone(), Action::PickFromScreen)]
        .map(|(item, action)| (item, shortcuts::menu_item(action, &shown.settings.shortcuts, &shown.unavailable)));
    let _ = app.run_on_main_thread(move || {
        for (item, (text, keys)) in items {
            let _ = item.set_text(text);
            let _ = item.set_accelerator(keys);
        }
    });
}

/// Register the shortcuts that aren't: at launch, when Settings or setup stops recording one, and when either closes. One another app has is
/// unavailable: the log says why, and the menu, Settings and setup say so. Main thread only (as `update_settings`): it holds
/// the settings and shortcuts locks while the shortcut plugin runs on the main thread, which elsewhere would wait on them.
fn register_shortcuts(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let (lines, changed, shown) = {
        let settings = state.settings.lock().unwrap();
        let mut registry = state.shortcuts.lock().unwrap();
        let before = registry.unavailable();
        let lines = registry.register_all(&settings.shortcuts, &GlobalKeys(app));
        let unavailable = registry.unavailable();
        (lines, unavailable != before, Shown { settings: settings.clone(), unavailable })
    };
    for line in lines {
        log_detail(app, &line);
    }
    if changed {
        show_shortcuts(app, &shown);
        let _ = app.emit("settings-changed", shown);
    }
}

/// Settings or setup is recording a shortcut: both are unregistered, so pressing one is recorded rather than run. They
/// come back with resume_shortcuts when it stops, or when Settings or setup closes.
#[tauri::command]
fn pause_shortcuts(app: AppHandle, state: State<AppState>) {
    state.shortcuts.lock().unwrap().pause(&GlobalKeys(&app));
}

#[tauri::command]
fn resume_shortcuts(app: AppHandle) {
    register_shortcuts(&app);
}

#[tauri::command]
fn get_settings(state: State<AppState>) -> Shown {
    let settings = state.settings.lock().unwrap().clone();
    shown(&state, settings)
}

/// Why a change in Settings couldn't be applied: in plain words, the problem it was logged as, if it can be
/// reported, and the settings kept.
#[derive(Debug, Serialize)]
struct Refusal {
    error: String,
    problem: Option<ProblemId>,
    settings: Box<Shown>,
}

/// Change the settings under their lock, held for the whole change so that two changes can't interleave and undo each
/// other: `change` gets the settings as they are, and gives what to keep and what to answer.
fn change_settings<T>(settings: &Mutex<Settings>, change: impl FnOnce(&Settings) -> (Settings, T)) -> T {
    let mut held = settings.lock().unwrap();
    let (kept, answer) = change(&held);
    *held = kept;
    answer
}

/// Save `next`, applying what changed: shortcuts are re-registered (a key that can't be registered keeps the
/// old one and returns an error), a new device restarts the engine, and launch at login is turned on or off.
#[tauri::command]
fn update_settings(app: AppHandle, state: State<AppState>, next: Settings) -> Result<Shown, Refusal> {
    let next = next.checked();
    let (previous, saved, problem) = change_settings(&state.settings, |previous| {
        let mut saved = next.clone();
        let mut problem = None;
        // The other shortcut's keys (with both registered, macOS refused the second; while recording they're paused,
        // so it can't).
        let (shortcuts, refused) = settings::without_same_keys(&previous.shortcuts, &next.shortcuts);
        saved.shortcuts = shortcuts;
        if refused {
            problem = Some(("Both shortcuts can't be the same. Choose another one.".to_string(), None));
        }
        {
            let mut registry = state.shortcuts.lock().unwrap();
            for action in Action::BOTH {
                let (old, new) = (previous.shortcuts.keys(action), saved.shortcuts.keys(action));
                if old == new {
                    continue;
                }
                if let Err(err) = registry.change(action, new, &GlobalKeys(&app)) {
                    log_detail(&app, &format!("Couldn't register the shortcut {new}: {err}"));
                    problem = Some((shortcuts::taken_by_another_app(new), None));
                    saved.shortcuts.set(action, old.to_string());
                }
            }
        }
        if previous.launch_at_login != next.launch_at_login {
            let autostart = app.autolaunch();
            let result = if next.launch_at_login { autostart.enable() } else { autostart.disable() };
            if let Err(err) = result {
                let shown = "Couldn't change launch at startup. Try again.";
                let id = note_problem(&app, Kind::LaunchAtLogin, shown, &format!("Couldn't change launch at startup: {err}"));
                problem = Some((shown.to_string(), id));
                saved.launch_at_login = previous.launch_at_login;
            }
        }
        save_settings(&app, &saved);
        (saved.clone(), (previous.clone(), saved, problem))
    });
    let shown = shown(&state, saved.clone());
    if previous.shortcuts != saved.shortcuts {
        show_shortcuts(&app, &shown);
    }
    // Taken at the engine's next start: it only decides what the engine warms up first.
    if previous.voice != saved.voice {
        state.engine.set_voice(&saved.voice);
    }
    if previous.device != saved.device {
        restart_engine_in_background(&app);
    }
    if saved.check_for_updates && !previous.check_for_updates {
        check_for_updates_in_background(&app, false);
    }
    if previous.highlight != saved.highlight {
        // A reading under way takes the new style at once; turned off, its highlight ends and the panel goes full.
        if saved.highlight.enabled {
            if let Some(session) = state.highlight.lock().unwrap().as_ref() {
                session.style(&saved.highlight);
            }
        } else {
            end_highlight_telling(&app, "turned off in Settings");
        }
    }
    let _ = app.emit("settings-changed", shown.clone());
    match problem {
        Some((error, problem)) => Err(Refusal { error, problem, settings: Box::new(shown) }),
        None => Ok(shown),
    }
}

/// Which permissions the helper has, telling the menu-bar icon whether Accessibility is allowed.
fn check_permissions(app: &AppHandle) -> Result<Permissions, HelperFailure> {
    let checked = run_helper::<Permissions>(app, &["permissions"], helper::PERMISSIONS_FAILED, Kind::HelperPermissions);
    // Not checked: no permission state shown.
    let allowed = checked.as_ref().ok().map(|permissions| permissions.accessibility);
    change_tray(app, |inputs| inputs.accessibility = allowed);
    checked
}

/// Which permissions the helper has (async: it runs the helper, off the main thread).
#[tauri::command(async)]
fn permissions(app: AppHandle) -> Result<Permissions, HelperFailure> {
    check_permissions(&app)
}

/// Open System Settings at the pane for `code` ("accessibility" or "screen-recording").
#[tauri::command]
fn open_permission_settings(code: String) {
    let pane = if code == "screen-recording" { "Privacy_ScreenCapture" } else { "Privacy_Accessibility" };
    let url = format!("x-apple.systempreferences:com.apple.preference.security?{pane}");
    let _ = std::process::Command::new("open").arg(url).status();
}

/// The picker's answer: a box in the picker window's points, or None when it was cancelled.
#[tauri::command]
fn picker_done(app: AppHandle, rect: Option<Rect>) {
    let asked = now_ms();
    // The reading pick_from_screen began (or a new one, should the picker answer twice); it ends with this work.
    let picked = app.state::<AppState>().picking.lock().unwrap().take();
    // A late cancel (the picker blurred after its pick ended): nothing is open to cancel.
    if rect.is_none() && picked.is_none() {
        return;
    }
    let (reading, raised) = match picked {
        Some((reading, raised)) => (Some(reading), Some(raised)),
        None => (None, None),
    };
    let reading = reading.or_else(|| begin_reading(&app));
    let Some(picker) = window(&app, "picker") else { return };
    let origin = picker
        .outer_position()
        .ok()
        .zip(picker.scale_factor().ok())
        .map(|(p, scale)| (p.x as f64 / scale, p.y as f64 / scale))
        .unwrap_or((0.0, 0.0));
    let _ = picker.hide();
    let (Some(rect), Some(reading)) = (rect, reading) else {
        // Cancelled, or a reading is under way already.
        bring_panel_back(&app);
        return;
    };
    let area = Rect { x: origin.0 + rect.x, y: origin.1 + rect.y, width: rect.width, height: rect.height };
    thread::spawn(move || {
        let _reading = reading;
        let _raised = raised; // lowered when this capture has been read, or has failed
        thread::sleep(Duration::from_millis(150)); // let the overlay leave the screen before capturing it
        let fast = wait_for_recognition(&app);
        let args = helper::capture_args(&area, fast);
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        match run_helper::<Capture>(&app, &args, helper::SCREEN_FAILED, Kind::HelperScreen) {
            Ok(capture) => {
                // A safety net only, now that a pick waits for the warm-up: said each time, for that pick.
                if capture.fell_back {
                    log_detail(&app, "Pick from screen: accurate text recognition didn't answer in 5 s; used fast recognition for this pick");
                }
                end_highlight(&app);
                // Highlighted on the screen, where text recognition saw the words, when it gave their rectangles.
                let session = if capture.words.is_empty() { None } else { new_highlight(&app, &capture.text) };
                read_in_panel(&app, capture.text, "Screen".into(), "No text found", session, Some(asked));
                if let Some(session) = session {
                    start_highlight(&app, session, |settings| screen_start_line(area, &capture.words, settings));
                }
            }
            Err(error) => report(&app, error),
        }
    });
}

/// What the panel says while a pick waits for the text recognition to get ready.
const WAITING_FOR_RECOGNITION: &str = "Getting ready to read the screen (first time only)…";

/// Warm up the accurate text recognition in the background (recognition.rs), unless a warm-up is running or done: at
/// launch, and at a pick after one timed out or failed. Nothing shows, whatever happens, and nothing is kept to
/// report: the log says how it went (every launch, with its time), and a pick that finds it not ready waits for it.
fn warm_recognition(app: &AppHandle) {
    let state = app.state::<AppState>();
    if !state.recognition.begin() {
        return;
    }
    let helper = state.paths.helper.clone();
    let app = app.clone();
    thread::spawn(move || {
        let started = Instant::now();
        let answer = helper::run_within::<Warm>(&helper, &["warm-recognition"], helper::WARM_LIMIT)
            .map(|warm| warm.seconds)
            .map_err(|error| match error {
                HelperError::Failed { error } | HelperError::Permission { error, .. } => error,
            });
        let (outcome, said) = recognition::outcome(answer, started.elapsed(), helper::WARM_LIMIT);
        app.state::<AppState>().recognition.finish(outcome);
        log_detail(&app, &said);
    });
}

/// Before a pick reads the screen, the text recognition must be ready: until macOS has prepared the accurate pass, it
/// would be stopped after 5 s for the fast one, whose text is jumbled and whose highlight is loose. So the pick starts
/// a warm-up if none is running or done, and while one runs, the panel says so and the pick waits for it, up to
/// PICK_WAIT. Still not ready, it reads with the fast pass (true), and the warm-up goes on for the next pick.
fn wait_for_recognition(app: &AppHandle) -> bool {
    warm_recognition(app);
    let state = app.state::<AppState>();
    if state.recognition.state() != Warmth::Warming {
        return false;
    }
    show_panel(app, false);
    let _ = app.emit_to("panel", "waiting", WAITING_FOR_RECOGNITION);
    let fast = state.recognition.wait(helper::PICK_WAIT) == Warmth::Warming;
    if fast {
        log_detail(app, "Pick from screen: text recognition still wasn't ready after 60 s; used fast recognition for this pick");
    }
    // The panel would show in the picture of the screen: away again (the reading brings it back), and off the screen.
    if let Some(panel) = window(app, "panel") {
        let _ = panel.hide();
    }
    thread::sleep(Duration::from_millis(150));
    fast
}

// MARK: - start-up

/// What Settings shows about updates; "update-state" events bring the changes.
#[tauri::command]
fn update_state(updates: State<Updates>) -> UpdateState {
    updates.state()
}

fn check_for_updates_in_background(app: &AppHandle, by_hand: bool) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move { updates::check(&app, by_hand).await });
}

/// Settings' "Check now".
#[tauri::command]
fn check_for_updates(app: AppHandle) {
    check_for_updates_in_background(&app, true);
}

/// Settings' "Update and restart": downloads and installs the update found, then restarts once nothing is read aloud.
#[tauri::command]
fn install_update(app: AppHandle, state: State<AppState>) {
    let bundle = std::env::current_exe().ok().and_then(|exe| exe.ancestors().nth(3).map(Path::to_path_buf)).unwrap_or_default();
    let (paths, engine) = (state.paths.clone(), state.engine.clone());
    tauri::async_runtime::spawn(async move { updates::install(&app, &bundle, paths, engine).await });
}

/// The `.app` the executable runs from (`X.app/Contents/MacOS/exe`), or None when it isn't in one (a test build).
fn app_bundle(exe: &Path) -> Option<PathBuf> {
    let macos = exe.parent()?;
    let contents = macos.parent()?;
    let bundle = contents.parent()?;
    let named = |path: &Path, name: &str| path.file_name().is_some_and(|n| n == name);
    (named(macos, "MacOS") && named(contents, "Contents") && bundle.extension().is_some_and(|e| e == "app")).then(|| bundle.to_path_buf())
}

/// Why an uninstall can't go ahead: the plain sentence the user sees, and the technical reason for the log.
#[derive(Debug, PartialEq)]
struct UninstallRefusal {
    user: &'static str,
    detail: String,
}

const UNINSTALL_FAILED: &str = "Couldn't uninstall Voisynk. Try again.";
const UNINSTALL_MOVE_FIRST: &str = "Move Voisynk to Applications, open it from there, then try again.";

impl UninstallRefusal {
    fn failed(detail: String) -> Self {
        Self { user: UNINSTALL_FAILED, detail }
    }
}

/// Why this app can't be uninstalled by the script, or Ok: it must be named Voisynk*.app (the script refuses anything
/// else), and not be a translocated copy (a quarantined app opened from the disk image or Downloads without moving it),
/// which the user can fix by moving the app to Applications.
fn check_uninstallable(bundle: &Path) -> Result<(), UninstallRefusal> {
    if bundle.to_string_lossy().contains("/AppTranslocation/") {
        return Err(UninstallRefusal { user: UNINSTALL_MOVE_FIRST, detail: format!("{} is a translocated copy", bundle.display()) });
    }
    let name = bundle.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if !(name.starts_with("Voisynk") && name.ends_with(".app")) {
        return Err(UninstallRefusal::failed(format!("{} isn't named Voisynk*.app", bundle.display())));
    }
    Ok(())
}

/// What the uninstall script is given: wait for this process (the app) to quit, then remove the app at `app`.
fn uninstall_args(pid: u32, app: &Path) -> Vec<String> {
    vec!["--after".to_string(), pid.to_string(), app.to_string_lossy().into_owned()]
}

/// A test build's Uninstall: the script's dry run, which changes nothing, and what it said. Err: why it couldn't say.
fn uninstall_dry_run() -> Result<String, String> {
    let script = repo_dir().join("apps/desktop/src-tauri/resources/uninstall.sh");
    let output = std::process::Command::new("/bin/bash")
        .arg(&script)
        .args(["--dry-run", "/Applications/Voisynk.app"])
        .stdin(std::process::Stdio::null())
        .output()
        .map_err(|err| format!("Couldn't run {}: {err}", script.display()))?;
    let said = format!("{}{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr));
    if output.status.success() { Ok(said) } else { Err(format!("{} exited with {}:\n{said}", script.display(), output.status)) }
}

/// Everything the packaged uninstall needs and can check before anything changes: the script's copy out of the app (the
/// app moves to the Trash while it runs), and the app's bundle.
fn prepare_uninstall(app: &AppHandle) -> Result<(PathBuf, PathBuf), UninstallRefusal> {
    let script = app
        .path()
        .resource_dir()
        .map_err(|err| UninstallRefusal::failed(format!("No resources folder: {err}")))?
        .join("uninstall.sh");
    let exe = std::env::current_exe()
        .and_then(|exe| exe.canonicalize())
        .map_err(|err| UninstallRefusal::failed(format!("No executable path: {err}")))?;
    let bundle = app_bundle(&exe).ok_or_else(|| UninstallRefusal::failed(format!("{} isn't inside an app", exe.display())))?;
    check_uninstallable(&bundle)?;
    let copy = std::env::temp_dir().join("voisynk-uninstall.sh");
    std::fs::copy(&script, &copy)
        .map_err(|err| UninstallRefusal::failed(format!("Couldn't copy {} to {}: {err}", script.display(), copy.display())))?;
    Ok((copy, bundle))
}

/// Starts the script, to outlive this app.
fn spawn_uninstall(copy: &Path, bundle: &Path) -> Result<(), String> {
    std::os::unix::process::CommandExt::process_group(
        std::process::Command::new("/bin/bash")
            .arg(copy)
            .args(uninstall_args(std::process::id(), bundle))
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null()),
        0,
    )
    .spawn()
    .map(|_| ())
    .map_err(|err| format!("Couldn't start {}: {err}", copy.display()))
}

/// An uninstall is under way (the app is quitting): a second ask does nothing.
static UNINSTALLING: AtomicBool = AtomicBool::new(false);

/// Settings' "Uninstall": starts the uninstall script to outlive the app, turns Launch at Startup off (a backstop: the
/// script removes the LaunchAgent itself), then quits (the script waits for that, and removes the app and everything it
/// saved). An Err is one of the plain sentences the user sees. A test build only lists what it would remove.
#[tauri::command]
fn uninstall(app: AppHandle) -> Result<(), String> {
    if UNINSTALLING.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    if tauri::is_dev() {
        match uninstall_dry_run() {
            Ok(said) => log_detail(&app, &format!("Uninstall (test build): nothing removed; it would remove:\n{said}")),
            Err(err) => log_detail(&app, &format!("Uninstall (test build): {err}")),
        }
        app.exit(0);
        return Ok(());
    }
    let started = prepare_uninstall(&app).and_then(|(copy, bundle)| {
        // Started first: a failed uninstall keeps Launch at Startup.
        spawn_uninstall(&copy, &bundle).map_err(|err| {
            let _ = std::fs::remove_file(&copy);
            UninstallRefusal::failed(err)
        })
    });
    if let Err(refusal) = started {
        log_detail(&app, &format!("Couldn't uninstall: {}", refusal.detail));
        UNINSTALLING.store(false, Ordering::SeqCst);
        return Err(refusal.user.to_string());
    }
    if let Err(err) = app.autolaunch().disable() {
        log_detail(&app, &format!("Couldn't turn off launch at startup before uninstalling: {err}"));
    }
    log_detail(&app, "Uninstalling: Voisynk quits, then the uninstall script removes it");
    app.exit(0);
    Ok(())
}

/// A window (the panel, also when setup's Try it reads) started or stopped reading aloud: an installed update waits for
/// every window to stop, and the menu-bar icon moves while any is speaking.
#[tauri::command]
fn set_playing(app: AppHandle, window: WebviewWindow, playing: bool) {
    updates::set_playing(&app, window.label(), playing);
    tray_motion::report(&app, window.label(), playing);
}

fn load_settings(app: &AppHandle) -> Settings {
    let stored = app.store(settings::FILE).ok().and_then(|store| store.get(settings::KEY));
    settings::from_stored(stored)
}

fn save_settings(app: &AppHandle, settings: &Settings) {
    if let Ok(store) = app.store(settings::FILE) {
        store.set(settings::KEY, serde_json::to_value(settings).unwrap_or_default());
        let _ = store.save();
    }
}

/// Whether setup (the welcome window) shows at this launch: settings::setup_at_launch, writing the setup key the first
/// time. A settings file that can't be opened counts as no key, so a first launch still shows setup.
fn setup_shows(app: &AppHandle, first_run: bool) -> bool {
    let store = app.store(settings::FILE).ok();
    let stored = store.as_ref().and_then(|store| store.get(settings::SETUP_KEY));
    let (shows, write) = settings::setup_at_launch(stored.as_ref(), first_run);
    if let (Some(store), Some(value)) = (store, write) {
        store.set(settings::SETUP_KEY, value);
        if let Err(err) = store.save() {
            log_detail(app, &format!("Couldn't save setup's state at launch: {err}"));
        }
    }
    shows
}

/// Finish or Done in setup: it doesn't show at the next launch. If that can't be saved, it's logged, and setup shows
/// again next time. Either way it's over for this run, so a missing Accessibility now turns the icon's dot orange, and
/// the window hides, with its Dock icon (setup_window_shown).
#[tauri::command]
fn finish_setup(app: AppHandle) {
    match app.store(settings::FILE) {
        Ok(store) => {
            store.set(settings::SETUP_KEY, "finished");
            if let Err(err) = store.save() {
                log_detail(&app, &format!("Couldn't save that setup is finished: {err}"));
            }
        }
        Err(err) => log_detail(&app, &format!("Couldn't open the settings file to save that setup is finished: {err}")),
    }
    change_tray(&app, |inputs| inputs.setup_finished = true);
    if let Some(w) = window(&app, "welcome") {
        let _ = w.hide();
    }
    end_try_it(&app);
    setup_window_shown(&app, false);
}

/// The menu's top line and the separator under it: in the menu only while tray_status gives a line.
struct TrayMenu {
    menu: Menu<Wry>,
    line: MenuItem<Wry>,
    separator: PredefinedMenuItem<Wry>,
}

/// What the menu-bar icon's state is worked out from (tray_status), and what it shows now.
#[derive(Default)]
struct TrayInputs {
    /// None until the engine's first status.
    engine: Option<EngineStatus>,
    update: UpdateState,
    /// None until the helper has said, or when it couldn't.
    accessibility: Option<bool>,
    /// The label of a shortcut another app has the keys of (the first, if both), or None.
    unavailable: Option<String>,
    /// Whether setup is finished: until then Accessibility doesn't count, since setup's Permissions step asks for it.
    /// False until the launch's setup decision (setup_shows), true after it when setup doesn't show, or once it's
    /// finished (finish_setup).
    setup_finished: bool,
    shown: TrayStatus,
}

/// Change the icon's inputs with `change`, and show what it then says if that's different. The task posted to the
/// main thread shows the newest status when it runs, not the one worked out here, so the order tasks run in doesn't
/// matter: the last one leaves the newest status showing. The lock is let go before posting, since posting from the
/// main thread runs the task at once and it takes the lock again.
fn change_tray(app: &AppHandle, change: impl FnOnce(&mut TrayInputs)) {
    let Some(state) = app.try_state::<Mutex<TrayInputs>>() else { return };
    let mut inputs = state.lock().unwrap();
    change(&mut inputs);
    let engine = inputs.engine.as_ref().unwrap_or(&EngineStatus::Starting);
    let next = tray_status::tray_status(engine, &inputs.update, inputs.accessibility, inputs.unavailable.as_deref(), inputs.setup_finished);
    if next == inputs.shown {
        return;
    }
    inputs.shown = next;
    drop(inputs);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let latest = handle.state::<Mutex<TrayInputs>>().lock().unwrap().shown.clone();
        show_tray_status(&handle, &latest);
    });
}

/// Show `status`: the menu's top line (added at the top, or removed), the icon's tooltip, and its dot. Main thread.
fn show_tray_status(app: &AppHandle, status: &TrayStatus) {
    let Some(tray_menu) = app.try_state::<TrayMenu>() else { return };
    let shown = tray_menu.menu.get("status-line").is_some();
    match &status.line {
        Some(line) => {
            let _ = tray_menu.line.set_text(&line.text);
            let _ = tray_menu.line.set_enabled(line.action != LineAction::None);
            if !shown {
                let _ = tray_menu.menu.insert_items(&[&tray_menu.line, &tray_menu.separator], 0);
            }
        }
        None if shown => {
            let _ = tray_menu.menu.remove(&tray_menu.line);
            let _ = tray_menu.menu.remove(&tray_menu.separator);
        }
        None => {}
    }
    if let Some(tray) = app.tray_by_id("voisynk") {
        let _ = tray.set_tooltip(Some(status.tooltip()));
        // No status item (or button layer) for the dot: the top line still says it. Logged once.
        static DOT_MISSING: AtomicBool = AtomicBool::new(false);
        if !menu_dot::show(&tray, status.dot) && status.dot.is_some() && !DOT_MISSING.swap(true, Ordering::SeqCst) {
            log_detail(app, "Couldn't put the dot on the menu bar icon: it has no status item, or its button no layer");
        }
    }
}

/// The top line clicked: what it offers (tray_status's LineAction), going by the newest worked-out state (`shown`),
/// which may be newer than the line on screen if a change hasn't been shown yet.
fn top_line_clicked(app: &AppHandle) {
    let action = app.state::<Mutex<TrayInputs>>().lock().unwrap().shown.line.as_ref().map(|line| line.action);
    match action {
        Some(LineAction::OpenSettings(tab)) => open_settings(app, Some(tab)),
        Some(LineAction::Restart) => restart_engine_requested(app),
        _ => {}
    }
}

/// The menu-bar icon and its menu; returns the two items that show the shortcuts (Read selection, Pick from screen).
/// What the icon says (its dot, the top line, the tooltip) follows the engine, the update and Accessibility.
fn create_tray(app: &AppHandle, keys: &settings::Shortcuts) -> tauri::Result<(MenuItem<Wry>, MenuItem<Wry>)> {
    let read = MenuItem::with_id(app, "read-selection", "Read selection", true, Some(keys.read_selection.as_str()))?;
    let pick = MenuItem::with_id(app, "pick-from-screen", "Pick from screen", true, Some(keys.pick_from_screen.as_str()))?;
    let clipboard = MenuItem::with_id(app, "read-clipboard", "Read clipboard", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "open-settings", "Settings…", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Voisynk", true, None::<&str>)?;
    let separator = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(app, &[&read, &pick, &clipboard, &separator()?, &settings, &separator()?, &quit])?;
    // Only in a test build (VOISYNK_TEST_CRASH set when it's built: build.rs): a way to check the crash report.
    #[cfg(voisynk_test_crash)]
    menu.append(&MenuItem::with_id(app, "test-crash", "Crash Voisynk (test build)", true, None::<&str>)?)?;
    app.manage(TrayMenu {
        menu: menu.clone(),
        line: MenuItem::with_id(app, "status-line", "", false, None::<&str>)?,
        separator: separator()?,
    });
    app.manage(Mutex::new(TrayInputs::default()));
    app.manage(Mutex::new(tray_motion::Motion::default()));

    // Shown above Settings… only while there's an update to install.
    let update = MenuItem::with_id(app, "update", "", true, None::<&str>)?;
    let (shown_menu, handle) = (menu.clone(), app.clone());
    app.listen_any("update-state", move |event| {
        let Ok(state) = serde_json::from_str::<UpdateState>(event.payload()) else { return };
        change_tray(&handle, |inputs| inputs.update = state.clone());
        let (menu, item) = (shown_menu.clone(), update.clone());
        let _ = handle.run_on_main_thread(move || {
            let shown = menu.get("update").is_some();
            match state.menu_label() {
                Some(label) => {
                    let _ = item.set_text(label);
                    if let (false, Ok(items)) = (shown, menu.items()) {
                        // Just above Settings…, wherever that is (the top line moves it down while it shows); at the
                        // end if it isn't there.
                        let at = items.iter().position(|item| item.id().as_ref() == "open-settings").unwrap_or(items.len());
                        let _ = menu.insert(&item, at);
                    }
                }
                None if shown => {
                    let _ = menu.remove(&item);
                }
                None => {}
            }
        });
    });

    let handle = app.clone();
    app.listen_any("engine-status", move |event| {
        if let Ok(status) = serde_json::from_str::<EngineStatus>(event.payload()) {
            change_tray(&handle, |inputs| inputs.engine = Some(status));
        }
    });

    TrayIconBuilder::with_id("voisynk")
        .icon(tray_motion::image(tray_motion::Frame::Idle))
        .icon_as_template(true)
        .tooltip("Voisynk")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "status-line" => top_line_clicked(app),
            "read-selection" => read_selection(app.clone()),
            "pick-from-screen" => pick_from_screen(app),
            "read-clipboard" => read_clipboard(app),
            "open-settings" => open_settings(app, None),
            "update" => open_settings(app, Some(SettingsTab::Updates)),
            "quit" => app.exit(0),
            #[cfg(voisynk_test_crash)]
            "test-crash" => panic!("A test crash, asked for from the menu"),
            _ => {}
        })
        .build(app)?;
    Ok((read, pick))
}

pub fn run() {
    let builder = tauri::Builder::default()
        // First: launched while Voisynk runs (from Finder, Spotlight or the login item), this copy tells the running
        // one, which opens setup or Settings (open_voisynk), and quits before it writes its running note, opens the log or starts an engine.
        // If it can't reach the running copy, it starts as usual.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| open_voisynk(app)))
        .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(on_shortcut).build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build());
    // The panel as an NSPanel (make_panel): macOS only.
    #[cfg(target_os = "macos")]
    let builder = builder.plugin(tauri_nspanel::init());
    builder
        .invoke_handler(tauri::generate_handler![
            engine_status,
            restart_engine,
            repair_engine,
            log_note,
            log_problem,
            report_preview,
            send_report,
            open_report,
            get_settings,
            update_settings,
            pause_shortcuts,
            resume_shortcuts,
            permissions,
            open_permission_settings,
            picker_done,
            highlight_word,
            highlight_end,
            fit_panel,
            update_state,
            check_for_updates,
            install_update,
            uninstall,
            set_playing,
            finish_setup,
            try_it_answer,
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory); // menu bar only: no Dock icon

            let handle = app.handle().clone();
            // First, before anything writes to the log: did the last run quit normally, and where did its log end?
            let paths = app_paths(&handle);
            report::catch_panics(paths.data.clone());
            let running = report::Running::begin(&paths.data);
            let last_log = engine::log_before_open(&paths.log, engine::LOG_LIMIT);
            let last_log_meta = std::fs::metadata(&last_log).ok();
            let last_log_end = last_log_meta.as_ref().map_or(0, |meta| meta.len());
            let last_log_written = last_log_meta.and_then(|meta| meta.modified().ok());
            app.manage(Updates::default());
            let settings = load_settings(&handle);
            let panel_problems = create_windows(&handle)?;
            let (read_item, pick_item) = create_tray(&handle, &settings.shortcuts)?;
            let reports = Arc::new(Reports::new(report::Dsn::built_in()));
            let engine = Engine::new(handle.clone(), engine_install(&paths), window_origin(), &paths.log, reports.clone());
            // What's missing from the app, for the log (the windows say "Part of Voisynk is missing").
            for (part, found) in [("voisynk-mac (the macOS helper)", &paths.helper), ("uv", &paths.uv)] {
                if let Err(error) = found {
                    engine.note(&format!("── Not found: {part}: {error} ──"));
                }
            }
            // The panel or the picker stayed an ordinary window (the panel's menus need a second click, the picker
            // activates Voisynk): why, now that the log is open.
            for problem in panel_problems {
                engine.note(&format!("── {problem} ──"));
            }
            // Reports clicked Send on earlier and not sent yet go now, or once the Mac is online.
            let outbox = Outbox::new(paths.data.join("reports"));
            // Even in a build that can't send: reports an earlier build kept still expire after 30 days.
            outbox.tidy(std::time::SystemTime::now());
            let sender = reports.dsn.clone().map(|dsn| {
                let log = handle.clone();
                report::start_sender(outbox.clone(), dsn, handle.package_info().version.to_string(), move |line| log_detail(&log, line))
            });
            // It ended some other way: ask whether to report it (only a build with the Sentry key keeps the problem).
            // `tauri dev` ends without a normal quit at every Ctrl+C and rebuild: there, only a panic is asked about.
            let crashed = running.crashed.filter(|_| !tauri::is_dev() || paths.data.join("crash.json").exists());
            let crash = crashed.and_then(|started| report::keep_crash(&reports, &paths.data, started, last_log, last_log_end, last_log_written));
            app.manage(AppState {
                paths,
                engine: engine.clone(),
                settings: Mutex::new(settings.clone()),
                reading: AtomicBool::new(false),
                engine_request: Arc::new(AtomicBool::new(false)),
                picking: Mutex::new(None),
                pick_flag: pick_flag::PickFlag::default(),
                panel_away: AtomicBool::new(false),
                wake: Mutex::new(None),
                highlight: Mutex::new(None),
                highlight_generation: AtomicU64::new(0),
                try_it: Mutex::new(None),
                panel_grows_up: AtomicBool::new(false),
                panel_grows_left: AtomicBool::new(false),
                recognition: Recognition::new(),
                bar_size: Mutex::new(BAR_SIZE),
                shortcuts: Mutex::new(Registry::default()),
                read_item,
                pick_item,
                reports,
                outbox,
                sender,
                versions: OnceLock::new(),
                report_open: Mutex::new(None),
                running,
            });
            if let Some(crash) = crash {
                show_report(&handle, crash);
            }

            register_shortcuts(&handle);
            // The text recognition gets ready in the background, so a pick from screen needn't wait for it (on a first
            // install, macOS prepares it while setup shows).
            warm_recognition(&handle);
            // Chromium browsers are asked for their Accessibility tree as they come to the front, so the first reading
            // in one is placed.
            match &handle.state::<AppState>().paths.helper {
                Ok(helper) => {
                    let noting = handle.clone();
                    match browser_wake::start(helper, move |note| log_detail(&noting, &note)) {
                        Ok(input) => *handle.state::<AppState>().wake.lock().unwrap() = Some(input),
                        Err(err) => log_detail(&handle, &err),
                    }
                }
                Err(_) => {} // the missing helper is noted above
            }
            // Whether Accessibility is allowed, for the menu-bar icon: the helper says, off the main thread (unless
            // it's missing, already noted above).
            if handle.state::<AppState>().paths.helper.is_ok() {
                let check = handle.clone();
                thread::spawn(move || {
                    let _ = check_permissions(&check);
                });
            }
            // Setup (the welcome window) shows at each launch until it's finished; the voice's setup starts with the
            // engine either way.
            let setup_showing = setup_shows(&handle, engine.first_run());
            // Before the engine starts: the icon goes by it from the voice's first status.
            change_tray(&handle, |inputs| inputs.setup_finished = !setup_showing);
            if setup_showing {
                show_setup(&handle);
            } else {
                spend_launch_activation(&handle);
            }
            engine.set_voice(&settings.voice);
            engine.start(&settings.device);
            updates::check_regularly(&handle, |app| app.state::<AppState>().settings.lock().unwrap().check_for_updates);
            Ok(())
        })
        .on_window_event(|window, event| {
            // A pause outlives no window: Settings or setup closing while it records a shortcut brings them back.
            if matches!(window.label(), "settings" | "welcome") && matches!(event, WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed) {
                register_shortcuts(window.app_handle());
            }
            // Closing a window hides it: the app keeps running in the menu bar.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                if window.label() == "panel" {
                    end_highlight(window.app_handle());
                }
                if window.label() == "welcome" {
                    end_try_it(window.app_handle());
                    setup_window_shown(window.app_handle(), false);
                }
                if window.label() == "picker" {
                    // A closed picker ends its reading, as cancelling does.
                    if let Some(state) = window.try_state::<AppState>() {
                        let held = state.picking.lock().unwrap().take();
                        drop(held);
                    }
                    bring_panel_back(window.app_handle());
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Voisynk")
        .run(|app, event| match event {
            // Its Dock icon clicked, or opened again from Finder or Spotlight: macOS tells the running copy instead of
            // starting another.
            // During a pick from the screen, Settings would come in front of the text being picked (macOS sends a
            // reopen when its screen-capture prompt is allowed): a line in the log instead.
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } if app.state::<AppState>().pick_flag.is_raised() => {
                log_detail(app, "Voisynk was opened again during a pick from the screen; Settings not shown");
            }
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => open_voisynk(app),
            RunEvent::Exit => {
                app.state::<AppState>().running.end(); // a normal quit: the next launch won't ask about a crash
                updates::cancel(app); // first: stopping the engine can take seconds
                end_highlight(app);
                app.state::<AppState>().engine.shutdown();
                updates::shutdown(app);
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The permissions of a capability that `keep` accepts, sorted.
    fn permissions_of(capability: &str, keep: impl Fn(&str) -> bool) -> Vec<String> {
        let json: serde_json::Value = serde_json::from_str(capability).unwrap();
        let mut found: Vec<String> = json["permissions"].as_array().unwrap().iter().filter_map(|p| p.as_str()).filter(|p| keep(p)).map(String::from).collect();
        found.sort();
        found
    }

    /// The app's commands each window's capability allows (core:… permissions left out).
    fn allowed(capability: &str) -> Vec<String> {
        let mut commands: Vec<String> = permissions_of(capability, |p| p.starts_with("allow-")).iter().map(|p| p["allow-".len()..].replace('-', "_")).collect();
        commands.sort();
        commands
    }

    /// The core:window permissions a capability grants (core:default left out).
    fn window_permissions(capability: &str) -> Vec<String> {
        permissions_of(capability, |p| p.starts_with("core:window:"))
    }

    #[test]
    fn handles_one_engine_request_at_a_time() {
        let busy = Arc::new(AtomicBool::new(false));
        let (release, hold) = mpsc::channel::<()>();
        let (started, running) = mpsc::channel::<()>();
        assert!(one_at_a_time(&busy, move || {
            started.send(()).unwrap();
            hold.recv().unwrap();
        }));
        running.recv().unwrap();
        let ran = Arc::new(AtomicBool::new(false));
        let flag = ran.clone();
        assert!(!one_at_a_time(&busy, move || flag.store(true, Ordering::SeqCst)));
        release.send(()).unwrap();
        wait_until(|| !busy.load(Ordering::SeqCst));
        assert!(!ran.load(Ordering::SeqCst));
        let (done, finished) = mpsc::channel::<()>();
        assert!(one_at_a_time(&busy, move || done.send(()).unwrap()));
        finished.recv_timeout(std::time::Duration::from_secs(5)).unwrap();
    }

    #[test]
    fn a_request_that_panics_doesnt_block_the_next() {
        let busy = Arc::new(AtomicBool::new(false));
        assert!(one_at_a_time(&busy, || panic!("on purpose")));
        wait_until(|| !busy.load(Ordering::SeqCst));
        assert!(one_at_a_time(&busy, || {}));
    }

    fn wait_until(done: impl Fn() -> bool) {
        for _ in 0..500 {
            if done() {
                return;
            }
            thread::sleep(std::time::Duration::from_millis(10));
        }
        panic!("timed out");
    }

    #[test]
    fn only_the_device_change_always_restarts_the_engine() {
        let source = include_str!("lib.rs");
        let at = |marker: &str| source.find(marker).unwrap_or_else(|| panic!("{marker} is gone"));
        let after = |marker: &str, len: usize| &source[at(marker)..at(marker) + len];
        assert!(after("if previous.device != saved.device {", 120).contains("restart_engine_in_background(&app)"));
        assert!(after("fn restart_engine(app: AppHandle) {", 80).contains("restart_engine_requested"));
        assert!(after("fn restart_engine_requested(", 220).contains("one_at_a_time"));
        assert!(after("fn repair_engine(app: AppHandle) {", 200).contains("one_at_a_time"));
        assert!(after("Some(LineAction::Restart) =>", 80).contains("restart_engine_requested"));
        assert!(!after("fn restart_engine_in_background(", 200).contains("one_at_a_time"));
    }

    #[test]
    fn no_window_can_open_the_log() {
        // Users don't see the log (Report sends the lines that matter): no command opens it, and no window may ask.
        assert!(!include_str!("lib.rs").contains(&["fn show", "_log"].concat()));
        assert!(!include_str!("../build.rs").contains(&["\"show", "_log\""].concat()));
        for capability in [include_str!("../capabilities/settings.json"), include_str!("../capabilities/panel.json"), include_str!("../capabilities/welcome.json")] {
            assert!(!capability.contains(&["allow-show", "-log"].concat()));
        }
    }

    #[test]
    fn each_window_may_call_only_the_commands_it_uses() {
        let reading = ["engine_status", "get_settings", "log_note", "log_problem", "open_report", "repair_engine", "restart_engine", "update_settings"];
        let with = |extra: &[&str]| {
            let mut all: Vec<String> = reading.iter().chain(extra).map(|c| c.to_string()).collect();
            all.sort();
            all
        };
        let panel = include_str!("../capabilities/panel.json");
        let picker = include_str!("../capabilities/picker.json");
        let settings = include_str!("../capabilities/settings.json");
        let welcome = include_str!("../capabilities/welcome.json");
        let report = include_str!("../capabilities/report.json");
        assert_eq!(allowed(panel), with(&["fit_panel", "highlight_end", "highlight_word", "open_permission_settings", "set_playing"]));
        assert_eq!(allowed(picker), ["picker_done"]);
        assert_eq!(
            allowed(settings),
            [
                "check_for_updates",
                "engine_status",
                "get_settings",
                "install_update",
                "log_note",
                "log_problem",
                "open_permission_settings",
                "open_report",
                "pause_shortcuts",
                "permissions",
                "repair_engine",
                "restart_engine",
                "resume_shortcuts",
                "uninstall",
                "update_settings",
                "update_state"
            ]
        );
        assert_eq!(
            allowed(welcome),
            [
                "engine_status",
                "finish_setup",
                "get_settings",
                "log_note",
                "log_problem",
                "open_permission_settings",
                "open_report",
                "pause_shortcuts",
                "permissions",
                "repair_engine",
                "restart_engine",
                "resume_shortcuts",
                "try_it_answer",
                "update_settings"
            ]
        );
        assert_eq!(allowed(report), ["report_preview", "send_report"]);

        assert_eq!(window_permissions(panel), ["core:window:allow-hide", "core:window:allow-start-dragging"]);
        assert_eq!(window_permissions(welcome), ["core:window:allow-hide"]);
        assert_eq!(window_permissions(report), ["core:window:allow-hide"]);
        assert_eq!(window_permissions(settings), ["core:window:allow-set-title"]);
        assert!(window_permissions(picker).is_empty());
    }

    #[test]
    fn the_app_bundle_is_found_from_the_executable() {
        assert_eq!(app_bundle(Path::new("/Applications/Voisynk.app/Contents/MacOS/voisynk-desktop")), Some(PathBuf::from("/Applications/Voisynk.app")));
        assert_eq!(app_bundle(Path::new("/Users/x/repo/target/debug/voisynk-desktop")), None);
    }

    #[test]
    fn only_a_voisynk_app_in_its_place_is_uninstalled() {
        assert_eq!(app_bundle(Path::new("/x/Voisynk.app/a/b/exe")), None);
        assert_eq!(app_bundle(Path::new("/x/Voisynk.app/Contents/Other/exe")), None);
        assert_eq!(app_bundle(Path::new("/x/Voisynk/Contents/MacOS/exe")), None);
        assert!(check_uninstallable(Path::new("/Applications/Voisynk.app")).is_ok());
        let moved = check_uninstallable(Path::new("/private/var/folders/x/AppTranslocation/ABC/d/Voisynk.app")).unwrap_err();
        assert_eq!(moved.user, "Move Voisynk to Applications, open it from there, then try again.");
        for other in ["/Applications/Renamed.app", "/Applications/Voisynk"] {
            assert_eq!(check_uninstallable(Path::new(other)).unwrap_err().user, "Couldn't uninstall Voisynk. Try again.");
        }
    }

    #[test]
    fn a_test_build_only_dry_runs_and_never_reaches_the_packaged_path() {
        let source = include_str!("lib.rs");
        let dry = &source[source.find("fn uninstall_dry_run(").expect("uninstall_dry_run")..];
        assert!(dry[..dry.find("\n}\n").unwrap()].contains("--dry-run"));
        let command = &source[source.find("fn uninstall(app").expect("uninstall")..];
        let body = &command[..command.find("\n}\n").unwrap()];
        assert!(body.find("tauri::is_dev()").expect("is_dev") < body.find("prepare_uninstall(").expect("the packaged path"), "{body}");
        // The script starts first (it waits for this app and removes the LaunchAgent itself), Launch at Startup is a
        // backstop after it, and quitting is last.
        let spawned = body.find("spawn_uninstall(").expect("spawn");
        let disabled = body.find("autolaunch().disable()").expect("disable");
        let quit = body.rfind("app.exit(0)").expect("exit");
        assert!(spawned < disabled && disabled < quit, "{body}");
    }

    #[test]
    fn the_uninstall_script_waits_for_the_app_to_quit() {
        assert_eq!(uninstall_args(4242, Path::new("/Applications/Voisynk.app")), ["--after", "4242", "/Applications/Voisynk.app"]);
    }

    #[test]
    fn every_command_is_declared_in_build_rs() {
        let source = include_str!("lib.rs");
        let lines: Vec<&str> = source.lines().map(str::trim_start).collect();
        let mut commands = Vec::new();
        for (i, line) in lines.iter().enumerate() {
            if line.starts_with("#[tauri::command") {
                let name = lines[i + 1].strip_prefix("fn ").and_then(|rest| rest.split('(').next()).expect("a fn line follows the command attribute");
                commands.push(name);
            }
        }
        assert_eq!(commands.len(), 25, "found: {commands:?}");
        let build = include_str!("../build.rs");
        for name in commands {
            assert!(build.contains(&format!("\"{name}\",")), "{name} is not declared in build.rs");
        }
    }

    #[test]
    fn closing_settings_or_setup_brings_the_shortcuts_back() {
        // A recording the window closed on never sends resume_shortcuts: the close brings them back.
        let source = include_str!("lib.rs");
        let events = &source[source.find(".on_window_event(").expect("on_window_event")..];
        let events = &events[..events.find(".build(").unwrap()];
        let at = events.find("\"settings\" | \"welcome\"").expect("settings and welcome");
        assert!(events[at..].contains("register_shortcuts(window.app_handle())"), "{events}");
    }

    #[test]
    fn a_second_copy_quits_before_anything_else_starts() {
        // A second copy is ended in the single-instance plugin's setup. Plugins are set up in the order they're added,
        // and all of them before the app's own setup (the running note, the log, the engine): it must be the first.
        let source = include_str!("lib.rs");
        let run = &source[source.find("pub fn run() {").expect("run")..];
        let first = &run[run.find(".plugin(").expect("a plugin")..];
        assert!(first.starts_with(".plugin(tauri_plugin_single_instance::init("), "{}", &first[..80]);
    }

    #[test]
    fn the_panel_is_a_panel_that_never_activates_voisynk_nor_takes_the_focus() {
        // A click on the panel mustn't activate Voisynk (that closed a <select>'s menu as it opened), and the panel
        // mustn't become key (it took the focus from the app being read, so highlighting there failed).
        let source = include_str!("lib.rs");
        let class = &source[source.find("panel!(BarPanel").expect("BarPanel")..];
        let class = &class[..class.find("})").expect("its end")];
        assert!(class.contains("can_become_key_window: false"), "{class}");
        assert!(class.contains("is_floating_panel: true"), "{class}");
        assert!(class.contains("hides_on_deactivate: false"), "the bar stays while another app is active: {class}");
        let create = &source[source.find("fn create_windows(").expect("create_windows")..];
        let (made, floated, rounded) = (
            create.find("make_panel(&panel)").expect("made a panel"),
            create.find("float_everywhere(&panel)").expect("floated"),
            create.find("round_corners(&panel)").expect("rounded"),
        );
        assert!(made < floated && made < rounded, "converted before its level and corners are set");
        let make = &source[source.find("fn make_panel(").expect("make_panel")..];
        assert!(make[..make.find("\n}\n").unwrap()].contains("NonactivatingPanel"));
        // A failure reaches the log: noted once the engine (and its log) exists, not before.
        let run = &source[source.find("pub fn run() {").expect("run")..];
        let (engine, noted) = (run.find("Engine::new(").expect("the engine"), run.find("for problem in panel_problems").expect("noted"));
        assert!(engine < noted);
    }

    #[test]
    fn the_picker_is_a_panel_that_takes_the_keys_without_activating_voisynk() {
        // Activating Voisynk for the pick brought all its windows forward: an open Settings came in front of the text
        // being picked, and stayed there. The picker is a non-activating panel that can become key instead, so the
        // drag and Esc reach it while the app being picked from stays the active one.
        let source = include_str!("lib.rs");
        let class = &source[source.find("panel!(PickerPanel").expect("PickerPanel")..];
        let class = &class[..class.find("})").expect("its end")];
        assert!(class.contains("can_become_key_window: true"), "{class}");
        assert!(class.contains("hides_on_deactivate: false"), "{class}");
        let make = &source[source.find("fn make_picker_panel(").expect("make_picker_panel")..];
        let make = &make[..make.find("\n}\n").unwrap()];
        assert!(make.contains("to_panel::<PickerPanel>()") && make.contains("NonactivatingPanel"), "{make}");
        // Converted before its level is set (a floating panel's own level is lower).
        let create = &source[source.find("fn create_windows(").expect("create_windows")..];
        let (made, floated) = (
            create.find("make_picker_panel(&picker)").expect("made a panel"),
            create.find("float_everywhere(&picker)").expect("floated"),
        );
        assert!(made < floated, "converted before its level is set");
        // Shown without activating Voisynk: no set_focus (it activates), but ordered front and made key.
        let pick = &source[source.find("fn pick_from_screen(").expect("pick_from_screen")..];
        let pick = &pick[..pick.find("\n}\n").unwrap()];
        assert!(!pick.contains("set_focus"), "{pick}");
        assert!(pick.contains("show_picker(app, &picker)"), "{pick}");
        let show = &source[source.find("#[cfg(target_os = \"macos\")]\nfn show_picker(").expect("show_picker")..];
        let show = &show[..show.find("\n}\n").unwrap()];
        let (front, key) = (
            show.find("panel.order_front_regardless()").expect("ordered front"),
            show.find("panel.make_key_window()").expect("made key"),
        );
        assert!(front < key, "{show}");
        // The web view keeps the keys: show_and_make_key would make the content view the first responder.
        assert!(!show.contains("panel.show_and_make_key()"), "{show}");
    }

    #[test]
    fn the_panel_plugin_is_for_macos_only() {
        let source = include_str!("lib.rs");
        let at = source.find("tauri_nspanel::init()").expect("the plugin");
        let before = &source[..at];
        assert!(before[before.len() - 160..].contains("target_os = \"macos\""), "macOS only");
    }

    #[test]
    fn opening_voisynk_again_opens_setup_until_it_is_finished_then_settings() {
        // Opened again from Finder or Spotlight, or its Dock icon clicked, macOS doesn't start a second copy: it tells
        // the running one (Reopen).
        let source = include_str!("lib.rs");
        let run = &source[source.find(".run(|app, event|").expect("the run loop")..];
        assert!(run.contains("RunEvent::Reopen { .. } => open_voisynk(app)"), "{}", &run[..300]);
        // During a pick from the screen it only logs; that arm comes before the plain one.
        let guarded = run.find("RunEvent::Reopen { .. } if app.state::<AppState>().pick_flag.is_raised()").expect("the guarded arm");
        assert!(guarded < run.find("RunEvent::Reopen { .. } => open_voisynk(app)").unwrap());
        let open = &source[source.find("fn open_voisynk(").expect("open_voisynk")..];
        let open = &open[..open.find("\n}\n").expect("its end")];
        assert!(open.contains("setup_finished"), "{open}");
        assert!(open.contains("show_and_focus(app, \"settings\")"), "{open}");
        assert!(open.contains("show_setup(app)"), "{open}");
    }

    #[test]
    fn setup_has_a_dock_icon_while_it_shows() {
        // On at launch and whenever setup shows again; off at its close button and at Finish or Done.
        let source = include_str!("lib.rs");
        let show = &source[source.find("fn show_setup(").expect("show_setup")..];
        assert!(show[..show.find("\n}\n").unwrap()].contains("setup_window_shown(app, true)"));
        let finish = &source[source.find("fn finish_setup(").expect("finish_setup")..];
        assert!(finish[..finish.find("\n}\n").unwrap()].contains("setup_window_shown(&app, false)"));
        let events = &source[source.find(".on_window_event(").expect("on_window_event")..];
        let events = &events[..events.find(".build(").unwrap()];
        assert!(events.contains("setup_window_shown(window.app_handle(), false)"), "{events}");
        let run = &source[source.find("pub fn run() {").expect("run")..];
        let run = &run[..run.find("#[cfg(test)]").expect("the tests")];
        assert!(run.contains("show_setup(&handle)"));
        assert!(!run.contains("show_and_focus(&handle, \"welcome\")"));
    }

    #[test]
    fn text_recognition_warms_up_at_launch_and_a_pick_waits_for_it() {
        let source = include_str!("lib.rs");
        let run = &source[source.find("pub fn run() {").expect("run")..];
        let run = &run[..run.find("#[cfg(test)]").expect("the tests")];
        // At every launch, whatever setup's state, once AppState (which holds its state) is managed.
        let (managed, warmed, setup) =
            (run.find("app.manage(AppState {").expect("managed"), run.find("warm_recognition(&handle)").expect("warmed"), run.find("if setup_showing").expect("setup"));
        assert!(managed < warmed && warmed < setup);
        let warm = &source[source.find("fn warm_recognition(").expect("warm_recognition")..];
        let warm = &warm[..warm.find("\n}\n").expect("its end")];
        assert!(warm.contains("helper::run_within::<Warm>(&helper, &[\"warm-recognition\"], helper::WARM_LIMIT)"), "{warm}");
        // Nothing shows, and nothing is kept to report: the log says how it went, and the next pick tries again.
        for shown in ["note_problem", "run_helper", "report(", "emit_to", "show_panel"] {
            assert!(!warm.contains(shown), "{shown}: {warm}");
        }
        // A pick warms up (again, after a time-out or a failure) and waits, saying so, before it reads the screen.
        let done = &source[source.find("fn picker_done(").expect("picker_done")..];
        let done = &done[..done.find("\n}\n").expect("its end")];
        let (waited, read) = (done.find("wait_for_recognition(&app)").expect("waits"), done.find("helper::capture_args(&area, fast)").expect("reads"));
        assert!(waited < read);
        let wait = &source[source.find("fn wait_for_recognition(").expect("wait_for_recognition")..];
        let wait = &wait[..wait.find("\n}\n").expect("its end")];
        let steps = ["warm_recognition(app)", "show_panel(app, false)", "\"waiting\"", "wait(helper::PICK_WAIT)", "panel.hide()"];
        let at: Vec<usize> = steps.iter().map(|step| wait.find(step).unwrap_or_else(|| panic!("{step}: {wait}"))).collect();
        assert!(at.windows(2).all(|pair| pair[0] < pair[1]), "in order: {steps:?}");
        // The session memory is gone: a fallback is for that pick only.
        assert!(!source.contains(concat!("recognition", "_fast")));
    }

    #[test]
    fn a_cancel_with_no_pick_open_does_nothing() {
        // The picker can blur after Rust already ended its pick (the shortcut pressed again): that cancel is late.
        let source = include_str!("lib.rs");
        let done = &source[source.find("fn picker_done(").expect("picker_done")..];
        let body = &done[..done.find("let reading = ").expect("the reading")];
        assert!(body.contains("if rect.is_none() && picked.is_none()"), "{body}");
    }

    #[test]
    fn bundles_every_file_the_engine_runs_from() {
        let bundle: serde_json::Value = serde_json::from_str(include_str!("../tauri.bundle.json")).unwrap();
        let resources = bundle["bundle"]["resources"].as_object().unwrap();
        for (source, target) in resources {
            // The notices are made by package.sh at build time (so they're missing from a fresh checkout), at the top.
            if source == "target/notices/THIRD_PARTY_NOTICES.txt" {
                assert_eq!(target, "THIRD_PARTY_NOTICES.txt");
                continue;
            }
            assert!(Path::new(env!("CARGO_MANIFEST_DIR")).join(source).is_file(), "{source} is missing");
            // The uninstall script, at the top, where the app finds it (resource_dir()/uninstall.sh).
            if source == "resources/uninstall.sh" {
                assert_eq!(target, "uninstall.sh");
                continue;
            }
            assert!(target.as_str().unwrap().starts_with("engines/"), "{target}");
        }
        let engine_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../adapters/speech/kokoro");
        let mut real: Vec<String> = std::fs::read_dir(&engine_dir)
            .unwrap()
            .map(|entry| entry.unwrap())
            .filter(|entry| entry.path().is_file())
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .filter(|name| !name.starts_with("test_") && name != ".DS_Store")
            .map(|name| format!("engines/kokoro/{name}"))
            .collect();
        let mut bundled: Vec<String> = resources
            .values()
            .map(|target| target.as_str().unwrap().to_string())
            .filter(|target| target.starts_with("engines/kokoro/"))
            .collect();
        real.sort();
        bundled.sort();
        assert_eq!(bundled, real, "the bundle and adapters/speech/kokoro differ");
        for needed in ["engines/catalog.json", "engines/kokoro/server.py", "engines/kokoro/uv.lock", "engines/kokoro/.python-version"] {
            assert!(resources.values().any(|target| target == needed), "{needed} isn't bundled");
        }
    }

    #[test]
    fn a_failure_reaches_the_windows_with_the_problem_it_was_logged_as() {
        let failed = HelperFailure { error: HelperError::Failed { error: helper::SELECTION_FAILED.into() }, problem: Some(4) };
        let json = serde_json::json!({ "kind": "failed", "error": "Couldn't get the selected text. Try again.", "problem": 4 });
        assert_eq!(serde_json::to_value(failed).unwrap(), json);
        let missing = HelperFailure { error: HelperError::Permission { code: "accessibility".into(), error: "Needs Accessibility.".into() }, problem: None };
        let json = serde_json::json!({ "kind": "permission", "code": "accessibility", "error": "Needs Accessibility.", "problem": null });
        assert_eq!(serde_json::to_value(missing).unwrap(), json);
        let preview = Preview::Shown { problem: 4, message: "Voisynk quit unexpectedly last time.".into(), text: "…".into(), crash: true };
        let json = serde_json::json!({ "state": "shown", "problem": 4, "message": "Voisynk quit unexpectedly last time.", "text": "…", "crash": true });
        assert_eq!(serde_json::to_value(preview).unwrap(), json);
        let kept = Shown { settings: Settings::default(), unavailable: vec![] };
        let refused = Refusal { error: "Couldn't change launch at startup. Try again.".into(), problem: Some(2), settings: Box::new(kept.clone()) };
        let json = serde_json::json!({ "error": "Couldn't change launch at startup. Try again.", "problem": 2, "settings": kept });
        assert_eq!(serde_json::to_value(refused).unwrap(), json);
    }

    #[test]
    fn two_changes_to_the_settings_cannot_interleave() {
        // The first change is slow; the second, made meanwhile, waits for it and builds on what it kept.
        let settings = Arc::new(Mutex::new(Settings::default()));
        let slow = {
            let settings = settings.clone();
            thread::spawn(move || {
                change_settings(&settings, |current| {
                    thread::sleep(Duration::from_millis(100));
                    (Settings { voice: "bf_emma".into(), ..current.clone() }, ())
                })
            })
        };
        thread::sleep(Duration::from_millis(20));
        change_settings(&settings, |current| (Settings { speed: 1.5, ..current.clone() }, ()));
        slow.join().unwrap();
        let kept = settings.lock().unwrap().clone();
        assert_eq!((kept.voice.as_str(), kept.speed), ("bf_emma", 1.5));
    }

    #[test]
    fn change_settings_gives_back_what_the_change_answers() {
        let settings = Mutex::new(Settings::default());
        let answer = change_settings(&settings, |current| (Settings { autoplay: false, ..current.clone() }, current.autoplay));
        assert!(answer);
        assert!(!settings.lock().unwrap().autoplay);
    }

    #[test]
    fn cuts_long_notes_at_a_character_boundary() {
        assert_eq!(truncate("short", 4096), "short");
        assert_eq!(truncate("abcdef", 4), "abcd");
        assert_eq!(truncate("añb", 2), "a"); // "ñ" is two bytes: not cut in half
        assert_eq!(truncate(&"x".repeat(5000), LOG_NOTE_LIMIT).len(), 4096);
        assert_eq!(log_detail_text("Couldn't open x."), "Couldn't open x.");
        let long = log_detail_text(&"é".repeat(3000)); // 6000 bytes, two to a character
        assert_eq!(long, format!("{}…", "é".repeat(2048)));
    }
}
