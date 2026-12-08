# Fixes from the first clean-Mac test Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chrome's first reading is highlighted in Chrome; when pick from screen's helper is stopped, the log says which step it was on.

**Architecture:**
- In Swift (adapters/macos): `locate` waits for Chromium even when it refuses the switches, and `capture-text` writes its progress to stderr, with the line formats in VoisynkMacCore.
- In Rust (apps/desktop/src-tauri/src/helper.rs): a helper stopped at the time limit has the end of its stderr added to its error.

**Tech Stack:** Swift 6 (SwiftPM, `swift test`), Rust (Tauri 2).

Spec: `docs/superpowers/specs/2026-12-08-friend-test-fixes-design.md`. Worktree: `/Users/usmansalami/projects/voisynk/.worktrees/friend-test-fixes`, branch `feature/friend-test-fixes`. Commit messages have **no** Co-Authored-By trailer.

---

### Task 1: Chrome, wait even when the switches are refused (Swift)

**Files:** Modify `adapters/macos/Sources/voisynk-mac/Locate.swift` (`locate`, about lines 192–227).

- [ ] **Step 1: Implement.**
  - After the `for name in switches` loop, if no switch was accepted (every entry in `tried` is "… refused"), poll for up to `switchWait`:

```swift
    if tried.allSatisfy({ $0.hasSuffix("refused") }) {
        // Refused, but asked: Chrome builds its tree by itself a moment after an assistive app asks (it placed the same
        // text 26 s later in the clean-Mac test). Wait for it as after a switch that was accepted.
        let deadline = Date(timeIntervalSinceNow: switchWait)
        repeat {
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.25))
            if case let .found(located) = attempt() { return (.found(located), nil) }
        } while Date() < deadline
        tried.append("waited \(Int(switchWait)) s, still not placed")
    }
```

  - Update `locate`'s doc comment to say so.
  - This code reads the Accessibility tree of a live app, so it has no unit test, as before. It's checked on the Mac.

- [ ] **Step 2: Build.** Run `cd adapters/macos && swift build -c release 2>&1 | tail -3` and `swift test 2>&1 | tail -3` (baseline 147 tests).

- [ ] **Step 3: Commit:** `fix(highlight): wait for Chrome's tree even when it refuses the switches (it builds it once asked)`.

### Task 2: capture-text reports its progress (Swift)

