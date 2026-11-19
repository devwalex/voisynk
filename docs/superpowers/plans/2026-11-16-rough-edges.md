# Rough Edges, First Batch: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Twelve small things that make Voisynk feel unfinished in daily use, fixed without changing how it works otherwise: the panel's buttons work on the first click; the copy keystroke works on any keyboard layout, code editors don't read the whole line, a late copy is still put back, the put-back is marked temporary and a password isn't put back; the shortcuts pause while one is recorded and say when another app has them; two quick saves can't undo each other; the picker cancels when another app takes focus; after an engine restart only the reading being listened to is made again at once; and a second copy of the app opens the running one's Settings and quits.

**Architecture:** The helper's clipboard decisions are pure functions in `VoisynkMacCore/Copying.swift` (`copyKey`, `shouldCopy`, `copyWait`, `putBack`); `VoisynkMac.swift` reads the keyboard layout (`TISCopyCurrentKeyboardLayoutInputSource`, `UCKeyTranslate` with ⌘ held) and calls them. In Rust, a new `shortcuts.rs` keeps the registered shortcuts and the unavailable ones (`Registry`, behind a `Keys` trait the global-shortcut plugin implements), with the menu items' labels (`menu_item`); `settings.rs` gains `Action` and `Shown` (the settings with `unavailable`), which `get_settings`, `update_settings` and "settings-changed" carry. `pause_shortcuts` and `resume_shortcuts` are Settings-only commands, and the Settings window hiding resumes them. `update_settings` runs under the settings lock (`change_settings`), and Settings sends its saves one at a time (`settings/saves.ts`). The picker cancels on blur once it has had focus (`picker/focus.ts`). After a restart, `useReading` makes the reading again only when `remakeNow` says so (`reading/restart.ts`), otherwise when play is pressed (`Reading.play`). `tauri-plugin-single-instance`, registered first, ends a second copy.

**Tech Stack:** Swift 6 (the helper, XCTest), Rust (Tauri 2.12; `tauri-plugin-single-instance` 2.5.5), React + TypeScript (Vitest).

**Spec:** `docs/superpowers/specs/2026-11-16-rough-edges-design.md`.

**Prototyped:** every task was built and tested in a scratch clone first, tests before code; the patches below are that code, and applying them in order to a fresh clone of `feature/rough-edges` reproduces it exactly (checked: the result is identical to the prototype), with each task's tests failing before its code and passing after. Counts: Swift 128 → 145 (Task 1); Rust 169 → 169 → 169 → 184 → 184 → 184 → 185; desktop 110 → 110 → 110 → 120 → 124 → 128; engine 134, core 357 and browser 19 unchanged; `tsc` clean; `cargo clippy --all-targets` and `cargo build` without warnings after every Rust task; `swift build -c release` without warnings.

**How the patches apply:** each is a complete `git diff`, applied with `git apply` from the worktree's root (`/Users/usmansalami/projects/voisynk/.worktrees/rough-edges`) on top of the previous task's commit: its tests first, its code second. Save a patch to a file in the scratchpad and apply that file; don't retype it. `Cargo.lock` isn't in the patches: `cargo` writes it (Task 6).

