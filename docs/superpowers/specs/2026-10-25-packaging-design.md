# Packaging (macOS)

> Status: Approved design, updated from the prototype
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
| Downloads | **The system curl** (`/usr/bin/curl`): it resumes with HTTP Range, follows Hugging Face's redirects (checked: a cut voice download continues and its sha256 matches), retries passing trouble, and uses the system's TLS. The app adds no HTTP library. |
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
    └── kokoro/                    # server.py, kokoro_engine.py, pyproject.toml, uv.lock, .python-version, voices.txt
```

What setup creates, per user:

```text
~/Library/Application Support/Voisynk/      # "Voisynk Dev" under tauri dev
├── python/                        # uv's standalone Python (never Homebrew's or the system's)
└── engines/kokoro/
    ├── env/                       # uv sync --frozen of the bundled uv.lock
    ├── files/                     # the catalog's files, sha256-checked
    ├── installed.json             # what this install was built from (see Setup)
    └── setup.lock                 # held while setup runs
~/Library/Caches/Voisynk/uv/       # uv's download cache, shared with tauri dev; safe to delete
```

Measured on the development Mac (the prototype, from an empty uv cache): `python/` 73 MB, `env/` 1.0 GB, `files/` 323 MB, and the uv cache 844 MB.

The speech cache (`~/Library/Caches/voisynk/speech`) and the engine log (`~/Library/Logs/Voisynk/engine.log`) don't change.

Changes in the repo:

```text
apps/desktop/src-tauri/
├── src/catalog.rs                 # NEW: read catalog.json, pick this platform's entry
├── src/paths.rs                   # NEW: where engine sources, helper, uv and the data folder are (dev or packaged)
├── src/download.rs                # NEW: resumable, sha256-checked downloads with curl, with progress
├── src/setup.rs                   # NEW: the install steps, installed.json, the setup lock
├── src/engine.rs                  # sets up, then runs env/bin/python; the uv run / --offline / retry-online logic goes
├── src/helper.rs                  # runs the helper paths.rs found
├── src/lib.rs                     # the Welcome window, repair_engine, show_log, open_text_file
├── capabilities/                  # one capability per window (replaces default.json)
├── build.rs                       # the app manifest of the app's own commands
├── tauri.conf.json                # the CSP, version 0.1.0
├── tauri.bundle.json              # NEW: bundling on, externalBin, resources (merged in only by the package script)
└── binaries/                      # built and fetched by the package script (gitignored)
apps/desktop/src/
├── welcome/                       # NEW: the Welcome window (setup progress + permissions)
├── reading/setup.ts               # NEW: setup's progress in words
├── reading/EngineActions.tsx      # NEW: Retry, Restart engine, Repair, Show log
└── settings/PermissionList.tsx    # NEW: the permissions, shared by Settings and Welcome
apps/desktop/scripts/package.sh    # NEW: npm run package
adapters/speech/
├── catalog.json                   # NEW: the engine catalog (bundled as Resources/engines/catalog.json)
└── kokoro/kokoro_engine.py, server.py   # --models-dir
```

The catalog sits beside the engines' folders in the repo, as in the app, so both read it the same way: an entry's `source` is its folder beside `catalog.json`.

## The engine catalog

`catalog.json` lists engines; the app runs the first. Kokoro's entry, shortened:

```json
{
  "engines": [
    {
      "id": "kokoro",
      "name": "Kokoro",
      "source": "kokoro",
      "platforms": {
        "macos-arm64": {
          "environment": { "method": "uv-lock" },
          "files": [
            {
              "url": "https://huggingface.co/hexgrad/Kokoro-82M/resolve/f3ff3571791e39611d31c381e3a41a3af07b4987/kokoro-v1_0.pth",
              "path": "kokoro-v1_0.pth",
              "size": 327212226,
              "sha256": "496dba118d1a58f5f3db2efc88dbdc216e0483fc89fe6e47ee1f2c53f18ad1e4"
            },
            { "url": "…/config.json", "path": "config.json", "size": 2351, "sha256": "…" },
            { "url": "…/voices/af_heart.pt", "path": "voices/af_heart.pt", "size": 523425, "sha256": "…" }
          ],
          "run": ["server.py", "--models-dir", "{files}"]
        }
      }
    }
  ]
}
```

- The revision is one Hugging Face commit, the same for every file. The files list has every voice in `voices.txt` (6 today): 330 MB in all.
- A path that would leave its folder (absolute, or with `..`), or a hash that isn't 64 lowercase hex digits, makes the catalog unreadable.
- `run` lists the engine's arguments after the Python interpreter. `{files}` becomes the engine's `files/` folder. The app adds its usual arguments after these: `--port 0 --device … --allow-origin … --exit-with … --keep-warm 3`.
- An app build has exactly one catalog. A platform with no entry shows "Voisynk's voice isn't available on this Mac yet" instead of setting up.

## Setup

Rust runs setup in the background whenever `installed.json` doesn't match what the app has bundled: on the first launch, after an update that changed the engine, and after Repair. Otherwise the app starts the engine at once, as today.

`installed.json` records the sha256 of the bundled `uv.lock` and of the catalog entry's file list. A difference in either means the install is stale.

Steps:
1. **Take `setup.lock`**, so two copies of the app never set up at once. A second copy waits and shows the same progress.
2. **Environment** (`"uv-lock"`): run the bundled `uv sync --frozen --no-dev --compile-bytecode --python-preference only-managed --no-progress --color never` in the engine's source folder, with:
   - `UV_PROJECT_ENVIRONMENT=…/engines/kokoro/env`
   - `UV_PYTHON_INSTALL_DIR=…/python`
   - `UV_CACHE_DIR=~/Library/Caches/Voisynk/uv`

   This step is skipped when the lock's hash hasn't changed. `uv sync` against the same lock only fills in what's missing, so redoing it after an interruption is safe. uv's own progress isn't machine-readable, so this step reports no byte count. uv runs as the engine's child process, so a restart or quit during setup stops it. `--compile-bytecode` (about 3 s) means the engine never writes bytecode into its environment later.
3. **Files:** for each catalog file not already present with the right sha256, curl downloads it to `<path>.part`, resuming with an HTTP `Range` request if a `.part` file exists (if the server ignores it, the download starts over, once). Then its sha256 is checked and it's renamed into place. A mismatch deletes the `.part` file and fails the step. Progress is the `.part` file's size, read every 200 ms and summed across all the files; the windows get it at most four times a second.
4. **Write `installed.json`** and release the lock.
5. **Start the engine.**

**Running the engine** no longer goes through `uv`. The app runs `engines/kokoro/env/bin/python` with the catalog's `run` arguments, in the engine's source folder. A start never touches the network. The `uv run --offline` choice, the online retry after a uv failure, and their notes in the log all go away. The process group stays: uv's SIGKILL problem is gone, but a stop should still reach anything the engine starts. Restarts after a crash and giving up after repeated crashes are unchanged. The engine runs with:
- `PYTHONDONTWRITEBYTECODE=1`: in the prototype, Python wrote a `__pycache__` folder into `Resources/engines/kokoro`, and the app's signature no longer verified ("a sealed resource is missing or invalid"). The packages' bytecode was compiled at setup.
- `PYTHONHOME` and `PYTHONPATH` removed, so the user's shell can't point it at other packages.

**The first start after setup is slow:** about a minute to load the model (61–67 s measured), against 4 s on every later start. Compiling the bytecode didn't change it; macOS checks the newly installed libraries as they first load. The Welcome window says so.

**The engine's `--models-dir`:** `kokoro_engine.py` builds `KModel(config=…, model=…)` from `files/config.json` and `files/kokoro-v1_0.pth`, and loads each voice from `files/voices/<name>.pt`. A missing file is an error at start that names the file. Hugging Face's offline mode (`HF_HUB_OFFLINE=1`) is set too, so nothing falls back to downloading. Without `--models-dir`, the engine behaves as today (the experiment and running `server.py` by hand still work).

## Where things are (dev and packaged)

`paths.rs` answers every "where is it" question in one place:

| | `tauri dev` | Packaged app |
| --- | --- | --- |
| Catalog and engine sources | `<repo>/adapters/speech/` | `Resources/engines/` |
| Helper | `<repo>/adapters/macos/.build/{release,debug}/voisynk-mac` | `MacOS/voisynk-mac` |
| `uv` | on the PATH, or where uv's installers put it (as today) | `MacOS/uv` |
| Data folder | `Application Support/Voisynk Dev` | `Application Support/Voisynk` |

`tauri dev` runs the same setup as the packaged app, so it tests it, and the two never share or fight over one environment. `$VOISYNK_REPO` still overrides the repo under `tauri dev`. The repo's own `adapters/speech/kokoro/.venv` is still what the experiment and running `server.py` by hand use. The app no longer uses it.

## What the user sees

**Engine status** gains two states, sent with the existing `engine-status` event:

```ts
| { state: "installing"; step: "environment" | "files"; done: number; total: number; update: boolean }
| { state: "installFailed"; error: string }
```

`done` and `total` are bytes (0 for the environment step). `update` is true when an earlier install existed.

- **First launch: the Welcome window.** It has two parts:
  - **Setting up the voice:** the step ("Installing the speech engine…", then "Downloading the voice"), with a progress bar and "312 of 330 MB" for the files.
  - **Permissions:** Accessibility and Screen Recording, with their status and buttons into System Settings. This reuses Settings' permission code.

  It shows when there's no earlier install. Closing it doesn't stop setup. While the engine starts for the first time it says "Starting the voice. The first time takes about a minute…", and when it's ready, "Ready: select text anywhere and press ⌥Space, or press ⌥⇧Space to pick text from the screen", with the current shortcuts.
- **The menu bar item** shows "Setting up the voice… 45%", "Updating the voice… 45%" or "Setup failed (see Settings)" in place of the engine line.
- **Reading during setup:** the panel opens as usual and says "Voisynk is still setting up the voice (45%)…", with the waiting ring on play. The reading starts by itself when the engine is ready, as it already does while the engine starts.
- **Settings** shows the step ("Status: Downloading the voice: 312 of 330 MB"), and always offers Restart engine and Show log.
- **After an app update that changed the engine:** the same steps, with no Welcome window. The menu bar and the panel say "Updating the voice…".
- **When setup fails:** a plain message naming the cause, such as "Couldn't reach huggingface.co: check your internet connection.", with **Retry** and **Show log** (it opens `engine.log` in Console), in the Welcome window, the panel and Settings. Retry is a restart: it runs setup again, which resumes. Setup writes its steps and uv's output to `engine.log`.
- **When the engine fails after setup:** the failure offers Restart engine, **Repair** and Show log. Repair deletes `env/` and `installed.json` and runs setup again. Downloaded files whose sha256 still matches are kept.

## Building and signing

`npm run package` in `apps/desktop` runs `scripts/package.sh`:
1. Builds the helper with `swift build -c release --arch arm64` in `adapters/macos`, then copies it to `src-tauri/binaries/voisynk-mac-aarch64-apple-darwin`.
2. Downloads the pinned `uv` release (0.11.23) for `aarch64-apple-darwin`, checks its sha256 (written in the script), and puts `uv` at `src-tauri/binaries/uv-aarch64-apple-darwin`. The download is skipped when the archive is already there with the right hash.
3. Runs `tauri build --target aarch64-apple-darwin --bundles app --config src-tauri/tauri.bundle.json`.
4. Makes `Voisynk_0.1.0_aarch64.dmg` with `hdiutil` (the app and a link to Applications) and prints its path.

`tauri.bundle.json` holds the bundle settings: bundling on, `externalBin` for the helper and `uv`, `resources` mapping the catalog and the engine's six files to `engines/…`, and `macOS.minimumSystemVersion` `15.2`. They're merged in only when packaging, because Tauri checks that every `externalBin` exists on any build, which would break `cargo test` and `tauri dev` on a fresh clone. `tauri.conf.json` gets the version, `0.1.0`. A Rust test checks that every bundled resource exists.

Tauri's own `.dmg` bundler lays its window out by scripting Finder, and in the prototype that timed out ("AppleEvent timed out") without the Automation permission, so the script uses `hdiutil` (with `ditto`, which keeps the app's signature). The prototype's app is 61 MB, its `.dmg` 28 MB.

**Signing:** `APPLE_SIGNING_IDENTITY="Voisynk Local"` when packaging. Tauri signs the app and both bundled binaries with it, with the hardened runtime on. The README has the one-time steps for creating the certificate in Keychain Access (Certificate Assistant → Create a Certificate → Code Signing, then Always Trust for code signing). Without the variable, the script refuses to build and explains why; `"-"` builds ad-hoc, with a warning that macOS will ask for the permissions again after each update. For Developer ID later: that identity in the same variable, plus Tauri's notarization variables.

The Python that setup downloads isn't part of the signed app. It runs as a separate process the app starts, which the hardened runtime allows. Files the app downloads itself aren't quarantined, so Gatekeeper doesn't check them.

Launch at login works from the installed app (it needs a built bundle).

## Tightening the app (from 4a)

- **Content Security Policy**, replacing `"csp": null`:
  ```text
  default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:;
  connect-src 'self' ipc: http://ipc.localhost http://127.0.0.1:*; media-src 'self' http://127.0.0.1:*
  ```
  The engine's port changes each launch, hence `127.0.0.1:*`; the engine itself still refuses other origins and hosts. Tauri applies the CSP only to the pages it serves itself, the built app's; `tauri dev` loads the Vite server's pages directly, so development (and its hot reload) is unaffected and needs no `devCsp`.
- **Per-window permissions:** `default.json` becomes one capability per window (panel, reader, picker, settings, welcome). `build.rs` declares the app's own commands in an app manifest, so each window can call only the commands its capability allows (`allow-engine-status`, …). For example, the picker gets `picker_done` but not `update_settings` or `restart_engine`. The permission files Tauri generates for them (`permissions/autogenerated/`) are gitignored, like `gen/`. A Rust test pins each window's commands.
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

- **Rust unit tests** (32 → 60):
  - The real catalog (every voice has a file, one revision), this platform's name, and refusing paths that leave their folder, bad hashes and malformed files.
  - `paths.rs` for both layouts.
  - Downloads against a small HTTP server in the test: a whole file, resuming after a cut, a server that ignores `Range` (start over), a complete `.part` file (no request), a sha256 mismatch (file deleted), a 404, a host that can't be reached, and a cancel that keeps the `.part` file.
  - Setup with a fake host and `file://` URLs: the install decision (none, current, new lock, new file list), the uv command and its environment, a first setup and a second that does nothing, a new lock that re-syncs without downloading, a damaged file replaced, failed and cancelled setups recording nothing, and Repair keeping the files.
  - The engine's run command, the progress throttle, the menu label, and the status JSON.
  - The reader's file reading, each window's commands, and the bundled resources.
