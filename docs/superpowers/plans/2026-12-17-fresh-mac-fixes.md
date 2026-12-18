# Fixes from the fresh-Mac test Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pick from screen never reads Voisynk's own windows, and its hint is in the middle; the in-place highlight hides on another tab and under Settings, and reaches Chrome's first reading; the cache, "Runs on" and the permission words are simplified; each reading's timings go to the log.

**Architecture:**
- **Swift helper** (`adapters/macos`): `capture-text` captures through a ScreenCaptureKit filter without Voisynk's windows. The highlight session counts Voisynk's ordinary windows as covering, asks the app what's at the word (another tab means off screen), and keeps trying to place unplaced words for 15 s. A new long-running `wake-browsers` command asks a Chromium browser for its focused element when it comes to the front. Pure rules go in `VoisynkMacCore`, with XCTest.
- **Rust app** (`apps/desktop/src-tauri`): a pick flag stops a reopen from showing Settings mid-pick, `wake-browsers` is started at launch, and the highlight states gain `after` and `retrying`.
- **React UI** (`apps/desktop/src`): the picker hint, the Settings changes, the panel taking a late "placed", and a timings line in the log.
- **Python engine** (`adapters/speech/kokoro`): the cache deletes speech unused for an hour, at start, after each piece and every 10 minutes.

**Tech Stack:**
- Swift 6 (SwiftPM, XCTest, ScreenCaptureKit, Accessibility).
- Rust (Tauri 2, objc2).
- React and TypeScript (vitest).
- Python 3 (unittest, uv).

Spec: `docs/superpowers/specs/2026-12-17-fresh-mac-fixes-design.md`. Worktree: `/Users/usmansalami/projects/voisynk/.worktrees/fresh-mac-fixes`, branch `feature/fresh-mac-fixes`. Commit messages have **no** Co-Authored-By trailer.

**Commands** (from the worktree root):
- Swift: `cd adapters/macos && swift build -c release 2>&1 | tail -3 && swift test 2>&1 | tail -3`
- Rust: `cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E "test result|FAILED|panicked"`
- UI: `npm test -w apps/desktop 2>&1 | tail -5 && npm run typecheck -w apps/desktop 2>&1 | tail -3`
- Engine: `cd adapters/speech/kokoro && uv run python -m unittest -v test_speech_cache test_server 2>&1 | tail -3`

**Baselines:** run all four before Task 1 and note the counts. A known flaky Rust test is `setup::tests::sets_up_an_engine_once` (rerun it alone if it fails).

---

### Task 1: capture-text leaves Voisynk's windows out of the picture (Swift)

**Files:**
- Create `adapters/macos/Sources/VoisynkMacCore/CaptureGeometry.swift`.
- Modify `adapters/macos/Sources/voisynk-mac/VoisynkMac.swift` (`captureText`, about line 226).
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/CaptureGeometryTests.swift`.

- [ ] **Step 1: Write the failing test.**

```swift
import CoreGraphics
import XCTest
@testable import VoisynkMacCore

final class CaptureGeometryTests: XCTestCase {
    func testTheBoxOnTheMainDisplayAtItsScale() {
        let display = CGRect(x: 0, y: 0, width: 1440, height: 900)
        let geometry = captureGeometry(box: CGRect(x: 100, y: 50, width: 300, height: 40), display: display, scale: 2)
        XCTAssertEqual(geometry?.sourceRect, CGRect(x: 100, y: 50, width: 300, height: 40))
        XCTAssertEqual(geometry?.width, 600)
        XCTAssertEqual(geometry?.height, 80)
    }

    func testABoxOnASecondDisplayIsInThatDisplaysOwnSpace() {
        let display = CGRect(x: 1440, y: -200, width: 1920, height: 1080)
        let geometry = captureGeometry(box: CGRect(x: 1500, y: 0, width: 200, height: 100), display: display, scale: 1)
        XCTAssertEqual(geometry?.sourceRect, CGRect(x: 60, y: 200, width: 200, height: 100))
        XCTAssertEqual(geometry?.width, 200)
    }

    func testABoxPastTheDisplaysEdgeIsCutToIt() {
        let display = CGRect(x: 0, y: 0, width: 1440, height: 900)
        let geometry = captureGeometry(box: CGRect(x: 1400, y: 880, width: 100, height: 100), display: display, scale: 1)
        XCTAssertEqual(geometry?.sourceRect, CGRect(x: 1400, y: 880, width: 40, height: 20))
    }

    func testABoxOffTheDisplayHasNone() {
        let display = CGRect(x: 0, y: 0, width: 1440, height: 900)
        XCTAssertNil(captureGeometry(box: CGRect(x: 2000, y: 0, width: 10, height: 10), display: display, scale: 1))
    }
}
```

- [ ] **Step 2: Run it to see it fail:** `cd adapters/macos && swift test --filter CaptureGeometryTests 2>&1 | tail -5`. It's expected to fail with "cannot find 'captureGeometry'".

- [ ] **Step 3: Implement `CaptureGeometry.swift`.**

```swift
import CoreGraphics