**Commits:** no Co-Authored-By or any other attribution line. Stage files by name, never `git add -A` or `git add .` (the worktree's `adapters/speech/kokoro/.venv` is a link that must not be committed).

---

## Changes from the spec

Each is the smallest change that keeps the spec's intent, found while prototyping.

1. **The panel's first click has no automated test** (Task 2): it's macOS delivering a click to a real window, which no test here can make. It's step 1 of the check on the Mac. `accept_first_mouse` is on `WebviewWindowBuilder` in Tauri 2.12 (wry's `with_accept_first_mouse`).
2. **The registry knows what it registered** (`shortcuts::Registry`). Settings saves the recorded keys before it resumes the shortcuts (the save is sent in the key handler; the resume when the recording effect is cleaned up), so a change arrives while they're paused. The registry then registers the new key at once and, on resume, registers only what isn't registered: registering a key twice is refused by the plugin, which would wrongly mark it unavailable. A resume also tries the unavailable shortcuts again (another app may have let the keys go); the log says why a shortcut is unavailable once, when it becomes so.
3. **A refusal carries the settings Rust kept** (`Refusal.settings`, boxed for clippy's `result_large_err`), so a change waiting behind a refused save is sent on what Rust kept, as the spec's error table says, without depending on whether "settings-changed" or the answer arrives first. A failure that isn't a refusal (the window going away) sends it on what was sent. The window shows "settings-changed" with the changes still waiting on top, so an event can't briefly undo them on screen.
4. **The settings lock is tested through `change_settings`,** the helper `update_settings` runs in (two threads: the second change waits for the slow first and builds on it). `update_settings` itself needs a running app, which the tests don't have (Tauri's mock runtime isn't built here). Synchronous commands already run one at a time on the main thread; the lock makes it hold on any thread.
5. **The picker's guard is built in, not decided by a check first:** a blur cancels only once the picker has had focus since it last answered or hid. If macOS gives the picker focus as it appears, that's the same as cancelling on every blur; if it doesn't, a picker that never got focus isn't cancelled at once. Step 6 of the check on the Mac covers both.
6. **"Showing" is the window's `isVisible()`** (allowed by `core:default`), asked only when the reading is playing. A reading still loading in a window that shows counts as being listened to and is made again at once: it was about to play, and waiting for play would leave it on the stopped engine (play does nothing during a load). Play goes through a new `Reading.play()` (the play button and Space), and a word clicked in a stale reading makes it again from that word.
7. **`tauri-plugin-single-instance` 2.5.5** (for Tauri 2.12; 3.0 is an alpha). It's the only new crate that compiles on macOS: its other dependencies are already built, with the features they need (`cargo tree -e features` differs only by it; `Cargo.lock` gains Linux-only crates, unbuilt). Its test checks it's the first plugin added: plugins are set up in that order while the app is built, all before the app's own setup. **A development copy and an installed Voisynk count as one** (the plugin's socket is named after the app's identifier, which they share), so `tauri dev` while an installed Voisynk runs opens the installed one's Settings and stops. The README says to quit it first (Task 7). They already clashed: the second copy's shortcuts couldn't register.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `adapters/macos/Sources/VoisynkMacCore/Copying.swift` (new) | `copyKey` (the key that types "c" with ⌘ held, else 8), `copiesTheLineWithoutASelection` and `shouldCopy` (the code editors), `copyWait` (0.5 s only when Accessibility saw nothing selected), `putBack` (marked `org.nspasteboard.TransientType`; nothing when it held `org.nspasteboard.ConcealedType`). |
| `adapters/macos/Sources/voisynk-mac/VoisynkMac.swift` | `keysTypedWithCommand` (the layout's table with ⌘ held); `selection` and `copySelection` call the pure functions. |
| `adapters/macos/Tests/VoisynkMacCoreTests/CopyingTests.swift` (new) | QWERTY, Dvorak, Colemak, "QWERTY under ⌘", a layout without "c"; each editor with an empty, a non-empty and no Accessibility answer; the wait; what's put back. |
| `apps/desktop/src-tauri/src/lib.rs` | `accept_first_mouse` on the panel and the reader; `GlobalKeys`, `register_shortcuts`, `show_shortcuts`, `pause_shortcuts`, `resume_shortcuts`, `change_settings`; `get_settings` and `update_settings` give `Shown`; Settings hiding resumes the shortcuts; the single-instance plugin first. |
| `apps/desktop/src-tauri/src/shortcuts.rs` (new) | `Keys`, `Registry` (`register_all`, `pause`, `change`, `unavailable`), `menu_item`. |
| `apps/desktop/src-tauri/src/settings.rs` | `Action` (`Shortcuts::keys`, `set`), `Shown`. |
| `apps/desktop/src-tauri/build.rs`, `capabilities/settings.json`, `Cargo.toml` | The two commands, allowed only in Settings; the plugin. |
| `apps/desktop/src/tauri.ts` | `Settings.unavailable`; `pauseShortcuts`, `resumeShortcuts`. |
| `apps/desktop/src/settings/saves.ts` (new), `accelerator.ts`, `SettingsWindow.tsx` | `oneAtATime`; `unavailableNotice`; pause and resume around recording, the notice under a row, saves one at a time. |
| `apps/desktop/src/picker/focus.ts` (new), `Picker.tsx` | `focusWatch`; the blur cancels. |
| `apps/desktop/src/reading/restart.ts` (new), `useReading.ts`, `ReadingView.tsx` | `remakeNow`; a stale reading made again at once or on play; `Reading.play`. |
| `README.md`, `TECHNICAL_DECISION.md` | One copy only, and `tauri dev`; the decision log §33. |

---

### Task 0: The worktree

- [ ] **Step 1: Check the worktree** (it exists, on `feature/rough-edges`, with the helper built, the engine's `.venv` linked and `node_modules` installed)

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/rough-edges
git status                                         # On branch feature/rough-edges … nothing to commit, working tree clean
ls -l adapters/speech/kokoro/.venv                 # -> /Users/usmansalami/projects/voisynk/adapters/speech/kokoro/.venv
ls adapters/macos/.build/release/voisynk-mac       # the helper
ls node_modules > /dev/null 2>&1 || npm install --offline
```

If the worktree has no Rust build yet, the first `cargo test` compiles everything (a few minutes).

---

### Task 1: The helper's clipboard

**Files:** Create `adapters/macos/Sources/VoisynkMacCore/Copying.swift`, `adapters/macos/Tests/VoisynkMacCoreTests/CopyingTests.swift`. Modify `adapters/macos/Sources/voisynk-mac/VoisynkMac.swift`.

- [ ] **Step 1: The tests** (the key for "c" under ⌘ on QWERTY, Dvorak, Colemak, "QWERTY under ⌘", a layout without "c" and an unreadable one; whether to copy, for each editor with an empty, a non-empty and no Accessibility answer, and for other apps; the wait; what's put back, ordinary and concealed, and on a real pasteboard)

```diff
diff --git a/adapters/macos/Tests/VoisynkMacCoreTests/CopyingTests.swift b/adapters/macos/Tests/VoisynkMacCoreTests/CopyingTests.swift
new file mode 100644
index 0000000..b4afbd4
--- /dev/null
+++ b/adapters/macos/Tests/VoisynkMacCoreTests/CopyingTests.swift
@@ -0,0 +1,140 @@
+import AppKit
+import XCTest
+@testable import VoisynkMacCore
+
+/// What each letter key types with ⌘ held, given the three letter rows as a layout prints them (QWERTY's positions:
+/// Q to P, A to ;, Z to /).
+private func layout(_ top: String, _ home: String, _ bottom: String) -> [UInt16: String] {
+    let codes: [[UInt16]] = [
+        [12, 13, 14, 15, 17, 16, 32, 34, 31, 35],
+        [0, 1, 2, 3, 5, 4, 38, 40, 37, 41],
+        [6, 7, 8, 9, 11, 45, 46, 43, 47, 44],
+    ]
+    var typed: [UInt16: String] = [:]
+    for (row, letters) in zip(codes, [top, home, bottom]) {
+        for (code, letter) in zip(row, letters) { typed[code] = String(letter) }
+    }
+    return typed
+}
+
+final class CopyKeyTests: XCTestCase {
+    func testQwertysCIsKeyCode8() {
+        XCTAssertEqual(copyKey(typing: layout("qwertyuiop", "asdfghjkl;", "zxcvbnm,./")), 8)
+    }
+
+    func testDvoraksCIsWhereQwertyHasI() {
+        XCTAssertEqual(copyKey(typing: layout("',.pyfgcrl", "aoeuidhtns", ";qjkxbmwvz")), 34)
+    }
+
+    func testColemakKeepsCWhereQwertyHasIt() {
+        XCTAssertEqual(copyKey(typing: layout("qwfpgjluy;", "arstdhneio", "zxcvbkm,./")), 8)
+    }
+
+    func testALayoutThatIsQwertyUnderCommandGivesQwertysC() {
+        // "Dvorak – QWERTY ⌘": Dvorak when typing, QWERTY with ⌘ held, so ⌘C is where QWERTY has C.
+        XCTAssertEqual(copyKey(typing: layout("qwertyuiop", "asdfghjkl;", "zxcvbnm,./")), 8)
+        XCTAssertNotEqual(copyKey(typing: layout("',.pyfgcrl", "aoeuidhtns", ";qjkxbmwvz")), 8)
+    }
+
+    func testALayoutWithoutCOrUnreadableGivesKeyCode8() {
+        XCTAssertEqual(copyKey(typing: layout("йцукенгшщз", "фывапролдж", "ячсмитьбю.")), 8)
+        XCTAssertEqual(copyKey(typing: [:]), 8)
+    }
+
+    func testAnUppercaseCIsNotC() {
+        XCTAssertEqual(copyKey(typing: [3: "C"]), 8)
+    }
+}
+
+final class ShouldCopyTests: XCTestCase {
+    let editors = [
+        "com.microsoft.VSCode", "com.microsoft.VSCodeInsiders", "com.todesktop.230313mzl4w4u92", "com.vscodium",
+        "com.jetbrains.intellij", "com.jetbrains.pycharm",
+    ]
+
+    func testAnEditorWithNothingSelectedIsNotCopiedAsItWouldCopyTheLine() {
+        for editor in editors {
+            XCTAssertFalse(shouldCopy(app: editor, selected: ""), editor)
+        }
+    }
+
+    func testAnEditorWithASelectionIsCopied() {
+        for editor in editors {
+            XCTAssertTrue(shouldCopy(app: editor, selected: "let x = 1"), editor)
+        }
+    }
+
+    func testAnEditorWhoseAccessibilityDidNotAnswerIsCopied() {
+        for editor in editors {
+            XCTAssertTrue(shouldCopy(app: editor, selected: nil), editor)
+        }
+    }
+
+    func testAnyOtherAppIsAlwaysCopied() {
+        for app in ["com.apple.TextEdit", "com.google.Chrome", "com.microsoft.VSCodeHelper", nil] as [String?] {
+            XCTAssertTrue(shouldCopy(app: app, selected: ""))
+            XCTAssertTrue(shouldCopy(app: app, selected: "text"))
+            XCTAssertTrue(shouldCopy(app: app, selected: nil))
+        }
+    }
+}
+
+final class CopyWaitTests: XCTestCase {
+    func testWaitsLongWhenAccessibilitySawASelectionOrDidNotAnswer() {
+        XCTAssertEqual(copyWait(selected: "text"), 1.5)
+        XCTAssertEqual(copyWait(selected: nil), 1.5)
+    }
+
+    func testWaitsShortWhenAccessibilitySawNothingSelected() {
+        XCTAssertEqual(copyWait(selected: ""), 0.5)
+    }
+}
+
+final class PutBackTests: XCTestCase {
+    private let text = NSPasteboard.PasteboardType("public.utf8-plain-text")
+
+    private func names(_ snapshot: PasteboardSnapshot) -> [[String]] {
+        snapshot.map { $0.map { "\($0.0.rawValue)=\(String(decoding: $0.1, as: UTF8.self))" } }
+    }
+
+    func testAnOrdinaryClipboardIsPutBackMarkedTemporary() {
+        let saved: PasteboardSnapshot = [
+            [(text, Data("one".utf8)), (.init("public.html"), Data("<b>one</b>".utf8))],
+            [(text, Data("two".utf8))],
+        ]
+        XCTAssertEqual(names(putBack(saved)), [
+            ["public.utf8-plain-text=one", "public.html=<b>one</b>", "org.nspasteboard.TransientType="],
+            ["public.utf8-plain-text=two", "org.nspasteboard.TransientType="],
+        ])
+    }
+
+    func testAnItemAlreadyMarkedTemporaryIsNotMarkedTwice() {
+        let saved: PasteboardSnapshot = [[(text, Data("one".utf8)), (.init("org.nspasteboard.TransientType"), Data())]]
+        XCTAssertEqual(names(putBack(saved)), names(saved))
+    }
+
+    func testAClipboardHoldingAPasswordIsNotPutBack() {
+        let saved: PasteboardSnapshot = [
+            [(text, Data("notes".utf8))],
+            [(text, Data("secret".utf8)), (.init("org.nspasteboard.ConcealedType"), Data())],
+        ]
+        XCTAssertTrue(putBack(saved).isEmpty)
+    }
+
+    func testAnEmptyClipboardStaysEmpty() {
+        XCTAssertTrue(putBack([]).isEmpty)
+    }
+
+    func testThePutBackClipboardHoldsTheTextAndTheMark() {
+        let pasteboard = NSPasteboard(name: .init("voisynk-test-\(UUID())"))
+        defer { pasteboard.releaseGlobally() }
+        pasteboard.clearContents()
+        pasteboard.setString("mine", forType: .string)
+        let saved = snapshot(pasteboard)
+        pasteboard.clearContents()
+        pasteboard.setString("copied selection", forType: .string)
+        restore(putBack(saved), to: pasteboard)
+        XCTAssertEqual(pasteboard.string(forType: .string), "mine")
+        XCTAssertTrue(pasteboard.types?.contains(.init("org.nspasteboard.TransientType")) ?? false)
+    }
+}
```

- [ ] **Step 2: Run the tests: they fail**

Run: `cd adapters/macos && swift test 2>&1 | grep -E "error:" | sort -u | head -4`
Expected: `error: cannot find 'copyKey' in scope` (and `copyWait`, `putBack`, `shouldCopy`): the tests don't compile.

- [ ] **Step 3: The code** (the pure functions; the helper reads the layout with ⌘ held and calls them, and drops its two wait constants)

```diff
diff --git a/adapters/macos/Sources/VoisynkMacCore/Copying.swift b/adapters/macos/Sources/VoisynkMacCore/Copying.swift
new file mode 100644
index 0000000..a66bf07
--- /dev/null
+++ b/adapters/macos/Sources/VoisynkMacCore/Copying.swift
@@ -0,0 +1,47 @@
+import AppKit
+
+/// The C key's position on QWERTY, posted when the keyboard layout can't say which key types "c".
+public let qwertyC: UInt16 = 8
+
+/// The key that types "c" with ⌘ held, from what each key types with ⌘ held: on Dvorak it's another key, and
+/// layouts such as "Dvorak – QWERTY ⌘" switch to QWERTY under ⌘. The lowest such key, or QWERTY's C when none does.
+public func copyKey(typing typed: [UInt16: String]) -> UInt16 {
+    typed.filter { $0.value == "c" }.keys.min() ?? qwertyC
+}
+
+/// Code editors that copy the whole current line when nothing is selected: VS Code, VS Code Insiders, Cursor and
+/// VSCodium by their bundle identifiers, and every JetBrains IDE.
+public func copiesTheLineWithoutASelection(_ bundleID: String?) -> Bool {
+    guard let bundleID else { return false }
+    let editors: Set<String> = [
+        "com.microsoft.VSCode", "com.microsoft.VSCodeInsiders", "com.todesktop.230313mzl4w4u92", "com.vscodium",
+    ]
+    return editors.contains(bundleID) || bundleID.hasPrefix("com.jetbrains.")
+}
+
+/// Whether to copy the selection. `selected` is Accessibility's selected text, nil when it didn't answer. Not in a
+/// code editor whose Accessibility reports an empty selection, as its copy would be the whole line; when
+/// Accessibility didn't answer there, it copies, as the selection can't be known otherwise.
+public func shouldCopy(app bundleID: String?, selected: String?) -> Bool {
+    !(selected == "" && copiesTheLineWithoutASelection(bundleID))
+}
+
+/// How long to wait for the app's copy. Short when Accessibility saw nothing selected (the copy may never come);
+/// otherwise long, also when Accessibility didn't answer: a copy landing after the wait would replace the person's
+/// clipboard for good, as nothing would put it back.
+public func copyWait(selected: String?) -> TimeInterval {
+    selected == "" ? 0.5 : 1.5
+}
+
+/// How a password manager marks a copied password (nspasteboard.org).
+public let concealedType = NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType")
+/// How a clipboard-history app is told not to record an entry (nspasteboard.org).
+public let transientType = NSPasteboard.PasteboardType("org.nspasteboard.TransientType")
+
+/// What to put back on the clipboard after the copy: what was there, marked temporary so a clipboard-history app
+/// doesn't record it again as a new entry. Nothing when it held a password: a password manager clears it only if
+/// nothing touched the clipboard since, so putting it back would keep it there.
+public func putBack(_ saved: PasteboardSnapshot) -> PasteboardSnapshot {
+    if saved.contains(where: { item in item.contains { $0.0 == concealedType } }) { return [] }
+    return saved.map { item in item.contains { $0.0 == transientType } ? item : item + [(transientType, Data())] }
+}
diff --git a/adapters/macos/Sources/voisynk-mac/VoisynkMac.swift b/adapters/macos/Sources/voisynk-mac/VoisynkMac.swift
index 6bc2969..7a5f8d3 100644
--- a/adapters/macos/Sources/voisynk-mac/VoisynkMac.swift
+++ b/adapters/macos/Sources/voisynk-mac/VoisynkMac.swift
@@ -7,6 +7,7 @@
 // Exit codes: 0 success; 2 a permission is missing ({"error", "code"}); 1 any other failure ({"error"}).
 import AppKit
 import ApplicationServices
+import Carbon.HIToolbox
 import ScreenCaptureKit
 import VoisynkMacCore
 
@@ -53,9 +54,9 @@ func selection() throws -> SelectionResult {
     let name = app?.localizedName ?? ""
     let accessible = app.flatMap { selectedText(pid: $0.processIdentifier) }
     let bounds = accessible?.0.isEmpty == false ? accessible?.1 : nil
-    // Accessibility saw a selection, so a copy is coming: give a slow app longer to answer.
-    let wait = accessible?.0.isEmpty == false ? expectedCopyWait : unexpectedCopyWait
-    let copied = copySelection(waitingUpTo: wait)
+    let selected = accessible?.0
+    let copied = shouldCopy(app: app?.bundleIdentifier, selected: selected)
+        ? copySelection(waitingUpTo: copyWait(selected: selected)) : ""
     if !copied.isEmpty {
         return SelectionResult(text: copied, bounds: bounds, app: name, pid: app?.processIdentifier, method: "copy")
     }
@@ -94,21 +95,18 @@ func selectedText(pid: pid_t) -> (String, Bounds?)? {
     return (text, bounds)
 }
 
-/// How long to wait for the app's copy when Accessibility reported a selection (a copy is expected).
-let expectedCopyWait: TimeInterval = 1.5
-/// How long to wait when Accessibility saw no selection (the copy may never come).
-let unexpectedCopyWait: TimeInterval = 0.5
 /// How often to check the clipboard while waiting.
 let copyPollInterval: TimeInterval = 0.02
 
-/// Copy the selection with ⌘C and read it, then put the clipboard back exactly as it was. "" when nothing was copied.
+/// Copy the selection with ⌘C and read it, then put the clipboard back as it was (`putBack`). "" when nothing was
+/// copied.
 func copySelection(waitingUpTo wait: TimeInterval) -> String {
     let pasteboard = NSPasteboard.general
     let saved = snapshot(pasteboard)
     let before = pasteboard.changeCount
 
     let source = CGEventSource(stateID: .combinedSessionState)
-    let keyC: CGKeyCode = 8
+    let keyC = CGKeyCode(copyKey(typing: keysTypedWithCommand()))
     for down in [true, false] {
         let event = CGEvent(keyboardEventSource: source, virtualKey: keyC, keyDown: down)
         event?.flags = .maskCommand
@@ -126,10 +124,33 @@ func copySelection(waitingUpTo wait: TimeInterval) -> String {
         text = pasteboard.string(forType: .string)
     }
 
-    restore(saved, to: pasteboard)
+    restore(putBack(saved), to: pasteboard)
     return text ?? ""
 }
 
+/// What each key of the current keyboard layout types with ⌘ held; empty when the layout can't be read.
+func keysTypedWithCommand() -> [UInt16: String] {
+    guard let source = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(),
+          let property = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData)
+    else { return [:] }
+    let layoutData = Unmanaged<CFData>.fromOpaque(property).takeUnretainedValue() as Data
+    let commandHeld = UInt32((cmdKey >> 8) & 0xFF)
+    var typed: [UInt16: String] = [:]
+    layoutData.withUnsafeBytes { bytes in
+        guard let layout = bytes.bindMemory(to: UCKeyboardLayout.self).baseAddress else { return }
+        for code in UInt16(0)..<128 {
+            var deadKeys: UInt32 = 0
+            var characters = [UniChar](repeating: 0, count: 4)
+            var length = 0
+            let status = UCKeyTranslate(
+                layout, code, UInt16(kUCKeyActionDown), commandHeld, UInt32(LMGetKbdType()),
+                OptionBits(kUCKeyTranslateNoDeadKeysMask), &deadKeys, characters.count, &length, &characters)
+            if status == noErr, length > 0 { typed[code] = String(utf16CodeUnits: characters, count: length) }
+        }
+    }
+    return typed
+}
+
 // MARK: - capture-text
 
 func captureText(in rect: Bounds) async throws -> CaptureResult {
```

- [ ] **Step 4: Run the tests: all pass, and build the helper the app runs**

Run: `cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1`
Expected: `Executed 145 tests, with 0 failures`.
Run: `cd adapters/macos && swift build -c release 2>&1 | grep -cE "warning|error"`
Expected: `0`.

- [ ] **Step 5: Commit**

```bash
git add adapters/macos/Sources/VoisynkMacCore/Copying.swift adapters/macos/Tests/VoisynkMacCoreTests/CopyingTests.swift adapters/macos/Sources/voisynk-mac/VoisynkMac.swift
git commit -m "fix(helper): ⌘C is the key that types c on the current layout; no whole line from code editors with nothing selected; a late copy is still put back, marked temporary, and a password is not put back"
```

---

### Task 2: The panel's buttons work on the first click

**Files:** Modify `apps/desktop/src-tauri/src/lib.rs`.

No test (Change 1): it's step 1 of the check on the Mac.

- [ ] **Step 1: The code** (`accept_first_mouse(true)` on the panel and the reader)

```diff
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index 0b0d5bb..5bc48dd 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -204,9 +204,12 @@ fn float_everywhere(window: &WebviewWindow) {
 fn float_everywhere(_window: &WebviewWindow) {}
 
 fn create_windows(app: &AppHandle) -> tauri::Result<()> {
+    // The panel and the reader take the click that activates them as a click on the page too (macOS gives it only
+    // to the window by default), so pause and play work on the first click.
     let panel = WebviewWindowBuilder::new(app, "panel", WebviewUrl::App("panel.html".into()))
         .title("Voisynk")
         .inner_size(420.0, 220.0)
+        .accept_first_mouse(true)
         .decorations(false)
         .always_on_top(true)
         .visible_on_all_workspaces(true)
@@ -219,6 +222,7 @@ fn create_windows(app: &AppHandle) -> tauri::Result<()> {
     WebviewWindowBuilder::new(app, "reader", WebviewUrl::App("reader.html".into()))
         .title("Voisynk")
         .inner_size(760.0, 640.0)
+        .accept_first_mouse(true)
         .visible(false)
         .build()?;
     let picker = WebviewWindowBuilder::new(app, "picker", WebviewUrl::App("picker.html".into()))
```

- [ ] **Step 2: Build, and the tests still pass**

Run: `cd apps/desktop/src-tauri && cargo build 2>&1 | grep -c "^warning"; cargo test --lib 2>&1 | grep "test result"`
Expected: `0`, then `ok. 169 passed`.

- [ ] **Step 3: Commit**

```bash
git add apps/desktop/src-tauri/src/lib.rs
git commit -m "fix(desktop): the panel's and the reader's buttons work on the first click"
```

---

### Task 3: Shortcuts paused while recording, said when taken, and saves one at a time

**Files:** Create `apps/desktop/src-tauri/src/shortcuts.rs`, `apps/desktop/src/settings/saves.ts`, `apps/desktop/src/settings/saves.test.ts`. Modify `apps/desktop/src-tauri/src/lib.rs`, `src/settings.rs`, `build.rs`, `capabilities/settings.json`, `apps/desktop/src/tauri.ts`, `src/settings/accelerator.ts`, `src/settings/accelerator.test.ts`, `src/settings/SettingsWindow.tsx`.

- [ ] **Step 1: The tests** (Rust: each action's keys; `Shown`'s JSON with `unavailable`, read back without it; the registry at launch, with a key another app has (logged once, tried again), paused and resumed (nothing registered twice), a key taken while paused, a change that registers (clears it, replaces the old key), one that fails (as it was), a change while paused; the menu labels; `pause_shortcuts` and `resume_shortcuts` only in Settings' capability; 24 commands; the refusal's JSON with `settings`; two changes under the settings lock can't interleave. Desktop: the saves sent one at a time, merged onto what Rust returned, after a refusal on what it kept; the notice under a row)

```diff
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index 5bc48dd..54f701a 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -13,6 +13,7 @@ mod prepare;
 mod report;
 mod settings;
 mod setup;
+mod shortcuts;
 mod updates;
 
 use std::cell::Cell;
@@ -1383,9 +1384,11 @@ mod tests {
                 "log_problem",
                 "open_permission_settings",
                 "open_report",
+                "pause_shortcuts",
                 "permissions",
                 "repair_engine",
                 "restart_engine",
+                "resume_shortcuts",
                 "show_log",
                 "update_settings",
                 "update_state"
@@ -1427,7 +1430,7 @@ mod tests {
                 commands.push(name);
             }
         }
-        assert_eq!(commands.len(), 22, "found: {commands:?}");
+        assert_eq!(commands.len(), 24, "found: {commands:?}");
         let build = include_str!("../build.rs");
         for name in commands {
             assert!(build.contains(&format!("\"{name}\",")), "{name} is not declared in build.rs");
@@ -1475,8 +1478,38 @@ mod tests {
         let preview = Preview::Shown { problem: 4, message: "Voisynk quit unexpectedly last time.".into(), text: "…".into(), crash: true };
         let json = serde_json::json!({ "state": "shown", "problem": 4, "message": "Voisynk quit unexpectedly last time.", "text": "…", "crash": true });
         assert_eq!(serde_json::to_value(preview).unwrap(), json);
-        let refused = Refusal { error: "Couldn't change launch at login. Try again.".into(), problem: Some(2) };
-        assert_eq!(serde_json::to_value(refused).unwrap(), serde_json::json!({ "error": "Couldn't change launch at login. Try again.", "problem": 2 }));
+        let kept = Shown { settings: Settings::default(), unavailable: vec![] };
+        let refused = Refusal { error: "Couldn't change launch at login. Try again.".into(), problem: Some(2), settings: Box::new(kept.clone()) };
+        let json = serde_json::json!({ "error": "Couldn't change launch at login. Try again.", "problem": 2, "settings": kept });
+        assert_eq!(serde_json::to_value(refused).unwrap(), json);
+    }
+
+    #[test]
+    fn two_changes_to_the_settings_cannot_interleave() {
+        // The first change is slow; the second, made meanwhile, waits for it and builds on what it kept.
+        let settings = Arc::new(Mutex::new(Settings::default()));
+        let slow = {
+            let settings = settings.clone();
+            thread::spawn(move || {
+                change_settings(&settings, |current| {
+                    thread::sleep(Duration::from_millis(100));
+                    (Settings { voice: "bf_emma".into(), ..current.clone() }, ())
+                })
+            })
+        };
+        thread::sleep(Duration::from_millis(20));
+        change_settings(&settings, |current| (Settings { speed: 1.5, ..current.clone() }, ()));
+        slow.join().unwrap();
+        let kept = settings.lock().unwrap().clone();
+        assert_eq!((kept.voice.as_str(), kept.speed), ("bf_emma", 1.5));
+    }
+
+    #[test]
+    fn change_settings_gives_back_what_the_change_answers() {
+        let settings = Mutex::new(Settings::default());
+        let answer = change_settings(&settings, |current| (Settings { autoplay: false, ..current.clone() }, current.autoplay));
+        assert!(answer);
+        assert!(!settings.lock().unwrap().autoplay);
     }
 
     #[test]
diff --git a/apps/desktop/src-tauri/src/settings.rs b/apps/desktop/src-tauri/src/settings.rs
index ceb6fc4..3446b5f 100644
--- a/apps/desktop/src-tauri/src/settings.rs
+++ b/apps/desktop/src-tauri/src/settings.rs
@@ -158,6 +158,29 @@ mod tests {
         assert_eq!(settings.speed, 1.0);
     }
 
+    #[test]
+    fn each_action_has_its_shortcut() {
+        let mut shortcuts = Shortcuts::default();
+        assert_eq!(shortcuts.keys(Action::ReadSelection), "Alt+Space");
+        assert_eq!(shortcuts.keys(Action::PickFromScreen), "Alt+Shift+Space");
+        shortcuts.set(Action::PickFromScreen, "Alt+P".into());
+        assert_eq!(shortcuts.pick_from_screen, "Alt+P");
+        assert_eq!(Action::BOTH, [Action::ReadSelection, Action::PickFromScreen]);
+    }
+
+    #[test]
+    fn the_windows_get_the_settings_with_the_shortcuts_that_are_unavailable() {
+        let shown = Shown { settings: Settings::default(), unavailable: vec![Action::ReadSelection] };
+        let json = serde_json::to_value(&shown).unwrap();
+        assert_eq!(json["unavailable"], json!(["readSelection"]));
+        assert_eq!(json["shortcuts"], json!({ "readSelection": "Alt+Space", "pickFromScreen": "Alt+Shift+Space" }));
+        assert_eq!(json["voice"], "af_heart");
+        // What a window sends back is read as settings: `unavailable` isn't kept.
+        assert_eq!(from_stored(Some(json)), Settings::default());
+        let both = Shown { settings: Settings::default(), unavailable: Action::BOTH.to_vec() };
+        assert_eq!(serde_json::to_value(&both).unwrap()["unavailable"], json!(["readSelection", "pickFromScreen"]));
+    }
+
     #[test]
     fn falls_back_to_defaults_for_nothing_or_garbage() {
         assert_eq!(from_stored(None), Settings::default());
diff --git a/apps/desktop/src-tauri/src/shortcuts.rs b/apps/desktop/src-tauri/src/shortcuts.rs
new file mode 100644
index 0000000..1e5af9b
--- /dev/null
+++ b/apps/desktop/src-tauri/src/shortcuts.rs
@@ -0,0 +1,167 @@
+#[cfg(test)]
+mod tests {
+    use super::*;
+    use std::cell::RefCell;
+
+    /// Global shortcuts as the tests see them: the keys registered, in order, and the keys another app has.
+    #[derive(Default)]
+    struct FakeKeys {
+        registered: RefCell<Vec<String>>,
+        taken: RefCell<Vec<String>>,
+    }
+
+    impl FakeKeys {
+        fn take(&self, keys: &str) {
+            self.taken.borrow_mut().push(keys.into());
+        }
+
+        fn free(&self, keys: &str) {
+            self.taken.borrow_mut().retain(|taken| taken != keys);
+        }
+
+        fn registered(&self) -> Vec<String> {
+            let mut registered = self.registered.borrow().clone();
+            registered.sort();
+            registered
+        }
+    }
+
+    impl Keys for FakeKeys {
+        fn register(&self, keys: &str) -> Result<(), String> {
+            if self.taken.borrow().iter().any(|taken| taken == keys) {
+                return Err(format!("{keys} is taken"));
+            }
+            // As the global-shortcut plugin does: a key registered twice is refused.
+            if self.registered.borrow().iter().any(|registered| registered == keys) {
+                return Err(format!("{keys} is registered already"));
+            }
+            self.registered.borrow_mut().push(keys.into());
+            Ok(())
+        }
+
+        fn unregister(&self, keys: &str) {
+            self.registered.borrow_mut().retain(|registered| registered != keys);
+        }
+    }
+
+    fn shortcuts() -> Shortcuts {
+        Shortcuts::default()
+    }
+
+    #[test]
+    fn both_shortcuts_are_registered_at_launch() {
+        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
+        assert!(registry.register_all(&shortcuts(), &keys).is_empty());
+        assert_eq!(keys.registered(), ["Alt+Shift+Space", "Alt+Space"]);
+        assert!(registry.unavailable().is_empty());
+    }
+
+    #[test]
+    fn a_shortcut_another_app_has_is_unavailable_and_the_log_says_why() {
+        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
+        keys.take("Alt+Space");
+        assert_eq!(registry.register_all(&shortcuts(), &keys), ["Couldn't register the shortcut Alt+Space: Alt+Space is taken"]);
+        assert_eq!(registry.unavailable(), [Action::ReadSelection]);
+        assert_eq!(keys.registered(), ["Alt+Shift+Space"]);
+    }
+
+    #[test]
+    fn an_unavailable_shortcut_is_tried_again_and_logged_once() {
+        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
+        keys.take("Alt+Space");
+        registry.register_all(&shortcuts(), &keys);
+        assert!(registry.register_all(&shortcuts(), &keys).is_empty());
+        assert_eq!(registry.unavailable(), [Action::ReadSelection]);
+        // The other app let it go: it's registered the next time.
+        keys.free("Alt+Space");
+        assert!(registry.register_all(&shortcuts(), &keys).is_empty());
+        assert!(registry.unavailable().is_empty());
+        assert_eq!(keys.registered(), ["Alt+Shift+Space", "Alt+Space"]);
+    }
+
+    #[test]
+    fn paused_shortcuts_are_unregistered_until_they_resume() {
+        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
+        registry.register_all(&shortcuts(), &keys);
+        registry.pause(&keys);
+        assert!(keys.registered().is_empty());
+        assert!(registry.unavailable().is_empty());
+        assert!(registry.register_all(&shortcuts(), &keys).is_empty());
+        assert_eq!(keys.registered(), ["Alt+Shift+Space", "Alt+Space"]);
+        // Resumed twice (the recording ended, then the window hid): nothing is registered twice.
+        assert!(registry.register_all(&shortcuts(), &keys).is_empty());
+        assert_eq!(keys.registered(), ["Alt+Shift+Space", "Alt+Space"]);
+    }
+
+    #[test]
+    fn a_shortcut_another_app_took_while_paused_is_unavailable_when_they_resume() {
+        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
+        registry.register_all(&shortcuts(), &keys);
+        registry.pause(&keys);
+        keys.take("Alt+Shift+Space");
+        assert_eq!(registry.register_all(&shortcuts(), &keys).len(), 1);
+        assert_eq!(registry.unavailable(), [Action::PickFromScreen]);
+    }
+
+    #[test]
+    fn choosing_a_shortcut_that_registers_makes_it_available() {
+        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
+        keys.take("Alt+Space");
+        registry.register_all(&shortcuts(), &keys);
+        assert_eq!(registry.change(Action::ReadSelection, "Alt+R", &keys), Ok(()));
+        assert!(registry.unavailable().is_empty());
+        assert_eq!(keys.registered(), ["Alt+R", "Alt+Shift+Space"]);
+    }
+
+    #[test]
+    fn a_new_shortcut_replaces_the_old_one() {
+        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
+        registry.register_all(&shortcuts(), &keys);
+        assert_eq!(registry.change(Action::PickFromScreen, "Alt+P", &keys), Ok(()));
+        assert_eq!(keys.registered(), ["Alt+P", "Alt+Space"]);
+    }
+
+    #[test]
+    fn a_change_that_fails_leaves_the_shortcut_as_it_was() {
+        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
+        keys.take("Alt+T");
+        registry.register_all(&shortcuts(), &keys);
+        assert_eq!(registry.change(Action::ReadSelection, "Alt+T", &keys), Err("Alt+T is taken".into()));
+        assert_eq!(keys.registered(), ["Alt+Shift+Space", "Alt+Space"]);
+        assert!(registry.unavailable().is_empty());
+    }
+
+    #[test]
+    fn an_unavailable_shortcut_stays_so_when_its_change_fails() {
+        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
+        keys.take("Alt+Shift+Space");
+        keys.take("Alt+T");
+        registry.register_all(&shortcuts(), &keys);
+        assert!(registry.change(Action::PickFromScreen, "Alt+T", &keys).is_err());
+        assert_eq!(registry.unavailable(), [Action::PickFromScreen]);
+    }
+
+    #[test]
+    fn a_shortcut_changed_while_paused_is_registered_once_when_they_resume() {
+        // Settings saves the recorded keys just before it resumes the shortcuts.
+        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
+        registry.register_all(&shortcuts(), &keys);
+        registry.pause(&keys);
+        assert_eq!(registry.change(Action::ReadSelection, "Alt+R", &keys), Ok(()));
+        let changed = Shortcuts { read_selection: "Alt+R".into(), ..shortcuts() };
+        assert!(registry.register_all(&changed, &keys).is_empty());
+        assert_eq!(keys.registered(), ["Alt+R", "Alt+Shift+Space"]);
+        assert!(registry.unavailable().is_empty());
+    }
+
+    #[test]
+    fn the_menu_says_when_a_shortcut_is_unavailable() {
+        let keys = shortcuts();
+        assert_eq!(menu_item(Action::ReadSelection, &keys, &[]), ("Read selection".to_string(), Some("Alt+Space".to_string())));
+        assert_eq!(menu_item(Action::PickFromScreen, &keys, &[]), ("Pick from screen".to_string(), Some("Alt+Shift+Space".to_string())));
+        let unavailable = [Action::ReadSelection];
+        assert_eq!(menu_item(Action::ReadSelection, &keys, &unavailable), ("Read selection — shortcut unavailable".to_string(), None));
+        assert_eq!(menu_item(Action::PickFromScreen, &keys, &unavailable), ("Pick from screen".to_string(), Some("Alt+Shift+Space".to_string())));
+        assert_eq!(menu_item(Action::PickFromScreen, &keys, &Action::BOTH), ("Pick from screen — shortcut unavailable".to_string(), None));
+    }
+}
diff --git a/apps/desktop/src/settings/accelerator.test.ts b/apps/desktop/src/settings/accelerator.test.ts
index 307a628..182fcd6 100644
--- a/apps/desktop/src/settings/accelerator.test.ts
+++ b/apps/desktop/src/settings/accelerator.test.ts
@@ -1,5 +1,5 @@
 import { describe, expect, it } from "vitest";
-import { recordKey, shortcutLabel } from "./accelerator";
+import { recordKey, shortcutLabel, unavailableNotice } from "./accelerator";
 
 const press = (code: string, key: string, mods: Partial<Record<"altKey" | "shiftKey" | "metaKey" | "ctrlKey", boolean>> = {}) => ({
   code,
@@ -82,3 +82,21 @@ describe("shortcutLabel", () => {
     expect(shortcutLabel("Control+Command+R")).toBe("⌃⌘R");
   });
 });
+
+describe("unavailableNotice", () => {
+  const shortcuts = { readSelection: "Alt+Space", pickFromScreen: "Control+Alt+P" };
+
+  it("says under a shortcut's row that another app uses its keys", () => {
+    const settings = { shortcuts, unavailable: ["readSelection" as const] };
+    expect(unavailableNotice(settings, "readSelection")).toBe("⌥Space is used by another app. Choose another shortcut.");
+    expect(unavailableNotice(settings, "pickFromScreen")).toBeNull();
+    expect(unavailableNotice({ shortcuts, unavailable: ["pickFromScreen"] }, "pickFromScreen")).toBe(
+      "⌃⌥P is used by another app. Choose another shortcut.",
+    );
+  });
+
+  it("says nothing when every shortcut is registered", () => {
+    expect(unavailableNotice({ shortcuts, unavailable: [] }, "readSelection")).toBeNull();
+    expect(unavailableNotice({ shortcuts }, "pickFromScreen")).toBeNull();
+  });
+});
diff --git a/apps/desktop/src/settings/saves.test.ts b/apps/desktop/src/settings/saves.test.ts
new file mode 100644
index 0000000..eed3bc6
--- /dev/null
+++ b/apps/desktop/src/settings/saves.test.ts
@@ -0,0 +1,125 @@
+import { describe, expect, it } from "vitest";
+import type { Settings } from "../tauri";
+import { oneAtATime } from "./saves";
+
+const base: Settings = {
+  voice: "af_heart",
+  speed: 1,
+  shortcuts: { readSelection: "Alt+Space", pickFromScreen: "Alt+Shift+Space" },
+  device: "auto",
+  launchAtLogin: false,
+  autoplay: true,
+  panelPosition: "text",
+  highlight: { enabled: true, style: "fill", color: "#ffe066", sentenceBand: true },
+  checkForUpdates: true,
+  unavailable: [],
+};
+
+/** update_settings as Settings calls it: each call is kept, and answered when the test says. */
+function rust() {
+  const sent: Settings[] = [];
+  const answers: { keep: (saved: Settings) => void; refuse: (err: unknown) => void }[] = [];
+  const send = (next: Settings) => {
+    sent.push(next);
+    return new Promise<Settings>((keep, refuse) => answers.push({ keep, refuse }));
+  };
+  const shown: Settings[] = [];
+  const refused: unknown[] = [];
+  const saves = oneAtATime(send, (saved) => shown.push(saved), (err) => refused.push(err));
+  return { sent, answers, shown, refused, saves };
+}
+
+const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
+
+describe("Settings' saves", () => {
+  it("sends a change at once when none is on its way, and shows what Rust kept", async () => {
+    const { sent, answers, shown, saves } = rust();
+    saves.save(base, { autoplay: false });
+    expect(sent).toEqual([{ ...base, autoplay: false }]);
+    answers[0].keep({ ...base, autoplay: false });
+    await settle();
+    expect(shown).toEqual([{ ...base, autoplay: false }]);
+  });
+
+  it("sends a change made while one is on its way after it, merged into what that one returned", async () => {
+    const { sent, answers, shown, saves } = rust();
+    saves.save(base, { shortcuts: { ...base.shortcuts, readSelection: "Alt+T" } });
+    saves.save({ ...base, shortcuts: { ...base.shortcuts, readSelection: "Alt+T" } }, { launchAtLogin: true });
+    expect(sent).toHaveLength(1);
+    // Rust couldn't use Alt+T and kept Alt+Space: the second save mustn't send Alt+T again.
+    answers[0].keep(base);
+    await settle();
+    expect(sent[1]).toEqual({ ...base, launchAtLogin: true });
+    expect(shown).toEqual([{ ...base, launchAtLogin: true }]);
+    answers[1].keep({ ...base, launchAtLogin: true });
+    await settle();
+    expect(shown).toEqual([{ ...base, launchAtLogin: true }, { ...base, launchAtLogin: true }]);
+  });
+
+  it("sends every change made meanwhile as one save, the latest of each winning", async () => {
+    const { sent, answers, saves } = rust();
+    saves.save(base, { autoplay: false });
+    saves.save(base, { launchAtLogin: true });
+    saves.save(base, { speed: 1.5 });
+    saves.save(base, { launchAtLogin: false });
+    answers[0].keep({ ...base, autoplay: false });
+    await settle();
+    expect(sent).toEqual([
+      { ...base, autoplay: false },
+      { ...base, autoplay: false, launchAtLogin: false, speed: 1.5 },
+    ]);
+  });
+
+  it("says what was waiting, to keep it on screen over what an event brings", async () => {
+    const { answers, saves } = rust();
+    expect(saves.waiting()).toEqual({});
+    saves.save(base, { autoplay: false });
+    expect(saves.waiting()).toEqual({});
+    saves.save(base, { speed: 1.5 });
+    expect(saves.waiting()).toEqual({ speed: 1.5 });
+    answers[0].keep(base);
+    await settle();
+    expect(saves.waiting()).toEqual({});
+  });
+
+  it("shows a refusal, and what Rust kept, and sends the change waiting on what it kept", async () => {
+    const { sent, answers, shown, refused, saves } = rust();
+    saves.save(base, { launchAtLogin: true });
+    saves.save({ ...base, launchAtLogin: true }, { autoplay: false });
+    const refusal = { error: "Couldn't change launch at login. Try again.", problem: 2, settings: base };
+    answers[0].refuse(refusal);
+    await settle();
+    expect(refused).toEqual([refusal]);
+    expect(sent[1]).toEqual({ ...base, autoplay: false });
+    expect(shown).toEqual([{ ...base, autoplay: false }]);
+  });
+
+  it("shows what Rust kept after a refusal with nothing waiting", async () => {
+    const { answers, shown, refused, saves } = rust();
+    saves.save(base, { launchAtLogin: true });
+    answers[0].refuse({ error: "Couldn't change launch at login. Try again.", problem: null, settings: base });
+    await settle();
+    expect(refused).toHaveLength(1);
+    expect(shown).toEqual([base]);
+  });
+
+  it("sends the change waiting on what was sent when the failure says nothing kept", async () => {
+    const { sent, answers, shown, refused, saves } = rust();
+    saves.save(base, { autoplay: false });
+    saves.save(base, { speed: 1.5 });
+    answers[0].refuse("The window is gone");
+    await settle();
+    expect(refused).toEqual(["The window is gone"]);
+    expect(sent[1]).toEqual({ ...base, autoplay: false, speed: 1.5 });
+    expect(shown).toEqual([{ ...base, autoplay: false, speed: 1.5 }]);
+  });
+
+  it("sends at once again once the saves on their way are answered", async () => {
+    const { sent, answers, saves } = rust();
+    saves.save(base, { autoplay: false });
+    answers[0].keep({ ...base, autoplay: false });
+    await settle();
+    saves.save({ ...base, autoplay: false }, { speed: 2 });
+    expect(sent).toEqual([{ ...base, autoplay: false }, { ...base, autoplay: false, speed: 2 }]);
+  });
+});
```

- [ ] **Step 2: Run the tests: they fail**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep -E "^error" | sort -u | head -6`
Expected: errors such as ``cannot find type `Action` in this scope``, ``cannot find type `Registry` in this scope``, ``cannot find trait `Keys` in this scope``, ``cannot find function `menu_item` in this scope``, ``cannot find function `change_settings` in this scope`` and ``cannot find struct, variant or union type `Shown` in this scope``: the tests don't compile.
Run: `cd apps/desktop && npx vitest run 2>&1 | grep -E "Test Files|Tests "`
Expected: `Test Files  2 failed | 13 passed (15)` and `Tests  2 failed | 110 passed (112)`: `saves.ts` doesn't exist, and `unavailableNotice` isn't exported.

- [ ] **Step 3: The code** (the registry and the menu labels; `Action` and `Shown`; the commands, the window hiding, the launch, `update_settings` under `change_settings`; Settings pauses and resumes around recording, shows the notice and saves through `oneAtATime`)

```diff
diff --git a/apps/desktop/src-tauri/build.rs b/apps/desktop/src-tauri/build.rs
index a727fa1..a1d1564 100644
--- a/apps/desktop/src-tauri/build.rs
+++ b/apps/desktop/src-tauri/build.rs
@@ -12,6 +12,8 @@ const COMMANDS: &[&str] = &[
     "open_report",
     "get_settings",
     "update_settings",
+    "pause_shortcuts",
+    "resume_shortcuts",
     "permissions",
     "open_permission_settings",
     "picker_done",
diff --git a/apps/desktop/src-tauri/capabilities/settings.json b/apps/desktop/src-tauri/capabilities/settings.json
index a381eb0..203c5ad 100644
--- a/apps/desktop/src-tauri/capabilities/settings.json
+++ b/apps/desktop/src-tauri/capabilities/settings.json
@@ -1,7 +1,7 @@
 {
   "$schema": "../gen/schemas/desktop-schema.json",
   "identifier": "settings",
-  "description": "Settings: the settings, the engine's status and controls, the permissions, and updates.",
+  "description": "Settings: the settings, pausing the shortcuts while one is recorded, the engine's status and controls, the permissions, and updates.",
   "windows": [
     "settings"
   ],
@@ -16,6 +16,8 @@
     "allow-open-report",
     "allow-get-settings",
     "allow-update-settings",
+    "allow-pause-shortcuts",
+    "allow-resume-shortcuts",
     "allow-permissions",
     "allow-open-permission-settings",
     "allow-update-state",
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index 54f701a..5f56d5f 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -42,7 +42,8 @@ use highlight::{screen_start_line, start_line, Ending, HighlightEvent, Highlight
 use paths::Paths;
 use placement::{place, Rect};
 use report::{Kind, Outbox, ProblemId, Reports, Versions};
-use settings::{HighlightSettings, Settings};
+use settings::{Action, HighlightSettings, Settings, Shown};
+use shortcuts::Registry;
 use setup::Install;
 use updates::{UpdateState, Updates};
 
@@ -65,6 +66,8 @@ struct AppState {
     panel_grows_up: AtomicBool,
     /// The bar's height when it last showed: a reading in the app shows as the bar from the start (fit_panel).
     bar_height: Mutex<f64>,
+    /// The global shortcuts registered, and those another app has. Locked after `settings` when both are.
+    shortcuts: Mutex<Registry>,
     /// The menu-bar items that show the two shortcuts.
     read_item: MenuItem<Wry>,
     pick_item: MenuItem<Wry>,
@@ -791,71 +794,136 @@ fn fit_panel(app: AppHandle, height: f64, bar: bool) {
     }
 }
 
+/// The global-shortcut plugin, as the shortcut registry takes it.
+struct GlobalKeys<'a>(&'a AppHandle);
+
+impl shortcuts::Keys for GlobalKeys<'_> {
+    fn register(&self, keys: &str) -> Result<(), String> {
+        let shortcut = Shortcut::from_str(keys).map_err(|err| err.to_string())?;
+        self.0.global_shortcut().register(shortcut).map_err(|err| err.to_string())
+    }
+
+    fn unregister(&self, keys: &str) {
+        if let Ok(shortcut) = Shortcut::from_str(keys) {
+            let _ = self.0.global_shortcut().unregister(shortcut);
+        }
+    }
+}
+
+/// `settings` as the windows get them, with the shortcuts that are unavailable.
+fn shown(state: &AppState, settings: Settings) -> Shown {
+    Shown { settings, unavailable: state.shortcuts.lock().unwrap().unavailable() }
+}
+
+/// The menu-bar items for the two shortcuts: each with its keys, or saying it's unavailable. Posted to the main thread
+/// (run there and then if this is it), with no lock held.
+fn show_shortcuts(app: &AppHandle, shown: &Shown) {
+    let state = app.state::<AppState>();
+    let items = [(state.read_item.clone(), Action::ReadSelection), (state.pick_item.clone(), Action::PickFromScreen)]
+        .map(|(item, action)| (item, shortcuts::menu_item(action, &shown.settings.shortcuts, &shown.unavailable)));
+    let _ = app.run_on_main_thread(move || {
+        for (item, (text, keys)) in items {
+            let _ = item.set_text(text);
+            let _ = item.set_accelerator(keys);
+        }
+    });
+}
+
+/// Register the shortcuts that aren't: at launch, and when Settings stops recording one. One another app has is
+/// unavailable: the log says why, and the menu and Settings say so.
+fn register_shortcuts(app: &AppHandle) {
+    let Some(state) = app.try_state::<AppState>() else { return };
+    let (lines, changed, shown) = {
+        let settings = state.settings.lock().unwrap();
+        let mut registry = state.shortcuts.lock().unwrap();
+        let before = registry.unavailable();
+        let lines = registry.register_all(&settings.shortcuts, &GlobalKeys(app));
+        let unavailable = registry.unavailable();
+        (lines, unavailable != before, Shown { settings: settings.clone(), unavailable })
+    };
+    for line in lines {
+        log_detail(app, &line);
+    }
+    if changed {
+        show_shortcuts(app, &shown);
+        let _ = app.emit("settings-changed", shown);
+    }
+}
+
+/// Settings is recording a shortcut: both are unregistered, so pressing one is recorded rather than run. They come
+/// back with resume_shortcuts, or when the Settings window hides.
 #[tauri::command]
-fn get_settings(state: State<AppState>) -> Settings {
-    state.settings.lock().unwrap().clone()
+fn pause_shortcuts(app: AppHandle, state: State<AppState>) {
+    state.shortcuts.lock().unwrap().pause(&GlobalKeys(&app));
 }
 
-/// Why a change in Settings couldn't be applied: in plain words, and the problem it was logged as, if it can be
-/// reported.
+#[tauri::command]
+fn resume_shortcuts(app: AppHandle) {
+    register_shortcuts(&app);
+}
+
+#[tauri::command]
+fn get_settings(state: State<AppState>) -> Shown {
+    let settings = state.settings.lock().unwrap().clone();
+    shown(&state, settings)
+}
+
+/// Why a change in Settings couldn't be applied: in plain words, the problem it was logged as, if it can be
+/// reported, and the settings kept.
 #[derive(Debug, Serialize)]
 struct Refusal {
     error: String,
     problem: Option<ProblemId>,
+    settings: Box<Shown>,
+}
+
+/// Change the settings under their lock, held for the whole change so that two changes can't interleave and undo each
+/// other: `change` gets the settings as they are, and gives what to keep and what to answer.
+fn change_settings<T>(settings: &Mutex<Settings>, change: impl FnOnce(&Settings) -> (Settings, T)) -> T {
+    let mut held = settings.lock().unwrap();
+    let (kept, answer) = change(&held);
+    *held = kept;
+    answer
 }
 
 /// Save `next`, applying what changed: shortcuts are re-registered (a key that can't be registered keeps the
 /// old one and returns an error), a new device restarts the engine, and launch at login is turned on or off.
 #[tauri::command]
-fn update_settings(app: AppHandle, state: State<AppState>, next: Settings) -> Result<Settings, Refusal> {
-    let previous = state.settings.lock().unwrap().clone();
+fn update_settings(app: AppHandle, state: State<AppState>, next: Settings) -> Result<Shown, Refusal> {
     let next = next.checked();
-    let mut saved = next.clone();
-    let mut problem = None;
-    for (old, new, slot) in [
-        (&previous.shortcuts.read_selection, &next.shortcuts.read_selection, 0),
-        (&previous.shortcuts.pick_from_screen, &next.shortcuts.pick_from_screen, 1),
-    ] {
-        if old == new {
-            continue;
-        }
-        let shortcuts = app.global_shortcut();
-        let registered = Shortcut::from_str(new)
-            .map_err(|err| err.to_string())
-            .and_then(|key| shortcuts.register(key).map_err(|err| err.to_string()));
-        match registered {
-            Ok(()) => {
-                if let Ok(key) = Shortcut::from_str(old) {
-                    let _ = shortcuts.unregister(key);
+    let (previous, saved, problem) = change_settings(&state.settings, |previous| {
+        let mut saved = next.clone();
+        let mut problem = None;
+        {
+            let mut registry = state.shortcuts.lock().unwrap();
+            for action in Action::BOTH {
+                let (old, new) = (previous.shortcuts.keys(action), next.shortcuts.keys(action));
+                if old == new {
+                    continue;
+                }
+                if let Err(err) = registry.change(action, new, &GlobalKeys(&app)) {
+                    log_detail(&app, &format!("Couldn't register the shortcut {new}: {err}"));
+                    problem = Some((format!("Couldn't use {new} as a shortcut. Another app may already use it."), None));
+                    saved.shortcuts.set(action, old.to_string());
                 }
-            }
-            Err(err) => {
-                log_detail(&app, &format!("Couldn't register the shortcut {new}: {err}"));
-                problem = Some(Refusal { error: format!("Couldn't use {new} as a shortcut. Another app may already use it."), problem: None });
-                if slot == 0 { saved.shortcuts.read_selection = old.clone() } else { saved.shortcuts.pick_from_screen = old.clone() }
             }
         }
-    }
-    if previous.launch_at_login != next.launch_at_login {
-        let autostart = app.autolaunch();
-        let result = if next.launch_at_login { autostart.enable() } else { autostart.disable() };
-        if let Err(err) = result {
-            let shown = "Couldn't change launch at login. Try again.";
-            let id = note_problem(&app, Kind::LaunchAtLogin, shown, &format!("Couldn't change launch at login: {err}"));
-            problem = Some(Refusal { error: shown.into(), problem: id });
-            saved.launch_at_login = previous.launch_at_login;
+        if previous.launch_at_login != next.launch_at_login {
+            let autostart = app.autolaunch();
+            let result = if next.launch_at_login { autostart.enable() } else { autostart.disable() };
+            if let Err(err) = result {
+                let shown = "Couldn't change launch at login. Try again.";
+                let id = note_problem(&app, Kind::LaunchAtLogin, shown, &format!("Couldn't change launch at login: {err}"));
+                problem = Some((shown.to_string(), id));
+                saved.launch_at_login = previous.launch_at_login;
+            }
         }
-    }
-    *state.settings.lock().unwrap() = saved.clone();
-    save_settings(&app, &saved);
+        save_settings(&app, &saved);
+        (saved.clone(), (previous.clone(), saved, problem))
+    });
+    let shown = shown(&state, saved.clone());
     if previous.shortcuts != saved.shortcuts {
-        // The menu-bar items show the shortcuts. Posted to the main thread (run there and then if this is it), with
-        // no lock held.
-        let (read_item, pick_item, keys) = (state.read_item.clone(), state.pick_item.clone(), saved.shortcuts.clone());
-        let _ = app.run_on_main_thread(move || {
-            let _ = read_item.set_accelerator(Some(&keys.read_selection));
-            let _ = pick_item.set_accelerator(Some(&keys.pick_from_screen));
-        });
+        show_shortcuts(&app, &shown);
     }
     // Taken at the engine's next start: it only decides what the engine warms up first.
     if previous.voice != saved.voice {
@@ -877,10 +945,10 @@ fn update_settings(app: AppHandle, state: State<AppState>, next: Settings) -> Re
             end_highlight_telling(&app, "turned off in Settings");
         }
     }
-    let _ = app.emit("settings-changed", saved.clone());
+    let _ = app.emit("settings-changed", shown.clone());
     match problem {
-        Some(refusal) => Err(refusal),
-        None => Ok(saved),
+        Some((error, problem)) => Err(Refusal { error, problem, settings: Box::new(shown) }),
+        None => Ok(shown),
     }
 }
 
@@ -1169,6 +1237,8 @@ pub fn run() {
             open_report,
             get_settings,
             update_settings,
+            pause_shortcuts,
+            resume_shortcuts,
             permissions,
             open_permission_settings,
             picker_done,
@@ -1229,6 +1299,7 @@ pub fn run() {
                 highlight_generation: AtomicU64::new(0),
                 panel_grows_up: AtomicBool::new(false),
                 bar_height: Mutex::new(BAR_HEIGHT),
+                shortcuts: Mutex::new(Registry::default()),
                 read_item,
                 pick_item,
                 reports,
@@ -1242,13 +1313,7 @@ pub fn run() {
                 show_report(&handle, crash);
             }
 
-            for key in [&settings.shortcuts.read_selection, &settings.shortcuts.pick_from_screen] {
-                if let Ok(shortcut) = Shortcut::from_str(key) {
-                    if let Err(err) = handle.global_shortcut().register(shortcut) {
-                        log_detail(&handle, &format!("Couldn't register the shortcut {key}: {err}"));
-                    }
-                }
-            }
+            register_shortcuts(&handle);
             // The first launch: setup starts with the engine, and the Welcome window shows it and the permissions.
             if engine.first_run() {
                 show_and_focus(&handle, "welcome");
@@ -1261,6 +1326,10 @@ pub fn run() {
             Ok(())
         })
         .on_window_event(|window, event| {
+            // A pause outlives no window: Settings closing while it records a shortcut brings them back.
+            if window.label() == "settings" && matches!(event, WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed) {
+                register_shortcuts(window.app_handle());
+            }
             // Closing a window hides it: the app keeps running in the menu bar.
             if let WindowEvent::CloseRequested { api, .. } = event {
                 api.prevent_close();
diff --git a/apps/desktop/src-tauri/src/settings.rs b/apps/desktop/src-tauri/src/settings.rs
index 3446b5f..7c493fe 100644
--- a/apps/desktop/src-tauri/src/settings.rs
+++ b/apps/desktop/src-tauri/src/settings.rs
@@ -17,6 +17,35 @@ impl Default for Shortcuts {
     }
 }
 
+/// What a global shortcut does: one of the two, named as `Shortcuts` names its keys.
+#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
+#[serde(rename_all = "camelCase")]
+pub enum Action {
+    ReadSelection,
+    PickFromScreen,
+}
+
+impl Action {
+    pub const BOTH: [Action; 2] = [Action::ReadSelection, Action::PickFromScreen];
+}
+
+impl Shortcuts {
+    /// The keys for `action`, e.g. "Alt+Space".
+    pub fn keys(&self, action: Action) -> &str {
+        match action {
+            Action::ReadSelection => &self.read_selection,
+            Action::PickFromScreen => &self.pick_from_screen,
+        }
+    }
+
+    pub fn set(&mut self, action: Action, keys: String) {
+        match action {
+            Action::ReadSelection => self.read_selection = keys,
+            Action::PickFromScreen => self.pick_from_screen = keys,
+        }
+    }
+}
+
 /// How the spoken word is drawn on the app's text.
 #[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
 #[serde(rename_all = "camelCase")]
@@ -78,6 +107,15 @@ impl Default for Settings {
     }
 }
 
+/// The settings as the windows get them: with the shortcuts that couldn't be registered, as another app has their
+/// keys. Those aren't saved: settings a window sends back are read without them.
+#[derive(Clone, Debug, PartialEq, Serialize)]
+pub struct Shown {
+    #[serde(flatten)]
+    pub settings: Settings,
+    pub unavailable: Vec<Action>,
+}
+
 /// The key in the settings file.
 pub const KEY: &str = "settings";
 /// The settings file, in the app's data folder.
diff --git a/apps/desktop/src-tauri/src/shortcuts.rs b/apps/desktop/src-tauri/src/shortcuts.rs
index 1e5af9b..326852a 100644
--- a/apps/desktop/src-tauri/src/shortcuts.rs
+++ b/apps/desktop/src-tauri/src/shortcuts.rs
@@ -1,3 +1,88 @@
+//! The two global shortcuts: registered at launch, paused while Settings records a new one, and which couldn't be
+//! registered because another app has their keys (the menu and Settings say so).
+
+use std::collections::{BTreeMap, BTreeSet};
+
+use crate::settings::{Action, Shortcuts};
+
+/// Registers and unregisters global shortcuts: the global-shortcut plugin, or the tests' own.
+pub trait Keys {
+    fn register(&self, keys: &str) -> Result<(), String>;
+    fn unregister(&self, keys: &str);
+}
+
+/// The shortcuts registered, with their keys, and those that couldn't be.
+#[derive(Debug, Default)]
+pub struct Registry {
+    registered: BTreeMap<Action, String>,
+    unavailable: BTreeSet<Action>,
+}
+
+impl Registry {
+    /// Register every shortcut that isn't (at launch, and when Settings stops recording one); one that can't be is
+    /// unavailable. The log's lines for those that just became unavailable: one already unavailable is tried again,
+    /// but said once.
+    pub fn register_all(&mut self, shortcuts: &Shortcuts, keys: &impl Keys) -> Vec<String> {
+        let mut lines = Vec::new();
+        for action in Action::BOTH {
+            let wanted = shortcuts.keys(action);
+            if self.registered.get(&action).map(String::as_str) == Some(wanted) {
+                continue;
+            }
+            if let Some(old) = self.registered.remove(&action) {
+                keys.unregister(&old);
+            }
+            match keys.register(wanted) {
+                Ok(()) => {
+                    self.registered.insert(action, wanted.to_string());
+                    self.unavailable.remove(&action);
+                }
+                Err(err) => {
+                    if self.unavailable.insert(action) {
+                        lines.push(format!("Couldn't register the shortcut {wanted}: {err}"));
+                    }
+                }
+            }
+        }
+        lines
+    }
+
+    /// Unregister both, so that Settings can record them as keys (register_all brings them back).
+    pub fn pause(&mut self, keys: &impl Keys) {
+        for (_, old) in std::mem::take(&mut self.registered) {
+            keys.unregister(&old);
+        }
+    }
+
+    /// Change `action`'s shortcut to `new`: registered, it replaces the old one, which is unregistered, and isn't
+    /// unavailable any more. Otherwise everything stays as it was, and the error says why.
+    pub fn change(&mut self, action: Action, new: &str, keys: &impl Keys) -> Result<(), String> {
+        keys.register(new)?;
+        if let Some(old) = self.registered.insert(action, new.to_string()) {
+            keys.unregister(&old);
+        }
+        self.unavailable.remove(&action);
+        Ok(())
+    }
+
+    pub fn unavailable(&self) -> Vec<Action> {
+        self.unavailable.iter().copied().collect()
+    }
+}
+
+/// The menu item for `action`: its name and its shortcut, or the name saying the shortcut is unavailable, without one.
+pub fn menu_item(action: Action, shortcuts: &Shortcuts, unavailable: &[Action]) -> (String, Option<String>) {
+    let name = match action {
+        Action::ReadSelection => "Read selection",
+        Action::PickFromScreen => "Pick from screen",
+    };
+    if unavailable.contains(&action) {
+        (format!("{name} — shortcut unavailable"), None)
+    } else {
+        (name.to_string(), Some(shortcuts.keys(action).to_string()))
+    }
+}
+
 #[cfg(test)]
 mod tests {
     use super::*;
diff --git a/apps/desktop/src/settings/SettingsWindow.tsx b/apps/desktop/src/settings/SettingsWindow.tsx
index 88d25a4..795a96f 100644
--- a/apps/desktop/src/settings/SettingsWindow.tsx
+++ b/apps/desktop/src/settings/SettingsWindow.tsx
@@ -16,9 +16,10 @@ import {
   type Settings,
   type Shortcuts,
 } from "../tauri";
-import { recordKey, shortcutLabel } from "./accelerator";
+import { recordKey, shortcutLabel, unavailableNotice } from "./accelerator";
 import { CacheRow } from "./CacheRow";
 import { PermissionList } from "./PermissionList";
+import { oneAtATime } from "./saves";
 import { UpdatesSection } from "./UpdatesSection";
 
 const POSITIONS: { value: PanelPosition; label: string }[] = [
@@ -62,6 +63,18 @@ export function SettingsWindow() {
     setSettings(next);
   }
 
+  // One save at a time: a change made while one is on its way is sent after it, on what Rust kept.
+  const saves = useRef(
+    oneAtATime(
+      (next) => commands.updateSettings(next),
+      show,
+      (err) => {
+        setProblem(message(err));
+        setProblemId(problemOf(err));
+      },
+    ),
+  ).current;
+
   useEffect(() => {
     let live = true;
     // An event heard is at least as new as the first fetch's answer, which then mustn't overwrite it.
@@ -72,7 +85,7 @@ export function SettingsWindow() {
       setProblem(shown);
     });
     const stops = [
-      listen<Settings>("settings-changed", (event) => show(event.payload)),
+      listen<Settings>("settings-changed", (event) => show({ ...event.payload, ...saves.waiting() })),
       listen<EngineStatus>("engine-status", (event) => {
         heard = true;
         setEngine(event.payload);
@@ -91,15 +104,11 @@ export function SettingsWindow() {
 
   function save(changes: Partial<Settings>) {
     if (!latest.current) return;
-    const next = { ...latest.current, ...changes };
-    show(next);
+    const current = latest.current;
+    show({ ...current, ...changes });
     setProblem(null);
     setProblemId(null);
-    // On a rejection, "settings-changed" brings back what was saved.
-    commands.updateSettings(next).then(show, (err) => {
-      setProblem(message(err));
-      setProblemId(problemOf(err));
-    });
+    saves.save(current, changes);
   }
 
   function saveHighlight(changes: Partial<HighlightSettings>) {
@@ -120,6 +129,8 @@ export function SettingsWindow() {
 
   useEffect(() => {
     if (!recording) return;
+    // While recording, the shortcuts are paused: pressing one records it rather than reading.
+    void commands.pauseShortcuts().catch(() => {});
     const stop = () => setRecording(null);
     const onKey = (event: KeyboardEvent) => {
       event.preventDefault();
@@ -141,6 +152,7 @@ export function SettingsWindow() {
       document.removeEventListener("keydown", onKey);
       document.removeEventListener("pointerdown", onPointer);
       window.removeEventListener("blur", stop);
+      void commands.resumeShortcuts().catch(() => {});
     };
   }, [recording]);
 
@@ -157,35 +169,43 @@ export function SettingsWindow() {
   return (
     <div className="settings-page">
       <h2>Shortcuts</h2>
-      {SHORTCUTS.map(({ key, label }) => (
-        <div key={key}>
-          <div className="settings-row">
-            <span>{label}</span>
-            <button
-              type="button"
-              ref={recording === key ? recordingButton : undefined}
-              aria-pressed={recording === key}
-              aria-label={
-                recording === key
-                  ? `${label} shortcut: press the keys, or Esc to cancel`
-                  : `${label} shortcut, ${shortcutLabel(settings.shortcuts[key])}. Press to change`
-              }
-              onClick={() => {
-                setRefusal(null);
-                setRecording(key);
-              }}
-              onBlur={() => setRecording(null)}
-            >
-              {recording === key ? "Press the keys… (Esc cancels)" : shortcutLabel(settings.shortcuts[key])}
-            </button>
+      {SHORTCUTS.map(({ key, label }) => {
+        const notice = recording === key ? null : unavailableNotice(settings, key);
+        return (
+          <div key={key}>
+            <div className="settings-row">
+              <span>{label}</span>
+              <button
+                type="button"
+                ref={recording === key ? recordingButton : undefined}
+                aria-pressed={recording === key}
+                aria-label={
+                  recording === key
+                    ? `${label} shortcut: press the keys, or Esc to cancel`
+                    : `${label} shortcut, ${shortcutLabel(settings.shortcuts[key])}. Press to change`
+                }
+                onClick={() => {
+                  setRefusal(null);
+                  setRecording(key);
+                }}
+                onBlur={() => setRecording(null)}
+              >
+                {recording === key ? "Press the keys… (Esc cancels)" : shortcutLabel(settings.shortcuts[key])}
+              </button>
+            </div>
+            {recording === key && refusal && (
+              <p className="settings-problem settings-refusal" role="alert">
+                {refusal}
+              </p>
+            )}
+            {notice && (
+              <p className="settings-problem settings-refusal" role="alert">
+                {notice}
+              </p>
+            )}
           </div>
-          {recording === key && refusal && (
-            <p className="settings-problem settings-refusal" role="alert">
-              {refusal}
-            </p>
-          )}
-        </div>
-      ))}
+        );
+      })}
 
       <h2>Reading</h2>
       <div className="settings-row">
diff --git a/apps/desktop/src/settings/accelerator.ts b/apps/desktop/src/settings/accelerator.ts
index 579635f..10a8631 100644
--- a/apps/desktop/src/settings/accelerator.ts
+++ b/apps/desktop/src/settings/accelerator.ts
@@ -1,3 +1,5 @@
+import type { Settings, Shortcuts } from "../tauri";
+
 /** The parts of a key press a shortcut recorder needs (a subset of KeyboardEvent). */
 export interface KeyPress {
   key: string;
@@ -64,6 +66,12 @@ export function recordKey(press: KeyPress): Recorded {
   return { kind: "save", keys };
 }
 
+/** What Settings says under a shortcut's row when it couldn't be registered, as another app has its keys; else null. */
+export function unavailableNotice(settings: Pick<Settings, "shortcuts" | "unavailable">, key: keyof Shortcuts): string | null {
+  if (!settings.unavailable?.includes(key)) return null;
+  return `${shortcutLabel(settings.shortcuts[key])} is used by another app. Choose another shortcut.`;
+}
+
 /** "Alt+Shift+Space" → "⌥⇧Space", for showing a shortcut. */
 export function shortcutLabel(accelerator: string): string {
   const symbols: Record<string, string> = { Control: "⌃", Alt: "⌥", Shift: "⇧", Command: "⌘", CommandOrControl: "⌘" };
diff --git a/apps/desktop/src/settings/saves.ts b/apps/desktop/src/settings/saves.ts
new file mode 100644
index 0000000..68e0f8e
--- /dev/null
+++ b/apps/desktop/src/settings/saves.ts
@@ -0,0 +1,60 @@
+// Settings' changes reach Rust one at a time: two quick changes sent together could each be built on what was there
+// before the other, and the one answered last would undo the first.
+import type { Settings } from "../tauri";
+
+export interface Saves {
+  /** Save `changes` made on top of `current` (what Settings shows): sent at once when no save is on its way; otherwise
+   * after it, merged into what that one returned. */
+  save(current: Settings, changes: Partial<Settings>): void;
+  /** The changes waiting to be sent: kept on screen over the settings an event brings meanwhile. */
+  waiting(): Partial<Settings>;
+}
+
+/** What a refusal says was kept (update_settings' Refusal), or null for any other failure. */
+function kept(err: unknown): Settings | null {
+  if (err && typeof err === "object" && "settings" in err && err.settings && typeof err.settings === "object") {
+    return err.settings as Settings;
+  }
+  return null;
+}
+
+/**
+ * Saves sent with `send` one at a time. `onSaved` gets what Rust kept (with the changes waiting on top, until they're
+ * sent too), and `onRefused` a save's failure, after which the changes waiting are sent on what Rust kept.
+ */
+export function oneAtATime(
+  send: (next: Settings) => Promise<Settings>,
+  onSaved: (saved: Settings) => void,
+  onRefused: (err: unknown) => void,
+): Saves {
+  let sending = false;
+  let waiting: Partial<Settings> | null = null;
+
+  function sendNow(next: Settings) {
+    sending = true;
+    send(next).then(answered, (err) => {
+      onRefused(err);
+      answered(kept(err) ?? next);
+    });
+  }
+
+  function answered(saved: Settings) {
+    if (!waiting) {
+      sending = false;
+      onSaved(saved);
+      return;
+    }
+    const next = { ...saved, ...waiting };
+    waiting = null;
+    onSaved(next);
+    sendNow(next);
+  }
+
+  return {
+    save(current, changes) {
+      if (sending) waiting = { ...waiting, ...changes };
+      else sendNow({ ...current, ...changes });
+    },
+    waiting: () => ({ ...waiting }),
+  };
+}
diff --git a/apps/desktop/src/tauri.ts b/apps/desktop/src/tauri.ts
index d94ad54..0ec901a 100644
--- a/apps/desktop/src/tauri.ts
+++ b/apps/desktop/src/tauri.ts
@@ -74,6 +74,8 @@ export interface Settings {
   highlight: HighlightSettings;
   /** Look for a new version at launch and every 6 hours. */
   checkForUpdates: boolean;
+  /** The shortcuts that couldn't be registered, as another app has their keys: from Rust, never saved. */
+  unavailable?: (keyof Shortcuts)[];
 }
 
 /** What Settings shows about updates (updates.rs UpdateState). */
@@ -173,8 +175,12 @@ export const commands = {
   /** Stores the report with the note for sending, and returns at once; rejects with what to say if it couldn't. */
   sendReport: (problem: number, note: string) => invoke<void>("send_report", { problem, note }),
   getSettings: () => invoke<Settings>("get_settings"),
-  /** Rejects with { error, problem } when a change couldn't be applied; "settings-changed" then carries what was saved. */
+  /** Rejects with { error, problem, settings } when a change couldn't be applied: `settings` is what was saved. */
   updateSettings: (next: Settings) => invoke<Settings>("update_settings", { next }),
+  /** While Settings records a shortcut: both are unregistered, so pressing one is recorded rather than run. */
+  pauseShortcuts: () => invoke<void>("pause_shortcuts"),
+  /** Registers them again (also done by Rust when the Settings window hides). */
+  resumeShortcuts: () => invoke<void>("resume_shortcuts"),
   permissions: () => invoke<Permissions>("permissions"),
   openPermissionSettings: (code: string) => invoke<void>("open_permission_settings", { code }),
   pickerDone: (rect: Rect | null) => invoke<void>("picker_done", { rect }),
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result"`
Expected: `ok. 184 passed`.
Run: `cd apps/desktop/src-tauri && cargo clippy --all-targets 2>&1 | grep -c "^warning"; cargo build 2>&1 | grep -c "^warning"`
Expected: `0` and `0`.
Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: `Tests  120 passed (120)` and `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/shortcuts.rs apps/desktop/src-tauri/src/lib.rs apps/desktop/src-tauri/src/settings.rs apps/desktop/src-tauri/build.rs apps/desktop/src-tauri/capabilities/settings.json apps/desktop/src/tauri.ts apps/desktop/src/settings/saves.ts apps/desktop/src/settings/saves.test.ts apps/desktop/src/settings/accelerator.ts apps/desktop/src/settings/accelerator.test.ts apps/desktop/src/settings/SettingsWindow.tsx
git commit -m "feat(desktop): the shortcuts pause while Settings records one, and the menu and Settings say when another app has one; Settings saves one change at a time, under the settings lock"
```

---

### Task 4: The picker cancels when it loses focus

**Files:** Create `apps/desktop/src/picker/focus.ts`, `apps/desktop/src/picker/focus.test.ts`. Modify `apps/desktop/src/picker/Picker.tsx`.

- [ ] **Step 1: The tests** (a blur after focus cancels; one without focus doesn't; once per focus; after an answer or a hide, only after focus again)

```diff
diff --git a/apps/desktop/src/picker/focus.test.ts b/apps/desktop/src/picker/focus.test.ts
new file mode 100644
index 0000000..9601c48
--- /dev/null
+++ b/apps/desktop/src/picker/focus.test.ts
@@ -0,0 +1,33 @@
+import { describe, expect, it } from "vitest";
+import { focusWatch } from "./focus";
+
+describe("the picker losing focus", () => {
+  it("cancels the pick once the picker has had focus", () => {
+    const watch = focusWatch();
+    watch.focused();
+    expect(watch.blurred()).toBe(true);
+  });
+
+  it("doesn't cancel when the picker never had focus, as macOS may not give it as the picker appears", () => {
+    const watch = focusWatch();
+    expect(watch.blurred()).toBe(false);
+    watch.focused();
+    expect(watch.blurred()).toBe(true);
+  });
+
+  it("cancels once per focus", () => {
+    const watch = focusWatch();
+    watch.focused();
+    expect(watch.blurred()).toBe(true);
+    expect(watch.blurred()).toBe(false);
+  });
+
+  it("starts again once the picker has answered or hidden", () => {
+    const watch = focusWatch();
+    watch.focused();
+    watch.ended();
+    expect(watch.blurred()).toBe(false);
+    watch.focused();
+    expect(watch.blurred()).toBe(true);
+  });
+});
```

- [ ] **Step 2: Run the tests: they fail**

Run: `cd apps/desktop && npx vitest run src/picker 2>&1 | grep -E "Test Files|FAIL"`
Expected: `FAIL  src/picker/focus.test.ts` and `Test Files  1 failed | 1 passed (2)`: `focus.ts` doesn't exist.

- [ ] **Step 3: The code** (`focusWatch`; the picker's focus, blur, hide and answer feed it, and a blur that cancels answers `null` as Esc does)

```diff
diff --git a/apps/desktop/src/picker/Picker.tsx b/apps/desktop/src/picker/Picker.tsx
index 80cdca0..eba2e8f 100644
--- a/apps/desktop/src/picker/Picker.tsx
+++ b/apps/desktop/src/picker/Picker.tsx
@@ -1,20 +1,23 @@
 import { useEffect, useRef, useState, type PointerEvent } from "react";
 import { commands, type Rect } from "../tauri";
 import { clamp, dragBox } from "./drag";
+import { focusWatch } from "./focus";
 
 /** Where the pointer is, kept inside the window: a drag can end past its edge, or on another display. */
 const at = (e: PointerEvent) => clamp({ x: e.clientX, y: e.clientY }, { width: window.innerWidth, height: window.innerHeight });
 
-/** The box picker: drag a box over the screen to read the text in it; Esc cancels. */
+/** The box picker: drag a box over the screen to read the text in it; Esc, or clicking into another app, cancels. */
 export function Picker() {
   const start = useRef<{ x: number; y: number } | null>(null);
   // The app waits for one answer per show; a second (Esc after the drag ended, say) would begin another reading.
   const answered = useRef(false);
+  const focus = useRef(focusWatch()).current;
   const [box, setBox] = useState<Rect | null>(null);
 
   function finish(rect: Rect | null) {
     start.current = null;
     setBox(null);
+    focus.ended();
     if (answered.current) return;
     answered.current = true;
     void commands.pickerDone(rect);
@@ -27,13 +30,21 @@ export function Picker() {
       answered.current = false;
       setBox(null);
     };
-    const onVisible = () => document.visibilityState === "visible" && reset();
+    const onVisible = () => (document.visibilityState === "visible" ? reset() : focus.ended());
     const onKey = (event: KeyboardEvent) => event.key === "Escape" && finish(null);
-    window.addEventListener("focus", reset);
+    const onFocus = () => {
+      reset();
+      focus.focused();
+    };
+    // Another app took focus: the pick is cancelled, so Read selection, ignored while a pick is open, works again.
+    const onBlur = () => focus.blurred() && finish(null);
+    window.addEventListener("focus", onFocus);
+    window.addEventListener("blur", onBlur);
     document.addEventListener("visibilitychange", onVisible);
     document.addEventListener("keydown", onKey);
     return () => {
-      window.removeEventListener("focus", reset);
+      window.removeEventListener("focus", onFocus);
+      window.removeEventListener("blur", onBlur);
       document.removeEventListener("visibilitychange", onVisible);
       document.removeEventListener("keydown", onKey);
     };
diff --git a/apps/desktop/src/picker/focus.ts b/apps/desktop/src/picker/focus.ts
new file mode 100644
index 0000000..215f25f
--- /dev/null
+++ b/apps/desktop/src/picker/focus.ts
@@ -0,0 +1,22 @@
+/**
+ * When the picker losing focus cancels the pick, as Esc does: another app taking focus gives the shortcuts back. Only
+ * once the picker has had focus since it last answered or hid, as macOS may not give it focus as it appears.
+ */
+export function focusWatch() {
+  let hadFocus = false;
+  return {
+    focused() {
+      hadFocus = true;
+    },
+    /** The picker lost focus: whether that cancels the pick. */
+    blurred(): boolean {
+      const cancels = hadFocus;
+      hadFocus = false;
+      return cancels;
+    },
+    /** It answered, or hid: a blur cancels again only after a focus. */
+    ended() {
+      hadFocus = false;
+    },
+  };
+}
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: `Tests  124 passed (124)` and `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/picker/focus.ts apps/desktop/src/picker/focus.test.ts apps/desktop/src/picker/Picker.tsx
git commit -m "fix(desktop): the screen picker cancels when another app takes focus, once it has had focus"
```

---

### Task 5: After an engine restart, only the reading being listened to is made again at once

**Files:** Create `apps/desktop/src/reading/restart.ts`, `apps/desktop/src/reading/restart.test.ts`. Modify `apps/desktop/src/reading/useReading.ts`, `apps/desktop/src/reading/ReadingView.tsx`.

- [ ] **Step 1: The tests** (playing or buffering and showing: at once; hidden, or not playing: on play; loading and showing: at once)

```diff
diff --git a/apps/desktop/src/reading/restart.test.ts b/apps/desktop/src/reading/restart.test.ts
new file mode 100644
index 0000000..5c97b78
--- /dev/null
+++ b/apps/desktop/src/reading/restart.test.ts
@@ -0,0 +1,27 @@
+import type { ReaderStatus } from "@voisynk/core";
+import { describe, expect, it } from "vitest";
+import { remakeNow } from "./restart";
+
+describe("after the engine restarts", () => {
+  it("makes the reading again at once in a window that plays it and shows", () => {
+    expect(remakeNow("playing", true)).toBe(true);
+    expect(remakeNow("buffering", true)).toBe(true);
+  });
+
+  it("makes it again when play is pressed in a hidden window", () => {
+    expect(remakeNow("playing", false)).toBe(false);
+    expect(remakeNow("buffering", false)).toBe(false);
+  });
+
+  it("makes it again when play is pressed in a window that isn't playing", () => {
+    for (const status of ["paused", "stopped", "ended", "empty"] satisfies ReaderStatus[]) {
+      expect(remakeNow(status, true)).toBe(false);
+      expect(remakeNow(status, false)).toBe(false);
+    }
+  });
+
+  it("makes a reading still on its way again at once where it shows, as it's about to play", () => {
+    expect(remakeNow("loading", true)).toBe(true);
+    expect(remakeNow("loading", false)).toBe(false);
+  });
+});
```

- [ ] **Step 2: Run the tests: they fail**

Run: `cd apps/desktop && npx vitest run src/reading/restart 2>&1 | grep -E "Test Files|FAIL"`
Expected: `FAIL  src/reading/restart.test.ts` and `Test Files  1 failed (1)`: `restart.ts` doesn't exist.

- [ ] **Step 3: The code** (`remakeNow`; `catchUp` asks it, with the window's `isVisible()`, only for a reading that plays; `Reading.play()` and `readFrom` make a stale reading again first; the play button and Space use `reading.play()`)

```diff
diff --git a/apps/desktop/src/reading/ReadingView.tsx b/apps/desktop/src/reading/ReadingView.tsx
index 7ed716f..9162010 100644
--- a/apps/desktop/src/reading/ReadingView.tsx
+++ b/apps/desktop/src/reading/ReadingView.tsx
@@ -102,7 +102,7 @@ export function ReadingView({
   function togglePlay() {
     const status = reader.getState().status;
     if (status === "playing" || status === "buffering") reader.pause();
-    else reader.play();
+    else reading.play();
   }
 
   function onTextClick(event: React.MouseEvent) {
diff --git a/apps/desktop/src/reading/restart.ts b/apps/desktop/src/reading/restart.ts
new file mode 100644
index 0000000..98069ab
--- /dev/null
+++ b/apps/desktop/src/reading/restart.ts
@@ -0,0 +1,10 @@
+import type { ReaderStatus } from "@voisynk/core";
+
+/**
+ * After the engine restarted (a new address): whether this window makes its reading again at once, or when play is
+ * pressed here. Only the reading being listened to (playing, or about to, in a window that shows) is made at once,
+ * so the engine serves it first; a hidden panel or a paused reader waits.
+ */
+export function remakeNow(status: ReaderStatus, showing: boolean): boolean {
+  return showing && (status === "playing" || status === "buffering" || status === "loading");
+}
diff --git a/apps/desktop/src/reading/useReading.ts b/apps/desktop/src/reading/useReading.ts
index d9ca896..b877a4c 100644
--- a/apps/desktop/src/reading/useReading.ts
+++ b/apps/desktop/src/reading/useReading.ts
@@ -15,6 +15,7 @@ import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } fro
 import { commands, message, problemLog, type EngineStatus, type Settings } from "../tauri";
 import { engineRestarted, readingHeader, voiceChange } from "./logbook";
 import { plainAudio, plainEngine } from "./plain";
+import { remakeNow } from "./restart";
 import { UNREACHABLE, type Shown } from "./statusLine";
 
 /** Text to read, how to read it, and where it came from (an app's name, "Clipboard", "Screen", …). */
@@ -50,6 +51,8 @@ export interface Reading {
   open(text: string, format: SourceFormat, source: string): void;
   setVoice(voice: string): void;
   setSpeed(speed: number): void;
+  /** Play, or go on: a reading made by an engine that has since restarted is made again first. */
+  play(): void;
   /** Read from `offset` of the text on show (its source), playing if it isn't: a word clicked in the panel or the app. */
   readFrom(offset: number): void;
 }
@@ -197,16 +200,30 @@ export function useReading(): Reading {
     };
   }, [client]);
 
+  /** The reading on show was made by an engine run that has ended: its audio URLs point at a port nothing answers on. */
+  const stale = () => client !== null && opened.current !== null && opened.current.client !== client;
+
+  /** Make a stale reading again on the new engine, from the same word, keeping play or pause. */
+  function remake() {
+    if (stale() && opened.current && settings) speak(opened.current.choice, settings.voice, "restart");
+  }
+  // The same, once the window has said whether it shows: with what's current then.
+  const remakeOnceShown = useEffectEvent(() => remake());
+
   // Once there are both a client and settings: read what waited for the engine, or, after a restart, make the
-  // current reading again on the new engine (the old one's audio URLs point at a port nothing answers on).
+  // current reading again if it's the one being listened to (playing in a window that shows); any other is made
+  // again when play is pressed, so the engine serves the one being listened to first.
   const catchUp = useEffectEvent(() => {
     if (!client || !settings) return;
     const choice = waiting.current;
     if (choice) {
       waiting.current = null;
       speak(choice, settings.voice, "new");
-    } else if (opened.current && opened.current.client !== client) {
-      speak(opened.current.choice, settings.voice, "restart");
+    } else if (stale() && remakeNow(reader.getState().status, true)) {
+      void getCurrentWindow()
+        .isVisible()
+        .catch(() => true)
+        .then((showing) => remakeNow(reader.getState().status, showing) && remakeOnceShown());
     }
   });
   const hasSettings = settings !== null;
@@ -251,13 +268,23 @@ export function useReading(): Reading {
       reader.setSpeed(speed);
       save({ speed });
     },
+    play() {
+      // During the replace, play decides how the new speech starts.
+      remake();
+      reader.play();
+    },
     readFrom(offset) {
       const document = reader.getState().document;
       if (!document || reader.getState().status === "loading") return;
       // seekTo lands on the first word at or after the offset.
       reader.seekTo(spokenOffsetOf(document.speakable, offset));
       const status = reader.getState().status;
-      if (status !== "playing" && status !== "buffering") reader.play(); // clicking a word means "read from here"
+      if (stale()) {
+        // Made by an engine that has since restarted: made again from the clicked word (a replace keeps the place the
+        // Reader is on its way to), and played.
+        remake();
+        reader.play();
+      } else if (status !== "playing" && status !== "buffering") reader.play(); // clicking a word means "read from here"
     },
   };
 }
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: `Tests  128 passed (128)` and `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/reading/restart.ts apps/desktop/src/reading/restart.test.ts apps/desktop/src/reading/useReading.ts apps/desktop/src/reading/ReadingView.tsx
git commit -m "fix(desktop): after an engine restart, only the reading being listened to is made again at once; any other is made again when play is pressed"
```

---

### Task 6: One copy only

**Files:** Modify `apps/desktop/src-tauri/Cargo.toml`, `apps/desktop/src-tauri/src/lib.rs` (and `Cargo.lock`, written by cargo).

- [ ] **Step 1: The test** (the single-instance plugin is the first added)

```diff
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index 5f56d5f..f3b2525 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -1506,6 +1506,16 @@ mod tests {
         }
     }
 
+    #[test]
+    fn a_second_copy_quits_before_anything_else_starts() {
+        // A second copy is ended in the single-instance plugin's setup. Plugins are set up in the order they're added,
+        // and all of them before the app's own setup (the running note, the log, the engine): it must be the first.
+        let source = include_str!("lib.rs");
+        let run = &source[source.find("pub fn run() {").expect("run")..];
+        let first = &run[run.find(".plugin(").expect("a plugin")..];
+        assert!(first.starts_with(".plugin(tauri_plugin_single_instance::init("), "{}", &first[..80]);
+    }
+
     #[test]
     fn bundles_every_file_the_engine_runs_from() {
         let bundle: serde_json::Value = serde_json::from_str(include_str!("../tauri.bundle.json")).unwrap();
```

- [ ] **Step 2: Run the test: it fails**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep -E "test result|second_copy_quits"`
Expected: `test tests::a_second_copy_quits_before_anything_else_starts ... FAILED` and `184 passed; 1 failed`.

- [ ] **Step 3: The code** (the plugin, first, opening Settings in the running copy)

```diff
diff --git a/apps/desktop/src-tauri/Cargo.toml b/apps/desktop/src-tauri/Cargo.toml
index 2a31fdf..9cb112d 100644
--- a/apps/desktop/src-tauri/Cargo.toml
+++ b/apps/desktop/src-tauri/Cargo.toml
@@ -19,6 +19,8 @@ tauri-plugin-updater = "2"
 tauri-plugin-store = "2"
 tauri-plugin-clipboard-manager = "2"
 tauri-plugin-dialog = "2"
+# One copy only: a second launch opens the running copy's Settings and quits.
+tauri-plugin-single-instance = "2"
 serde = { version = "1", features = ["derive"] }
 serde_json = "1"
 sha2 = "0.10"
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index f3b2525..1086fc0 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -1219,6 +1219,10 @@ fn create_tray(app: &AppHandle, keys: &settings::Shortcuts) -> tauri::Result<(Me
 
 pub fn run() {
     tauri::Builder::default()
+        // First: launched while Voisynk runs (from Finder, Spotlight or the login item), this copy tells the running
+        // one, which opens Settings, and quits before it writes its running note, opens the log or starts an engine.
+        // If it can't reach the running copy, it starts as usual.
+        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_and_focus(app, "settings")))
         .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(on_shortcut).build())
         .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
         .plugin(tauri_plugin_store::Builder::default().build())
```

- [ ] **Step 4: Build: cargo fetches the plugin and writes `Cargo.lock`; the tests pass**

Run: `cd apps/desktop/src-tauri && cargo build 2>&1 | grep -E "Compiling|^warning"`
Expected: `Compiling tauri-plugin-single-instance v2.5.5` and `Compiling voisynk-desktop v0.1.0 (…)`, nothing else and no warning.
Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result"; cargo clippy --all-targets 2>&1 | grep -c "^warning"`
Expected: `ok. 185 passed`, then `0`.
Run: `git diff --stat apps/desktop/src-tauri/Cargo.lock`
Expected: only insertions (the plugin and its Linux-only crates).

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/Cargo.toml apps/desktop/src-tauri/Cargo.lock apps/desktop/src-tauri/src/lib.rs
git commit -m "feat(desktop): one copy only: launching Voisynk while it runs opens its Settings, and the new copy quits before it starts anything"
```

---

### Task 7: Every suite, the README, the check on the user's Mac, and the decision log

**Files:** Modify `README.md`, `TECHNICAL_DECISION.md`.

- [ ] **Step 1: Every suite**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
(cd interfaces/browser && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result")
(cd apps/desktop/src-tauri && cargo clippy --all-targets 2>&1 | grep -c "^warning"; cargo build 2>&1 | grep -c "^warning")
(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)
(cd adapters/speech/kokoro && .venv/bin/python -m unittest 2>&1 | tail -1)
```

Expected: core 357, desktop 128 and `tsc ok`, browser 19, Rust 185, then 0 and 0, Swift 145, engine `OK` (134).

- [ ] **Step 2: The README** (one copy only, and `tauri dev` beside an installed Voisynk)

```diff
diff --git a/README.md b/README.md
index 7bd7009..50bfbeb 100644
--- a/README.md
+++ b/README.md
@@ -58,6 +58,8 @@ One Rust test runs the real engine (a report built from its log holds nothing it
 
 Launch at login only works with a built app (below); turn it off before going back to `tauri dev`, as a dev build's login item opens blank windows.
 
+Only one copy of Voisynk runs at a time: opening it again opens Settings in the copy that runs. A development copy and an installed Voisynk count as one, so quit an installed Voisynk before `tauri dev` (otherwise `tauri dev` opens its Settings and stops).
+
 macOS asks for Accessibility (to read the selection) and Screen Recording (to read the screen). While developing, it gives them to the app Voisynk was started from, such as Terminal or VS Code. The engine's log, with a header for each reading, is in `~/Library/Logs/Voisynk/engine.log` (`~/Library/Logs/Voisynk Dev/engine.log` under `tauri dev`).
 
 ### Building Voisynk.app
```

- [ ] **Step 3: The user's check on the Mac** (the spec's eight steps; the user follows them, and tells what they saw)

Start Voisynk from the worktree, with any installed Voisynk quit first (Change 7):

```bash
(cd /Users/usmansalami/projects/voisynk/.worktrees/rough-edges/adapters/macos && swift build -c release)
cd /Users/usmansalami/projects/voisynk/.worktrees/rough-edges/apps/desktop
npx tauri dev
```

1. **First click:** select some text in any app, press ⌥Space; while it reads, click pause in the panel **once**: it pauses. Click play once: it goes on.
2. **Code editors:** in VS Code, with nothing selected (just the cursor in a line), press ⌥Space: the panel says "Nothing selected." and nothing is read. Select a few words and press ⌥Space: they're read, not the whole line. (If it reads the whole line with nothing selected, VS Code didn't answer Accessibility: tell what happened; see the note below.)
3. **The clipboard:** copy a password from a password manager that marks it (1Password, Bitwarden, KeePassXC; Apple's Passwords app and Chrome don't, so theirs is put back like any text), select some text in TextEdit, press ⌥Space, then paste into a new TextEdit document: nothing is pasted. Then copy some ordinary text, read a selection with ⌥Space, and paste: the ordinary text. If you use a clipboard-history app (Raycast, Maccy, Paste…), the ordinary text appears there once, not again after the reading (the text read may appear: the other app made that copy).
4. **Recording a shortcut:** in Settings, click the Read selection shortcut, and press ⌥Space while it says "Press the keys…": it's recorded as ⌥Space, nothing is read. Click it again, press Esc, then select text and press ⌥Space: it reads.
5. **A shortcut taken at launch:** quit Voisynk (menu → Quit Voisynk). Give ⌥Space to another app (Raycast or Alfred: set ⌥Space as a hotkey there). Start `npx tauri dev` again: the menu shows "Read selection — shortcut unavailable" with no shortcut beside it, and Settings shows "⌥Space is used by another app. Choose another shortcut." under Read selection. Record another shortcut there (say ⌃⌥R): the message goes, the menu shows the new shortcut, and it reads. Then put ⌥Space back in Voisynk's Settings after removing it from the other app. (If the menu shows no "unavailable" and both apps react to ⌥Space, that app doesn't hold the keys the way macOS refuses to a second app: tell which app it was.)
6. **The picker:** press ⌥⇧Space, then click into another app's window (or ⌘Tab to it): the picker closes, and ⌥Space reads a selection again. Also press ⌥⇧Space and drag a box as usual: it reads.
7. **One copy:** while `tauri dev` runs, open a second Terminal window and run the same build again: `/Users/usmansalami/projects/voisynk/.worktrees/rough-edges/apps/desktop/src-tauri/target/debug/voisynk-desktop`. Settings opens in the running Voisynk, the second one quits at once (the command ends), and there's no second icon in the menu bar.
8. **After a restart:** open the Voisynk window (menu → Open Voisynk window…), paste a paragraph, Read, then pause it. Select text in another app and press ⌥Space, so the panel plays. In Settings, click Restart engine: only the panel goes on at once (after a short wait). Then press play in the Voisynk window: it makes its speech (a short wait) and plays from where it was paused.

Then: tell what each step showed.

**Note on step 2:** VS Code is an Electron app, which builds its Accessibility tree only when asked (Locate.swift's `AXManualAccessibility` switch, which the highlight sets and puts back). If Accessibility doesn't answer there for the selection, the helper copies as before (the spec's choice), and the whole line is read. If step 2 shows that, the follow-up is to set that switch for the editors before asking for the selection: a change to the spec, so it isn't in this plan.

- [ ] **Step 4: The decision log**

Append to `TECHNICAL_DECISION.md`, after §32, filling **Found while checking** with anything Step 3 turned up:

```markdown
# 33. Rough edges, first batch (2026-11-16)

Closes most of FINDINGS §7h's "Known gaps" (kept open in §27 and §28), the panel's two-click buttons, and §32's "no single-instance guard". Spec: `docs/superpowers/specs/2026-11-16-rough-edges-design.md`; plan: `docs/superpowers/plans/2026-11-16-rough-edges.md`.

- **The panel's first click works:** the panel and the reader are built with `accept_first_mouse`, so the click that activates them reaches the page too. The panel then has keyboard focus until the person clicks back into their app (the user's choice). Rejected: a panel that never takes focus (a community plugin turning the window into an NSPanel, its keyboard use untested).
- **The clipboard** (the helper; the decisions are pure functions in `VoisynkMacCore/Copying.swift`, tested in Swift):
  - ⌘C is posted on the key that types "c" with ⌘ held on the current layout (`UCKeyTranslate`), so Dvorak works, and "Dvorak – QWERTY ⌘" uses QWERTY's. Key code 8, as before, when the layout can't be read or has no "c".
  - VS Code, VS Code Insiders, Cursor, VSCodium and the JetBrains IDEs aren't copied from when Accessibility reports an empty selection: they'd copy the whole line. When Accessibility doesn't answer there, the helper copies as before. Rejected: skipping the copy in every app on an empty selection (Accessibility is wrong about it in some apps).
  - When Accessibility doesn't answer, the copy is waited for up to 1.5 s, as with a selection, so a late copy is still put back. Only "Nothing selected" in those apps takes longer.
  - The put-back is marked `org.nspasteboard.TransientType`, so clipboard-history apps don't record it again. A clipboard holding `org.nspasteboard.ConcealedType` (a password manager's password) is left empty after the copy, not put back, so the manager's timed clear still happens (the user's choice).
- **Shortcuts:**
  - While Settings records one, both are unregistered (`pause_shortcuts`, `resume_shortcuts`, Settings only); Settings hiding resumes them, so a pause outlives no window. Pressing ⌥Space while recording records it.
  - Rust keeps which couldn't be registered (`shortcuts::Registry`), at launch and on every resume. The menu says "Read selection — shortcut unavailable", and Settings, under that row, "⌥Space is used by another app. Choose another shortcut." Choosing one that registers clears it; the log says why once. Rejected: opening Settings by itself; a notification (a new permission).
  - The registry knows what it registered, so a shortcut saved while they're paused isn't registered twice on resume.
- **Saves can't undo each other:** Settings sends one `update_settings` at a time, and a change made meanwhile is sent after it, on what Rust kept (a refusal carries it too). Rust holds the settings lock for the whole update.
- **The picker cancels when another app takes focus,** as Esc does, once it has had focus since it last answered or hid.
- **After an engine restart,** only a reading that plays (or is about to) in a window that shows is made again at once; any other is made again when play is pressed there, so the engine serves the one being listened to first.
- **One copy only:** `tauri-plugin-single-instance` (2.5.5), the first plugin, so a second launch opens the running copy's Settings and quits before its `running` note, the log or an engine. A development copy and an installed one count as one (the plugin names its socket after the identifier): quit an installed Voisynk before `tauri dev`.
- **Checked on the user's Mac** through `tauri dev`: (from the plan's Task 7 Step 3)
- **Found while checking:** (from Task 7 Step 3)

**Closed from §7h, §27 and §28:** ⌘C by key position; the whole line from code editors; the 0.5 s wait; restoring the clipboard counting as a change; the picker not cancelling; recording a shortcut (live shortcuts, a failed one only in the terminal, two saves undoing each other); every window speaking again after a restart. **From §32:** no single-instance guard.

**Still open:**
- Text in two columns, picked together, is read line across line; the installed engine's slower first piece on the Apple GPU (§23): the next batch.
- A code editor whose Accessibility doesn't answer still has its whole line read.
- The copy of the selection is made by the other app, and a clipboard-history app may record it.
- The last few lines from an engine that exits can land in the log just after its problem was noted (§32).
- From earlier sections: `npm run release` doesn't check for the Sentry key; native crash stacks and the helper's own crashes; the Developer ID and notarization (the Apple account); the clean-Mac test; Intel, Windows and Linux; uv's download cache in `~/Library/Caches`; the GitHub token before the first real release.
```

- [ ] **Step 5: Commit**

```bash
git add README.md TECHNICAL_DECISION.md
git commit -m "docs: decision log §33, the first batch of rough edges; the README's one copy and tauri dev"
```
