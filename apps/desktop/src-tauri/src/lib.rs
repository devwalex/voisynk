//! Voisynk's desktop app: a menu-bar app that reads text from anywhere into a floating panel.
//! The windows (React, src/) do the reading with @voisynk/core; this side runs the speech engine and the macOS
//! helper, owns the menu-bar icon, the windows, the global shortcuts and the settings.

mod engine;
mod helper;
mod placement;
mod settings;

use std::path::PathBuf;
use std::str::FromStr;
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Listener, LogicalPosition, LogicalSize, Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};
use tauri_plugin_store::StoreExt;

use engine::{Engine, EngineStatus};
use helper::{Capture, HelperError, Permissions, Selection};
use placement::{place, Rect};
use settings::Settings;

struct AppState {
    repo: PathBuf,
    engine: Engine,
    settings: Mutex<Settings>,
}

/// What the panel reads: emitted to it as "read".
#[derive(Clone, Serialize)]
struct ReadPayload {
    text: String,
    format: &'static str,
    /// Where the text came from, shown as "From …".
    source: String,
}

/// The repository the app runs the engine and helper from: $VOISYNK_REPO, else the one it was built from.
fn repo_dir() -> PathBuf {
    std::env::var_os("VOISYNK_REPO")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../.."))
}

/// The origin of the app's windows, which the engine must allow.
fn window_origin() -> String {
    if tauri::is_dev() { "http://localhost:1420".into() } else { "tauri://localhost".into() }
}

// MARK: - windows

fn window(app: &AppHandle, label: &str) -> Option<WebviewWindow> {
    app.get_webview_window(label)
}

/// Keep a floating window on every desktop (Space) and above every other window, full-screen apps included.
#[cfg(target_os = "macos")]
fn float_everywhere(window: &WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};
    let Ok(pointer) = window.ns_window() else { return };
    // SAFETY: Tauri's NSWindow, used on the main thread (window setup runs there).
    let ns_window = unsafe { &*(pointer as *const NSWindow) };
    ns_window.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Stationary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    ns_window.setLevel(25); // NSStatusWindowLevel: above full-screen apps
}

#[cfg(not(target_os = "macos"))]
fn float_everywhere(_window: &WebviewWindow) {}

fn create_windows(app: &AppHandle) -> tauri::Result<()> {
    let panel = WebviewWindowBuilder::new(app, "panel", WebviewUrl::App("panel.html".into()))
        .title("Voisynk")
        .inner_size(420.0, 220.0)
        .decorations(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .build()?;
    float_everywhere(&panel);
    WebviewWindowBuilder::new(app, "reader", WebviewUrl::App("reader.html".into()))
        .title("Voisynk")
        .inner_size(760.0, 640.0)
        .visible(false)
        .build()?;
    let picker = WebviewWindowBuilder::new(app, "picker", WebviewUrl::App("picker.html".into()))
        .title("Pick from screen")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .resizable(false)
        .visible(false)
        .build()?;
    float_everywhere(&picker);
    WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("settings.html".into()))
        .title("Voisynk Settings")
        .inner_size(520.0, 600.0)
        .resizable(false)
        .visible(false)
        .build()?;
    Ok(())
}

