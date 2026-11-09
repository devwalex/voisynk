# An Engine Update That Doesn't Need the Internet at Launch: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An update that changes the speech engine's packages or files sets them up while it's downloaded, before the app is replaced, so the new version starts speaking without the internet; when it can't (installed by hand while offline), it waits for the internet and finishes by itself.

**Architecture:** `setup.rs` learns two things: an environment can live in `envs/<lock>` (named in `installed.json`, marked ready with `.voisynk-ready`), and `prepare` installs an update's changed lock and files beside the engine in use without recording anything; setup then takes them. A new `prepare.rs` reads the update's `Voisynk.app.tar.gz` (catalog and engine code), unpacks each engine into a temporary folder and runs `prepare` with a host that logs uv and stops it on quit. `updates.rs` downloads, prepares ("Preparing the speech engine for 0.2.0…"), then installs; if preparing fails, nothing is installed. `engine.rs` turns an offline setup failure (a new `Stop::Offline` from downloads, or uv's offline signs) into `WaitingForInternet`, and tries again by itself once `pypi.org:443` answers (checked every 30 s). The windows show both new states.

**Tech Stack:** Rust (Tauri 2, `tauri-plugin-updater` 2.14, `flate2`, `tar`), React + TypeScript (Vitest).

**Spec:** `docs/superpowers/specs/2026-11-08-offline-engine-update-design.md`.

**Prototyped:** every task was built and tested in a scratch clone first; the patches below are that code, and applying them in order to a fresh copy of the branch reproduces it exactly (checked), with each task's tests failing before its code and passing after. Counts: Rust 106 → 108 → 117 → 123, desktop 86 → 88; Core 357, Swift 128, engine 121 and browser 19 unchanged; `tsc` clean; `cargo build` without warnings. Checked on the user's Mac: uv built a second environment of the engine from the installed app's own uv, Python and cache, with a temporary copy of the engine's folder as the project, in 8 s, offline, using about 0 MB more disk (macOS clones the cached files); it imports `kokoro` and `torch`.

**How the patches apply:** each is a complete `git diff`, applied with `git apply` from the worktree's root (`/Users/usmansalami/projects/voisynk/.worktrees/offline-engine`) on top of the previous task's commit: its tests first, its code second. Save a patch to a file in the scratchpad and apply that file; don't retype it. `Cargo.lock` isn't in the patches: `cargo` writes it (Task 3).

**Commits:** no Co-Authored-By or any other attribution line. Stage files by name, never `git add -A` or `git add .` (the worktree's `adapters/speech/kokoro/.venv` is a link that must not be committed).

---

## File Structure

| File | Responsibility |
| --- | --- |
| `apps/desktop/src-tauri/src/download.rs` | `Stop::Offline`: a download that couldn't reach its host (curl 6, 7, 18, 28, 35, 52, 55, 56). |
| `apps/desktop/src-tauri/src/engine.rs` | `EngineStatus::WaitingForInternet { update }`; `after_setup` (offline → waiting, else the failure); `reachable`; the 30 s check that sets up again; `terminate` public for `prepare.rs`. |
| `apps/desktop/src-tauri/src/setup.rs` | `Record.env` (the environment in use; None = `env`); `.voisynk-ready`; `prepared_env`; `prepare`; set_up taking a prepared environment and moving prepared files in; cleaning up other environments and `downloads/`; Repair forgetting every environment. |
| `apps/desktop/src-tauri/src/prepare.rs` (new) | `read_archive`, `unpack`, `prepare_update`; `Preparing`, setup's host while an update is prepared (uv logged, stopped on quit, its failure in setup's words). |
| `apps/desktop/src-tauri/src/updates.rs` | `UpdateState::Preparing`; `install` = download, prepare, install; `shutdown` stops preparing when the app quits. |
| `apps/desktop/src-tauri/src/lib.rs`, `Cargo.toml` | `mod prepare`; `install_update` passes the paths and the engine; the exit calls `updates::shutdown`; `flate2` and `tar`. |
| `apps/desktop/src/tauri.ts`, `reading/statusLine.ts`, `reading/setup.ts`, `settings/updates.ts`, `reading/ReadingView.tsx`, `settings/SettingsWindow.tsx` | The two new states: the waiting line (and Retry, the log) in the panel, Settings and the Welcome window; "Preparing the speech engine for 0.2.0…". |

---

### Task 0: The worktree

- [ ] **Step 1: Set up the worktree** (it exists, on `feature/offline-engine-update`)

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/offline-engine
npm install --offline
(cd adapters/macos && swift build -c release)
ln -s /Users/usmansalami/projects/voisynk/adapters/speech/kokoro/.venv adapters/speech/kokoro/.venv
```

---

### Task 1: Offline is its own failure, and the engine waits for the internet

**Files:** Modify `apps/desktop/src-tauri/src/download.rs`, `apps/desktop/src-tauri/src/engine.rs`.

- [ ] **Step 1: The tests** (a download that can't connect is `Stop::Offline`; `after_setup`, `reachable`, the waiting status's label and JSON)

```diff
diff --git a/apps/desktop/src-tauri/src/download.rs b/apps/desktop/src-tauri/src/download.rs
index b57c965..d41ed73 100644
--- a/apps/desktop/src-tauri/src/download.rs
+++ b/apps/desktop/src-tauri/src/download.rs
@@ -360,7 +360,7 @@ mod tests {
         // The first connection ends after 10 000 bytes and later ones send nothing: fetch tries 4 times, then gives up.
         let cut = serve(body.clone(), Mode::CutThenNothing(10_000));
         let stopped = fetch(&entry(&cut.url, &body), &dest, &mut |_| {}, &never).unwrap_err();
-        assert_eq!(stopped, Stop::Failed("The download of voices/af_heart.pt stopped before the end: check your internet connection.".into()));
+        assert_eq!(stopped, Stop::Offline("The download of voices/af_heart.pt stopped before the end: check your internet connection.".into()));
         assert_eq!(*cut.ranges.lock().unwrap(), ["", "10000-", "10000-", "10000-"]);
         assert_eq!(fs::metadata(part_path(&dest)).unwrap().len(), 10_000);
 
@@ -472,7 +472,7 @@ mod tests {
         let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port(); // closed again at once
         let file = entry(&format!("http://127.0.0.1:{port}/config.json"), b"x");
         let err = fetch(&file, &dir.join("config.json"), &mut |_| {}, &never).unwrap_err();
-        assert_eq!(err, Stop::Failed("Couldn't reach 127.0.0.1: check your internet connection.".into()));
+        assert_eq!(err, Stop::Offline("Couldn't reach 127.0.0.1: check your internet connection.".into()));
         fs::remove_dir_all(dir).unwrap();
     }
 
diff --git a/apps/desktop/src-tauri/src/engine.rs b/apps/desktop/src-tauri/src/engine.rs
index 6c73611..2644beb 100644
--- a/apps/desktop/src-tauri/src/engine.rs
+++ b/apps/desktop/src-tauri/src/engine.rs
@@ -753,6 +753,7 @@ mod tests {
         assert_eq!(menu_label(&installing(Step::Files, 90, true)), "Updating the voice… 45%");
         assert_eq!(menu_label(&EngineStatus::Installing { step: Step::Files, done: 0, total: 0, update: false }), "Setting up the voice…");
         assert_eq!(menu_label(&EngineStatus::InstallFailed { error: "x".into() }), "Setup failed (see Settings)");
+        assert_eq!(menu_label(&EngineStatus::WaitingForInternet { update: true }), "Waiting for the internet…");
         assert_eq!(menu_label(&EngineStatus::Ready { url: "u".into() }), "Engine: ready");
     }
 
@@ -811,5 +812,35 @@ mod tests {
         assert_eq!(serde_json::from_value::<EngineStatus>(json).unwrap(), installing);
         let failed = serde_json::to_value(EngineStatus::InstallFailed { error: "e".into() }).unwrap();
         assert_eq!(failed, serde_json::json!({ "state": "installFailed", "error": "e" }));
+        let waiting = serde_json::to_value(EngineStatus::WaitingForInternet { update: false }).unwrap();
+        assert_eq!(waiting, serde_json::json!({ "state": "waitingForInternet", "update": false }));
+    }
+
+    #[test]
+    fn waits_for_the_internet_only_when_setup_could_not_reach_it() {
+        let lines = |lines: &[&str]| lines.iter().map(|line| line.to_string()).collect::<VecDeque<_>>();
+        let waiting = Some(EngineStatus::WaitingForInternet { update: true });
+        assert_eq!(after_setup(Stop::Offline("Couldn't reach huggingface.co: check your internet connection.".into()), &lines(&[]), true), waiting);
+        let no_dns = lines(&["  Caused by: dns error", "  Caused by: failed to lookup address information"]);
+        assert_eq!(after_setup(Stop::Failed(setup::PACKAGES_FAILED.into()), &no_dns, true), waiting);
+        let broken = lines(&["error: Failed to build `x`"]);
+        assert_eq!(
+            after_setup(Stop::Failed(setup::PACKAGES_FAILED.into()), &broken, true),
+            Some(EngineStatus::InstallFailed { error: "Couldn't install the speech engine's packages: error: Failed to build `x`. The log has the rest.".into() })
+        );
+        assert_eq!(
+            after_setup(Stop::Failed("Couldn't save x: is the disk full?".into()), &no_dns, false),
+            Some(EngineStatus::InstallFailed { error: "Couldn't save x: is the disk full?".into() })
+        );
+        assert_eq!(after_setup(Stop::Cancelled, &no_dns, true), None);
+    }
+
+    #[test]
+    fn knows_whether_a_connection_opens() {
+        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
+        assert!(reachable(&listener.local_addr().unwrap().to_string(), Duration::from_secs(1)));
+        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap(); // closed again at once
+        assert!(!reachable(&closed.to_string(), Duration::from_secs(1)));
+        assert!(!reachable("no such host, not an address", Duration::from_secs(1)));
     }
 }
```

- [ ] **Step 2: Run them: they don't compile**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep -E "^error" | head -3`
Expected: errors naming `Offline`, `WaitingForInternet`, `after_setup`, `reachable`.

- [ ] **Step 3: The code**

```diff
diff --git a/apps/desktop/src-tauri/src/download.rs b/apps/desktop/src-tauri/src/download.rs
index d41ed73..a1731e9 100644
--- a/apps/desktop/src-tauri/src/download.rs
+++ b/apps/desktop/src-tauri/src/download.rs
@@ -33,6 +33,8 @@ pub enum Stop {
     Cancelled,
     /// A message for the user.
     Failed(String),
+    /// The internet couldn't be reached (a message for the user): setup waits for it, and tries again.
+    Offline(String),
 }
 
 /// Whether `path` holds the file whose sha256 is `sha256`.
@@ -146,14 +148,20 @@ impl Curl {
 
     fn stop(self, file: &FileEntry) -> Stop {
         let host = host(&file.url);
+        let offline = match self {
+            Curl::Exit { code: 6, .. } => Some(format!("Couldn't find {host}: check your internet connection.")),
+            Curl::Exit { code: 7 | 28 | 35 | 52 | 55 | 56, .. } => Some(format!("Couldn't reach {host}: check your internet connection.")),
+            Curl::Exit { code: 18, .. } => Some(format!("The download of {} stopped before the end: check your internet connection.", file.path)),
+            _ => None,
+        };
+        if let Some(message) = offline {
+            return Stop::Offline(message);
+        }
         let message = match self {
             Curl::Cancelled => return Stop::Cancelled,
             Curl::NoResume => format!("{host} couldn't continue the download of {}. Try again.", file.path),
             Curl::Io(err) => format!("Couldn't download {}: {err}", file.path),
             Curl::Exit { code: 22, status, .. } => format!("{host} answered {status} for {}.", file.path),
-            Curl::Exit { code: 6, .. } => format!("Couldn't find {host}: check your internet connection."),
-            Curl::Exit { code: 7 | 28 | 35 | 52 | 55 | 56, .. } => format!("Couldn't reach {host}: check your internet connection."),
-            Curl::Exit { code: 18, .. } => format!("The download of {} stopped before the end: check your internet connection.", file.path),
             Curl::Exit { code: 23, .. } => format!("Couldn't save {}: is the disk full?", file.path),
             Curl::Exit { code, message, .. } => {
                 let message = message.strip_prefix("curl: (").and_then(|rest| rest.split_once(") ")).map_or(message.as_str(), |(_, text)| text);
diff --git a/apps/desktop/src-tauri/src/engine.rs b/apps/desktop/src-tauri/src/engine.rs
index 2644beb..89664a1 100644
--- a/apps/desktop/src-tauri/src/engine.rs
+++ b/apps/desktop/src-tauri/src/engine.rs
@@ -13,6 +13,7 @@
 use std::collections::VecDeque;
 use std::fs::{self, File, OpenOptions};
 use std::io::{BufRead, BufReader, Read, Write};
+use std::net::{TcpStream, ToSocketAddrs};
 use std::path::Path;
 use std::process::{Child, Command, Stdio};
 use std::sync::{Arc, Mutex};
@@ -36,6 +37,8 @@ pub enum EngineStatus {
     /// Setting the engine up: `step`, and for the files `done` of `total` bytes. `update`: an earlier install existed.
     Installing { step: Step, done: u64, total: u64, update: bool },
     InstallFailed { error: String },
+    /// Setup couldn't reach the internet: it runs again by itself once the Mac is online. `update`: as for Installing.
+    WaitingForInternet { update: bool },
     Starting,
     Ready { url: String },
     Stopped,
@@ -68,6 +71,11 @@ const PROGRESS_EVERY: Duration = Duration::from_millis(250);
 /// How long quitting waits for a cancelled setup to end (a download notices within 200 ms).
 const SETUP_STOP_WAIT: Duration = Duration::from_secs(3);
 
+/// What setup waiting for the internet tries to reach (uv's package index), how often, and for how long each time.
+const ONLINE_CHECK: &str = "pypi.org:443";
+const ONLINE_EVERY: Duration = Duration::from_secs(30);
+const ONLINE_TIMEOUT: Duration = Duration::from_secs(3);
+
 struct Inner {
     /// The engine, or uv while setup installs the environment.
     child: Option<Child>,
@@ -316,15 +324,21 @@ impl Engine {
                         engine.spawn(&install, &device);
                     }
                 }
-                Err(Stop::Cancelled) => {}
-                Err(Stop::Failed(error)) => {
-                    engine.note(&format!("── Setup failed: {error} ──"));
+                Err(stop) => {
+                    if let Stop::Failed(error) | Stop::Offline(error) = &stop {
+                        engine.note(&format!("── Setup failed: {error} ──"));
+                    }
                     let mut inner = engine.inner.lock().unwrap();
-                    if inner.generation == generation && !inner.closed {
-                        let error = setup_failure(error, &inner.last_lines);
-                        let change = inner.set_status(EngineStatus::InstallFailed { error });
-                        drop(inner);
-                        engine.publish(change);
+                    if inner.generation != generation || inner.closed {
+                        return;
+                    }
+                    let Some(status) = after_setup(stop, &inner.last_lines, update) else { return };
+                    let waiting = matches!(status, EngineStatus::WaitingForInternet { .. });
+                    let change = inner.set_status(status);
+                    drop(inner);
+                    engine.publish(change);
+                    if waiting {
+                        engine.wait_for_internet(device, generation);
                     }
                 }
             }
@@ -334,6 +348,29 @@ impl Engine {
         threads.push(setup_thread);
     }
 
+    /// While setup waits for the internet: every 30 s, see whether the Mac is online, and once it is, set up again,
+    /// unless the engine was started, stopped or repaired meanwhile, or the app quit.
+    fn wait_for_internet(&self, device: String, generation: u64) {
+        let engine = self.clone();
+        thread::spawn(move || loop {
+            let waited = Instant::now();
+            while waited.elapsed() < ONLINE_EVERY {
+                if !engine.current(generation) {
+                    return;
+                }
+                thread::sleep(Duration::from_millis(500));
+            }
+            if reachable(ONLINE_CHECK, ONLINE_TIMEOUT) {
+                let _lifecycle = engine.lifecycle.lock().unwrap();
+                if engine.current(generation) {
+                    engine.note("── Online again: setting up ──");
+                    engine.begin(&device, false);
+                }
+                return;
+            }
+        });
+    }
+
     /// Whether `generation` is still the current one and the app hasn't quit.
     fn current(&self, generation: u64) -> bool {
         let inner = self.inner.lock().unwrap();
@@ -569,7 +606,7 @@ pub fn engine_command(install: &Install, device: &str, voice: &str, origin: &str
 
 /// Stop a process group (the engine, or uv during setup): SIGTERM, then SIGKILL if it hasn't exited within 5 s.
 /// The group is signalled only while its leader is unreaped, so its number can't belong to anything else yet.
-fn terminate(mut child: Child) {
+pub fn terminate(mut child: Child) {
     let group = format!("-{}", child.id());
     // Quietly: a group that has gone already makes kill print "No such process".
     let signal = |name: &str| Command::new("kill").args([name, "--", &group]).stdout(Stdio::null()).stderr(Stdio::null()).status();
@@ -610,6 +647,27 @@ pub fn after_exit(restarts: u32) -> AfterExit {
 /// What uv says when it can't reach the internet: no DNS (Wi-Fi off), or no connection.
 const OFFLINE_SIGNS: [&str; 5] = ["dns error", "failed to lookup address", "tcp connect error", "connection refused", "network is unreachable"];
 
+/// Whether uv's last lines say it couldn't reach the internet.
+fn offline(last_lines: &VecDeque<String>) -> bool {
+    last_lines.iter().any(|line| OFFLINE_SIGNS.iter().any(|sign| line.to_lowercase().contains(sign)))
+}
+
+/// What a setup that stopped with `stop` leaves the windows: waiting for the internet when it couldn't reach it (a
+/// download said so, or uv's last lines do), else its failure; None when it was cancelled.
+pub fn after_setup(stop: Stop, last_lines: &VecDeque<String>, update: bool) -> Option<EngineStatus> {
+    match stop {
+        Stop::Cancelled => None,
+        Stop::Offline(_) => Some(EngineStatus::WaitingForInternet { update }),
+        Stop::Failed(error) if error == setup::PACKAGES_FAILED && offline(last_lines) => Some(EngineStatus::WaitingForInternet { update }),
+        Stop::Failed(error) => Some(EngineStatus::InstallFailed { error: setup_failure(error, last_lines) }),
+    }
+}
+
+/// Whether a connection to `address` ("host:port") opens within `timeout`: the Mac is online.
+pub fn reachable(address: &str, timeout: Duration) -> bool {
+    address.to_socket_addrs().into_iter().flatten().any(|address| TcpStream::connect_timeout(&address, timeout).is_ok())
+}
+
 /// Setup's failure message for the windows. When uv couldn't install the packages, uv's last line or two (from
 /// `last_lines`, kept since setup began) say why; the log has the rest. When it couldn't reach the internet, it says
 /// so, as a failed download of the files does.
@@ -617,7 +675,7 @@ pub fn setup_failure(error: String, last_lines: &VecDeque<String>) -> String {
     if error != setup::PACKAGES_FAILED {
         return error;
     }
-    if last_lines.iter().any(|line| OFFLINE_SIGNS.iter().any(|sign| line.to_lowercase().contains(sign))) {
+    if offline(last_lines) {
         return "Couldn't download the speech engine's Python or packages: check your internet connection.".into();
     }
     let said: Vec<&str> = last_lines.iter().map(|line| line.trim()).filter(|line| !line.is_empty()).collect();
@@ -639,6 +697,7 @@ pub fn menu_label(status: &EngineStatus) -> String {
             }
         }
         EngineStatus::InstallFailed { .. } => "Setup failed (see Settings)".into(),
+        EngineStatus::WaitingForInternet { .. } => "Waiting for the internet…".into(),
         EngineStatus::Starting => "Engine: starting…".into(),
         EngineStatus::Ready { .. } => "Engine: ready".into(),
         EngineStatus::Stopped => "Engine: stopped".into(),
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result"`
Expected: `ok. 108 passed`, and no warnings (`cargo test --lib 2>&1 | grep -c ^warning` prints 0).

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/download.rs apps/desktop/src-tauri/src/engine.rs
git commit -m "feat(desktop): setup that can't reach the internet waits for it and runs again by itself"
```

---

### Task 2: Environments an update prepares, and setup taking them

**Files:** Modify `apps/desktop/src-tauri/src/setup.rs`.

- [ ] **Step 1: The tests** (`Record.env`; preparing beside the environment in use; starting from it without uv; files moved in; nothing prepared for an engine never set up or unchanged; a half-done environment finished, never used; the environment in use never written to, even when it has the prepared one's name; Repair forgetting every environment)

```diff
diff --git a/apps/desktop/src-tauri/src/setup.rs b/apps/desktop/src-tauri/src/setup.rs
index 2ef3df7..480cc96 100644
--- a/apps/desktop/src-tauri/src/setup.rs
+++ b/apps/desktop/src-tauri/src/setup.rs
@@ -342,12 +342,14 @@ mod tests {
 
     #[test]
     fn knows_what_an_install_needs() {
-        let wanted = Record { lock: "l".into(), files: "f".into() };
+        let wanted = Record { lock: "l".into(), files: "f".into(), env: None };
         assert_eq!(needs(None, &wanted), Needs::Setup { environment: true });
         assert_eq!(needs(Some(&wanted), &wanted), Needs::Nothing);
-        let new_lock = Record { lock: "old".into(), files: "f".into() };
+        let prepared = Record { env: Some("envs/l".into()), ..wanted.clone() };
+        assert_eq!(needs(Some(&prepared), &wanted), Needs::Nothing, "where it's installed doesn't matter");
+        let new_lock = Record { lock: "old".into(), files: "f".into(), env: None };
         assert_eq!(needs(Some(&new_lock), &wanted), Needs::Setup { environment: true });
-        let new_files = Record { lock: "l".into(), files: "old".into() };
+        let new_files = Record { lock: "l".into(), files: "old".into(), env: None };
         assert_eq!(needs(Some(&new_files), &wanted), Needs::Setup { environment: false });
     }
 
@@ -368,7 +370,7 @@ mod tests {
     fn syncs_the_lock_into_the_data_folder_with_uvs_own_python() {
         let dir = scratch("uv");
         let install = install(&dir);
-        let command = uv_sync(&install, Path::new("/bin/uv"));
+        let command = uv_sync(&install, Path::new("/bin/uv"), &install.env());
         assert_eq!(command.get_program(), "/bin/uv");
         let args: Vec<_> = command.get_args().collect();
         let expected = ["sync", "--frozen", "--no-dev", "--compile-bytecode", "--python-preference", "only-managed", "--no-progress", "--color", "never"];
@@ -514,7 +516,7 @@ mod tests {
         let host = uv_works();
         set_up(&install, &host).unwrap();
         assert_eq!(host.runs.lock().unwrap().len(), 1);
-        assert!(!install.env().exists(), "uv gets an empty place to install into"); // the fake uv makes nothing
+        assert!(!install.env().join("lib").exists(), "uv gets an empty place to install into"); // the fake uv makes nothing
         assert!(leftovers(&install).is_empty());
         fs::remove_dir_all(dir).unwrap();
     }
@@ -642,4 +644,190 @@ mod tests {
         assert!(!install.env().exists() && !install.ever_installed());
         fs::remove_dir_all(dir).unwrap();
     }
+
+    /// The update's copy of `install`'s engine: its code in next/ with `lock` as its uv.lock.
+    fn next(install: &Install, dir: &Path, lock: &str) -> Install {
+        fs::create_dir_all(dir.join("next")).unwrap();
+        fs::write(dir.join("next/uv.lock"), lock).unwrap();
+        Install { source: dir.join("next"), ..install.clone() }
+    }
+
+    /// A Python in `env`, as uv leaves one.
+    fn python(env: &Path) {
+        fs::create_dir_all(env.join("bin")).unwrap();
+        fs::write(env.join("bin/python"), "").unwrap();
+    }
+
+    fn sha(text: &str) -> String {
+        hex(&Sha256::digest(text))
+    }
+
+    #[test]
+    fn names_the_environment_in_use_only_when_it_is_not_env() {
+        let old: Record = serde_json::from_str(r#"{ "lock": "l", "files": "f" }"#).unwrap();
+        assert_eq!(old.env, None);
+        assert_eq!(old.env_name(), "env");
+        assert!(!serde_json::to_string(&old).unwrap().contains("env"));
+        let prepared = Record { env: Some("envs/0123456789abcdef".into()), ..old };
+        assert_eq!(prepared.env_name(), "envs/0123456789abcdef");
+        let name = format!("envs/{}", &sha("version = 2\n")[..16]);
+        assert_eq!(prepared_env(&sha("version = 2\n"), "env"), name);
+        assert_eq!(prepared_env(&sha("version = 2\n"), &name), format!("{name}-2"), "never the one in use");
+    }
+
+    #[test]
+    fn an_update_prepares_its_environment_beside_the_one_in_use() {
+        let dir = scratch("prepare");
+        let install = install(&dir);
+        set_up(&install, &uv_works()).unwrap();
+        python(&install.env());
+        let next = next(&install, &dir, "version = 2\n");
+        let host = uv_works();
+        prepare(&next, &host).unwrap();
+        let runs = host.runs.lock().unwrap();
+        assert_eq!(runs.len(), 1);
+        let prepared = install.home.join(prepared_env(&sha("version = 2\n"), "env"));
+        assert_eq!(fs::read_to_string(prepared.join(READY)).unwrap(), sha("version = 2\n"));
+        assert_eq!(install.recorded().unwrap().lock, sha("version = 1\n"), "the version in use is untouched");
+        assert_eq!(install.env(), install.home.join("env"));
+        assert_eq!(*host.notes.lock().unwrap(), ["── Preparing Kokoro for the update ──", "── Kokoro is prepared ──"]);
+        fs::remove_dir_all(dir).unwrap();
+    }
+
+    #[test]
+    fn the_new_version_starts_from_the_prepared_environment_without_uv() {
+        let dir = scratch("prepared");
+        let install = install(&dir);
+        set_up(&install, &uv_works()).unwrap();
+        python(&install.env());
+        let next = next(&install, &dir, "version = 2\n");
+        prepare(&next, &uv_works()).unwrap();
+        python(&install.home.join(prepared_env(&sha("version = 2\n"), "env"))); // what uv would have installed
+        let offline = Fake::default(); // uv fails: it mustn't be run
+        set_up(&next, &offline).unwrap();
+        assert!(offline.runs.lock().unwrap().is_empty());
+        let name = prepared_env(&sha("version = 2\n"), "env");
+        assert_eq!(next.recorded().unwrap(), Record { lock: sha("version = 2\n"), files: next.wanted().unwrap().files, env: Some(name.clone()) });
+        assert_eq!(next.interpreter(), install.home.join(&name).join("bin/python"));
+        assert!(!install.home.join("env").exists(), "the old environment is removed");
+        assert!(offline.notes.lock().unwrap().contains(&"── Using the environment the update prepared ──".to_string()));
+        fs::remove_dir_all(dir).unwrap();
+    }
+
+    #[test]
+    fn an_update_downloads_its_new_files_ahead_and_setup_moves_them_in() {
+        let dir = scratch("prepare-files");
+        let install = install(&dir);
+        set_up(&install, &uv_works()).unwrap();
+        fs::write(dir.join("served/extra.bin"), [3; 100]).unwrap();
+        let mut next = Install { source: install.source.clone(), ..install.clone() };
+        next.platform.files.push(FileEntry {
+            url: format!("file://{}", dir.join("served/extra.bin").display()),
+            path: "extra.bin".into(),
+            size: 100,
+            sha256: hex(&Sha256::digest([3; 100])),
+        });
+        let host = uv_works();
+        prepare(&next, &host).unwrap();
+        assert!(host.runs.lock().unwrap().is_empty(), "the same lock: no environment to prepare");
+        assert_eq!(fs::read(install.home.join("downloads").join(hex(&Sha256::digest([3; 100])))).unwrap(), [3; 100]);
+        assert!(!install.files().join("extra.bin").exists(), "the version in use is untouched");
+
+        fs::remove_dir_all(dir.join("served")).unwrap(); // offline now
+        set_up(&next, &uv_works()).unwrap();
+        assert_eq!(fs::read(install.files().join("extra.bin")).unwrap(), [3; 100]);
+        assert!(!install.home.join("downloads").exists());
+        assert_eq!(next.needs().unwrap(), Needs::Nothing);
+        fs::remove_dir_all(dir).unwrap();
+    }
+
+    #[test]
+    fn nothing_is_prepared_for_an_engine_never_set_up_or_unchanged() {
+        let dir = scratch("prepare-nothing");
+        let install = install(&dir);
+        let host = uv_works();
+        prepare(&next(&install, &dir, "version = 2\n"), &host).unwrap();
+        assert!(host.runs.lock().unwrap().is_empty() && !install.home.join("envs").exists());
+        set_up(&install, &uv_works()).unwrap();
+        prepare(&next(&install, &dir, "version = 1\n"), &host).unwrap();
+        assert!(host.runs.lock().unwrap().is_empty() && host.notes.lock().unwrap().is_empty());
+        fs::remove_dir_all(dir).unwrap();
+    }
+
+    #[test]
+    fn a_half_prepared_environment_is_finished_by_the_next_prepare_and_never_used_unfinished() {
+        let dir = scratch("prepare-half");
+        let install = install(&dir);
+        set_up(&install, &uv_works()).unwrap();
+        python(&install.env());
+        let next = next(&install, &dir, "version = 2\n");
+        let dropped = Fake::default(); // uv fails partway: the connection dropped
+        assert_eq!(prepare(&next, &dropped), Err(Stop::Failed(PACKAGES_FAILED.into())));
+        let prepared = install.home.join(prepared_env(&sha("version = 2\n"), "env"));
+        python(&prepared); // uv got this far
+        assert!(!ready(&prepared, &sha("version = 2\n")));
+
+        let again = uv_works();
+        prepare(&next, &again).unwrap();
+        assert_eq!(again.runs.lock().unwrap().len(), 1, "Retry finishes it");
+        assert!(ready(&prepared, &sha("version = 2\n")));
+        fs::remove_dir_all(dir).unwrap();
+    }
+
+    #[test]
+    fn a_new_version_without_a_prepared_environment_updates_the_one_in_use_and_removes_the_rest() {
+        let dir = scratch("unprepared");
+        let install = install(&dir);
+        set_up(&install, &uv_works()).unwrap();
+        python(&install.env());
+        let next = next(&install, &dir, "version = 2\n");
+        let prepared = install.home.join(prepared_env(&sha("version = 2\n"), "env"));
+        python(&prepared); // a half-done preparation (not ready)
+        let host = uv_works();
+        set_up(&next, &host).unwrap();
+        assert_eq!(host.runs.lock().unwrap().len(), 1);
+        assert_eq!(next.recorded().unwrap().env, None);
+        assert_eq!(fs::read_to_string(install.home.join("env").join(READY)).unwrap(), sha("version = 2\n"));
+        assert!(!prepared.exists() && !install.home.join("envs").read_dir().unwrap().any(|_| true));
+        fs::remove_dir_all(dir).unwrap();
+    }
+
+    #[test]
+    fn preparing_never_writes_to_the_environment_in_use_even_when_it_has_the_name() {
+        let dir = scratch("prepare-in-use");
+        let install = install(&dir);
+        set_up(&install, &uv_works()).unwrap();
+        // In use: the folder an earlier update prepared for version 2, since updated in place to version 1 (the user
+        // went back a version). Now version 2 comes again.
+        let name = prepared_env(&sha("version = 2\n"), "env");
+        python(&install.home.join(&name));
+        fs::write(install.home.join(&name).join(READY), sha("version = 1\n")).unwrap();
+        let record = Record { env: Some(name.clone()), ..install.recorded().unwrap() };
+        fs::write(install.record_path(), serde_json::to_vec(&record).unwrap()).unwrap();
+        let next = next(&install, &dir, "version = 2\n");
+        let host = uv_works();
+        prepare(&next, &host).unwrap();
+        assert_eq!(host.runs.lock().unwrap().len(), 1);
+        assert_eq!(fs::read_to_string(install.home.join(&name).join(READY)).unwrap(), sha("version = 1\n"), "untouched");
+        let beside = install.home.join(format!("{name}-2"));
+        assert_eq!(fs::read_to_string(beside.join(READY)).unwrap(), sha("version = 2\n"));
+
+        python(&beside); // what uv would have installed
+        set_up(&next, &Fake::default()).unwrap();
+        assert_eq!(next.recorded().unwrap().env, Some(format!("{name}-2")));
+        assert!(!install.home.join(&name).exists());
+        fs::remove_dir_all(dir).unwrap();
+    }
+
+    #[test]
+    fn repair_forgets_every_environment() {
+        let dir = scratch("repair-all");
+        let install = install(&dir);
+        set_up(&install, &uv_works()).unwrap();
+        python(&install.env());
+        python(&install.home.join("envs/0123456789abcdef"));
+        install.forget_environment().unwrap();
+        assert!(!install.home.join("env").exists() && !install.home.join("envs/0123456789abcdef").exists());
+        fs::remove_dir_all(dir).unwrap();
+    }
 }
```

- [ ] **Step 2: Run them: they don't compile**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep -E "^error" | head -3`
Expected: errors naming `prepare`, `prepared_env`, `READY`, `ready`, and `Record`'s missing `env`.

- [ ] **Step 3: The code**

```diff
diff --git a/apps/desktop/src-tauri/src/setup.rs b/apps/desktop/src-tauri/src/setup.rs
index 480cc96..2f0ab43 100644
--- a/apps/desktop/src-tauri/src/setup.rs
+++ b/apps/desktop/src-tauri/src/setup.rs
@@ -3,6 +3,10 @@
 //! installed.json records what an install was made from, so an update that changes either sets the engine up again.
 //! It's written last, so an interrupted setup simply runs again; setup.lock keeps two copies of the app from setting
 //! up at once.
+//!
+//! An update prepares its engine ahead (`prepare`, while the old version still runs): a new uv.lock is installed into
+//! envs/<lock> beside the environment in use, and new files are downloaded into downloads/<sha256>. Setup then takes
+//! both, so the new version starts without the internet. installed.json names the environment in use.
 
 use std::fs::{self, File, TryLockError};
 use std::io;
@@ -32,11 +36,39 @@ pub struct Install {
     pub uv_cache: PathBuf,
 }
 
-/// What an install was made from: the sha256 of the engine's uv.lock and of its file list.
+/// What an install was made from: the sha256 of the engine's uv.lock and of its file list; and the environment's
+/// folder in the engine's folder, None for `env` (as every install was before updates were prepared ahead).
 #[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
 pub struct Record {
     pub lock: String,
     pub files: String,
+    #[serde(default, skip_serializing_if = "Option::is_none")]
+    pub env: Option<String>,
+}
+
+impl Record {
+    /// The environment's folder in the engine's folder.
+    fn env_name(&self) -> String {
+        self.env.clone().unwrap_or_else(|| ENV.into())
+    }
+}
+
+/// The environment's folder, unless an update prepared another.
+const ENV: &str = "env";
+
+/// In an environment: the sha256 of the uv.lock it holds, written once uv has installed it.
+const READY: &str = ".voisynk-ready";
+
+/// Where an update prepares the environment for the uv.lock whose sha256 is `lock`: envs/<its first 16 digits>, or
+/// envs/<…>-2 when that's the environment in use, `in_use` (an earlier update's, updated in place to another lock since).
+fn prepared_env(lock: &str, in_use: &str) -> String {
+    let name = format!("envs/{}", &lock[..lock.len().min(16)]);
+    if name == in_use { format!("{name}-2") } else { name }
+}
+
+/// Whether the environment at `env` holds the uv.lock whose sha256 is `lock`, installed to the end.
+fn ready(env: &Path, lock: &str) -> bool {
+    fs::read_to_string(env.join(READY)).is_ok_and(|held| held.trim() == lock) && env.join("bin/python").exists()
 }
 
 /// What setup has to do.
@@ -80,9 +112,27 @@ impl Install {
         }
     }
 
-    /// The engine's Python environment.
+    /// The engine's Python environment: the one installed.json names.
     pub fn env(&self) -> PathBuf {
-        self.home.join("env")
+        self.home.join(self.recorded().map_or_else(|| ENV.into(), |record| record.env_name()))
+    }
+
+    /// Files an update downloaded ahead, by their sha256.
+    fn downloads(&self) -> PathBuf {
+        self.home.join("downloads")
+    }
+
+    /// The environment in envs/ an update prepared for the uv.lock whose sha256 is `lock`, if one is ready: its name.
+    fn prepared(&self, lock: &str) -> Option<String> {
+        let mut ready: Vec<String> = fs::read_dir(self.home.join("envs"))
+            .into_iter()
+            .flatten()
+            .flatten()
+            .filter(|entry| ready(&entry.path(), lock))
+            .map(|entry| format!("envs/{}", entry.file_name().to_string_lossy()))
+            .collect();
+        ready.sort();
+        ready.into_iter().next()
     }
 
     /// The engine's downloaded files.
@@ -103,7 +153,7 @@ impl Install {
     pub fn wanted(&self) -> io::Result<Record> {
         let lock = fs::read(self.source.join("uv.lock"))?;
         let files = serde_json::to_vec(&self.platform.files).map_err(io::Error::other)?;
-        Ok(Record { lock: hex(&Sha256::digest(lock)), files: hex(&Sha256::digest(files)) })
+        Ok(Record { lock: hex(&Sha256::digest(lock)), files: hex(&Sha256::digest(files)), env: None })
     }
 
     /// What the last finished setup recorded, if any.
@@ -120,7 +170,8 @@ impl Install {
         Ok(needs(self.recorded().as_ref(), &self.wanted()?))
     }
 
-    /// For Repair: forget the environment, so the next setup installs it again (the files are kept: they're checked).
+    /// For Repair: forget the environments (the one in use, and any an update prepared), so the next setup installs
+    /// one again (the files are kept: they're checked).
     /// Waits only about a second for setup.lock: if a setup is running, it's an error and nothing is removed. (A lock
     /// that was just released can linger briefly in a process another thread is starting, so one try isn't enough.) A missing engine
     /// folder is made, so there's always a lock file to take.
@@ -139,16 +190,25 @@ impl Install {
             Err(err) if err.kind() != io::ErrorKind::NotFound => return Err(err),
             _ => {}
         }
-        self.discard_environment()
+        for env in self.environments() {
+            self.discard(&env)?;
+        }
+        Ok(())
+    }
+
+    /// Every environment folder: `env` and envs/*.
+    fn environments(&self) -> Vec<PathBuf> {
+        let prepared = fs::read_dir(self.home.join("envs")).into_iter().flatten().flatten().map(|entry| entry.path());
+        std::iter::once(self.home.join(ENV)).chain(prepared).collect()
     }
 
-    /// Move the environment out of uv's way, then remove it if it can be. A rename can't be stopped halfway, as a
-    /// removal can (Finder writes .DS_Store files into folders it shows, and uv won't install over what's left).
+    /// Move the environment at `env` out of uv's way, then remove it if it can be. A rename can't be stopped halfway,
+    /// as a removal can (Finder writes .DS_Store files into folders it shows, and uv won't install over what's left).
     /// What can't be removed now, setup removes later (sweep_discarded).
-    fn discard_environment(&self) -> io::Result<()> {
+    fn discard(&self, env: &Path) -> io::Result<()> {
         let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |time| time.as_nanos());
         let aside = self.home.join(format!(".env-discarded-{nanos}"));
-        match fs::rename(self.env(), &aside) {
+        match fs::rename(env, &aside) {
             Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(()),
             result => result?,
         }
@@ -156,6 +216,17 @@ impl Install {
         Ok(())
     }
 
+    /// Once an install is recorded: remove the environments other than `in_use` (the one an update replaced, or one
+    /// it prepared and never installed), and the downloads an update left.
+    fn clean_up(&self, in_use: &Path) {
+        for env in self.environments() {
+            if env != in_use && env.exists() {
+                let _ = self.discard(&env);
+            }
+        }
+        let _ = fs::remove_dir_all(self.downloads());
+    }
+
     /// Remove the environments Repair couldn't remove when it set them aside.
     fn sweep_discarded(&self) {
         for entry in fs::read_dir(&self.home).into_iter().flatten().flatten() {
@@ -169,23 +240,23 @@ impl Install {
 /// What setup has to do, given what was `recorded` and what's `wanted`.
 pub fn needs(recorded: Option<&Record>, wanted: &Record) -> Needs {
     match recorded {
-        Some(recorded) if recorded == wanted => Needs::Nothing,
+        Some(recorded) if recorded.lock == wanted.lock && recorded.files == wanted.files => Needs::Nothing,
         Some(recorded) if recorded.lock == wanted.lock => Needs::Setup { environment: false },
         _ => Needs::Setup { environment: true },
     }
 }
 
-/// `uv sync` of the engine's uv.lock into its environment, with a Python uv downloads into the data folder (never
+/// `uv sync` of the engine's uv.lock into the environment at `env`, with a Python uv downloads into the data folder (never
 /// Homebrew's or the system's, which can change under it). The engine's folder isn't written to: inside the app it
 /// is part of the signed bundle. The packages are compiled to bytecode here, in setup (about 3 s), so the engine, which
 /// runs with PYTHONDONTWRITEBYTECODE, never has to compile them at each start.
-pub fn uv_sync(install: &Install, uv: &Path) -> Command {
+pub fn uv_sync(install: &Install, uv: &Path, env: &Path) -> Command {
     let mut command = Command::new(uv);
     command
         .args(["sync", "--frozen", "--no-dev", "--compile-bytecode", "--python-preference", "only-managed"])
         .args(["--no-progress", "--color", "never"])
         .current_dir(&install.source)
-        .env("UV_PROJECT_ENVIRONMENT", install.env())
+        .env("UV_PROJECT_ENVIRONMENT", env)
         .env("UV_PYTHON_INSTALL_DIR", &install.python)
         .env("UV_CACHE_DIR", &install.uv_cache)
         // Not the user's uv settings (~/.config/uv/uv.toml: `python-downloads = "never"`, say, would break setup).
@@ -197,10 +268,12 @@ pub fn uv_sync(install: &Install, uv: &Path) -> Command {
 /// Why setup failed when `uv sync` did (the engine adds uv's last words: see engine::setup_failure).
 pub const PACKAGES_FAILED: &str = "Couldn't install the speech engine's packages. The log has uv's messages.";
 
-/// Set the engine up: its environment if its uv.lock changed (or it was never installed), then any file that's
-/// missing or damaged, then installed.json.
-pub fn set_up(install: &Install, host: &dyn Host) -> Result<(), Stop> {
-    let failed = |what: &str, err: io::Error| Stop::Failed(format!("Couldn't {what}: {err}"));
+fn failed(what: &str, err: io::Error) -> Stop {
+    Stop::Failed(format!("Couldn't {what}: {err}"))
+}
+
+/// Take the engine's setup.lock, waiting for another copy's setup (or an update being prepared) to finish.
+fn take_lock(install: &Install, host: &dyn Host) -> Result<File, Stop> {
     fs::create_dir_all(&install.home).map_err(|err| failed("make the engine's folder", err))?;
     let lock = File::create(install.home.join("setup.lock")).map_err(|err| failed("make the setup lock", err))?;
     let mut waiting = false;
@@ -220,32 +293,54 @@ pub fn set_up(install: &Install, host: &dyn Host) -> Result<(), Stop> {
             Err(TryLockError::Error(err)) => return Err(failed("take the setup lock", err)),
         }
     }
+    Ok(lock)
+}
+
+/// Install the engine's uv.lock (whose sha256 is `lock`) into the environment at `env` with uv, then mark it ready.
+/// uv updates a working environment in place, but won't install over one without its Python (left half-removed, or its
+/// Python deleted): that one starts over.
+fn sync(install: &Install, host: &dyn Host, env: &Path, lock: &str) -> Result<(), Stop> {
+    match install.platform.environment {
+        Environment::UvLock => {
+            host.progress(Step::Environment, 0, 0);
+            let uv = install.uv.clone().map_err(Stop::Failed)?;
+            if env.exists() && !env.join("bin/python").exists() {
+                install.discard(env).map_err(|err| failed("remove the broken speech engine environment", err))?;
+            }
+            let _ = fs::remove_file(env.join(READY)); // until uv has finished
+            if !host.run(uv_sync(install, &uv, env))? {
+                return Err(Stop::Failed(PACKAGES_FAILED.into()));
+            }
+            fs::create_dir_all(env).and_then(|()| fs::write(env.join(READY), lock)).map_err(|err| failed("mark the speech engine environment ready", err))
+        }
+    }
+}
+
+/// Set the engine up: its environment if its uv.lock changed (or it was never installed), then any file that's
+/// missing or damaged, then installed.json. An environment an update prepared for this uv.lock is taken as it is, and
+/// files it downloaded are moved in; otherwise the environment in use is updated in place.
+pub fn set_up(install: &Install, host: &dyn Host) -> Result<(), Stop> {
+    let _lock = take_lock(install, host)?;
     // A cancel is also noticed here, after uv and before recording: Repair may have removed the environment by then.
     let cancelled = || if host.cancelled() { Err(Stop::Cancelled) } else { Ok(()) };
     cancelled()?;
     // Checked under the lock: another copy may have just finished.
     let wanted = install.wanted().map_err(|err| Stop::Failed(format!("Couldn't read the speech engine's uv.lock ({err}). Install Voisynk again.")))?;
-    let environment = match needs(install.recorded().as_ref(), &wanted) {
+    let recorded = install.recorded();
+    let environment = match needs(recorded.as_ref(), &wanted) {
         Needs::Nothing => return Ok(()),
         Needs::Setup { environment } => environment,
     };
     host.note(&format!("── Setting up {} ──", install.name));
     install.sweep_discarded();
+    let mut env = recorded.as_ref().map_or_else(|| ENV.into(), Record::env_name);
     if environment {
-        match install.platform.environment {
-            Environment::UvLock => {
-                host.progress(Step::Environment, 0, 0);
-                let uv = install.uv.clone().map_err(Stop::Failed)?;
-                // uv updates a working environment in place, but won't install over one without its Python (left
-                // half-removed, or its Python deleted): that one starts over.
-                if install.env().exists() && !install.interpreter().exists() {
-                    install.discard_environment().map_err(|err| failed("remove the broken speech engine environment", err))?;
-                }
-                if !host.run(uv_sync(install, &uv))? {
-                    return Err(Stop::Failed(PACKAGES_FAILED.into()));
-                }
-                cancelled()?;
-            }
+        if let Some(prepared) = install.prepared(&wanted.lock) {
+            host.note("── Using the environment the update prepared ──");
+            env = prepared;
+        } else {
+            sync(install, host, &install.home.join(&env), &wanted.lock)?;
+            cancelled()?;
         }
     }
     let files = install.files();
@@ -254,17 +349,65 @@ pub fn set_up(install: &Install, host: &dyn Host) -> Result<(), Stop> {
     let mut done = 0;
     for file in missing {
         host.progress(Step::Files, done, total);
-        download::fetch(file, &files.join(&file.path), &mut |bytes| host.progress(Step::Files, done + bytes, total), &|| host.cancelled())?;
+        let (dest, ahead) = (files.join(&file.path), install.downloads().join(&file.sha256));
+        if download::is_present(&ahead, &file.sha256) {
+            fs::create_dir_all(dest.parent().unwrap_or(&files)).and_then(|()| fs::rename(&ahead, &dest)).map_err(|err| failed(&format!("move {} into place", file.path), err))?;
+        } else {
+            download::fetch(file, &dest, &mut |bytes| host.progress(Step::Files, done + bytes, total), &|| host.cancelled())?;
+        }
         done += file.size;
     }
     cancelled()?;
-    let record = serde_json::to_vec_pretty(&wanted).map_err(|err| failed("record the install", io::Error::other(err)))?;
+    let record = Record { env: (env != ENV).then(|| env.clone()), ..wanted };
+    let record = serde_json::to_vec_pretty(&record).map_err(|err| failed("record the install", io::Error::other(err)))?;
     let temporary = install.home.join("installed.json.tmp");
     fs::write(&temporary, record).and_then(|_| fs::rename(&temporary, install.record_path())).map_err(|err| failed("record the install", err))?;
+    install.clean_up(&install.home.join(&env));
     host.note(&format!("── {} is set up ──", install.name));
     Ok(())
 }
 
+/// Prepare an update's engine while the version in use runs on: `next` is the update's copy of the engine (its code
+/// unpacked in `next.source`). If this engine was set up here, a changed uv.lock is installed into envs/<lock>, beside
+/// the environment in use, and changed files are downloaded into downloads/<sha256>; nothing is recorded, so the
+/// version in use is untouched. Setup takes both when the new version starts. The environment in use is never
+/// written to, even when it has the name envs/<lock> (an earlier update's, updated in place since): then the new one
+/// goes into envs/<lock>-2.
+pub fn prepare(next: &Install, host: &dyn Host) -> Result<(), Stop> {
+    let _lock = take_lock(next, host)?;
+    let cancelled = || if host.cancelled() { Err(Stop::Cancelled) } else { Ok(()) };
+    cancelled()?;
+    let Some(recorded) = next.recorded() else { return Ok(()) }; // never set up here: the new version sets it up
+    let wanted = next.wanted().map_err(|err| Stop::Failed(format!("The update is incomplete: its speech engine has no uv.lock ({err}).")))?;
+    let environment = match needs(Some(&recorded), &wanted) {
+        Needs::Nothing => return Ok(()),
+        Needs::Setup { environment } => environment,
+    };
+    host.note(&format!("── Preparing {} for the update ──", next.name));
+    next.sweep_discarded();
+    if environment && next.prepared(&wanted.lock).is_none() {
+        let env = next.home.join(prepared_env(&wanted.lock, &recorded.env_name()));
+        sync(next, host, &env, &wanted.lock)?;
+        cancelled()?;
+    }
+    let (files, downloads) = (next.files(), next.downloads());
+    let missing: Vec<_> = next
+        .platform
+        .files
+        .iter()
+        .filter(|file| !download::is_present(&files.join(&file.path), &file.sha256) && !download::is_present(&downloads.join(&file.sha256), &file.sha256))
+        .collect();
+    let total: u64 = missing.iter().map(|file| file.size).sum();
+    let mut done = 0;
+    for file in missing {
+        host.progress(Step::Files, done, total);
+        download::fetch(file, &downloads.join(&file.sha256), &mut |bytes| host.progress(Step::Files, done + bytes, total), &|| host.cancelled())?;
+        done += file.size;
+    }
+    host.note(&format!("── {} is prepared ──", next.name));
+    Ok(())
+}
+
 #[cfg(test)]
 mod tests {
     use super::*;
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result"`
Expected: `ok. 117 passed`, no warnings.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/setup.rs
git commit -m "feat(desktop): an update's engine is prepared beside the one in use, and setup takes it without the internet"
```

---

### Task 3: Preparing the engine during an update

**Files:** Create `apps/desktop/src-tauri/src/prepare.rs`. Modify `apps/desktop/src-tauri/src/updates.rs`, `apps/desktop/src-tauri/src/lib.rs`, `apps/desktop/src-tauri/Cargo.toml`, `Cargo.lock` (by cargo).

- [ ] **Step 1: The tests** (reading the archive, unpacking one engine, an update without a catalog, uv's output and last lines, a quit stopping uv; the Preparing state; `mod prepare` and the two crates)

```diff
diff --git a/apps/desktop/src-tauri/Cargo.toml b/apps/desktop/src-tauri/Cargo.toml
index 5c5c7fc..58dc31f 100644
--- a/apps/desktop/src-tauri/Cargo.toml
+++ b/apps/desktop/src-tauri/Cargo.toml
@@ -22,6 +22,9 @@ tauri-plugin-dialog = "2"
 serde = { version = "1", features = ["derive"] }
 serde_json = "1"
 sha2 = "0.10"
+# Reading an update's archive (Voisynk.app.tar.gz) before it's installed, to prepare its speech engine.
+flate2 = "1"
+tar = "0.4"
 
 [target.'cfg(target_os = "macos")'.dependencies]
 dispatch2 = "0.3"
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index 976960a..dff79ea 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -9,6 +9,7 @@ mod helper;
 mod highlight;
 mod paths;
 mod placement;
+mod prepare;
 mod settings;
 mod setup;
 mod updates;
diff --git a/apps/desktop/src-tauri/src/prepare.rs b/apps/desktop/src-tauri/src/prepare.rs
new file mode 100644
index 0000000..68a669a
--- /dev/null
+++ b/apps/desktop/src-tauri/src/prepare.rs
@@ -0,0 +1,101 @@
+#[cfg(test)]
+mod tests {
+    use super::*;
+    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
+
+    /// A Voisynk.app.tar.gz holding `files` (path in the archive, contents).
+    fn archive(files: &[(&str, &[u8])]) -> Vec<u8> {
+        let mut tar = tar::Builder::new(flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast()));
+        for (path, bytes) in files {
+            let mut header = tar::Header::new_gnu();
+            header.set_size(bytes.len() as u64);
+            header.set_mode(0o644);
+            header.set_cksum();
+            tar.append_data(&mut header, path, *bytes).unwrap();
+        }
+        tar.into_inner().unwrap().finish().unwrap()
+    }
+
+    #[test]
+    fn reads_the_engines_from_the_update() {
+        let update = archive(&[
+            ("Voisynk.app/Contents/Info.plist", b"plist"),
+            ("Voisynk.app/Contents/Resources/engines/catalog.json", b"{}"),
+            ("Voisynk.app/Contents/Resources/engines/kokoro/uv.lock", b"version = 2\n"),
+            ("Voisynk.app/Contents/Resources/engines/kokoro/.python-version", b"3.12\n"),
+            ("Voisynk.app/Contents/MacOS/uv", b"uv"),
+        ]);
+        let engines = read_archive(&update).unwrap();
+        let paths: Vec<_> = engines.keys().map(|path| path.to_string_lossy().into_owned()).collect();
+        assert_eq!(paths, ["catalog.json", "kokoro/.python-version", "kokoro/uv.lock"]);
+        assert_eq!(engines[Path::new("kokoro/uv.lock")], b"version = 2\n");
+        assert!(read_archive(b"not an archive").unwrap_err().starts_with("The update couldn't be read: "));
+    }
+
+    #[test]
+    fn unpacks_one_engines_folder() {
+        let dest = std::env::temp_dir().join(format!("voisynk-unpack-test-{}", std::process::id()));
+        fs::create_dir_all(dest.join("stale")).unwrap();
+        let engines: BTreeMap<PathBuf, Vec<u8>> = [("catalog.json", "{}"), ("kokoro/uv.lock", "v2"), ("kokoro/sub/x.py", "x"), ("other/uv.lock", "o")]
+            .into_iter()
+            .map(|(path, text)| (PathBuf::from(path), text.as_bytes().to_vec()))
+            .collect();
+        unpack(&engines, "kokoro", &dest).unwrap();
+        assert_eq!(fs::read_to_string(dest.join("uv.lock")).unwrap(), "v2");
+        assert_eq!(fs::read_to_string(dest.join("sub/x.py")).unwrap(), "x");
+        assert!(!dest.join("stale").exists() && !dest.join("catalog.json").exists());
+        fs::remove_dir_all(dest).unwrap();
+    }
+
+    #[test]
+    fn an_update_without_a_catalog_is_incomplete() {
+        let paths = Paths {
+            engines: PathBuf::from("/nowhere"),
+            helper: Err(String::new()),
+            uv: Err(String::new()),
+            data: std::env::temp_dir().join("voisynk-prepare-test-unused"),
+            uv_cache: PathBuf::from("/nowhere"),
+            log: PathBuf::from("/nowhere"),
+        };
+        let (note, cancelled, working) = (|_: &str| {}, || false, || {});
+        let host = Preparing::new(&note, &cancelled, &working);
+        let update = archive(&[("Voisynk.app/Contents/Info.plist", b"plist")]);
+        assert_eq!(prepare_update(&update, &paths, &host), Err(Stop::Failed("The update is incomplete: it has no speech engine catalog.".into())));
+    }
+
+    #[test]
+    fn runs_uv_with_its_output_in_the_log_and_its_last_lines_kept() {
+        let notes = Mutex::new(Vec::new());
+        let note = |line: &str| notes.lock().unwrap().push(line.to_string());
+        let (cancelled, working) = (|| false, || {});
+        let host = Preparing::new(&note, &cancelled, &working);
+        let mut command = Command::new("/bin/sh");
+        command.args(["-c", "echo 'Resolved 80 packages'; echo '  Caused by: dns error' >&2; exit 2"]);
+        assert_eq!(host.run(command), Ok(false));
+        assert_eq!(notes.lock().unwrap().len(), 2);
+        assert_eq!(
+            host.failure(Stop::Failed(setup::PACKAGES_FAILED.into())),
+            Some("Couldn't download the speech engine's Python or packages: check your internet connection.".into())
+        );
+        assert_eq!(host.failure(Stop::Offline("Couldn't reach huggingface.co: check your internet connection.".into())), Some("Couldn't reach huggingface.co: check your internet connection.".into()));
+        assert_eq!(host.failure(Stop::Cancelled), None);
+    }
+
+    #[test]
+    fn a_quit_stops_uv() {
+        let quitting = AtomicBool::new(false);
+        let worked = AtomicUsize::new(0);
+        let (note, cancelled, working) = (|_: &str| {}, || quitting.load(Ordering::SeqCst), || {
+            worked.fetch_add(1, Ordering::SeqCst);
+        });
+        let host = Preparing::new(&note, &cancelled, &working);
+        host.progress(Step::Environment, 0, 0);
+        assert_eq!(worked.load(Ordering::SeqCst), 1);
+        quitting.store(true, Ordering::SeqCst);
+        let started = std::time::Instant::now();
+        let mut command = Command::new("/bin/sleep");
+        command.arg("30");
+        assert_eq!(host.run(command), Err(Stop::Cancelled));
+        assert!(started.elapsed() < Duration::from_secs(5));
+    }
+}
diff --git a/apps/desktop/src-tauri/src/updates.rs b/apps/desktop/src-tauri/src/updates.rs
index 2fefb96..a4f065f 100644
--- a/apps/desktop/src-tauri/src/updates.rs
+++ b/apps/desktop/src-tauri/src/updates.rs
@@ -313,6 +313,7 @@ mod tests {
         assert_eq!(downloading.menu_label().as_deref(), Some("Update to 0.2.0…"));
         let failed = UpdateState::Failed { error: "x".into(), version: Some("0.2.0".into()) };
         assert_eq!(failed.menu_label().as_deref(), Some("Update to 0.2.0…"));
+        assert_eq!(UpdateState::Preparing { version: "0.2.0".into() }.menu_label().as_deref(), Some("Update to 0.2.0…"));
         for none in [
             UpdateState::Unknown,
             UpdateState::Checking,
@@ -371,6 +372,21 @@ mod tests {
         assert!(ledger.start_install("0.2.0"), "Retry");
     }
 
+    #[test]
+    fn prepares_the_engine_after_the_download_and_keeps_checks_out_meanwhile() {
+        let mut ledger = Ledger::default();
+        ledger.preparing();
+        assert_eq!(ledger.state, UpdateState::Unknown, "only after a download");
+        assert!(ledger.start_install("0.2.0"));
+        ledger.progress(Some(100));
+        ledger.preparing();
+        assert_eq!(ledger.state, UpdateState::Preparing { version: "0.2.0".into() });
+        assert!(!ledger.start_check(true), "no check while preparing");
+        assert!(!ledger.start_install("0.2.0"), "no second install");
+        ledger.install_failed("0.2.0", "Couldn't download the speech engine's Python or packages: check your internet connection.".into());
+        assert!(ledger.start_install("0.2.0"), "Retry");
+    }
+
     #[test]
     fn restarts_at_once_when_nothing_plays() {
         let mut ledger = Ledger::default();
```

- [ ] **Step 2: Run them: they don't compile**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep -E "^error" | head -3`
Expected: errors naming `read_archive`, `unpack`, `prepare_update`, `Preparing`, and `UpdateState::Preparing`.

- [ ] **Step 3: The code**

```diff
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index dff79ea..a8d81ba 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -857,9 +857,10 @@ fn check_for_updates(app: AppHandle) {
 
 /// Settings' "Update and restart": downloads and installs the update found, then restarts once nothing is read aloud.
 #[tauri::command]
-fn install_update(app: AppHandle) {
+fn install_update(app: AppHandle, state: State<AppState>) {
     let bundle = std::env::current_exe().ok().and_then(|exe| exe.ancestors().nth(3).map(Path::to_path_buf)).unwrap_or_default();
-    tauri::async_runtime::spawn(async move { updates::install(&app, &bundle).await });
+    let (paths, engine) = (state.paths.clone(), state.engine.clone());
+    tauri::async_runtime::spawn(async move { updates::install(&app, &bundle, paths, engine).await });
 }
 
 /// The panel or the reader started or stopped reading aloud (an installed update waits for both to stop).
@@ -1044,6 +1045,7 @@ pub fn run() {
             if let RunEvent::Exit = event {
                 end_highlight(app);
                 app.state::<AppState>().engine.shutdown();
+                updates::shutdown(app);
             }
         });
 }
diff --git a/apps/desktop/src-tauri/src/prepare.rs b/apps/desktop/src-tauri/src/prepare.rs
index 68a669a..2af919b 100644
--- a/apps/desktop/src-tauri/src/prepare.rs
+++ b/apps/desktop/src-tauri/src/prepare.rs
@@ -1,3 +1,164 @@
+//! Preparing an update's speech engines before the update replaces the app (updates::install): the new version's
+//! catalog and engine code are read from the downloaded Voisynk.app.tar.gz, and setup::prepare installs what changed
+//! beside the engine in use, so the new version starts without the internet.
+
+use std::collections::{BTreeMap, VecDeque};
+use std::fs;
+use std::io::{self, BufRead, BufReader, Read};
+use std::path::{Component, Path, PathBuf};
+use std::process::{Command, Stdio};
+use std::sync::Mutex;
+use std::thread;
+use std::time::Duration;
+
+use crate::catalog;
+use crate::download::Stop;
+use crate::engine;
+use crate::paths::Paths;
+use crate::setup::{self, Host, Install, Step};
+
+/// Where the engines are in the app: Voisynk.app/Contents/Resources/engines.
+const ENGINES: &str = "Contents/Resources/engines/";
+
+/// How many of uv's last lines a failure's message looks at.
+const LAST_LINES: usize = 12;
+
+/// The engines' files in the update's archive (catalog.json and each engine's folder), by their path in engines/.
+pub fn read_archive(archive: &[u8]) -> Result<BTreeMap<PathBuf, Vec<u8>>, String> {
+    let unreadable = |err: io::Error| format!("The update couldn't be read: {err}");
+    let mut engines = BTreeMap::new();
+    let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(archive));
+    for entry in tar.entries().map_err(unreadable)? {
+        let mut entry = entry.map_err(unreadable)?;
+        if !entry.header().entry_type().is_file() {
+            continue;
+        }
+        let path = entry.path().map_err(unreadable)?.to_string_lossy().into_owned();
+        let Some((_, inside)) = path.split_once(ENGINES) else { continue };
+        let inside = PathBuf::from(inside);
+        if !inside.components().all(|part| matches!(part, Component::Normal(_))) {
+            continue;
+        }
+        let mut bytes = Vec::new();
+        entry.read_to_end(&mut bytes).map_err(unreadable)?;
+        engines.insert(inside, bytes);
+    }
+    Ok(engines)
+}
+
+/// Write the files of `engines` under `source/` (one engine's folder) into `dest`, which is emptied first.
+pub fn unpack(engines: &BTreeMap<PathBuf, Vec<u8>>, source: &str, dest: &Path) -> io::Result<()> {
+    let _ = fs::remove_dir_all(dest);
+    fs::create_dir_all(dest)?;
+    for (path, bytes) in engines {
+        if let Ok(inside) = path.strip_prefix(source) {
+            let file = dest.join(inside);
+            fs::create_dir_all(file.parent().unwrap_or(dest))?;
+            fs::write(file, bytes)?;
+        }
+    }
+    Ok(())
+}
+
+/// Prepare each engine in the update at `archive` (setup::prepare: only those set up here, and only what changed).
+/// Each engine's code is unpacked into a folder of its own in the system's temporary folder, for uv to read, and
+/// removed afterwards.
+pub fn prepare_update(archive: &[u8], paths: &Paths, host: &dyn Host) -> Result<(), Stop> {
+    let engines = read_archive(archive).map_err(Stop::Failed)?;
+    let catalog = engines.get(Path::new("catalog.json")).ok_or_else(|| Stop::Failed("The update is incomplete: it has no speech engine catalog.".into()))?;
+    let catalog = catalog::parse(&String::from_utf8_lossy(catalog)).map_err(|err| Stop::Failed(format!("The update is incomplete: {err}")))?;
+    for engine in &catalog.engines {
+        let Some(platform) = engine.platform(&catalog::this_platform()) else { continue };
+        let source = std::env::temp_dir().join(format!("voisynk-update-{}-{}", engine.id, std::process::id()));
+        let next = Install { source: source.clone(), ..Install::new(paths, engine, platform) };
+        let prepared = unpack(&engines, &engine.source, &source)
+            .map_err(|err| Stop::Failed(format!("Couldn't unpack the update's speech engine: {err}")))
+            .and_then(|()| setup::prepare(&next, host));
+        let _ = fs::remove_dir_all(&source);
+        prepared?;
+    }
+    Ok(())
+}
+
+/// Setup's view of preparing an update: uv's output goes to the engine log (its last lines are kept for a failure's
+/// message), any progress means there's work to show, and a quit cancels.
+pub struct Preparing<'a> {
+    note: &'a (dyn Fn(&str) + Sync),
+    cancelled: &'a (dyn Fn() -> bool + Sync),
+    working: &'a (dyn Fn() + Sync),
+    last_lines: Mutex<VecDeque<String>>,
+}
+
+impl<'a> Preparing<'a> {
+    pub fn new(note: &'a (dyn Fn(&str) + Sync), cancelled: &'a (dyn Fn() -> bool + Sync), working: &'a (dyn Fn() + Sync)) -> Self {
+        Self { note, cancelled, working, last_lines: Mutex::new(VecDeque::new()) }
+    }
+
+    fn keep(&self, line: &str) {
+        (self.note)(line);
+        let mut last_lines = self.last_lines.lock().unwrap();
+        last_lines.push_back(line.to_string());
+        if last_lines.len() > LAST_LINES {
+            last_lines.pop_front();
+        }
+    }
+
+    /// What Settings says for `stop` (in setup's words: see engine::setup_failure), or None when it was cancelled.
+    pub fn failure(&self, stop: Stop) -> Option<String> {
+        match stop {
+            Stop::Cancelled => None,
+            Stop::Failed(error) | Stop::Offline(error) => Some(engine::setup_failure(error, &self.last_lines.lock().unwrap())),
+        }
+    }
+}
+
+impl Host for Preparing<'_> {
+    /// Run uv to its end, in its own process group so a cancel stops all of it.
+    fn run(&self, mut command: Command) -> Result<bool, Stop> {
+        command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
+        #[cfg(unix)]
+        std::os::unix::process::CommandExt::process_group(&mut command, 0);
+        let mut child = command.spawn().map_err(|err| Stop::Failed(format!("Couldn't run uv: {err}")))?;
+        let outputs: [Option<Box<dyn Read + Send>>; 2] =
+            [child.stdout.take().map(|out| Box::new(out) as Box<dyn Read + Send>), child.stderr.take().map(|err| Box::new(err) as Box<dyn Read + Send>)];
+        thread::scope(|scope| {
+            for output in outputs.into_iter().flatten() {
+                scope.spawn(move || {
+                    for line in BufReader::new(output).lines().map_while(Result::ok) {
+                        self.keep(&line);
+                    }
+                });
+            }
+            loop {
+                match child.try_wait() {
+                    Ok(Some(status)) => return Ok(status.success()),
+                    Ok(None) if (self.cancelled)() => {
+                        engine::terminate(child);
+                        return Err(Stop::Cancelled);
+                    }
+                    Ok(None) => thread::sleep(Duration::from_millis(200)),
+                    Err(err) => {
+                        engine::terminate(child);
+                        return Err(Stop::Failed(format!("Lost track of uv: {err}")));
+                    }
+                }
+            }
+        })
+    }
+
+    fn progress(&self, _step: Step, _done: u64, _total: u64) {
+        (self.working)();
+    }
+
+    fn cancelled(&self) -> bool {
+        (self.cancelled)()
+    }
+
+    fn note(&self, line: &str) {
+        (self.note)(line);
+    }
+}
+
 #[cfg(test)]
 mod tests {
     use super::*;
diff --git a/apps/desktop/src-tauri/src/updates.rs b/apps/desktop/src-tauri/src/updates.rs
index a4f065f..724b311 100644
--- a/apps/desktop/src-tauri/src/updates.rs
+++ b/apps/desktop/src-tauri/src/updates.rs
@@ -1,23 +1,32 @@
 //! Updates: checking the release feed (the updater plugin, with the feed's address and our update key in
 //! tauri.conf.json), what Settings and the menu show, installing, and restarting once no window is reading aloud.
+//! Between the download and the install, the new version's speech engine is prepared (prepare.rs), so it starts
+//! without the internet.
 
 use std::collections::BTreeSet;
 use std::ffi::OsStr;
 use std::path::Path;
+use std::sync::atomic::{AtomicBool, Ordering};
 use std::sync::Mutex;
 use std::thread;
-use std::time::{Duration, SystemTime};
+use std::time::{Duration, Instant, SystemTime};
 
 use serde::{Deserialize, Serialize};
 use tauri::{AppHandle, Emitter, Manager};
 use tauri_plugin_updater::{Update, UpdaterExt};
 
+use crate::engine::Engine;
+use crate::paths::Paths;
+use crate::prepare::{self, Preparing};
+
 /// How often the app looks for a new version while "Check for updates automatically" is on.
 pub const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);
 /// The first check waits this long after launch, so it doesn't compete with the engine starting.
 const FIRST_CHECK_AFTER: Duration = Duration::from_secs(30);
 /// How often the timer looks at the clock: a sleeping thread doesn't count the time the Mac is asleep, the clock does.
 const TICK: Duration = Duration::from_secs(15 * 60);
+/// How long quitting waits for preparing to stop (uv and curl are stopped within 200 ms).
+const PREPARE_STOP_WAIT: Duration = Duration::from_secs(3);
 
 /// What Settings shows about updates ("update-state" events).
 #[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
@@ -31,6 +40,8 @@ pub enum UpdateState {
     Available { version: String, notes: String },
     /// `percent` once the download's size is known.
     Downloading { version: String, percent: Option<u8> },
+    /// Downloaded: the new version's speech engine is being set up beside the one in use.
+    Preparing { version: String },
     /// Installed: Voisynk restarts when no window is reading aloud.
     WaitingForReading { version: String },
     /// `version`: the update being installed when it failed (Retry installs it again); None for a failed check.
@@ -43,13 +54,14 @@ impl UpdateState {
         match self {
             UpdateState::Available { version, .. }
             | UpdateState::Downloading { version, .. }
+            | UpdateState::Preparing { version }
             | UpdateState::Failed { version: Some(version), .. } => Some(format!("Update to {version}…")),
             _ => None,
         }
     }
 
     fn installing(&self) -> bool {
-        matches!(self, UpdateState::Downloading { .. } | UpdateState::WaitingForReading { .. })
+        matches!(self, UpdateState::Downloading { .. } | UpdateState::Preparing { .. } | UpdateState::WaitingForReading { .. })
     }
 }
 
@@ -116,6 +128,13 @@ impl Ledger {
         }
     }
 
+    /// The download is done and the new version's engine has something to set up.
+    pub fn preparing(&mut self) {
+        if let UpdateState::Downloading { version, .. } = &self.state {
+            self.state = UpdateState::Preparing { version: version.clone() };
+        }
+    }
+
     pub fn install_failed(&mut self, version: &str, error: String) {
         self.state = UpdateState::Failed { error, version: Some(version.into()) };
     }
@@ -181,11 +200,14 @@ pub fn failure(err: &tauri_plugin_updater::Error) -> String {
     }
 }
 
-/// The ledger, and the update the last check found (the plugin's, to install).
+/// The ledger, the update the last check found (the plugin's, to install), and whether an update's engine is being
+/// prepared and the app is quitting (which stops it).
 #[derive(Default)]
 pub struct Updates {
     ledger: Mutex<Ledger>,
     found: Mutex<Option<Update>>,
+    preparing: AtomicBool,
+    quitting: AtomicBool,
 }
 
 impl Updates {
@@ -237,8 +259,9 @@ pub async fn check(app: &AppHandle, by_hand: bool) {
     }
 }
 
-/// Download and install the update found, then restart once no window is reading aloud.
-pub async fn install(app: &AppHandle, bundle: &Path) {
+/// Download the update found, prepare its speech engine (`paths`: this app's, whose data folder it shares; `engine`:
+/// for the log), install it, then restart once no window is reading aloud. If preparing fails, nothing is installed.
+pub async fn install(app: &AppHandle, bundle: &Path, paths: Paths, engine: Engine) {
     let updates = app.state::<Updates>();
     let Some(update) = updates.found.lock().unwrap().clone() else { return };
     let version = update.version.clone();
@@ -253,7 +276,28 @@ pub async fn install(app: &AppHandle, bundle: &Path) {
         done += chunk as u64;
         updates.change(app, |ledger| ledger.progress(percent(done, total)));
     };
-    match update.download_and_install(progress, || {}).await {
+    let archive = match update.download(progress, || {}).await {
+        Ok(archive) => archive,
+        Err(err) => {
+            eprintln!("Voisynk: updates: couldn't download {version}: {err}");
+            return updates.change(app, |ledger| ledger.install_failed(&version, failure(&err)));
+        }
+    };
+    let prepared = {
+        let app = app.clone();
+        tauri::async_runtime::spawn_blocking(move || {
+            let prepared = prepare_engines(&app, &archive, &paths, &engine);
+            (prepared, archive)
+        })
+        .await
+    };
+    let archive = match prepared {
+        Ok((Ok(()), archive)) => archive,
+        Ok((Err(None), _)) => return, // quitting
+        Ok((Err(Some(error)), _)) => return updates.change(app, |ledger| ledger.install_failed(&version, error)),
+        Err(err) => return updates.change(app, |ledger| ledger.install_failed(&version, err.to_string())),
+    };
+    match update.install(&archive) {
         Ok(()) => {
             *updates.found.lock().unwrap() = None;
             if updates.change(app, |ledger| ledger.installed(&version)) {
@@ -267,6 +311,34 @@ pub async fn install(app: &AppHandle, bundle: &Path) {
     }
 }
 
+/// Prepare the speech engines of the update in `archive` (prepare.rs), showing "Preparing…" once there's something to
+/// set up. Err: what Settings says, or None when it was stopped by quitting.
+fn prepare_engines(app: &AppHandle, archive: &[u8], paths: &Paths, engine: &Engine) -> Result<(), Option<String>> {
+    let updates = app.state::<Updates>();
+    updates.preparing.store(true, Ordering::SeqCst);
+    let note = |line: &str| engine.note(line);
+    let cancelled = || updates.quitting.load(Ordering::SeqCst);
+    let working = || updates.change(app, Ledger::preparing);
+    let host = Preparing::new(&note, &cancelled, &working);
+    let prepared = prepare::prepare_update(archive, paths, &host).map_err(|stop| host.failure(stop));
+    updates.preparing.store(false, Ordering::SeqCst);
+    if let Err(Some(error)) = &prepared {
+        engine.note(&format!("── Couldn't prepare the update: {error} ──"));
+    }
+    prepared
+}
+
+/// When the app quits: stop preparing an update's engine, and wait up to 3 s for uv or curl to end, so neither
+/// outlives the app.
+pub fn shutdown(app: &AppHandle) {
+    let updates = app.state::<Updates>();
+    updates.quitting.store(true, Ordering::SeqCst);
+    let deadline = Instant::now() + PREPARE_STOP_WAIT;
+    while updates.preparing.load(Ordering::SeqCst) && Instant::now() < deadline {
+        thread::sleep(Duration::from_millis(50));
+    }
+}
+
 /// A window started or stopped reading aloud; the last one to stop lets an installed update restart the app.
 pub fn set_playing(app: &AppHandle, window: &str, playing: bool) {
     if app.state::<Updates>().change(app, |ledger| ledger.report_playing(window, playing)) {
```

- [ ] **Step 4: Run the tests and build the app: all pass, no warnings**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result" && cargo build 2>&1 | grep -c ^warning`
Expected: `ok. 123 passed`, then `0`. `Cargo.lock` now lists `flate2` and `tar` under `voisynk-desktop`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/prepare.rs apps/desktop/src-tauri/src/updates.rs apps/desktop/src-tauri/src/lib.rs apps/desktop/src-tauri/Cargo.toml apps/desktop/src-tauri/Cargo.lock
git commit -m "feat(desktop): an update prepares its speech engine before it replaces the app, and installs nothing if that fails"
```

---

### Task 4: The windows

**Files:** Modify `apps/desktop/src/tauri.ts`, `src/reading/statusLine.ts`, `src/reading/setup.ts`, `src/settings/updates.ts`, `src/reading/ReadingView.tsx`, `src/settings/SettingsWindow.tsx`, and the tests `src/reading/statusLine.test.ts`, `src/reading/setup.test.ts`, `src/settings/updates.test.ts`.

- [ ] **Step 1: The tests**

```diff
diff --git a/apps/desktop/src/reading/setup.test.ts b/apps/desktop/src/reading/setup.test.ts
index 3060ba2..b68ac3a 100644
--- a/apps/desktop/src/reading/setup.test.ts
+++ b/apps/desktop/src/reading/setup.test.ts
@@ -39,6 +39,12 @@ describe("welcomeLine", () => {
     expect(welcomeLine({ state: "failed", error: "The engine quit." }, keys)).toBe("The engine quit.");
     expect(welcomeLine({ state: "stopped" }, keys)).toBe("The speech engine is stopped.");
   });
+
+  it("says the internet is needed, and that setup finishes by itself", () => {
+    expect(welcomeLine({ state: "waitingForInternet", update: false }, keys)).toBe(
+      "Voisynk needs the internet to set up the speech engine. It finishes by itself when you're online.",
+    );
+  });
 });
 
 describe("engineSummary", () => {
@@ -48,6 +54,7 @@ describe("engineSummary", () => {
     expect(engineSummary(environment)).toBe("setting up the speech engine…");
     expect(engineSummary({ ...environment, update: true })).toBe("updating the speech engine…");
     expect(engineSummary({ state: "installFailed", error: "x" })).toBe("setup failed");
+    expect(engineSummary({ state: "waitingForInternet", update: true })).toBe("waiting for the internet");
     expect(engineSummary({ state: "ready", url: "u" })).toBe("ready");
     expect(engineSummary({ state: "starting" })).toBe("starting");
   });
diff --git a/apps/desktop/src/reading/statusLine.test.ts b/apps/desktop/src/reading/statusLine.test.ts
index 6a2c485..63dddeb 100644
--- a/apps/desktop/src/reading/statusLine.test.ts
+++ b/apps/desktop/src/reading/statusLine.test.ts
@@ -32,6 +32,12 @@ describe("statusLine", () => {
     expect(statusLine({ ...everything, engine: { state: "installFailed", error: "Couldn't reach huggingface.co." } }, false)).toBe(
       "Couldn't reach huggingface.co.",
     );
+    expect(statusLine({ ...everything, engine: { state: "waitingForInternet", update: true } }, false)).toBe(
+      "Voisynk needs the internet once to update the speech engine. It finishes by itself when you're online.",
+    );
+    expect(statusLine({ ...everything, engine: { state: "waitingForInternet", update: false } }, false)).toBe(
+      "Voisynk needs the internet to set up the speech engine. It finishes by itself when you're online.",
+    );
   });
 
   it("else nothing", () => {
@@ -45,6 +51,11 @@ describe("engineActions", () => {
     expect(engineActions({ ...fine, engine: { state: "installFailed", error: "x" } })).toEqual(["retry", "log"]);
   });
 
+  it("offers Retry and the log while waiting for the internet, though setup runs again by itself", () => {
+    expect(engineActions({ ...fine, engine: { state: "waitingForInternet", update: true } })).toEqual(["retry", "log"]);
+    expect(settingsActions({ state: "waitingForInternet", update: true })).toEqual(["retry", "log"]);
+  });
+
   it("offers a restart, Repair and the log when the engine failed", () => {
     expect(engineActions({ ...fine, engine: { state: "failed", error: "The engine quit." } })).toEqual(["restart", "repair", "log"]);
   });
diff --git a/apps/desktop/src/settings/updates.test.ts b/apps/desktop/src/settings/updates.test.ts
index a60bf8a..ee28738 100644
--- a/apps/desktop/src/settings/updates.test.ts
+++ b/apps/desktop/src/settings/updates.test.ts
@@ -21,6 +21,7 @@ describe("updateSummary", () => {
   it("follows the download, then waits for the reading", () => {
     expect(updateSummary({ state: "downloading", version: "0.2.0", percent: null })).toMatchObject({ line: "Downloading 0.2.0…", action: null });
     expect(updateSummary({ state: "downloading", version: "0.2.0", percent: 40 }).line).toBe("Downloading 0.2.0… 40%");
+    expect(updateSummary({ state: "preparing", version: "0.2.0" })).toMatchObject({ line: "Preparing the speech engine for 0.2.0…", action: null });
     expect(updateSummary({ state: "waitingForReading", version: "0.2.0" })).toMatchObject({
       line: "0.2.0 is installed: Voisynk restarts when the reading stops",
       action: null,
```

- [ ] **Step 2: Run them: they fail**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep -E "Tests |FAIL" | head`
Expected: failures in `statusLine.test.ts`, `setup.test.ts` and `updates.test.ts` (the waiting line, its buttons, "Preparing…").

- [ ] **Step 3: The code**

```diff
diff --git a/apps/desktop/src/reading/ReadingView.tsx b/apps/desktop/src/reading/ReadingView.tsx
index ddf0120..d58724e 100644
--- a/apps/desktop/src/reading/ReadingView.tsx
+++ b/apps/desktop/src/reading/ReadingView.tsx
@@ -119,7 +119,7 @@ export function ReadingView({
 
   const status = statusLine(reading, slow);
   const playing = state.status === "playing" || state.status === "buffering";
-  const engineDown = engine.state === "failed" || engine.state === "stopped" || engine.state === "installFailed";
+  const engineDown = engine.state === "failed" || engine.state === "stopped" || engine.state === "installFailed" || engine.state === "waitingForInternet";
   const problem = engineDown || reading.error !== null || state.error !== null;
   return (
     <div className={`reading${compact ? " compact" : ""}`}>
diff --git a/apps/desktop/src/reading/setup.ts b/apps/desktop/src/reading/setup.ts
index 54408f3..a4e6870 100644
--- a/apps/desktop/src/reading/setup.ts
+++ b/apps/desktop/src/reading/setup.ts
@@ -1,4 +1,5 @@
 import type { EngineStatus } from "../tauri";
+import { waitingForInternet } from "./statusLine";
 
 type Installing = Extract<EngineStatus, { state: "installing" }>;
 
@@ -30,6 +31,8 @@ export function welcomeLine(engine: EngineStatus, keys: { read: string; pick: st
       return keys ? `Ready: select text anywhere and press ${keys.read}, or press ${keys.pick} to pick text from the screen.` : "Ready.";
     case "stopped":
       return "The speech engine is stopped.";
+    case "waitingForInternet":
+      return waitingForInternet(engine.update);
     case "installFailed":
     case "failed":
       return engine.error;
@@ -44,5 +47,6 @@ export function engineSummary(engine: EngineStatus): string {
     return count === null ? `${doing} the speech engine…` : `${doing} the voice, ${count}`;
   }
   if (engine.state === "installFailed") return "setup failed";
+  if (engine.state === "waitingForInternet") return "waiting for the internet";
   return engine.state;
 }
diff --git a/apps/desktop/src/reading/statusLine.ts b/apps/desktop/src/reading/statusLine.ts
index 85f3039..aa8bff4 100644
--- a/apps/desktop/src/reading/statusLine.ts
+++ b/apps/desktop/src/reading/statusLine.ts
@@ -5,6 +5,13 @@ import type { Reading } from "./useReading";
 /** What the app says when the engine reports ready but doesn't answer (instead of the experiment's "start it by hand"). */
 export const UNREACHABLE = "The speech engine isn't answering. Restart it below.";
 
+/** What the app says while setup waits for the internet (`update`: an earlier install existed). */
+export function waitingForInternet(update: boolean): string {
+  return update
+    ? "Voisynk needs the internet once to update the speech engine. It finishes by itself when you're online."
+    : "Voisynk needs the internet to set up the speech engine. It finishes by itself when you're online.";
+}
+
 /** What can be done about the engine: retry its setup, restart it, repair it (install it again), or open its log. */
 export type EngineAction = "retry" | "restart" | "repair" | "log";
 
@@ -19,6 +26,7 @@ export function statusLine(reading: Seen, slow: boolean): string | null {
     return engine.update ? "Updating the voice…" : "Voisynk is still setting up the voice…";
   }
   if (engine.state === "installFailed") return engine.error;
+  if (engine.state === "waitingForInternet") return waitingForInternet(engine.update);
   if (engine.state === "stopped") return "The speech engine is stopped.";
   if (engine.state === "failed") return engine.error;
   if (error) return error;
@@ -29,7 +37,7 @@ export function statusLine(reading: Seen, slow: boolean): string | null {
 
 /** The buttons the status line offers: for a failed setup or engine, a stopped engine, or one that isn't answering. */
 export function engineActions({ engine, error, state }: Seen): EngineAction[] {
-  if (engine.state === "installFailed") return ["retry", "log"];
+  if (engine.state === "installFailed" || engine.state === "waitingForInternet") return ["retry", "log"];
   if (engine.state === "failed") return ["restart", "repair", "log"];
   if (engine.state === "stopped" || error === UNREACHABLE || state.error === UNREACHABLE) return ["restart"];
   return [];
@@ -38,7 +46,7 @@ export function engineActions({ engine, error, state }: Seen): EngineAction[] {
 /** The buttons Settings offers: a restart (Retry after a failed setup) and the log, only the log while setting up; Repair after a failure. */
 export function settingsActions(engine: EngineStatus): EngineAction[] {
   if (engine.state === "installing") return ["log"]; // a restart would cancel the setup under way
-  if (engine.state === "installFailed") return ["retry", "log"];
+  if (engine.state === "installFailed" || engine.state === "waitingForInternet") return ["retry", "log"];
   if (engine.state === "failed") return ["restart", "repair", "log"];
   return ["restart", "log"];
 }
diff --git a/apps/desktop/src/settings/SettingsWindow.tsx b/apps/desktop/src/settings/SettingsWindow.tsx
index 81591d8..db6e7e8 100644
--- a/apps/desktop/src/settings/SettingsWindow.tsx
+++ b/apps/desktop/src/settings/SettingsWindow.tsx
@@ -2,7 +2,7 @@ import { listen } from "@tauri-apps/api/event";
 import { useEffect, useRef, useState } from "react";
 import { EngineActions } from "../reading/EngineActions";
 import { engineSummary } from "../reading/setup";
-import { settingsActions } from "../reading/statusLine";
+import { settingsActions, waitingForInternet } from "../reading/statusLine";
 import {
   commands,
   message,
@@ -269,6 +269,7 @@ export function SettingsWindow() {
         <span>
           Status: {engineSummary(engine)}
           {(engine.state === "failed" || engine.state === "installFailed") && <span className="settings-problem"> · {engine.error}</span>}
+          {engine.state === "waitingForInternet" && <span className="settings-soft"> · {waitingForInternet(engine.update)}</span>}
         </span>
         <span className="engine-actions">
           <EngineActions actions={settingsActions(engine)} />
diff --git a/apps/desktop/src/settings/updates.ts b/apps/desktop/src/settings/updates.ts
index c3a348c..f427708 100644
--- a/apps/desktop/src/settings/updates.ts
+++ b/apps/desktop/src/settings/updates.ts
@@ -31,6 +31,8 @@ export function updateSummary(update: UpdateState): UpdateSummary {
         problem: null,
         action: null,
       };
+    case "preparing":
+      return { line: `Preparing the speech engine for ${update.version}…`, notes: null, problem: null, action: null };
     case "waitingForReading":
       return { line: `${update.version} is installed: Voisynk restarts when the reading stops`, notes: null, problem: null, action: null };
     case "failed":
diff --git a/apps/desktop/src/tauri.ts b/apps/desktop/src/tauri.ts
index 5837865..2006e77 100644
--- a/apps/desktop/src/tauri.ts
+++ b/apps/desktop/src/tauri.ts
@@ -8,6 +8,8 @@ export type EngineStatus =
   /** Setting the engine up; for the files, `done` of `total` bytes. `update`: an earlier install existed. */
   | { state: "installing"; step: SetupStep; done: number; total: number; update: boolean }
   | { state: "installFailed"; error: string }
+  /** Setup couldn't reach the internet: it runs again by itself once the Mac is online. */
+  | { state: "waitingForInternet"; update: boolean }
   | { state: "starting" }
   | { state: "ready"; url: string }
   | { state: "stopped" }
@@ -57,6 +59,8 @@ export type UpdateState =
   | { state: "available"; version: string; notes: string }
   /** `percent` once the download's size is known. */
   | { state: "downloading"; version: string; percent: number | null }
+  /** Downloaded: the new version's speech engine is being set up beside the one in use. */
+  | { state: "preparing"; version: string }
   /** Installed: Voisynk restarts when no window is reading aloud. */
   | { state: "waitingForReading"; version: string }
   /** `version`: the update being installed when it failed; null for a failed check. */
```

- [ ] **Step 4: Run the tests and the type check: all pass**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: `88 passed`, `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/tauri.ts apps/desktop/src/reading/statusLine.ts apps/desktop/src/reading/setup.ts apps/desktop/src/settings/updates.ts apps/desktop/src/reading/ReadingView.tsx apps/desktop/src/settings/SettingsWindow.tsx apps/desktop/src/reading/statusLine.test.ts apps/desktop/src/reading/setup.test.ts apps/desktop/src/settings/updates.test.ts
git commit -m "feat(desktop): the windows say when setup waits for the internet, and when an update prepares the engine"
```

---

### Task 5: Every suite, the check on the user's Mac, and the decision log

- [ ] **Step 1: Every suite**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
(cd interfaces/browser && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep "test result" | head -1)
(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)
(cd adapters/speech/kokoro && uv run python -m unittest 2>&1 | tail -1)
```

Expected: Core 357, desktop 88 and `tsc ok`, browser 19, Rust 123, Swift 128, engine `OK` (121).

- [ ] **Step 2: Two local test releases** (nothing published; from the worktree; 0.1.1 adds one small package to the engine's `uv.lock`)

```bash
T=/private/tmp/claude-501/-Users-usmansalami-projects-voisynk/39316f38-94cd-4bbd-873c-d20be65f5687/scratchpad/oe-test-releases
mkdir -p $T
cd apps/desktop
npm run release -- --local http://127.0.0.1:8765          # 0.1.0, checking the local feed
B=src-tauri/target/aarch64-apple-darwin/release/bundle
ditto $B/macos/Voisynk.app $T/Voisynk-0.1.0.app
npm run set-version -- 0.1.1
printf '\n## 0.1.1\n\n- A test update with a new engine package.\n' >> ../../CHANGELOG.md
(cd ../../adapters/speech/kokoro && uv add --no-sync humanize)
npm run release -- --local http://127.0.0.1:8765          # 0.1.1: the update, in $B/local-release
ditto $B/macos/Voisynk.app $T/Voisynk-0.1.1.app
ditto $B/local-release $T/local-release
git -C ../.. checkout -- CHANGELOG.md package-lock.json apps/desktop/package.json apps/desktop/src-tauri/tauri.conf.json apps/desktop/src-tauri/Cargo.toml apps/desktop/src-tauri/Cargo.lock adapters/speech/kokoro/pyproject.toml adapters/speech/kokoro/uv.lock
git -C ../.. status --short                               # nothing: 0.1.0 and the old lock again
```

Check: `$T/local-release/latest.json` says 0.1.1; `tar xzf $T/local-release/Voisynk.app.tar.gz -O Voisynk.app/Contents/Resources/engines/kokoro/uv.lock | grep -c humanize` is not 0, and the same for `$T/Voisynk-0.1.0.app/Contents/Resources/engines/kokoro/uv.lock` is 0.

- [ ] **Step 3: The user's check on the Mac** (the test copies use the same data folder as the user's Voisynk; afterwards the user's own Voisynk sets its engine back up in seconds, online)

Setup: quit Voisynk; `ditto $T/Voisynk-0.1.0.app ~/Applications/Voisynk.app`; in one Terminal window `python3 -m http.server 8765 --bind 127.0.0.1 --directory $T/local-release`; set `T` again in every other window.

1. **Online:** open `~/Applications/Voisynk.app`, start a reading, "Update and restart": "Downloading 0.1.1…", "Preparing the speech engine for 0.1.1…", "0.1.1 is installed…"; pause: it restarts as 0.1.1 and speaks. Then (checked from here) the engine log has "── Using the environment the update prepared ──", and `engines/kokoro` holds only `envs/<…>`.
2. **Offline while preparing:** quit; `rm -rf ~/Applications/Voisynk.app && ditto $T/Voisynk-0.1.0.app ~/Applications/Voisynk.app`; open it online (it sets itself back to 0.1.0's engine in seconds); Wi-Fi off; `mv ~/Library/Caches/Voisynk/uv ~/Library/Caches/Voisynk/uv-aside`; "Update and restart": "Couldn't update to 0.1.1 · Couldn't download the speech engine's Python or packages: check your internet connection."; 0.1.0 still reads aloud. Wi-Fi on; put the cache back (`rm -rf ~/Library/Caches/Voisynk/uv && mv ~/Library/Caches/Voisynk/uv-aside ~/Library/Caches/Voisynk/uv`, or Retry downloads every package again); Retry: it prepares (in `envs/<…>-2`, as the environment in use now has the prepared one's name), then restarts as 0.1.1.
3. **Installed by hand offline:** quit; reinstall 0.1.0 as in 2 and open it online; quit. Wi-Fi off; `mv ~/Library/Caches/Voisynk/uv ~/Library/Caches/Voisynk/uv-aside`; `rm -rf ~/Applications/Voisynk.app && ditto $T/Voisynk-0.1.1.app ~/Applications/Voisynk.app`; open it: the panel and Settings say "Voisynk needs the internet once to update the speech engine. It finishes by itself when you're online.", the menu "Waiting for the internet…". Wi-Fi on: within about 30 s it sets up (downloading only the one new package) and is ready, with nothing pressed.
4. **Clean up:** quit; stop the server; `rm -rf ~/Applications/Voisynk.app ~/Library/Caches/Voisynk/uv && mv ~/Library/Caches/Voisynk/uv-aside ~/Library/Caches/Voisynk/uv`; open the user's own Voisynk (online): it sets its engine back up in seconds.

- [ ] **Step 4: The decision log**

Append to `TECHNICAL_DECISION.md`, after §30, filling **Found while checking** with anything Step 3 turned up:

```markdown
# 31. An engine update that doesn't need the internet at launch (2026-11-08)

Sub-project 3 of item 1, closing §23's "an engine update made offline leaves no speech". Spec: `docs/superpowers/specs/2026-11-08-offline-engine-update-design.md`.

- **Prepared during the update:** "Update and restart" downloads the update, then reads the new version's engine (its catalog and code) from the archive before installing it. A changed `uv.lock` is installed into `engines/<id>/envs/<lock>` (or `<lock>-2`, when the environment in use has that name after the user went back a version), beside the environment in use, and changed model or voice files are downloaded into `downloads/`. Settings says "Preparing the speech engine for 0.2.0…". The running engine is never touched. If preparing can't reach the internet, nothing is installed, and Retry resumes; any other problem (say, a catalog this version can't read) is logged and the update installs anyway, so preparing can never block updates for good.
- **Taken at the next start:** `installed.json` names the environment in use (none named: `env`, as before). A new version finds the environment marked ready for its lock (`.voisynk-ready`) and runs from it without uv; prepared files are moved in. Without one, the environment in use is updated in place, as before. The other environments are then removed.
- **Cheap on disk:** uv clones its cached files (APFS), so a second environment cost about 0 MB and took 8 s on the user's Mac, offline.
- **Offline anyway** (installed by hand, or the prepared environment deleted): setup that couldn't reach the internet shows "Voisynk needs the internet once to update the speech engine. It finishes by itself when you're online.", not "setup failed", and tries again by itself once `pypi.org` answers (every 30 s). A download that can't connect is now its own failure (`Stop::Offline`), as uv's offline signs already were.
- **Rejected:** keeping the previous version's engine running with the new app (every app change would have to keep working with older engines); only filling uv's cache ahead (cleaner apps empty `~/Library/Caches`); updating the environment in place before the restart (it changes files under an engine that's speaking).
- **Found while checking:** (from Task 5 Step 3)

**Closed from §23:** an engine update made offline leaves no speech.

**Still open:** the Developer ID and notarization (the Apple account); the clean-Mac test; Intel, Windows and Linux; uv's download cache in `~/Library/Caches`; the installed engine's slower first piece on the Apple GPU (§23).
```

- [ ] **Step 5: Commit**

```bash
git add TECHNICAL_DECISION.md
git commit -m "docs: decision log §31, an engine update that doesn't need the internet at launch"
```

---

## What changed while executing

- While planning, walking Task 5's Mac check through the prototype found that going back a version and updating again left the update's environment name taken by the one in use, and preparing silently skipped; the prototype prepares into `envs/<lock>-2` then, and setup takes any environment in `envs/` ready for its lock (a test covers it).
- Tasks 1–4 applied by implementer subagents from the patches, each red then green; counts as planned (Rust 108, 117, 123; desktop 88).
- Review (after Task 4) approved after fixes, two Important:
  - I1: a catalog or `uv.lock` the running version can't read (a future format) would have failed every Retry, blocking updates for good. Now only the internet out of reach stops an install (`prepare::Stopped`); anything else is logged and the update installs, the new version setting itself up at its start.
  - I2: quitting could leave uv running (the quit flag was set after the engine's own shutdown, and uv got SIGTERM's 5 s grace while the app waited 3 s). `updates::cancel` now runs first on exit, and preparing kills uv's group at once.
  - Minor, also fixed: Finder's `.DS_Store` in `envs/` taken for an environment (and a discarded file never swept); the retry after waiting lost "update" ("Setting up" instead of "Updating"); the 30 s check now needs `huggingface.co:443` too, and setup skips uv when the environment already holds the lock, so a network letting one host through can't loop setup; a panic while preparing no longer leaves quitting waiting, and says so plainly; engines never set up are skipped before unpacking, into the data folder's `update/<id>` (a fixed name, emptied first) instead of the temporary folder by pid; "Preparing…" shows while waiting for another setup; `LAST_LINES` shared; tests for `..` entries in the archive, `prepare_update` end to end, and the new rules.
  - Accepted, noted in the spec: this version's own setup can remove what an update prepared before it's installed (the new version then sets up at its start); an older version after a newer one's `envs/` record needs Repair.
- Counts after the fixes: Rust 129, desktop 88.
- The re-review approved I2 and the minors, and found that I1's rule made a misread failure costly: uv's offline signs missed a dropped or stalled connection ("error sending request", "timed out", "connection reset", "connection closed"), so flaky Wi-Fi would have installed the update and left the new version without speech. Added, with a 404 still not counting. Also: the update's code is unpacked under the engine's setup.lock into `engines/<id>/update/` (two copies of the app no longer share it; the next setup removes it); unpacking fails if the old folder can't be emptied; the 30 s check's hosts come from the catalog's files; no install once the app is quitting; the drop guard renamed. Accepted and noted in the spec: a host blocked for good keeps the update waiting; a later version that builds environments differently must change the method or the marker. One engine today, so a non-internet failure still stops the loop over engines.
- Counts after the re-review's fixes: Rust 132, desktop 88.
- A third review reproduced flaky Wi-Fi against the bundled uv (a server that stalls, one that hangs up): uv's own words ("network timeout", "end of file before message length reached") still read as "not the internet", and the bare "timed out" also matched a local bytecode-compile timeout, which would have held updates back for good. The signs are now uv's real words, read across its wrapped lines, without "timed out" alone or "error sending request" (which also wraps a replaced certificate); the tests use uv's real output. Also: the online check probes files.pythonhosted.org (where the wheels come from) instead of pypi.org; the unpacked code goes at once when there's nothing to prepare; quitting waits for an install under way as well (`busy`, set before the quit check). Counts unchanged: Rust 132, desktop 88.
- Task 5's Mac check (test releases rebuilt from fb55525) passed all three steps: online, offline while preparing, and installed by hand offline. It showed the user "Couldn't download the speech engine's Python or packages", and the user asked that people never see words like that. Every message the windows show is now plain, from a short fixed list ("Couldn't download the speech engine. Check your internet connection.", "The speech engine stopped unexpectedly.", "Your Mac's disk is full…"), and the details (uv's and curl's words, paths, os errors, the helper's output) go only to the engine log or stderr: `download::Stop` carries a `Failure { shown, detail }`. The same rule covers the macOS helper, shortcuts, launch at login, opening a file, and the reading side (the engine's and the audio's errors, wrapped in the desktop app's `reading/plain.ts`, so the day3 experiment's use of `interfaces/browser` is untouched). The reading panel and Welcome no longer offer "Show log"; Settings keeps it.
- Its two reviews found: a full disk while uv installs said "Couldn't set up" (now the disk-full sentence, before the offline check, still not stopping an update); `eprintln!` details are thrown away by a packaged app (now `log_detail` writes them to the engine log too); Settings and Welcome weren't allowed to log; and a helper that crashes after printing its answer would have put the whole selected text in the log (now only its size, also when the answer was cut off; every detail is capped at 4 KB). Also: the engine's exit status is logged, a file's full path goes to the log and only its name to the screen. The log quotes what people read, so "Report this problem" (only the lines around an error, no readings, the home folder as `~`) is its own next item. Counts: Rust 136, desktop 94.
