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