fn show_and_focus(app: &AppHandle, label: &str) {
    if let Some(w) = window(app, label) {
        let _ = w.show();
        let _ = w.set_focus();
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

/// The mouse pointer in logical points.
fn pointer(app: &AppHandle) -> (f64, f64) {
    let Ok(position) = app.cursor_position() else { return (0.0, 0.0) };
    let monitors = app.available_monitors().unwrap_or_default();
    let scale = monitors
        .iter()
        .find(|m| {
            let (p, s) = (m.position(), m.size());
            position.x >= p.x as f64 && position.x < (p.x + s.width as i32) as f64 && position.y >= p.y as f64 && position.y < (p.y + s.height as i32) as f64
        })
        .map(|m| m.scale_factor())
        .unwrap_or(1.0);
    (position.x / scale, position.y / scale)
}

/// Show the panel next to `anchor` (picked text) or next to the pointer, without taking focus from the app.
fn show_panel(app: &AppHandle, anchor: Option<Rect>) {
    let Some(panel) = window(app, "panel") else { return };
    let size = panel
        .inner_size()
        .ok()
        .zip(panel.scale_factor().ok())
        .map(|(s, scale)| (s.width as f64 / scale, s.height as f64 / scale))
        .unwrap_or((420.0, 220.0));
    let pointer = pointer(app);
    let position = app.state::<AppState>().settings.lock().unwrap().panel_position;
    let (cx, cy) = anchor.map(|a| (a.x + a.width / 2.0, a.y + a.height / 2.0)).unwrap_or(pointer);
    // Corners and "next to the pointer" use the screen the pointer is on; "next to the text" the text's screen.
    let (_, work_area) = if position == placement::PanelPosition::Text { display_at(app, cx, cy) } else { display_at(app, pointer.0, pointer.1) };
    let (x, y) = place(position, size, anchor, pointer, work_area);
    let _ = panel.set_position(LogicalPosition::new(x, y));
    let _ = panel.show();
}

/// Show the panel next to `anchor` with `text` to read, or with a short notice when there's nothing to read.
fn read_in_panel(app: &AppHandle, text: String, source: String, anchor: Option<Rect>, empty_notice: &str) {
    show_panel(app, anchor);
    if text.trim().is_empty() {
        let _ = app.emit_to("panel", "notice", empty_notice);
    } else {
        let _ = app.emit_to("panel", "read", ReadPayload { text, format: "text", source });
    }
}

/// A helper failure, shown in the panel: a missing permission offers to open System Settings.
fn report(app: &AppHandle, error: HelperError) {
    show_panel(app, None);
    let _ = app.emit_to("panel", "helper-error", error);
}

// MARK: - the three ways to read

fn read_selection(app: AppHandle) {
    thread::spawn(move || {
        let repo = app.state::<AppState>().repo.clone();
        match helper::run::<Selection>(&repo, &["selection"]) {
            Ok(selection) => read_in_panel(&app, selection.text, selection.app, selection.bounds, "Nothing selected"),
            Err(error) => report(&app, error),
        }
    });
}

fn pick_from_screen(app: &AppHandle) {
    let Some(picker) = window(app, "picker") else { return };
    let (px, py) = pointer(app);
    let (display, _) = display_at(app, px, py);
    let _ = picker.set_position(LogicalPosition::new(display.x, display.y));
    let _ = picker.set_size(LogicalSize::new(display.width, display.height));
    let _ = picker.show();
    let _ = picker.set_focus();
}

fn read_clipboard(app: &AppHandle) {
    let text = app.clipboard().read_text().unwrap_or_default();
    read_in_panel(app, text, "Clipboard".into(), None, "The clipboard has no text");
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

#[tauri::command]
fn restart_engine(state: State<AppState>) {
    let device = state.settings.lock().unwrap().device.clone();
    state.engine.start(&device);
}

/// A note from a window for the engine log, such as the header of a new reading.
#[tauri::command]
fn log_note(state: State<AppState>, text: String) {
    state.engine.note(&text);
}

#[tauri::command]
fn get_settings(state: State<AppState>) -> Settings {
    state.settings.lock().unwrap().clone()
}

/// Save `next`, applying what changed: shortcuts are re-registered (a key that can't be registered keeps the
/// old one and returns an error), a new device restarts the engine, and launch at login is turned on or off.
#[tauri::command]
fn update_settings(app: AppHandle, state: State<AppState>, next: Settings) -> Result<Settings, String> {
    let previous = state.settings.lock().unwrap().clone();
    let mut saved = next.clone();
    let mut problem = None;
    for (old, new, slot) in [
        (&previous.shortcuts.read_selection, &next.shortcuts.read_selection, 0),
        (&previous.shortcuts.pick_from_screen, &next.shortcuts.pick_from_screen, 1),
    ] {
        if old == new {
            continue;
        }
        let shortcuts = app.global_shortcut();
        let registered = Shortcut::from_str(new)
            .map_err(|err| err.to_string())
            .and_then(|key| shortcuts.register(key).map_err(|err| err.to_string()));
        match registered {
            Ok(()) => {
                if let Ok(key) = Shortcut::from_str(old) {
                    let _ = shortcuts.unregister(key);
                }
            }
            Err(err) => {
                problem = Some(format!("Couldn't use {new} as a shortcut: {err}"));
                if slot == 0 { saved.shortcuts.read_selection = old.clone() } else { saved.shortcuts.pick_from_screen = old.clone() }
            }
        }
    }
    if previous.launch_at_login != next.launch_at_login {
        let autostart = app.autolaunch();
        let result = if next.launch_at_login { autostart.enable() } else { autostart.disable() };
        if let Err(err) = result {
            problem = Some(format!("Couldn't change launch at login: {err}"));
            saved.launch_at_login = previous.launch_at_login;
        }
    }
    *state.settings.lock().unwrap() = saved.clone();
    save_settings(&app, &saved);
    if previous.device != saved.device {
        state.engine.start(&saved.device);
    }
    let _ = app.emit("settings-changed", saved.clone());
    match problem {
        Some(message) => Err(message),
        None => Ok(saved),
    }
}

#[tauri::command]
fn permissions(state: State<AppState>) -> Result<Permissions, HelperError> {
    helper::run::<Permissions>(&state.repo, &["permissions"])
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
    let Some(picker) = window(&app, "picker") else { return };
    let origin = picker
        .outer_position()
        .ok()
        .zip(picker.scale_factor().ok())
        .map(|(p, scale)| (p.x as f64 / scale, p.y as f64 / scale))
        .unwrap_or((0.0, 0.0));
    let _ = picker.hide();
    let Some(rect) = rect else { return };
    let area = Rect { x: origin.0 + rect.x, y: origin.1 + rect.y, width: rect.width, height: rect.height };
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(150)); // let the overlay leave the screen before capturing it
        let repo = app.state::<AppState>().repo.clone();
        let arg = format!("{},{},{},{}", area.x, area.y, area.width, area.height);
        match helper::run::<Capture>(&repo, &["capture-text", "--rect", &arg]) {
            Ok(capture) => read_in_panel(&app, capture.text, "Screen".into(), Some(area), "No text found"),
            Err(error) => report(&app, error),
        }
    });
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|err| format!("Couldn't read {path}: {err}"))
}

