# Updates That Install Themselves: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Voisynk checks GitHub for a newer version, shows it in its menu and Settings, and on one click updates itself and restarts (after any reading stops); `npm run release` builds, signs and publishes a version.

**Architecture:** Tauri's updater plugin does the checking, the signature check and the replacing; a new `updates.rs` holds the state Settings shows, the 6-hour checks, installing, and the restart rule (the panel and reader report when they play). Settings gets an Updates section and the menu an "Update to …" item. `package.sh` signs an update archive with our update key (and notarizes the `.dmg` once Apple credentials exist); `release.mjs` checks, builds, writes `latest.json` and publishes the GitHub release, with its decisions in a tested `release-lib.mjs`; `set-version.mjs` sets the version for a release's PR.

**Tech Stack:** Rust (Tauri 2, `tauri-plugin-updater` 2.14), React + TypeScript (Vitest), Node scripts (ES modules, Vitest), bash.

**Spec:** `docs/superpowers/specs/2026-11-05-auto-update-design.md`.

**Prototyped:** every task was built and tested in a scratch clone first; the patches below are that code, and applying them in order to a fresh copy of the branch reproduces it exactly (checked). Counts: Rust 95 → 101, desktop 69 → 73 → 82; Core 357, Swift 128, engine 121 and browser 19 unchanged; `tsc` clean. A local test release built end to end with a throwaway key: the update archive and its signature (whose trusted comment carries `version:0.1.0`, which `requireSignedVersion` needs), `latest.json`, "Not notarized: no Apple credentials", a test app whose only feed is the local one, signed with the hardened runtime.

**How the patches apply:** each is a complete `git diff`, applied with `git apply` from the worktree's root (`/Users/usmansalami/projects/voisynk/.worktrees/auto-update`) on top of the previous task's commit: its tests first, its code second. Save a patch to a file in the scratchpad and apply that file; don't retype it. `Cargo.lock` isn't in the patches: `cargo` writes it (Task 1).

**Commits:** no Co-Authored-By or any other attribution line. Stage files by name, never `git add -A` or `git add .` (the worktree's `adapters/speech/kokoro/.venv` is a link that must not be committed).

**Never commit the prototype's public key:** Task 1's patch carries a throwaway key's public half in `tauri.conf.json`; Step 4 replaces it with the user's real one, and Step 6 checks.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `apps/desktop/src-tauri/src/updates.rs` (new) | `UpdateState` and its menu label; `check` (timed or by hand), `install`, `set_playing`, `check_regularly`; `percent`, `replaceable`, `failure`, `Playing`. |
| `apps/desktop/src-tauri/src/lib.rs` | The plugin; commands `update_state`, `check_for_updates`, `install_update`, `set_playing`; the menu's update item; checks on when the setting turns on; `Updates` managed. |
| `apps/desktop/src-tauri/src/settings.rs` | `check_for_updates` (default true). |
| `apps/desktop/src-tauri/{Cargo.toml,build.rs,tauri.conf.json,capabilities/*.json}` | The dependency (`tauri-plugin-updater`, `semver`); the commands declared; the updater's key, feed and `requireSignedVersion`; who may call what. |
| `apps/desktop/src/tauri.ts`, `src/reading/useReading.ts` | `UpdateState`, the commands; a reading window reports when it plays. |
| `apps/desktop/src/settings/{updates.ts,UpdatesSection.tsx,SettingsWindow.tsx}`, `src/app.css` | The Updates section and its status lines. |
| `apps/desktop/scripts/{release-lib.mjs,release.mjs,set-version.mjs}` (new), `package.sh`, `package.json`, `src-tauri/tauri.bundle.json` | Releasing: decisions, the runner, the version; the update archive, a test feed, notarizing the `.dmg`; `npm run release` / `set-version`. |
| `README.md`, `CHANGELOG.md` (new) | "Making a release"; the release notes. |

---

### Task 0: The worktree, and the user's update key

- [ ] **Step 1: Set up the worktree** (it exists, on `feature/auto-update`)

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/auto-update
npm install --offline
(cd adapters/macos && swift build -c release)
ln -s /Users/usmansalami/projects/voisynk/adapters/speech/kokoro/.venv adapters/speech/kokoro/.venv
```

- [ ] **Step 2: The user makes the update key** (in their own terminal: both commands ask for the password, which only the user should know)

```bash
npx tauri signer generate -w ~/.tauri/voisynk-updater.key
security add-generic-password -s voisynk-updater-key -a "$USER" -w
```

Then the user backs up `~/.tauri/voisynk-updater.key` and its password in a password manager. Check: `ls ~/.tauri/voisynk-updater.key ~/.tauri/voisynk-updater.key.pub` lists both, and `security find-generic-password -s voisynk-updater-key >/dev/null && echo ok` prints `ok`.

---

### Task 1: The updater in the app (Rust)

**Files:** Create `apps/desktop/src-tauri/src/updates.rs`. Modify `apps/desktop/src-tauri/src/lib.rs`, `src/settings.rs`, `Cargo.toml`, `Cargo.lock` (by cargo), `build.rs`, `tauri.conf.json`, `capabilities/panel.json`, `capabilities/reader.json`, `capabilities/settings.json`.

- [ ] **Step 1: The tests** (the commands' counts and capabilities, the setting's default)

```diff
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index 10a7fa6..3e6852d 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -1037,12 +1037,24 @@ mod tests {
         let picker = include_str!("../capabilities/picker.json");
         let settings = include_str!("../capabilities/settings.json");
         let welcome = include_str!("../capabilities/welcome.json");
-        assert_eq!(allowed(panel), with(&["fit_panel", "highlight_end", "highlight_word", "open_permission_settings"]));
-        assert_eq!(allowed(reader), with(&["open_text_file"]));
+        assert_eq!(allowed(panel), with(&["fit_panel", "highlight_end", "highlight_word", "open_permission_settings", "set_playing"]));
+        assert_eq!(allowed(reader), with(&["open_text_file", "set_playing"]));
         assert_eq!(allowed(picker), ["picker_done"]);
         assert_eq!(
             allowed(settings),
-            ["engine_status", "get_settings", "open_permission_settings", "permissions", "repair_engine", "restart_engine", "show_log", "update_settings"]
+            [
+                "check_for_updates",
+                "engine_status",
+                "get_settings",
+                "install_update",
+                "open_permission_settings",
+                "permissions",
+                "repair_engine",
+                "restart_engine",
+                "show_log",
+                "update_settings",
+                "update_state"
+            ]
         );
         assert_eq!(
             allowed(welcome),
@@ -1067,7 +1079,7 @@ mod tests {
                 commands.push(name);
             }
         }
-        assert_eq!(commands.len(), 14, "found: {commands:?}");
+        assert_eq!(commands.len(), 18, "found: {commands:?}");
         let build = include_str!("../build.rs");
         for name in commands {
             assert!(build.contains(&format!("\"{name}\",")), "{name} is not declared in build.rs");
diff --git a/apps/desktop/src-tauri/src/settings.rs b/apps/desktop/src-tauri/src/settings.rs
index bcd3a97..ea51228 100644
--- a/apps/desktop/src-tauri/src/settings.rs
+++ b/apps/desktop/src-tauri/src/settings.rs
@@ -121,6 +121,7 @@ mod tests {
             settings.highlight,
             HighlightSettings { enabled: true, style: HighlightStyle::Fill, color: "#ffe066".into(), sentence_band: true }
         );
+        assert!(settings.check_for_updates);
     }
 
     #[test]
```

- [ ] **Step 2: Run them: they fail**

Run: `cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E "^error" | head -3`
Expected: `error[E0609]: no field `check_for_updates` on type `settings::Settings``.

- [ ] **Step 3: The code**

```diff
diff --git a/apps/desktop/src-tauri/Cargo.toml b/apps/desktop/src-tauri/Cargo.toml
index a249878..fad1b4f 100644
--- a/apps/desktop/src-tauri/Cargo.toml
+++ b/apps/desktop/src-tauri/Cargo.toml
@@ -15,6 +15,8 @@ tauri-build = { version = "2", features = [] }
 tauri = { version = "2", features = ["tray-icon", "image-png", "macos-private-api"] }
 tauri-plugin-global-shortcut = "2"
 tauri-plugin-autostart = "2"
+tauri-plugin-updater = "2"
+semver = "1"
 tauri-plugin-store = "2"
 tauri-plugin-clipboard-manager = "2"
 tauri-plugin-dialog = "2"
diff --git a/apps/desktop/src-tauri/build.rs b/apps/desktop/src-tauri/build.rs
index 570e123..24cdbcf 100644
--- a/apps/desktop/src-tauri/build.rs
+++ b/apps/desktop/src-tauri/build.rs
@@ -15,6 +15,10 @@ const COMMANDS: &[&str] = &[
     "highlight_word",
     "highlight_end",
     "fit_panel",
+    "update_state",
+    "check_for_updates",
+    "install_update",
+    "set_playing",
 ];
 
 fn main() {
diff --git a/apps/desktop/src-tauri/capabilities/panel.json b/apps/desktop/src-tauri/capabilities/panel.json
index a594a3e..3b14961 100644
--- a/apps/desktop/src-tauri/capabilities/panel.json
+++ b/apps/desktop/src-tauri/capabilities/panel.json
@@ -19,6 +19,7 @@
     "allow-open-permission-settings",
     "allow-highlight-word",
     "allow-highlight-end",
-    "allow-fit-panel"
+    "allow-fit-panel",
+    "allow-set-playing"
   ]
 }
diff --git a/apps/desktop/src-tauri/capabilities/reader.json b/apps/desktop/src-tauri/capabilities/reader.json
index feed5bd..09b1e69 100644
--- a/apps/desktop/src-tauri/capabilities/reader.json
+++ b/apps/desktop/src-tauri/capabilities/reader.json
@@ -14,6 +14,7 @@
     "allow-log-note",
     "allow-get-settings",
     "allow-update-settings",
-    "allow-open-text-file"
+    "allow-open-text-file",
+    "allow-set-playing"
   ]
 }