**Files:**
- Create: `adapters/macos/Sources/VoisynkMacCore/Progress.swift` and `adapters/macos/Tests/…/ProgressTests.swift` (follow the existing test target's folder and style, for example `DisclaimedTests.swift`).
- Modify: `adapters/macos/Sources/voisynk-mac/VoisynkMac.swift` (`captureText`, about line 166).

- [ ] **Step 1: Write the failing tests** for the pure line formats:

```swift
/// capture-text's progress, for stderr: sizes and seconds only, never the text (the app adds the last lines to the log
/// when it stops a helper that didn't answer, so the log says which step it waited on).
public enum CaptureProgress {
    public static func taking(width: Double, height: Double) -> String        // "capture-text: taking the picture (400×120 pt)"
    public static func took(seconds: Double, pixelsWide: Int, pixelsHigh: Int) -> String  // "capture-text: took the picture in 0.31 s (800×240 px)"
    public static let recognising = "capture-text: recognising the text"
    public static func recognised(lines: Int, seconds: Double) -> String   // "capture-text: recognised 3 lines in 0.52 s" ("1 line")
}
```

  - Seconds have two decimals. Sizes are whole numbers.

- [ ] **Step 2: Run and see them fail.** Then implement them, and see them pass.

- [ ] **Step 3: Use them in `captureText`.**
  - Write each line to stderr with `FileHandle.standardError.write(Data((line + "\n").utf8))`: before the capture, after it (the image's `width`/`height` in pixels), before recognition, and after it (the number of recognised lines or observations the result holds; read `Recognize.swift` and `CaptureResult` to count them).
  - Time each step with `Date()` or `ContinuousClock`.
  - stdout stays only the JSON answer.

- [ ] **Step 4:** `swift build -c release` and `swift test` (147 plus the new tests). Then check by hand that a real run prints the lines:

```
.build/release/voisynk-mac capture-text --rect 0,0,200,100
```

  - Its stderr shows the lines, if this terminal has Screen Recording. If it lacks the permission, it fails fast with the permission error, and the lines don't print; that's fine, so say so.

- [ ] **Step 5: Commit:** `feat(helper): capture-text says each step on stderr (sizes and times, never text)`.

### Task 3: a stopped helper's last words reach the log (Rust)

**Files:** Modify `apps/desktop/src-tauri/src/helper.rs` (`attempt`, about lines 148–180; tests in its `tests` module).

- [ ] **Step 1: Write the failing test.**
  - Make the limit a parameter: `fn attempt_within<T>(path, args, limit: Duration)`, with `attempt` calling it with `TIME_LIMIT`.
  - Test with a stand-in helper. Look at how the existing tests in `helper.rs` or `prepare.rs` write a temporary shell script, and do the same. The script `echo 'capture-text: taking the picture (10×10 pt)' >&2; echo 'capture-text: took the picture in 0.10 s (20×20 px)' >&2; echo 'capture-text: recognising the text' >&2; sleep 30`, run with a limit of 1 s:
    - returns `HelperError::Failed` whose error starts with "The macOS helper didn't answer within 1 s, so it was stopped";
    - contains "Its last words:" and "recognising the text";
    - returns in under 5 s.
  - A second test: a stand-in that writes nothing and sleeps gives the message without "Its last words".

- [ ] **Step 2: Implement.**
  - On the limit: kill the child, wait for it, then `stderr.join()`, which finishes once the pipe closes, and keep the last `STDERR_LINES` non-empty lines.
  - With no lines, the message is exactly as today, with the limit's seconds.
  - A helper's child process could hold the pipe open, so don't let the join block for long. If that's a real risk here, bound it (for example, join on a thread with a 1 s wait). Read `collect` and decide; say what you chose.

- [ ] **Step 3: Run all Rust tests** (baseline 230; `engine::tests::knows_whether_a_connection_opens` is occasionally flaky, so rerun once if it fails) and `cargo build --release`. `cargo build` gives 0 warnings.

- [ ] **Step 4: Commit:** `fix(helper): a helper stopped at the limit leaves its last stderr lines in the log`.

### Task 4: Checks and the decision log (controller)

- [ ] All suites. Decision log §49. The user's Mac check, then the friend's.

### Task 5: Recognition with a time budget and a fallback, and `check-recognition` (Swift)

(Added after the friend's second log; the spec's section 3.) Baseline: Swift 152.

**Files:**
- Modify: `adapters/macos/Sources/VoisynkMacCore/Recognize.swift`: `recognizeText(in:area:)` gains parameters `level: VNRequestTextRecognitionLevel = .accurate, correction: Bool = true`, so existing callers are unchanged.
- Create: `adapters/macos/Sources/VoisynkMacCore/Within.swift`, with tests.
- Modify: `adapters/macos/Sources/VoisynkMacCore/Progress.swift` and its tests: the mode in `recognising` and `recognised`, plus a new `fallingBack(after:)` line.
- Modify: `adapters/macos/Sources/voisynk-mac/VoisynkMac.swift`: `captureText`, and a new `check-recognition` case in the switch and in the usage text and header comment.

- [ ] **Step 1: The budget runner, test first:**

```swift
/// Runs `work` on a thread of its own and waits for it at most `seconds`: its result, or nil if it hasn't finished. A
/// `work` that never returns is left running (Vision's perform can't be interrupted); a one-shot helper exits after
/// answering, which ends it.
public func within<T>(_ seconds: TimeInterval, _ work: @escaping @Sendable () throws -> T) -> Result<T, Error>?
```

  - Implement it with a `Thread` (or `DispatchQueue.global().async`) and a `DispatchSemaphore` waited on with a timeout. The result lives in a lock-protected box (Swift 6 concurrency checking: make it compile cleanly, for example with `@unchecked Sendable` and an `NSLock`).
  - **Tests:**
    - a quick closure returns `.success`;
    - a closure that throws returns `.failure`;
    - a closure that sleeps 2 s, with a 0.2 s budget, returns nil within about 0.5 s.

- [ ] **Step 2: Progress lines,** test first:
  - `recognising(mode: "accurate")` gives "capture-text: recognising the text (accurate)";
  - `fallingBack(after: 5)` gives "capture-text: accurate didn't finish in 5 s, trying fast";
  - `recognised(lines:seconds:mode:)` gives "capture-text: recognised 3 lines in 0.52 s (fast)".
  - Update the existing tests.

- [ ] **Step 3: `captureText`.**
  1. After the picture: say "recognising (accurate)", then `within(5) { try recognizeText(in: image, area: rect) }`.
  2. If that gives nil: say `fallingBack(after: 5)`, then `within(8) { try recognizeText(in: image, area: rect, level: .fast, correction: false) }`.
  3. If that gives nil too: `throw Failure("Text recognition didn't finish: accurate in 5 s, fast in 8 s")`.
  - A `.failure(error)` rethrows the error.
  - `CGImage` crossing into a `@Sendable` closure may need `nonisolated(unsafe) let` or a small Sendable wrapper. Choose the cleanest option that compiles under the package's Swift settings.

- [ ] **Step 4: `check-recognition`.**
  - **The sample image:** draw "The quick brown fox jumps over the lazy dog" in black, 48 pt system font, on white, about 1200×160 px. Use CoreGraphics and CoreText (`CTLineDraw`), with no AppKit window.
  - **Then the four modes, in order,** each in `within(20)`:
    1. fast without correction;
    2. fast with correction;
    3. accurate without correction;
    4. accurate with correction.
  - **The output** goes to stdout as plain lines, not JSON:
    - first `macOS <ProcessInfo.operatingSystemVersionString>`;
    - then one line per mode, for example `fast: 0.21 s, read "The quick brown fox jumps over the lazy dog"`, or `accurate + correction: didn't finish in 20 s`, or `fast + correction: failed: <error>`.
  - **Exit 0** after the four lines.
  - Put the image drawing in VoisynkMacCore as `sampleTextImage() -> CGImage`, with a test that it has the expected size and isn't blank.
  - Optionally test that `recognizeText(in: sampleTextImage(), level: .fast, correction: false)` reads "quick brown fox"; this Mac's Vision works, so it's a useful check.

- [ ] **Step 5: Checks.**
  - Run `swift build -c release`, `swift test`, and then `.build/release/voisynk-mac check-recognition`, and paste its output into your report: on this Mac all four should finish.
  - Also run `.build/release/voisynk-mac capture-text --rect 0,0,300,120`, and paste its stderr, which should show "(accurate)".
  - Rust: `cargo build` gives 0 warnings. Rust doesn't change, but the app bundles the helper.

- [ ] **Step 6: Commit:** `fix(helper): text recognition gets 5 s, then falls back to fast; check-recognition tries each mode`.

### Task 6: The accurate pass in a child process, session memory, and newer recognisers in the diagnostic

(Added after `check-recognition` ran on the friend's Mac; the spec's section 4.) Baselines: Swift 158, Rust 232, JS 607.

**Swift, `adapters/macos`:**

- [ ] **Step 1: A child-process runner in VoisynkMacCore, test first:**

```swift
/// Runs `executable` with `arguments`, writes `input` to its stdin and closes it, and waits at most `seconds`: its exit
/// status and stdout, or nil if it hadn't ended (then it's killed: SIGTERM, then SIGKILL after 0.5 s).
public func runChild(_ executable: URL, _ arguments: [String], input: Data, within seconds: TimeInterval)
    -> (status: Int32, stdout: Data)?
```

  - Use `Process` and `Pipe`. Read stdout on another thread or with `readabilityHandler`, so a large answer can't fill the pipe and stall the child.
  - **Tests,** using `/bin/sh` or `/bin/cat`:
    - `/bin/cat` echoes its input back;
    - a non-zero exit gives that status;
    - `/bin/sleep 5` with a 0.3 s limit returns nil in under 1.5 s, and the process is gone.

- [ ] **Step 2: PNG, test first.** `pngData(_ image: CGImage) -> Data?` and `image(fromPNG: Data) -> CGImage?`, with ImageIO. Test with a round trip of `sampleTextImage()`: same width and height.

- [ ] **Step 3: The `recognize` command.** `voisynk-mac recognize --rect x,y,w,h [--fast]`:
  - reads all of stdin as PNG;
  - recognises in-process (accurate with correction, or fast without correction with `--fast`);
  - prints the `CaptureResult` JSON.
  - Add it to the usage text and the header comment.

- [ ] **Step 4: `captureText(in:fast:)`.**
  - **The picture:** as now.
  - **With `fast`:** recognise fast in-process within 8 s, with `fellBack = false`. It was asked for, not a fallback.
  - **Without `fast`:**
    1. Run `runChild(own executable, ["recognize", "--rect", …], input: png, within: 5)`. The own executable is `Bundle.main.executableURL`, or `URL(fileURLWithPath: CommandLine.arguments[0])` resolved; choose the reliable one and say why.
    2. **If status 0 and the JSON decodes:** use it.
    3. **Otherwise:** say why on stderr (`CaptureProgress.fallingBack(after: 5)` when it timed out; a new line `capture-text: accurate failed (<short reason, never text>), trying fast` for an error), then run fast in-process within 8 s, with `fellBack = true`.
    4. **If fast doesn't answer either:** fail as today.
  - **The answer:** `CaptureResult` gains `fellBack: Bool`, which defaults to false when decoding, so the child's JSON without it still decodes. Update `Output.swift` and its tests.
  - **The command:** `capture-text --rect x,y,w,h [--fast]`.

- [ ] **Step 5: `check-recognition` in child processes.**
  - **With no arguments,** it prints the macOS line, then for each mode runs `own executable check-recognition --mode <name>` through `runChild` (no input, 20 s) and prints `<name>: <its one line>`, or `<name>: didn't finish in 20 s`.
  - **With `--mode <name>`,** it does one mode in-process on `sampleTextImage()` and prints `0.21 s, read "…"` or `failed: <error>`.
  - **The modes,** in order:
    1. `fast`;
    2. `fast + correction`;
    3. `RecognizeTextRequest`: the Swift Vision API, macOS 15+. `var request = RecognizeTextRequest(); request.recognitionLevel = .accurate`, then `let observations = try await request.perform(on: image)` and the top candidates joined with " ". Check the actual API in the SDK.
    4. `Live Text`: VisionKit's `ImageAnalyzer().analyze(image, orientation: .up, configuration: .init([.text]))` and `.transcript`. Check the API in the SDK. If it can't run in a command-line process, print the error, which is itself the answer.
    5. `accurate`;
    6. `accurate + correction`.
  - **The async APIs:** run them inside the one-mode path; it's a child process, so it can simply await.

- [ ] **Step 6:** `swift build -c release`, `swift test`, then:
  - `.build/release/voisynk-mac check-recognition`, and paste the output;
  - `.build/release/voisynk-mac capture-text --rect 0,0,300,120` and with `--fast`, and paste their stderr and the `fellBack` value.

**Rust, `apps/desktop/src-tauri`:**

- [ ] **Step 7: Session memory, test first.**
  - **The answer:** `helper::Capture` gains `#[serde(default, rename = "fellBack")] pub fell_back: bool`.
  - **The memory:** `AppState` gains `recognition_fast: AtomicBool`, false at start, with a comment on why it's in memory only.
  - **The args:** a pure function `capture_args(area: &Area, fast: bool) -> Vec<String>`, matching the type the code uses for the area at the `capture-text` call in lib.rs (about line 1232), adds `--fast` when set.
  - **After a capture** with `fell_back`, set the flag, and log once: `── Pick from screen: accurate text recognition didn't answer on this Mac; using fast recognition until Voisynk restarts ──`.
  - **Tests:**
    - `capture_args` with and without fast;
    - a `Capture` JSON with and without `fellBack` parses.

- [ ] **Step 8:** `cargo test` (twice), `cargo build --release`, 0 warnings, and `npx vitest run` (607).

- [ ] **Step 9: Commit,** one or two commits, for example:

```
fix(helper): the accurate pass runs in a child process (it can stick on macOS 27); fast after a stuck one; the app remembers it for the session
```

### Task 7: Warm-up at launch; a pick waits for it (spec §5)

**Swift (`adapters/macos`):**
- [ ] **Step 1, test first:** `WarmResult { seconds: Double }` (Codable, Equatable) in `VoisynkMacCore/Output.swift`. Its JSON is `{"seconds":0.21}`, tested like the other results.
- [ ] **Step 2: `warm-recognition` in `VoisynkMac.swift`.**
  - It runs `recognizeText(in: sampleTextImage())` (accurate + correction, the pick's mode) in-process, with no budget; the app kills it if it sticks.
  - It prints `json(WarmResult(seconds:))`.
  - It prints no text on stdout or stderr.
  - Add it to the header comment and the usage line.
  - By hand: `.build/release/voisynk-mac warm-recognition` gives `{"seconds":…}`.

**Rust (`apps/desktop/src-tauri`):**
- [ ] **Step 3, test first: a new module `recognition.rs`,** holding the warm-up's state and no Tauri:
  ```rust
  #[derive(Clone, Copy, Debug, PartialEq, Eq)]
  pub enum Warmth { NotStarted, Warming, Ready, TimedOut, Failed }
  pub struct Recognition { state: Mutex<Warmth>, changed: Condvar }
  impl Recognition {
      pub fn new() -> Self;                         // NotStarted
      /// NotStarted, TimedOut or Failed → Warming, and true: the caller starts a warm-up. Warming or Ready: false.
      pub fn begin(&self) -> bool;
      /// Warming → `outcome` (Ready, TimedOut or Failed), and wakes every waiter.
      pub fn finish(&self, outcome: Warmth);
      /// While Warming, wait at most `limit` (Condvar::wait_timeout_while); the state then.
      pub fn wait(&self, limit: Duration) -> Warmth;
      pub fn state(&self) -> Warmth;
  }
  ```
  - Tests:
    - `begin` is true once, then false while Warming;
    - false when Ready;
    - true again after TimedOut and after Failed;
    - `wait` returns Ready at once when another thread finishes before the limit (and well before it ends);
    - `wait` returns Warming after a short limit;
    - `wait` returns at once when not Warming.
- [ ] **Step 4: `helper.rs`.**
  - `Warm { seconds: f64 }` (Deserialize), with a parse test.
  - `pub const WARM_LIMIT: Duration = 10 min` and `pub const PICK_WAIT: Duration = 60 s`.
  - A way to run the helper with a given limit: `attempt` with `limit` already exists, so make a `pub fn run_within`, or similar, that doesn't route errors to the windows.
- [ ] **Step 5: `lib.rs`, the warm-up.**
  - `AppState.recognition: Recognition` replaces `recognition_fast`.
  - `fn warm_recognition(app: &AppHandle)`: if `recognition.begin()`, a thread runs `warm-recognition` within `WARM_LIMIT`:
    - **Ok:** `finish(Ready)`. When it took 2 s or more, `log_detail("Text recognition got ready in {:.1} s")`.
    - **Err after `WARM_LIMIT` had passed** (measured with `Instant`): `finish(TimedOut)`, and log "Text recognition wasn't ready after 10 minutes; the next pick from screen tries again".
    - **Any other Err:** `finish(Failed)`, and log "Text recognition couldn't get ready: {error}".
    - **Never** a panel error or a Report error for the warm-up.
  - Call it once at launch, in `run()`'s setup, next to the other start-up work, whatever setup's state.
- [ ] **Step 6: `lib.rs`, `picker_done`'s thread,** after the 150 ms sleep:
  1. `warm_recognition(&app)`. It starts one only if none is running or done.
  2. If `recognition.state() == Warming`:
     - `emit_to("panel", "waiting", "Getting ready to read the screen (first time only)…")`;
     - bring the panel back, the way a pick's reading does.
  3. `let fast = recognition.wait(PICK_WAIT) == Warming;` When `fast`, `log_detail("Pick from screen: text recognition still wasn't ready after 60 s; used fast recognition for this pick")`.
  4. `capture_args(&area, fast)` as now.
  5. On `capture.fell_back`, every time: `log_detail("Pick from screen: accurate text recognition didn't answer in 5 s; used fast recognition for this pick")`.
  - Remove the once-only line and `recognition_fast`.
- [ ] **Step 7: Panel (`src/panel/Panel.tsx`), the "waiting" event.**
  - It shows its string the way a notice does, but with no 2 s timer, so the panel doesn't go away.
  - It's cleared by `read`, `notice` or `helper-error`.
  - Test it the way the panel's notices are tested, via a pure function if the component can't be.
- [ ] **Step 8: Checks.**
  - Swift tests;
  - `cargo test` twice;
  - `cargo build --release`, with 0 warnings;
  - `npm test`, which was 607 before;
  - `npx tsc --noEmit` in apps/desktop if the repo uses it.
  - **By hand,** with a temporary, uncommitted patch: make `warm-recognition` sleep 20 s, then show, with a small Rust or shell harness or a test, that `wait(PICK_WAIT)` returns Ready after about 20 s. Restore it.
  - Commit with no trailer and no attribution.