- **Python tests** (58 → 63): `--models-dir` needs every file and names a missing one, turns the Hub offline, builds the model from the local files, and speaks with the voice files.
- **vitest** (32 → 42): setup's progress in words, the Welcome line, Settings' summary, the status line for `installing` and `installFailed`, and which buttons each state offers.
- **The prototype, by hand:** a clean install of the packaged app (setup in under 4 minutes from an empty uv cache, then the first start), a second launch with no setup, and the bundle still verifying after a run.

## Verification (before calling it done)

By hand, on the developer's Mac:
1. **A clean install:** in a second macOS user account, or after moving `Application Support/Voisynk`, `~/Library/Caches/Voisynk` and the Hugging Face cache aside, with no `uv` on the PATH. Install from the `.dmg`, go through setup, grant permissions, and read a selection and a screen pick.
2. **Interrupted setup:** turn Wi-Fi off during the model download, see the failure and its message, turn it on, press Retry, and check that the download resumes rather than restarting.
3. **Offline after setup:** with Wi-Fi off, quit and relaunch, then read with each of the 6 voices.
4. **An update:** rebuild with a code change, replace the app, and check that permissions, settings and the environment survive with no setup.
5. **An engine update:** change one pin in `uv.lock`, rebuild and replace. The update re-syncs only the environment, and the files aren't downloaded again.
6. **Repair:** delete `python/`, see the start fail, press Repair, and check that it reads again.
7. **Tightening:** the reader's Open… works, and every window still works in the installed app (under the CSP). Under `tauri dev`, the panel's Web Inspector shows a command it isn't allowed refused: `window.__TAURI_INTERNALS__.invoke("picker_done", { rect: null })`.
8. **Launch at login** from the installed app.

## Before starting (one-time)

- **The "Voisynk Local" certificate:** created once in Keychain Access, following the README.
- **Network:** the first package build downloads `uv`. Each clean install's setup downloads Python, the packages and the model files (about 1.2 GB; under 4 minutes on the development Mac's connection).

## Out of scope

- Developer ID signing, notarization and auto-update (when other people use it).
- Bundling the whole engine inside the app (offline from install).
- Prebuilt environment archives that we host.
- The ONNX runtime for Kokoro.
- Intel Macs, Windows and Linux.
- The model picker, a second engine, and alignment for engines without word timings.
- Disk use, "Remove engine", cleaning up old environments, cache limits (C).
- The reading-quality findings (D).
