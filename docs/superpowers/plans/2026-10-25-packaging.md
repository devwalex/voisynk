# Packaging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Voisynk installs from a `.dmg` and runs on an Apple Silicon Mac with no Python, no `uv` and no copy of the repository: its first launch sets the speech engine up once, and it works offline after that.

**Architecture:**
- **The engine** (`adapters/speech/kokoro`) learns `--models-dir`: it loads the model, its config and the voices from a folder, with the Hugging Face Hub switched offline.
- **An engine catalog** (`adapters/speech/catalog.json`) lists the engines; for each platform an engine names how its environment is installed (`uv-lock`), the files to download (pinned, with sizes and sha256) and how to run it. Kokoro is the only entry.
- **The app's Rust side** gains four focused modules: `catalog.rs` (reads the catalog), `paths.rs` (where everything is, under `tauri dev` or in Voisynk.app), `download.rs` (resumable, sha256-checked downloads with the system curl) and `setup.rs` (the install: `uv sync` into the data folder, then the files, then `installed.json`). `engine.rs` sets the engine up when needed and then runs it with its own Python.
- **The windows** show setup's progress and problems (with Retry, Repair and Show log), and a Welcome window greets the first launch with setup's progress and the permissions.
- **Tightening:** the reader's Open… dialog runs in Rust, each window gets its own capability allowing only its commands, and the built app gets a strict CSP.
- **Packaging:** `npm run package` builds the helper, fetches a pinned `uv`, builds a signed `Voisynk.app` (bundle settings in `tauri.bundle.json`) and makes the `.dmg` with `hdiutil`.

**Tech Stack:**
- Rust 1.99 (Tauri 2.12, `sha2`), with the system `/usr/bin/curl` for downloads.
- TypeScript 7 (strict), React 19, Vitest 5.
- Python 3.12 with `uv` 0.11 (the engine), Swift 6.3 (the helper, unchanged).
- macOS 15.2 or later, Apple Silicon.

**Spec:** `docs/superpowers/specs/2026-10-25-packaging-design.md` (Task 11 updates it with what the prototype found).

**Commits:** use the messages given. Do **not** add a `Co-Authored-By` trailer or any other attribution.

**Every code block was run in a prototype:**
- Each task's commit was checked on its own: every suite that exists at that point passes, and the typecheck exits 0.
- Each "Expected: FAIL" below is the real output of the task's new tests, run before the code they test.
- Edits are exact "Replace … with …" pairs. Each `Replace` text appears exactly once in its file at the moment you apply it; apply a file's edits in the order given.
- The packaged app was built from these commits and installed from nothing (an empty data folder and uv cache): setup took under 4 minutes, the engine started from the bundle, a second launch skipped setup, and the bundle's signature still verified after running.

**npm safety:** install with `--offline`. Never interrupt a running `npm install` or `npm ci`, because npm rolls back by deleting `node_modules`.

**Rust warnings:** Tasks 2 to 5 add modules that nothing calls until Task 6, so `cargo test` prints "never used" warnings for them until then. That's expected; any other warning isn't.

---

## What changed while executing (2026-10-25/26)

The tasks below ran as written; each was then reviewed for spec compliance and code quality, and the reviews' fixes went in as their own commits on `feature/packaging`. So the code blocks here are the starting point, and the branch holds the reviewed versions. The spec and §23 are updated to match.

| Task | As planned | Review fixes | Tests at the end of the task |
| --- | --- | --- | --- |
| 1 Engine `--models-dir` | 27a58b4 | 0e40073, 215649d: an isolation test no longer drops torch/numpy from sys.modules; a models folder with a comma in its path is refused (Kokoro splits voices on commas); temp folders cleaned; a test that the server exits naming a missing file, run as its own process | engine 65 |
| 2 Engine catalog | 439b515 | ebb16a0: engine ids must be plain folder names (setup and Repair use them as folders); duplicate file paths and a trailing slash refused; a test for a bad `source` | Rust 41 |
| 3 Paths | c35ce91 | 9ee63b6: relative or empty PATH entries ignored when finding uv; `data_dir` private; the packaged test checks the uv cache and engines folder | Rust 44 |
| 4 Downloads | 66e6815 | b76bd54: a too-big `.part` is downloaded again (it was reported damaged); d8e781a: retries in Rust, resuming from the `.part` each time (the downloader's own `--retry` truncated it and skipped dropped connections), a disk-full message, the child killed when `try_wait` fails, the caller must cancel and wait before quitting; d27d2b7: a download that keeps making progress keeps retrying | Rust 57 |
| 5 Setup | 8bf7a15 | cb5ce59: a cancel is noticed after taking the lock, after uv and before recording (a stale setup could record an install Repair had just removed); Repair takes the setup lock; the wait for the lock is cancellable; lock errors told apart; tests for the lock, the files-only path and cancels; fc18222: Repair gives a just-released lock about a second (a starting child process can hold it briefly) | Rust 70 |
| 6 Engine set up, then run | bad37df | 9178d66: quitting during setup cancels it and waits (up to 3 s, outside the lifecycle lock) so no download outlives the app; 6567022, c15a858: Repair reads as an update; a failed `uv sync` shows uv's last lines; a busy Repair says so plainly; catalog errors say "Install Voisynk again."; Show log doesn't block the main thread | Rust 70 |
| 7 Open… in Rust | 7662780 | 951d284, e2361cd: the dialog attaches to the reader window (unattached, it could sit on the hidden panel); Rust decides markdown or text; the refusal names an alias's target; the test covers the 5 MB limit | Rust 71 |
| 8 Setup in every window, Welcome | f6983c9 | c782717, ecbfeb5: live regions announce the step, not every megabyte (the count sits outside, and in the progress bar's aria-valuetext); the panel's setup line has no percentage; Settings listens before asking, words setup like the panel (with "updating"), and offers no restart during setup; the status line wraps; Welcome shows failed calls and clears a stale one; unused helpers removed | desktop 42 |
| 9 Capabilities, CSP | 0eeb487 | 229a0c7: the test pins every window's commands and window permissions exactly, and checks every command is declared in build.rs | Rust 73 |
| 10 `npm run package` | 85cdc41 | 4b3368f: the script checks the signing identity before building; the version comes from the built app; the README's certificate lasts 10 years and names the output folders; the resource test compares the bundle with the engine's folder | Rust 74 |
| 11 Docs | d5d2460 | 603db5b: the spec, §23 and this section after the reviews | |
| Final review | | 31d326c…cdce9b3: sha2 optimized in debug builds (setup under `tauri dev` hashed for 16 s); the device can't be changed while setup runs; `tauri dev` writes its own log (`Logs/Voisynk Dev`); setup ignores the user's uv config (`UV_CONFIG_FILE=/dev/null`, which keeps the `.python-version` pin that `UV_NO_CONFIG` drops); wording | Rust 74 |

**So the counts in the steps below are the plan's, not the branch's:** at the end, engine 65, Rust 74, desktop 42, Core 339, browser 12, Swift 16.

---

## File map

| File | Task | Responsibility |
| --- | --- | --- |
| `adapters/speech/kokoro/kokoro_engine.py`, `server.py` (+ `test_server.py`) | 1 | `--models-dir`: the model, config and voices from a folder, the Hub offline |
| `adapters/speech/catalog.json` | 2 | the engine catalog: Kokoro's pinned files for `macos-arm64` |
| `apps/desktop/src-tauri/src/catalog.rs` | 2 | read and check the catalog; this platform's name; the run arguments |
| `apps/desktop/src-tauri/src/paths.rs` | 3 | where the catalog, the engines, the helper, uv and the data folder are |
| `apps/desktop/src-tauri/src/download.rs`, `Cargo.toml` | 4 | resumable, sha256-checked downloads with curl; `sha2` |
| `apps/desktop/src-tauri/src/setup.rs` | 5 | one engine's install: `uv sync`, the files, `installed.json`, `setup.lock`, Repair |
| `apps/desktop/src-tauri/src/engine.rs`, `helper.rs`, `lib.rs` | 6 | set up, then run the engine with its own Python; Repair, Show log; the menu label |
| `apps/desktop/src-tauri/src/lib.rs`, `src/reader/ReaderWindow.tsx`, `src/tauri.ts` | 7 | the Open… dialog in Rust (`open_text_file`) |
| `apps/desktop/src/reading/{setup,statusLine,EngineActions}`, `src/settings/{PermissionList,SettingsWindow}`, `src/welcome/`, `welcome.html` | 8 | setup's progress and problems in every window; the Welcome window |
| `apps/desktop/src-tauri/{build.rs,capabilities/,tauri.conf.json}` | 9 | one capability per window; the CSP |
| `apps/desktop/{scripts/package.sh,src-tauri/tauri.bundle.json}`, `README.md` | 10 | `npm run package`: a signed Voisynk.app and its `.dmg` |
| `docs/superpowers/specs/2026-10-25-packaging-design.md`, `TECHNICAL_DECISION.md` | 11 | the spec and §23 |

Test counts: engine 58 → 63 (Task 1); Rust 32 → 38 → 41 → 50 → 58 → 57 → 58 → 58 → 59 → 60 (Tasks 2–10; Task 6 drops four tests of the uv-run logic it removes); desktop 32 → 42 (Task 8). Core 339, browser 12 and Swift 16 don't change.

---

### Task 0: Worktree and baseline

No commit.

- [ ] **Step 1: Create the worktree and install**

From `/Users/usmansalami/projects/voisynk`:

```bash
git worktree add .worktrees/packaging -b feature/packaging main
cd .worktrees/packaging
npm ci --offline
npm test
npm run typecheck
(cd adapters/speech/kokoro && uv run --offline python -m unittest 2>&1 | tail -3)
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep 'test result: ok. [1-9]')
```

Expected: `Tests  339 passed (339)` (Core), `Tests  12 passed (12)` (browser), `Tests  32 passed (32)` (desktop); the typecheck exits 0; the engine prints `Ran 58 tests` and `OK`; Rust prints `test result: ok. 32 passed`. All later paths are relative to the worktree root.

If `uv run --offline` says the environment is missing, run `uv sync` once in `adapters/speech/kokoro` (it needs the internet), then repeat.

- [ ] **Step 2: Check the tools**

```bash
export PATH="$HOME/.cargo/bin:$PATH"
rustc --version && swift --version && uv --version && sw_vers -productVersion && uname -m
```

Expected: Rust 1.99 or later, Swift 6.3 or later, uv 0.11 or later, macOS 15.2 or later, and `arm64`. Keep that `export` in every shell that runs `cargo` or `npx tauri`.

---

### Task 1: The engine loads its files from a folder

The packaged app downloads the model, its config and every voice at setup, so the engine must load them from that folder and never fetch from Hugging Face. `--models-dir PATH` does that: `use_local_files` checks every file is there (naming the first missing one), switches the Hub offline, and remembers the folder; the model is built from the local files, and each voice is handed to Kokoro as its file's path. Without the option the engine behaves as before.

**Files:**
- Modify: `adapters/speech/kokoro/kokoro_engine.py`, `adapters/speech/kokoro/server.py`
- Test: `adapters/speech/kokoro/test_server.py`

- [ ] **Step 1: Write the failing tests**

In `adapters/speech/kokoro/test_server.py`, replace:

```python

if __name__ == "__main__":
```

with:

```python

class LocalFilesTest(unittest.TestCase):
    """--models-dir: the model, its config and the voices come from a folder (the desktop app's setup), never the Hub."""

    def setUp(self) -> None:
        self.dir = Path(tempfile.mkdtemp(prefix="voisynk-models-"))
        (self.dir / "voices").mkdir()
        for name in ["config.json", kokoro_engine.MODEL_FILE, "voices/af_heart.pt", "voices/bf_emma.pt"]:
            (self.dir / name).write_bytes(b"x")
        # use_local_files changes the engine's state and the environment: undo both after each test.
        patches = [mock.patch.object(kokoro_engine, "_models_dir", None), mock.patch.dict(os.environ)]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def test_needs_every_file_and_names_the_first_one_missing(self) -> None:
        (self.dir / "voices/bf_emma.pt").unlink()
        with self.assertRaisesRegex(ValueError, r"voices/bf_emma\.pt is missing"):
            kokoro_engine.use_local_files(self.dir, VOICES)
        self.assertIsNone(kokoro_engine._models_dir)

    def test_turns_the_hub_offline_and_hands_kokoro_the_voice_files(self) -> None:
        os.environ.pop("HF_HUB_OFFLINE", None)
        kokoro_engine.use_local_files(self.dir, VOICES)
        self.assertEqual(os.environ["HF_HUB_OFFLINE"], "1")
        self.assertEqual(kokoro_engine._voice_file("af_heart"), str(self.dir / "voices/af_heart.pt"))

    def test_without_a_folder_kokoro_gets_the_voice_name(self) -> None:
        self.assertEqual(kokoro_engine._voice_file("af_heart"), "af_heart")

    def test_builds_the_model_from_the_local_files(self) -> None:
        kokoro_engine.use_local_files(self.dir, VOICES)
        fake = mock.Mock()
        with mock.patch.dict(sys.modules, {"kokoro": fake}), mock.patch.object(
            kokoro_engine, "_espeak_fixed", True
        ), mock.patch.object(kokoro_engine, "_model", None), mock.patch.object(
            kokoro_engine, "_pipelines", {}
        ), mock.patch.object(kokoro_engine, "_device", "cpu"):
            kokoro_engine._pipeline_for("af_heart")
        fake.KModel.assert_called_once_with(
            repo_id=kokoro_engine.REPO_ID,
            config=str(self.dir / "config.json"),
            model=str(self.dir / kokoro_engine.MODEL_FILE),
        )

    def test_synthesis_speaks_with_the_voice_file(self) -> None:
        kokoro_engine.use_local_files(self.dir, VOICES)
        heard: list[str] = []

        def pipeline(_text, voice):
            heard.append(voice)
            return iter(())

        with mock.patch.object(kokoro_engine, "_pipeline_for", return_value=pipeline), tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(kokoro_engine.SynthesisError):  # no audio from the stand-in pipeline
                kokoro_engine.synthesize("Hello.", "bf_emma", Path(tmp) / "out.wav")
        self.assertEqual(heard, [str(self.dir / "voices/bf_emma.pt")])


if __name__ == "__main__":
```

- [ ] **Step 2: Run them to see them fail**

```bash
(cd adapters/speech/kokoro && uv run --offline python -m unittest 2>&1 | grep -E '^(ERROR|FAIL):|Error:|^Ran|^FAILED')
```

Expected:

```text
ERROR: test_builds_the_model_from_the_local_files (test_server.LocalFilesTest.test_builds_the_model_from_the_local_files)
AttributeError: module 'kokoro_engine' has no attribute 'MODEL_FILE'
ERROR: test_needs_every_file_and_names_the_first_one_missing (test_server.LocalFilesTest.test_needs_every_file_and_names_the_first_one_missing)
ERROR: test_synthesis_speaks_with_the_voice_file (test_server.LocalFilesTest.test_synthesis_speaks_with_the_voice_file)
ERROR: test_turns_the_hub_offline_and_hands_kokoro_the_voice_files (test_server.LocalFilesTest.test_turns_the_hub_offline_and_hands_kokoro_the_voice_files)
ERROR: test_without_a_folder_kokoro_gets_the_voice_name (test_server.LocalFilesTest.test_without_a_folder_kokoro_gets_the_voice_name)
Ran 63 tests in 10.007s
FAILED (errors=5)
```

- [ ] **Step 3: Load from the folder**

In `adapters/speech/kokoro/kokoro_engine.py`, replace:

```python
REPO_ID = "hexgrad/Kokoro-82M"
# Part of every cache key: Kokoro and its phonemizer (misaki) both shape the timings.
```

with:

```python
REPO_ID = "hexgrad/Kokoro-82M"
# The model's file in a --models-dir folder (beside config.json and voices/<name>.pt), as the Hub names it.
MODEL_FILE = "kokoro-v1_0.pth"
# Part of every cache key: Kokoro and its phonemizer (misaki) both shape the timings.
```

In `adapters/speech/kokoro/kokoro_engine.py`, replace:

```python
_device: str | None = None

```

with:

```python
_device: str | None = None
# Where the model, its config and the voices are (use_local_files), or None to fetch them from the Hub.
_models_dir: Path | None = None

```

In `adapters/speech/kokoro/kokoro_engine.py`, replace:

```python

def _fix_espeak_data_path() -> None:
```

with:

```python

def use_local_files(models_dir: Path, voices: list[str]) -> None:
    """Load the model, its config and `voices` from `models_dir` (as the desktop app's setup downloads them), never
    from the Hugging Face Hub: the Hub is switched offline too, so nothing falls back to downloading.

    Raises ValueError naming the first file that's missing. Call before the first synthesis.
    """
    global _models_dir
    for name in ["config.json", MODEL_FILE, *(f"voices/{voice}.pt" for voice in voices)]:
        if not (models_dir / name).is_file():
            raise ValueError(f"{models_dir / name} is missing")
    os.environ["HF_HUB_OFFLINE"] = "1"  # read when huggingface_hub is imported, which happens with Kokoro, later
    _models_dir = models_dir


def _voice_file(voice: str) -> str:
    """What Kokoro loads `voice` from: its file in the models folder, else its name (fetched from the Hub)."""
    return str(_models_dir / "voices" / f"{voice}.pt") if _models_dir else voice


def _fix_espeak_data_path() -> None:
```

In `adapters/speech/kokoro/kokoro_engine.py`, replace:

```python
            _device = pick_device(_device)
            _model = KModel(repo_id=REPO_ID).to(_device).eval()
            log.info("model loaded on %s in %.1fs (imports included)", _device, time.perf_counter() - started)
```

with:

```python
            _device = pick_device(_device)
            if _models_dir:
                _model = KModel(repo_id=REPO_ID, config=str(_models_dir / "config.json"), model=str(_models_dir / MODEL_FILE))
            else:
                _model = KModel(repo_id=REPO_ID)
            _model = _model.to(_device).eval()
            log.info("model loaded on %s in %.1fs (imports included)", _device, time.perf_counter() - started)
```

In `adapters/speech/kokoro/kokoro_engine.py`, replace:

```python
        with sf.SoundFile(wav_path, "w", samplerate=SAMPLE_RATE, channels=1, format="WAV", subtype="PCM_16") as wav:
            for result in pipeline(text, voice=voice):
                if result.audio is None:
```

with:

```python
        with sf.SoundFile(wav_path, "w", samplerate=SAMPLE_RATE, channels=1, format="WAV", subtype="PCM_16") as wav:
            for result in pipeline(text, voice=_voice_file(voice)):
                if result.audio is None:
```

In `adapters/speech/kokoro/server.py`, replace:

```python
                     [--allow-origin ORIGIN ...] [--exit-with PID]
                     [--keep-warm MINUTES]

```

with:

```python
                     [--allow-origin ORIGIN ...] [--exit-with PID]
                     [--keep-warm MINUTES] [--models-dir PATH]

```

In `adapters/speech/kokoro/server.py`, replace:

```python
                        help="speak a short word after this many idle minutes, so macOS keeps the model in memory")
    args = parser.parse_args()
```

with:

```python
                        help="speak a short word after this many idle minutes, so macOS keeps the model in memory")
    parser.add_argument("--models-dir", type=Path, metavar="PATH",
                        help="load the model, config.json and voices/<name>.pt from this folder; nothing is downloaded")
    args = parser.parse_args()
```

In `adapters/speech/kokoro/server.py`, replace:

```python
    voices = read_voices(HERE / "voices.txt")
    service = SpeechService(cache_dir, voices, kokoro_engine.synthesize, kokoro_engine.ENGINE_VERSION)
```

with:

```python
    voices = read_voices(HERE / "voices.txt")
    if args.models_dir:
        try:
            kokoro_engine.use_local_files(args.models_dir, voices)
        except ValueError as err:
            parser.error(str(err))
    service = SpeechService(cache_dir, voices, kokoro_engine.synthesize, kokoro_engine.ENGINE_VERSION)
```

- [ ] **Step 4: Run the tests**

```bash
(cd adapters/speech/kokoro && uv run --offline python -m unittest 2>&1 | tail -3)
```

Expected:

```text
Ran 63 tests in 9.728s
OK
```

- [ ] **Step 5: Commit**

```bash
git add adapters/speech/kokoro/kokoro_engine.py adapters/speech/kokoro/server.py adapters/speech/kokoro/test_server.py
git commit -m "engine: --models-dir loads the model, config and voices from a folder, with the Hub offline"
```

---

### Task 2: The engine catalog

`adapters/speech/catalog.json` lists the engines the app can install. Kokoro's entry, for `macos-arm64`, installs its environment from its `uv.lock`, downloads its eight files from one pinned Hugging Face revision (the model, `config.json`, and the six voices in `voices.txt`), and runs `server.py --models-dir {files}`. The catalog sits beside the engines' folders, as it will in the app (`Resources/engines/`).

`catalog.rs` reads it and refuses what could hurt: a path that leaves its folder, or a hash that isn't sha256. A test reads the real catalog and checks every voice the engine offers has a file.

**Files:**
- Create: `adapters/speech/catalog.json`, `apps/desktop/src-tauri/src/catalog.rs`
- Modify: `apps/desktop/src-tauri/src/lib.rs`

- [ ] **Step 1: Write the catalog and the failing tests**

Create `adapters/speech/catalog.json`:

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
              "url": "https://huggingface.co/hexgrad/Kokoro-82M/resolve/f3ff3571791e39611d31c381e3a41a3af07b4987/config.json",
              "path": "config.json",
              "size": 2351,
              "sha256": "5abb01e2403b072bf03d04fde160443e209d7a0dad49a423be15196b9b43c17f"
            },
            {
              "url": "https://huggingface.co/hexgrad/Kokoro-82M/resolve/f3ff3571791e39611d31c381e3a41a3af07b4987/kokoro-v1_0.pth",
              "path": "kokoro-v1_0.pth",
              "size": 327212226,
              "sha256": "496dba118d1a58f5f3db2efc88dbdc216e0483fc89fe6e47ee1f2c53f18ad1e4"
            },
            {
              "url": "https://huggingface.co/hexgrad/Kokoro-82M/resolve/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/af_heart.pt",
              "path": "voices/af_heart.pt",
              "size": 523425,
              "sha256": "0ab5709b8ffab19bfd849cd11d98f75b60af7733253ad0d67b12382a102cb4ff"
            },
            {
              "url": "https://huggingface.co/hexgrad/Kokoro-82M/resolve/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/af_bella.pt",
              "path": "voices/af_bella.pt",
              "size": 523425,
              "sha256": "8cb64e02fcc8de0327a8e13817e49c76c945ecf0052ceac97d3081480e8e48d6"
            },
            {
              "url": "https://huggingface.co/hexgrad/Kokoro-82M/resolve/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/af_nicole.pt",
              "path": "voices/af_nicole.pt",
              "size": 523430,
              "sha256": "c5561808bcf5250fe8c5f5de32caf2d94f27e57e95befdb098c5c85991d4c5da"
            },
            {
              "url": "https://huggingface.co/hexgrad/Kokoro-82M/resolve/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/am_michael.pt",
              "path": "voices/am_michael.pt",
              "size": 523435,
              "sha256": "9a443b79a4b22489a5b0ab7c651a0bcd1a30bef675c28333f06971abbd47bd37"
            },
            {
              "url": "https://huggingface.co/hexgrad/Kokoro-82M/resolve/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/bf_emma.pt",
              "path": "voices/bf_emma.pt",
              "size": 523420,
              "sha256": "d0a423deabf4a52b4f49318c51742c54e21bb89bbbe9a12141e7758ddb5da701"
            },
            {
              "url": "https://huggingface.co/hexgrad/Kokoro-82M/resolve/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/bm_george.pt",
              "path": "voices/bm_george.pt",
              "size": 523430,
              "sha256": "f1bc812213dc59774769e5c80004b13eeb79bd78130b11b2d7f934542dab811b"
            }
          ],
          "run": ["server.py", "--models-dir", "{files}"]
        }
      }
    }
  ]
}
```

Create `apps/desktop/src-tauri/src/catalog.rs`:

```rust
//! The engine catalog (adapters/speech/catalog.json, bundled as Resources/engines/catalog.json): the speech engines
//! the app can install and run. For each platform an engine names how its Python environment is installed, the
//! files to download (pinned, with their sizes and sha256), and the arguments that run it.