/// What ScreenCaptureKit is asked for to picture `box` (global points, top-left origin) on `display` (its frame in the
/// same space): the box in the display's own space, cut to it, and the picture's size in pixels at the display's
/// `scale`. Nil when the box isn't on the display.
public func captureGeometry(box: CGRect, display: CGRect, scale: Double) -> (sourceRect: CGRect, width: Int, height: Int)? {
    let visible = box.intersection(display)
    guard !visible.isNull, visible.width >= 1, visible.height >= 1 else { return nil }
    let source = visible.offsetBy(dx: -display.minX, dy: -display.minY)
    return (source, Int((source.width * scale).rounded()), Int((source.height * scale).rounded()))
}
```

- [ ] **Step 4: Use it in `captureText`.**
  - Replace `let image = try await SCScreenshotManager.captureImage(in: area)` with `let image = try await captureWithoutVoisynk(area)`.
  - Add this function next to `captureText`:

```swift
/// The picture of `area` without Voisynk's own windows (Settings, setup, the panel, the picker, the highlight) or the
/// pointer: what's under them is pictured instead, so a pick reads the page even with Settings in front of it.
func captureWithoutVoisynk(_ area: CGRect) async throws -> CGImage {
    let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    guard let display = content.displays.first(where: { $0.frame.contains(CGPoint(x: area.midX, y: area.midY)) }) else {
        throw Failure.other("The picked area isn't on a display")
    }
    let scale = CGDisplayCopyDisplayMode(display.displayID).map { Double($0.pixelWidth) / Double($0.width) } ?? 1
    guard let geometry = captureGeometry(box: area, display: display.frame, scale: scale) else {
        throw Failure.other("The picked area isn't on a display")
    }
    let voisynk: Set<pid_t> = [getpid(), getppid()]
    let ours = content.windows.filter { window in window.owningApplication.map { voisynk.contains($0.processID) } ?? false }
    let configuration = SCStreamConfiguration()
    configuration.sourceRect = geometry.sourceRect
    configuration.width = geometry.width
    configuration.height = geometry.height
    configuration.showsCursor = false
    let filter = SCContentFilter(display: display, excludingWindows: ours)
    return try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration)
}
```

  - Use whichever `Failure` case `VoisynkMac.swift` already has for a plain message. Read the `Failure` enum and match it: if the plain-message case is named differently, use that one and keep the wording "The picked area isn't on a display".

- [ ] **Step 5: Build and test** (Swift command). All pass, with 4 more than the baseline.

- [ ] **Step 6: Commit:** `fix(helper): a pick's picture leaves out Voisynk's own windows (Settings in front was read)`.

### Task 2: a reopen during a pick doesn't show Settings (Rust)

**Files:**
- Create `apps/desktop/src-tauri/src/pick_flag.rs`.
- Modify `apps/desktop/src-tauri/src/lib.rs`:
  - `mod` list;
  - `AppState.picking` (line ~67);
  - `pick_from_screen` (~724);
  - `picker_done` (~1210);
  - the cancel path near line 1710;
  - `RunEvent::Reopen` (~1723);
  - the source tests (~1958).

- [ ] **Step 1: Write `pick_flag.rs`, test first.**

```rust
//! Whether a pick from the screen is under way: from the picker showing until its capture has been read (or the pick
//! is cancelled). While it is, a reopen (macOS sends one when its screen-capture prompt is allowed) doesn't show
//! Settings, which would come in front of the text being picked.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

#[derive(Clone, Default)]
pub struct PickFlag(Arc<AtomicBool>);

/// Held while the pick is under way; dropping it ends that.
pub struct Raised(Arc<AtomicBool>);

impl PickFlag {
    pub fn raise(&self) -> Raised {
        self.0.store(true, Ordering::SeqCst);
        Raised(self.0.clone())
    }