diff --git a/apps/desktop/src-tauri/capabilities/settings.json b/apps/desktop/src-tauri/capabilities/settings.json
index 62fdf92..3d970f2 100644
--- a/apps/desktop/src-tauri/capabilities/settings.json
+++ b/apps/desktop/src-tauri/capabilities/settings.json
@@ -1,7 +1,7 @@
 {
   "$schema": "../gen/schemas/desktop-schema.json",
   "identifier": "settings",
-  "description": "Settings: the settings, the engine's status and controls, and the permissions.",
+  "description": "Settings: the settings, the engine's status and controls, the permissions, and updates.",
   "windows": [
     "settings"
   ],
@@ -14,6 +14,9 @@
     "allow-get-settings",
     "allow-update-settings",
     "allow-permissions",
-    "allow-open-permission-settings"
+    "allow-open-permission-settings",
+    "allow-update-state",
+    "allow-check-for-updates",
+    "allow-install-update"
   ]
 }
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index 3e6852d..976960a 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -11,6 +11,7 @@ mod paths;
 mod placement;
 mod settings;
 mod setup;
+mod updates;
 
 use std::io::Read;
 use std::path::{Path, PathBuf};
@@ -37,6 +38,7 @@ use paths::Paths;
 use placement::{place, Rect};
 use settings::{HighlightSettings, Settings};
 use setup::Install;