#[cfg(test)]
mod tests {
    use super::*;

    const CATALOG: &str = include_str!("../../../../adapters/speech/catalog.json");
    const VOICES: &str = include_str!("../../../../adapters/speech/kokoro/voices.txt");

    fn with_file_path(path: &str) -> String {
        format!(
            r#"{{"engines":[{{"id":"x","name":"X","source":"x","platforms":{{"macos-arm64":{{"environment":{{"method":"uv-lock"}},
            "files":[{{"url":"https://example.com/f","path":{path:?},"size":1,"sha256":"{}"}}],"run":["server.py"]}}}}}}]}}"#,
            "a".repeat(64)
        )
    }

    #[test]
    fn reads_the_real_catalog() {
        let catalog = parse(CATALOG).unwrap();
        let kokoro = catalog.default_engine().unwrap();
        assert_eq!((kokoro.id.as_str(), kokoro.source.as_str()), ("kokoro", "kokoro"));
        let mac = kokoro.platform("macos-arm64").unwrap();
        assert_eq!(mac.environment, Environment::UvLock);
        assert_eq!(mac.run, ["server.py", "--models-dir", "{files}"]);
        let paths: Vec<&str> = mac.files.iter().map(|file| file.path.as_str()).collect();
        assert!(paths.contains(&"config.json") && paths.contains(&"kokoro-v1_0.pth"));
        // Every voice the engine offers is downloaded, so none is fetched on first use.
        for voice in VOICES.lines().filter_map(|line| line.split('#').next()).map(str::trim).filter(|v| !v.is_empty()) {
            assert!(paths.contains(&format!("voices/{voice}.pt").as_str()), "{voice} has no file in the catalog");
        }
        // All from one pinned revision of the model's repository.
        let revision = "/resolve/f3ff3571791e39611d31c381e3a41a3af07b4987/";
        assert!(mac.files.iter().all(|file| file.url.contains(revision) && file.url.ends_with(&file.path)));
    }

    #[test]
    fn names_this_platform() {
        #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
        assert_eq!(this_platform(), "macos-arm64");
        assert!(this_platform().contains('-'));
    }

    #[test]
    fn refuses_paths_that_leave_their_folder() {
        for bad in ["../evil", "/etc/passwd", "voices/../../x", "", "./x"] {
            let err = parse(&with_file_path(bad)).unwrap_err();
            assert!(err.contains("leaves its folder"), "{bad}: {err}");
        }
        assert!(parse(&with_file_path("voices/af_heart.pt")).is_ok());
    }

    #[test]
    fn refuses_a_hash_that_is_not_sha256() {
        let short = with_file_path("f").replace(&"a".repeat(64), "abc");
        assert!(parse(&short).unwrap_err().contains("sha256"));
        let upper = with_file_path("f").replace(&"a".repeat(64), &"A".repeat(64));
        assert!(parse(&upper).unwrap_err().contains("sha256"));
    }

    #[test]
    fn refuses_a_malformed_catalog_or_an_unknown_install_method() {
        assert!(parse("{").unwrap_err().contains("malformed"));
        assert!(parse(&with_file_path("f").replace("uv-lock", "pip")).unwrap_err().contains("malformed"));
    }

    #[test]
    fn puts_the_files_folder_into_the_run_arguments() {
        let run = vec!["server.py".to_string(), "--models-dir".to_string(), "{files}".to_string()];
        assert_eq!(run_args(&run, Path::new("/data/engines/kokoro/files")), ["server.py", "--models-dir", "/data/engines/kokoro/files"]);
    }
}
```

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust

mod engine;
```

with:

```rust

mod catalog;
mod engine;
```

- [ ] **Step 2: Run them to see them fail**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E '^error')
```

Expected (the test module compiles against nothing yet):

```text
error[E0425]: cannot find function `parse` in this scope   (×7)
error[E0425]: cannot find function `run_args` in this scope
error[E0425]: cannot find function `this_platform` in this scope   (×2)
error[E0433]: cannot find type `Environment` in this scope
error[E0433]: cannot find type `Path` in this scope
error: could not compile `voisynk-desktop` (lib test) due to 12 previous errors; 1 warning emitted
```

- [ ] **Step 3: Read the catalog**

In `apps/desktop/src-tauri/src/catalog.rs`, replace:

```rust
//! files to download (pinned, with their sizes and sha256), and the arguments that run it.

```

with:

```rust
//! files to download (pinned, with their sizes and sha256), and the arguments that run it.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Component, Path};

use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
pub struct Catalog {
    pub engines: Vec<EngineEntry>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct EngineEntry {
    pub id: String,
    pub name: String,
    /// The engine's folder beside catalog.json: its code, pyproject.toml and uv.lock.
    pub source: String,
    /// Keyed by `this_platform()`'s names, such as "macos-arm64".
    pub platforms: BTreeMap<String, Platform>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Platform {
    pub environment: Environment,
    pub files: Vec<FileEntry>,
    /// The engine's arguments after the Python interpreter; "{files}" stands for its files folder.
    pub run: Vec<String>,
}

/// How an engine's Python environment is installed.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(tag = "method", rename_all = "kebab-case")]
pub enum Environment {
    /// `uv sync --frozen` from the engine's uv.lock, with a Python that uv downloads.
    UvLock,
}

/// A file to download into the engine's files folder, at `path` (relative, inside the folder).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FileEntry {
    pub url: String,
    pub path: String,
    pub size: u64,
    pub sha256: String,
}

impl Catalog {
    /// The engine the app runs: the first one (the model picker, which chooses among them, comes later).
    pub fn default_engine(&self) -> Option<&EngineEntry> {
        self.engines.first()
    }
}

impl EngineEntry {
    pub fn platform(&self, key: &str) -> Option<&Platform> {
        self.platforms.get(key)
    }
}

/// This machine's name in the catalog: the OS and the processor, such as "macos-arm64" or "windows-x64".
pub fn this_platform() -> String {
    let arch = match std::env::consts::ARCH {
        "aarch64" => "arm64",
        "x86_64" => "x64",
        other => other,
    };
    format!("{}-{arch}", std::env::consts::OS)
}

/// Read and check the catalog at `path`.
pub fn load(path: &Path) -> Result<Catalog, String> {
    let text = fs::read_to_string(path).map_err(|err| format!("Couldn't read the engine catalog {}: {err}", path.display()))?;
    parse(&text)
}

/// Parse a catalog, refusing paths that would leave their folder and hashes that aren't sha256.
pub fn parse(text: &str) -> Result<Catalog, String> {
    let catalog: Catalog = serde_json::from_str(text).map_err(|err| format!("The engine catalog is malformed: {err}"))?;
    for engine in &catalog.engines {
        inside(&engine.source)?;
        for file in engine.platforms.values().flat_map(|platform| &platform.files) {
            inside(&file.path)?;
            if file.sha256.len() != 64 || !file.sha256.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
                return Err(format!("The engine catalog's sha256 for {} isn't 64 lowercase hex digits", file.path));
            }
        }
    }
    Ok(catalog)
}

/// `path` names something inside its folder: relative, not empty, and with no "..".
fn inside(path: &str) -> Result<(), String> {
    let ok = !path.is_empty() && Path::new(path).components().all(|part| matches!(part, Component::Normal(_)));
    if ok { Ok(()) } else { Err(format!("The engine catalog's path {path:?} leaves its folder")) }
}

/// The engine's arguments from the catalog's `run`, with "{files}" replaced by `files_dir`.
pub fn run_args(run: &[String], files_dir: &Path) -> Vec<String> {
    let files = files_dir.to_string_lossy();
    run.iter().map(|arg| arg.replace("{files}", &files)).collect()
}

```

- [ ] **Step 4: Run the tests**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep 'test result: ok. [1-9]')
```

Expected (and "never used" warnings for the new module, until Task 6):

```text
test result: ok. 38 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
```

- [ ] **Step 5: Commit**

```bash
git add adapters/speech/catalog.json apps/desktop/src-tauri/src/catalog.rs apps/desktop/src-tauri/src/lib.rs
git commit -m "desktop: the engine catalog, with Kokoro's pinned files for macos-arm64"
```

---

### Task 3: Where everything is

`paths.rs` answers every "where is it" question in one place. Under `tauri dev`, the catalog and engines come from the repository's `adapters/speech`, the helper from its `swift build` (release first) and uv from the PATH; the data folder is `Application Support/Voisynk Dev`. In Voisynk.app, the helper and uv sit beside the app's executable (`Contents/MacOS`), the engines in `Contents/Resources/engines`, and the data folder is `Application Support/Voisynk`. A missing helper or uv carries the message to show.

**Files:**
- Create: `apps/desktop/src-tauri/src/paths.rs`
- Modify: `apps/desktop/src-tauri/src/lib.rs`

- [ ] **Step 1: Write the failing tests**

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust
mod helper;
mod placement;
```

with:

```rust
mod helper;
mod paths;
mod placement;
```

Create `apps/desktop/src-tauri/src/paths.rs`:

```rust
//! Where things are: the engine catalog and the engines' code, the macOS helper, uv, and the data folder.
//! Run from the repository (`tauri dev`), they come from the repository and the data folder is "Voisynk Dev", so a
//! development copy and an installed Voisynk never share an engine. Packaged, they come from inside Voisynk.app.

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// A fresh temporary folder for one test.
    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("voisynk-paths-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn touch(path: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "").unwrap();
    }

    #[test]
    fn finds_everything_in_the_repository_when_developing() {
        let (repo, home) = (scratch("repo"), scratch("dev-home"));
        let paths = Paths::development(&repo, &home, None);
        assert_eq!(paths.engines, repo.join("adapters/speech"));
        assert_eq!(paths.catalog(), repo.join("adapters/speech/catalog.json"));
        assert_eq!(paths.data, home.join("Library/Application Support/Voisynk Dev"));
        assert_eq!(paths.uv_cache, home.join("Library/Caches/Voisynk/uv"));
        assert!(paths.helper.unwrap_err().contains("swift build"));

        touch(&repo.join("adapters/macos/.build/debug/voisynk-mac"));
        assert_eq!(Paths::development(&repo, &home, None).helper.unwrap(), repo.join("adapters/macos/.build/debug/voisynk-mac"));
        touch(&repo.join("adapters/macos/.build/release/voisynk-mac"));
        assert_eq!(Paths::development(&repo, &home, None).helper.unwrap(), repo.join("adapters/macos/.build/release/voisynk-mac"));
        fs::remove_dir_all(repo).unwrap();
        fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn finds_uv_on_the_path_first_then_where_its_installers_put_it() {
        let (home, bin) = (scratch("uv-home"), scratch("uv-bin"));
        touch(&home.join(".local/bin/uv"));
        assert_eq!(find_uv(&home, None), Some(home.join(".local/bin/uv")));
        touch(&bin.join("uv"));
        assert_eq!(find_uv(&home, Some(bin.as_os_str())), Some(bin.join("uv")));
        fs::remove_dir_all(home).unwrap();
        fs::remove_dir_all(bin).unwrap();
    }

    #[test]
    fn finds_everything_inside_the_app_when_packaged() {
        let (app, home) = (scratch("app"), scratch("app-home"));
        let (executables, resources) = (app.join("Contents/MacOS"), app.join("Contents/Resources"));
        let missing = Paths::packaged(&executables, &resources, &home);
        assert_eq!(missing.helper.unwrap_err(), "Voisynk.app is missing voisynk-mac. Install Voisynk again.");
        assert_eq!(missing.uv.unwrap_err(), "Voisynk.app is missing uv. Install Voisynk again.");

        touch(&executables.join("voisynk-mac"));
        touch(&executables.join("uv"));
        let paths = Paths::packaged(&executables, &resources, &home);
        assert_eq!(paths.helper.as_ref().unwrap(), &executables.join("voisynk-mac"));
        assert_eq!(paths.uv.as_ref().unwrap(), &executables.join("uv"));
        assert_eq!(paths.catalog(), resources.join("engines/catalog.json"));
        assert_eq!(paths.data, home.join("Library/Application Support/Voisynk"));
        fs::remove_dir_all(app).unwrap();
        fs::remove_dir_all(home).unwrap();
    }
}
```

- [ ] **Step 2: Run them to see them fail**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E '^error')
```

Expected:

```text
error[E0425]: cannot find function `find_uv` in this scope   (×2)
error[E0425]: cannot find type `PathBuf` in this scope
error[E0425]: cannot find type `Path` in this scope
error[E0433]: cannot find type `Paths` in this scope   (×5)
error: could not compile `voisynk-desktop` (lib test) due to 9 previous errors; 1 warning emitted
```

- [ ] **Step 3: Find everything**

In `apps/desktop/src-tauri/src/paths.rs`, replace:

```rust
//! development copy and an installed Voisynk never share an engine. Packaged, they come from inside Voisynk.app.

```

with:

```rust
//! development copy and an installed Voisynk never share an engine. Packaged, they come from inside Voisynk.app.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

#[derive(Clone, Debug)]
pub struct Paths {
    /// catalog.json and the engines' folders: adapters/speech, or Voisynk.app's Resources/engines.
    pub engines: PathBuf,
    /// The macOS helper (voisynk-mac), or why it's missing.
    pub helper: Result<PathBuf, String>,
    /// uv, which installs the engines' environments, or why it's missing.
    pub uv: Result<PathBuf, String>,
    /// Application Support/Voisynk (or "Voisynk Dev"): uv's Python and the installed engines.
    pub data: PathBuf,
    /// Caches/Voisynk/uv: uv's download cache, safe to delete.
    pub uv_cache: PathBuf,
}

impl Paths {
    /// Running from the repository at `repo`: the helper from its `swift build` (release first), uv from `path_var`
    /// (the PATH) or where uv's installers put it.
    pub fn development(repo: &Path, home: &Path, path_var: Option<&OsStr>) -> Paths {
        let helper = ["release", "debug"]
            .iter()
            .map(|config| repo.join("adapters/macos/.build").join(config).join("voisynk-mac"))
            .find(|path| path.is_file())
            .ok_or_else(|| "The macOS helper isn't built. Run: cd adapters/macos && swift build".to_string());
        let uv = find_uv(home, path_var)
            .ok_or_else(|| "Install uv to set up the speech engine: https://docs.astral.sh/uv/".to_string());
        Paths { engines: repo.join("adapters/speech"), helper, uv, data: data_dir(home, true), uv_cache: uv_cache(home) }
    }

    /// Running from Voisynk.app: the helper and uv beside the app's executable (Contents/MacOS), the engines in
    /// `resources` (Contents/Resources).
    pub fn packaged(executables: &Path, resources: &Path, home: &Path) -> Paths {
        let bundled = |name: &str| {
            let path = executables.join(name);
            if path.is_file() { Ok(path) } else { Err(format!("Voisynk.app is missing {name}. Install Voisynk again.")) }
        };
        Paths {
            engines: resources.join("engines"),
            helper: bundled("voisynk-mac"),
            uv: bundled("uv"),
            data: data_dir(home, false),
            uv_cache: uv_cache(home),
        }
    }

    pub fn catalog(&self) -> PathBuf {
        self.engines.join("catalog.json")
    }
}

/// The data folder: ~/Library/Application Support/Voisynk, or "Voisynk Dev" when running from the repository.
pub fn data_dir(home: &Path, development: bool) -> PathBuf {
    home.join("Library/Application Support").join(if development { "Voisynk Dev" } else { "Voisynk" })
}

fn uv_cache(home: &Path) -> PathBuf {
    home.join("Library/Caches/Voisynk/uv")
}

/// uv on the PATH, or in the places its installers use (an app started from Finder gets a short PATH).
fn find_uv(home: &Path, path_var: Option<&OsStr>) -> Option<PathBuf> {
    let mut places: Vec<PathBuf> = path_var.map(|p| std::env::split_paths(p).collect()).unwrap_or_default();
    places.extend([home.join(".local/bin"), home.join(".cargo/bin"), "/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    places.into_iter().map(|dir| dir.join("uv")).find(|path| path.is_file())
}

```

- [ ] **Step 4: Run the tests**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep 'test result: ok. [1-9]')
```

Expected:

```text
test result: ok. 41 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
```

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/paths.rs apps/desktop/src-tauri/src/lib.rs
git commit -m "desktop: one place for where the engines, helper, uv and data folder are"
```

---

### Task 4: Resumable, checked downloads