    pub fn is_raised(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

impl Drop for Raised {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_raised_while_held() {
        let flag = PickFlag::default();
        assert!(!flag.is_raised());
        let raised = flag.raise();
        assert!(flag.is_raised());
        drop(raised);
        assert!(!flag.is_raised());
    }
}
```

- [ ] **Step 2: Wire it.**
  - Add `mod pick_flag;` and add `pick_flag: pick_flag::PickFlag` to `AppState`, initialised with `PickFlag::default()` in `run()`.
  - Change `picking: Mutex<Option<Reading>>` to `picking: Mutex<Option<(Reading, pick_flag::Raised)>>`, and update its doc comment.
  - **`pick_from_screen`:** store `Some((reading, app.state::<AppState>().pick_flag.raise()))`. The toggle-off branch drops the tuple, and that lowers the flag.
  - **`picker_done`:** `let picked = …take();` now yields the tuple. Split it with `let (reading, raised) = match picked { Some((r, f)) => (Some(r), Some(f)), None => (None, None) };`. Keep `begin_reading(&app)` as the fallback for `reading`.
    - On the cancelled branch, both are dropped.
    - Move `raised` into the capture thread next to `let _reading = reading;`, as `let _raised = raised;`, so the flag lowers when the capture has been read or has failed.
  - **The path near line 1710** (`let reading = state.picking.lock().unwrap().take();`): adjust it to take the tuple.
  - **`RunEvent::Reopen`:**

```rust
            // macOS sends a reopen when its screen-capture prompt is allowed: during a pick, Settings would come in
            // front of the text being picked.
            RunEvent::Reopen { .. } if app.state::<AppState>().pick_flag.is_raised() => {
                log_detail(app, "Voisynk was opened again during a pick from the screen; Settings not shown");
            }
            RunEvent::Reopen { .. } => open_voisynk(app),
```

  - **The source test near line 1958** asserts `run.contains("RunEvent::Reopen { .. } => open_voisynk(app)")`. It still holds. Add to it: `assert!(run.contains("RunEvent::Reopen { .. } if app.state::<AppState>().pick_flag.is_raised()"));`, and check that this line comes before the plain one.

- [ ] **Step 3: Test** (Rust command). All pass, with 1 more.

- [ ] **Step 4: Commit:** `fix(app): a reopen during a pick from the screen doesn't bring Settings in front of the text`.

### Task 3: the picker's hint in the middle, gone while a box is drawn (UI)

**Files:**
- Modify `apps/desktop/src/picker/Picker.tsx` (line ~105) and `apps/desktop/src/app.css` (`.picker-hint`, line 177).
- Test: `apps/desktop/src/picker/Picker.test.tsx` (new).

- [ ] **Step 1: Write the failing test.**

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../tauri", () => ({ commands: { pickerDone: vi.fn() } }));

import { Picker } from "./Picker";

describe("the picker", () => {
  it("shows its hint while no box is drawn", () => {
    expect(renderToStaticMarkup(<Picker />)).toContain('class="picker-hint"');
  });
});
```

  - The "hidden while a box is drawn" half is the conditional in Step 3. A static render can't drag, so this test only covers the first state.
  - If `Picker.tsx` imports more from `../tauri` (check the top of the file), add those to the mock.

- [ ] **Step 2: Run it:** `npm test -w apps/desktop -- picker 2>&1 | tail -5`. It should pass, because the hint already shows. It guards the change.

- [ ] **Step 3: Implement.**
  - In `Picker.tsx`, replace `<PickerHint />` with `{!box && <PickerHint />}`, and add the comment `{/* Gone while a box is drawn: it would sit over the text being boxed. */}`.
  - In `PickerHint.tsx`, change the doc comment from "below the menu bar" to "in the middle of the display".
  - In `app.css`, replace the `.picker-hint` rule with:

```css
.picker-hint { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); background: rgba(30, 30, 32, 0.94); color: #fff; padding: 14px 22px; border: 1px solid rgba(255, 255, 255, 0.18); border-radius: 14px; box-shadow: 0 8px 32px rgba(0, 0, 0, 0.45); white-space: nowrap; pointer-events: none; }
.picker-hint-main { font-size: 17px; font-weight: 500; }
.picker-hint .picker-hint-note { font-size: 12.5px; color: rgba(255, 255, 255, 0.75); margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(255, 255, 255, 0.14); }
.picker-hint-main .icon { width: 18px; height: 18px; }
```

  - Remove the old `.picker-hint-main` and `.picker-hint .picker-hint-note` lines that these replace. Keep the `kbd`, `-key` and `-note .icon` lines.

- [ ] **Step 4: Test** (UI command).

- [ ] **Step 5: Commit:** `feat(picker): the hint is in the middle of the display, larger, and goes while a box is drawn`.

### Task 4: Voisynk's ordinary windows cover the highlight (Swift)

**Files:**
- Modify `adapters/macos/Sources/VoisynkMacCore/Placement.swift` (`windowsAbove`, line ~79) and `adapters/macos/Sources/voisynk-mac/ScreenSession.swift` (`follow`, line ~64).
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/PlacementTests.swift`.

- [ ] **Step 1: Check what Voisynk has on screen during a reading.**
  - In `testWindowsInFrontOfTheAppsWindow`, a Voisynk window at layer 0 covering the whole screen is expected not to count. Find out whether such a window is ever on screen while text is read.
  - The panel and picker are at level 25 (`float_everywhere`, lib.rs:211). Settings and setup are at layer 0.
  - With Settings closed and a reading in progress, list Voisynk's on-screen windows: `swift -e 'import CoreGraphics; for w in (CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as! [[String: Any]]) where (w["kCGWindowOwnerName"] as? String) == "Voisynk" { print(w["kCGWindowLayer"]!, w["kCGWindowBounds"]!) }'`.
  - **If a layer-0 Voisynk window shows** while Settings and setup are closed, stop and report it. The change below would then hide every highlight.

- [ ] **Step 2: Update the tests.**
  - In `testWindowsInFrontOfTheAppsWindow`, give the layer-0 Voisynk window the bounds `let settings = Bounds(x: 300, y: 200, width: 600, height: 400)`.
  - Change the expectation to `[settings, dialog]`: Settings counts, the level-25 panel doesn't, and the see-through window doesn't.
  - Add:

```swift
    func testVoisynksFloatingPanelDoesNotCover() {
        let panel = Bounds(x: 500, y: 500, width: 420, height: 60)
        let windows = [
            WindowInfo(pid: voisynk, bounds: panel, layer: 25, alpha: 1),
            WindowInfo(pid: app, bounds: Bounds(x: 0.4, y: 25, width: 800, height: 600.5), layer: 0, alpha: 1),
        ]
        XCTAssertEqual(windowsAbove(windows, appPID: app, appWindow: frame, ownPID: voisynk), [])
    }

    func testVoisynksOrdinaryWindowsCoverLikeOtherApps() {
        XCTAssertEqual(ordinaryWindows([
            WindowInfo(pid: voisynk, bounds: Bounds(x: 0, y: 0, width: 10, height: 10), layer: 0, alpha: 1),
            WindowInfo(pid: voisynk, bounds: Bounds(x: 0, y: 0, width: 20, height: 20), layer: 25, alpha: 1),
            WindowInfo(pid: voisynk, bounds: Bounds(x: 0, y: 0, width: 30, height: 30), layer: 0, alpha: 0),
            WindowInfo(pid: other, bounds: Bounds(x: 0, y: 0, width: 40, height: 40), layer: 0, alpha: 1),
        ], of: voisynk), [Bounds(x: 0, y: 0, width: 10, height: 10)])
    }
```

- [ ] **Step 3: Run them to see them fail** (`swift test --filter PlacementTests`).

- [ ] **Step 4: Implement** in `Placement.swift`.
  - In `windowsAbove`, drop `&& $0.pid != ownPID` from the filter. Keep the `ownPID` parameter, because callers pass it and `landsOnApp` uses the same idea.
  - Rewrite the doc comment: "Voisynk's own windows count when they're in the app's layer (Settings, setup); its panel and picker float above it and don't."
  - Add:

```swift
/// Voisynk's ordinary windows (Settings, setup: layer 0, not see-through), which cover a screen pick's words as any
/// window would. Its panel and picker float on a higher layer and don't.
public func ordinaryWindows(_ windows: [WindowInfo], of ownPID: Int32) -> [Bounds] {
    windows.filter { $0.pid == ownPID && $0.layer == 0 && $0.alpha > 0 }.map(\.bounds)
}
```

- [ ] **Step 5: Screen picks.**
  - In `ScreenSession.follow`, before `layer?.show(...)` (line ~86), compute `let covering = ordinaryWindows(onScreenWindows(), of: getppid())`.
  - Drop the word and the bands whose middle is inside one of them: `func uncovered(_ rects: [Bounds]) -> [Bounds] { rects.filter { r in !covering.contains { $0.contains(CGPoint(x: r.x + r.width / 2, y: r.y + r.height / 2)) } } }`.
  - If `Bounds` has no `contains`, use the containment helper `isOnScreen` uses in Placement.swift. Read it and reuse it rather than writing a new one.
  - Pass `uncovered(...)` around the clipped word and bands. The box frame stays.

- [ ] **Step 6: Build and test** (Swift command).

- [ ] **Step 7: Commit:** `fix(highlight): Voisynk's Settings and setup cover the highlight like any window; its panel still doesn't`.

### Task 5: another tab hides the highlight (Swift)

**Files:**
- Create `adapters/macos/Sources/VoisynkMacCore/PageCheck.swift`.
- Modify `adapters/macos/Sources/voisynk-mac/Accessibility.swift` and `adapters/macos/Sources/voisynk-mac/Session.swift` (`follow`, line ~107).
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/PageCheckTests.swift`.

- [ ] **Step 1: Confirm the cause** before writing the fix.
  - In `tauri dev` from this worktree, read a selection in Chrome, switch tabs, and watch the highlight.
  - If it stays, run the same in Safari.
  - Note in the commit message which browsers kept the highlight. If neither does, stop and report.

- [ ] **Step 2: Write the failing test.**

```swift
import XCTest
@testable import VoisynkMacCore

final class PageCheckTests: XCTestCase {
    func testThePageIsTheNearestWebArea() {
        XCTAssertEqual(pageIndex(roles: ["AXStaticText", "AXGroup", "AXWebArea", "AXScrollArea", "AXWebArea"]), 2)
    }

    func testOutsideABrowserThePageIsTheElementItself() {
        XCTAssertEqual(pageIndex(roles: ["AXTextArea", "AXScrollArea", "AXWindow"]), 0)
    }

    func testAWordOnThePageIsOnIt() {
        XCTAssertTrue(isOnPage("page", hitChain: ["text", "group", "page", "window"], same: ==))
    }

    func testAWordOnAnotherTabIsNot() {
        XCTAssertFalse(isOnPage("page", hitChain: ["text", "otherPage", "window"], same: ==))
    }
}
```

- [ ] **Step 3: Implement `PageCheck.swift`.**

```swift
/// The page a reading's element belongs to, from its roles, itself first, then each ancestor: the nearest web area (a
/// browser tab's page, or a frame in it), else the element itself.
public func pageIndex(roles: [String]) -> Int {
    roles.firstIndex(of: "AXWebArea") ?? 0
}

/// Whether what the app has at the spoken word belongs to the reading's `page`: the page is among the element there
/// and its ancestors (`hitChain`, itself first). On another tab the element there is another page's.
public func isOnPage<Element>(_ page: Element, hitChain: [Element], same: (Element, Element) -> Bool) -> Bool {
    hitChain.contains { same($0, page) }
}
```

- [ ] **Step 4: Add the Accessibility helpers** to `Accessibility.swift`.

```swift
/// The element and its ancestors, itself first (at most `limit`: a page's tree is deep, but not that deep).
func ancestry(_ element: AXUIElement, limit: Int = 80) -> [AXUIElement] {
    var chain = [element]
    while chain.count < limit, let parent = elementAttribute(chain[chain.count - 1], "AXParent") { chain.append(parent) }
    return chain
}

/// What the app has at `point` (Accessibility's space), or nil when it doesn't say.
func element(at point: CGPoint, in application: AXUIElement) -> AXUIElement? {
    var hit: AXUIElement?
    guard AXUIElementCopyElementAtPosition(application, Float(point.x), Float(point.y), &hit) == .success else { return nil }
    return hit
}
```

- [ ] **Step 5: Use it in `Session`.**
  - **New state:**
    - `private var page: AXUIElement?` — the reading's page, set when the words are located;
    - `private var onPage = true` — the last answer;
    - `private var pageCheckedAt = Date.distantPast`;
    - the constant `let pageCheckEvery: TimeInterval = 0.5` next to `followInterval`, with a comment saying the app is asked at most twice a second.
  - **Where `located` is set** (in `start`, and in Task 9's late placement): `let chain = ancestry(located.element); page = chain[pageIndex(roles: chain.map { stringAttribute($0, "AXRole") })]`.
  - **In `follow`,** inside `if let first = wordRects.first {`, before `let visible = …`:

```swift
            // On another tab the page is still alive and still gives rectangles: ask the app what's at the word, and
            // count it off screen when that isn't this reading's page. No answer keeps the last one.
            if let page, Date().timeIntervalSince(pageCheckedAt) >= pageCheckEvery {
                pageCheckedAt = Date()
                if let hit = element(at: CGPoint(x: first.x + first.width / 2, y: first.y + first.height / 2), in: application) {
                    onPage = isOnPage(page, hitChain: ancestry(hit), same: { CFEqual($0, $1) })
                }
            }
```

  - Then change `let visible = isOnScreen(...)` to `let visible = onPage && isOnScreen(...)`.

- [ ] **Step 6: Build and test** (Swift command). Then repeat Step 1:
  - the highlight goes on the other tab and comes back on returning;
  - in TextEdit nothing changes.

- [ ] **Step 7: Commit:** `fix(highlight): the highlight hides while its page's tab is in the background (checked in <browsers>)`.

### Task 6: Settings' words: launch at login, the permissions, no "Runs on" (UI)

**Files:**
- Modify:
  - `apps/desktop/src/settings/GeneralTab.tsx` (line 31);
  - `apps/desktop/src/permissions/PermissionRows.tsx` (lines 9–10);
  - `apps/desktop/src/settings/PermissionsTab.tsx`;
  - `apps/desktop/src/settings/VoiceTab.tsx` (lines 13–17, 31–37).
- Test: `apps/desktop/src/settings/settingsWords.test.tsx` (new).

- [ ] **Step 1: Write the failing test.**

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../tauri", async (real) => ({ ...(await real<object>()), commands: new Proxy({}, { get: () => vi.fn(() => Promise.resolve()) }) }));

import { PermissionsTab } from "./PermissionsTab";

describe("Settings' words", () => {
  it("says what each permission allows, with no line above them", () => {
    const html = renderToStaticMarkup(<PermissionsTab />);
    expect(html).toContain("Allows Voisynk to read text you select in other apps.");
    expect(html).toContain("Allows Voisynk to read text displayed anywhere on your screen.");
    expect(html).not.toContain("Voisynk needs these");
  });
});
```

  - If `PermissionRows` reads from hooks that the mock doesn't cover, render `PermissionRows`' `PERMISSIONS` details instead: export the array and assert its `detail` values.

- [ ] **Step 2: Run it to see it fail.**

- [ ] **Step 3: Implement.**
  - **PermissionRows:** the details become `"Allows Voisynk to read text you select in other apps."` and `"Allows Voisynk to read text displayed anywhere on your screen."`.
  - **PermissionsTab:** remove the `<p className="tab-intro soft">…</p>` line. Keep the doc comment, reworded: "The two permissions, as setup's Permissions step shows them."
  - **GeneralTab:** `<Row label="Launch at login" detail="Starts Voisynk automatically when you log in.">`.
  - **VoiceTab:**
    - remove the "Runs on" `Row` and its `select`;
    - remove `settingUp`, `hintId` and the `useId` import if they're unused afterwards;
    - change the doc comment to "The speech engine (its status and actions) and the speech model".
    - `settings.device` stays in `Settings` and in `settings.rs`, so it's still honoured.
  - **Search for leftovers:** `grep -rn "Runs on\|This can be changed once the voice is set up\|Voisynk needs these" apps/desktop/src`. The only hits should be ones you've removed. In `ui.test.tsx` line 58, the `Row` sample's text may stay, since it tests `Row` itself.

- [ ] **Step 4: Test** (UI command).

- [ ] **Step 5: Commit:** `feat(settings): plain words for the permissions and launch at login; "Runs on" removed (the engine picks the fastest)`.

### Task 7: the cache keeps an hour, out of sight (engine and UI)

**Files:**
- Modify `adapters/speech/kokoro/speech_cache.py` and `adapters/speech/kokoro/server.py` (`main`, line ~749).
- Modify `apps/desktop/src/settings/VoiceTab.tsx`.
- Delete `apps/desktop/src/settings/CacheRow.tsx`, `apps/desktop/src/settings/cache.ts` and `apps/desktop/src/settings/cache.test.ts`.
- Delete `apps/desktop/src/reading/plain.ts` and `plain.test.ts` only if nothing else imports them: check with `grep -rn "reading/plain\|from \"./plain\"" apps/desktop/src`.
- Test: `adapters/speech/kokoro/test_speech_cache.py`.

- [ ] **Step 1: Write the failing tests** in `SpeechCacheTest`. `setUp` uses `protect=600`, and the new `idle` is given there too: `idle=600`.

```python
    def test_deletes_entries_unused_for_longer_than_idle_even_under_the_limit(self) -> None:
        self.put(1, used=START - 601)  # unused for just over the idle time
        self.put(2, used=START - 599)  # used within it: kept
        self.cache.trim()
        self.assertEqual(self.keys(), {2})

    def test_idle_cannot_be_shorter_than_protect(self) -> None:
        with self.assertRaises(ValueError):
            SpeechCache(self.folder, protect=600, idle=599)

    def test_trims_every_so_often_by_itself(self) -> None:
        self.put(1, used=START - 10_000)
        stop = speech_cache.threading.Event()
        thread = speech_cache.trim_every(self.cache, 0.05, stop)
        deadline = speech_cache.time.monotonic() + 2
        while self.keys() and speech_cache.time.monotonic() < deadline:
            speech_cache.time.sleep(0.02)
        stop.set()
        thread.join(1)
        self.assertEqual(self.keys(), set())
```

  - Change `setUp`'s `SpeechCache(...)` to pass `idle=600`.
  - Check the existing tests that put old entries under the limit and expect them kept (for example `test_deletes_the_entries_used_longest_ago_until_under_the_limit` uses `used=START - 10_000 + n`). With the idle rule those are deleted too. Change their `used` to be within the last 600 s (such as `START - 500 + n`), so that they still test the size limit.

- [ ] **Step 2: Run them to see them fail** (Engine command, `test_speech_cache`).

- [ ] **Step 3: Implement in `speech_cache.py`.**
  - Add `import threading` and the constants:

```python
IDLE = 3600.0  # seconds: speech unused for this long is deleted (most text isn't read twice); never below PROTECT
TRIM_EVERY = 600.0  # seconds between trims while the engine runs, so an idle Mac clears too
```

  - Add an `idle: float = IDLE` parameter to `__init__`, store it, and raise `ValueError("idle must be at least protect")` when `idle < protect`.
  - In `trim`, delete an entry when `total > target or self.now() - entry.used >= self.idle`. In the loop, replace the `if total <= target: break` early exit with a `continue` for entries that pass neither test, because old entries can sit anywhere in the order. Keep the `_in_use` and `_used_since_scan` guards.
  - Update `trim`'s docstring: "Delete entries unused for `idle`, and then, the one used longest ago first, until the cache fits: …".
  - Add:

```python
def trim_every(cache: SpeechCache, every: float, stop: threading.Event) -> threading.Thread:
    """Trim `cache` every `every` seconds until `stop` is set, on a daemon thread (trim never raises)."""

    def loop() -> None:
        while not stop.wait(every):
            cache.trim()

    thread = threading.Thread(target=loop, daemon=True)
    thread.start()
    return thread
```

  - Update the module docstring's first line: "The speech cache's rules: speech unused for an hour is deleted, a size limit, a low-disk safeguard and "Clear cache"."

- [ ] **Step 4: Start the timer** in `server.py` `main`, after `cache, secret = open_cache(cache_dir)`: `speech_cache.trim_every(cache, speech_cache.TRIM_EVERY, threading.Event())`. Import `speech_cache` there if only `SpeechCache` is imported.

- [ ] **Step 5: Settings.** Remove `<h2 className="group-title">Saved speech</h2>` and `<CacheRow engine={engine} />` from `VoiceTab.tsx`, and the `CacheRow` import. Delete the files listed above. Keep `createHttpCache` in `interfaces/browser`, because the engine's cache API stays.

- [ ] **Step 6: Resuming after an hour.** The reader already makes a piece again when its audio has gone (`core/src/reader/reader.ts` `remake`, with tests at `reader.test.ts:264` "stays stopped when the stopped piece's audio has gone and is made again"). Confirm that test passes. No new code.

- [ ] **Step 7: Test** (Engine, UI and Rust commands; Rust because `settings.rs` is untouched but the bundle test reads files).

- [ ] **Step 8: Commit:** `feat(cache): speech unused for an hour is deleted (also on a 10-minute timer); "Saved speech" leaves Settings`.

### Task 8: each reading's timings in the log (Rust and UI)

**Files:**
- Modify:
  - `apps/desktop/src-tauri/src/lib.rs` (`ReadPayload`, line 146; `read_in_panel`, line 467, and its callers);
  - `apps/desktop/src/tauri.ts` (`ReadPayload`, line 130);
  - `apps/desktop/src/panel/Panel.tsx`.
- Create `apps/desktop/src/reading/timings.ts`.
- Test: `apps/desktop/src/reading/timings.test.ts`.

- [ ] **Step 1: Write the failing test.**

```ts
import { describe, expect, it } from "vitest";
import { ReadingTimings } from "./timings";

describe("a reading's timings", () => {
  it("says each step's time from the press, once the audio and the highlight are known", () => {
    const t = new ReadingTimings(1000, true);
    t.mark("text", 1150);
    expect(t.line(new Date(0))).toBeNull(); // not yet: audio and highlight unknown
    t.mark("audio", 2020);
    t.mark("placed", 3100);
    expect(t.line(new Date(0))).toMatch(/Reading started: text 0\.15 s · audio 1\.02 s · placed 2\.10 s \(1\.08 s after the audio\)/);
    expect(t.line(new Date(0))).toBeNull(); // said once
  });

  it("needs only the audio when the words don't go to the app", () => {
    const t = new ReadingTimings(0, false);
    t.mark("text", 100);
    t.mark("audio", 900);
    expect(t.line(new Date(0))).toMatch(/text 0\.10 s · audio 0\.90 s ──$/);
  });

  it("says the highlight went to the panel", () => {
    const t = new ReadingTimings(0, true);
    t.mark("audio", 800);
    t.mark("panel", 3000);
    expect(t.line(new Date(0))).toMatch(/audio 0\.80 s · panel 3\.00 s/);
  });
});
```

- [ ] **Step 2: Run it to see it fail.**

- [ ] **Step 3: Implement `timings.ts`.**
  - Use `logbook.ts`'s `clock(now)` for the time. Export it if it isn't exported.

```ts
import { clock } from "./logbook";

type Step = "text" | "audio" | "placed" | "panel";

/**
 * How long a reading took to start, for the log (times only, never text): from the shortcut press or the drawn box
 * (`asked`, ms since the epoch, from the app) to the text, the audio playing, and the words placed in the app or the
 * panel used instead. Said once, when the audio and (for a reading whose words go to the app) the highlight are known.
 */
export class ReadingTimings {
  private marks = new Map<Step, number>();
  private said = false;

  constructor(private readonly asked: number, private readonly inApp: boolean) {}

  /** The first time each step happened; later ones are ignored. */
  mark(step: Step, at: number): void {
    if (!this.marks.has(step)) this.marks.set(step, at);
  }

  line(now: Date): string | null {
    const audio = this.marks.get("audio");
    const highlight = this.marks.has("placed") || this.marks.has("panel");
    if (this.said || audio === undefined || (this.inApp && !highlight)) return null;
    this.said = true;
    const s = (at: number) => `${((at - this.asked) / 1000).toFixed(2)} s`;
    const parts = (["text", "audio", "placed", "panel"] as Step[])
      .filter((step) => this.marks.has(step))
      .map((step) => `${step} ${s(this.marks.get(step)!)}`);
    const placed = this.marks.get("placed");
    const after = placed !== undefined && placed > audio ? ` (${((placed - audio) / 1000).toFixed(2)} s after the audio)` : "";
    return `── ${clock(now)} · Reading started: ${parts.join(" · ")}${after} ──`;
  }
}
```

- [ ] **Step 4: Rust.**
  - Add `asked: Option<u64>` to `ReadPayload`, documented as "When the shortcut was pressed or the box drawn, in ms since the epoch: the panel logs the reading's timings from it."
  - Give `read_in_panel` an `asked: Option<u64>` parameter.
  - **The selection path:** `read_selection` records `let asked = now_ms();` first thing. Add `fn now_ms() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64) }`.
  - **The pick path:** `picker_done` records `asked` before spawning its thread.
  - **Every other caller** passes `None`.
  - **`tauri.ts`:** add `asked: number | null;` to `ReadPayload`.

- [ ] **Step 5: The panel.**
  - In `Panel.tsx`'s `onRead`, when `payload.asked` is set, make `timings.current = new ReadingTimings(payload.asked, payload.highlight !== null)` and `mark("text", Date.now())`.
  - When the reader's status first becomes `"playing"` for this reading, `mark("audio", Date.now())`. Subscribe to `reading.reader` the way Panel already reads its state, and read how `useReading` exposes changes.
  - In `onHighlight`:
    - on `"placed"`, `mark("placed", …)`;
    - on `"notPlaced"`, `mark("panel", …)`. Task 9 narrows this to a notPlaced that isn't retrying.
  - After each mark, `const note = timings.current?.line(new Date()); if (note) void commands.logNote(note).catch(() => {});`.

- [ ] **Step 6: Test** (UI and Rust commands).

- [ ] **Step 7: Commit:** `feat(log): each reading's start timings (text, audio, placed or panel), times only`.

### Task 9: a reading not placed at its start keeps trying for 15 s (Swift, Rust, UI)

**Files:**
- Modify:
  - `adapters/macos/Sources/VoisynkMacCore/HighlightMessage.swift` (`SessionOutput`, line 51; `outputLine`, line 138; `OutputLine`);
  - `adapters/macos/Sources/voisynk-mac/Session.swift`;
  - `apps/desktop/src-tauri/src/highlight.rs` (`HighlightState`, line ~30) and its constructors in `highlight.rs` and `lib.rs`;
  - `apps/desktop/src/tauri.ts` (`HighlightState`);
  - `apps/desktop/src/reading/logbook.ts` (`highlightNote`);
  - `apps/desktop/src/panel/mode.ts`.
- Tests: `HighlightMessageTests.swift`, `highlight.rs` tests, `logbook.test.ts`, `mode.test.ts`.

- [ ] **Step 1: The messages (Swift), test first.**
  - In `HighlightMessageTests`, add:

```swift
    func testALatePlacingSaysAfterHowLong() {
        XCTAssertEqual(outputLine(.placedLate(way: "static text", words: 5, unmatched: 0, selection: "kept", after: 4.25)),
                       #"{"after":4.25,"selection":"kept","state":"placed","unmatched":0,"way":"static text","words":5}"#)
    }

    func testNotPlacedYetSaysItKeepsTrying() {
        XCTAssertEqual(outputLine(.notPlacedYet(reason: "x")), #"{"reason":"x","retrying":true,"state":"notPlaced"}"#)
    }
```