+use updates::{UpdateState, Updates};
 
 struct AppState {
     paths: Paths,
@@ -698,6 +700,9 @@ fn update_settings(app: AppHandle, state: State<AppState>, next: Settings) -> Re
     if previous.device != saved.device {
         restart_engine_in_background(&app);
     }
+    if saved.check_for_updates && !previous.check_for_updates {
+        check_for_updates_in_background(&app, false);
+    }
     if previous.highlight != saved.highlight {
         // A reading under way takes the new style at once; turned off, its highlight ends and the panel goes full.
         if saved.highlight.enabled {
@@ -832,6 +837,36 @@ fn open_text_file(window: WebviewWindow) -> Result<Option<OpenedFile>, String> {
 
 // MARK: - start-up
 
+/// What Settings shows about updates; "update-state" events bring the changes.
+#[tauri::command]
+fn update_state(updates: State<Updates>) -> UpdateState {
+    updates.state()
+}
+
+fn check_for_updates_in_background(app: &AppHandle, by_hand: bool) {
+    let app = app.clone();
+    tauri::async_runtime::spawn(async move { updates::check(&app, by_hand).await });
+}
+
+/// Settings' "Check now".
+#[tauri::command]
+fn check_for_updates(app: AppHandle) {
+    check_for_updates_in_background(&app, true);
+}
+
+/// Settings' "Update and restart": downloads and installs the update found, then restarts once nothing is read aloud.
+#[tauri::command]
+fn install_update(app: AppHandle) {
+    let bundle = std::env::current_exe().ok().and_then(|exe| exe.ancestors().nth(3).map(Path::to_path_buf)).unwrap_or_default();
+    tauri::async_runtime::spawn(async move { updates::install(&app, &bundle).await });
+}
+
+/// The panel or the reader started or stopped reading aloud (an installed update waits for both to stop).
+#[tauri::command]
+fn set_playing(app: AppHandle, window: WebviewWindow, playing: bool) {
+    updates::set_playing(&app, window.label(), playing);
+}
+
 fn load_settings(app: &AppHandle) -> Settings {
     let stored = app.store(settings::FILE).ok().and_then(|store| store.get(settings::KEY));
     settings::from_stored(stored)
@@ -855,6 +890,28 @@ fn create_tray(app: &AppHandle, keys: &settings::Shortcuts) -> tauri::Result<(Me
     let quit = MenuItem::with_id(app, "quit", "Quit Voisynk", true, None::<&str>)?;
     let separator = || PredefinedMenuItem::separator(app);
     let menu = Menu::with_items(app, &[&read, &pick, &clipboard, &separator()?, &open, &settings, &separator()?, &status, &quit])?;
+    // Shown above Settings… only while there's an update to install.
+    let update = MenuItem::with_id(app, "update", "", true, None::<&str>)?;
+    let (shown_menu, handle) = (menu.clone(), app.clone());
+    app.listen_any("update-state", move |event| {
+        let Ok(state) = serde_json::from_str::<UpdateState>(event.payload()) else { return };
+        let (menu, item) = (shown_menu.clone(), update.clone());
+        let _ = handle.run_on_main_thread(move || {
+            let shown = menu.get("update").is_some();
+            match state.menu_label() {
+                Some(label) => {
+                    let _ = item.set_text(label);
+                    if !shown {
+                        let _ = menu.insert(&item, 5);
+                    }
+                }
+                None if shown => {
+                    let _ = menu.remove(&item);
+                }
+                None => {}
+            }
+        });
+    });
 
     let (status_item, handle) = (status.clone(), app.clone());
     app.listen_any("engine-status", move |event| {
@@ -879,6 +936,10 @@ fn create_tray(app: &AppHandle, keys: &settings::Shortcuts) -> tauri::Result<(Me
             "read-clipboard" => read_clipboard(app),
             "open-reader" => show_and_focus(app, "reader"),
             "open-settings" => show_and_focus(app, "settings"),
+            "update" => {
+                show_and_focus(app, "settings");
+                let _ = app.emit_to("settings", "show-updates", ());
+            }
             "quit" => app.exit(0),
             _ => {}
         })
@@ -893,6 +954,7 @@ pub fn run() {
         .plugin(tauri_plugin_store::Builder::default().build())
         .plugin(tauri_plugin_clipboard_manager::init())
         .plugin(tauri_plugin_dialog::init())
+        .plugin(tauri_plugin_updater::Builder::new().build())
         .invoke_handler(tauri::generate_handler![
             engine_status,
             restart_engine,
@@ -908,12 +970,17 @@ pub fn run() {
             highlight_word,
             highlight_end,
             fit_panel,
+            update_state,
+            check_for_updates,
+            install_update,
+            set_playing,
         ])
         .setup(|app| {
             #[cfg(target_os = "macos")]
             app.set_activation_policy(tauri::ActivationPolicy::Accessory); // menu bar only: no Dock icon
 
             let handle = app.handle().clone();
+            app.manage(Updates::default());
             let settings = load_settings(&handle);
             create_windows(&handle)?;
             let (read_item, pick_item) = create_tray(&handle, &settings.shortcuts)?;
@@ -949,6 +1016,7 @@ pub fn run() {
             }
             engine.set_voice(&settings.voice);
             engine.start(&settings.device);
+            updates::check_regularly(&handle, |app| app.state::<AppState>().settings.lock().unwrap().check_for_updates);
             Ok(())
         })
         .on_window_event(|window, event| {
diff --git a/apps/desktop/src-tauri/src/settings.rs b/apps/desktop/src-tauri/src/settings.rs
index ea51228..ceb6fc4 100644
--- a/apps/desktop/src-tauri/src/settings.rs
+++ b/apps/desktop/src-tauri/src/settings.rs
@@ -58,6 +58,8 @@ pub struct Settings {
     pub autoplay: bool,
     pub panel_position: PanelPosition,
     pub highlight: HighlightSettings,
+    /// Look for a new version at launch and every 6 hours.
+    pub check_for_updates: bool,
 }
 
 impl Default for Settings {
@@ -71,6 +73,7 @@ impl Default for Settings {
             autoplay: true,
             panel_position: PanelPosition::Text,
             highlight: HighlightSettings::default(),
+            check_for_updates: true,
         }
     }
 }
diff --git a/apps/desktop/src-tauri/src/updates.rs b/apps/desktop/src-tauri/src/updates.rs
new file mode 100644
index 0000000..dffca07
--- /dev/null
+++ b/apps/desktop/src-tauri/src/updates.rs
@@ -0,0 +1,291 @@
+//! Updates: checking the release feed (the updater plugin, with the feed's address and our update key in
+//! tauri.conf.json), what Settings and the menu show, installing, and restarting once no window is reading aloud.
+
+use std::collections::BTreeSet;
+use std::path::Path;
+use std::sync::Mutex;
+use std::thread;
+use std::time::Duration;
+
+use serde::{Deserialize, Serialize};
+use tauri::{AppHandle, Emitter, Manager};
+use tauri_plugin_updater::{Update, UpdaterExt};
+
+/// How often the app looks for a new version while "Check for updates automatically" is on.
+pub const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);
+/// The first check waits this long after launch, so it doesn't compete with the engine starting.
+const FIRST_CHECK_AFTER: Duration = Duration::from_secs(30);
+
+/// What Settings shows about updates ("update-state" events).
+#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
+#[serde(tag = "state", rename_all = "camelCase")]
+pub enum UpdateState {
+    /// Not checked yet.
+    Unknown,
+    Checking,
+    UpToDate,
+    Available { version: String, notes: String },
+    /// `percent` once the download's size is known.
+    Downloading { version: String, percent: Option<u8> },
+    /// Installed: Voisynk restarts when no window is reading aloud.
+    WaitingForReading { version: String },
+    /// `version`: the update being installed when it failed (Retry installs it again); None for a failed check.
+    Failed { error: String, version: Option<String> },
+}
+
+impl UpdateState {
+    /// The menu's update item, or None when it isn't shown.
+    pub fn menu_label(&self) -> Option<String> {
+        match self {
+            UpdateState::Available { version, .. }
+            | UpdateState::Downloading { version, .. }
+            | UpdateState::Failed { version: Some(version), .. } => Some(format!("Update to {version}…")),
+            _ => None,
+        }
+    }
+
+    /// Whether a check or an install is under way, or done and waiting: another check waits for it to end.
+    fn busy(&self) -> bool {
+        matches!(self, UpdateState::Checking | UpdateState::Downloading { .. } | UpdateState::WaitingForReading { .. })
+    }
+}
+
+/// How much of a download is done, once its size is known.
+pub fn percent(done: u64, total: Option<u64>) -> Option<u8> {
+    let total = total.filter(|total| *total > 0)?;
+    Some((done.min(total) * 100 / total) as u8)
+}
+
+/// Whether the app at `bundle` can be replaced: not on the disk image, nor the read-only copy macOS runs an app from
+/// when it's opened where it was downloaded ("App Translocation").
+pub fn replaceable(bundle: &Path) -> bool {
+    let path = bundle.to_string_lossy();
+    !path.starts_with("/Volumes/") && !path.contains("/AppTranslocation/")
+}
+
+/// What Settings says for an updater error.
+pub fn failure(err: &tauri_plugin_updater::Error) -> String {
+    use tauri_plugin_updater::Error;
+    match err {
+        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) | Error::SignedVersionMismatch { .. } | Error::MissingSignedVersion => {
+            "The update couldn't be verified.".into()
+        }
+        Error::Reqwest(_) | Error::Network(_) => format!("Couldn't reach GitHub: {err}"),
+        _ => err.to_string(),
+    }
+}
+
+/// The windows reading aloud, as they report it (set_playing).
+#[derive(Default)]
+pub struct Playing(BTreeSet<String>);
+
+impl Playing {
+    /// Record that `window` started or stopped playing; whether no window plays now.
+    pub fn report(&mut self, window: &str, playing: bool) -> bool {
+        if playing {
+            self.0.insert(window.to_string());
+        } else {
+            self.0.remove(window);
+        }
+        self.0.is_empty()
+    }
+
+    pub fn silent(&self) -> bool {
+        self.0.is_empty()
+    }
+}
+
+/// The update state, the update found, and the windows playing.
+pub struct Updates {
+    state: Mutex<UpdateState>,
+    found: Mutex<Option<Update>>,
+    playing: Mutex<Playing>,
+}
+
+impl Default for Updates {
+    fn default() -> Self {
+        Self { state: Mutex::new(UpdateState::Unknown), found: Mutex::new(None), playing: Mutex::new(Playing::default()) }
+    }
+}
+
+impl Updates {
+    pub fn state(&self) -> UpdateState {
+        self.state.lock().unwrap().clone()
+    }
+}
+
+fn set(app: &AppHandle, next: UpdateState) {
+    *app.state::<Updates>().state.lock().unwrap() = next.clone();
+    let _ = app.emit("update-state", next);
+}
+
+/// Look for a new version. `by_hand` ("Check now"): a failure is shown; a timed check's is only logged, and what
+/// Settings showed before stays.
+pub async fn check(app: &AppHandle, by_hand: bool) {
+    let updates = app.state::<Updates>();
+    let before = {
+        let mut state = updates.state.lock().unwrap();
+        if state.busy() {
+            return;
+        }
+        std::mem::replace(&mut *state, UpdateState::Checking)
+    };
+    let _ = app.emit("update-state", UpdateState::Checking);
+    let result = match app.updater() {
+        Ok(updater) => updater.check().await,
+        Err(err) => Err(err),
+    };
+    match result {
+        Ok(Some(update)) => {
+            let next = UpdateState::Available { version: update.version.clone(), notes: update.body.clone().unwrap_or_default() };
+            *updates.found.lock().unwrap() = Some(update);
+            set(app, next);
+        }
+        Ok(None) => {
+            *updates.found.lock().unwrap() = None;
+            set(app, UpdateState::UpToDate);
+        }
+        Err(err) => {
+            eprintln!("Voisynk: updates: couldn't check: {err}");
+            set(app, if by_hand { UpdateState::Failed { error: failure(&err), version: None } } else { before });
+        }
+    }
+}
+
+/// Download and install the update found, then restart once no window is reading aloud.
+pub async fn install(app: &AppHandle, bundle: &Path) {
+    let updates = app.state::<Updates>();
+    let Some(update) = updates.found.lock().unwrap().clone() else { return };
+    let version = update.version.clone();
+    {
+        let mut state = updates.state.lock().unwrap();
+        if matches!(*state, UpdateState::Downloading { .. } | UpdateState::WaitingForReading { .. }) {
+            return;
+        }
+        *state = UpdateState::Downloading { version: version.clone(), percent: None };
+    }
+    if !replaceable(bundle) {
+        let error = "Move Voisynk to Applications to update.".to_string();
+        return set(app, UpdateState::Failed { error, version: Some(version) });
+    }
+    let _ = app.emit("update-state", UpdateState::Downloading { version: version.clone(), percent: None });
+    let (mut done, mut shown) = (0u64, None);
+    let progress = |chunk: usize, total: Option<u64>| {
+        done += chunk as u64;
+        let now = percent(done, total);
+        if now != shown {
+            shown = now;
+            set(app, UpdateState::Downloading { version: version.clone(), percent: now });
+        }
+    };
+    match update.download_and_install(progress, || {}).await {
+        Ok(()) => {
+            *updates.found.lock().unwrap() = None;
+            if updates.playing.lock().unwrap().silent() {
+                app.restart();
+            }
+            set(app, UpdateState::WaitingForReading { version });
+        }
+        Err(err) => {
+            eprintln!("Voisynk: updates: couldn't install {version}: {err}");
+            set(app, UpdateState::Failed { error: failure(&err), version: Some(version) });
+        }
+    }
+}
+
+/// A window started or stopped reading aloud; the last one to stop lets an installed update restart the app.
+pub fn set_playing(app: &AppHandle, window: &str, playing: bool) {
+    let updates = app.state::<Updates>();
+    let silent = updates.playing.lock().unwrap().report(window, playing);
+    if silent && matches!(updates.state(), UpdateState::WaitingForReading { .. }) {
+        app.restart();
+    }
+}
+
+/// Check after launch, then every CHECK_EVERY, while `enabled()` (the setting) says so.
+pub fn check_regularly(app: &AppHandle, enabled: impl Fn(&AppHandle) -> bool + Send + 'static) {
+    let app = app.clone();
+    thread::spawn(move || {
+        thread::sleep(FIRST_CHECK_AFTER);
+        loop {
+            if enabled(&app) {
+                tauri::async_runtime::block_on(check(&app, false));
+            }
+            thread::sleep(CHECK_EVERY);
+        }
+    });
+}
+
+#[cfg(test)]
+mod tests {
+    use super::*;
+
+    fn available(version: &str) -> UpdateState {
+        UpdateState::Available { version: version.into(), notes: "Notes.".into() }
+    }
+
+    #[test]
+    fn the_menu_offers_an_update_from_when_it_is_found_until_it_is_installed() {
+        assert_eq!(available("0.2.0").menu_label().as_deref(), Some("Update to 0.2.0…"));
+        let downloading = UpdateState::Downloading { version: "0.2.0".into(), percent: Some(40) };
+        assert_eq!(downloading.menu_label().as_deref(), Some("Update to 0.2.0…"));
+        let failed = UpdateState::Failed { error: "x".into(), version: Some("0.2.0".into()) };
+        assert_eq!(failed.menu_label().as_deref(), Some("Update to 0.2.0…"));
+        for none in [
+            UpdateState::Unknown,
+            UpdateState::Checking,
+            UpdateState::UpToDate,
+            UpdateState::WaitingForReading { version: "0.2.0".into() },
+            UpdateState::Failed { error: "x".into(), version: None },
+        ] {
+            assert_eq!(none.menu_label(), None, "{none:?}");
+        }
+    }
+
+    #[test]
+    fn a_check_waits_for_a_check_or_an_install_under_way() {
+        assert!(UpdateState::Checking.busy());
+        assert!(UpdateState::Downloading { version: "0.2.0".into(), percent: None }.busy());
+        assert!(UpdateState::WaitingForReading { version: "0.2.0".into() }.busy());
+        for idle in [UpdateState::Unknown, UpdateState::UpToDate, available("0.2.0"), UpdateState::Failed { error: "x".into(), version: None }] {
+            assert!(!idle.busy(), "{idle:?}");
+        }
+    }
+
+    #[test]
+    fn says_how_much_is_downloaded_once_the_size_is_known() {
+        assert_eq!(percent(0, Some(200)), Some(0));
+        assert_eq!(percent(80, Some(200)), Some(40));
+        assert_eq!(percent(250, Some(200)), Some(100));
+        assert_eq!(percent(80, None), None);
+        assert_eq!(percent(80, Some(0)), None);
+    }
+
+    #[test]
+    fn the_app_can_be_replaced_unless_it_runs_from_the_disk_image_or_a_translocated_copy() {
+        assert!(replaceable(Path::new("/Applications/Voisynk.app")));
+        assert!(replaceable(Path::new("/Users/x/Applications/Voisynk.app")));
+        assert!(!replaceable(Path::new("/Volumes/Voisynk/Voisynk.app")));
+        assert!(!replaceable(Path::new("/private/var/folders/ab/T/AppTranslocation/1234/d/Voisynk.app")));
+    }
+
+    #[test]
+    fn says_what_went_wrong_in_plain_words() {
+        use tauri_plugin_updater::Error;
+        assert_eq!(failure(&Error::MissingSignedVersion), "The update couldn't be verified.");
+        assert_eq!(failure(&Error::Network("timed out".into())), "Couldn't reach GitHub: `timed out`");
+        assert_eq!(failure(&Error::ReleaseNotFound), "Could not fetch a valid release JSON from the remote");
+    }
+
+    #[test]
+    fn the_app_is_silent_only_once_every_window_has_stopped() {
+        let mut playing = Playing::default();
+        assert!(playing.silent());
+        assert!(!playing.report("panel", true));
+        assert!(!playing.report("reader", true));
+        assert!(!playing.report("panel", false));
+        assert!(playing.report("reader", false));
+        assert!(playing.report("reader", false)); // a second stop changes nothing
+        assert!(playing.silent());
+    }
+}
diff --git a/apps/desktop/src-tauri/tauri.conf.json b/apps/desktop/src-tauri/tauri.conf.json
index 6076a8e..f16ab37 100644
--- a/apps/desktop/src-tauri/tauri.conf.json
+++ b/apps/desktop/src-tauri/tauri.conf.json
@@ -26,5 +26,12 @@
   "bundle": {
     "active": false,
     "icon": ["icons/icon.png"]
+  },
+  "plugins": {
+    "updater": {
+      "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDg3MTkzMDExNzYwNjQxRUQKUldUdFFRWjJFVEFaaHo0QTR2Yzk5S1FpRGpsNHJERHRLa2cxV1VWc3VNY0hoMnk1Mk4xMUw4WjIK",
+      "endpoints": ["https://github.com/devwalex/voisynk/releases/latest/download/latest.json"],
+      "requireSignedVersion": true
+    }
   }
 }
```

- [ ] **Step 4: The user's public key, in place of the prototype's**

```bash
python3 - <<'EOF'
import json, os
from pathlib import Path
real = Path(os.path.expanduser("~/.tauri/voisynk-updater.key.pub")).read_text().strip()
conf = Path("apps/desktop/src-tauri/tauri.conf.json")
text = conf.read_text()
old = json.loads(text)["plugins"]["updater"]["pubkey"]
conf.write_text(text.replace(old, real))
print("pubkey set")
EOF
```

- [ ] **Step 5: Build and run the tests: all pass, and Cargo.lock gains the updater**

Run: `cd apps/desktop/src-tauri && cargo test 2>&1 | grep "test result" | head -1`
Expected: `test result: ok. 101 passed`. Then `grep -A1 '^name = "tauri-plugin-updater"' Cargo.lock` shows `version = "2.14.1"` (if cargo picked a newer 2.x, run `cargo update -p tauri-plugin-updater --precise 2.14.1`, the version prototyped, and test again).

- [ ] **Step 6: Check the key, then commit**

Run: `python3 -c "import json;print(json.load(open('apps/desktop/src-tauri/tauri.conf.json'))['plugins']['updater']['pubkey']==open('$HOME/.tauri/voisynk-updater.key.pub').read().strip())"`
Expected: `True`.

```bash
git add apps/desktop/src-tauri/src/updates.rs apps/desktop/src-tauri/src/lib.rs apps/desktop/src-tauri/src/settings.rs apps/desktop/src-tauri/Cargo.toml apps/desktop/src-tauri/Cargo.lock apps/desktop/src-tauri/build.rs apps/desktop/src-tauri/tauri.conf.json apps/desktop/src-tauri/capabilities/panel.json apps/desktop/src-tauri/capabilities/reader.json apps/desktop/src-tauri/capabilities/settings.json
git commit -m "feat(desktop): the app checks GitHub for a new version, and installs it once no reading plays"
```

---

### Task 2: Settings' Updates section, and the playing report

**Files:** Create `apps/desktop/src/settings/updates.ts`, `updates.test.ts`, `UpdatesSection.tsx`. Modify `apps/desktop/src/tauri.ts`, `src/reading/useReading.ts`, `src/settings/SettingsWindow.tsx`, `src/app.css`.

- [ ] **Step 1: The tests**

```diff
diff --git a/apps/desktop/src/settings/updates.test.ts b/apps/desktop/src/settings/updates.test.ts
new file mode 100644
index 0000000..a60bf8a
--- /dev/null
+++ b/apps/desktop/src/settings/updates.test.ts
@@ -0,0 +1,43 @@
+import { describe, expect, it } from "vitest";
+import { updateSummary } from "./updates";
+
+describe("updateSummary", () => {
+  it("offers Check now until a check runs, and while up to date", () => {
+    expect(updateSummary({ state: "unknown" })).toEqual({ line: "Not checked yet", notes: null, problem: null, action: { label: "Check now", run: "check" } });
+    expect(updateSummary({ state: "upToDate" })).toMatchObject({ line: "Voisynk is up to date", action: { run: "check" } });
+    expect(updateSummary({ state: "checking" })).toMatchObject({ line: "Checking…", action: null });
+  });
+
+  it("shows a new version with its notes and Update and restart", () => {
+    expect(updateSummary({ state: "available", version: "0.2.0", notes: "Faster starts.\n" })).toEqual({
+      line: "Version 0.2.0 is available",
+      notes: "Faster starts.",
+      problem: null,
+      action: { label: "Update and restart", run: "install" },
+    });
+    expect(updateSummary({ state: "available", version: "0.2.0", notes: "  " }).notes).toBeNull();
+  });
+
+  it("follows the download, then waits for the reading", () => {
+    expect(updateSummary({ state: "downloading", version: "0.2.0", percent: null })).toMatchObject({ line: "Downloading 0.2.0…", action: null });
+    expect(updateSummary({ state: "downloading", version: "0.2.0", percent: 40 }).line).toBe("Downloading 0.2.0… 40%");
+    expect(updateSummary({ state: "waitingForReading", version: "0.2.0" })).toMatchObject({
+      line: "0.2.0 is installed: Voisynk restarts when the reading stops",
+      action: null,
+    });
+  });
+
+  it("retries what failed: the check, or the install", () => {
+    expect(updateSummary({ state: "failed", error: "Couldn't reach GitHub: offline", version: null })).toEqual({
+      line: "Couldn't check for updates",
+      notes: null,
+      problem: "Couldn't reach GitHub: offline",
+      action: { label: "Retry", run: "check" },
+    });
+    expect(updateSummary({ state: "failed", error: "The update couldn't be verified.", version: "0.2.0" })).toMatchObject({
+      line: "Couldn't update to 0.2.0",
+      problem: "The update couldn't be verified.",
+      action: { label: "Retry", run: "install" },
+    });
+  });
+});
```

- [ ] **Step 2: Run them: they fail**

Run: `cd apps/desktop && npx vitest run src/settings/updates.test.ts 2>&1 | grep -E "Error|Tests"`
Expected: `Error: Cannot find module './updates'`, `Tests  no tests`.

- [ ] **Step 3: The code**

```diff
diff --git a/apps/desktop/src/app.css b/apps/desktop/src/app.css
index 8937033..ec1494c 100644
--- a/apps/desktop/src/app.css
+++ b/apps/desktop/src/app.css
@@ -87,6 +87,7 @@ body.picker { background: transparent; }
 .settings-row { display: flex; justify-content: space-between; align-items: center; margin: 8px 0; gap: 12px; }
 .settings-problem { color: var(--problem); font-size: 13px; }
 .settings-refusal { margin: -4px 0 8px; text-align: right; }
+.settings-notes { margin: 0 0 8px; white-space: pre-line; color: var(--text-soft); font-size: 13px; }
 .settings-hint { margin: -4px 0 8px; text-align: right; color: var(--text-soft); font-size: 13px; }
 .settings-soft { color: var(--text-soft); }
 
diff --git a/apps/desktop/src/reading/useReading.ts b/apps/desktop/src/reading/useReading.ts
index 1f9e19e..d6f49b9 100644
--- a/apps/desktop/src/reading/useReading.ts
+++ b/apps/desktop/src/reading/useReading.ts
@@ -80,13 +80,15 @@ export function useReading(): Reading {
     [url],
   );
 
-  // Announce the reading when it starts to play (not when it loads), so the other windows pause.
+  // Announce the reading when it starts to play (not when it loads), so the other windows pause; and tell the app
+  // when it starts and stops, so an installed update restarts only when nothing is read aloud.
   useEffect(() => {
     let active = false;
     return reader.subscribe((next) => {
       setState(next);
       const now = next.status === "playing" || next.status === "buffering";
       if (now && !active) void emit("reading-started", label);
+      if (now !== active) void commands.setPlaying(now).catch(() => {});
       active = now;
     });
   }, [reader, label]);
diff --git a/apps/desktop/src/settings/SettingsWindow.tsx b/apps/desktop/src/settings/SettingsWindow.tsx
index 781a0e2..81591d8 100644
--- a/apps/desktop/src/settings/SettingsWindow.tsx
+++ b/apps/desktop/src/settings/SettingsWindow.tsx
@@ -16,6 +16,7 @@ import {
 import { recordKey, shortcutLabel } from "./accelerator";
 import { CacheRow } from "./CacheRow";
 import { PermissionList } from "./PermissionList";
+import { UpdatesSection } from "./UpdatesSection";
 
 const POSITIONS: { value: PanelPosition; label: string }[] = [
   { value: "text", label: "Next to the text" },
@@ -39,7 +40,7 @@ const SHORTCUTS: { key: keyof Shortcuts; label: string }[] = [
 
 /**
  * Settings: the two shortcuts, reading, the highlight in the app, where the engine runs, its speech cache, launch at
- * login, and the permissions.
+ * login, updates, and the permissions.
  */
 export function SettingsWindow() {
   const [settings, setSettings] = useState<Settings | null>(null);
@@ -281,6 +282,8 @@ export function SettingsWindow() {
         </label>
       </div>
 
+      <UpdatesSection automatic={settings.checkForUpdates} onAutomatic={(on) => save({ checkForUpdates: on })} />
+
       <h2>Permissions</h2>
       <PermissionList />
       {problem && (
diff --git a/apps/desktop/src/settings/UpdatesSection.tsx b/apps/desktop/src/settings/UpdatesSection.tsx
new file mode 100644
index 0000000..de94016
--- /dev/null
+++ b/apps/desktop/src/settings/UpdatesSection.tsx
@@ -0,0 +1,75 @@
+import { getVersion } from "@tauri-apps/api/app";
+import { listen } from "@tauri-apps/api/event";
+import { useEffect, useRef, useState } from "react";
+import { commands, message, type UpdateState } from "../tauri";
+import { updateSummary } from "./updates";
+
+/**
+ * Settings' Updates section: the version, "Check for updates automatically", and what the app knows about a newer
+ * version, with Check now, Update and restart, or Retry. The menu's "Update to …" item scrolls it into view.
+ */
+export function UpdatesSection({ automatic, onAutomatic }: { automatic: boolean; onAutomatic: (on: boolean) => void }) {
+  const [version, setVersion] = useState<string | null>(null);
+  const [update, setUpdate] = useState<UpdateState>({ state: "unknown" });
+  const [problem, setProblem] = useState<string | null>(null);
+  const section = useRef<HTMLHeadingElement>(null);
+
+  useEffect(() => {
+    let live = true;
+    let heard = false; // an event is at least as new as the first fetch's answer
+    void getVersion().then((v) => live && setVersion(v), () => {});
+    const stops = [
+      listen<UpdateState>("update-state", (event) => {
+        heard = true;
+        setUpdate(event.payload);
+      }),
+      listen("show-updates", () => section.current?.scrollIntoView({ block: "start" })),
+    ];
+    void Promise.all(stops)
+      .then(() => commands.updateState())
+      .then((state) => live && !heard && setUpdate(state))
+      .catch(() => {});
+    return () => {
+      live = false;
+      for (const stop of stops) void stop.then((unlisten) => unlisten());
+    };
+  }, []);
+
+  const summary = updateSummary(update);
+  const run = (action: "check" | "install") => {
+    setProblem(null);
+    (action === "check" ? commands.checkForUpdates() : commands.installUpdate()).catch((err) => setProblem(message(err)));
+  };
+
+  return (
+    <>
+      <h2 ref={section}>Updates</h2>
+      <div className="settings-row">
+        <span>Voisynk {version ?? ""}</span>
+      </div>
+      <div className="settings-row">
+        <label>
+          <input type="checkbox" checked={automatic} onChange={(e) => onAutomatic(e.target.checked)} /> Check for updates
+          automatically
+        </label>
+      </div>
+      <div className="settings-row" aria-live="polite">
+        <span>
+          {summary.line}
+          {summary.problem && <span className="settings-problem"> · {summary.problem}</span>}
+        </span>
+        {summary.action && (
+          <button type="button" onClick={() => run(summary.action!.run)}>
+            {summary.action.label}
+          </button>
+        )}
+      </div>
+      {summary.notes && <p className="settings-notes">{summary.notes}</p>}
+      {problem && (
+        <p className="settings-problem" role="alert">
+          {problem}
+        </p>
+      )}
+    </>
+  );
+}
diff --git a/apps/desktop/src/settings/updates.ts b/apps/desktop/src/settings/updates.ts
new file mode 100644
index 0000000..c3a348c
--- /dev/null
+++ b/apps/desktop/src/settings/updates.ts
@@ -0,0 +1,41 @@
+import type { UpdateState } from "../tauri";
+
+/** What the Updates section says: its line, the release notes, and its button (null for none). */
+export interface UpdateSummary {
+  line: string;
+  notes: string | null;
+  problem: string | null;
+  action: { label: string; run: "check" | "install" } | null;
+}
+
+export function updateSummary(update: UpdateState): UpdateSummary {
+  const check = { label: "Check now", run: "check" } as const;
+  switch (update.state) {
+    case "unknown":
+      return { line: "Not checked yet", notes: null, problem: null, action: check };
+    case "checking":
+      return { line: "Checking…", notes: null, problem: null, action: null };
+    case "upToDate":
+      return { line: "Voisynk is up to date", notes: null, problem: null, action: check };
+    case "available":
+      return {
+        line: `Version ${update.version} is available`,
+        notes: update.notes.trim() || null,
+        problem: null,
+        action: { label: "Update and restart", run: "install" },
+      };
+    case "downloading":
+      return {
+        line: update.percent === null ? `Downloading ${update.version}…` : `Downloading ${update.version}… ${update.percent}%`,
+        notes: null,
+        problem: null,
+        action: null,
+      };
+    case "waitingForReading":
+      return { line: `${update.version} is installed: Voisynk restarts when the reading stops`, notes: null, problem: null, action: null };
+    case "failed":
+      return update.version === null
+        ? { line: "Couldn't check for updates", notes: null, problem: update.error, action: { label: "Retry", run: "check" } }
+        : { line: `Couldn't update to ${update.version}`, notes: null, problem: update.error, action: { label: "Retry", run: "install" } };
+  }
+}
diff --git a/apps/desktop/src/tauri.ts b/apps/desktop/src/tauri.ts
index e124ae9..5837865 100644
--- a/apps/desktop/src/tauri.ts
+++ b/apps/desktop/src/tauri.ts
@@ -45,8 +45,23 @@ export interface Settings {
   autoplay: boolean;
   panelPosition: PanelPosition;
   highlight: HighlightSettings;
+  /** Look for a new version at launch and every 6 hours. */
+  checkForUpdates: boolean;
 }
 
+/** What Settings shows about updates (updates.rs UpdateState). */
+export type UpdateState =
+  | { state: "unknown" }
+  | { state: "checking" }
+  | { state: "upToDate" }
+  | { state: "available"; version: string; notes: string }
+  /** `percent` once the download's size is known. */
+  | { state: "downloading"; version: string; percent: number | null }
+  /** Installed: Voisynk restarts when no window is reading aloud. */
+  | { state: "waitingForReading"; version: string }
+  /** `version`: the update being installed when it failed; null for a failed check. */
+  | { state: "failed"; error: string; version: string | null };
+
 /** Core's Range in the copied text, as the highlight in the app takes it. */
 export interface Span {
   start: number;
@@ -125,6 +140,13 @@ export const commands = {
   highlightEnd: () => invoke<void>("highlight_end"),
   /** Resizes the panel to `height` points, keeping it on its screen; `bar`: it shows the bar. */
   fitPanel: (height: number, bar: boolean) => invoke<void>("fit_panel", { height, bar }),
+  updateState: () => invoke<UpdateState>("update_state"),
+  /** "Check now": the answer comes as "update-state" events. */
+  checkForUpdates: () => invoke<void>("check_for_updates"),
+  /** Downloads and installs the update found, then restarts once no window is reading aloud. */
+  installUpdate: () => invoke<void>("install_update"),
+  /** This window started or stopped reading aloud. */
+  setPlaying: (playing: boolean) => invoke<void>("set_playing", { playing }),
 };
 
 /** A readable message for anything thrown, including the helper's and commands' error objects. */
```

- [ ] **Step 4: Run the tests and the type check: all pass**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: `Tests  73 passed (73)`, `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/settings/updates.ts apps/desktop/src/settings/updates.test.ts apps/desktop/src/settings/UpdatesSection.tsx apps/desktop/src/settings/SettingsWindow.tsx apps/desktop/src/tauri.ts apps/desktop/src/reading/useReading.ts apps/desktop/src/app.css
git commit -m "feat(desktop): Settings shows updates and installs them; reading windows say when they play"
```

---

### Task 3: Making a release

**Files:** Create `apps/desktop/scripts/release-lib.mjs`, `release-lib.test.mjs`, `release.mjs`, `set-version.mjs`, `set-version.test.mjs`. Modify `apps/desktop/scripts/package.sh`, `apps/desktop/package.json`, `apps/desktop/src-tauri/tauri.bundle.json`.

- [ ] **Step 1: The tests**

```diff
diff --git a/apps/desktop/scripts/release-lib.test.mjs b/apps/desktop/scripts/release-lib.test.mjs
new file mode 100644
index 0000000..eb4bb9c
--- /dev/null
+++ b/apps/desktop/scripts/release-lib.test.mjs
@@ -0,0 +1,85 @@
+import { describe, expect, it } from "vitest";
+import { feed, notesFor, problems } from "./release-lib.mjs";
+
+const CHANGELOG = `# Changelog
+
+## 0.2.0 — 2026-11-20
+
+- Updates install themselves.
+- Faster first reading.
+
+## 0.1.0
+
+- The first release.
+`;
+
+describe("notesFor", () => {
+  it("takes the version's section, up to the next one", () => {
+    expect(notesFor(CHANGELOG, "0.2.0")).toBe("- Updates install themselves.\n- Faster first reading.");
+    expect(notesFor(CHANGELOG, "0.1.0")).toBe("- The first release.");
+  });
+
+  it("is null without a section, or with an empty one", () => {
+    expect(notesFor(CHANGELOG, "0.3.0")).toBeNull();
+    expect(notesFor(CHANGELOG, "0.2")).toBeNull();
+    expect(notesFor("## 0.4.0\n\n## 0.3.0\n- x", "0.4.0")).toBeNull();
+  });
+});
+
+describe("feed", () => {
+  const date = new Date("2026-11-20T10:00:00Z");
+
+  it("points at the archive on the version's GitHub release", () => {
+    expect(feed({ version: "0.2.0", notes: "- x", date, signature: "c2ln" })).toEqual({
+      version: "0.2.0",
+      notes: "- x",
+      pub_date: "2026-11-20T10:00:00.000Z",
+      platforms: {
+        "darwin-aarch64": { signature: "c2ln", url: "https://github.com/devwalex/voisynk/releases/download/v0.2.0/Voisynk.app.tar.gz" },
+      },
+    });
+  });
+
+  it("can point at a test server instead", () => {
+    const local = feed({ version: "0.1.1", notes: "", date, signature: "c2ln", base: "http://127.0.0.1:8765" });
+    expect(local.platforms["darwin-aarch64"].url).toBe("http://127.0.0.1:8765/Voisynk.app.tar.gz");
+  });
+});
+
+describe("problems", () => {
+  const ready = {
+    branch: "main",
+    clean: true,
+    head: "abc",
+    originMain: "abc",
+    version: "0.2.0",
+    tagged: false,
+    draft: false,
+    notes: "- x",
+    identity: "Voisynk Local",
+    signingIdentity: true,
+    updateKey: true,
+    updateKeyPassword: true,
+    githubToken: true,
+  };
+
+  it("lets a release go ahead when everything is in place", () => {
+    expect(problems(ready)).toEqual([]);
+  });
+
+  it("says what stops it, each in its own words", () => {
+    expect(problems({ ...ready, branch: "feature/x" })).toEqual(["Run it on main (this is feature/x)."]);
+    expect(problems({ ...ready, clean: false })).toEqual(["Commit or remove the local changes first."]);
+    expect(problems({ ...ready, originMain: "def" })).toEqual(["Main isn't level with GitHub's: pull (or push) first."]);
+    expect(problems({ ...ready, tagged: true })).toEqual(["v0.2.0 is released already: set a new version (npm run set-version) through a PR."]);
+    expect(problems({ ...ready, notes: null })).toEqual(['CHANGELOG.md has no "## 0.2.0" section.']);
+    expect(problems({ ...ready, signingIdentity: false })).toEqual(['No "Voisynk Local" signing certificate in the keychain (README: Building Voisynk.app).']);
+    expect(problems({ ...ready, updateKey: false })).toEqual(["No update key at ~/.tauri/voisynk-updater.key (README: Making a release)."]);
+    expect(problems({ ...ready, updateKeyPassword: false })).toEqual(['No "voisynk-updater-key" password in the keychain (README: Making a release).']);
+    expect(problems({ ...ready, githubToken: false })).toEqual(['No "voisynk-github-token" in the keychain (README: Making a release).']);
+  });
+
+  it("finishes a release whose draft is waiting, even though its tag exists", () => {
+    expect(problems({ ...ready, tagged: true, draft: true })).toEqual([]);
+  });
+});
diff --git a/apps/desktop/scripts/set-version.test.mjs b/apps/desktop/scripts/set-version.test.mjs
new file mode 100644
index 0000000..887bf0a
--- /dev/null
+++ b/apps/desktop/scripts/set-version.test.mjs
@@ -0,0 +1,48 @@
+import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
+import { tmpdir } from "node:os";
+import { join, resolve } from "node:path";
+import { afterEach, describe, expect, it } from "vitest";
+import { setVersion } from "./set-version.mjs";
+
+const root = resolve(import.meta.dirname, "../../..");
+const FILES = [
+  "apps/desktop/src-tauri/tauri.conf.json",
+  "apps/desktop/package.json",
+  "apps/desktop/src-tauri/Cargo.toml",
+  "apps/desktop/src-tauri/Cargo.lock",
+  "package-lock.json",
+];
+
+describe("setVersion", () => {
+  let copy = "";
+  afterEach(() => rmSync(copy, { recursive: true, force: true }));
+
+  function copyOfTheRepository() {
+    copy = mkdtempSync(join(tmpdir(), "voisynk-version-"));
+    for (const file of FILES) cpSync(join(root, file), join(copy, file), { recursive: true });
+    return copy;
+  }
+
+  it("changes the app's version in each file and nothing else", () => {
+    const dir = copyOfTheRepository();
+    const before = Object.fromEntries(FILES.map((f) => [f, readFileSync(join(dir, f), "utf8")]));
+    expect(setVersion(dir, "9.8.7")).toEqual(FILES);
+    for (const file of FILES) {
+      const after = readFileSync(join(dir, file), "utf8");
+      const changed = after.split("\n").filter((line, i) => line !== before[file].split("\n")[i]);
+      expect(changed, file).toHaveLength(1);
+      expect(changed[0], file).toContain("9.8.7");
+    }
+    expect(JSON.parse(readFileSync(join(dir, "apps/desktop/src-tauri/tauri.conf.json"), "utf8")).version).toBe("9.8.7");
+  });
+
+  it("refuses what isn't a version, and a file without it, changing nothing", () => {
+    const dir = copyOfTheRepository();
+    expect(() => setVersion(dir, "v1.2")).toThrow("isn't a version");
+    const conf = join(dir, "apps/desktop/src-tauri/tauri.conf.json");
+    writeFileSync(join(dir, "apps/desktop/src-tauri/Cargo.lock"), "nothing here");
+    const before = readFileSync(conf, "utf8");
+    expect(() => setVersion(dir, "9.8.7")).toThrow("Couldn't find the version in apps/desktop/src-tauri/Cargo.lock");
+    expect(readFileSync(conf, "utf8")).toBe(before);
+  });
+});
```

- [ ] **Step 2: Run them: they fail**

Run: `cd apps/desktop && npx vitest run scripts 2>&1 | grep -E "Error:|Test Files"`
Expected: `Cannot find module './release-lib.mjs'`, `Cannot find module './set-version.mjs'`, `Test Files  2 failed (2)`.

- [ ] **Step 3: The code**

```diff
diff --git a/apps/desktop/package.json b/apps/desktop/package.json
index f556af4..674a256 100644
--- a/apps/desktop/package.json
+++ b/apps/desktop/package.json
@@ -8,6 +8,8 @@
     "build": "vite build",
     "tauri": "tauri",
     "package": "scripts/package.sh",
+    "release": "node scripts/release.mjs",
+    "set-version": "node scripts/set-version.mjs",
     "test": "vitest run",
     "typecheck": "tsc --noEmit"
   },
diff --git a/apps/desktop/scripts/package.sh b/apps/desktop/scripts/package.sh
index 6d7f9b0..2ef8449 100755
--- a/apps/desktop/scripts/package.sh
+++ b/apps/desktop/scripts/package.sh
@@ -1,10 +1,15 @@
 #!/usr/bin/env bash
-# Builds Voisynk.app and its .dmg for Apple Silicon: the macOS helper, a pinned uv, then `tauri build` with the
-# bundle settings (tauri.bundle.json: the helper and uv inside the app, the engine's code as resources), then the
-# disk image.
+# Builds Voisynk.app, its update archive and its .dmg for Apple Silicon: the macOS helper, a pinned uv, then `tauri
+# build` with the bundle settings (tauri.bundle.json: the helper and uv inside the app, the engine's code as
+# resources, the update archive), then the disk image. `npm run release` runs it to publish a version.
 #
 # Needs APPLE_SIGNING_IDENTITY: "Voisynk Local" (the certificate the README makes), or "-" for an ad-hoc build.
 # macOS ties Accessibility and Screen Recording to the signature, and an ad-hoc one changes with every build.
+# The update archive is signed with the update key, ~/.tauri/voisynk-updater.key, its password in the keychain as
+# "voisynk-updater-key" (README: Making a release); TAURI_SIGNING_PRIVATE_KEY(_PASSWORD) replace them when set.
+# VOISYNK_UPDATE_FEED: a test build, which checks that feed (plain http allowed) instead of GitHub's.
+# APPLE_API_ISSUER, APPLE_API_KEY and APPLE_API_KEY_PATH (an App Store Connect API key): Tauri notarizes the app,
+# and the disk image is notarized here; without them, nothing is notarized.
 set -euo pipefail
 
 UV_VERSION=0.11.23
@@ -27,6 +32,16 @@ if [ "$APPLE_SIGNING_IDENTITY" != "-" ] && ! security find-identity -v -p codesi
   echo "No valid code-signing identity \"$APPLE_SIGNING_IDENTITY\" in the keychain: see the README (Building Voisynk.app)." >&2
   exit 1
 fi
+if [ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
+  key="$HOME/.tauri/voisynk-updater.key"
+  if [ ! -f "$key" ]; then
+    echo "No update key at $key: see the README (Making a release)." >&2
+    exit 1
+  fi
+  TAURI_SIGNING_PRIVATE_KEY="$(cat "$key")"
+  TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-$(security find-generic-password -s voisynk-updater-key -w 2>/dev/null || true)}"
+  export TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD
+fi
 mkdir -p "$binaries"
 
 echo "── The macOS helper"
@@ -49,7 +64,12 @@ mv "$binaries/uv" "$binaries/uv-$TARGET"
 
 echo "── Voisynk.app"
 cd "$desktop"
-npx tauri build --target "$TARGET" --bundles app --config src-tauri/tauri.bundle.json
+configs=(--config src-tauri/tauri.bundle.json)
+if [ -n "${VOISYNK_UPDATE_FEED:-}" ]; then
+  echo "A test build: it checks $VOISYNK_UPDATE_FEED for updates." >&2
+  configs+=(--config "{\"plugins\":{\"updater\":{\"endpoints\":[\"$VOISYNK_UPDATE_FEED\"],\"dangerousInsecureTransportProtocol\":true}}}")
+fi
+npx tauri build --target "$TARGET" --bundles app "${configs[@]}"
 
 echo "── The disk image"
 # hdiutil rather than Tauri's dmg bundler, which lays its window out by scripting Finder (and times out without
@@ -63,4 +83,11 @@ ln -s /Applications "$stage/Applications"
 mkdir -p "$bundle/dmg"
 dmg="$bundle/dmg/Voisynk_${version}_aarch64.dmg"
 hdiutil create -volname Voisynk -srcfolder "$stage" -ov -format UDZO "$dmg" >/dev/null
+if [ -n "${APPLE_API_ISSUER:-}" ] && [ -n "${APPLE_API_KEY:-}" ] && [ -n "${APPLE_API_KEY_PATH:-}" ]; then
+  echo "── Notarizing the disk image"
+  xcrun notarytool submit "$dmg" --key "$APPLE_API_KEY_PATH" --key-id "$APPLE_API_KEY" --issuer "$APPLE_API_ISSUER" --wait
+  xcrun stapler staple "$dmg"
+else
+  echo "Not notarized: no Apple credentials (APPLE_API_ISSUER, APPLE_API_KEY, APPLE_API_KEY_PATH)." >&2
+fi
 echo "$dmg"
diff --git a/apps/desktop/scripts/release-lib.mjs b/apps/desktop/scripts/release-lib.mjs
new file mode 100644
index 0000000..0b044db
--- /dev/null
+++ b/apps/desktop/scripts/release-lib.mjs
@@ -0,0 +1,39 @@
+// What `npm run release` decides, kept apart from what it does so it can be tested (release-lib.test.mjs).
+
+export const REPOSITORY = "devwalex/voisynk";
+
+/** The notes for `version` in CHANGELOG.md: the text under its "## <version>" heading, or null if there's none. */
+export function notesFor(changelog, version) {
+  const lines = changelog.split("\n");
+  const start = lines.findIndex((line) => line.trim() === `## ${version}` || line.startsWith(`## ${version} `));
+  if (start < 0) return null;
+  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
+  const notes = lines.slice(start + 1, end < 0 ? undefined : end).join("\n").trim();
+  return notes || null;
+}
+
+/** latest.json, the feed every copy of Voisynk checks. `base`: where the archive is (GitHub's release, by default). */
+export function feed({ version, notes, date, signature, base = `https://github.com/${REPOSITORY}/releases/download/v${version}` }) {
+  return {
+    version,
+    notes,
+    pub_date: date.toISOString(),
+    platforms: { "darwin-aarch64": { signature, url: `${base}/Voisynk.app.tar.gz` } },
+  };
+}
+
+/** What stops a release, from what the script found (an empty list: go ahead). */
+export function problems(found) {
+  const tag = `v${found.version}`;
+  const stops = [];
+  if (found.branch !== "main") stops.push(`Run it on main (this is ${found.branch}).`);
+  if (!found.clean) stops.push("Commit or remove the local changes first.");
+  if (found.head !== found.originMain) stops.push("Main isn't level with GitHub's: pull (or push) first.");
+  if (found.tagged && !found.draft) stops.push(`${tag} is released already: set a new version (npm run set-version) through a PR.`);
+  if (found.notes === null) stops.push(`CHANGELOG.md has no "## ${found.version}" section.`);
+  if (!found.signingIdentity) stops.push(`No "${found.identity}" signing certificate in the keychain (README: Building Voisynk.app).`);
+  if (!found.updateKey) stops.push("No update key at ~/.tauri/voisynk-updater.key (README: Making a release).");
+  if (!found.updateKeyPassword) stops.push('No "voisynk-updater-key" password in the keychain (README: Making a release).');
+  if (!found.githubToken) stops.push('No "voisynk-github-token" in the keychain (README: Making a release).');
+  return stops;
+}
diff --git a/apps/desktop/scripts/release.mjs b/apps/desktop/scripts/release.mjs
new file mode 100644
index 0000000..9c29642
--- /dev/null
+++ b/apps/desktop/scripts/release.mjs
@@ -0,0 +1,145 @@
+// npm run release (from apps/desktop): builds Voisynk, signs its update, and publishes it as the newest GitHub
+// release, which every copy of Voisynk then offers. Run it on main once the version's PR is merged (README: Making a
+// release). What it decides is in release-lib.mjs.
+//
+// npm run release -- --local http://127.0.0.1:8765: a test release on this Mac, nothing published. The app built
+// checks that address for updates, and the folder printed at the end holds what to serve there.
+import { execFileSync, spawnSync } from "node:child_process";
+import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
+import { homedir } from "node:os";
+import { join, resolve } from "node:path";
+import { feed, notesFor, problems, REPOSITORY } from "./release-lib.mjs";
+
+const desktop = resolve(import.meta.dirname, "..");
+const root = resolve(desktop, "../..");
+const bundle = join(desktop, "src-tauri/target/aarch64-apple-darwin/release/bundle");
+const API = `https://api.github.com/repos/${REPOSITORY}`;
+const UPLOADS = `https://uploads.github.com/repos/${REPOSITORY}`;
+
+function git(...args) {
+  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
+}
+
+/** A keychain password (security's generic passwords), or null. */
+function keychain(service) {
+  try {
+    return execFileSync("security", ["find-generic-password", "-s", service, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
+  } catch {
+    return null;
+  }
+}
+
+function stop(lines) {
+  for (const line of [lines].flat()) console.error(line);
+  process.exit(1);
+}
+
+async function github(token, method, url, body, type = "application/json") {
+  const response = await fetch(url.startsWith("https://") ? url : `${API}${url}`, {
+    method,
+    headers: {
+      Authorization: `Bearer ${token}`,
+      Accept: "application/vnd.github+json",
+      "X-GitHub-Api-Version": "2022-11-28",
+      ...(body === undefined ? {} : { "Content-Type": type }),
+    },
+    body: body === undefined || body instanceof Uint8Array ? body : JSON.stringify(body),
+  });
+  if (!response.ok) throw new Error(`GitHub: ${method} ${url}: ${response.status} ${await response.text()}`);
+  return response.status === 204 ? null : response.json();
+}
+
+const local = process.argv.includes("--local") ? process.argv[process.argv.indexOf("--local") + 1] : null;
+if (process.argv.includes("--local") && !/^http:\/\/127\.0\.0\.1:\d+$/.test(local ?? "")) stop("--local takes an address like http://127.0.0.1:8765");
+const version = JSON.parse(readFileSync(join(desktop, "src-tauri/tauri.conf.json"), "utf8")).version;
+const tag = `v${version}`;
+const identity = process.env.APPLE_SIGNING_IDENTITY || "Voisynk Local";
+const changelog = existsSync(join(root, "CHANGELOG.md")) ? readFileSync(join(root, "CHANGELOG.md"), "utf8") : "";
+const notes = notesFor(changelog, version);
+const token = local ? null : keychain("voisynk-github-token");
+
+// 1. Checks, before building anything.
+let draft = null;
+if (!local) {
+  git("fetch", "--quiet", "origin", "main");
+  const tagged = git("tag", "--list", tag) !== "" || git("ls-remote", "--tags", "origin", `refs/tags/${tag}`) !== "";
+  if (token) {
+    const releases = await github(token, "GET", "/releases?per_page=100");
+    draft = releases.find((release) => release.tag_name === tag && release.draft) ?? null;
+  }
+  const signing = execFileSync("security", ["find-identity", "-v", "-p", "codesigning"], { encoding: "utf8" });
+  const found = {
+    branch: git("rev-parse", "--abbrev-ref", "HEAD"),
+    clean: git("status", "--porcelain") === "",
+    head: git("rev-parse", "HEAD"),
+    originMain: git("rev-parse", "origin/main"),
+    version,
+    tagged,
+    draft: draft !== null,
+    notes,
+    identity,
+    signingIdentity: signing.includes(`"${identity}"`),
+    updateKey: existsSync(join(homedir(), ".tauri/voisynk-updater.key")),
+    updateKeyPassword: keychain("voisynk-updater-key") !== null,
+    githubToken: token !== null,
+  };
+  const stops = problems(found);
+  if (stops.length) stop([`Can't release ${version}:`, ...stops.map((line) => `  - ${line}`)]);
+}
+
+// 2. Build: the app, its update archive and signature, and the disk image.
+const feedAddress = local ? `${local}/latest.json` : null;
+const built = spawnSync(join(desktop, "scripts/package.sh"), {
+  cwd: desktop,
+  stdio: "inherit",
+  env: { ...process.env, APPLE_SIGNING_IDENTITY: identity, ...(feedAddress ? { VOISYNK_UPDATE_FEED: feedAddress } : {}) },
+});
+if (built.status !== 0) stop("The build failed (above).");
+const app = join(bundle, "macos/Voisynk.app");
+const archive = join(bundle, "macos/Voisynk.app.tar.gz");
+const dmg = join(bundle, `dmg/Voisynk_${version}_aarch64.dmg`);
+
+// 3. The feed.
+const latest = feed({
+  version,
+  notes: notes ?? "",
+  date: new Date(),
+  signature: readFileSync(`${archive}.sig`, "utf8").trim(),
+  ...(local ? { base: local } : {}),
+});
+const feedFile = join(bundle, "latest.json");
+writeFileSync(feedFile, `${JSON.stringify(latest, null, 2)}\n`);
+
+// 4. Check the build before anything leaves this Mac.
+const verified = spawnSync("codesign", ["--verify", "--strict", "--deep", app], { stdio: "inherit" });
+if (verified.status !== 0) stop("The app's code signature doesn't verify (above).");
+const appVersion = execFileSync("plutil", ["-extract", "CFBundleShortVersionString", "raw", join(app, "Contents/Info.plist")], { encoding: "utf8" }).trim();
+if (appVersion !== version || latest.version !== version) stop(`Versions disagree: the app ${appVersion}, latest.json ${latest.version}, the tag ${tag}.`);
+
+if (local) {
+  const folder = join(bundle, "local-release");
+  mkdirSync(folder, { recursive: true });
+  copyFileSync(archive, join(folder, "Voisynk.app.tar.gz"));
+  copyFileSync(feedFile, join(folder, "latest.json"));
+  console.log(`\nA test release of ${version}, checking ${feedAddress}. To offer it as an update, serve its folder:`);
+  console.log(`  python3 -m http.server ${new URL(local).port} --bind 127.0.0.1 --directory '${folder}'`);
+  console.log(`The app: ${app}`);
+  process.exit(0);
+}
+
+// 5. Publish: the tag, a draft release with the three files, then the release itself.
+if (git("tag", "--list", tag) === "") git("tag", tag, "HEAD");
+if (git("ls-remote", "--tags", "origin", `refs/tags/${tag}`) === "") git("push", "--quiet", "origin", tag);
+const release = draft ?? (await github(token, "POST", "/releases", { tag_name: tag, name: `Voisynk ${version}`, body: notes, draft: true }));
+for (const [name, file, type] of [
+  ["Voisynk.dmg", dmg, "application/x-apple-diskimage"],
+  ["Voisynk.app.tar.gz", archive, "application/gzip"],
+  ["latest.json", feedFile, "application/json"],
+]) {
+  const old = release.assets?.find((asset) => asset.name === name);
+  if (old) await github(token, "DELETE", `/releases/assets/${old.id}`); // half-uploaded by an earlier run
+  console.log(`── Uploading ${name}`);
+  await github(token, "POST", `${UPLOADS}/releases/${release.id}/assets?name=${name}`, readFileSync(file), type);
+}
+const published = await github(token, "PATCH", `/releases/${release.id}`, { draft: false, make_latest: "true" });
+console.log(`\nVoisynk ${version} is out: ${published.html_url}`);
diff --git a/apps/desktop/scripts/set-version.mjs b/apps/desktop/scripts/set-version.mjs
new file mode 100644
index 0000000..35e2c40
--- /dev/null
+++ b/apps/desktop/scripts/set-version.mjs
@@ -0,0 +1,36 @@
+// npm run set-version -- 0.2.0 (from apps/desktop): sets Voisynk's version everywhere it lives, for a release's PR.
+import { readFileSync, writeFileSync } from "node:fs";
+import { join, resolve } from "node:path";
+import { pathToFileURL } from "node:url";
+
+/** Each file holding the version (from the repository's root), and the text around it. */
+const PLACES = [
+  ["apps/desktop/src-tauri/tauri.conf.json", /("version": ")[^"]+(")/],
+  ["apps/desktop/package.json", /("version": ")[^"]+(")/],
+  ["apps/desktop/src-tauri/Cargo.toml", /(\[package\]\nname = "voisynk-desktop"\nversion = ")[^"]+(")/],
+  ["apps/desktop/src-tauri/Cargo.lock", /(name = "voisynk-desktop"\nversion = ")[^"]+(")/],
+  ["package-lock.json", /("apps\/desktop": \{\n\s+"name": "@voisynk\/desktop",\n\s+"version": ")[^"]+(")/],
+];
+
+/** Set the version in each place under `root`; throws, changing nothing, if one isn't where it's expected. */
+export function setVersion(root, version) {
+  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`${version} isn't a version like 0.2.0`);
+  const changed = PLACES.map(([file, pattern]) => {
+    const text = readFileSync(join(root, file), "utf8");
+    if (!pattern.test(text)) throw new Error(`Couldn't find the version in ${file}`);
+    return [file, text.replace(pattern, `$1${version}$2`)];
+  });
+  for (const [file, text] of changed) writeFileSync(join(root, file), text);
+  return changed.map(([file]) => file);
+}
+
+if (import.meta.url === pathToFileURL(process.argv[1]).href) {
+  const version = process.argv[2] ?? "";
+  try {
+    for (const file of setVersion(resolve(import.meta.dirname, "../../.."), version)) console.log(`${version}  ${file}`);
+    console.log("Add a section for it to CHANGELOG.md, then open a PR.");
+  } catch (err) {
+    console.error(err instanceof Error ? err.message : err);
+    process.exit(1);
+  }
+}
diff --git a/apps/desktop/src-tauri/tauri.bundle.json b/apps/desktop/src-tauri/tauri.bundle.json
index 54dff59..4ef80bd 100644
--- a/apps/desktop/src-tauri/tauri.bundle.json
+++ b/apps/desktop/src-tauri/tauri.bundle.json
@@ -14,6 +14,7 @@
       "../../../adapters/speech/kokoro/uv.lock": "engines/kokoro/uv.lock",
       "../../../adapters/speech/kokoro/.python-version": "engines/kokoro/.python-version"
     },
-    "macOS": { "minimumSystemVersion": "15.2" }
+    "macOS": { "minimumSystemVersion": "15.2" },
+    "createUpdaterArtifacts": true
   }
 }
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && bash -n scripts/package.sh && node --check scripts/release.mjs && echo scripts ok`
Expected: `Tests  82 passed (82)`, `scripts ok`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/scripts/release-lib.mjs apps/desktop/scripts/release-lib.test.mjs apps/desktop/scripts/release.mjs apps/desktop/scripts/set-version.mjs apps/desktop/scripts/set-version.test.mjs apps/desktop/scripts/package.sh apps/desktop/package.json apps/desktop/src-tauri/tauri.bundle.json
git commit -m "feat(desktop): npm run release builds, signs and publishes a version; set-version for its PR"
```

---

### Task 4: The README and the changelog

- [ ] **Step 1: Apply**

````diff
diff --git a/CHANGELOG.md b/CHANGELOG.md
new file mode 100644
index 0000000..5101af7
--- /dev/null
+++ b/CHANGELOG.md
@@ -0,0 +1,9 @@
+# Changelog
+
+What's new in each version of Voisynk. `npm run release` publishes a version's section as its release notes, which Settings shows before updating.
+
+## 0.1.0
+
+- Read any text on your Mac aloud, with each word highlighted as it's spoken: a selection (⌥Space), a pick from the screen (⌥⇧Space), the clipboard, or a text file.
+- Kokoro voices, run on your Mac: nothing you read leaves it.
+- Updates install themselves: Voisynk checks for a new version at launch and every 6 hours, and asks before updating.
diff --git a/README.md b/README.md
index 4852d1e..ba07732 100644
--- a/README.md
+++ b/README.md
@@ -71,4 +71,32 @@ The first build asks for keychain access to the certificate: choose Always Allow
 
 `APPLE_SIGNING_IDENTITY="-"` signs ad-hoc instead: the app works, but macOS asks for its permissions again after every update.
 
+The build also signs an update archive (`macos/Voisynk.app.tar.gz`), so it needs the update key: see below.
+
+### Making a release
+
+Every copy of Voisynk checks `https://github.com/devwalex/voisynk/releases/latest/download/latest.json` at launch and every 6 hours, and offers a newer version in its menu and in Settings. Releases are published from this Mac.
+
+Once, before the first release:
+1. The update key, which signs every update (copies of Voisynk accept only updates signed with it):
+   ```bash
+   npx tauri signer generate -w ~/.tauri/voisynk-updater.key          # asks for a password
+   security add-generic-password -s voisynk-updater-key -a "$USER" -w  # asks for that password again
+   ```
+   Its public half, `~/.tauri/voisynk-updater.key.pub`, goes in `apps/desktop/src-tauri/tauri.conf.json` (`plugins.updater.pubkey`) through a PR. **Back up the key file and its password**, in a password manager: if they're lost, no installed copy can update itself again, and everyone has to download the new version by hand.
+2. A GitHub token: GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token, with access to `devwalex/voisynk` only, the permission Contents: Read and write, and an expiry date. Then:
+   ```bash
+   security add-generic-password -s voisynk-github-token -a "$USER" -w  # paste the token
+   ```
+
+Each release:
+1. Through a PR: `npm run set-version -w apps/desktop -- 0.2.0`, and a `## 0.2.0` section in `CHANGELOG.md`, whose text becomes the release's notes (Settings shows them too).
+2. Once it's merged, on main: `npm run release -w apps/desktop`. It checks that everything is in place, builds and signs the app and its update, and publishes `Voisynk.dmg`, `Voisynk.app.tar.gz` and `latest.json` as the newest release. If it stops partway, run it again: it finishes the draft it left.
+
+`https://github.com/devwalex/voisynk/releases/latest/download/Voisynk.dmg` is always the newest installer.
+
+To try an update without publishing anything, `npm run release -w apps/desktop -- --local http://127.0.0.1:8765` builds a test app that checks that address instead of GitHub, and prints how to serve its update there.
+
+Notarization, once there's an Apple Developer account: set `APPLE_SIGNING_IDENTITY` to the Developer ID certificate, and `APPLE_API_ISSUER`, `APPLE_API_KEY` and `APPLE_API_KEY_PATH` to an App Store Connect API key. The app and the disk image are then notarized as they're built; without them, the build says it isn't notarized and carries on.
+
 `experiments/day3-timing/generate-all.sh` still generates audio ahead of time into `experiments/day3-timing/out/` (gitignored); the page no longer needs it.
````

- [ ] **Step 2: Commit**

```bash
git add README.md CHANGELOG.md
git commit -m "docs: making a release, and a changelog"
```

---

### Task 5: Every suite, an update on the user's Mac, and the decision log

- [ ] **Step 1: Every suite**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
(cd interfaces/browser && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep "test result" | head -1)
(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)
(cd adapters/speech/kokoro && uv run python -m unittest 2>&1 | tail -1)
```

Expected: Core 357, desktop 82 and `tsc ok`, browser 19, Rust 101, Swift 128, engine `OK` (121).

- [ ] **Step 2: Two local test releases** (nothing published; from the worktree)

```bash
cd apps/desktop
npm run release -- --local http://127.0.0.1:8765          # 0.1.0, checking the local feed
B=src-tauri/target/aarch64-apple-darwin/release/bundle
mkdir -p ~/Applications && ditto $B/macos/Voisynk.app ~/Applications/Voisynk.app
ditto $B/macos/Voisynk.app /tmp/Voisynk-0.1.0-test.app      # kept, for the tampering check
npm run set-version -- 0.1.1
printf '\n## 0.1.1\n\n- A test update.\n' >> ../../CHANGELOG.md
npm run release -- --local http://127.0.0.1:8765          # 0.1.1: the update, in $B/local-release
git -C ../.. checkout -- CHANGELOG.md package-lock.json apps/desktop/package.json apps/desktop/src-tauri/tauri.conf.json apps/desktop/src-tauri/Cargo.toml apps/desktop/src-tauri/Cargo.lock
git -C ../.. status --short                               # nothing: the version is 0.1.0 again
```

- [ ] **Step 3: The user's check on the Mac**

The user quits Voisynk, then serves the update and opens the test copy:

```bash
python3 -m http.server 8765 --bind 127.0.0.1 --directory .worktrees/auto-update/apps/desktop/src-tauri/target/aarch64-apple-darwin/release/bundle/local-release
open ~/Applications/Voisynk.app
```

1. Within a minute the menu has "Update to 0.1.1…"; it opens Settings at Updates: "Version 0.1.1 is available", "- A test update.", "Update and restart".
2. Start reading something, then click "Update and restart": "Downloading 0.1.1…", then "0.1.1 is installed: Voisynk restarts when the reading stops". Pausing the reading restarts Voisynk.
3. After the restart, Settings says "Voisynk 0.1.1" and "Voisynk is up to date" after Check now; reading a selection works without macOS asking for permissions again.
4. Tampering: quit, `rm -rf ~/Applications/Voisynk.app && ditto /tmp/Voisynk-0.1.0-test.app ~/Applications/Voisynk.app`, append a byte to the served archive (`printf x >> …/local-release/Voisynk.app.tar.gz`), open the test copy and click "Update and restart": "Couldn't update to 0.1.1 · The update couldn't be verified.", and it's still 0.1.0.
5. "Check for updates automatically" off, then on: turning it on checks at once.
6. Afterwards: quit the test copy, stop the server, `rm -rf ~/Applications/Voisynk.app /tmp/Voisynk-0.1.0-test.app`, and open the real Voisynk again.

- [x] **Step 4: The decision log**

Append to `TECHNICAL_DECISION.md`, after §29, filling **Found while checking** with anything Step 3 turned up:

```markdown
# 30. Updates that install themselves (2026-11-05)

Item 1 of what's left before Voisynk is for other people's Macs (§23's "Still open"), without the Apple account yet. Spec: `docs/superpowers/specs/2026-11-05-auto-update-design.md`.

- **Split in three:** a build ready for notarization, auto-update, and an engine update made offline. The first turned out to be done: Tauri signs with the hardened runtime by default, and the installed app had used it since Oct 28 (setup, screen picks, permissions). What was left of it, notarizing once there are Apple credentials, is folded in here. The third comes next. A clean-Mac test is skipped for now.
- **Releases on GitHub:** the repository becomes public (open source), and every copy checks `releases/latest/download/latest.json` at launch and every 6 hours ("Check for updates automatically" in Settings, on by default). A failed timed check is only logged.
- **Ask, then install:** a newer version shows as "Update to 0.2.0…" in the menu and in Settings' Updates section with its notes; "Update and restart" downloads it, checks it and replaces the app, then restarts at once, or when the reading stops (the panel and reader report when they play).
- **Tauri's updater plugin:** it checks the feed, verifies the archive with our update key (minisign; the private half in `~/.tauri`, its password in the keychain, both backed up) and swaps the app. `requireSignedVersion` is on from the first release: the signature carries the version, so a tampered feed can't offer an old, validly signed release as new. The plugin asks for an administrator password where the app's folder isn't writable; the disk image and a translocated copy get "Move Voisynk to Applications to update".
- **Signing stays "Voisynk Local"**, so updates keep the permissions; a Developer ID later is a new identity, and users will grant them once more at that update.
- **Releasing:** the version and `CHANGELOG.md` change through a PR (`npm run set-version`); `npm run release` on main checks everything first, builds, signs the update, writes `latest.json`, checks the archive's signature against the app's key and version, then tags and publishes through a draft (so `latest` never points at a half-uploaded release), with a GitHub token from the keychain. `--local` makes a test release served from 127.0.0.1, merging a test feed into the build's config (only then is plain http allowed).
- **Notarization, ready:** with an App Store Connect API key set, Tauri notarizes the app and `package.sh` the disk image.
- **Found while checking:** (from Task 5 Step 3)

**Still open:** an engine update made offline (sub-project 3); the Developer ID and notarization themselves (the Apple account); the clean-Mac test; Intel, Windows and Linux.
```

- [ ] **Step 5: Commit**

```bash
git add TECHNICAL_DECISION.md
git commit -m "docs: decision log §30, updates that install themselves"
```

---

## What changed while executing

- Task 0: the user made the update key (key id B00B5…); Task 1's throwaway public key was replaced and checked before committing.
- Tasks 3–4: the auto-mode classifier refused an implementer subagent, so their patches were applied in this session, tests first (both red as expected, then 82 passing).
- Review (after Task 4) found five Important problems, all fixed:
  - I1: a reading stopping while an install finished could leave the restart waiting forever. The state, the checking flag and the playing windows are now one `Ledger` behind one lock, with pure, tested transitions; the restart is decided once, by whichever comes last. This also fixes a check's answer overwriting an install under way, and the menu item blinking at every timed check (a timed check leaves the state until it has an answer).
  - I2: `restart()` on the main thread skips the app's exit (the engine's shutdown, the highlight's end); both paths use `request_restart()`.
  - I3: a `tauri dev` build would have offered to replace `target/debug`. `refusal()` accepts only a path ending in `.app` (development builds get their own message), and timed checks don't run in debug builds.
  - I4: a release stopped after pushing its tag couldn't be resumed. "Released" now means a published GitHub release for the tag; a tag at another commit than main stops it, with what to do; a failure while publishing says what's left.
  - I5: nothing checked the archive's signature before publishing. `signatureProblems()` checks its key id against the app's public key and its signed version.
  - Also: timed checks go by the wall clock (time asleep counts); only Voisynk's own disk image is refused, not every `/Volumes/` path; `semver` removed; without the update key, a build still works, without an update archive, and the key reaches only `tauri build`; a token GitHub refuses is reported plainly.
- The re-review approved, with three optional points, also done: the update key is exported into a subshell for `tauri build` (never on a command line, where the process list shows it); a failed fetch of GitHub's tags is reported plainly; a check that answers during an install no longer swaps the update Retry installs.
- Counts after the fixes: Rust 106, desktop 86.
