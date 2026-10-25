# Packaging (macOS)

> Status: Approved design
> Date: 2026-10-25
> Core sub-project 4b, packaging. Builds on the app shell (`2026-10-18-desktop-app-design.md`) and the speech engine (`2026-10-15-speech-engine-design.md`).
> The desktop app's other sub-projects: **A. app shell** (done), **C. storage and cache**, **D. reading quality**.

## Goal

Voisynk installs from a `.dmg` and runs on an Apple Silicon Mac with no Python, no `uv` and no copy of the repository. The first launch sets up the speech engine once. After that it works offline.

The first user is the developer, on their own Mac. The goal is for other people to use it, and later for it to run almost anywhere, so every choice here leaves room for:
- Developer ID signing and notarization (other people's Macs, no warnings)
- a public release with auto-update
- more speech engines that users choose from a list
- other platforms

## Decisions

| Decision | Choice |
| --- | --- |
| Who installs it | **The developer, for now.** No Apple Developer account. Developer ID and notarization later need only a new signing identity and credentials, with no code change. |
| Signing | **A self-signed "Voisynk Local" code-signing certificate**, the same for every build, so the Accessibility and Screen Recording permissions survive updates. Ad-hoc signing gives each build a new identity, and macOS forgets the permissions after every update. |
| Updates | **Rebuild and drag the new app over the old one.** Settings, the cache and the installed engine live outside the app and are kept. Auto-update (Tauri's updater) is for the public release. |
| How the engine arrives | **A small app, plus setup on first launch** into `~/Library/Application Support/Voisynk`. App updates stay small, and the engine downloads again only when it changes. Bundling the whole engine inside the app (offline from install) is still possible later: the same files, copied into the bundle instead of downloaded. |
| Many engines | **An engine catalog, with per-engine install.** Each engine has its own environment and model files, because different models pin conflicting package versions. Kokoro is the only entry. The model picker, a second engine, and alignment for engines without word timings are a later sub-project. |
| Runtime | **PyTorch, as today.** It keeps the validated pronunciation (misaki), word timings and Apple GPU speed, and most other candidate models are PyTorch-only. Running Kokoro on onnxruntime (still with misaki) is a later, Kokoro-only optimization, and the likely route to Intel and older machines. |
| Installing the environment | **The app bundles `uv`, which runs `uv sync --frozen`** from the engine's `uv.lock`. Packages are hash-checked against the lock. Each catalog entry names its install method (`"uv-lock"`), so prebuilt environment archives we host can replace it later without other changes. |
| Model files | **Downloaded at setup, all of them**: the model, its config and every voice in the catalog, pinned to one Hugging Face revision and sha256-checked. The engine reads them from local paths and never contacts Hugging Face. Today Kokoro fetches each voice on first use, which a packaged app can't rely on. |
| Platforms | **Apple Silicon only.** PyTorch has shipped no Intel Mac builds since 2.2, and the app already needs macOS 15.2. Catalog entries are keyed by platform (`macos-arm64`), so other platforms are additions. |
| The 4a deferrals | **Done here:** the Swift helper inside the app, a strict Content Security Policy, per-window permissions, and the file dialog run from Rust. |

## Layout

What ships:

```text
Voisynk.app/Contents/
├── MacOS/
│   ├── voisynk-desktop
│   ├── voisynk-mac                # the Swift helper (Tauri externalBin)
│   └── uv                         # pinned uv release (Tauri externalBin)
└── Resources/engines/
    ├── catalog.json
    └── kokoro/                    # server.py, kokoro_engine.py, pyproject.toml, uv.lock, voices.txt
```

What setup creates, per user:

```text
~/Library/Application Support/Voisynk/      # "Voisynk Dev" in debug builds
├── python/                        # uv's standalone Python (never Homebrew's or the system's)
└── engines/kokoro/
    ├── env/                       # uv sync --frozen of the bundled uv.lock
    ├── files/                     # the catalog's files, sha256-checked
    ├── installed.json             # what this install was built from (see Setup)
    └── setup.lock                 # held while setup runs
~/Library/Caches/Voisynk/uv/       # uv's download cache; safe to delete
```

The speech cache (`~/Library/Caches/voisynk/speech`) and the engine log (`~/Library/Logs/Voisynk/engine.log`) don't change.

Changes in the repo:

```text
apps/desktop/src-tauri/
├── src/catalog.rs                 # NEW: read catalog.json, pick this platform's entry
├── src/paths.rs                   # NEW: where engine sources, helper, uv and the data folder are (dev or packaged)
├── src/setup.rs                   # NEW: the install steps, installed.json, the setup lock
├── src/download.rs                # NEW: resumable, sha256-checked downloads with progress
├── src/engine.rs                  # runs env/bin/python directly; the uv run / --offline / retry-online logic goes
├── src/helper.rs                  # finds the helper through paths.rs
├── src/lib.rs                     # the Welcome window, the new commands, open_text_file
├── capabilities/                  # one capability per window (replaces default.json)
├── build.rs                       # the app manifest of the app's own commands
├── binaries/                      # built and fetched by the package script (gitignored)
└── tauri.conf.json                # bundle on, externalBin, resources, CSP, version 0.1.0
apps/desktop/src/welcome/          # NEW: the Welcome window (setup progress + permissions)
apps/desktop/scripts/package.sh    # NEW: npm run package
adapters/speech/kokoro/
├── catalog.json                   # NEW: Kokoro's catalog entry (copied into Resources)
└── kokoro_engine.py, server.py    # --models-dir
```

## The engine catalog

`catalog.json` lists engines. Kokoro's entry:

```json
{
  "id": "kokoro",
  "name": "Kokoro",
  "platforms": {
    "macos-arm64": {
      "environment": { "method": "uv-lock" },
      "files": [
        {
          "url": "https://huggingface.co/hexgrad/Kokoro-82M/resolve/<revision>/kokoro-v1_0.pth",
          "path": "kokoro-v1_0.pth",
          "size": 327212226,
          "sha256": "…"
        },
        { "url": "…/config.json", "path": "config.json", "size": …, "sha256": "…" },
        { "url": "…/voices/af_heart.pt", "path": "voices/af_heart.pt", "size": …, "sha256": "…" }
      ],
      "run": ["server.py", "--models-dir", "{files}"]
    }
  }
}
```

- `<revision>` is one Hugging Face commit, the same for every file. The files list has every voice in `voices.txt` (7 today). The plan fills in the real revision, sizes and hashes.
- `run` lists the engine's arguments after the Python interpreter. `{files}` becomes the engine's `files/` folder. The app adds its usual arguments after these: `--port 0 --device … --allow-origin … --exit-with … --keep-warm 3`.
- An app build has exactly one catalog. A platform with no entry shows "Voisynk's voice isn't available on this Mac yet" instead of setting up.

## Setup

Rust runs setup in the background whenever `installed.json` doesn't match what the app has bundled: on the first launch, after an update that changed the engine, and after Repair. Otherwise the app starts the engine at once, as today.

`installed.json` records the sha256 of the bundled `uv.lock` and of the catalog entry's file list. A difference in either means the install is stale.

Steps:
1. **Take `setup.lock`**, so two copies of the app never set up at once. A second copy waits and shows the same progress.
2. **Environment** (`"uv-lock"`): run the bundled `uv sync --frozen --no-dev --python-preference only-managed` in the engine's source folder, with:
   - `UV_PROJECT_ENVIRONMENT=…/engines/kokoro/env`
   - `UV_PYTHON_INSTALL_DIR=…/python`
   - `UV_CACHE_DIR=~/Library/Caches/Voisynk/uv`

   This step is skipped when the lock's hash hasn't changed. `uv sync` against the same lock only fills in what's missing, so redoing it after an interruption is safe. uv's own progress isn't machine-readable, so this step reports no byte count.
3. **Files:** for each catalog file not already present with the right sha256, download it to `<path>.part`, resuming with an HTTP `Range` request if a `.part` file exists. Then check its sha256 and rename it into place. A mismatch deletes the `.part` file and fails the step. Progress is reported in bytes across all the files (about 330 MB).
4. **Write `installed.json`** and release the lock.
5. **Start the engine.**

**Running the engine** no longer goes through `uv`. The app runs `engines/kokoro/env/bin/python` with the catalog's `run` arguments, in the engine's source folder. A start never touches the network. The `uv run --offline` choice, the online retry after a uv failure, and their notes in the log all go away. The process group stays: uv's SIGKILL problem is gone, but a stop should still reach anything the engine starts. Restarts after a crash and giving up after repeated crashes are unchanged.

**The engine's `--models-dir`:** `kokoro_engine.py` builds `KModel(config=…, model=…)` from `files/config.json` and `files/kokoro-v1_0.pth`, and loads each voice from `files/voices/<name>.pt`. A missing file is an error at start that names the file. Hugging Face's offline mode (`HF_HUB_OFFLINE=1`) is set too, so nothing falls back to downloading. Without `--models-dir`, the engine behaves as today (the experiment and running `server.py` by hand still work).

## Where things are (dev and packaged)

`paths.rs` answers every "where is it" question in one place:

| | Debug build (`tauri dev`) | Packaged app |
| --- | --- | --- |
| Engine sources and catalog | `<repo>/adapters/speech/kokoro` | `Resources/engines/` |
| Helper | `<repo>/adapters/macos/.build/{release,debug}/voisynk-mac` | `MacOS/voisynk-mac` |
| `uv` | on the PATH, or where uv's installers put it (as today) | `MacOS/uv` |
| Data folder | `Application Support/Voisynk Dev` | `Application Support/Voisynk` |

Debug builds run the same setup as the packaged app, so `tauri dev` tests it, and the two never share or fight over one environment. `$VOISYNK_REPO` still overrides the repo in debug builds. The repo's own `adapters/speech/kokoro/.venv` is still what the experiment and running `server.py` by hand use. The app no longer uses it.

## What the user sees

**Engine status** gains two states, sent with the existing `engine-status` event:

```ts
| { state: "installing"; step: "environment" | "files"; done?: number; total?: number; update: boolean }
| { state: "install-failed"; error: string }
```

`done` and `total` are bytes, for the files step only. `update` is true when an earlier install existed.

- **First launch: the Welcome window.** It has two parts:
  - **Setting up the voice:** the step ("Installing the speech engine…", then "Downloading the voice"), with a progress bar and "312 of 330 MB" for the files.
  - **Permissions:** Accessibility and Screen Recording, with their status and buttons into System Settings. This reuses Settings' permission code.

  It shows when there's no earlier install. Closing it doesn't stop setup. When setup finishes, it says "Ready: select text anywhere and press ⌥Space", with the current shortcut.
- **The menu bar item** shows "Setting up… 45%", "Updating the voice… 45%" or "Setup failed" in place of the engine line.
- **Reading during setup:** the panel opens as usual and says "Voisynk is still setting up the voice (45%)". The reading starts by itself when the engine is ready, as it already does while the engine starts.
- **After an app update that changed the engine:** the same steps, with no Welcome window. The menu bar and the panel say "Updating the voice…".
- **When setup fails:** a plain message naming the cause, such as "Couldn't reach huggingface.co: check your internet connection", with **Retry** and **Show log**, in the Welcome window (if open), the panel and Settings. Setup writes its steps and uv's output to `engine.log`.
- **When the engine fails to start after setup:** the failure message also offers **Repair**, which deletes `env/` and `installed.json` and runs setup again. Downloaded files whose sha256 still matches are kept.

## Building and signing

`npm run package` in `apps/desktop` runs `scripts/package.sh`:
1. Builds the helper with `swift build -c release --arch arm64` in `adapters/macos`, then copies it to `src-tauri/binaries/voisynk-mac-aarch64-apple-darwin`.
2. Downloads the pinned `uv` release for `aarch64-apple-darwin` (its version and sha256 are written in the script), checks it, and puts it at `src-tauri/binaries/uv-aarch64-apple-darwin`. The download is skipped when the right file is already there.
3. Copies `adapters/speech/kokoro/{server.py,kokoro_engine.py,pyproject.toml,uv.lock,voices.txt}` and the catalog into the bundle's resources.
4. Runs `tauri build --target aarch64-apple-darwin --bundles app,dmg` and prints the `.dmg` path (`Voisynk_0.1.0_aarch64.dmg`).

`tauri.conf.json`: bundling on, `externalBin` for the helper and `uv`, `resources` for the engine, `macOS.minimumSystemVersion` `15.2`, version `0.1.0`.

**Signing:** `APPLE_SIGNING_IDENTITY="Voisynk Local"` when packaging. Tauri signs the app and both bundled binaries with it, with the hardened runtime on. The README has the one-time steps for creating the certificate in Keychain Access (Certificate Assistant → Create a Certificate → Code Signing). Without the variable, the script refuses to build and explains why, since an ad-hoc build would make macOS forget the permissions. For Developer ID later: that identity in the same variable, plus Tauri's notarization variables.

The Python that setup downloads isn't part of the signed app. It runs as a separate process the app starts, which the hardened runtime allows. Files the app downloads itself aren't quarantined, so Gatekeeper doesn't check them.

Launch at login works from the installed app (it needs a built bundle).

## Tightening the app (from 4a)

- **Content Security Policy**, replacing `"csp": null`:
  ```text
  default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:;
  connect-src 'self' ipc: http://ipc.localhost http://127.0.0.1:*; media-src 'self' http://127.0.0.1:*
  ```
  The engine's port changes each launch, hence `127.0.0.1:*`; the engine itself still refuses other origins and hosts. `devCsp` adds what Vite's dev server and hot reload need.
- **Per-window permissions:** `default.json` becomes one capability per window (panel, reader, picker, settings, welcome). `build.rs` declares the app's own commands in an app manifest, so each window can call only the commands it uses. For example, the picker gets `picker_done` but not `update_settings` or `restart_engine`.
- **The file dialog in Rust:** a new `open_text_file` command shows the open dialog (`.txt` and `.md`) and returns `{ name, text }`, or nothing when cancelled. `read_text_file(path)` and the windows' `dialog:allow-open` permission are removed, so a window gets only the file the user picked, not any path it asks for.

## Error handling

| Case | What happens |
| --- | --- |
| No internet, or a host is down, during setup | The step fails with the host named and Retry. A `.part` file resumes where it stopped. |
| Quit or crash during setup | `installed.json` is written only at the end. The next launch runs setup again: the environment step fills in what's missing, and downloads resume. |
| A file's sha256 doesn't match | The `.part` file is deleted and the step fails ("The voice model download was damaged"). Retry downloads it again. |
| Disk full | The error as reported, with Retry. |
| Environment broken later (for example `python/` deleted) | The engine fails to start, as today. The failure offers Repair. |
| A second copy of the app | Waits on `setup.lock` and shows the same progress. |
| No catalog entry for this platform | "Voisynk's voice isn't available on this Mac yet". No setup runs. |
| The engine crashes after setup | The existing restart and give-up logic, unchanged. |

## Testing

- **Rust unit tests:**
  - Reading the catalog and choosing this platform's entry, including no entry and a malformed file.
  - `paths.rs` for debug and packaged layouts.
  - The install decision against `installed.json`: none, current, stale lock, stale file list.
  - Downloads against a local test server: a full download, resuming with `Range`, a server that ignores `Range` (start over), a sha256 mismatch (file deleted), a 404, and progress totals.
  - The setup lock.
  - The engine's run command from the catalog's `run` (the `{files}` substitution and the app's arguments).
  - The capabilities: each window's allowed commands (a test reads the capability files).
- **Python tests:** `--models-dir` loads from local paths, a missing file fails with its name, and no Hugging Face call is made (offline mode set).
- **vitest:** the status line and the Welcome window's text for `installing` (environment, files, update) and `install-failed`.

## Verification (before calling it done)

By hand, on the developer's Mac:
1. **A clean install:** in a second macOS user account, or after moving `Application Support/Voisynk`, `~/Library/Caches/Voisynk` and the Hugging Face cache aside, with no `uv` on the PATH. Install from the `.dmg`, go through setup, grant permissions, and read a selection and a screen pick.
2. **Interrupted setup:** turn Wi-Fi off during the model download, see the failure and its message, turn it on, press Retry, and check that the download resumes rather than restarting.
3. **Offline after setup:** with Wi-Fi off, quit and relaunch, then read with each of the 7 voices.
4. **An update:** rebuild with a code change, replace the app, and check that permissions, settings and the environment survive with no setup.
5. **An engine update:** change one pin in `uv.lock`, rebuild and replace. The update re-syncs only the environment, and the files aren't downloaded again.
6. **Repair:** delete `python/`, see the start fail, press Repair, and check that it reads again.
7. **Tightening:** the reader's Open… works, every window still works under the CSP, and a window calling a command it isn't allowed is refused (checked from the dev tools).
8. **Launch at login** from the installed app.

## Before starting (one-time)

- **The "Voisynk Local" certificate:** created once in Keychain Access, following the README.
- **Network:** the first package build downloads `uv`. Each clean install's setup downloads Python, the packages (about 900 MB) and the model files (about 330 MB).

## Out of scope

- Developer ID signing, notarization and auto-update (when other people use it).
- Bundling the whole engine inside the app (offline from install).
- Prebuilt environment archives that we host.
- The ONNX runtime for Kokoro.
- Intel Macs, Windows and Linux.
- The model picker, a second engine, and alignment for engines without word timings.
- Disk use, "Remove engine", cleaning up old environments, cache limits (C).
- The reading-quality findings (D).