  - Match the key order and format to the existing `outputLine` tests in that file. If they use another encoder setup, follow it.
  - Add the cases `placedLate(way: String, words: Int, unmatched: Int, selection: String, after: Double)` and `notPlacedYet(reason: String)` to `SessionOutput`, documented as "Placed after the start, `after` seconds in (§10b)" and "Not placed at the start; the session keeps trying for `retryFor`".
  - Add `after: Double?` and `retrying: Bool?` to `OutputLine`, and encode the two cases.

- [ ] **Step 2: The session.** In `Session.swift`:
  - **Constants** next to `followInterval`:

```swift
/// How long, and how often, a session whose words weren't placed at its start tries again (Chrome may build its tree
/// only after the first ask).
let retryFor: TimeInterval = 15
let retryEvery: TimeInterval = 0.5
```

  - **State:** `private var text = ""`, `private var startedAt = Date()`, and `private var retry: (until: Date, last: Date)?`.
  - **`start(text:)`:**
    - store `self.text = text` and `startedAt = Date()`;
    - move the `.found` branch's body into `private func place(_ located: Located, after: Double?)`. Use the real type name of `located`: read `Attempt`'s `.found` payload type in Locate.swift. `place` sets `page` (Task 5) and says `.placedLate(..., after:)` when `after` is set, `.placed(...)` otherwise;
    - in the `.failed` branch, set `retry = (Date().addingTimeInterval(retryFor), Date())` and say `.notPlacedYet(reason: reason)`;
    - the `pid == getppid()` guard keeps `.notPlaced`.
  - **`follow`:** split the first guard: `guard !lost, !inputClosed.withLock({ $0 }) else { return }`, then `guard let located else { return retryPlacing() }`.
  - **Add:**

```swift
    /// Try once more to place the words (every `retryEvery`, until `retryFor`): no switches, just the focused element.
    private func retryPlacing() {
        guard let current = retry, Date().timeIntervalSince(current.last) >= retryEvery else { return }
        if NSWorkspace.shared.frontmostApplication?.processIdentifier != pid {
            retry = nil
            return say(.notPlaced(reason: "the app was left; stopped trying again"))
        }
        if Date() >= current.until {
            retry = nil
            return say(.notPlaced(reason: "tried again for \(Int(retryFor)) s, still not placed"))
        }
        retry = (current.until, Date())
        guard let element = focusedElement(of: application), case let .found(found) = findWords(element, text: text) else { return }
        retry = nil
        place(found, after: Date().timeIntervalSince(startedAt))
    }
```