`download.rs` downloads one catalog file with the system curl (`/usr/bin/curl`: resumes with `--continue-at -`, follows Hugging Face's redirects, retries passing trouble). The download goes to `<file>.part`; it takes the file's name only once its sha256 matches. A `.part` file left by a failure or a quit is continued; one that's complete is checked without asking the server; one that's too big is thrown away. When the server ignores the Range request (curl's exit 33), it starts over once. Progress is the `.part` file's size, read every 200 ms, and a cancel is noticed as often. curl's exit codes become messages a person can act on.

The tests run a small HTTP server in a thread that can honour Range, ignore it, cut the connection, trickle, or answer 404.

**Files:**
- Create: `apps/desktop/src-tauri/src/download.rs`
- Modify: `apps/desktop/src-tauri/Cargo.toml`, `apps/desktop/src-tauri/src/lib.rs`

- [ ] **Step 1: Add `sha2` and write the failing tests**

In `apps/desktop/src-tauri/Cargo.toml`, replace:

```toml
serde_json = "1"

```

with:

```toml
serde_json = "1"
sha2 = "0.10"

```

Create `apps/desktop/src-tauri/src/download.rs`:

```rust
//! Downloads an engine's files with the system curl. A download goes to `<file>.part` and continues where it stopped
//! (an HTTP Range request) after a failure or a quit; it takes the file's name only once its sha256 matches the
//! catalog's. Progress is the `.part` file's size, read while curl runs.

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    /// How the test server answers.
    #[derive(Clone, Copy)]
    enum Mode {
        /// 206 for "Range: bytes=N-", else 200.
        Ranges,
        /// Always the whole body with 200.
        IgnoresRanges,
        /// Promises the whole body, sends this many bytes, and hangs up.
        CutAfter(usize),
        /// 1 KB every 50 ms.
        Slow,
        NotFound,
    }

    /// A one-file HTTP server on 127.0.0.1; `ranges` records each request's Range header ("" for none).
    struct Server {
        url: String,
        ranges: Arc<Mutex<Vec<String>>>,
    }

    fn serve(body: Vec<u8>, mode: Mode) -> Server {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/voices/af_heart.pt", listener.local_addr().unwrap());
        let ranges = Arc::new(Mutex::new(Vec::new()));
        let seen = ranges.clone();
        thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let mut range = String::new();
                for line in BufReader::new(stream.try_clone().unwrap()).lines().map_while(Result::ok) {
                    if line.is_empty() {
                        break;
                    }
                    if let Some(value) = line.strip_prefix("Range: bytes=") {
                        range = value.to_string();
                    }
                }
                seen.lock().unwrap().push(range.clone());
                let from = range.trim_end_matches('-').parse::<usize>().ok().filter(|_| matches!(mode, Mode::Ranges));
                let _ = match (mode, from) {
                    (Mode::NotFound, _) => stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"),
                    (_, Some(from)) => {
                        let head = format!(
                            "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {from}-{}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            body.len() - 1,
                            body.len(),
                            body.len() - from
                        );
                        stream.write_all(head.as_bytes()).and_then(|_| stream.write_all(&body[from..]))
                    }
                    (_, None) => {
                        let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                        let sent = match mode {
                            Mode::CutAfter(n) => &body[..n],
                            _ => &body[..],
                        };
                        stream.write_all(head.as_bytes()).and_then(|_| match mode {
                            Mode::Slow => sent.chunks(1024).try_for_each(|chunk| {
                                thread::sleep(Duration::from_millis(50));
                                stream.write_all(chunk)
                            }),
                            _ => stream.write_all(sent),
                        })
                    }
                };
            }
        });
        Server { url, ranges }
    }

    fn body() -> Vec<u8> {
        (0..64 * 1024).map(|n| (n % 251) as u8).collect()
    }

    fn entry(url: &str, body: &[u8]) -> FileEntry {
        FileEntry { url: url.into(), path: "voices/af_heart.pt".into(), size: body.len() as u64, sha256: hex(&Sha256::digest(body)) }
    }

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("voisynk-download-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn never() -> bool {
        false
    }

    #[test]
    fn downloads_a_file_and_checks_it() {
        let (body, dir) = (body(), scratch("whole"));
        let server = serve(body.clone(), Mode::Ranges);
        let dest = dir.join("voices/af_heart.pt");
        let mut seen = Vec::new();
        fetch(&entry(&server.url, &body), &dest, &mut |bytes| seen.push(bytes), &never).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), body);
        assert!(!part_path(&dest).exists());
        assert_eq!(seen.last(), Some(&(body.len() as u64)));
        assert!(is_present(&dest, &entry(&server.url, &body).sha256));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn continues_a_download_that_stopped() {
        let (body, dir) = (body(), scratch("resume"));
        let dest = dir.join("voices/af_heart.pt");
        let cut = serve(body.clone(), Mode::CutAfter(10_000));
        let stopped = fetch(&entry(&cut.url, &body), &dest, &mut |_| {}, &never).unwrap_err();
        assert_eq!(stopped, Stop::Failed("The download of voices/af_heart.pt stopped before the end: check your internet connection.".into()));
        assert_eq!(fs::metadata(part_path(&dest)).unwrap().len(), 10_000);

        let server = serve(body.clone(), Mode::Ranges);
        fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &never).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), body);
        assert_eq!(*server.ranges.lock().unwrap(), ["10000-"]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn starts_over_when_the_server_cannot_continue() {
        let (body, dir) = (body(), scratch("no-resume"));
        let dest = dir.join("voices/af_heart.pt");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        fs::write(part_path(&dest), &body[..10_000]).unwrap();
        let server = serve(body.clone(), Mode::IgnoresRanges);
        fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &never).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), body);
        assert_eq!(*server.ranges.lock().unwrap(), ["10000-", ""]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn finishes_a_complete_part_file_without_asking_again() {
        let (body, dir) = (body(), scratch("complete"));
        let dest = dir.join("voices/af_heart.pt");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        fs::write(part_path(&dest), &body).unwrap();
        let server = serve(body.clone(), Mode::Ranges);
        fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &never).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), body);
        assert!(server.ranges.lock().unwrap().is_empty());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn throws_away_a_damaged_download() {
        let (body, dir) = (body(), scratch("damaged"));
        let dest = dir.join("voices/af_heart.pt");
        let server = serve(body.clone(), Mode::Ranges);
        let mut wrong = entry(&server.url, &body);
        wrong.sha256 = "0".repeat(64);
        let err = fetch(&wrong, &dest, &mut |_| {}, &never).unwrap_err();
        assert_eq!(err, Stop::Failed("The download of voices/af_heart.pt was damaged (its checksum didn't match). Try again.".into()));
        assert!(!dest.exists() && !part_path(&dest).exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn says_what_the_server_answered() {
        let dir = scratch("missing");
        let server = serve(Vec::new(), Mode::NotFound);
        let err = fetch(&entry(&server.url, b"x"), &dir.join("voices/af_heart.pt"), &mut |_| {}, &never).unwrap_err();
        assert_eq!(err, Stop::Failed("127.0.0.1 answered 404 for voices/af_heart.pt.".into()));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn says_when_the_host_cannot_be_reached() {
        let dir = scratch("unreachable");
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port(); // closed again at once
        let file = entry(&format!("http://127.0.0.1:{port}/config.json"), b"x");
        let err = fetch(&file, &dir.join("config.json"), &mut |_| {}, &never).unwrap_err();
        assert_eq!(err, Stop::Failed("Couldn't reach 127.0.0.1: check your internet connection.".into()));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn stops_when_cancelled_and_keeps_what_it_has() {
        let (body, dir) = (body(), scratch("cancel"));
        let dest = dir.join("voices/af_heart.pt");
        let server = serve(body.clone(), Mode::Slow);
        let started = std::time::Instant::now();
        let cancel = || started.elapsed() > Duration::from_millis(600);
        assert_eq!(fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &cancel), Err(Stop::Cancelled));
        let kept = fs::metadata(part_path(&dest)).map(|meta| meta.len()).unwrap_or(0);
        assert!(kept > 0 && kept < body.len() as u64, "kept {kept}");
        assert!(!dest.exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn names_the_host_in_messages() {
        assert_eq!(host("https://huggingface.co/hexgrad/Kokoro-82M/resolve/x/config.json"), "huggingface.co");
        assert_eq!(host("http://127.0.0.1:8080/f"), "127.0.0.1");
    }
}
```

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust
mod catalog;
mod engine;
```

with:

```rust
mod catalog;
mod download;
mod engine;
```

(`sha2` 0.10 is already in `Cargo.lock` as a dependency of a dependency, so no download is needed; `Cargo.lock` updates itself on the next build.)

- [ ] **Step 2: Run them to see them fail**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E '^error')
```

Expected:

```text
error[E0422]: cannot find struct, variant or union type `FileEntry` in this scope
error[E0425]: cannot find function `fetch` in this scope   (×9)
error[E0425]: cannot find function `hex` in this scope
error[E0425]: cannot find function `host` in this scope   (×2)
error[E0425]: cannot find function `is_present` in this scope
error[E0425]: cannot find function `part_path` in this scope   (×6)
error[E0425]: cannot find type `FileEntry` in this scope
error[E0425]: cannot find type `PathBuf` in this scope
error[E0433]: cannot find module or crate `fs` in this scope   (×20)
error[E0433]: cannot find module or crate `thread` in this scope   (×2)
error[E0433]: cannot find type `Duration` in this scope   (×2)
error[E0433]: cannot find type `Sha256` in this scope
error[E0433]: cannot find type `Stop` in this scope   (×5)
error: could not compile `voisynk-desktop` (lib test) due to 52 previous errors; 1 warning emitted
```

- [ ] **Step 3: Download with curl**

In `apps/desktop/src-tauri/src/download.rs`, replace:

```rust
//! catalog's. Progress is the `.part` file's size, read while curl runs.

```

with:

```rust
//! catalog's. Progress is the `.part` file's size, read while curl runs.

use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::Duration;

use sha2::{Digest, Sha256};

use crate::catalog::FileEntry;

#[cfg(target_os = "macos")]
const CURL: &str = "/usr/bin/curl";
#[cfg(not(target_os = "macos"))]
const CURL: &str = "curl";

/// How often progress is reported and a cancel is noticed.
const POLL: Duration = Duration::from_millis(200);

/// Why a download didn't finish.
#[derive(Debug, PartialEq)]
pub enum Stop {
    Cancelled,
    /// A message for the user.
    Failed(String),
}

/// Whether `path` holds the file whose sha256 is `sha256`.
pub fn is_present(path: &Path, sha256: &str) -> bool {
    sha256_file(path).is_ok_and(|hash| hash == sha256)
}

/// The sha256 of the file at `path`, in lowercase hex.
pub fn sha256_file(path: &Path) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0; 1 << 16];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hex(&hasher.finalize()))
}

/// Lowercase hex of `bytes`.
pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Download `file` to `dest`, calling `on_progress` with the bytes of it on disk so far. `cancelled` is asked every
/// 200 ms; a cancelled download keeps its `.part` file for next time.
pub fn fetch(file: &FileEntry, dest: &Path, on_progress: &mut dyn FnMut(u64), cancelled: &dyn Fn() -> bool) -> Result<(), Stop> {
    let part = part_path(dest);
    let couldnt_save = |err: io::Error| Stop::Failed(format!("Couldn't save {}: {err}", file.path));
    if let Some(dir) = dest.parent() {
        fs::create_dir_all(dir).map_err(couldnt_save)?;
    }
    let have = fs::metadata(&part).map(|meta| meta.len()).unwrap_or(0);
    if have > file.size {
        fs::remove_file(&part).map_err(couldnt_save)?; // not this file: start over
    }
    if have < file.size {
        match curl(file, &part, have > 0, on_progress, cancelled) {
            // The server can't continue a download (it ignored the Range request): start over, once.
            Err(Curl::NoResume) => {
                fs::remove_file(&part).map_err(couldnt_save)?;
                curl(file, &part, false, on_progress, cancelled).map_err(|err| err.stop(file))?;
            }
            other => other.map_err(|err| err.stop(file))?,
        }
    }
    on_progress(fs::metadata(&part).map(|meta| meta.len()).unwrap_or(0));
    if !is_present(&part, &file.sha256) {
        let _ = fs::remove_file(&part);
        return Err(Stop::Failed(format!("The download of {} was damaged (its checksum didn't match). Try again.", file.path)));
    }
    fs::rename(&part, dest).map_err(couldnt_save)
}

/// `<dest>.part`.
fn part_path(dest: &Path) -> PathBuf {
    let mut name = dest.as_os_str().to_owned();
    name.push(".part");
    PathBuf::from(name)
}

/// How a curl run ended, short of success.
enum Curl {
    Cancelled,
    /// Asked to continue, the server sent the whole file again (curl's exit 33).
    NoResume,
    /// curl's exit code, the HTTP status it saw (0 if none), and the last line it printed.
    Exit { code: i32, status: u16, message: String },
    Io(io::Error),
}

impl Curl {
    fn stop(self, file: &FileEntry) -> Stop {
        let host = host(&file.url);
        let message = match self {
            Curl::Cancelled => return Stop::Cancelled,
            Curl::NoResume => format!("{host} couldn't continue the download of {}. Try again.", file.path),
            Curl::Io(err) => format!("Couldn't download {}: {err}", file.path),
            Curl::Exit { code: 22, status, .. } => format!("{host} answered {status} for {}.", file.path),
            Curl::Exit { code: 6, .. } => format!("Couldn't find {host}: check your internet connection."),
            Curl::Exit { code: 7 | 28 | 35 | 52 | 55 | 56, .. } => format!("Couldn't reach {host}: check your internet connection."),
            Curl::Exit { code: 18, .. } => format!("The download of {} stopped before the end: check your internet connection.", file.path),
            Curl::Exit { code, message, .. } => format!("Couldn't download {} (curl exit {code}: {message}).", file.path),
        };
        Stop::Failed(message)
    }
}

/// The host in `url`, for messages.
fn host(url: &str) -> &str {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    rest.split(['/', ':']).next().unwrap_or(rest)
}

/// Run curl for `file` into `part`, continuing it if `resume`.
fn curl(file: &FileEntry, part: &Path, resume: bool, on_progress: &mut dyn FnMut(u64), cancelled: &dyn Fn() -> bool) -> Result<(), Curl> {
    if cancelled() {
        return Err(Curl::Cancelled);
    }
    let mut command = Command::new(CURL);
    command
        .args(["--location", "--fail", "--silent", "--show-error", "--connect-timeout", "20"])
        // Give up on a stalled connection (under 1 KB/s for a minute), and retry what curl counts as passing trouble.
        .args(["--speed-limit", "1024", "--speed-time", "60", "--retry", "3", "--retry-delay", "2"])
        .args(["--write-out", "%{http_code}", "--output"])
        .arg(part);
    if resume {
        command.args(["--continue-at", "-"]);
    }
    let mut child = command.arg(&file.url).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(Curl::Io)?;
    let (stdout, stderr) = (collect(child.stdout.take()), collect(child.stderr.take()));
    let status = loop {
        if let Some(status) = child.try_wait().map_err(Curl::Io)? {
            break status;
        }
        on_progress(fs::metadata(part).map(|meta| meta.len()).unwrap_or(0));
        if cancelled() {
            let _ = child.kill();
            let _ = child.wait();
            return Err(Curl::Cancelled);
        }
        thread::sleep(POLL);
    };
    let (stdout, stderr) = (stdout.join().unwrap_or_default(), stderr.join().unwrap_or_default());
    match status.code() {
        Some(0) => Ok(()),
        Some(33) => Err(Curl::NoResume),
        code => Err(Curl::Exit {
            code: code.unwrap_or(-1),
            status: stdout.trim().parse().unwrap_or(0),
            message: stderr.lines().last().unwrap_or("").trim().to_string(),
        }),
    }
}

/// Read all of a child's output on a thread of its own, so a full pipe never blocks it.
fn collect(pipe: Option<impl Read + Send + 'static>) -> thread::JoinHandle<String> {
    thread::spawn(move || {
        let mut text = String::new();
        if let Some(mut pipe) = pipe {
            let _ = pipe.read_to_string(&mut text);
        }
        text
    })
}

```

- [ ] **Step 4: Run the tests**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep 'test result: ok. [1-9]')
```

Expected (the download tests take about a second):

```text
test result: ok. 50 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.62s
```

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/Cargo.toml apps/desktop/src-tauri/Cargo.lock apps/desktop/src-tauri/src/download.rs apps/desktop/src-tauri/src/lib.rs
git commit -m "desktop: resumable, sha256-checked downloads with curl"
```

---

### Task 5: Setting an engine up

`setup.rs` installs one engine into the data folder's `engines/<id>`:
1. It takes `setup.lock` (a second copy of the app waits), then decides from `installed.json` what's needed: nothing; the files only (the file list changed); or the environment too (the `uv.lock` changed, or there was no install).
2. The environment: `uv sync --frozen --no-dev --compile-bytecode --python-preference only-managed`, run in the engine's own folder with `UV_PROJECT_ENVIRONMENT`, `UV_PYTHON_INSTALL_DIR` and `UV_CACHE_DIR` pointing into the data and cache folders. uv brings its own Python, never Homebrew's or the system's, and doesn't write to the engine's folder (inside the app, that's the signed bundle). The bytecode is compiled here so the engine never writes any later.
3. The files: each one missing or damaged is downloaded, with progress summed across them.
4. `installed.json` last, so an interrupted setup simply runs again.