// MARK: - start-up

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

fn engine_label(status: &EngineStatus) -> String {
    match status {
        EngineStatus::Starting => "Engine: starting…".into(),
        EngineStatus::Ready { .. } => "Engine: ready".into(),
        EngineStatus::Stopped => "Engine: stopped".into(),
        EngineStatus::Failed { .. } => "Engine: failed (see Settings)".into(),
    }
}

fn create_tray(app: &AppHandle, keys: &settings::Shortcuts) -> tauri::Result<()> {
    let read = MenuItem::with_id(app, "read-selection", "Read selection", true, Some(keys.read_selection.as_str()))?;
    let pick = MenuItem::with_id(app, "pick-from-screen", "Pick from screen", true, Some(keys.pick_from_screen.as_str()))?;
    let clipboard = MenuItem::with_id(app, "read-clipboard", "Read clipboard", true, None::<&str>)?;
    let open = MenuItem::with_id(app, "open-reader", "Open Voisynk window…", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "open-settings", "Settings…", true, None::<&str>)?;
    let status = MenuItem::with_id(app, "engine", "Engine: starting…", false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Voisynk", true, None::<&str>)?;
    let separator = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(app, &[&read, &pick, &clipboard, &separator()?, &open, &settings, &separator()?, &status, &quit])?;

    let status_item = status.clone();
    app.listen_any("engine-status", move |event| {
        if let Ok(status) = serde_json::from_str::<serde_json::Value>(event.payload()) {
            let label = match status["state"].as_str() {
                Some("ready") => engine_label(&EngineStatus::Ready { url: String::new() }),
                Some("stopped") => engine_label(&EngineStatus::Stopped),
                Some("failed") => engine_label(&EngineStatus::Failed { error: String::new() }),
                _ => engine_label(&EngineStatus::Starting),
            };
            let _ = status_item.set_text(label);
        }
    });

    TrayIconBuilder::with_id("voisynk")
        .icon(tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?)
        .icon_as_template(true)
        .menu(&menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "read-selection" => read_selection(app.clone()),
            "pick-from-screen" => pick_from_screen(app),
            "read-clipboard" => read_clipboard(app),
            "open-reader" => show_and_focus(app, "reader"),
            "open-settings" => show_and_focus(app, "settings"),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(on_shortcut).build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            engine_status,
            restart_engine,
            log_note,
            get_settings,
            update_settings,
            permissions,
            open_permission_settings,
            picker_done,
            read_text_file,
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory); // menu bar only: no Dock icon

            let handle = app.handle().clone();
            let settings = load_settings(&handle);
            let engine = Engine::new(handle.clone(), repo_dir(), window_origin());
            app.manage(AppState { repo: repo_dir(), engine: engine.clone(), settings: Mutex::new(settings.clone()) });

            create_windows(&handle)?;
            create_tray(&handle, &settings.shortcuts)?;
            for key in [&settings.shortcuts.read_selection, &settings.shortcuts.pick_from_screen] {
                if let Ok(shortcut) = Shortcut::from_str(key) {
                    if let Err(err) = handle.global_shortcut().register(shortcut) {
                        eprintln!("Voisynk: couldn't register the shortcut {key}: {err}");
                    }
                }
            }
            engine.start(&settings.device);
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing a window hides it: the app keeps running in the menu bar.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Voisynk")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<AppState>().engine.stop();
            }
        });
}