  - Check that `findWords(_:text:)` is the name `locate`'s `attempt()` uses, and adjust if not.

- [ ] **Step 3: Rust.**
  - `HighlightState::Placed` gains `#[serde(default, skip_serializing_if = "Option::is_none")] after: Option<f64>`.
  - `NotPlaced` gains `#[serde(default)] retrying: bool`.
  - Every `NotPlaced { reason }` constructor gets `retrying: false`: `grep -n "NotPlaced {" apps/desktop/src-tauri/src/*.rs`.
  - Every `Placed {` pattern or constructor gets `after: None` or `..`.
  - Add a `parse_line` test: `{"after":4.25,"selection":"kept","state":"placed","unmatched":0,"way":"w","words":5}` parses with `after: Some(4.25)`, and `{"reason":"x","retrying":true,"state":"notPlaced"}` with `retrying: true`.

- [ ] **Step 4: UI types and log.**
  - In `tauri.ts`, the `placed` state gains `after?: number`, and `notPlaced` gains `retrying?: boolean`.
  - In `logbook.ts`, add tests and then code:
    - a placed state with `after` is noted as `placed late, after 4.3 s, with static text (5 words, 0 unmatched; selection kept)`;
    - a retrying notPlaced is noted as `not placed yet (x); trying again for 15 s`.

- [ ] **Step 5: The panel's mode, test first.** In `mode.test.ts`:

```ts
  it("takes a late placing: from the full panel to the bar once the word is on screen", () => {
    let h = start(true);
    h = onState(h, { state: "notPlaced", reason: "x", retrying: true }, 0);
    expect(h.mode).toBe("full");
    h = onState(h, { state: "placed", way: "w", words: 5, unmatched: 0, selection: "", after: 4 }, 4000);
    expect(h.live).toBe(true);
    h = onState(h, { state: "onScreen" }, 4100);
    expect(onTick(h, 4100 + HOLD_MS).mode).toBe("bar");
  });

  it("ignores a late placing once the panel was settled for another reason", () => {
    let h = onState(start(true), { state: "notPlaced", reason: "x", retrying: true }, 0);
    h = settle(h); // a notice, or the panel closed
    h = onState(h, { state: "placed", way: "w", words: 5, unmatched: 0, selection: "" }, 1000);
    expect(h.live).toBe(false);
  });
```

