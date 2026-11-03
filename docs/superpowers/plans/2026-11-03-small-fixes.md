# Four Fixes From Using Voisynk Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "id" is read "I D"; ⌘ ⌥ ⇧ ⌃ and friends are read as their names; a finished reading shrinks the panel to the bar and closes it after 5 s untouched; the highlight in the app no longer jumps to another window of the same app.

**Architecture:** Two text rules in Core's speakable text (a word removed from PROSE_WORDS, a `keySymbol` detector); a pure end-of-reading rule in the panel's `mode.ts`, applied in `Panel.tsx`; the helper finds the text's window by its window number (`_AXUIElementGetWindow`, `kCGWindowNumber`) instead of its frame.

**Tech Stack:** TypeScript (Vitest) in `core` and `apps/desktop`; Swift 6 in `adapters/macos`.

**Spec:** `docs/superpowers/specs/2026-11-03-small-fixes-design.md`.

**Prototyped:** every task was built and tested in a scratch clone first; the patches below are that code, and applying them in order to a fresh copy reproduces it exactly (checked). Counts: Core 352 → 354 → 357, desktop 66 → 69, Swift 126 → 128; Rust 95, engine 105 and browser 19 unchanged.

**How the patches apply:** each is a complete `git diff`, applied from the worktree's root on top of the previous task's commit: its tests first (Step 1), its code second (Step 3).

**Commits:** no Co-Authored-By or any other attribution line.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `core/src/text/speakable/detectors.ts` | `id` out of PROSE_WORDS; the `keySymbol` detector. |
| `core/src/text/speakable/lexicon.ts` | `KEY_SYMBOL_NAMES`. |
| `apps/desktop/src/panel/mode.ts` | `finish`, `closeAfterEnd`, `CLOSE_AFTER_END_MS`. |
| `apps/desktop/src/panel/Panel.tsx` | Applies them: the bar at the end, the close timer, `touched`. |
| `adapters/macos/Sources/VoisynkMacCore/Placement.swift`, `Clicks.swift` | `WindowInfo.number`; matching the text's window by number. |
| `adapters/macos/Sources/voisynk-mac/Accessibility.swift`, `Session.swift` | `windowNumber(of:)`; numbers in `onScreenWindows`; the session passes the number. |

---

### Task 0: Set up the worktree

- [ ] **Step 1: Create the worktree and branch, and build what git doesn't bring**

```bash
cd /Users/usmansalami/projects/voisynk
git worktree add .worktrees/small-fixes -b feature/small-fixes
cd .worktrees/small-fixes
npm install --offline
ln -s /Users/usmansalami/projects/voisynk/adapters/speech/kokoro/.venv adapters/speech/kokoro/.venv
echo "adapters/speech/kokoro/.venv" >> "$(git rev-parse --git-common-dir)/info/exclude"
(cd adapters/macos && swift build -c release 2>&1 | tail -1)
```

The helper's `.build` and the engine's `.venv` are gitignored, so a new worktree has neither; `tauri dev` from it needs both.

- [ ] **Step 2: Record the baseline**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests ")
(cd adapters/macos && swift test 2>&1 | grep "Executed .* tests" | tail -1)
```

Expected: Core `352 passed`; desktop `66 passed`; Swift `Executed 126 tests, with 0 failures`.

---

### Task 1: Read id on its own as I D

**Files:**
- Test: `core/src/text/speakable/build.test.ts`
- Test: `core/src/text/speakable/detectors.test.ts`
- Modify: `core/src/text/speakable/detectors.ts`

`id` comes out of PROSE_WORDS (the PRONUNCIATIONS words that are also ordinary words), so the `pronounced` detector reads it as "I D" in any case. Words that only contain it ("idea", "IDs", "valid") don't match: the detector takes whole words. "the ID card" leaves the prose look-alikes test, as it's no longer read as written.

- [ ] **Step 1: Write the failing tests**

Save this as `/tmp/4d-task1-tests.patch` (or anywhere outside the repo) and apply it from the worktree's root with `git apply /tmp/4d-task1-tests.patch`, or make the changes by hand:

````diff
diff --git a/core/src/text/speakable/build.test.ts b/core/src/text/speakable/build.test.ts
index ab23e53..3818fa7 100644
--- a/core/src/text/speakable/build.test.ts
+++ b/core/src/text/speakable/build.test.ts
@@ -41,7 +41,7 @@ describe("toSpeakable", () => {
   it("leaves prose look-alikes unchanged", () => {
     for (const text of [
       "e.g.", "a.m.", "U.S.", "Dr. Smith", "in 2026.", "3.14", "1.5", "95%", "well-known",
-      ">Reload", "x-ray", "and/or", "km/h", "Voisynk - a reading tool", "the ID card", "press Shift",
+      ">Reload", "x-ray", "and/or", "km/h", "Voisynk - a reading tool", "press Shift",
       "Washington, D.C.", "a Ph.D. in", "McDonald's", "he/she/they",
       "Quote:\n> hello", "wait...then", "a PhD", "NaN", "Great! Thanks!", "Hi!there", "Wow!!",
     ]) {
@@ -85,6 +85,17 @@ describe("toSpeakable: words that are also built-in object names", () => {
   });
 });
 
+describe("toSpeakable: id", () => {
+  const spoken = (source: string) => toSpeakable(source).speakable;
+
+  it("reads id on its own as I D, and leaves words that only contain it alone", () => {
+    expect(spoken("the user id is 5")).toBe("the user I D is 5");
+    expect(spoken("Show your ID card.")).toBe("Show your I D card.");
+    expect(spoken("A valid idea, with IDs.")).toBe("A valid idea, with IDs.");
+    expect(spoken("user_id")).toBe("user I D");
+  });
+});
+
 describe("toSpeakable: bullets in plain text", () => {
   const spoken = (source: string) => toSpeakable(source).speakable;
 
diff --git a/core/src/text/speakable/detectors.test.ts b/core/src/text/speakable/detectors.test.ts
index 8662257..1391141 100644
--- a/core/src/text/speakable/detectors.test.ts
+++ b/core/src/text/speakable/detectors.test.ts
@@ -232,8 +232,15 @@ describe("pronounced", () => {
   });
 
   it("leaves ordinary words in the lexicon alone", () => {
-    expect(run("pronounced", "ID")).toBeNull();
     expect(run("pronounced", "Shift")).toBeNull();
     expect(run("pronounced", "Alt")).toBeNull();
   });
+
+  it("spells out id as a word, in any case (Kokoro says it like \"hid\")", () => {
+    expect(run("pronounced", "id")).toBe("I D");
+    expect(run("pronounced", "ID")).toBe("I D");
+    expect(run("pronounced", "Id")).toBe("I D");
+    expect(run("pronounced", "idea")).toBeNull();
+    expect(run("pronounced", "IDs")).toBeNull();
+  });
 });
````

- [ ] **Step 2: Run them and see them fail**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  2 failed | 352 passed (354)`, `tsc ok`.