What setup needs from the app sits behind a small `Host` trait (run uv, report progress, say whether it's cancelled, log a line), so the tests use a fake host and `file://` URLs, which curl downloads like any other.

**Files:**
- Create: `apps/desktop/src-tauri/src/setup.rs`
- Modify: `apps/desktop/src-tauri/src/lib.rs`

- [ ] **Step 1: Write the failing tests**

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust
mod settings;

```

with:

```rust
mod settings;
mod setup;

```

Create `apps/desktop/src-tauri/src/setup.rs`:

```rust
//! Installing an engine into the data folder (engines/<id>): its Python environment (`uv sync` from the engine's
//! uv.lock, with a Python that uv downloads) and its files (the catalog's, each checked against its sha256).
//! installed.json records what an install was made from, so an update that changes either sets the engine up again.
//! It's written last, so an interrupted setup simply runs again; setup.lock keeps two copies of the app from setting
//! up at once.

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::FileEntry;
    use std::cell::RefCell;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("voisynk-setup-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// An install in `dir`: the engine's code in source/ (with a uv.lock), two files to fetch from served/ (file://).
    fn install(dir: &Path) -> Install {
        fs::create_dir_all(dir.join("source")).unwrap();
        fs::write(dir.join("source/uv.lock"), "version = 1\n").unwrap();
        fs::create_dir_all(dir.join("served/voices")).unwrap();
        let file = |path: &str, body: &[u8]| {
            fs::write(dir.join("served").join(path), body).unwrap();
            FileEntry {
                url: format!("file://{}", dir.join("served").join(path).display()),
                path: path.into(),
                size: body.len() as u64,
                sha256: hex(&Sha256::digest(body)),
            }
        };
        let files = vec![file("config.json", b"{}"), file("voices/af_heart.pt", &[7; 5000])];
        Install {
            name: "Kokoro".into(),
            platform: Platform { environment: Environment::UvLock, files, run: vec!["server.py".into()] },
            source: dir.join("source"),
            home: dir.join("data/engines/kokoro"),
            python: dir.join("data/python"),
            uv: Ok(PathBuf::from("/bin/uv")),
            uv_cache: dir.join("cache/uv"),
        }
    }

    /// A Host that records what setup asks of it; `run` doesn't run anything, it answers `uv_succeeds`.
    #[derive(Default)]
    struct Fake {
        uv_succeeds: bool,
        cancel: bool,
        runs: RefCell<Vec<String>>,
        progress: RefCell<Vec<(Step, u64, u64)>>,
        notes: RefCell<Vec<String>>,
    }

    impl Host for Fake {
        fn run(&self, command: Command) -> Result<bool, Stop> {
            let args: Vec<String> = command.get_args().map(|arg| arg.to_string_lossy().into_owned()).collect();
            self.runs.borrow_mut().push(args.join(" "));
            Ok(self.uv_succeeds)
        }
        fn progress(&self, step: Step, done: u64, total: u64) {
            self.progress.borrow_mut().push((step, done, total));
        }
        fn cancelled(&self) -> bool {
            self.cancel
        }
        fn note(&self, line: &str) {
            self.notes.borrow_mut().push(line.into());
        }
    }

    fn uv_works() -> Fake {
        Fake { uv_succeeds: true, ..Fake::default() }
    }

    #[test]
    fn knows_what_an_install_needs() {
        let wanted = Record { lock: "l".into(), files: "f".into() };
        assert_eq!(needs(None, &wanted), Needs::Setup { environment: true });
        assert_eq!(needs(Some(&wanted), &wanted), Needs::Nothing);
        let new_lock = Record { lock: "old".into(), files: "f".into() };
        assert_eq!(needs(Some(&new_lock), &wanted), Needs::Setup { environment: true });
        let new_files = Record { lock: "l".into(), files: "old".into() };
        assert_eq!(needs(Some(&new_files), &wanted), Needs::Setup { environment: false });
    }

    #[test]
    fn records_the_lock_and_the_file_list() {
        let dir = scratch("record");
        let mut install = install(&dir);
        let first = install.wanted().unwrap();
        assert_eq!(first.lock, hex(&Sha256::digest(b"version = 1\n")));
        fs::write(dir.join("source/uv.lock"), "version = 2\n").unwrap();
        assert_ne!(install.wanted().unwrap().lock, first.lock);
        install.platform.files.pop();
        assert_ne!(install.wanted().unwrap().files, first.files);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn syncs_the_lock_into_the_data_folder_with_uvs_own_python() {
        let dir = scratch("uv");
        let install = install(&dir);
        let command = uv_sync(&install, Path::new("/bin/uv"));
        assert_eq!(command.get_program(), "/bin/uv");
        let args: Vec<_> = command.get_args().collect();
        let expected = ["sync", "--frozen", "--no-dev", "--compile-bytecode", "--python-preference", "only-managed", "--no-progress", "--color", "never"];
        assert_eq!(args, expected);
        assert_eq!(command.get_current_dir(), Some(dir.join("source").as_path()));
        let envs: Vec<_> = command.get_envs().map(|(key, value)| (key.to_owned(), value.map(|v| v.to_owned()))).collect();
        for (key, value) in [("UV_PROJECT_ENVIRONMENT", install.env()), ("UV_PYTHON_INSTALL_DIR", install.python.clone()), ("UV_CACHE_DIR", install.uv_cache.clone())] {
            assert!(envs.contains(&(key.into(), Some(value.into_os_string()))), "{key}");
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn sets_up_an_engine_once() {
        let dir = scratch("once");
        let install = install(&dir);
        assert!(!install.ever_installed());
        let host = uv_works();
        set_up(&install, &host).unwrap();
        assert_eq!(host.runs.borrow().len(), 1);
        assert_eq!(fs::read(install.files().join("voices/af_heart.pt")).unwrap(), [7; 5000]);
        assert_eq!(install.recorded(), Some(install.wanted().unwrap()));
        assert!(install.ever_installed());
        let progress = host.progress.borrow();
        assert_eq!(progress.first(), Some(&(Step::Environment, 0, 0)));
        assert_eq!(progress.last(), Some(&(Step::Files, 5002, 5002)));
        assert!(progress.iter().all(|&(_, done, total)| done <= total));
        assert_eq!(*host.notes.borrow(), ["── Setting up Kokoro ──", "── Kokoro is set up ──"]);

        let again = uv_works();
        set_up(&install, &again).unwrap();
        assert!(again.runs.borrow().is_empty() && again.progress.borrow().is_empty());
        assert_eq!(install.needs().unwrap(), Needs::Nothing);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_new_lock_installs_the_environment_again_but_not_the_files() {
        let dir = scratch("update");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        fs::write(dir.join("source/uv.lock"), "version = 2\n").unwrap();
        fs::remove_dir_all(dir.join("served")).unwrap(); // a download would now fail
        let host = uv_works();
        set_up(&install, &host).unwrap();
        assert_eq!(host.runs.borrow().len(), 1);
        assert_eq!(*host.progress.borrow(), [(Step::Environment, 0, 0)]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn replaces_a_damaged_file() {
        let dir = scratch("damaged");
        let mut install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        fs::write(install.files().join("config.json"), "{broken").unwrap();
        fs::remove_file(dir.join("served/voices/af_heart.pt")).unwrap(); // only config.json may be fetched
        install.platform.run.push("--changed".into()); // not part of the record: still nothing to do
        assert_eq!(install.needs().unwrap(), Needs::Nothing);
        fs::remove_file(install.record_path()).unwrap();
        set_up(&install, &uv_works()).unwrap();
        assert_eq!(fs::read_to_string(install.files().join("config.json")).unwrap(), "{}");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_failed_or_cancelled_setup_records_nothing() {
        let dir = scratch("failed");
        let install = install(&dir);
        let err = set_up(&install, &Fake::default()).unwrap_err();
        assert_eq!(err, Stop::Failed("Couldn't install the speech engine's packages. The log has uv's messages.".into()));
        assert!(!install.ever_installed());

        let cancelled = Fake { uv_succeeds: true, cancel: true, ..Fake::default() };
        assert_eq!(set_up(&install, &cancelled), Err(Stop::Cancelled));
        assert!(!install.ever_installed());

        let mut no_uv = install.clone();
        no_uv.uv = Err("Install uv to set up the speech engine: https://docs.astral.sh/uv/".into());
        assert_eq!(set_up(&no_uv, &uv_works()), Err(Stop::Failed("Install uv to set up the speech engine: https://docs.astral.sh/uv/".into())));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn repair_forgets_the_environment_but_keeps_the_files() {
        let dir = scratch("repair");
        let install = install(&dir);
        set_up(&install, &uv_works()).unwrap();
        fs::create_dir_all(install.env().join("bin")).unwrap();
        install.forget_environment().unwrap();
        assert!(!install.env().exists() && !install.ever_installed());
        assert!(install.files().join("config.json").is_file());
        install.forget_environment().unwrap(); // nothing left to forget: fine
        fs::remove_dir_all(dir).unwrap();
    }
}
```

- [ ] **Step 2: Run them to see them fail**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E '^error')
```

Expected:

```text
error[E0405]: cannot find trait `Host` in this scope
error[E0422]: cannot find struct, variant or union type `Install` in this scope
error[E0422]: cannot find struct, variant or union type `Platform` in this scope
error[E0422]: cannot find struct, variant or union type `Record` in this scope   (×3)
error[E0425]: cannot find function `hex` in this scope   (×2)
error[E0425]: cannot find function `needs` in this scope   (×4)
error[E0425]: cannot find function `set_up` in this scope   (×10)
error[E0425]: cannot find function `uv_sync` in this scope
error[E0425]: cannot find type `Command` in this scope
error[E0425]: cannot find type `Install` in this scope
error[E0425]: cannot find type `PathBuf` in this scope
error[E0425]: cannot find type `Path` in this scope
error[E0425]: cannot find type `Step` in this scope   (×2)
error[E0425]: cannot find type `Stop` in this scope
error[E0433]: cannot find module or crate `fs` in this scope   (×22)
error[E0433]: cannot find type `Environment` in this scope
error[E0433]: cannot find type `Needs` in this scope   (×6)
error[E0433]: cannot find type `PathBuf` in this scope
error[E0433]: cannot find type `Path` in this scope
error[E0433]: cannot find type `Sha256` in this scope   (×2)
error: could not compile `voisynk-desktop` (lib test) due to 69 previous errors; 1 warning emitted
```

- [ ] **Step 3: Set an engine up**

In `apps/desktop/src-tauri/src/setup.rs`, replace:

```rust
//! up at once.

```

with:

```rust
//! up at once.

use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::catalog::{EngineEntry, Environment, Platform};
use crate::download::{self, hex, Stop};
use crate::paths::Paths;

/// One engine's install: where its code is, and where setup puts its environment and files.
#[derive(Clone, Debug)]
pub struct Install {
    pub name: String,
    pub platform: Platform,
    /// The engine's code: pyproject.toml, uv.lock, server.py, …
    pub source: PathBuf,
    /// The data folder's engines/<id>.
    pub home: PathBuf,
    /// uv's Python installs, shared by the engines.
    pub python: PathBuf,
    pub uv: Result<PathBuf, String>,
    pub uv_cache: PathBuf,
}

/// What an install was made from: the sha256 of the engine's uv.lock and of its file list.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Record {
    pub lock: String,
    pub files: String,
}

/// What setup has to do.
#[derive(Debug, PartialEq)]
pub enum Needs {
    Nothing,
    /// Install the files that are missing, and the environment too if `environment`.
    Setup { environment: bool },
}

/// Which step setup is on, for the windows.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Step {
    Environment,
    Files,
}

/// What setup needs from the app.
pub trait Host {
    /// Run `command` to its end with its output in the engine log: Ok(true) if it succeeded. Stopped early (the
    /// app is quitting, or the engine was restarted), it's Err(Stop::Cancelled).
    fn run(&self, command: Command) -> Result<bool, Stop>;
    /// The step under way; for the files, `done` of `total` bytes.
    fn progress(&self, step: Step, done: u64, total: u64);
    fn cancelled(&self) -> bool;
    /// A line for the engine log.
    fn note(&self, line: &str);
}

impl Install {
    pub fn new(paths: &Paths, engine: &EngineEntry, platform: &Platform) -> Install {
        Install {
            name: engine.name.clone(),
            platform: platform.clone(),
            source: paths.engines.join(&engine.source),
            home: paths.data.join("engines").join(&engine.id),
            python: paths.data.join("python"),
            uv: paths.uv.clone(),
            uv_cache: paths.uv_cache.clone(),
        }
    }

    /// The engine's Python environment.
    pub fn env(&self) -> PathBuf {
        self.home.join("env")
    }

    /// The engine's downloaded files.
    pub fn files(&self) -> PathBuf {
        self.home.join("files")
    }

    /// The Python that runs the engine.
    pub fn interpreter(&self) -> PathBuf {
        self.env().join("bin/python")
    }

    fn record_path(&self) -> PathBuf {
        self.home.join("installed.json")
    }

    /// What this app's copy of the engine would record once installed.
    pub fn wanted(&self) -> io::Result<Record> {
        let lock = fs::read(self.source.join("uv.lock"))?;
        let files = serde_json::to_vec(&self.platform.files).map_err(io::Error::other)?;
        Ok(Record { lock: hex(&Sha256::digest(lock)), files: hex(&Sha256::digest(files)) })
    }

    /// What the last finished setup recorded, if any.
    pub fn recorded(&self) -> Option<Record> {
        serde_json::from_slice(&fs::read(self.record_path()).ok()?).ok()
    }

    /// Whether this engine was ever set up here (an update then isn't a first launch).
    pub fn ever_installed(&self) -> bool {
        self.record_path().is_file()
    }

    pub fn needs(&self) -> io::Result<Needs> {
        Ok(needs(self.recorded().as_ref(), &self.wanted()?))
    }

    /// For Repair: forget the environment, so the next setup installs it again (the files are kept: they're checked).
    pub fn forget_environment(&self) -> io::Result<()> {
        for result in [fs::remove_file(self.record_path()), fs::remove_dir_all(self.env())] {
            match result {
                Err(err) if err.kind() != io::ErrorKind::NotFound => return Err(err),
                _ => {}
            }
        }
        Ok(())
    }
}

/// What setup has to do, given what was `recorded` and what's `wanted`.
pub fn needs(recorded: Option<&Record>, wanted: &Record) -> Needs {
    match recorded {
        Some(recorded) if recorded == wanted => Needs::Nothing,
        Some(recorded) if recorded.lock == wanted.lock => Needs::Setup { environment: false },
        _ => Needs::Setup { environment: true },
    }
}

/// `uv sync` of the engine's uv.lock into its environment, with a Python uv downloads into the data folder (never
/// Homebrew's or the system's, which can change under it). The engine's folder isn't written to: inside the app it
/// is part of the signed bundle. The packages are compiled to bytecode here, in setup: else the engine's first start
/// compiles them, and its first model load took over a minute instead of seconds.
pub fn uv_sync(install: &Install, uv: &Path) -> Command {
    let mut command = Command::new(uv);
    command
        .args(["sync", "--frozen", "--no-dev", "--compile-bytecode", "--python-preference", "only-managed"])
        .args(["--no-progress", "--color", "never"])
        .current_dir(&install.source)
        .env("UV_PROJECT_ENVIRONMENT", install.env())
        .env("UV_PYTHON_INSTALL_DIR", &install.python)
        .env("UV_CACHE_DIR", &install.uv_cache);
    command
}

/// Set the engine up: its environment if its uv.lock changed (or it was never installed), then any file that's
/// missing or damaged, then installed.json.
pub fn set_up(install: &Install, host: &dyn Host) -> Result<(), Stop> {
    let failed = |what: &str, err: io::Error| Stop::Failed(format!("Couldn't {what}: {err}"));
    fs::create_dir_all(&install.home).map_err(|err| failed("make the engine's folder", err))?;
    let lock = File::create(install.home.join("setup.lock")).map_err(|err| failed("make the setup lock", err))?;
    if lock.try_lock().is_err() {
        host.note("── Waiting for another copy of Voisynk to finish setting up ──");
        lock.lock().map_err(|err| failed("wait for the setup lock", err))?;
    }
    // Checked under the lock: another copy may have just finished.
    let wanted = install.wanted().map_err(|err| failed("read the engine's uv.lock", err))?;
    let environment = match needs(install.recorded().as_ref(), &wanted) {
        Needs::Nothing => return Ok(()),
        Needs::Setup { environment } => environment,
    };
    host.note(&format!("── Setting up {} ──", install.name));
    if environment {
        match install.platform.environment {
            Environment::UvLock => {
                host.progress(Step::Environment, 0, 0);
                let uv = install.uv.clone().map_err(Stop::Failed)?;
                if !host.run(uv_sync(install, &uv))? {
                    return Err(Stop::Failed("Couldn't install the speech engine's packages. The log has uv's messages.".into()));
                }
            }
        }
    }
    let files = install.files();
    let missing: Vec<_> = install.platform.files.iter().filter(|file| !download::is_present(&files.join(&file.path), &file.sha256)).collect();
    let total: u64 = missing.iter().map(|file| file.size).sum();
    let mut done = 0;
    for file in missing {
        host.progress(Step::Files, done, total);
        download::fetch(file, &files.join(&file.path), &mut |bytes| host.progress(Step::Files, done + bytes, total), &|| host.cancelled())?;
        done += file.size;
    }
    let record = serde_json::to_vec_pretty(&wanted).map_err(|err| failed("record the install", io::Error::other(err)))?;
    let temporary = install.home.join("installed.json.tmp");
    fs::write(&temporary, record).and_then(|_| fs::rename(&temporary, install.record_path())).map_err(|err| failed("record the install", err))?;
    host.note(&format!("── {} is set up ──", install.name));
    Ok(())
}

```

- [ ] **Step 4: Run the tests**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep 'test result: ok. [1-9]')
```

Expected:

```text
test result: ok. 58 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.64s
```

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/setup.rs apps/desktop/src-tauri/src/lib.rs
git commit -m "desktop: setting an engine up (environment, files, installed.json), behind a Host the engine provides"
```

---

### Task 6: The engine is set up, then runs with its own Python

`engine.rs` now holds the engine's `Install` (or why there's none) instead of the repository:
- **Starting:** if `installed.json` doesn't match, it reports `installing` and runs setup on a thread of its own, without the lifecycle lock (setup can take minutes); when setup ends it takes the lock and starts the engine only if nothing was started, stopped or repaired meanwhile. A failed setup reports `installFailed`.
- **uv during setup** runs as the engine's tracked child, in its own process group, so a restart, Repair or quit stops it as it stops the engine. Downloads notice the same thing through `cancelled`.
- **Running:** `env/bin/python` with the catalog's `run` arguments and the app's own, in the engine's folder, with `PYTHONDONTWRITEBYTECODE=1` (in the prototype, Python wrote `__pycache__` into the app's resources and broke its signature) and without `PYTHONHOME` or `PYTHONPATH`. The `uv run --offline` logic and its tests go.
- **Repair:** stop, forget the environment (the files stay), set up again.
- **Progress** reaches the windows at most four times a second (`Throttle`); a new step and the end of one always pass.
- **The menu label** moves here as `menu_label`, with the setup states, and the tray reads the status JSON straight into `EngineStatus`.

`helper.rs` runs the helper `paths.rs` found; `lib.rs` builds the `Paths` and the `Install` (the catalog's first engine, for this platform) and adds the `repair_engine` and `show_log` commands.

**Files:**
- Modify: `apps/desktop/src-tauri/src/engine.rs`, `apps/desktop/src-tauri/src/helper.rs`, `apps/desktop/src-tauri/src/lib.rs`

- [ ] **Step 1: Write the failing tests**

In `apps/desktop/src-tauri/src/engine.rs`, replace:

```rust
    use super::*;

```

with:

```rust
    use super::*;
    use crate::catalog::{Environment, Platform};

    fn install() -> Install {
        Install {
            name: "Kokoro".into(),
            platform: Platform { environment: Environment::UvLock, files: vec![], run: vec!["server.py".into(), "--models-dir".into(), "{files}".into()] },
            source: PathBuf::from("/App/Resources/engines/kokoro"),
            home: PathBuf::from("/Data/engines/kokoro"),
            python: PathBuf::from("/Data/python"),
            uv: Ok(PathBuf::from("/App/MacOS/uv")),
            uv_cache: PathBuf::from("/Caches/uv"),
        }
    }

```

In `apps/desktop/src-tauri/src/engine.rs`, replace:

```rust
    #[test]
    fn starts_offline_once_the_engine_is_installed() {
        assert!(uv_offline(true, false)); // installed: no network needed
        assert!(!uv_offline(false, false)); // a fresh clone's first start downloads the packages
        assert!(!uv_offline(true, true)); // the automatic retry goes online (e.g. uv.lock needs new packages)
        assert!(!uv_offline(false, true));
    }
```

with:

```rust
    #[test]
    fn runs_the_installed_engine_with_its_own_python() {
        let command = engine_command(&install(), "mps", "tauri://localhost", 4242);
        assert_eq!(command.get_program(), "/Data/engines/kokoro/env/bin/python");
        let args: Vec<_> = command.get_args().map(|arg| arg.to_string_lossy().into_owned()).collect();
        assert_eq!(
            args,
            [
                "server.py", "--models-dir", "/Data/engines/kokoro/files", "--port", "0", "--device", "mps",
                "--allow-origin", "tauri://localhost", "--exit-with", "4242", "--keep-warm", "3",
            ]
        );
        assert_eq!(command.get_current_dir(), Some(Path::new("/App/Resources/engines/kokoro")));
        let envs: Vec<_> = command.get_envs().map(|(key, value)| (key.to_owned(), value.map(|v| v.to_owned()))).collect();
        assert_eq!(envs, [("PYTHONDONTWRITEBYTECODE".into(), Some("1".into())), ("PYTHONHOME".into(), None), ("PYTHONPATH".into(), None)]);
    }
```

In `apps/desktop/src-tauri/src/engine.rs`, replace:

```rust
    #[test]
    fn retries_online_only_after_uv_itself_failed() {
        // No address yet: uv (or the install) failed, and the retry goes online to download what's missing.
        assert!(uv_failed(false));
        assert!(!uv_offline(true, uv_failed(false)));
        // The engine had printed its address, so it crashed while running: the retry stays offline.
        assert!(!uv_failed(true));
        assert!(uv_offline(true, uv_failed(true)));
        assert!(!uv_offline(false, uv_failed(true))); // no .venv: online, as for any start
    }
```

with:

```rust
    #[test]
    fn lets_setup_progress_through_four_times_a_second() {
        let mut throttle = Throttle::default();
        let start = Instant::now();
        let at = |ms: u64| start + Duration::from_millis(ms);
        assert!(throttle.admit(Step::Environment, 0, 0, at(0)));
        assert!(throttle.admit(Step::Files, 0, 100, at(10))); // a new step
        assert!(!throttle.admit(Step::Files, 10, 100, at(100)));
        assert!(throttle.admit(Step::Files, 20, 100, at(260)));
        assert!(!throttle.admit(Step::Files, 30, 100, at(300)));
        assert!(throttle.admit(Step::Files, 100, 100, at(310))); // the end of a step
    }
```

In `apps/desktop/src-tauri/src/engine.rs`, replace:

```rust
    #[test]
    fn puts_offline_right_after_run() {
        assert_eq!(uv_run_args(true), ["run", "--offline", "server.py"]);
        assert_eq!(uv_run_args(false), ["run", "server.py"]);
    }

    #[test]
    fn notes_how_the_engine_was_started() {
        assert_eq!(start_note(true), "── Starting the speech engine (offline: uv checks nothing online) ──");
        assert_eq!(start_note(false), "── Starting the speech engine (online: uv may download packages) ──");
    }
```

with:

```rust
    #[test]
    fn labels_the_menu_bar_line() {
        let installing = |step, done, update| EngineStatus::Installing { step, done, total: 200, update };
        assert_eq!(menu_label(&installing(Step::Environment, 0, false)), "Setting up the voice…");
        assert_eq!(menu_label(&installing(Step::Files, 90, false)), "Setting up the voice… 45%");
        assert_eq!(menu_label(&installing(Step::Files, 90, true)), "Updating the voice… 45%");
        assert_eq!(menu_label(&EngineStatus::Installing { step: Step::Files, done: 0, total: 0, update: false }), "Setting up the voice…");
        assert_eq!(menu_label(&EngineStatus::InstallFailed { error: "x".into() }), "Setup failed (see Settings)");
        assert_eq!(menu_label(&EngineStatus::Ready { url: "u".into() }), "Engine: ready");
    }
```

In `apps/desktop/src-tauri/src/engine.rs`, replace:

```rust
        assert_eq!(serde_json::to_value(EngineStatus::Starting).unwrap(), serde_json::json!({ "state": "starting" }));
    }
```

with:

```rust
        assert_eq!(serde_json::to_value(EngineStatus::Starting).unwrap(), serde_json::json!({ "state": "starting" }));
        let installing = EngineStatus::Installing { step: Step::Files, done: 5, total: 9, update: true };
        let json = serde_json::json!({ "state": "installing", "step": "files", "done": 5, "total": 9, "update": true });
        assert_eq!(serde_json::to_value(&installing).unwrap(), json);
        assert_eq!(serde_json::from_value::<EngineStatus>(json).unwrap(), installing);
        let failed = serde_json::to_value(EngineStatus::InstallFailed { error: "e".into() }).unwrap();
        assert_eq!(failed, serde_json::json!({ "state": "installFailed", "error": "e" }));
    }
```

- [ ] **Step 2: Run them to see them fail**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E '^error')
```

Expected:

```text
error[E0277]: the trait bound `engine::EngineStatus: serde::de::DeserializeOwned` is not satisfied
error[E0422]: cannot find struct, variant or union type `Install` in this scope
error[E0425]: cannot find function `engine_command` in this scope
error[E0425]: cannot find function `menu_label` in this scope   (×6)
error[E0425]: cannot find type `Install` in this scope
error[E0433]: cannot find type `Step` in this scope   (×11)
error[E0433]: cannot find type `Throttle` in this scope
error[E0599]: no variant named `InstallFailed` found for enum `engine::EngineStatus`   (×2)
error[E0599]: no variant named `Installing` found for enum `engine::EngineStatus`   (×3)
error: could not compile `voisynk-desktop` (lib test) due to 27 previous errors
```

- [ ] **Step 3: Set up, then run**

In `apps/desktop/src-tauri/src/engine.rs`, replace everything above the line `#[cfg(test)]` with:

```rust
//! Runs the speech engine for as long as the app runs: it sets the engine up first if it isn't (or this copy of the
//! app brings a new one), then starts it with the engine's own Python, so a start never touches the network.
//! It follows the engine's log for its address and readiness, restarts it once if it exits on its own, and stops it
//! with SIGTERM (then SIGKILL after 5 s) when the app quits or the device changes; if the app dies without quitting,
//! the engine notices (--exit-with) and exits by itself.
//!
//! Locks: `lifecycle` is held for the whole of a start or a stop, so two can't interleave and leave an engine
//! running that nobody tracks. Setup runs on a thread of its own without it (it can take minutes), and starts the
//! engine under it only if nothing was started or stopped meanwhile. `inner` is taken after `lifecycle` (never the
//! other way round) and held only for quick reads and writes: never across an emit, a call into Tauri, a sleep or a
//! wait for the engine. A status change is stored under `inner` and emitted after it's unlocked (`publish`).

use std::collections::VecDeque;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::catalog;
use crate::download::Stop;
use crate::setup::{self, Install, Needs, Step};

/// After this many minutes without reading, the engine speaks a short word to stay in memory (about 0.5 s of work).
const KEEP_WARM_MINUTES: &str = "3";

/// What the windows show about the engine; emitted as "engine-status" on every change.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum EngineStatus {
    /// Setting the engine up: `step`, and for the files `done` of `total` bytes. `update`: an earlier install existed.
    Installing { step: Step, done: u64, total: u64, update: bool },
    InstallFailed { error: String },
    Starting,
    Ready { url: String },
    Stopped,
    Failed { error: String },
}

/// The engine's address from its start-up line ("engine on http://127.0.0.1:8787 · device …"), if this is it.
pub fn engine_url(line: &str) -> Option<String> {
    let start = line.find("engine on http://127.0.0.1:")? + "engine on ".len();
    let rest = &line[start..];
    let end = rest.find(|c: char| c.is_whitespace()).unwrap_or(rest.len());
    Some(rest[..end].to_string())
}

/// Whether this log line says the engine is ready: warmed up, or its warm-up failed. Ready means the engine
/// answers; a failed warm-up only costs the first request's speed (it loads the model or returns a readable error).
pub fn is_ready(line: &str) -> bool {
    line.contains("warm-up done") || line.contains("warm-up failed")
}

/// How many of the engine's last log lines a failure shows.
const LAST_LINES: usize = 12;

/// How big the engine log grows before a new one starts (the old one is kept as engine.log.1).
const LOG_LIMIT: u64 = 10 * 1024 * 1024;

/// How often setup's progress reaches the windows at most.
const PROGRESS_EVERY: Duration = Duration::from_millis(250);

struct Inner {
    /// The engine, or uv while setup installs the environment.
    child: Option<Child>,
    status: EngineStatus,
    /// Bumped by every status change, so an older change is never emitted after a newer one.
    version: u64,
    url: Option<String>,
    /// Unexpected exits since the engine was last ready or started by hand.
    restarts: u32,
    /// Bumped by every start and stop; the threads of an older process (or setup) do nothing.
    generation: u64,
    last_lines: VecDeque<String>,
    /// The app has quit (`shutdown`): no engine starts again.
    closed: bool,
}

/// A status change to emit (with `Engine::publish`) once `inner` is unlocked.
#[must_use]
struct Change {
    version: u64,
    status: EngineStatus,
}

impl Inner {
    /// Store `status`; the caller emits the change after unlocking.
    fn set_status(&mut self, status: EngineStatus) -> Change {
        self.version += 1;
        self.status = status.clone();
        Change { version: self.version, status }
    }
}

#[derive(Clone)]
pub struct Engine {
    app: AppHandle,
    /// The engine to set up and run, or why there's none (no catalog, or no entry for this Mac).
    install: Result<Install, String>,
    origin: String,
    inner: Arc<Mutex<Inner>>,
    /// Held for the whole of a start or a stop.
    lifecycle: Arc<Mutex<()>>,
    /// The version of the last status emitted; locked only in `publish`.
    emitted: Arc<Mutex<u64>>,
    /// ~/Library/Logs/Voisynk/engine.log: setup's and the engine's output, and the app's notes on what is read.
    log: Option<Arc<Mutex<File>>>,
}

impl Engine {
    /// `origin`: the app's window origin, which the engine must allow (--allow-origin).
    pub fn new(app: AppHandle, install: Result<Install, String>, origin: String) -> Self {
        let inner = Inner {
            child: None,
            status: EngineStatus::Stopped,
            version: 0,
            url: None,
            restarts: 0,
            generation: 0,
            last_lines: VecDeque::new(),
            closed: false,
        };
        Self {
            app,
            install,
            origin,
            inner: Arc::new(Mutex::new(inner)),
            lifecycle: Arc::new(Mutex::new(())),
            emitted: Arc::new(Mutex::new(0)),
            log: open_log(),
        }
    }

    /// Add `text` to the engine log, between the engine's own lines (e.g. where a new reading starts).
    pub fn note(&self, text: &str) {
        if let Some(log) = &self.log {
            let _ = writeln!(log.lock().unwrap(), "{text}");
        }
    }

    pub fn status(&self) -> EngineStatus {
        self.inner.lock().unwrap().status.clone()
    }

    /// Emit "engine-status" for `change`. Call it with `inner` unlocked. Two threads can race between unlocking
    /// and emitting, so a change older than one already emitted is dropped: the windows end on the newest status.
    /// Nothing else is locked under `emitted`, and the app's own listener (the menu-bar label) doesn't wait.
    /// With Tauri's `tracing` feature on, emitting to a window (eval_script) waits for the main thread, which would
    /// deadlock a publish under `lifecycle` against quit (shutdown waits for `lifecycle` there); the feature is off.
    fn publish(&self, change: Change) {
        let mut emitted = self.emitted.lock().unwrap();
        if change.version > *emitted {
            *emitted = change.version;
            let _ = self.app.emit("engine-status", change.status);
        }
    }

    /// Store `status` and emit it.
    fn report(&self, status: EngineStatus) {
        let change = self.inner.lock().unwrap().set_status(status);
        self.publish(change);
    }

    /// Stop any running engine (or setup), then set it up if needed and start it on `device` ("auto", "cpu" or
    /// "mps"). Stopping can take 5 s, so the app calls this off the main thread (except at launch, when nothing
    /// runs yet).
    pub fn start(&self, device: &str) {
        self.start_with(|| device.to_string());
    }

    /// `start`, on the device `device()` names once any start or stop under way has finished: of two quick
    /// changes, the last one wins. A start by hand allows one automatic restart again, and retries a failed setup.
    /// Does nothing once the app has quit (`shutdown`).
    pub fn start_with(&self, device: impl FnOnce() -> String) {
        let _lifecycle = self.lifecycle.lock().unwrap();
        if self.inner.lock().unwrap().closed {
            return;
        }
        self.halt();
        self.inner.lock().unwrap().restarts = 0;
        self.begin(&device());
    }

    /// Repair: stop the engine, forget its environment (the downloaded files are kept), and set it up again.
    pub fn repair_with(&self, device: impl FnOnce() -> String) {
        let _lifecycle = self.lifecycle.lock().unwrap();
        if self.inner.lock().unwrap().closed {
            return;
        }
        self.halt();
        if let Ok(install) = &self.install {
            self.note("── Repairing the speech engine: its environment is installed again ──");
            if let Err(err) = install.forget_environment() {
                return self.report(EngineStatus::InstallFailed { error: format!("Couldn't remove the old environment: {err}") });
            }
        }
        self.inner.lock().unwrap().restarts = 0;
        self.begin(&device());
    }

    /// Stop the engine (or setup) for good, when the app quits: a start or restart still waiting for `lifecycle`
    /// then does nothing, so no engine starts after this one has stopped.
    pub fn shutdown(&self) {
        let _lifecycle = self.lifecycle.lock().unwrap();
        self.inner.lock().unwrap().closed = true;
        self.halt();
    }

    /// Restart the engine after it exited on its own, unless it was started or stopped since then, or the app quit.
    fn respawn(&self, device: &str, generation: u64) {
        let _lifecycle = self.lifecycle.lock().unwrap();
        let (current, closed) = {
            let inner = self.inner.lock().unwrap();
            (inner.generation, inner.closed)
        };
        if current == generation && !closed {
            if let Ok(install) = &self.install {
                self.spawn(install, device);
            }
        }
    }

    /// Stop the running engine (or uv, during setup), if any, and report it stopped. Called with `lifecycle` held;
    /// `inner` is held only to take the process out, not while it's stopping.
    fn halt(&self) {
        let child = {
            let mut inner = self.inner.lock().unwrap();
            inner.generation += 1; // the old engine's threads, and setup, stand down
            inner.child.take()
        };
        if let Some(child) = child {
            terminate(child);
        }
        self.report(EngineStatus::Stopped);
    }

    /// Set the engine up if it needs it, else start it. Called with `lifecycle` held and nothing running.
    fn begin(&self, device: &str) {
        let install = match &self.install {
            Ok(install) => install,
            Err(error) => return self.report(EngineStatus::Failed { error: error.clone() }),
        };
        match install.needs() {
            Ok(Needs::Nothing) => self.spawn(install, device),
            Ok(Needs::Setup { .. }) => self.set_up(install, device),
            Err(err) => self.report(EngineStatus::InstallFailed { error: format!("Couldn't read the speech engine's uv.lock: {err}") }),
        }
    }

    /// Set the engine up on a thread of its own, then start it, unless it was started, stopped or repaired meanwhile.
    /// Called with `lifecycle` held.
    fn set_up(&self, install: &Install, device: &str) {
        let update = install.ever_installed();
        let generation = {
            let mut inner = self.inner.lock().unwrap();
            inner.generation += 1;
            inner.generation
        };
        self.report(EngineStatus::Installing { step: Step::Environment, done: 0, total: 0, update });
        let (engine, install, device) = (self.clone(), install.clone(), device.to_string());
        thread::spawn(move || {
            let host = SetupHost { engine: &engine, generation, update, throttle: Mutex::new(Throttle::default()) };
            match setup::set_up(&install, &host) {
                Ok(()) => {
                    let _lifecycle = engine.lifecycle.lock().unwrap();
                    if engine.current(generation) {
                        engine.spawn(&install, &device);
                    }
                }
                Err(Stop::Cancelled) => {}
                Err(Stop::Failed(error)) => {
                    engine.note(&format!("── Setup failed: {error} ──"));
                    let mut inner = engine.inner.lock().unwrap();
                    if inner.generation == generation && !inner.closed {
                        let change = inner.set_status(EngineStatus::InstallFailed { error });
                        drop(inner);
                        engine.publish(change);
                    }
                }
            }
        });
    }

    /// Whether `generation` is still the current one and the app hasn't quit.
    fn current(&self, generation: u64) -> bool {
        let inner = self.inner.lock().unwrap();
        inner.generation == generation && !inner.closed
    }

    /// Start the installed engine on `device`, and the threads that follow it. Called with `lifecycle` held and no
    /// engine running; `inner` isn't held yet.
    fn spawn(&self, install: &Install, device: &str) {
        self.note("── Starting the speech engine ──");
        let spawned = engine_command(install, device, &self.origin, std::process::id())
            .spawn()
            .map_err(|err| format!("Could not start the speech engine: {err}. Repair installs it again."));
        let mut inner = self.inner.lock().unwrap();
        inner.generation += 1;
        inner.url = None;
        inner.last_lines.clear();
        let generation = inner.generation;
        let mut child = match spawned {
            Ok(child) => child,
            Err(error) => {
                let change = inner.set_status(EngineStatus::Failed { error });
                drop(inner);
                return self.publish(change);
            }
        };
        let (stdout, stderr) = (child.stdout.take(), child.stderr.take());
        inner.child = Some(child);
        let change = inner.set_status(EngineStatus::Starting);
        drop(inner);
        self.publish(change);
        if let Some(stdout) = stdout {
            self.follow(stdout, generation);
        }
        if let Some(stderr) = stderr {
            self.follow(stderr, generation);
        }
        self.watch(device.to_string(), generation);
    }

    /// Read a process's output line by line: log it, and pick out the engine's address and readiness.
    fn follow(&self, output: impl Read + Send + 'static, generation: u64) {
        let engine = self.clone();
        thread::spawn(move || {
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                engine.note(&line);
                if let Some(change) = engine.keep_line(&line, generation) {
                    engine.publish(change);
                }
            }
        });
    }

    /// Keep a line of the engine's output for a failure to show; the change to emit when it says the engine is ready.
    fn keep_line(&self, line: &str, generation: u64) -> Option<Change> {
        let mut inner = self.inner.lock().unwrap();
        if inner.generation != generation {
            return None;
        }
        inner.last_lines.push_back(line.to_string());
        if inner.last_lines.len() > LAST_LINES {
            inner.last_lines.pop_front();
        }
        if let Some(url) = engine_url(line) {
            inner.url = Some(url);
        }
        if !is_ready(line) {
            return None;
        }
        let url = inner.url.clone()?;
        inner.restarts = 0;
        Some(inner.set_status(EngineStatus::Ready { url }))
    }

    /// Wait for the engine to exit; an exit nobody asked for restarts it once, then counts as a failure.
    fn watch(&self, device: String, generation: u64) {
        let engine = self.clone();
        thread::spawn(move || loop {
            thread::sleep(Duration::from_millis(250));
            let mut inner = engine.inner.lock().unwrap();
            if inner.generation != generation {
                return; // stopped or restarted on purpose
            }
            let exited = match inner.child.as_mut().map(|child| child.try_wait()) {
                Some(Ok(Some(_))) | Some(Err(_)) | None => true,
                Some(Ok(None)) => false,
            };
            if !exited {
                continue;
            }
            inner.child = None;
            match after_exit(inner.restarts) {
                AfterExit::Restart => {
                    inner.restarts += 1;
                    drop(inner);
                    engine.respawn(&device, generation);
                }
                AfterExit::Fail => {
                    let lines: Vec<String> = inner.last_lines.iter().cloned().collect();
                    let change = inner.set_status(EngineStatus::Failed {
                        error: format!("The speech engine stopped. Its last log lines:\n{}", lines.join("\n")),
                    });
                    drop(inner);
                    engine.publish(change);
                }
            }
            return;
        });
    }
}

/// Setup's view of the engine: uv runs as the engine's child (so a stop or quit ends it), progress becomes the
/// "installing" status, and lines go to the engine log. All of it only while `generation` is current.
struct SetupHost<'a> {
    engine: &'a Engine,
    generation: u64,
    update: bool,
    throttle: Mutex<Throttle>,
}

impl setup::Host for SetupHost<'_> {
    fn run(&self, mut command: Command) -> Result<bool, Stop> {
        command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        // Its own process group, as the engine's, so stopping it (terminate) reaches anything it starts.
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut command, 0);
        let mut child = command.spawn().map_err(|err| Stop::Failed(format!("Couldn't run uv: {err}")))?;
        let (stdout, stderr) = (child.stdout.take(), child.stderr.take());
        {
            let mut inner = self.engine.inner.lock().unwrap();
            if inner.generation != self.generation || inner.closed {
                drop(inner);
                terminate(child);
                return Err(Stop::Cancelled);
            }
            inner.child = Some(child);
        }
        if let Some(stdout) = stdout {
            self.engine.follow(stdout, self.generation);
        }
        if let Some(stderr) = stderr {
            self.engine.follow(stderr, self.generation);
        }
        loop {
            thread::sleep(Duration::from_millis(200));
            let mut inner = self.engine.inner.lock().unwrap();
            if inner.generation != self.generation || inner.closed {
                return Err(Stop::Cancelled); // halt took uv and stopped it
            }
            match inner.child.as_mut().map(|child| child.try_wait()) {
                Some(Ok(None)) => continue,
                Some(Ok(Some(status))) => {
                    inner.child = None;
                    return Ok(status.success());
                }
                Some(Err(err)) => {
                    inner.child = None;
                    return Err(Stop::Failed(format!("Lost track of uv: {err}")));
                }
                None => return Err(Stop::Cancelled),
            }
        }
    }

    fn progress(&self, step: Step, done: u64, total: u64) {
        if !self.throttle.lock().unwrap().admit(step, done, total, Instant::now()) {
            return;
        }
        let mut inner = self.engine.inner.lock().unwrap();
        if inner.generation == self.generation && !inner.closed {
            let change = inner.set_status(EngineStatus::Installing { step, done, total, update: self.update });
            drop(inner);
            self.engine.publish(change);
        }
    }

    fn cancelled(&self) -> bool {
        !self.engine.current(self.generation)
    }

    fn note(&self, line: &str) {
        self.engine.note(line);
    }
}

/// Lets setup's progress through at most every 250 ms, except a new step and the end of one, which always pass.
#[derive(Default)]
pub struct Throttle {
    last: Option<(Step, Instant)>,
}

impl Throttle {
    pub fn admit(&mut self, step: Step, done: u64, total: u64, now: Instant) -> bool {
        let pass = match self.last {
            Some((last_step, at)) => last_step != step || done == total || now.duration_since(at) >= PROGRESS_EVERY,
            None => true,
        };
        if pass {
            self.last = Some((step, now));
        }
        pass
    }
}

/// The installed engine on `device`: its own Python running the catalog's arguments, then the app's.
pub fn engine_command(install: &Install, device: &str, origin: &str, app_pid: u32) -> Command {
    let mut command = Command::new(install.interpreter());
    command
        .args(catalog::run_args(&install.platform.run, &install.files()))
        // --exit-with: if the app crashes or is killed, the engine (about 2 GB) doesn't stay behind.
        // --keep-warm: macOS pages an idle engine out, and the next reading would wait seconds for it.
        .args(["--port", "0", "--device", device, "--allow-origin", origin, "--exit-with", &app_pid.to_string()])
        .args(["--keep-warm", KEEP_WARM_MINUTES])
        .current_dir(&install.source)
        // The environment's own Python and packages, whatever the user's shell sets.
        .env_remove("PYTHONHOME")
        .env_remove("PYTHONPATH")
        // No __pycache__ beside the engine's code: inside the app that's the signed bundle, which a new file breaks.
        // The packages' bytecode was compiled at setup.
        .env("PYTHONDONTWRITEBYTECODE", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // Its own process group, so stopping it (see `terminate`) reaches anything it starts too.
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    command
}

/// Stop a process group (the engine, or uv during setup): SIGTERM, then SIGKILL if it hasn't exited within 5 s.
/// The group is signalled only while its leader is unreaped, so its number can't belong to anything else yet.
fn terminate(mut child: Child) {
    let group = format!("-{}", child.id());
    // Quietly: a group that has gone already makes kill print "No such process".
    let signal = |name: &str| Command::new("kill").args([name, "--", &group]).stdout(Stdio::null()).stderr(Stdio::null()).status();
    let _ = signal("-TERM");
    let deadline = Instant::now() + Duration::from_secs(5);
    while matches!(child.try_wait(), Ok(None)) && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(50));
    }
    if let Ok(None) = child.try_wait() {
        let _ = signal("-KILL");
        let _ = child.kill();
    }
    let _ = child.wait();
}

/// ~/Library/Logs/Voisynk/engine.log.
pub fn log_path() -> Option<PathBuf> {
    Some(Path::new(&std::env::var_os("HOME")?).join("Library/Logs/Voisynk/engine.log"))
}

/// The engine log, appended to (None if it can't be opened: logging is best effort). Over 10 MB, it becomes
/// engine.log.1 and a new one starts.
fn open_log() -> Option<Arc<Mutex<File>>> {
    let path = log_path()?;
    fs::create_dir_all(path.parent()?).ok()?;
    rotate_log(&path, LOG_LIMIT);
    let file = OpenOptions::new().create(true).append(true).open(path).ok()?;
    Some(Arc::new(Mutex::new(file)))
}

/// What to do when the engine exits on its own.
#[derive(Debug, PartialEq)]
pub enum AfterExit {
    Restart,
    Fail,
}

/// The engine exited on its own after `restarts` such exits since it was last ready or started by hand: the first
/// restarts it, the next is a failure.
pub fn after_exit(restarts: u32) -> AfterExit {
    if restarts == 0 { AfterExit::Restart } else { AfterExit::Fail }
}

/// The menu bar's line about the engine.
pub fn menu_label(status: &EngineStatus) -> String {
    match status {
        EngineStatus::Installing { step, done, total, update } => {
            let doing = if *update { "Updating the voice…" } else { "Setting up the voice…" };
            match step {
                Step::Files if *total > 0 => format!("{doing} {}%", done * 100 / total),
                _ => doing.into(),
            }
        }
        EngineStatus::InstallFailed { .. } => "Setup failed (see Settings)".into(),
        EngineStatus::Starting => "Engine: starting…".into(),
        EngineStatus::Ready { .. } => "Engine: ready".into(),
        EngineStatus::Stopped => "Engine: stopped".into(),
        EngineStatus::Failed { .. } => "Engine: failed (see Settings)".into(),
    }
}

/// Move the log at `path` to `<path>.1` (replacing an older one) when it's over `limit` bytes, so a new one starts.
fn rotate_log(path: &Path, limit: u64) {
    if fs::metadata(path).is_ok_and(|meta| meta.len() > limit) {
        let mut old = path.as_os_str().to_owned();
        old.push(".1");
        let _ = fs::rename(path, old);
    }
}

```

In `apps/desktop/src-tauri/src/helper.rs`, replace:

```rust
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
```

with:

```rust
use std::io::Read;
use std::path::PathBuf;
use std::process::{Command, Stdio};
```

In `apps/desktop/src-tauri/src/helper.rs`, replace:

```rust

/// The helper: its release build if there is one, else its debug build (`swift build` in adapters/macos).
pub fn helper_path(repo: &Path) -> Option<PathBuf> {
    ["release", "debug"]
        .iter()
        .map(|config| repo.join("adapters/macos/.build").join(config).join("voisynk-mac"))
        .find(|path| path.is_file())
}

/// How long the helper may take before it's stopped (reading a selection takes well under a second).
```

with:

```rust

/// How long the helper may take before it's stopped (reading a selection takes well under a second).
```

In `apps/desktop/src-tauri/src/helper.rs`, replace:

```rust

/// Run `voisynk-mac <args>` and return its result; a helper still running after 15 s is killed.
pub fn run<T: for<'de> Deserialize<'de>>(repo: &Path, args: &[&str]) -> Result<T, HelperError> {
    let Some(path) = helper_path(repo) else {
        return Err(HelperError::Failed {
            error: "The macOS helper isn't built. Run: cd adapters/macos && swift build".into(),
        });
    };
    let mut child = Command::new(path)
```

with:

```rust

/// Run the helper at `helper` (or say why it's missing: see paths.rs) with `args` and return its result; a helper
/// still running after 15 s is killed.
pub fn run<T: for<'de> Deserialize<'de>>(helper: &Result<PathBuf, String>, args: &[&str]) -> Result<T, HelperError> {
    let path = helper.as_ref().map_err(|error| HelperError::Failed { error: error.clone() })?;
    let mut child = Command::new(path)
```

In `apps/desktop/src-tauri/src/lib.rs`, replace everything above the line `#[cfg(test)]` with:

```rust
//! Voisynk's desktop app: a menu-bar app that reads text from anywhere into a floating panel.
//! The windows (React, src/) do the reading with @voisynk/core; this side runs the speech engine and the macOS
//! helper, owns the menu-bar icon, the windows, the global shortcuts and the settings.

mod catalog;
mod download;
mod engine;
mod helper;
mod paths;
mod placement;
mod settings;
mod setup;

use std::io::Read;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Listener, LogicalPosition, LogicalSize, Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};
use tauri_plugin_store::StoreExt;

use engine::{Engine, EngineStatus};
use helper::{Capture, HelperError, Permissions, Selection};
use paths::Paths;
use placement::{place, Rect};
use settings::Settings;
use setup::Install;

struct AppState {
    paths: Paths,
    engine: Engine,
    settings: Mutex<Settings>,
    /// A reading is under way (reading a selection, or picking from the screen and reading it): another press is
    /// ignored, so two helper runs can't overlap and garble the clipboard they each save and restore.
    reading: AtomicBool,
    /// While the picker is open: the reading it belongs to, ended by picker_done or by closing the picker.
    picking: Mutex<Option<Reading>>,
    /// The menu-bar items that show the two shortcuts.
    read_item: MenuItem<Wry>,
    pick_item: MenuItem<Wry>,
}

/// A reading under way (AppState.reading); dropping it, however the work ends, lets the next one start.
struct Reading(AppHandle);

impl Drop for Reading {
    fn drop(&mut self) {
        self.0.state::<AppState>().reading.store(false, Ordering::SeqCst);
    }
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

/// The engine to set up and run: the catalog's first, for this Mac.
fn engine_install(paths: &Paths) -> Result<Install, String> {
    let catalog = catalog::load(&paths.catalog())?;
    let engine = catalog.default_engine().ok_or("The engine catalog lists no engine.")?;
    let platform = engine.platform(&catalog::this_platform()).ok_or("Voisynk's voice isn't available on this Mac yet.")?;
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

/// The mouse pointer in logical points (cursor_position is scaled by the primary display's scale: see
/// placement::pointer_in_points).
fn pointer(app: &AppHandle) -> (f64, f64) {
    let Ok(position) = app.cursor_position() else { return (0.0, 0.0) };
    let scale = app.primary_monitor().ok().flatten().map(|m| m.scale_factor()).unwrap_or(1.0);
    placement::pointer_in_points((position.x, position.y), scale)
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
    let Some(reading) = begin_reading(&app) else { return };
    thread::spawn(move || {
        let _reading = reading;
        let helper = app.state::<AppState>().paths.helper.clone();
        match helper::run::<Selection>(&helper, &["selection"]) {
            Ok(selection) => read_in_panel(&app, selection.text, selection.app, selection.bounds, "Nothing selected"),
            Err(error) => report(&app, error),
        }
    });
}

/// Open the picker over the pointer's screen. The reading lasts until picker_done has read the picked box, or the
/// picker is cancelled or closed. Pressed again while the picker is open, it closes the picker as cancelling does:
/// so a picker page that never answers (it failed to load, or crashed) can't keep both shortcuts dead.
fn pick_from_screen(app: &AppHandle) {
    let open = app.state::<AppState>().picking.lock().unwrap().take();
    if let Some(reading) = open {
        if let Some(picker) = window(app, "picker") {
            let _ = picker.hide();
        }
        drop(reading);
        return;
    }
    let Some(reading) = begin_reading(app) else { return };
    let Some(picker) = window(app, "picker") else { return };
    *app.state::<AppState>().picking.lock().unwrap() = Some(reading);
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

/// Restart the engine on a worker thread (stopping the old one can take 5 s), on the device in the settings when it
/// starts.
fn restart_engine_in_background(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || {
        let state = app.state::<AppState>();
        state.engine.start_with(|| state.settings.lock().unwrap().device.clone());
    });
}

#[tauri::command]
fn restart_engine(app: AppHandle) {
    restart_engine_in_background(&app);
}

/// Repair: install the engine's environment again, then start it (on a worker thread, as a restart).
#[tauri::command]
fn repair_engine(app: AppHandle) {
    thread::spawn(move || {
        let state = app.state::<AppState>();
        state.engine.repair_with(|| state.settings.lock().unwrap().device.clone());
    });
}

/// Open the engine log (setup's and the engine's lines) in Console.
#[tauri::command]
fn show_log() {
    if let Some(path) = engine::log_path() {
        let _ = std::process::Command::new("open").arg(path).status();
    }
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
    if previous.shortcuts != saved.shortcuts {
        // The menu-bar items show the shortcuts. Posted to the main thread (run there and then if this is it), with
        // no lock held.
        let (read_item, pick_item, keys) = (state.read_item.clone(), state.pick_item.clone(), saved.shortcuts.clone());
        let _ = app.run_on_main_thread(move || {
            let _ = read_item.set_accelerator(Some(&keys.read_selection));
            let _ = pick_item.set_accelerator(Some(&keys.pick_from_screen));
        });
    }
    if previous.device != saved.device {
        restart_engine_in_background(&app);
    }
    let _ = app.emit("settings-changed", saved.clone());
    match problem {
        Some(message) => Err(message),
        None => Ok(saved),
    }
}

/// Which permissions the helper has (async: it runs the helper, off the main thread).
#[tauri::command(async)]
fn permissions(app: AppHandle) -> Result<Permissions, HelperError> {
    let helper = app.state::<AppState>().paths.helper.clone();
    helper::run::<Permissions>(&helper, &["permissions"])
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
    // The reading pick_from_screen began (or a new one, should the picker answer twice); it ends with this work.
    let picked = app.state::<AppState>().picking.lock().unwrap().take();
    let reading = picked.or_else(|| begin_reading(&app));
    let Some(picker) = window(&app, "picker") else { return };
    let origin = picker
        .outer_position()
        .ok()
        .zip(picker.scale_factor().ok())
        .map(|(p, scale)| (p.x as f64 / scale, p.y as f64 / scale))
        .unwrap_or((0.0, 0.0));
    let _ = picker.hide();
    let Some(rect) = rect else { return };
    let Some(reading) = reading else { return }; // a reading is under way already
    let area = Rect { x: origin.0 + rect.x, y: origin.1 + rect.y, width: rect.width, height: rect.height };
    thread::spawn(move || {
        let _reading = reading;
        thread::sleep(Duration::from_millis(150)); // let the overlay leave the screen before capturing it
        let helper = app.state::<AppState>().paths.helper.clone();
        let arg = format!("{},{},{},{}", area.x, area.y, area.width, area.height);
        match helper::run::<Capture>(&helper, &["capture-text", "--rect", &arg]) {
            Ok(capture) => read_in_panel(&app, capture.text, "Screen".into(), Some(area), "No text found"),
            Err(error) => report(&app, error),
        }
    });
}

/// The biggest file the reader opens: 5 MB.
const TEXT_FILE_LIMIT: u64 = 5 * 1024 * 1024;

/// Whether `path` names a file the reader opens: plain text or Markdown (.txt, .md, .markdown, any case).
fn is_text_file(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| ["txt", "md", "markdown"].iter().any(|ok| extension.eq_ignore_ascii_case(ok)))
}

/// A text or Markdown file for the reader (an alias is followed first, so its target must be one too), up to 5 MB.
#[tauri::command(async)]
fn read_text_file(path: String) -> Result<String, String> {
    let couldnt = |err: std::io::Error| format!("Couldn't read {path}: {err}");
    let real = std::fs::canonicalize(&path).map_err(couldnt)?;
    if !is_text_file(&real) {
        return Err(format!("Voisynk opens .txt, .md and .markdown files, so it can't open {path}"));
    }
    let file = std::fs::File::open(&real).map_err(couldnt)?;
    let size = file.metadata().map_err(couldnt)?.len();
    if size > TEXT_FILE_LIMIT {
        return Err(format!("{path} is too big to open: {:.1} MB, and the limit is 5 MB", size as f64 / 1024.0 / 1024.0));
    }
    let mut text = String::new();
    file.take(TEXT_FILE_LIMIT).read_to_string(&mut text).map_err(couldnt)?;
    Ok(text)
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

/// The menu-bar icon and its menu; returns the two items that show the shortcuts (Read selection, Pick from screen).
fn create_tray(app: &AppHandle, keys: &settings::Shortcuts) -> tauri::Result<(MenuItem<Wry>, MenuItem<Wry>)> {
    let read = MenuItem::with_id(app, "read-selection", "Read selection", true, Some(keys.read_selection.as_str()))?;
    let pick = MenuItem::with_id(app, "pick-from-screen", "Pick from screen", true, Some(keys.pick_from_screen.as_str()))?;
    let clipboard = MenuItem::with_id(app, "read-clipboard", "Read clipboard", true, None::<&str>)?;
    let open = MenuItem::with_id(app, "open-reader", "Open Voisynk window…", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "open-settings", "Settings…", true, None::<&str>)?;
    let status = MenuItem::with_id(app, "engine", "Engine: starting…", false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Voisynk", true, None::<&str>)?;
    let separator = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(app, &[&read, &pick, &clipboard, &separator()?, &open, &settings, &separator()?, &status, &quit])?;

    let (status_item, handle) = (status.clone(), app.clone());
    app.listen_any("engine-status", move |event| {
        if let Ok(status) = serde_json::from_str::<EngineStatus>(event.payload()) {
            let label = engine::menu_label(&status);
            // This runs inside the emit, on the emitting thread, and set_text off the main thread waits for the
            // main thread: post the change there instead (it runs there and then if this is the main thread).
            let item = status_item.clone();
            let _ = handle.run_on_main_thread(move || {
                let _ = item.set_text(label);
            });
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
    Ok((read, pick))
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
            repair_engine,
            show_log,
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
            create_windows(&handle)?;
            let (read_item, pick_item) = create_tray(&handle, &settings.shortcuts)?;
            let paths = app_paths(&handle);
            let engine = Engine::new(handle.clone(), engine_install(&paths), window_origin());
            app.manage(AppState {
                paths,
                engine: engine.clone(),
                settings: Mutex::new(settings.clone()),
                reading: AtomicBool::new(false),
                picking: Mutex::new(None),
                read_item,
                pick_item,
            });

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
                if window.label() == "picker" {
                    // A closed picker ends its reading, as cancelling does.
                    if let Some(state) = window.try_state::<AppState>() {
                        let reading = state.picking.lock().unwrap().take();
                        drop(reading);
                    }
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Voisynk")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<AppState>().engine.shutdown();
            }
        });
}

```

- [ ] **Step 4: Run the tests**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E 'test result: ok. [1-9]|^warning')
```

Expected (57: the four uv-run tests are gone, three new ones came; and no warnings now):

```text
test result: ok. 57 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.63s
```

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/engine.rs apps/desktop/src-tauri/src/helper.rs apps/desktop/src-tauri/src/lib.rs
git commit -m "desktop: set the engine up before its first start, then run it with its own Python; Repair and Show log"
```

---

### Task 7: The Open… dialog runs in Rust

Today the reader window shows the dialog (the dialog plugin's JavaScript side) and then asks Rust to read whatever path it names. Now `open_text_file` shows the dialog in Rust and returns the picked file's name and text, so a window can read only a file the user picked. `read_text_file` stays as the Rust function that checks the extension (after following an alias) and the 5 MB limit. The JavaScript dialog package and the `dialog:allow-open` permission go.

**Files:**
- Modify: `apps/desktop/src-tauri/src/lib.rs`, `apps/desktop/src-tauri/capabilities/default.json`, `apps/desktop/src/tauri.ts`, `apps/desktop/src/reader/ReaderWindow.tsx`, `apps/desktop/package.json`, `package-lock.json`

- [ ] **Step 1: Write the failing test**

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust
    #[test]
    fn opens_only_text_and_markdown_files() {
```

with:

```rust
    #[test]
    fn reads_a_picked_text_file_but_nothing_else() {
        let dir = std::env::temp_dir().join(format!("voisynk-open-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("notes.md"), "# Hi").unwrap();
        assert_eq!(read_text_file(&dir.join("notes.md")).unwrap(), "# Hi");
        std::fs::write(dir.join("secret.key"), "x").unwrap();
        assert!(read_text_file(&dir.join("secret.key")).unwrap_err().contains("opens .txt, .md and .markdown"));
        // An alias named like a text file is followed to what it points at.
        std::os::unix::fs::symlink(dir.join("secret.key"), dir.join("looks.txt")).unwrap();
        assert!(read_text_file(&dir.join("looks.txt")).unwrap_err().contains("can't open"));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn opens_only_text_and_markdown_files() {
```

- [ ] **Step 2: Run it to see it fail**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E '^error')
```

Expected (the command still takes a `String`):

```text
error[E0308]: mismatched types   (×3)
error: could not compile `voisynk-desktop` (lib test) due to 3 previous errors
```

- [ ] **Step 3: Show the dialog in Rust**

In `apps/desktop/src-tauri/capabilities/default.json`, replace:

```json
    "core:window:allow-set-focus",
    "core:window:allow-start-dragging",
    "dialog:allow-open"
  ]
```

with:

```json
    "core:window:allow-set-focus",
    "core:window:allow-start-dragging"
  ]
```

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};
```

with:

```rust
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};
```

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust
/// A text or Markdown file for the reader (an alias is followed first, so its target must be one too), up to 5 MB.
#[tauri::command(async)]
fn read_text_file(path: String) -> Result<String, String> {
    let couldnt = |err: std::io::Error| format!("Couldn't read {path}: {err}");
    let real = std::fs::canonicalize(&path).map_err(couldnt)?;
    if !is_text_file(&real) {
```

with:

```rust
/// A text or Markdown file for the reader (an alias is followed first, so its target must be one too), up to 5 MB.
fn read_text_file(path: &Path) -> Result<String, String> {
    let shown = path.display();
    let couldnt = |err: std::io::Error| format!("Couldn't read {shown}: {err}");
    let real = std::fs::canonicalize(path).map_err(couldnt)?;
    if !is_text_file(&real) {
```

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust
    if !is_text_file(&real) {
        return Err(format!("Voisynk opens .txt, .md and .markdown files, so it can't open {path}"));
    }
```

with:

```rust
    if !is_text_file(&real) {
        return Err(format!("Voisynk opens .txt, .md and .markdown files, so it can't open {shown}"));
    }
```

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust
    if size > TEXT_FILE_LIMIT {
        return Err(format!("{path} is too big to open: {:.1} MB, and the limit is 5 MB", size as f64 / 1024.0 / 1024.0));
    }
```

with:

```rust
    if size > TEXT_FILE_LIMIT {
        return Err(format!("{shown} is too big to open: {:.1} MB, and the limit is 5 MB", size as f64 / 1024.0 / 1024.0));
    }
```

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust

// MARK: - start-up
```

with:

```rust

/// The file the user picked in the reader's Open… dialog.
#[derive(Serialize)]
struct OpenedFile {
    name: String,
    text: String,
}

/// Show the Open… dialog for a text or Markdown file and read the one picked (None when cancelled). A window never
/// names a path itself, so it can read only a file the user picked.
#[tauri::command(async)]
fn open_text_file(app: AppHandle) -> Result<Option<OpenedFile>, String> {
    let picked = app.dialog().file().set_title("Open a text or Markdown file").add_filter("Text", &["txt", "md", "markdown"]).blocking_pick_file();
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(|err| format!("Couldn't open that file: {err}"))?;
    let text = read_text_file(&path)?;
    let name = path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(Some(OpenedFile { name, text }))
}

// MARK: - start-up
```

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust
            picker_done,
            read_text_file,
        ])
```

with:

```rust
            picker_done,
            open_text_file,
        ])
```

In `apps/desktop/src/reader/ReaderWindow.tsx`, replace:

```tsx
import { open } from "@tauri-apps/plugin-dialog";
import type { SourceFormat } from "@voisynk/core";
```

with:

```tsx
import type { SourceFormat } from "@voisynk/core";
```

In `apps/desktop/src/reader/ReaderWindow.tsx`, replace:

```tsx
    try {
      const path = await open({ multiple: false, filters: [{ name: "Text", extensions: ["txt", "md", "markdown"] }] });
      if (typeof path !== "string") return;
      const contents = await commands.readTextFile(path);
      const fileFormat: SourceFormat = /\.(md|markdown)$/i.test(path) ? "markdown" : "text";
      setText(contents);
      setFormat(fileFormat);
```

with:

```tsx
    try {
      const file = await commands.openTextFile();
      if (!file) return;
      const fileFormat: SourceFormat = /\.(md|markdown)$/i.test(file.name) ? "markdown" : "text";
      setText(file.text);
      setFormat(fileFormat);
```

In `apps/desktop/src/reader/ReaderWindow.tsx`, replace:

```tsx
      setFormat(fileFormat);
      reading.open(contents, fileFormat, `the file ${path.split("/").pop()}`);
    } catch (err) {
```

with:

```tsx
      setFormat(fileFormat);
      reading.open(file.text, fileFormat, `the file ${file.name}`);
    } catch (err) {
```

In `apps/desktop/src/tauri.ts`, replace:

```ts

/** A box in points. */
```

with:

```ts

/** The file picked in the reader's Open… dialog. */
export interface OpenedFile {
  name: string;
  text: string;
}

/** A box in points. */
```

In `apps/desktop/src/tauri.ts`, replace:

```ts
  pickerDone: (rect: Rect | null) => invoke<void>("picker_done", { rect }),
  readTextFile: (path: string) => invoke<string>("read_text_file", { path }),
};
```

with:

```ts
  pickerDone: (rect: Rect | null) => invoke<void>("picker_done", { rect }),
  /** Shows the Open… dialog; null when cancelled. */
  openTextFile: () => invoke<OpenedFile | null>("open_text_file"),
};
```

Remove the dialog's JavaScript package (this edits `apps/desktop/package.json` and `package-lock.json`):

```bash
npm uninstall -w @voisynk/desktop @tauri-apps/plugin-dialog --offline --no-audit --no-fund
```

- [ ] **Step 4: Run the tests, the typecheck and a build**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep 'test result: ok. [1-9]')
(cd apps/desktop && npx tsc --noEmit && echo typecheck ok && npx vitest run 2>&1 | grep 'Tests ')
(cd apps/desktop/src-tauri && cargo build 2>&1 | grep -E '^(warning|error)' || echo build ok)
```

Expected:

```text
test result: ok. 58 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.66s
```

then `typecheck ok`, `Tests  32 passed (32)` and `build ok`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/lib.rs apps/desktop/src-tauri/capabilities/default.json apps/desktop/src/tauri.ts apps/desktop/src/reader/ReaderWindow.tsx apps/desktop/package.json package-lock.json
git commit -m "desktop: the reader's Open… dialog runs in Rust, so a window reads only the file the user picked"
```

---

### Task 8: Setup in every window, and the Welcome window

The windows learn the two new states:
- **`setup.ts`** turns setup's progress into words: "Installing the speech engine…", "Downloading the voice: 312 of 330 MB", the Welcome window's line for each state, and Settings' summary.
- **The status line** puts setup first ("Voisynk is still setting up the voice (45%)…", or "Updating the voice…") and a failed setup's message next. `engineActions` replaces `offersRestart`: Retry and Show log after a failed setup; Restart engine, Repair and Show log after a failed engine; Restart engine when it's stopped or not answering. `settingsActions` always offers a restart and the log. `EngineActions` renders the buttons.
- **ReadingView** shows the ring on play while the engine is set up with text waiting, and the new buttons.
- **The permissions** move out of Settings into `PermissionList`, which Settings and the Welcome window share.
- **The Welcome window** (`welcome.html`) shows setup's step and progress bar, its problems with their buttons, the first start ("The first time takes about a minute…"), the shortcuts once it's ready, and the permissions. Rust creates it hidden and shows it on the first launch (no `installed.json` yet).

**Files:**
- Create: `apps/desktop/src/reading/setup.ts`, `apps/desktop/src/reading/setup.test.ts`, `apps/desktop/src/reading/EngineActions.tsx`, `apps/desktop/src/settings/PermissionList.tsx`, `apps/desktop/src/welcome/Welcome.tsx`, `apps/desktop/src/welcome/main.tsx`, `apps/desktop/welcome.html`
- Modify: `apps/desktop/src/reading/statusLine.ts`, `apps/desktop/src/reading/statusLine.test.ts`, `apps/desktop/src/reading/ReadingView.tsx`, `apps/desktop/src/settings/SettingsWindow.tsx`, `apps/desktop/src/tauri.ts`, `apps/desktop/src/app.css`, `apps/desktop/vite.config.ts`, `apps/desktop/src-tauri/src/engine.rs`, `apps/desktop/src-tauri/src/lib.rs`, `apps/desktop/src-tauri/capabilities/default.json`

- [ ] **Step 1: Write the failing tests**

Create `apps/desktop/src/reading/setup.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { engineSummary, megabytes, setupPercent, setupStep, welcomeLine } from "./setup";

const environment = { state: "installing", step: "environment", done: 0, total: 0, update: false } as const;
const files = { state: "installing", step: "files", done: 312_400_000, total: 330_355_142, update: false } as const;
const keys = { read: "⌥Space", pick: "⌥⇧Space" };

describe("setup progress", () => {
  it("counts megabytes as Finder does", () => {
    expect(megabytes(330_355_142)).toBe("330 MB");
    expect(megabytes(0)).toBe("0 MB");
  });

  it("has a percentage only while the files download", () => {
    expect(setupPercent(environment)).toBeNull();
    expect(setupPercent(files)).toBe(94);
    expect(setupPercent({ ...files, done: 0, total: 0 })).toBeNull();
  });

  it("names the step", () => {
    expect(setupStep(environment)).toBe("Installing the speech engine…");
    expect(setupStep(files)).toBe("Downloading the voice: 312 of 330 MB");
  });
});

describe("welcomeLine", () => {
  it("follows setup, then the first start", () => {
    expect(welcomeLine(environment, keys)).toBe("Installing the speech engine…");
    expect(welcomeLine(files, keys)).toBe("Downloading the voice: 312 of 330 MB");
    expect(welcomeLine({ state: "starting" }, keys)).toBe("Starting the voice. The first time takes about a minute…");
  });

  it("says how to start reading once the voice is ready", () => {
    expect(welcomeLine({ state: "ready", url: "http://127.0.0.1:1" }, keys)).toBe(
      "Ready: select text anywhere and press ⌥Space, or press ⌥⇧Space to pick text from the screen.",
    );
    expect(welcomeLine({ state: "ready", url: "http://127.0.0.1:1" }, null)).toBe("Ready.");
  });

  it("shows a problem as it is", () => {
    expect(welcomeLine({ state: "installFailed", error: "Couldn't reach huggingface.co: check your internet connection." }, keys)).toBe(
      "Couldn't reach huggingface.co: check your internet connection.",
    );
    expect(welcomeLine({ state: "failed", error: "The engine quit." }, keys)).toBe("The engine quit.");
    expect(welcomeLine({ state: "stopped" }, keys)).toBe("The speech engine is stopped.");
  });
});

describe("engineSummary", () => {
  it("says what the engine is doing, for Settings", () => {
    expect(engineSummary(files)).toBe("Downloading the voice: 312 of 330 MB");
    expect(engineSummary({ ...environment, update: true })).toBe("Installing the speech engine…");
    expect(engineSummary({ state: "installFailed", error: "x" })).toBe("setup failed");
    expect(engineSummary({ state: "ready", url: "u" })).toBe("ready");
    expect(engineSummary({ state: "starting" })).toBe("starting");
  });
});
```

In `apps/desktop/src/reading/statusLine.test.ts`, replace:

```ts
import { describe, expect, it } from "vitest";
import { offersRestart, statusLine, UNREACHABLE } from "./statusLine";

```

with:

```ts
import { describe, expect, it } from "vitest";
import { engineActions, settingsActions, statusLine, UNREACHABLE } from "./statusLine";

```

In `apps/desktop/src/reading/statusLine.test.ts`, replace:

```ts

  it("else nothing", () => {
```

with:

```ts

  it("says how far setup is, before anything else", () => {
    const everything = { error: "Nothing to read.", state: { error: "Playback failed." } };
    const files = { state: "installing", step: "files", done: 45, total: 100, update: false } as const;
    expect(statusLine({ ...everything, engine: files }, false)).toBe("Voisynk is still setting up the voice (45%)…");
    expect(statusLine({ ...everything, engine: { ...files, update: true } }, false)).toBe("Updating the voice (45%)…");
    const environment = { state: "installing", step: "environment", done: 0, total: 0, update: false } as const;
    expect(statusLine({ ...everything, engine: environment }, false)).toBe("Voisynk is still setting up the voice…");
    expect(statusLine({ ...everything, engine: { state: "installFailed", error: "Couldn't reach huggingface.co." } }, false)).toBe(
      "Couldn't reach huggingface.co.",
    );
  });

  it("else nothing", () => {
```

In `apps/desktop/src/reading/statusLine.test.ts`, replace:

```ts

describe("offersRestart", () => {
  it("offers a restart when the engine is down", () => {
    expect(offersRestart({ ...fine, engine: { state: "stopped" } })).toBe(true);
    expect(offersRestart({ ...fine, engine: { state: "failed", error: "The engine quit." } })).toBe(true);
  });
```

with:

```ts

describe("engineActions", () => {
  it("offers Retry and the log when setup failed", () => {
    expect(engineActions({ ...fine, engine: { state: "installFailed", error: "x" } })).toEqual(["retry", "log"]);
  });
```

In `apps/desktop/src/reading/statusLine.test.ts`, replace:

```ts

  it("offers a restart when the engine is up but not answering", () => {
    expect(UNREACHABLE).toBe("The speech engine isn't answering. Restart it below.");
    expect(offersRestart({ ...fine, error: UNREACHABLE })).toBe(true);
    expect(offersRestart({ ...fine, state: { error: UNREACHABLE } })).toBe(true);
  });
```

with:

```ts

  it("offers a restart, Repair and the log when the engine failed", () => {
    expect(engineActions({ ...fine, engine: { state: "failed", error: "The engine quit." } })).toEqual(["restart", "repair", "log"]);
  });
```

In `apps/desktop/src/reading/statusLine.test.ts`, replace:

```ts

  it("not for other problems, or none", () => {
    expect(offersRestart({ ...fine, error: "Nothing to read." })).toBe(false);
    expect(offersRestart({ ...fine, state: { error: "Playback failed." } })).toBe(false);
    expect(offersRestart(fine)).toBe(false);
    expect(offersRestart({ ...fine, engine: { state: "starting" } })).toBe(false);
  });
```

with:

```ts

  it("offers a restart when the engine is stopped, or up but not answering", () => {
    expect(engineActions({ ...fine, engine: { state: "stopped" } })).toEqual(["restart"]);
    expect(UNREACHABLE).toBe("The speech engine isn't answering. Restart it below.");
    expect(engineActions({ ...fine, error: UNREACHABLE })).toEqual(["restart"]);
    expect(engineActions({ ...fine, state: { error: UNREACHABLE } })).toEqual(["restart"]);
  });

  it("nothing for other problems, or none", () => {
    expect(engineActions({ ...fine, error: "Nothing to read." })).toEqual([]);
    expect(engineActions({ ...fine, state: { error: "Playback failed." } })).toEqual([]);
    expect(engineActions(fine)).toEqual([]);
    expect(engineActions({ ...fine, engine: { state: "starting" } })).toEqual([]);
    expect(engineActions({ ...fine, engine: { state: "installing", step: "files", done: 1, total: 2, update: false } })).toEqual([]);
  });
```

In `apps/desktop/src/reading/statusLine.test.ts`, replace:

```ts
    expect(engineActions({ ...fine, engine: { state: "installing", step: "files", done: 1, total: 2, update: false } })).toEqual([]);
  });
});
```

with:

```ts
    expect(engineActions({ ...fine, engine: { state: "installing", step: "files", done: 1, total: 2, update: false } })).toEqual([]);
  });
});

describe("settingsActions", () => {
  it("always offers a restart (or Retry) and the log; Repair when the engine failed", () => {
    expect(settingsActions({ state: "ready", url: "u" })).toEqual(["restart", "log"]);
    expect(settingsActions({ state: "installFailed", error: "x" })).toEqual(["retry", "log"]);
    expect(settingsActions({ state: "failed", error: "x" })).toEqual(["restart", "repair", "log"]);
  });
});
```

- [ ] **Step 2: Run them to see them fail**

```bash
(cd apps/desktop && npx vitest run 2>&1 | grep -E 'FAIL|Error|Tests |Test Files')
```

Expected:

```text
FAIL  src/reading/setup.test.ts [ src/reading/setup.test.ts ]
Error: Cannot find module './setup' imported from /private/tmp/claude-501/-Users-usmansalami-projects-voisynk/0a88cc4c-41bf-45cd-818c-d36752a1b9c2/scratchpad/gen/wt/apps/desktop/src/reading/setup.test.ts
FAIL  src/reading/statusLine.test.ts > statusLine > says how far setup is, before anything else
AssertionError: expected 'Nothing to read.' to be 'Voisynk is still setting up the voice…' // Object.is equality
FAIL  src/reading/statusLine.test.ts > engineActions > offers Retry and the log when setup failed
TypeError: engineActions is not a function
FAIL  src/reading/statusLine.test.ts > engineActions > offers a restart, Repair and the log when the engine failed
FAIL  src/reading/statusLine.test.ts > engineActions > offers a restart when the engine is stopped, or up but not answering
FAIL  src/reading/statusLine.test.ts > engineActions > nothing for other problems, or none
FAIL  src/reading/statusLine.test.ts > settingsActions > always offers a restart (or Retry) and the log; Repair when the engine failed
TypeError: settingsActions is not a function
Test Files  2 failed | 4 passed (6)
Tests  6 failed | 29 passed (35)
```

- [ ] **Step 3: Show setup everywhere, and welcome the first launch**

In `apps/desktop/src-tauri/capabilities/default.json`, replace:

```json
  "description": "What Voisynk's windows may do.",
  "windows": ["panel", "reader", "picker", "settings"],
  "permissions": [
```

with:

```json
  "description": "What Voisynk's windows may do.",
  "windows": ["panel", "reader", "picker", "settings", "welcome"],
  "permissions": [
```

In `apps/desktop/src-tauri/src/engine.rs`, replace:

```rust
            log: open_log(),
        }
    }

```

with:

```rust
            log: open_log(),
        }
    }

    /// Whether the engine has never been set up here: the first launch, which shows the Welcome window.
    pub fn first_run(&self) -> bool {
        self.install.as_ref().is_ok_and(|install| !install.ever_installed())
    }

```

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust
        .inner_size(520.0, 600.0)
        .resizable(false)
```

with:

```rust
        .inner_size(520.0, 600.0)
        .resizable(false)
        .visible(false)
        .build()?;
    WebviewWindowBuilder::new(app, "welcome", WebviewUrl::App("welcome.html".into()))
        .title("Welcome to Voisynk")
        .inner_size(520.0, 560.0)
        .resizable(false)
```

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust
            }
            engine.start(&settings.device);
```

with:

```rust
            }
            // The first launch: setup starts with the engine, and the Welcome window shows it and the permissions.
            if engine.first_run() {
                show_and_focus(&handle, "welcome");
            }
            engine.start(&settings.device);
```

In `apps/desktop/src/app.css`, replace:

```css
.settings-soft { color: var(--text-soft); }
```

with:

```css
.settings-soft { color: var(--text-soft); }

/* Welcome */
.welcome-page h1 { font-size: 20px; margin: 4px 0 6px; }
.welcome-page progress { width: 100%; }
.welcome-actions { display: flex; gap: 8px; }
.welcome-done { display: flex; justify-content: flex-end; margin-top: 18px; }
```

Create `apps/desktop/src/reading/EngineActions.tsx`:

```tsx
import { commands } from "../tauri";
import type { EngineAction } from "./statusLine";

const BUTTONS: Record<EngineAction, { label: string; run: () => Promise<void> }> = {
  retry: { label: "Retry", run: commands.restartEngine },
  restart: { label: "Restart engine", run: commands.restartEngine },
  repair: { label: "Repair", run: commands.repairEngine },
  log: { label: "Show log", run: commands.showLog },
};

/** A button for each thing that can be done about the engine. */
export function EngineActions({ actions }: { actions: EngineAction[] }) {
  return (
    <>
      {actions.map((action) => (
        <button key={action} type="button" onClick={() => void BUTTONS[action].run()}>
          {BUTTONS[action].label}
        </button>
      ))}
    </>
  );
}
```

In `apps/desktop/src/reading/ReadingView.tsx`, replace:

```tsx
import { useEffect, useRef, useState } from "react";
import { commands } from "../tauri";
import { offersRestart, statusLine } from "./statusLine";
import { caretAt, clickedOffset, wordAround } from "./text";
```

with:

```tsx
import { useEffect, useRef, useState } from "react";
import { EngineActions } from "./EngineActions";
import { engineActions, statusLine } from "./statusLine";
import { caretAt, clickedOffset, wordAround } from "./text";
```

In `apps/desktop/src/reading/ReadingView.tsx`, replace:

```tsx
  const source = state.document?.speakable.source ?? reading.pending ?? "";
  // Speech is on its way: the engine is starting with text to read, the first words are being made, or the
  // reading moved ahead of what's ready.
```

with:

```tsx
  const source = state.document?.speakable.source ?? reading.pending ?? "";
  // Speech is on its way: the engine is starting (or being set up) with text to read, the first words are being made, or the
  // reading moved ahead of what's ready.
```

In `apps/desktop/src/reading/ReadingView.tsx`, replace:

```tsx
  // reading moved ahead of what's ready.
  const startingUp = engine.state === "starting" && reading.pending !== null;
  const waiting = startingUp || state.status === "loading" || state.status === "buffering";
```

with:

```tsx
  // reading moved ahead of what's ready.
  const startingUp = (engine.state === "starting" || engine.state === "installing") && reading.pending !== null;
  const waiting = startingUp || state.status === "loading" || state.status === "buffering";
```

In `apps/desktop/src/reading/ReadingView.tsx`, replace:

```tsx
  const playing = state.status === "playing" || state.status === "buffering";
  const engineDown = engine.state === "failed" || engine.state === "stopped";
  const problem = engineDown || reading.error !== null || state.error !== null;
```

with:

```tsx
  const playing = state.status === "playing" || state.status === "buffering";
  const engineDown = engine.state === "failed" || engine.state === "stopped" || engine.state === "installFailed";
  const problem = engineDown || reading.error !== null || state.error !== null;
```

In `apps/desktop/src/reading/ReadingView.tsx`, replace:

```tsx
  const problem = engineDown || reading.error !== null || state.error !== null;
  const restart = offersRestart(reading);
  return (
```

with:

```tsx
  const problem = engineDown || reading.error !== null || state.error !== null;
  return (
```

In `apps/desktop/src/reading/ReadingView.tsx`, replace:

```tsx
            {status}
            {restart && (
              <button type="button" onClick={() => void commands.restartEngine()}>
                Restart engine
              </button>
            )}
          </p>
```

with:

```tsx
            {status}
            <EngineActions actions={engineActions(reading)} />
          </p>
```

Create `apps/desktop/src/reading/setup.ts`:

```ts
import type { EngineStatus } from "../tauri";

type Installing = Extract<EngineStatus, { state: "installing" }>;

/** Bytes in whole megabytes, counted as Finder counts them (1 MB is 1,000,000 bytes). */
function wholeMegabytes(bytes: number): number {
  return Math.round(bytes / 1_000_000);
}

/** Bytes as whole megabytes, such as "330 MB". */
export function megabytes(bytes: number): string {
  return `${wholeMegabytes(bytes)} MB`;
}

/** How far the download is, in whole percent; null while the environment installs (uv reports no count). */
export function setupPercent(engine: Installing): number | null {
  return engine.step === "files" && engine.total > 0 ? Math.floor((engine.done * 100) / engine.total) : null;
}

/** Setup's step in words. */
export function setupStep(engine: Installing): string {
  if (engine.step === "environment") return "Installing the speech engine…";
  return `Downloading the voice: ${wholeMegabytes(engine.done)} of ${megabytes(engine.total)}`;
}

/** What the Welcome window says about the voice; `keys` are the two shortcuts' labels (null until settings load). */
export function welcomeLine(engine: EngineStatus, keys: { read: string; pick: string } | null): string {
  switch (engine.state) {
    case "installing":
      return setupStep(engine);
    case "starting":
      // The first start after setup is slow: macOS checks the newly installed libraries as they load.
      return "Starting the voice. The first time takes about a minute…";
    case "ready":
      return keys ? `Ready: select text anywhere and press ${keys.read}, or press ${keys.pick} to pick text from the screen.` : "Ready.";
    case "stopped":
      return "The speech engine is stopped.";
    case "installFailed":
    case "failed":
      return engine.error;
  }
}

/** What Settings says the engine is doing. */
export function engineSummary(engine: EngineStatus): string {
  if (engine.state === "installing") return setupStep(engine);
  if (engine.state === "installFailed") return "setup failed";
  return engine.state;
}
```

In `apps/desktop/src/reading/statusLine.ts`, replace:

```ts
import type { ReaderState } from "@voisynk/core";
import type { Reading } from "./useReading";
```

with:

```ts
import type { ReaderState } from "@voisynk/core";
import type { EngineStatus } from "../tauri";
import { setupPercent } from "./setup";
import type { Reading } from "./useReading";
```

In `apps/desktop/src/reading/statusLine.ts`, replace:

```ts

/** What the status line looks at. */
```

with:

```ts

/** What can be done about the engine: retry its setup, restart it, repair it (install it again), or open its log. */
export type EngineAction = "retry" | "restart" | "repair" | "log";

/** What the status line looks at. */
```

In `apps/desktop/src/reading/statusLine.ts`, replace:

```ts

/** The status line: problems (the engine first, then the text, then the Reader), else a word on a slow wait. */
export function statusLine(reading: Seen, slow: boolean): string | null {
```

with:

```ts

/** The status line: setup and problems (the engine first, then the text, then the Reader), else a word on a slow wait. */
export function statusLine(reading: Seen, slow: boolean): string | null {
```

In `apps/desktop/src/reading/statusLine.ts`, replace:

```ts
  const { engine, state, error } = reading;
  if (engine.state === "stopped") return "The speech engine is stopped.";
```

with:

```ts
  const { engine, state, error } = reading;
  if (engine.state === "installing") {
    const percent = setupPercent(engine);
    const doing = engine.update ? "Updating the voice" : "Voisynk is still setting up the voice";
    return percent === null ? `${doing}…` : `${doing} (${percent}%)…`;
  }
  if (engine.state === "installFailed") return engine.error;
  if (engine.state === "stopped") return "The speech engine is stopped.";
```

In `apps/desktop/src/reading/statusLine.ts`, replace:

```ts

/** Whether the status line offers "Restart engine": the engine is down, or up but not answering. */
export function offersRestart({ engine, error, state }: Seen): boolean {
  return engine.state === "stopped" || engine.state === "failed" || error === UNREACHABLE || state.error === UNREACHABLE;
}
```

with:

```ts

/** The buttons the status line offers: for a failed setup or engine, a stopped engine, or one that isn't answering. */
export function engineActions({ engine, error, state }: Seen): EngineAction[] {
  if (engine.state === "installFailed") return ["retry", "log"];
  if (engine.state === "failed") return ["restart", "repair", "log"];
  if (engine.state === "stopped" || error === UNREACHABLE || state.error === UNREACHABLE) return ["restart"];
  return [];
}
```

In `apps/desktop/src/reading/statusLine.ts`, replace:

```ts
  return [];
}
```

with:

```ts
  return [];
}

/** The buttons Settings offers: always a restart (Retry after a failed setup) and the log; Repair after a failure. */
export function settingsActions(engine: EngineStatus): EngineAction[] {
  if (engine.state === "installFailed") return ["retry", "log"];
  if (engine.state === "failed") return ["restart", "repair", "log"];
  return ["restart", "log"];
}
```

Create `apps/desktop/src/settings/PermissionList.tsx`:

```tsx
import { useEffect, useState } from "react";
import { commands, message, type Permissions } from "../tauri";

const PERMISSIONS: { code: string; label: string; granted: (p: Permissions) => boolean }[] = [
  { code: "accessibility", label: "Accessibility (read selected text)", granted: (p) => p.accessibility },
  { code: "screen-recording", label: "Screen Recording (pick from screen)", granted: (p) => p.screenRecording },
];

/** The two permissions, each with whether it's granted and a way into System Settings; checked again on focus. */
export function PermissionList() {
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    function refresh() {
      commands.permissions().then(
        (next) => {
          setPermissions(next);
          setProblem(null);
        },
        (err) => setProblem(message(err)),
      );
    }
    refresh();
    window.addEventListener("focus", refresh); // after granting one in System Settings
    return () => window.removeEventListener("focus", refresh);
  }, []);

  return (
    <>
      {PERMISSIONS.map(({ code, label, granted }) => {
        const yes = permissions ? granted(permissions) : undefined;
        return (
          <div className="settings-row" key={code}>
            <span>
              {yes === undefined ? (
                <span className="settings-soft">Checking…</span>
              ) : (
                <span role="img" aria-label={yes ? "Granted" : "Not granted"}>
                  {yes ? "✓" : "✗"}
                </span>
              )}{" "}
              {label}
            </span>
            {yes === false && (
              <button type="button" onClick={() => void commands.openPermissionSettings(code)}>
                Open Settings
              </button>
            )}
          </div>
        );
      })}
      {problem && (
        <p className="settings-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
```

Replace the contents of `apps/desktop/src/settings/SettingsWindow.tsx` with:

```tsx
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { EngineActions } from "../reading/EngineActions";
import { engineSummary } from "../reading/setup";
import { settingsActions } from "../reading/statusLine";
import { commands, message, type EngineStatus, type PanelPosition, type Settings, type Shortcuts } from "../tauri";
import { recordKey, shortcutLabel } from "./accelerator";
import { PermissionList } from "./PermissionList";

const POSITIONS: { value: PanelPosition; label: string }[] = [
  { value: "text", label: "Next to the text" },
  { value: "pointer", label: "Next to the pointer" },
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];

const SHORTCUTS: { key: keyof Shortcuts; label: string }[] = [
  { key: "readSelection", label: "Read selection" },
  { key: "pickFromScreen", label: "Pick from screen" },
];

/** Settings: the two shortcuts, where the engine runs, launch at login, and the permissions. */
export function SettingsWindow() {
  const [settings, setSettings] = useState<Settings | null>(null);
  // What's on screen, at once: two quick changes each build on the one before, not on the last render.
  const latest = useRef<Settings | null>(null);
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [recording, setRecording] = useState<keyof Shortcuts | null>(null);
  const recordingButton = useRef<HTMLButtonElement | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  function show(next: Settings) {
    latest.current = next;
    setSettings(next);
  }

  useEffect(() => {
    commands.getSettings().then(show, (err) => setProblem(`Couldn't load the settings: ${message(err)}`));
    void commands.engineStatus().then(setEngine);
    const stops = [
      listen<Settings>("settings-changed", (event) => show(event.payload)),
      listen<EngineStatus>("engine-status", (event) => setEngine(event.payload)),
    ];
    return () => {
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  function save(changes: Partial<Settings>) {
    if (!latest.current) return;
    const next = { ...latest.current, ...changes };
    show(next);
    setProblem(null);
    // On a rejection, "settings-changed" brings back what was saved.
    commands.updateSettings(next).then(show, (err) => setProblem(message(err)));
  }

  useEffect(() => {
    if (!recording) return;
    const stop = () => setRecording(null);
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      const recorded = recordKey(event);
      if (recorded.kind === "cancel") return stop();
      if (recorded.kind === "refused") return setRefusal(recorded.reason);
      if (recorded.kind === "wait" || !latest.current) return;
      stop();
      save({ shortcuts: { ...latest.current.shortcuts, [recording]: recorded.keys } });
    };
    // WebKit doesn't focus a button on a click, so the button's onBlur rarely fires: a click anywhere else ends it too.
    const onPointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node && recordingButton.current?.contains(event.target))) stop();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("blur", stop);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("blur", stop);
    };
  }, [recording]);

  if (!settings) {
    return problem ? (
      <div className="settings-page">
        <p className="settings-problem" role="alert">
          {problem}
        </p>
      </div>
    ) : null;
  }
  return (
    <div className="settings-page">
      <h2>Shortcuts</h2>
      {SHORTCUTS.map(({ key, label }) => (
        <div key={key}>
          <div className="settings-row">
            <span>{label}</span>
            <button
              type="button"
              ref={recording === key ? recordingButton : undefined}
              aria-pressed={recording === key}
              aria-label={
                recording === key
                  ? `${label} shortcut: press the keys, or Esc to cancel`
                  : `${label} shortcut, ${shortcutLabel(settings.shortcuts[key])}. Press to change`
              }
              onClick={() => {
                setRefusal(null);
                setRecording(key);
              }}
              onBlur={() => setRecording(null)}
            >
              {recording === key ? "Press the keys… (Esc cancels)" : shortcutLabel(settings.shortcuts[key])}
            </button>
          </div>
          {recording === key && refusal && (
            <p className="settings-problem settings-refusal" role="alert">
              {refusal}
            </p>
          )}
        </div>
      ))}

      <h2>Reading</h2>
      <div className="settings-row">
        <label>
          <input type="checkbox" checked={settings.autoplay} onChange={(e) => save({ autoplay: e.target.checked })} /> Start
          reading as soon as text is picked
        </label>
      </div>
      <div className="settings-row">
        <label htmlFor="panel-position">Show the panel</label>
        <select
          id="panel-position"
          value={settings.panelPosition}
          onChange={(e) => save({ panelPosition: e.target.value as PanelPosition })}
        >
          {POSITIONS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <h2>Speech engine</h2>
      <div className="settings-row">
        <label htmlFor="device">Runs on</label>
        <select id="device" value={settings.device} onChange={(e) => save({ device: e.target.value as Settings["device"] })}>
          <option value="auto">Auto</option>
          <option value="cpu">CPU</option>
          <option value="mps">Apple GPU</option>
        </select>
      </div>
      <div className="settings-row">
        <span>
          Status: {engineSummary(engine)}
          {(engine.state === "failed" || engine.state === "installFailed") && <span className="settings-problem"> · {engine.error}</span>}
        </span>
        <span className="welcome-actions">
          <EngineActions actions={settingsActions(engine)} />
        </span>
      </div>
      <div className="settings-row">
        <label>
          <input type="checkbox" checked={settings.launchAtLogin} onChange={(e) => save({ launchAtLogin: e.target.checked })} />{" "}
          Launch at login
        </label>
      </div>

      <h2>Permissions</h2>
      <PermissionList />
      {problem && (
        <p className="settings-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
```

In `apps/desktop/src/tauri.ts`, replace:

```ts

export type EngineStatus =
```

with:

```ts

/** Setup's steps: installing the engine's Python environment, then downloading its files. */
export type SetupStep = "environment" | "files";

export type EngineStatus =
```

In `apps/desktop/src/tauri.ts`, replace:

```ts
export type EngineStatus =
  | { state: "starting" }
```

with:

```ts
export type EngineStatus =
  /** Setting the engine up; for the files, `done` of `total` bytes. `update`: an earlier install existed. */
  | { state: "installing"; step: SetupStep; done: number; total: number; update: boolean }
  | { state: "installFailed"; error: string }
  | { state: "starting" }
```

In `apps/desktop/src/tauri.ts`, replace:

```ts
  engineStatus: () => invoke<EngineStatus>("engine_status"),
  restartEngine: () => invoke<void>("restart_engine"),
```

with:

```ts
  engineStatus: () => invoke<EngineStatus>("engine_status"),
  /** Restarts the engine, or retries a setup that failed. */
  restartEngine: () => invoke<void>("restart_engine"),
```

In `apps/desktop/src/tauri.ts`, replace:

```ts
  restartEngine: () => invoke<void>("restart_engine"),
  logNote: (text: string) => invoke<void>("log_note", { text }),
```

with:

```ts
  restartEngine: () => invoke<void>("restart_engine"),
  /** Installs the engine's environment again, then starts it. */
  repairEngine: () => invoke<void>("repair_engine"),
  /** Opens the engine log in Console. */
  showLog: () => invoke<void>("show_log"),
  logNote: (text: string) => invoke<void>("log_note", { text }),
```

Create `apps/desktop/src/welcome/Welcome.tsx`:

```tsx
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { EngineActions } from "../reading/EngineActions";
import { welcomeLine } from "../reading/setup";
import { engineActions } from "../reading/statusLine";
import { shortcutLabel } from "../settings/accelerator";
import { PermissionList } from "../settings/PermissionList";
import { commands, type EngineStatus, type Settings } from "../tauri";

/** The first launch: the voice being set up, and the two permissions to grant meanwhile. */
export function Welcome() {
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [settings, setSettings] = useState<Settings | null>(null);

  useEffect(() => {
    let live = true;
    // An event heard is at least as new as the first fetch's answer, which then mustn't overwrite it.
    let heard = false;
    const stops = [
      listen<EngineStatus>("engine-status", (event) => {
        heard = true;
        setEngine(event.payload);
      }),
      listen<Settings>("settings-changed", (event) => setSettings(event.payload)),
    ];
    // Listen first, then ask: a change in between is then heard rather than lost.
    void Promise.all(stops)
      .then(() => commands.engineStatus())
      .then((status) => live && !heard && setEngine(status));
    void commands.getSettings().then((saved) => live && setSettings(saved));
    return () => {
      live = false;
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  const keys = settings && {
    read: shortcutLabel(settings.shortcuts.readSelection),
    pick: shortcutLabel(settings.shortcuts.pickFromScreen),
  };
  const busy = engine.state === "installing" || engine.state === "starting";
  const problem = engine.state === "installFailed" || engine.state === "failed" || engine.state === "stopped";
  return (
    <div className="settings-page welcome-page">
      <h1>Welcome to Voisynk</h1>
      <p>Voisynk reads text from anywhere aloud, highlighting each word as it's spoken.</p>

      <h2>Setting up the voice</h2>
      {/* Always there, so a screen reader announces each step. */}
      <div role="status">
        <p className={problem ? "settings-problem" : undefined}>{welcomeLine(engine, keys)}</p>
      </div>
      {busy &&
        (engine.state === "installing" && engine.step === "files" ? (
          <progress value={engine.done} max={engine.total} aria-label="Download" />
        ) : (
          <progress aria-label="Setting up" />
        ))}
      {busy && <p className="settings-soft">This happens once. You can close this window: setup carries on.</p>}
      <div className="welcome-actions">
        <EngineActions actions={engineActions({ engine, error: null, state: { error: null } })} />
      </div>

      <h2>Permissions</h2>
      <p className="settings-soft">Voisynk needs these to read the text you select, and the text you pick on the screen.</p>
      <PermissionList />

      <div className="welcome-done">
        <button type="button" onClick={() => void getCurrentWindow().hide()}>
          {engine.state === "ready" ? "Done" : "Close"}
        </button>
      </div>
    </div>
  );
}
```

Create `apps/desktop/src/welcome/main.tsx`:

```tsx
import { createRoot } from "react-dom/client";
import { Welcome } from "./Welcome";

createRoot(document.getElementById("root")!).render(<Welcome />);
```

In `apps/desktop/vite.config.ts`, replace:

```ts
        settings: resolve(import.meta.dirname, "settings.html"),
      },
```

with:

```ts
        settings: resolve(import.meta.dirname, "settings.html"),
        welcome: resolve(import.meta.dirname, "welcome.html"),
      },
```

Create `apps/desktop/welcome.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Welcome to Voisynk</title>
    <link rel="stylesheet" href="/src/app.css" />
  </head>
  <body class="settings">
    <div id="root"></div>
    <script type="module" src="/src/welcome/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 4: Run the tests, the typecheck and the builds**

```bash
(cd apps/desktop && npx vitest run 2>&1 | grep 'Tests ' && npx tsc --noEmit && echo typecheck ok && npx vite build 2>&1 | grep welcome)
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E 'test result: ok. [1-9]|^warning')
```

Expected:

```text
Tests  42 passed (42)
```

then `typecheck ok`, two `dist/…welcome…` lines, and `test result: ok. 58 passed` with no warnings.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop
git commit -m "desktop: show setup and its problems everywhere, with Retry, Repair and Show log; a Welcome window on the first launch"
```

---

### Task 9: One capability per window, and the CSP

`build.rs` declares the app's own commands in an app manifest, so a window may call one only if its capability allows it (`allow-engine-status`, …). `default.json` becomes five capabilities, each listing just what its window calls: the picker, for one, gets `picker_done` and nothing else of the app's. Tauri generates a permission file per command into `permissions/autogenerated/`, which is ignored like `gen/`. A test pins each window's commands.

The built app gets a strict Content Security Policy: its own scripts and styles, images from itself or `data:`, and network and media only to the IPC and the engine on `127.0.0.1` (any port: it changes each launch). Tauri applies it only to the pages it serves itself, so `tauri dev`, which loads Vite's pages directly, is unaffected.

**Files:**
- Create: `apps/desktop/src-tauri/capabilities/{panel,reader,picker,settings,welcome}.json`
- Delete: `apps/desktop/src-tauri/capabilities/default.json`
- Modify: `apps/desktop/src-tauri/build.rs`, `apps/desktop/src-tauri/tauri.conf.json`, `apps/desktop/src-tauri/src/lib.rs`, `.gitignore`

- [ ] **Step 1: Write the failing test**

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust
    }

    #[test]
    fn opens_only_text_and_markdown_files() {
```

with:

```rust
    }

    /// The app's commands each window's capability allows (core:… permissions left out).
    fn allowed(capability: &str) -> Vec<String> {
        let json: serde_json::Value = serde_json::from_str(capability).unwrap();
        let permissions = json["permissions"].as_array().unwrap().iter().filter_map(|p| p.as_str());
        let mut commands: Vec<String> = permissions.filter_map(|p| p.strip_prefix("allow-")).map(|c| c.replace('-', "_")).collect();
        commands.sort();
        commands
    }

    #[test]
    fn each_window_may_call_only_the_commands_it_uses() {
        let reading = ["engine_status", "get_settings", "log_note", "repair_engine", "restart_engine", "show_log", "update_settings"];
        let with = |extra: &[&str]| {
            let mut all: Vec<String> = reading.iter().chain(extra).map(|c| c.to_string()).collect();
            all.sort();
            all
        };
        assert_eq!(allowed(include_str!("../capabilities/panel.json")), with(&["open_permission_settings"]));
        assert_eq!(allowed(include_str!("../capabilities/reader.json")), with(&["open_text_file"]));
        assert_eq!(allowed(include_str!("../capabilities/picker.json")), ["picker_done"]);
        let settings = allowed(include_str!("../capabilities/settings.json"));
        assert!(settings.contains(&"permissions".to_string()) && !settings.contains(&"picker_done".to_string()));
        let welcome = allowed(include_str!("../capabilities/welcome.json"));
        assert!(!welcome.contains(&"update_settings".to_string()) && !welcome.contains(&"open_text_file".to_string()));
    }

    #[test]
    fn opens_only_text_and_markdown_files() {
```

- [ ] **Step 2: Run it to see it fail**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E '^error')
```

Expected (the capability files don't exist yet):

```text
error: couldn't read `src/../capabilities/panel.json`: No such file or directory (os error 2)
error: couldn't read `src/../capabilities/picker.json`: No such file or directory (os error 2)
error: couldn't read `src/../capabilities/reader.json`: No such file or directory (os error 2)
error: couldn't read `src/../capabilities/settings.json`: No such file or directory (os error 2)
error: couldn't read `src/../capabilities/welcome.json`: No such file or directory (os error 2)
error: could not compile `voisynk-desktop` (lib test) due to 5 previous errors
```

- [ ] **Step 3: Declare the commands, split the capability, add the CSP**

In `.gitignore`, replace:

```text
apps/desktop/src-tauri/gen/
apps/desktop/dist/
```

with:

```text
apps/desktop/src-tauri/gen/
apps/desktop/src-tauri/permissions/autogenerated/
apps/desktop/dist/
```

In `apps/desktop/src-tauri/build.rs`, replace:

```rust
fn main() {
```

with:

```rust
// The app's own commands, declared so that each window's capability (capabilities/*.json) can allow only the ones
// it uses: a command no capability allows is refused.
const COMMANDS: &[&str] = &[
    "engine_status",
    "restart_engine",
    "repair_engine",
    "show_log",
    "log_note",
    "get_settings",
    "update_settings",
    "permissions",
    "open_permission_settings",
    "picker_done",
    "open_text_file",
];

fn main() {
```

In `apps/desktop/src-tauri/build.rs`, replace:

```rust
fn main() {
    tauri_build::build()
}
```

with:

```rust
fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)))
        .expect("failed to run the Tauri build script");
}
```

Delete `apps/desktop/src-tauri/capabilities/default.json`:

```bash
git rm apps/desktop/src-tauri/capabilities/default.json
```

Create `apps/desktop/src-tauri/capabilities/panel.json`:

```json
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "panel",
  "description": "The panel: reads the picked text, saves the voice and speed, and offers System Settings when a permission is missing.",
  "windows": [
    "panel"
  ],
  "permissions": [
    "core:default",
    "core:window:allow-hide",
    "core:window:allow-set-size",
    "core:window:allow-start-dragging",
    "allow-engine-status",
    "allow-restart-engine",
    "allow-repair-engine",
    "allow-show-log",
    "allow-log-note",
    "allow-get-settings",
    "allow-update-settings",
    "allow-open-permission-settings"
  ]
}
```

Create `apps/desktop/src-tauri/capabilities/picker.json`:

```json
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "picker",
  "description": "The screen picker: only answers with the box it picked.",
  "windows": [
    "picker"
  ],
  "permissions": [
    "core:default",
    "allow-picker-done"
  ]
}
```

Create `apps/desktop/src-tauri/capabilities/reader.json`:

```json
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "reader",
  "description": "The reader window: reads pasted text or a file picked in its Open… dialog.",
  "windows": [
    "reader"
  ],
  "permissions": [
    "core:default",
    "allow-engine-status",
    "allow-restart-engine",
    "allow-repair-engine",
    "allow-show-log",
    "allow-log-note",
    "allow-get-settings",
    "allow-update-settings",
    "allow-open-text-file"
  ]
}
```

Create `apps/desktop/src-tauri/capabilities/settings.json`:

```json
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "settings",
  "description": "Settings: the settings, the engine's status and controls, and the permissions.",
  "windows": [
    "settings"
  ],
  "permissions": [
    "core:default",
    "allow-engine-status",
    "allow-restart-engine",
    "allow-repair-engine",
    "allow-show-log",
    "allow-get-settings",
    "allow-update-settings",
    "allow-permissions",
    "allow-open-permission-settings"
  ]
}
```

Create `apps/desktop/src-tauri/capabilities/welcome.json`:

```json
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "welcome",
  "description": "The Welcome window: setup's progress and controls, and the permissions.",
  "windows": [
    "welcome"
  ],
  "permissions": [
    "core:default",
    "core:window:allow-hide",
    "allow-engine-status",
    "allow-restart-engine",
    "allow-repair-engine",
    "allow-show-log",
    "allow-get-settings",
    "allow-permissions",
    "allow-open-permission-settings"
  ]
}
```

In `apps/desktop/src-tauri/tauri.conf.json`, replace:

```json
    "windows": [],
    "security": { "csp": null }
  },
```

with:

```json
    "windows": [],
    "security": {
      "csp": {
        "default-src": "'self'",
        "script-src": "'self'",
        "style-src": "'self' 'unsafe-inline'",
        "img-src": "'self' data:",
        "connect-src": "'self' ipc: http://ipc.localhost http://127.0.0.1:*",
        "media-src": "'self' http://127.0.0.1:*"
      }
    }
  },