  - In `mode.ts`:
    - add `late: boolean` to `Highlight`, documented as "Its words weren't placed at the start and the helper is still trying: a late "placed" brings them back";
    - `start` sets `late: false`;
    - `settle` sets `late: false`;
    - in `onState`, before the `settled` check: `if (state.state === "placed" && highlight.late) return { ...highlight, settled: false, late: false, live: true };`;
    - the `notPlaced` case returns `{ ...settle(highlight), late: state.retrying === true }`.
  - Adjust any existing `mode.test.ts` objects that build a `Highlight` literally.

- [ ] **Step 6: The timings (Task 8).** In `Panel.tsx`'s `onHighlight`, mark `"panel"` only for a notPlaced without `retrying`. A late placed marks `"placed"` as usual: its time shows how long the move took.

- [ ] **Step 7: Test** (Swift, Rust and UI commands).

- [ ] **Step 8: Commit:** `feat(highlight): words not placed at a reading's start are tried again for 15 s, and move to the page when found`.

### Task 10: ask Chromium browsers early (Swift and Rust)

**Files:**
- Create `adapters/macos/Sources/VoisynkMacCore/WakeList.swift` and `adapters/macos/Sources/voisynk-mac/WakeBrowsers.swift`.
- Create `apps/desktop/src-tauri/src/browser_wake.rs`.
- Modify:
  - `VoisynkMac.swift` (the command list in its header comment, and the dispatch);
  - `lib.rs` (`mod`, `AppState`, `run()` setup next to the warm-up call).
- Tests: `adapters/macos/Tests/VoisynkMacCoreTests/WakeListTests.swift`, and `browser_wake.rs` tests.

- [ ] **Step 1: The list, test first.**

```swift
import XCTest
@testable import VoisynkMacCore

final class WakeListTests: XCTestCase {
    func testWakesEachRunningChromiumBrowserOnce() {
        var list = WakeList()
        XCTAssertTrue(list.shouldWake(bundle: "com.google.Chrome", pid: 10))
        XCTAssertFalse(list.shouldWake(bundle: "com.google.Chrome", pid: 10))  // the same copy, again in front
        XCTAssertTrue(list.shouldWake(bundle: "com.google.Chrome", pid: 11))  // quit and opened again
        XCTAssertTrue(list.shouldWake(bundle: "com.brave.Browser", pid: 12))
    }

    func testLeavesOtherAppsAlone() {
        var list = WakeList()
        XCTAssertFalse(list.shouldWake(bundle: "com.apple.Safari", pid: 13))
        XCTAssertFalse(list.shouldWake(bundle: nil, pid: 14))
    }
}
```

```swift
/// Chromium browsers, which build the Accessibility tree the highlight needs only once an app asks for it.
public let chromiumBrowsers: Set<String> = [
    "com.google.Chrome", "com.google.Chrome.beta", "com.google.Chrome.dev", "com.google.Chrome.canary",
    "org.chromium.Chromium", "com.microsoft.edgemac", "com.microsoft.edgemac.Beta", "com.microsoft.edgemac.Dev",
    "com.microsoft.edgemac.Canary", "com.brave.Browser", "company.thebrowser.Browser", "com.vivaldi.Vivaldi",
    "com.operasoftware.Opera",
]

/// Which browsers to ask early: each running copy (process) of a Chromium browser, once.
public struct WakeList {
    private var woken: Set<Int32> = []

    public init() {}

    public mutating func shouldWake(bundle: String?, pid: Int32) -> Bool {
        guard let bundle, chromiumBrowsers.contains(bundle), !woken.contains(pid) else { return false }
        woken.insert(pid)
        return true
    }
}
```

- [ ] **Step 2: The command** `WakeBrowsers.swift`.
  - It runs until its input closes, following `runHighlight`'s pattern: stdin is read on a background thread, and the process exits on EOF.
  - It asks the frontmost app at start, and each app that `NSWorkspace.shared.notificationCenter` reports with `NSWorkspace.didActivateApplicationNotification`.
  - For each, when `AXIsProcessTrusted()` and `list.shouldWake(bundle: app.bundleIdentifier, pid: app.processIdentifier)`:

```swift
        let started = Date()
        let element = AXUIElementCreateApplication(app.processIdentifier)
        _ = focusedElement(of: element)  // the ask that makes Chromium build its tree; nothing is read
        _ = elementAttribute(element, "AXFocusedWindow")
        print(#"{"woke":"\#(app.bundleIdentifier ?? "")","seconds":\#(String(format: "%.2f", Date().timeIntervalSince(started)))}"#)
        fflush(stdout)
```

