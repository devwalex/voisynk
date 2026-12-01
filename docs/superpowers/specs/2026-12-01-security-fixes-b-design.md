# Security fixes B: the engine doesn't get Voisynk's permissions

Launch list #12, part 2, B. This fixes Claude Security scan finding F2 (MEDIUM; decision log §42).

## The problem

Voisynk starts the engine's Python (`engine.rs` `engine_command`) and uv (`setup.rs` `uv_sync`, for setup and for an update prepared ahead) as direct children. Both run from `~/Library/Application Support/Voisynk`: the environment's `bin/python` with its site-packages, uv's Python in `python/`, and uv itself when it runs Python from there. Any program the user runs can write to that folder, without any permission.

macOS counts a child as part of the app that started it, the "responsible" app, and gives it that app's grants. So code planted there (a `.pth` file, a changed package) would run at the next engine start with **Voisynk's Accessibility and Screen Recording**, with no prompt.

**Checked on this Mac (2026-12-01).** A process holding both grants started the engine's Python, which asked macOS (`AXIsProcessTrusted`, `CGPreflightScreenCaptureAccess`):

| Started | Accessibility | Screen Recording |
|---|---|---|
| directly | true | true |
| `posix_spawn` with responsibility disclaimed | false | false |
| the same, with `POSIX_SPAWN_SETEXEC` (the launcher becomes the program) | false | false |

## The fix

Start them with responsibility **disclaimed** (`responsibility_spawnattrs_setdisclaim`), so macOS counts them as their own program, without Voisynk's grants. Neither needs a grant: the engine reads and writes only its own folders in `~/Library`, and talks to the app on 127.0.0.1. uv downloads, and writes the data folder.

Rust's `std::process::Command` can't set that attribute. So the launch goes through the helper Voisynk already ships, `voisynk-mac`, which is signed and inside the app, and found by `paths.rs` in both the app and development:

- **The helper's new mode: `voisynk-mac run-disclaimed <program> [arguments…]`.**
  - `<program>` is an absolute path.
  - The helper calls `posix_spawn` with responsibility disclaimed and `POSIX_SPAWN_SETEXEC`, so it **becomes** the program. That keeps the same process, so the app's `Child`, process group, pipes, `--exit-with`, stopping and restarts don't change.
  - The program starts with an empty signal mask and default signal handling (`POSIX_SPAWN_SETSIGMASK`, `POSIX_SPAWN_SETSIGDEF`), as a fresh process would. Only the standard input, output and error pass through (`POSIX_SPAWN_CLOEXEC_DEFAULT`), so no other open file of the app reaches code from the data folder; the environment and the working folder pass through as they are.
  - If it can't (a bad argument, or the spawn fails), it writes one plain line to stderr and exits 127. The app then sees an engine (or uv) that ended at once, and says so as it does today.
- **The engine:** `engine_command` runs `<helper> run-disclaimed <python> <the same arguments>`. The environment variables and the working folder stay the same.
- **uv:** `uv_sync` runs `<helper> run-disclaimed <uv> <the same arguments>`. That covers setup and an update prepared ahead, both of which use `sync`.
- **The helper's path:** `Install` gets `helper: Result<PathBuf, String>` from `paths.helper`, as it has `uv`.
  - With no helper, nothing is started.
  - uv's step fails as it does with no uv. The windows say the helper's error, which is plain in the app ("Part of Voisynk is missing. Install Voisynk again."), and how to build it in development.
  - The engine fails to start with that error.
  - **There's no fallback to a direct start**, which would quietly reopen this.

The helper's other modes (selection, capture-text, permissions, highlight) need the grants, and keep them: it's still started directly by the app.

## What doesn't change

Reading, highlighting, the panel, setup, updates prepared ahead, the log, problem reports, stopping, and the restart after a crash. What the user sees doesn't change either: the engine never asked for a grant. If it ever reached for a protected place, such as Documents, macOS would ask on behalf of its own program, not grant it quietly through Voisynk.

## Checks

- **Swift:** the argument handling of `run-disclaimed` (no program, a relative path), as a pure function in `VoisynkMacCore`.
- **Rust:**
  - `engine_command` and `uv_sync` run the helper with `run-disclaimed`, the program, and then the same arguments, environment and working folder as before.
  - With no helper, neither starts, and the error is the helper's.
- **The real thing** (Rust, using the built helper):
  - `voisynk-mac run-disclaimed <voisynk-mac> permissions` reports `accessibility: false, screenRecording: false`.
  - It also checks that the process kept its pid (`SETEXEC`).
  - The test is skipped, and says so, when the helper isn't built.
- **All suites,** before and after.
- **The user's Mac check:**
  - in the dev app, reading works, and a voice download (setup through uv's step) works;
  - the engine's Python, asked directly, has neither grant.