```

- [ ] **Step 4: Run the tests**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep 'test result: ok. [1-9]')
git status --short apps/desktop/src-tauri/permissions
```

Expected (and `git status` shows nothing: the generated permission files are ignored):

```text
test result: ok. 59 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.63s
```

- [ ] **Step 5: Commit**

```bash
git add .gitignore apps/desktop/src-tauri/build.rs apps/desktop/src-tauri/capabilities apps/desktop/src-tauri/tauri.conf.json apps/desktop/src-tauri/src/lib.rs
git commit -m "desktop: a strict CSP for the built app, and one capability per window allowing only the commands it calls"
```

---

### Task 10: `npm run package`

`scripts/package.sh` builds the app for Apple Silicon:
1. The helper: `swift build -c release --arch arm64`, copied to `src-tauri/binaries/voisynk-mac-aarch64-apple-darwin`.
2. uv 0.11.23, downloaded once and checked against its published sha256, to `src-tauri/binaries/uv-aarch64-apple-darwin`.
3. `tauri build --bundles app --config src-tauri/tauri.bundle.json`. The bundle settings (the two binaries, the catalog and the engine's six files as resources, macOS 15.2) live in their own file because Tauri checks every `externalBin` exists on any build, which would break `cargo test` and `tauri dev` on a fresh clone.
4. The `.dmg`, with `hdiutil`: Tauri's own dmg bundler scripts Finder and timed out in the prototype.

It refuses to run without `APPLE_SIGNING_IDENTITY`; `"-"` signs ad-hoc, with a warning. The version becomes 0.1.0. The README explains the certificate and the install. A test checks every bundled resource exists.

**Files:**
- Create: `apps/desktop/scripts/package.sh`, `apps/desktop/src-tauri/tauri.bundle.json`
- Modify: `apps/desktop/package.json`, `apps/desktop/src-tauri/Cargo.toml`, `apps/desktop/src-tauri/tauri.conf.json`, `apps/desktop/src-tauri/src/lib.rs`, `.gitignore`, `README.md`

- [ ] **Step 1: Write the failing test**

In `apps/desktop/src-tauri/src/lib.rs`, replace:

```rust
    #[test]
    fn opens_only_text_and_markdown_files() {
```

with:

```rust
    #[test]
    fn bundles_every_file_the_engine_runs_from() {
        let bundle: serde_json::Value = serde_json::from_str(include_str!("../tauri.bundle.json")).unwrap();
        let resources = bundle["bundle"]["resources"].as_object().unwrap();
        for (source, target) in resources {
            assert!(Path::new(env!("CARGO_MANIFEST_DIR")).join(source).is_file(), "{source} is missing");
            assert!(target.as_str().unwrap().starts_with("engines/"), "{target}");
        }
        for needed in ["engines/catalog.json", "engines/kokoro/server.py", "engines/kokoro/uv.lock", "engines/kokoro/.python-version"] {
            assert!(resources.values().any(|target| target == needed), "{needed} isn't bundled");
        }
    }

    #[test]
    fn opens_only_text_and_markdown_files() {
```

- [ ] **Step 2: Run it to see it fail**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E '^error')
```

Expected (`tauri.bundle.json` doesn't exist yet):

```text
error: couldn't read `src/../tauri.bundle.json`: No such file or directory (os error 2)
error: could not compile `voisynk-desktop` (lib test) due to 1 previous error
```

- [ ] **Step 3: The bundle settings, the script, the version and the README**

In `.gitignore`, replace:

```text
apps/desktop/src-tauri/permissions/autogenerated/
apps/desktop/dist/
```

with:

```text
apps/desktop/src-tauri/permissions/autogenerated/
apps/desktop/src-tauri/binaries/
apps/desktop/dist/
```

In `README.md`, replace:

```markdown