  - Without Accessibility it does nothing for that activation, and doesn't mark the browser as woken, so it tries again the next time.
  - Run the main run loop the way `runHighlight` does (`onMain` and `RunLoop.main`). Read it and follow it.
  - Add `wake-browsers` to the dispatch and to the header comment: `voisynk-mac wake-browsers  asks each Chromium browser that comes to the front for its focused element, so it builds the Accessibility tree before the first reading; one line of JSON each; runs until its input closes`.

- [ ] **Step 3: Rust `browser_wake.rs`, test first.**

```rust
//! Starts `voisynk-mac wake-browsers` at launch and logs what it woke (spec §10a). Its stdin is kept open in the
//! child, so it runs until Voisynk quits.

/// The log line for one of the helper's lines, or None for a line it doesn't know.
pub fn wake_note(line: &str) -> Option<String> {
    #[derive(serde::Deserialize)]
    struct Woke {
        woke: String,
        seconds: f64,
    }
    let woke: Woke = serde_json::from_str(line).ok()?;
    Some(format!("Asked {} early for its Accessibility tree ({:.2} s)", woke.woke, woke.seconds))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notes_each_browser_woken() {
        assert_eq!(
            wake_note(r#"{"woke":"com.google.Chrome","seconds":0.03}"#).as_deref(),
            Some("Asked com.google.Chrome early for its Accessibility tree (0.03 s)")
        );
        assert_eq!(wake_note("not json"), None);
    }
}
```

