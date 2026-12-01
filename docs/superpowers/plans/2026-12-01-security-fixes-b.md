# Security fixes B Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Start the engine's Python and uv with macOS responsibility disclaimed, so code planted in the writable data folder can't use Voisynk's Accessibility and Screen Recording grants.

**Architecture:** The helper `voisynk-mac` gets a mode, `run-disclaimed <program> [args…]`. It calls `posix_spawn` with `responsibility_spawnattrs_setdisclaim` and `POSIX_SPAWN_SETEXEC`, and so becomes the program, keeping the same pid. The app's `engine_command` and `uv_sync` run `<helper> run-disclaimed <python|uv> …`, with the helper's path carried in `Install`, as uv's is.

**Tech Stack:** Swift 6 (SwiftPM, `adapters/macos`), Rust (Tauri app, `apps/desktop/src-tauri`).

Spec: `docs/superpowers/specs/2026-12-01-security-fixes-b-design.md`.

Worktree: `/Users/usmansalami/projects/voisynk/.worktrees/security-fixes-b`, branch `feature/security-fixes-b`. Commit messages have **no** Co-Authored-By trailer.

---

### Task 1: The helper's `run-disclaimed` mode (Swift)

**Files:**
- Create: `adapters/macos/Sources/VoisynkMacCore/Disclaimed.swift` (pure argument handling)
- Create: `adapters/macos/Sources/voisynk-mac/RunDisclaimed.swift` (the spawn)
- Modify: `adapters/macos/Sources/voisynk-mac/VoisynkMac.swift` (the header comment and the `switch` in `main`)
- Modify: `adapters/macos/Package.swift` (the comment listing the modes)
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/DisclaimedTests.swift`

- [ ] **Step 1: Write the failing test** in `DisclaimedTests.swift`:

```swift
import XCTest
@testable import VoisynkMacCore

final class DisclaimedTests: XCTestCase {
    func testTakesTheProgramAndItsArguments() throws {
        XCTAssertEqual(try disclaimedCommand(["/env/bin/python", "server.py", "--port", "0"]), ["/env/bin/python", "server.py", "--port", "0"])
        XCTAssertEqual(try disclaimedCommand(["/App/MacOS/uv"]), ["/App/MacOS/uv"])
    }

    func testRefusesNoProgramOrARelativeOne() {
        XCTAssertThrowsError(try disclaimedCommand([]))
        XCTAssertThrowsError(try disclaimedCommand(["python", "server.py"])) // not looked up on PATH
        XCTAssertThrowsError(try disclaimedCommand([""]))
    }
}
```

- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd adapters/macos && swift test --filter DisclaimedTests 2>&1 | tail -5`. Expected: FAIL, because `disclaimedCommand` isn't defined.

- [ ] **Step 3: Write the pure part** in `VoisynkMacCore/Disclaimed.swift`:

```swift
/// The program and arguments of `voisynk-mac run-disclaimed <program> [arguments…]`: the program by its absolute path
/// (never looked up on PATH), then its arguments as given.
public func disclaimedCommand(_ args: [String]) throws -> [String] {
    guard let program = args.first, program.hasPrefix("/") else {
        throw Failure("Usage: voisynk-mac run-disclaimed /path/to/program [arguments…]")
    }
    return args
}
```

- [ ] **Step 4: Write the spawn** in `voisynk-mac/RunDisclaimed.swift`:

```swift
import Darwin
import VoisynkMacCore

/// libSystem's, not in the public headers: whether a process spawned with `attrs` is responsible for itself, rather
/// than counted as part of the app that started it, so it doesn't get that app's Accessibility and Screen Recording.
@_silgen_name("responsibility_spawnattrs_setdisclaim")
private func responsibility_spawnattrs_setdisclaim(_ attrs: UnsafeMutablePointer<posix_spawnattr_t?>, _ disclaim: Int32) -> Int32

/// Become `command` (`posix_spawn` with POSIX_SPAWN_SETEXEC: the same process, its files, environment, folder and
/// process group), responsible for itself. The app starts the engine's Python and uv this way: they run from the data
/// folder, which any program of the user's can write to, so they mustn't get Voisynk's permissions. They start as a
/// fresh process would, with no signal blocked and every signal's default action. Returns only if that failed.
func runDisclaimed(_ args: [String]) throws -> Never {
    let command = try disclaimedCommand(args)
    var attrs: posix_spawnattr_t?
    posix_spawnattr_init(&attrs)
    defer { posix_spawnattr_destroy(&attrs) }
    guard responsibility_spawnattrs_setdisclaim(&attrs, 1) == 0 else {
        throw Failure("Couldn't start \(command[0]) on its own: \(String(cString: strerror(errno)))")
    }
    var none = sigset_t(), all = sigset_t()
    sigemptyset(&none)
    sigfillset(&all)
    posix_spawnattr_setsigmask(&attrs, &none)
    posix_spawnattr_setsigdefault(&attrs, &all)
    posix_spawnattr_setflags(&attrs, Int16(POSIX_SPAWN_SETEXEC | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF))
    var argv = command.map { strdup($0) } + [nil]
    let status = posix_spawn(nil, command[0], nil, &attrs, &argv, environ)
    throw Failure("Couldn't start \(command[0]): \(String(cString: strerror(status)))")
}
```

  If Swift 6 strict concurrency or the types complain, fix the declarations; keep the behaviour. For example, `posix_spawnattr_t` is `UnsafeMutableRawPointer?` on Darwin, and `environ` may need `@preconcurrency import Darwin` or a local `extern`. Read `Package.swift`'s settings first.