It needs [Rust](https://rustup.rs), [uv](https://docs.astral.sh/uv/) and Xcode's Swift. The app starts the speech engine itself. Its first start needs the internet to download the engine's packages; later starts don't.

```

with:

```markdown

It needs [Rust](https://rustup.rs), [uv](https://docs.astral.sh/uv/) and Xcode's Swift. The app sets the speech engine up and starts it itself. Its first start downloads Python, the engine's packages and the Kokoro model (about 1.2 GB) into `~/Library/Application Support/Voisynk Dev`, with a Welcome window showing the progress; later starts need no network.

```

In `README.md`, replace:

```markdown

Launch at login only works with a built app (`npx tauri build`, then run `src-tauri/target/release/voisynk-desktop`); turn it off before going back to `tauri dev`, as a dev build's login item opens blank windows.

```

with:

```markdown

Launch at login only works with a built app (below); turn it off before going back to `tauri dev`, as a dev build's login item opens blank windows.

```

In `README.md`, replace:

```markdown

`experiments/day3-timing/generate-all.sh` still generates audio ahead of time into `experiments/day3-timing/out/` (gitignored); the page no longer needs it.
```

with:

````markdown

### Building Voisynk.app

```bash
APPLE_SIGNING_IDENTITY="Voisynk Local" npm run package -w apps/desktop
```

This builds `Voisynk.app` and `Voisynk_0.1.0_aarch64.dmg` (Apple Silicon) in `apps/desktop/src-tauri/target/aarch64-apple-darwin/release/bundle/`, with the helper, a pinned `uv` and the engine's code inside the app. Install it by dragging Voisynk.app into Applications, and update it by dragging the new one over it: the settings, the installed engine and the speech cache live outside the app, and stay. On its first launch the app downloads the speech engine into `~/Library/Application Support/Voisynk` (about 1.2 GB) and works offline after that. uv's download cache, `~/Library/Caches/Voisynk/uv`, is safe to delete.

The app is signed with a certificate of your own, so that macOS keeps its Accessibility and Screen Recording permissions from one build to the next. Make it once, in Keychain Access:
1. Keychain Access → Certificate Assistant → Create a Certificate…
2. Name: `Voisynk Local`; Identity Type: Self-Signed Root; Certificate Type: Code Signing. Create.
3. Open the new certificate, and under Trust set Code Signing to Always Trust.

`APPLE_SIGNING_IDENTITY="-"` signs ad-hoc instead: the app works, but macOS asks for its permissions again after every update.

`experiments/day3-timing/generate-all.sh` still generates audio ahead of time into `experiments/day3-timing/out/` (gitignored); the page no longer needs it.
````

In `apps/desktop/package.json`, replace:

```json
  "private": true,
  "version": "0.0.0",
  "type": "module",
```

with:

```json
  "private": true,
  "version": "0.1.0",
  "type": "module",
```

In `apps/desktop/package.json`, replace:

```json
    "tauri": "tauri",
    "test": "vitest run",
```

with:

```json
    "tauri": "tauri",
    "package": "scripts/package.sh",
    "test": "vitest run",
```

Create `apps/desktop/scripts/package.sh`:

```bash
#!/usr/bin/env bash
# Builds Voisynk.app and its .dmg for Apple Silicon: the macOS helper, a pinned uv, then `tauri build` with the
# bundle settings (tauri.bundle.json: the helper and uv inside the app, the engine's code as resources), then the
# disk image.
#
# Needs APPLE_SIGNING_IDENTITY: "Voisynk Local" (the certificate the README makes), or "-" for an ad-hoc build.
# macOS ties Accessibility and Screen Recording to the signature, and an ad-hoc one changes with every build.
set -euo pipefail

UV_VERSION=0.11.23
UV_SHA256=71ef9de85db820749b3b12b7585624ee279e9c5afcbc6f8236bc3d628c4305b0
TARGET=aarch64-apple-darwin

desktop="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(cd "$desktop/../.." && pwd)"
binaries="$desktop/src-tauri/binaries"

if [ -z "${APPLE_SIGNING_IDENTITY:-}" ]; then
  echo "Set APPLE_SIGNING_IDENTITY to \"Voisynk Local\" (see the README), or to \"-\" for an ad-hoc build." >&2
  echo "An ad-hoc build loses its Accessibility and Screen Recording permissions every time it's replaced." >&2
  exit 1
fi
if [ "$APPLE_SIGNING_IDENTITY" = "-" ]; then
  echo "Ad-hoc signing: macOS will ask for the permissions again after each update." >&2
fi
mkdir -p "$binaries"

echo "── The macOS helper"
(cd "$repo/adapters/macos" && swift build -c release --arch arm64)
cp "$(cd "$repo/adapters/macos" && swift build -c release --arch arm64 --show-bin-path)/voisynk-mac" "$binaries/voisynk-mac-$TARGET"

echo "── uv $UV_VERSION"
archive="$binaries/uv-$UV_VERSION-$TARGET.tar.gz"
if [ ! -f "$archive" ] || [ "$(shasum -a 256 "$archive" | cut -d' ' -f1)" != "$UV_SHA256" ]; then
  /usr/bin/curl --location --fail --silent --show-error --output "$archive" \
    "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-$TARGET.tar.gz"
fi
if [ "$(shasum -a 256 "$archive" | cut -d' ' -f1)" != "$UV_SHA256" ]; then
  rm -f "$archive"
  echo "The uv download didn't match its checksum." >&2
  exit 1
fi
tar -xzf "$archive" -C "$binaries" --strip-components 1 "uv-$TARGET/uv"
mv "$binaries/uv" "$binaries/uv-$TARGET"

echo "── Voisynk.app"
cd "$desktop"
npx tauri build --target "$TARGET" --bundles app --config src-tauri/tauri.bundle.json

echo "── The disk image"
# hdiutil rather than Tauri's dmg bundler, which lays its window out by scripting Finder (and times out without
# the Automation permission). ditto keeps the app's signature intact.
bundle="$desktop/src-tauri/target/$TARGET/release/bundle"
version="$(node -p "require('$desktop/src-tauri/tauri.conf.json').version")"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
ditto "$bundle/macos/Voisynk.app" "$stage/Voisynk.app"
ln -s /Applications "$stage/Applications"
mkdir -p "$bundle/dmg"
dmg="$bundle/dmg/Voisynk_${version}_aarch64.dmg"
hdiutil create -volname Voisynk -srcfolder "$stage" -ov -format UDZO "$dmg" >/dev/null
echo "$dmg"
```

In `apps/desktop/src-tauri/Cargo.toml`, replace:

```toml
name = "voisynk-desktop"
version = "0.0.0"
description = "Voisynk: reads text from anywhere aloud, highlighting each word."
```

with:

```toml
name = "voisynk-desktop"
version = "0.1.0"
description = "Voisynk: reads text from anywhere aloud, highlighting each word."
```

Create `apps/desktop/src-tauri/tauri.bundle.json`:

```json
{
  "bundle": {
    "active": true,
    "targets": ["app"],
    "externalBin": ["binaries/voisynk-mac", "binaries/uv"],
    "resources": {
      "../../../adapters/speech/catalog.json": "engines/catalog.json",
      "../../../adapters/speech/kokoro/server.py": "engines/kokoro/server.py",
      "../../../adapters/speech/kokoro/kokoro_engine.py": "engines/kokoro/kokoro_engine.py",
      "../../../adapters/speech/kokoro/voices.txt": "engines/kokoro/voices.txt",
      "../../../adapters/speech/kokoro/pyproject.toml": "engines/kokoro/pyproject.toml",
      "../../../adapters/speech/kokoro/uv.lock": "engines/kokoro/uv.lock",
      "../../../adapters/speech/kokoro/.python-version": "engines/kokoro/.python-version"
    },
    "macOS": { "minimumSystemVersion": "15.2" }
  }
}
```

In `apps/desktop/src-tauri/tauri.conf.json`, replace:

```json
  "productName": "Voisynk",
  "version": "0.0.0",
  "identifier": "dev.voisynk.desktop",
```

with:

```json
  "productName": "Voisynk",
  "version": "0.1.0",
  "identifier": "dev.voisynk.desktop",
```

Make the script executable, and let npm record the new version in the lockfile:

```bash
chmod +x apps/desktop/scripts/package.sh
npm install --offline --no-audit --no-fund
```

- [ ] **Step 4: Run the tests, then package**

```bash
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep 'test result: ok. [1-9]')
```

Expected:

```text
test result: ok. 60 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.63s
```

Then build the app. Use `"Voisynk Local"` if the certificate exists already (README, "Building Voisynk.app"); otherwise `-` (ad-hoc) is enough to check the build. The first run downloads uv and builds in release mode, a few minutes:

```bash
APPLE_SIGNING_IDENTITY=- npm run package -w apps/desktop 2>&1 | tail -3
A=apps/desktop/src-tauri/target/aarch64-apple-darwin/release/bundle/macos/Voisynk.app
codesign --verify --deep --strict "$A" && echo signed ok
codesign -dv "$A" 2>&1 | grep -o 'flags=[^ ]*'
ls "$A/Contents/MacOS" "$A/Contents/Resources/engines/kokoro"
```

Expected: the last line of the build is the path of `Voisynk_0.1.0_aarch64.dmg`; `signed ok`; flags that include `runtime`; `MacOS` holds `uv`, `voisynk-desktop` and `voisynk-mac`; `engines/kokoro` holds `kokoro_engine.py`, `pyproject.toml`, `server.py`, `uv.lock` and `voices.txt` (and `.python-version`, which `ls -a` shows).

- [ ] **Step 5: Commit**

```bash
git add .gitignore README.md apps/desktop/package.json package-lock.json apps/desktop/scripts/package.sh apps/desktop/src-tauri/Cargo.toml apps/desktop/src-tauri/Cargo.lock apps/desktop/src-tauri/tauri.conf.json apps/desktop/src-tauri/tauri.bundle.json apps/desktop/src-tauri/src/lib.rs
git commit -m "desktop: npm run package builds a signed Voisynk.app and its .dmg, with the helper, a pinned uv and the engine inside"
```

---

### Task 11: Docs

The spec takes in what the prototype found (curl for downloads, `--compile-bytecode`, the slow first start, the bundle's seal, `tauri.bundle.json`, `hdiutil`, the CSP only in the built app, the measured sizes and times), and `TECHNICAL_DECISION.md` gets §23.

**Files:**
- Modify: `docs/superpowers/specs/2026-10-25-packaging-design.md`, `TECHNICAL_DECISION.md`

- [ ] **Step 1: The spec and §23**

In `TECHNICAL_DECISION.md`, replace:

```markdown
**Still open:** a new reading still waits behind the previous reading's piece in flight; text copied from some pages starts with U+FFFC (FINDINGS §7h). Packaging (no Python install), the cache's size and format, and reading quality are the next sub-projects.
```

with:

```markdown
**Still open:** a new reading still waits behind the previous reading's piece in flight; text copied from some pages starts with U+FFFC (FINDINGS §7h). Packaging (no Python install), the cache's size and format, and reading quality are the next sub-projects.

---

# 23. Packaging (2026-10-25)

Voisynk now installs from a `.dmg` (`npm run package -w apps/desktop`) and runs on an Apple Silicon Mac with no Python, no `uv` and no copy of the repository. Spec: `docs/superpowers/specs/2026-10-25-packaging-design.md`.

- **A small app, set up on first launch (closing the §20 question):** the app (61 MB; the `.dmg` 28 MB) carries the engine's code and `uv.lock`, the Swift helper and a pinned `uv`. Its first launch installs the engine into `~/Library/Application Support/Voisynk`: a Python that uv downloads, the locked packages, and the model and voices from one pinned Hugging Face revision, each file checked against its sha256. About 1.2 GB, under 4 minutes on the development Mac from an empty cache; offline after that. App updates stay small; the engine is set up again only when its `uv.lock` or file list changes (`installed.json` records both).
- **PyTorch stays (not ONNX):** the frozen-Python-vs-ONNX choice became "PyTorch, installed by uv", because the engine is downloaded once rather than shipped with every update, and the other models users may later choose between are PyTorch-only too. Running Kokoro on onnxruntime, still with misaki, is the likely route to Intel and older Macs.
- **An engine catalog** (`adapters/speech/catalog.json`) lists the engines, each with its own environment and files per platform (`macos-arm64`), ready for the model picker. Kokoro is the only entry.
- **The engine runs with its own Python** (`env/bin/python`), so a start never touches the network; the `uv run --offline` workaround from §22 is gone.
- **Signing:** a self-signed "Voisynk Local" certificate keeps macOS's Accessibility and Screen Recording grants across updates (an ad-hoc signature changes every build). Developer ID and notarization later need only another identity.
- **Lessons from the prototype:**
  - Python wrote `__pycache__` into the signed bundle's resources and broke its seal: the engine runs with `PYTHONDONTWRITEBYTECODE=1`, its packages' bytecode compiled at setup.
  - The first start after setup loads the model in about a minute (4 s later), as macOS checks the new libraries; the Welcome window says so.
  - Tauri's `.dmg` bundler scripts Finder and timed out; `hdiutil` makes the disk image.
  - Tauri checks `externalBin` on every build, so the bundle settings live in `tauri.bundle.json`, merged in only when packaging.
- **Tightened (from §22's review):** a strict CSP for the built app, one capability per window allowing only its own commands, and the reader's Open… dialog run from Rust.

**Still open:** Developer ID, notarization and auto-update for other people's Macs; Intel, Windows and Linux; the cache's size and format (C) and reading quality (D) are next.
```

Replace the contents of `docs/superpowers/specs/2026-10-25-packaging-design.md` with:

````markdown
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
````

- [ ] **Step 2: Commit**

```bash
git add docs/superpowers/specs/2026-10-25-packaging-design.md TECHNICAL_DECISION.md
git commit -m "docs: packaging in the spec (updated from the prototype) and TECHNICAL_DECISION §23"
```

---

### Task 12: The user verifies

No code. The person who asked for packaging runs through the spec's "Verification" list, and says what doesn't work. Fixes go in as their own commits, each with a test where one is possible.

First, once: make the "Voisynk Local" certificate (README, "Building Voisynk.app"), then build with it:

```bash
APPLE_SIGNING_IDENTITY="Voisynk Local" npm run package -w apps/desktop
```

Quit any other Voisynk (a `tauri dev` copy too: two copies fight over the shortcuts) before installing.

The list, in short:
1. **A clean install:** in a second macOS user account (or with `~/Library/Application Support/Voisynk` and `~/Library/Caches/Voisynk` moved aside), install from the `.dmg`, watch the Welcome window through setup and the first start, grant both permissions, and read a selection and a screen pick.
2. **Interrupted setup:** Wi-Fi off during the download: the message names the host; Wi-Fi on, Retry: the download continues rather than starting over.
3. **Offline after setup:** Wi-Fi off, quit, relaunch, and read with each of the six voices.
4. **An update:** rebuild with any code change and drag it over the installed app: the permissions, the settings and the engine survive, with no setup.
5. **An engine update:** change one pin in `uv.lock`, rebuild and replace: only the environment is installed again ("Updating the voice…"), no download.
6. **Repair:** delete `~/Library/Application Support/Voisynk/python`, see the start fail, press Repair: it reads again.
7. **Tightening:** the reader's Open… works, and every window works in the installed app. Under `tauri dev`, in the panel's Web Inspector, `window.__TAURI_INTERNALS__.invoke("picker_done", { rect: null })` is refused.
8. **Launch at login** from the installed app.
