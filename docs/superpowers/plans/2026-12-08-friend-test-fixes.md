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