- [ ] **Step 3: Write the code**

Save this as `/tmp/4d-task1-code.patch` and apply it with `git apply /tmp/4d-task1-code.patch`, or make the changes by hand:

````diff
diff --git a/core/src/text/speakable/detectors.ts b/core/src/text/speakable/detectors.ts
index 9383bdc..23c9b93 100644
--- a/core/src/text/speakable/detectors.ts
+++ b/core/src/text/speakable/detectors.ts
@@ -20,8 +20,8 @@ export interface Detector {
 const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
 const OPERATORS = Object.keys(OPERATOR_NAMES).sort((a, b) => b.length - a.length);
 
-/** Words in PRONUNCIATIONS that are also ordinary prose words. */
-const PROSE_WORDS = new Set(["id", "shift", "alt"]);
+/** Words in PRONUNCIATIONS that are also ordinary prose words ("id" isn't: Kokoro says it like "hid"). */
+const PROSE_WORDS = new Set(["shift", "alt"]);
 
 /** Directory names that make an unanchored, extension-less path look technical. */
 const COMMON_DIRS = new Set([
````

- [ ] **Step 4: Run them and see them pass**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  354 passed (354)`, `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add core/src/text/speakable/build.test.ts core/src/text/speakable/detectors.test.ts core/src/text/speakable/detectors.ts
git commit -m "feat(core): read id on its own as I D"
```

---
### Task 2: Read Mac key symbols as their names

**Files:**
- Test: `core/src/text/speakable/build.test.ts`
- Test: `core/src/text/speakable/detectors.test.ts`
- Modify: `core/src/text/speakable/detectors.ts`
- Modify: `core/src/text/speakable/lexicon.ts`

A new detector, `keySymbol` (after `keyCombo`), turns each of ⌘ ⌥ ⇧ ⌃ ↩ ⌫ ⇥ ⎋ into its name (`KEY_SYMBOL_NAMES` in the lexicon), one piece per symbol, so each name maps back to its own symbol. The builder already puts a space between pieces and before a glued key, so "⇧⌘P" is "Shift Command P". The symbols are all single UTF-16 units, so a symbol's index in the match is its offset.

- [ ] **Step 1: Write the failing tests**

Save this as `/tmp/4d-task2-tests.patch` (or anywhere outside the repo) and apply it from the worktree's root with `git apply /tmp/4d-task2-tests.patch`, or make the changes by hand:

````diff
diff --git a/core/src/text/speakable/build.test.ts b/core/src/text/speakable/build.test.ts
index 3818fa7..131332f 100644
--- a/core/src/text/speakable/build.test.ts
+++ b/core/src/text/speakable/build.test.ts
@@ -96,6 +96,25 @@ describe("toSpeakable: id", () => {
   });
 });
 
+describe("toSpeakable: key symbols", () => {
+  const spoken = (source: string) => toSpeakable(source).speakable;
+
+  it("reads Mac key symbols as their names, apart from the key after them", () => {
+    expect(spoken("Press ⇧⌘P to open it.")).toBe("Press Shift Command P to open it.");
+    expect(spoken("⌥Space reads, ⌥⇧Space picks.")).toBe("Option Space reads, Option Shift Space picks.");
+    expect(spoken("press ⌘C.")).toBe("press Command C.");
+    expect(spoken("⌘ C")).toBe("Command C");
+  });
+
+  it("maps each name back to its symbol", () => {
+    const st = toSpeakable("Press ⇧⌘P");
+    expect(findViolation(st)).toBeNull();
+    const at = st.speakable.indexOf("Command");
+    const segment = st.segments.find((s) => s.spokenStart <= at && at < s.spokenEnd);
+    expect(segment && [segment.sourceStart, segment.sourceEnd]).toEqual([7, 8]);
+  });
+});
+
 describe("toSpeakable: bullets in plain text", () => {
   const spoken = (source: string) => toSpeakable(source).speakable;
 
diff --git a/core/src/text/speakable/detectors.test.ts b/core/src/text/speakable/detectors.test.ts
index 1391141..44d3230 100644
--- a/core/src/text/speakable/detectors.test.ts
+++ b/core/src/text/speakable/detectors.test.ts
@@ -22,7 +22,7 @@ describe("detector order", () => {
   it("lists detectors in priority order", () => {
     expect(DETECTORS.map((d) => d.name)).toEqual([
       "url", "email", "ip", "path", "dotfile", "fileName", "version", "dottedName",
-      "flag", "keyCombo", "not", "identifier", "operator", "pronounced",
+      "flag", "keyCombo", "keySymbol", "not", "identifier", "operator", "pronounced",
     ]);
   });
 });
@@ -225,6 +225,15 @@ describe("operator", () => {
   });
 });
 
+describe("keySymbol", () => {
+  it("names each Mac key symbol in a run", () => {
+    expect(run("keySymbol", "⇧⌘P")).toBe("Shift Command");
+    expect(run("keySymbol", "⌥⌃")).toBe("Option Control");
+    expect(run("keySymbol", "↩⌫⇥⎋")).toBe("Return Delete Tab Escape");
+    expect(run("keySymbol", "+")).toBeNull();
+  });
+});
+
 describe("pronounced", () => {
   it("respells known bare words", () => {
     expect(run("pronounced", "npm")).toBe("N P M");
````

- [ ] **Step 2: Run them and see them fail**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  4 failed | 353 passed (357)`, `tsc ok`.

- [ ] **Step 3: Write the code**

Save this as `/tmp/4d-task2-code.patch` and apply it with `git apply /tmp/4d-task2-code.patch`, or make the changes by hand:

````diff
diff --git a/core/src/text/speakable/detectors.ts b/core/src/text/speakable/detectors.ts
index 23c9b93..3b7887d 100644
--- a/core/src/text/speakable/detectors.ts
+++ b/core/src/text/speakable/detectors.ts
@@ -1,5 +1,6 @@
 import {
   FILE_EXTENSIONS,
+  KEY_SYMBOL_NAMES,
   OPERATOR_NAMES,
   PRONUNCIATIONS,
   speakPart,
@@ -170,6 +171,14 @@ const keyCombo: Detector = {
   },
 };
 
+const keySymbol: Detector = {
+  name: "keySymbol",
+  // Each its own piece, so "⇧⌘P" is "Shift Command P": the builder puts a space between pieces and before a glued key.
+  pattern: new RegExp(`[${Object.keys(KEY_SYMBOL_NAMES).join("")}]+`, "y"),
+  split: (match, start) =>
+    [...match].map((symbol, i) => ({ sourceStart: start + i, sourceEnd: start + i + 1, spoken: KEY_SYMBOL_NAMES[symbol] })),
+};
+
 const not: Detector = {
   name: "not",
   // A unary "!" glued to an operand ("!isLooping", "!(a && b)"). Kokoro drops "!" silently.
@@ -229,6 +238,7 @@ export const DETECTORS: readonly Detector[] = [
   dottedName,
   flag,
   keyCombo,
+  keySymbol,
   not,
   identifier,
   operator,
diff --git a/core/src/text/speakable/lexicon.ts b/core/src/text/speakable/lexicon.ts
index 3d127e5..3daa8a9 100644
--- a/core/src/text/speakable/lexicon.ts
+++ b/core/src/text/speakable/lexicon.ts
@@ -21,6 +21,18 @@ export const SYMBOL_NAMES: Readonly<Record<string, string>> = {
 };
 
 /** Operators spoken when they stand alone between spaces. Spaced "-" and "/" are prose. */
+/** Mac key symbols, which Kokoro says nothing for, by name. */
+export const KEY_SYMBOL_NAMES: Readonly<Record<string, string>> = {
+  "⌘": "Command",
+  "⌥": "Option",
+  "⇧": "Shift",
+  "⌃": "Control",
+  "↩": "Return",
+  "⌫": "Delete",
+  "⇥": "Tab",
+  "⎋": "Escape",
+};
+
 export const OPERATOR_NAMES: Readonly<Record<string, string>> = {
   "===": "strictly equals",
   "!==": "strictly not equal to",
````

- [ ] **Step 4: Run them and see them pass**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  357 passed (357)`, `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add core/src/text/speakable/build.test.ts core/src/text/speakable/detectors.test.ts core/src/text/speakable/detectors.ts core/src/text/speakable/lexicon.ts
git commit -m "feat(core): read Mac key symbols (⌘ ⌥ ⇧ ⌃ ↩ ⌫ ⇥ ⎋) as their names"
```

---
### Task 3: The panel shrinks to the bar when a reading ends, then closes

**Files:**
- Modify: `apps/desktop/src/panel/Panel.tsx`
- Test: `apps/desktop/src/panel/mode.test.ts`
- Modify: `apps/desktop/src/panel/mode.ts`

`mode.ts` gains `finish` (the bar, settled, so a late "off screen" from the highlight in the app can't open it again; the user can still open it) and `closeAfterEnd(ended, touched)` (5000 ms, CLOSE_AFTER_END_MS, or null). The panel applies `finish` when the Reader reaches "ended", and closes itself (as the close button does) after `closeAfterEnd`'s delay; pointing at it, moving over it, clicking or typing in it set `touched`, and leaving "ended" (play, a seek, a new reading) clears both the timer and `touched`.

- [ ] **Step 1: Write the failing tests**

Save this as `/tmp/4d-task3-tests.patch` (or anywhere outside the repo) and apply it from the worktree's root with `git apply /tmp/4d-task3-tests.patch`, or make the changes by hand:

````diff
diff --git a/apps/desktop/src/panel/mode.test.ts b/apps/desktop/src/panel/mode.test.ts
index 8c5b2ae..d7914f3 100644
--- a/apps/desktop/src/panel/mode.test.ts
+++ b/apps/desktop/src/panel/mode.test.ts
@@ -1,5 +1,5 @@
 import { describe, expect, it } from "vitest";
-import { HOLD_MS, onState, onTick, openFull, settle, shrink, start } from "./mode";
+import { CLOSE_AFTER_END_MS, closeAfterEnd, finish, HOLD_MS, onState, onTick, openFull, settle, shrink, start } from "./mode";
 
 const placed = { state: "placed", way: "static text", words: 12, unmatched: 0, selection: "removed" } as const;
 const on = { state: "onScreen" } as const;
@@ -89,3 +89,24 @@ describe("the panel's mode", () => {
     expect(onTick(onState(settled, on, 1000), 5000).mode).toBe("full");
   });
 });
+
+describe("the panel when a reading ends", () => {
+  it("shrinks to the bar, from full or as the bar, and the word no longer moves it", () => {
+    for (const before of [start(false), openFull(start(true)), after([[0, placed], [0, on]], HOLD_MS)]) {
+      const ended = finish(before);
+      expect(ended.mode).toBe("bar");
+      expect(onTick(onState(ended, off, 0), HOLD_MS * 2).mode).toBe("bar"); // a late off screen doesn't open it
+    }
+  });
+
+  it("can still be opened in full by the user", () => {
+    expect(openFull(finish(start(false))).mode).toBe("full");
+  });
+
+  it("closes after 5 s unless the panel was touched", () => {
+    expect(CLOSE_AFTER_END_MS).toBe(5000);
+    expect(closeAfterEnd(true, false)).toBe(5000);
+    expect(closeAfterEnd(true, true)).toBeNull();
+    expect(closeAfterEnd(false, false)).toBeNull();
+  });
+});
````

- [ ] **Step 2: Run them and see them fail**

```bash
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  3 failed | 66 passed (69)` (`finish is not a function`), and the type check fails (the tests import names `mode.ts` doesn't have yet).

- [ ] **Step 3: Write the code**

Save this as `/tmp/4d-task3-code.patch` and apply it with `git apply /tmp/4d-task3-code.patch`, or make the changes by hand:

````diff
diff --git a/apps/desktop/src/panel/Panel.tsx b/apps/desktop/src/panel/Panel.tsx
index 6d4669e..41f0f40 100644
--- a/apps/desktop/src/panel/Panel.tsx
+++ b/apps/desktop/src/panel/Panel.tsx
@@ -5,7 +5,7 @@ import { highlightNote } from "../reading/logbook";
 import { ReadingView } from "../reading/ReadingView";
 import { useReading } from "../reading/useReading";
 import { commands, type HelperError, type HighlightEvent, type ReadPayload } from "../tauri";
-import { onState, onTick, openFull, settle, shrink, start, type Highlight } from "./mode";
+import { closeAfterEnd, finish, onState, onTick, openFull, settle, shrink, start, type Highlight } from "./mode";
 
 const MAX_HEIGHT = 480;
 
@@ -31,6 +31,8 @@ export function Panel() {
   const [notice, setNotice] = useState<string | null>(null);
   const [problem, setProblem] = useState<HelperError | null>(null);
   const [highlight, setHighlight] = useState<Highlight>(() => start(false));
+  /** The panel was pointed at, clicked or typed in since the reading ended: it doesn't close on its own. */
+  const [touched, setTouched] = useState(false);
   /** The highlight session of the reading on show: its words go to it, and another session's states are ignored. */
   const session = useRef<number | null>(null);
   const bar = highlight.mode === "bar" && !notice && !problem;
@@ -124,6 +126,21 @@ export function Panel() {
   const hide = state.status === "empty" || state.status === "loading" || state.status === "stopped" || state.status === "ended";
   const word = hide ? null : state.currentWord?.source;
   const sentence = hide ? null : (state.currentSentence?.source ?? null);
+  // A finished reading shrinks to the bar, which closes on its own after a while unless the panel is touched.
+  const ended = state.status === "ended";
+  useEffect(() => {
+    if (ended) setHighlight(finish);
+    else setTouched(false);
+  }, [ended]);
+  const closeOnItsOwn = useEffectEvent(() => close());
+  const closeIn = closeAfterEnd(ended, touched);
+  useEffect(() => {
+    if (closeIn === null) return;
+    const timer = setTimeout(closeOnItsOwn, closeIn);
+    return () => clearTimeout(timer);
+  }, [closeIn]);
+  const touch = () => ended && setTouched(true);
+
   useEffect(() => {
     if (word === undefined || session.current === null) return;
     void commands.highlightWord(session.current, word, sentence).catch(() => {});
@@ -146,7 +163,15 @@ export function Panel() {
   // One tree for the bar and the full panel, with the reading view in the same place in both, so switching keeps its
   // state (an open menu, the focus). The bar can be dragged from anywhere but its controls.
   return (
-    <div className={`panel-box${bar ? " bar" : ""}`} ref={box} data-tauri-drag-region={bar ? "deep" : undefined}>
+    <div
+      className={`panel-box${bar ? " bar" : ""}`}
+      ref={box}
+      data-tauri-drag-region={bar ? "deep" : undefined}
+      onPointerEnter={touch}
+      onPointerMove={touch} // a pointer already resting on it when the reading ends
+      onPointerDown={touch}
+      onKeyDown={touch}
+    >
       <div className="panel-header" data-tauri-drag-region hidden={bar}>
         <span data-tauri-drag-region>{source ? `From ${source}` : "Voisynk"}</span>
         {!notice && !problem && (
diff --git a/apps/desktop/src/panel/mode.ts b/apps/desktop/src/panel/mode.ts
index 2824549..abd7f72 100644
--- a/apps/desktop/src/panel/mode.ts
+++ b/apps/desktop/src/panel/mode.ts
@@ -5,6 +5,9 @@ import type { HighlightState } from "../tauri";
 /** How long the word must stay on (or off) screen before the panel changes, so a quick scroll doesn't flicker it. */
 export const HOLD_MS = 500;
 
+/** How long the panel stays as the bar after a reading ends, before it closes on its own (unless it's touched). */
+export const CLOSE_AFTER_END_MS = 5000;
+
 export type PanelMode = "full" | "bar";
 
 export interface Highlight {
@@ -75,6 +78,16 @@ export function shrink(highlight: Highlight): Highlight {
   return { ...highlight, mode: "bar", pending: null, pinned: false };
 }
 
+/** The reading ended: the bar, which the word no longer moves (the user can still open it), until it closes. */
+export function finish(highlight: Highlight): Highlight {
+  return { ...highlight, mode: "bar", pending: null, pinned: false, settled: true };
+}
+
+/** After a reading ends (`ended`), in how many milliseconds the panel closes; null when it doesn't (`touched`). */
+export function closeAfterEnd(ended: boolean, touched: boolean): number | null {
+  return ended && !touched ? CLOSE_AFTER_END_MS : null;
+}
+
 /**
  * Full, and the word no longer moves it: the words couldn't be placed or were lost, or the panel closed or shows a
  * notice.
````

- [ ] **Step 4: Run them and see them pass**

```bash
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  69 passed (69)`, `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/panel/Panel.tsx apps/desktop/src/panel/mode.test.ts apps/desktop/src/panel/mode.ts
git commit -m "feat(desktop): when a reading ends the panel shrinks to the bar, and closes after 5 s unless touched"
```

---
### Task 4: Find the text's window by its number

**Files:**
- Modify: `adapters/macos/Sources/VoisynkMacCore/Clicks.swift`
- Modify: `adapters/macos/Sources/VoisynkMacCore/Placement.swift`
- Modify: `adapters/macos/Sources/voisynk-mac/Accessibility.swift`
- Modify: `adapters/macos/Sources/voisynk-mac/Session.swift`
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/ClicksTests.swift`
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/PlacementTests.swift`

`WindowInfo` gains `number` (`kCGWindowNumber`, from `onScreenWindows`), and `appWindowIndex` / `windowsAbove` / `landsOnApp` take the text's window number (`appWindowNumber`, default nil): with one, the window with that number; without, the frame match as before. The session gets the number from the text's Accessibility window through the private `_AXUIElementGetWindow` (declared with `@_silgen_name`; window managers use it). Checked live in the prototype: VS Code's Accessibility window gave the same number as its on-screen window (156).

- [ ] **Step 1: Write the failing tests**

Save this as `/tmp/4d-task4-tests.patch` (or anywhere outside the repo) and apply it from the worktree's root with `git apply /tmp/4d-task4-tests.patch`, or make the changes by hand:

````diff
diff --git a/adapters/macos/Tests/VoisynkMacCoreTests/ClicksTests.swift b/adapters/macos/Tests/VoisynkMacCoreTests/ClicksTests.swift
index c888905..f53d786 100644
--- a/adapters/macos/Tests/VoisynkMacCoreTests/ClicksTests.swift
+++ b/adapters/macos/Tests/VoisynkMacCoreTests/ClicksTests.swift
@@ -72,6 +72,16 @@ final class LandsOnAppTests: XCTestCase {
         XCTAssertTrue(lands(CGPoint(x: 100, y: 100), [app]))
     }
 
+    func testAClickOnAnotherWindowOfTheAppWithTheSameFrameDoesnt() {
+        let text = WindowInfo(pid: 10, bounds: appBounds, layer: 0, alpha: 1, number: 1)
+        let other = WindowInfo(pid: 10, bounds: appBounds, layer: 0, alpha: 1, number: 2)
+        let point = CGPoint(x: 100, y: 100)
+        XCTAssertFalse(landsOnApp(point, windows: [other, text], appPID: 10, appWindow: appBounds, appWindowNumber: 1,
+                                  ownPID: 99))
+        XCTAssertTrue(landsOnApp(point, windows: [text, other], appPID: 10, appWindow: appBounds, appWindowNumber: 1,
+                                 ownPID: 99))
+    }
+
     func testAClickOutsideTheAppsWindowDoesnt() {
         XCTAssertFalse(lands(CGPoint(x: 900, y: 100), [app]))
         XCTAssertFalse(lands(CGPoint(x: 100, y: 10), [app]))  // the menu bar
diff --git a/adapters/macos/Tests/VoisynkMacCoreTests/PlacementTests.swift b/adapters/macos/Tests/VoisynkMacCoreTests/PlacementTests.swift
index 57b938c..4d0cc8f 100644
--- a/adapters/macos/Tests/VoisynkMacCoreTests/PlacementTests.swift
+++ b/adapters/macos/Tests/VoisynkMacCoreTests/PlacementTests.swift
@@ -115,6 +115,18 @@ final class WindowsAboveTests: XCTestCase {
         let windows = [WindowInfo(pid: other, bounds: frame, layer: 0, alpha: 1)]
         XCTAssertNil(windowsAbove(windows, appPID: app, appWindow: frame, ownPID: voisynk))
     }
+
+    func testTwoWindowsOfTheAppWithTheSameFrameAreToldApartByNumber() {
+        // Two VS Code windows, both maximised, and the user switched to the other one.
+        let windows = [
+            WindowInfo(pid: app, bounds: frame, layer: 0, alpha: 1, number: 2),
+            WindowInfo(pid: app, bounds: frame, layer: 0, alpha: 1, number: 1),
+        ]
+        XCTAssertEqual(windowsAbove(windows, appPID: app, appWindow: frame, appWindowNumber: 1, ownPID: voisynk), [frame])
+        XCTAssertEqual(windowsAbove(windows, appPID: app, appWindow: frame, ownPID: voisynk), [])  // by frame: the front one
+        // The text's window in another Space (full screen): not on screen.
+        XCTAssertNil(windowsAbove([windows[0]], appPID: app, appWindow: frame, appWindowNumber: 1, ownPID: voisynk))
+    }
 }
 
 final class OnScreenTests: XCTestCase {
````

- [ ] **Step 2: Run them and see them fail**

```bash
(cd adapters/macos && swift build --build-tests 2>&1 | grep -m1 "error:")
```

Expected: `error: extra argument 'number' in call` (the tests build `WindowInfo`s with numbers).

- [ ] **Step 3: Write the code**

Save this as `/tmp/4d-task4-code.patch` and apply it with `git apply /tmp/4d-task4-code.patch`, or make the changes by hand:

````diff
diff --git a/adapters/macos/Sources/VoisynkMacCore/Clicks.swift b/adapters/macos/Sources/VoisynkMacCore/Clicks.swift
index 49f0235..fb8ee42 100644
--- a/adapters/macos/Sources/VoisynkMacCore/Clicks.swift
+++ b/adapters/macos/Sources/VoisynkMacCore/Clicks.swift
@@ -48,8 +48,9 @@ let dockLayer = 20
 /// (Voisynk's panel, a floating window, the menu bar). The Dock's layer, see-through windows and the session's own
 /// (`ownPID`) don't count.
 public func landsOnApp(_ point: CGPoint, windows: [WindowInfo], appPID: Int32, appWindow: Bounds,
-                       ownPID: Int32) -> Bool {
-    guard cgRect(appWindow).contains(point), let app = appWindowIndex(windows, appPID: appPID, appWindow: appWindow)
+                       appWindowNumber: UInt32? = nil, ownPID: Int32) -> Bool {
+    guard cgRect(appWindow).contains(point),
+          let app = appWindowIndex(windows, appPID: appPID, appWindow: appWindow, number: appWindowNumber)
     else { return false }
     return !windows[..<app].contains { window in
         window.alpha > 0 && window.pid != ownPID && window.layer != dockLayer && cgRect(window.bounds).contains(point)
diff --git a/adapters/macos/Sources/VoisynkMacCore/Placement.swift b/adapters/macos/Sources/VoisynkMacCore/Placement.swift
index 123ea7c..b34cacb 100644
--- a/adapters/macos/Sources/VoisynkMacCore/Placement.swift
+++ b/adapters/macos/Sources/VoisynkMacCore/Placement.swift
@@ -60,29 +60,36 @@ public struct WindowInfo: Equatable {
     /// 0 for an app's ordinary windows; the menu bar, the Dock and floating panels are higher.
     public var layer: Int
     public var alpha: Double
+    /// Its window number (`kCGWindowNumber`), if known: unlike its frame, never shared with another window.
+    public var number: UInt32?
 
-    public init(pid: Int32, bounds: Bounds, layer: Int, alpha: Double) {
+    public init(pid: Int32, bounds: Bounds, layer: Int, alpha: Double, number: UInt32? = nil) {
         self.pid = pid
         self.bounds = bounds
         self.layer = layer
         self.alpha = alpha
+        self.number = number
     }
 }
 
 /// The windows in front of the app's window and in its layer (ordinary windows for an ordinary window, floating ones
-/// for a note set to float on top), given the on-screen windows front to back: the app's window is the first of its
-/// process within 1 pt of `appWindow` (its Accessibility frame). Voisynk's own windows (`ownPID`) and see-through ones
-/// don't count. Nil when the app's window isn't on screen (another Space, minimised).
-public func windowsAbove(_ windows: [WindowInfo], appPID: Int32, appWindow: Bounds, ownPID: Int32) -> [Bounds]? {
-    guard let app = appWindowIndex(windows, appPID: appPID, appWindow: appWindow) else { return nil }
+/// for a note set to float on top), given the on-screen windows front to back: the app's window is found as
+/// `appWindowIndex` finds it. Voisynk's own windows (`ownPID`) and see-through ones don't count. Nil when the app's
+/// window isn't on screen (another Space, minimised).
+public func windowsAbove(_ windows: [WindowInfo], appPID: Int32, appWindow: Bounds, appWindowNumber: UInt32? = nil,
+                         ownPID: Int32) -> [Bounds]? {
+    guard let app = appWindowIndex(windows, appPID: appPID, appWindow: appWindow, number: appWindowNumber)
+    else { return nil }
     return windows[..<app]
         .filter { $0.layer == windows[app].layer && $0.alpha > 0 && $0.pid != ownPID }
         .map(\.bounds)
 }
 
-/// Where the app's window is among `windows`: the first of its process within 1 pt of `appWindow` (its Accessibility
-/// frame).
-func appWindowIndex(_ windows: [WindowInfo], appPID: Int32, appWindow: Bounds) -> Int? {
+/// Where the app's window is among `windows`: the one with its window `number` when that's known, else the first of
+/// its process within 1 pt of `appWindow` (its Accessibility frame), which two windows of one app with the same frame
+/// (two maximised VS Code windows) share.
+func appWindowIndex(_ windows: [WindowInfo], appPID: Int32, appWindow: Bounds, number: UInt32? = nil) -> Int? {
+    if let number { return windows.firstIndex { $0.number == number } }
     func close(_ a: Bounds, _ b: Bounds) -> Bool {
         abs(a.x - b.x) <= 1 && abs(a.y - b.y) <= 1 && abs(a.width - b.width) <= 1 && abs(a.height - b.height) <= 1
     }
diff --git a/adapters/macos/Sources/voisynk-mac/Accessibility.swift b/adapters/macos/Sources/voisynk-mac/Accessibility.swift
index 18af2f0..a20bdbc 100644
--- a/adapters/macos/Sources/voisynk-mac/Accessibility.swift
+++ b/adapters/macos/Sources/voisynk-mac/Accessibility.swift
@@ -34,6 +34,19 @@ func focusedElement(of application: AXUIElement) -> AXUIElement? {
 }
 
 /// The frame of the window an element is in, in Accessibility's space.
+/// The private call window managers use to get an Accessibility window's number: there's no public one.
+@_silgen_name("_AXUIElementGetWindow")
+private func axWindowNumber(_ element: AXUIElement, _ number: UnsafeMutablePointer<CGWindowID>) -> AXError
+
+/// The window number (`kCGWindowNumber`) of the window holding `element`, or nil: two windows of one app can have the
+/// same frame, never the same number.
+func windowNumber(of element: AXUIElement) -> UInt32? {
+    guard let window = elementAttribute(element, kAXWindowAttribute) else { return nil }
+    var number: CGWindowID = 0
+    guard axWindowNumber(window, &number) == .success, number != 0 else { return nil }
+    return number
+}
+
 func windowBounds(of element: AXUIElement) -> Bounds? {
     guard let window = elementAttribute(element, kAXWindowAttribute) else { return nil }
     var position = CGPoint.zero, size = CGSize.zero
@@ -95,6 +108,7 @@ func onScreenWindows() -> [WindowInfo] {
         else { return nil }
         return WindowInfo(pid: pid, bounds: Bounds(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height),
                           layer: window[kCGWindowLayer as String] as? Int ?? 0,
-                          alpha: window[kCGWindowAlpha as String] as? Double ?? 1)
+                          alpha: window[kCGWindowAlpha as String] as? Double ?? 1,
+                          number: (window[kCGWindowNumber as String] as? NSNumber)?.uint32Value)
     }
 }
diff --git a/adapters/macos/Sources/voisynk-mac/Session.swift b/adapters/macos/Sources/voisynk-mac/Session.swift
index c4e26d1..95e9eb8 100644
--- a/adapters/macos/Sources/voisynk-mac/Session.swift
+++ b/adapters/macos/Sources/voisynk-mac/Session.swift
@@ -126,7 +126,10 @@ final class Session: Following {
         // A word without a rectangle (unmatched, or no word) keeps the last state.
         if let first = wordRects.first {
             let others = onScreenWindows().filter { $0.pid != getpid() }  // not this session's own layer
-            let above = window.flatMap { windowsAbove(others, appPID: pid, appWindow: $0, ownPID: getppid()) }
+            let number = windowNumber(of: located.element)
+            let above = window.flatMap {
+                windowsAbove(others, appPID: pid, appWindow: $0, appWindowNumber: number, ownPID: getppid())
+            }
             let visible = isOnScreen(first, window: window, screens: screenBounds(), above: window == nil ? [] : above)
             if visible != onScreen {
                 onScreen = visible
@@ -164,7 +167,8 @@ final class Session: Following {
     /// Whether a click at `point` reaches the app's window holding `element`, with no other window over it there.
     private func reachesApp(_ point: CGPoint, element: AXUIElement) -> Bool {
         guard let window = windowBounds(of: element) else { return false }
-        return landsOnApp(point, windows: onScreenWindows(), appPID: pid, appWindow: window, ownPID: getpid())
+        return landsOnApp(point, windows: onScreenWindows(), appPID: pid, appWindow: window,
+                          appWindowNumber: windowNumber(of: element), ownPID: getpid())
     }
 
     private func draw(word: [Bounds], sentence: [Bounds]) {
````

- [ ] **Step 4: Run them and see them pass**

```bash
(cd adapters/macos && swift build --build-tests 2>&1 | grep -m1 "error:"; swift test 2>&1 | grep "Executed .* tests" | tail -1)
```

Expected: `Executed 128 tests, with 0 failures`.

- [ ] **Step 5: Commit**

```bash
git add adapters/macos/Sources/VoisynkMacCore/Clicks.swift adapters/macos/Sources/VoisynkMacCore/Placement.swift adapters/macos/Sources/voisynk-mac/Accessibility.swift adapters/macos/Sources/voisynk-mac/Session.swift adapters/macos/Tests/VoisynkMacCoreTests/ClicksTests.swift adapters/macos/Tests/VoisynkMacCoreTests/PlacementTests.swift
git commit -m "fix(macos): find the text's window by its number, so another window of the app with the same frame isn't taken for it"
```

---
### Task 5: The user's check on the Mac, and the decision log

- [ ] **Step 1: Every suite**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
(cd adapters/macos && swift test 2>&1 | grep "Executed .* tests" | tail -1 && swift build -c release 2>&1 | tail -1)
(cd experiments/in-place-highlight && swift build 2>&1 | tail -1)
(cd apps/desktop/src-tauri && cargo test -q 2>&1 | grep "test result" | head -1)
(cd adapters/speech/kokoro && .venv/bin/python -m unittest 2>&1 | tail -1)
(cd interfaces/browser && npx vitest run 2>&1 | grep "Tests ")
```

Expected: Core 357; desktop 69; Swift 128 and the release helper built; the probe builds; Rust 95; engine OK; browser 19.

- [ ] **Step 2: The user checks on the Mac** (quit the running dev app, then `npm run tauri dev` in `apps/desktop`, from the worktree)

1. Read "the user id is 5" and "Show your ID card": "I D", not "hid".
2. Read a shortcut list with ⇧⌘P, ⌥Space and ⌘C: "Shift Command P", "Option Space", "Command C".
3. Let a reading play to its end: the panel shrinks to the bar and closes after about 5 s. Again, moving the pointer over the bar before then: it stays.
4. Two VS Code windows, both maximised: read a selection in one (highlighted there), then switch to the other: no highlight over the other window's words, and the full panel opens.

- [ ] **Step 3: Fix what the check finds**, each with its test, and add a row to the table below for each change.

- [ ] **Step 4: Add §28 to `TECHNICAL_DECISION.md`** (after §27): the four fixes and why (Kokoro's "hid"; Kokoro says nothing for key symbols; the panel after a reading; two windows of one app with the same frame, and the private window-number call).

- [ ] **Step 5: Commit**

```bash
git add TECHNICAL_DECISION.md docs
git commit -m "docs: four fixes from using Voisynk, §28"
```

Then finishing (superpowers:finishing-a-development-branch): push the branch and hand the user the pull/new link and the PR description (no gh CLI; no attribution).

---

## What changed while executing

| Task | Commit | Change |
| --- | --- | --- |
| 1–4 | — | The auto-mode permission check refused the review subagent; the controller reviewed the four commits itself (each applied with tests first, red then green, and checked byte-identical to the prototype). |
| 3 | 8271f02 | Review: a reading that ended within 5 s of the picker opening "closed" its panel while it was away, and a cancelled pick then brought it back; the picker opening now counts as touching it. |