- [ ] **Step 5: Wire it into `main`.** In `VoisynkMac.swift`, add a case to the `switch`:

```swift
            case "run-disclaimed":
                do {
                    try runDisclaimed(Array(args.dropFirst()))
                } catch let failure as Failure {
                    // Not JSON on stdout: that's the program's own output (the engine's log), which the app reads.
                    FileHandle.standardError.write(Data("voisynk-mac: \(failure.error)\n".utf8))
                    exit(127)
                }
```

  Add `run-disclaimed` to the usage message in `default:`. Add a line to the header comment:

```swift
//   voisynk-mac run-disclaimed <program> [args…]   becomes <program>, without Voisynk's permissions (the app starts
//                                                  the engine's Python and uv this way)
```

  Add `run-disclaimed` to `Package.swift`'s comment that lists the modes.

- [ ] **Step 6: Run the tests and check the real behaviour by hand.**

```bash
cd adapters/macos && swift test 2>&1 | tail -3 && swift build -c release 2>&1 | tail -1
H=$PWD/.build/release/voisynk-mac
$H permissions                                  # whatever this shell's app holds
$H run-disclaimed "$H" permissions              # expected: {"accessibility":false,"screenRecording":false}
$H run-disclaimed /bin/sh -c 'echo $$; kill -0 $PPID && echo parent-alive'   # prints a pid
$H run-disclaimed relative; echo "exit $?"      # expected: a line on stderr, exit 127
$H run-disclaimed /nonexistent; echo "exit $?"  # expected: a line on stderr, exit 127
```

  Expected: all tests pass, and the disclaimed `permissions` reports false and false. Report what the direct `permissions` printed.

- [ ] **Step 7: Commit.**

```bash
git add adapters/macos
git commit -m "feat(helper): run-disclaimed, which becomes a program without Voisynk's permissions

posix_spawn with responsibility disclaimed and POSIX_SPAWN_SETEXEC: the same process, responsible for itself, so it
doesn't get Voisynk's Accessibility and Screen Recording (scan F2)."
```

---

### Task 2: The app starts the engine and uv through it (Rust)

**Files:**
- Modify: `apps/desktop/src-tauri/src/setup.rs`:
  - the `Install` struct (line 26), adding `helper`;
  - `Install::new` (line 103);
  - `uv_sync` (line 267);
  - `sync` (line 333): its helper error, like uv's.
- Modify: `apps/desktop/src-tauri/src/engine.rs`:
  - `engine_command` (line 644);
  - its caller in `spawn` (line 446): no helper, no start;
  - the test fixture `install()` (line 830).
- Modify: every other `Install { … }` literal and `Paths { … }` fixture the compiler points at (`setup.rs` tests at lines 478 and 841, `prepare.rs` line 250).
- Test: the `tests` modules of `engine.rs` and `setup.rs`, and a new test of the real helper (see Step 5).

- [ ] **Step 1: Update the existing tests to what's wanted, so they fail.**
  - In `engine.rs`, the fixture gets `helper: Ok(PathBuf::from("/App/MacOS/voisynk-mac")),`.
  - In `runs_the_installed_engine_with_its_own_python`, the program becomes `/App/MacOS/voisynk-mac`, and the arguments start with `"run-disclaimed", "/Data/engines/kokoro/env/bin/python",` before the same list. The working folder and environment stay as they are.
  - Rename the test to `runs_the_installed_engine_with_its_own_python_without_the_apps_permissions`.
  - In `setup.rs`, find the test at line 554 that inspects `uv_sync` and do the same: program = the fixture's helper, then `run-disclaimed`, then the uv path, then uv's arguments as before.
  - Add tests that, with `helper: Err("Part of Voisynk is missing. Install Voisynk again.".into())`:
    - `sync` stops with that error before running anything. Use the existing recording `Host`, and assert it never ran a command.
    - The engine doesn't start. If `spawn` can't be reached in a test because it needs an `AppHandle`, make `engine_command` return `Result<Command, String>`, test that it returns `Err` with the helper's message, and map that `Err` in `spawn` exactly like a failed spawn, with the helper's message as `shown`.

- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E "^test result|FAILED|error\[" | head`. Expected: compile errors or failures.

- [ ] **Step 3: Implement.** In `Install`:

```rust
    /// The macOS helper, which starts the engine's Python and uv without Voisynk's permissions (`run-disclaimed`).
    pub helper: Result<PathBuf, String>,
```

  `Install::new` sets `helper: paths.helper.clone(),`.

  Add one function in `setup.rs`, used by both callers:

```rust
/// `program` started by the helper without Voisynk's permissions (`voisynk-mac run-disclaimed`): the engine's Python
/// and uv run from the data folder, which any program of the user's can write to, so code put there mustn't get
/// Voisynk's Accessibility and Screen Recording. The helper becomes the program: the same process, as if started here.
pub fn disclaimed(helper: &Path, program: &Path) -> Command {
    let mut command = Command::new(helper);
    command.arg("run-disclaimed").arg(program);
    command
}
```

  `uv_sync(install, uv, env)` becomes `uv_sync(install, helper, uv, env)`, starting with `let mut command = disclaimed(helper, uv);`. Everything else in it stays. In `sync`, next to `let uv = …`:

```rust
            let helper = install.helper.clone().map_err(|err| Stop::Failed(Failure::new(&err, format!("No helper to run uv: {err}"))))?;
```

  `engine_command` starts with `disclaimed(helper, &install.interpreter())` instead of `Command::new(install.interpreter())`, so it takes the helper as a parameter, or returns `Result` (see Step 1). Everything else in it stays: the arguments, environment, folder, pipes and `process_group(0)`. Update its doc comment with one short sentence on why.

  In `spawn`, no helper means the same path as a failed spawn: the same `Kind::EngineStart` problem, with the helper's error as what the windows say. Read the existing `map_err` and follow it.

  Check every other place a Python from the data folder, or uv, is started outside tests. That's `grep -n "Command::new" src/*.rs`; there should be none besides these two. Report it.

- [ ] **Step 4: Run all the Rust tests.** Run `cargo test 2>&1 | grep -E "^test result|FAILED|panicked"`. Expected: all pass.

- [ ] **Step 5: Add a test of the real thing,** in `engine.rs` `tests`:

```rust
    /// The real helper (built by `swift build -c release` in adapters/macos), asked through `run-disclaimed` what
    /// it's allowed: nothing, whatever the app (here, whatever ran the tests) holds. And it stays the same process.
    #[test]
    fn the_engine_runs_without_the_apps_permissions() {
        let helper = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../adapters/macos/.build/release/voisynk-mac");
        if !helper.is_file() {
            eprintln!("skipped: no helper at {} (swift build -c release in adapters/macos)", helper.display());
            return;
        }
        let asked = crate::setup::disclaimed(&helper, &helper).arg("permissions").output().unwrap();
        assert_eq!(String::from_utf8_lossy(&asked.stdout).trim(), r#"{"accessibility":false,"screenRecording":false}"#);
        let child = crate::setup::disclaimed(&helper, Path::new("/bin/sh")).args(["-c", "echo $$"]).stdout(Stdio::piped()).spawn().unwrap();
        let pid = child.id();
        let out = child.wait_with_output().unwrap();
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), pid.to_string());
    }
```

  Match the helper's real JSON for `permissions`: read its encoder and key order, or compare the parsed JSON instead of the string. Run it, and confirm it ran, not skipped: `cargo test the_engine_runs_without -- --nocapture`.

- [ ] **Step 6: Commit.**

```bash
git add apps/desktop/src-tauri
git commit -m "fix(app): start the engine's Python and uv without Voisynk's permissions

Through the helper's run-disclaimed: they run from the data folder, which any program of the user's can write to,
so code put there no longer gets Voisynk's Accessibility and Screen Recording. No helper, no start (scan F2)."
```

---

### Task 3: Checks and the decision log (controller)

- [ ] Run all suites, with counts before and after: `npm test`, `npm run typecheck`, the engine's `unittest`, `cargo test`, `swift test`, and `cargo build --release`.
- [ ] Have the user check on the Mac, in the dev app:
  - reading works;
  - setup through uv's step works, with a voice re-downloaded and `installed.json` moved aside;
  - while the engine runs, its pid is checked with a short script that asks macOS from inside that environment's Python. Run the same check through `run-disclaimed`, the way the app now starts the engine; it should report false and false.
- [ ] Add to decision log §42, or a new §43, for B: what, why, the checks, and that the release build's signed helper is checked again in the clean-Mac test. Commit.