  - Add `pub fn start(helper: &Path, on_note: impl Fn(String) + Send + 'static) -> Result<std::process::Child, String>`. It spawns the helper with `wake-browsers`, `stdin(Stdio::piped())`, `stdout(Stdio::piped())` and `stderr(Stdio::null())`, then reads stdout lines on a thread and calls `on_note` for each `wake_note`. Follow `HighlightSession::start` (highlight.rs:128) for the spawn.
  - **In `lib.rs`:**
    - add `wake: Mutex<Option<std::process::Child>>` to `AppState`, documented as "The wake-browsers helper (browser_wake.rs): kept so its stdin stays open; it ends when Voisynk quits";
    - in `run()` setup, after the warm-up call: if `state.paths.helper` is `Ok`, call `browser_wake::start(helper, move |note| log_detail(&handle, &note))`, store the child, and log an `Err` once with `log_detail`.

- [ ] **Step 4: Test** (Swift and Rust commands).

- [ ] **Step 5: Commit:** `feat(highlight): Chromium browsers are asked for their Accessibility tree when they come to the front, before the first reading`.

### Task 11: build, and the user's checks on the Mac

- [ ] **Step 1:** Run all four commands, and `cd adapters/macos && swift build -c release`. All tests should pass.

- [ ] **Step 2:** Hand over to the user for `npm run tauri dev` from the worktree, with this checklist:
  1. **Pick over a page with Settings in front:** the page is read. Is there a "Voisynk was opened again during a pick" line in the log? (It confirms the reopen cause, on a Mac where the macOS 27 prompt shows.)
  2. **The picker's hint** is in the middle, and goes once a box is being drawn.
  3. **A selection read in Chrome**, then switch tabs: the highlight goes, and comes back on returning.
  4. **Settings over a reading's text:** the highlight hides under it, and the panel doesn't hide it.
  5. **Settings:**
     - the launch-at-login line;
     - the two permission lines, with no line above them;
     - no "Runs on";
     - no "Saved speech".
  6. **Chrome quit (⌘Q) and opened, then read straight away:** it's highlighted on the page, or moves there within seconds. The log should have "Asked com.google.Chrome early …" and maybe "placed late, after N s".
  7. **Read three or four selections:** send the "Reading started: …" lines. These decide the §9 fix.

### Task 12: the §9 fix, once the timings are in

- [x] **Step 1:** Spec §9a written from the user's timings and the friend's log. The user decided no §9 change before launch; the fixes wait until after it (listed in §9a).

### Task 13: docs

- [ ] **Step 1:** Write `TECHNICAL_DECISION.md` §50, "What the fresh-Mac test found (2026-12-16)". Use §49's style:
  - each finding, its cause and its fix;
  - the cache's hour, and why not 30 minutes (`PROTECT`);
  - "Runs on" removed, with `device` still honoured;
  - the permission and launch-at-login words, chosen by the user;
  - the timings line;
  - Chrome asked early, and the 30 s retry;
  - the picker as a panel that doesn't make Voisynk the active app;
  - §9a: what the timings showed, and what waits until after launch.

- [ ] **Step 2:** Update §49's "Still open" line, if it has one, to point at §50.

- [ ] **Step 3: Commit:** `docs(§50): what the fresh-Mac test found, and the fixes`.
