# Report This Problem: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When something goes wrong that shouldn't, the person can send a report with one click: they see all of it first, nothing they've read is ever in it, it waits on the Mac while it's offline, and after Voisynk quits unexpectedly the next launch offers to report that too. A build without the Sentry key has none of it.

**Architecture:** Read text is marked `«…»` wherever it's written to the engine log: the engine's `quote` (a new `describe.py`, beside `describe`, which says what kind of text it was) and the reading header (`logbook.ts`, with a new `describe.ts` held to the same examples). A new `report.rs` keeps the problems (`Reports`, the last 20, only with a Sentry key built in), builds a report from the log up to where it ended at the problem (`clean` replaces marked and quoted text with `[text]` and the home folder with `~`), stores it as one Sentry event per file in `<app data>/reports`, and a sender thread posts each as an envelope with reqwest (at launch, when stored, every 30 s while any wait once Sentry answers). Every failure that shouldn't happen is logged through `Engine::problem` (Rust: `note_problem`) or the windows' `log_problem` command, with its kind, and the statuses carry the problem's id: the windows then show a Report button, which opens a new report window (`report.html`). A `running` note a normal quit removes, and a panic hook's `crash.json`, make the next launch ask about a crash.

**Tech Stack:** Rust (Tauri 2; `reqwest` 0.13 and `rustls` 0.23 as the updater already builds them), React + TypeScript (Vitest), Python (the engine, unittest).

**Spec:** `docs/superpowers/specs/2026-11-14-report-a-problem-design.md`.

**Prototyped:** every task was built and tested in a scratch clone first, tests before code; the patches below are that code, and applying them in order to a fresh clone of `feature/report-problem` reproduces it exactly (checked: the result is identical to the prototype), with each task's tests failing before its code and passing after. Counts: Rust 136 → 148 → 155 → 159 → 159 → 163 → 164; desktop 94 → 97 → 97 → 106; engine 121 → 124; core 357, browser 19 and Swift 128 unchanged; `tsc` clean; `cargo clippy --all-targets` clean and `cargo build` without warnings after every task (and with `VOISYNK_TEST_CRASH` set). The proof test (Task 8) was also run with `clean` switched off: it fails, naming "Quorvel".

**How the patches apply:** each is a complete `git diff`, applied with `git apply` from the worktree's root (`/Users/usmansalami/projects/voisynk/.worktrees/report-problem`) on top of the previous task's commit: its tests first, its code second. Save a patch to a file in the scratchpad and apply that file; don't retype it. `Cargo.lock` isn't in the patches: `cargo` writes it (Task 4).

**Commits:** no Co-Authored-By or any other attribution line. Stage files by name, never `git add -A` or `git add .` (the worktree's `adapters/speech/kokoro/.venv` is a link that must not be committed).

---

## Changes from the spec

Each is the smallest change that keeps the spec's intent, found while prototyping.

1. **`quote` lives in `describe.py`, not `server.py`:** `kokoro_engine.py` needs it for its "no word timestamps" warning and can't import `server.py` (which imports it). `server.py` imports `quote` and `describe` from it. `describe.py` is bundled (`tauri.bundle.json`; the Rust test `bundles_every_file_the_engine_runs_from` requires every engine file there).
2. **The shared examples stay at the spec's path,** `adapters/speech/kokoro/tests/describe_examples.json`, though the engine's tests are flat files beside the code: a `tests/` folder holding only the JSON is fine for unittest's discovery and outside the bundle check (it lists files, not folders). `test_describe.py` and `describe.test.ts` (through Vite's `?raw`, so no tsconfig change) both read it.
3. **Rust's `log_problem(app, kind, shown, detail)` is `note_problem` in `lib.rs`:** a Tauri command is named after its function, and the windows' command takes the name `log_problem`. The note and the keeping happen in `Engine::problem`, as the engine owns the log file and can note where it ends right after the line, under the log's lock; `Engine::new` takes the `Reports`.
4. **`Problem` also holds its log file (`log`):** a crash's lines are in `engine.log.1` when the launch moves a log over 10 MB aside (`engine::log_before_open`).
5. **Setup's and downloads' failures get their kind from one list:** they reach the windows as a `download::Failure` whose message is one of a few constants, so `report::failure_kind` maps exactly three of them (`SETUP_FAILED` → engine-setup, `MISSING` → missing-part, `VOICE_FAILED` → voice-download). Marking each `Failure` where it's made would change about 15 call sites and their tests. Anything not on the list (disk full, offline, a message added later) can't be reported, so nothing becomes reportable by accident. Every other reportable message gets its kind where it's written.
6. **`rustls` is added beside `reqwest`** (the version and `ring` feature the updater uses), to install its crypto provider before the first request as the updater does: reqwest's `rustls-no-provider` needs one. `cargo tree -e features` is the same before and after, so nothing new compiles. Requests are async reqwest run with `tauri::async_runtime::block_on` on the sender's thread (reqwest's `blocking` feature isn't built).
7. **The reader window is allowed `log_problem` and `open_report` too:** it shows the same reading status line as the panel, and its failures must still reach the log (they went through `log_note` before).
8. **`crash.json` is read into the crash problem and removed at launch,** so Not now, Send and closing the window need nothing more, and the crash is asked about once. A `crash.json` older than the crashed run's start (a panic on a worker thread doesn't end the app, and that run then quit normally) is ignored and removed.
9. **`report_preview` takes an optional id:** none means the problem the window was last opened for, so a window that loads after `open_report` (the crash question at launch) still finds it. Its answer also says `crash` (the problem's kind), which shows Not now, or `nothing` before any report is opened.
10. **The 16 KB cut drops whole lines from the top of the 80,** keeping the engine's start line; "the whole thing" cut from the top would drop the start line first.
11. **Task order:** the windows (Report button and report window, Task 6) come before crashes (Task 7), since the crash question opens the report window.

---
## File Structure

| File | Responsibility |
| --- | --- |
| `adapters/speech/kokoro/describe.py` (new) | `quote` (the start of a text on one line, in `«…»`, with `«`/`»` inside as `‹`/`›`) and `describe` ("about: 96 characters · Latin, Cyrillic · numbers, … · longest word 31 letters"). |
| `adapters/speech/kokoro/server.py`, `kokoro_engine.py` | `quote` in "made … characters", both "from the cache" lines and Kokoro's "no word timestamps" warning; a failed piece logs `piece that failed: about: …` before its error. |
| `adapters/speech/kokoro/tests/describe_examples.json` (new), `test_describe.py` (new), `test_server.py` | The examples both `describe`s must give; the engine's tests. |
| `apps/desktop/src-tauri/tauri.bundle.json` | Bundles `describe.py`. |
| `apps/desktop/src/reading/describe.ts` (new), `logbook.ts` | `describe`, as the engine's; the reading header's quote line in `«…»` and an `about:` line after it. |
| `apps/desktop/src-tauri/src/report.rs` (new) | `Kind`, `Problem`, `Reports` (keep the last 20, build, store), `clean`, `choose_lines`, `Versions` (sysctl), `Report` (preview, event), `envelope`, `Dsn`, `Outbox`, `outcome`/`send`/`send_waiting`/`start_sender`, `Running`, `catch_panics`, `keep_crash`; the proof test. |
| `apps/desktop/src-tauri/src/engine.rs` | `InstallFailed`/`Failed` carry `problem`; `Engine::problem` (the note, where the log ends, the problem); its failures logged as problems; `log_before_open`. |
| `apps/desktop/src-tauri/src/updates.rs` | `UpdateState::Failed { problem }`; `failure` says the kind too; `logged`. |
| `apps/desktop/src-tauri/src/lib.rs` | `note_problem`; helper failures with their problem (`run_helper`, `HelperFailure`); `Refusal` for launch at login; the commands `log_problem`, `report_preview`, `send_report`, `open_report`; the report window; the sender, the `running` note and the crash question at launch; the test build's crash item. |
| `apps/desktop/src-tauri/build.rs`, `Cargo.toml`, `capabilities/*.json`, `capabilities/report.json` (new) | The four commands, allowed only where used; the `voisynk_test_crash` cfg; `reqwest` and `rustls`. |
| `apps/desktop/src/tauri.ts`, `reading/plain.ts` | `ProblemKind`, the `problem` fields, `Preview`, `logProblem`, `problemLog`, `problemOf` and the commands; plain.ts's failures logged with their kind. |
| `apps/desktop/src/reading/statusLine.ts`, `EngineActions.tsx`, `ReadingView.tsx`, `useReading.ts` | The `"report"` action and `reportFor`; the reading's last problem (`{ shown, problem }`). |
| `apps/desktop/src/report/` (new: `report.ts`, `ReportWindow.tsx`, `ReportButton.tsx`, `main.tsx`), `report.html` (new), `vite.config.ts`, `app.css` | The report window and its logic; the Report button. |
| `apps/desktop/src/settings/SettingsWindow.tsx`, `CacheRow.tsx`, `UpdatesSection.tsx`, `PermissionList.tsx`, `welcome/Welcome.tsx`, `panel/Panel.tsx` | Report beside their reportable failures. |

---

### Task 0: The worktree

- [ ] **Step 1: Check the worktree** (it exists, on `feature/report-problem`, with the helper built and the engine's `.venv` linked)

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/report-problem
git status                                         # On branch feature/report-problem … nothing to commit, working tree clean
ls -l adapters/speech/kokoro/.venv                 # -> /Users/usmansalami/projects/voisynk/adapters/speech/kokoro/.venv
ls adapters/macos/.build/release/voisynk-mac       # the helper
ls node_modules > /dev/null 2>&1 || npm install --offline
ls ~/.cache/huggingface/hub/models--hexgrad--Kokoro-82M/snapshots/*/voices/af_heart.pt   # Kokoro's model, for Task 8's test
```

The worktree has no Rust build yet: the first `cargo test` compiles everything (a few minutes).

---

### Task 1: The engine marks what it reads, and describes a failed piece

**Files:** Create `adapters/speech/kokoro/describe.py`, `test_describe.py`, `tests/describe_examples.json`. Modify `server.py`, `kokoro_engine.py`, `test_server.py`, `apps/desktop/src-tauri/tauri.bundle.json`.

- [ ] **Step 1: The tests** (`describe` against the shared examples; `quote` wraps in `«…»` and swaps `«»` inside; the "made" and "from the cache" lines and the "no word timestamps" warning use it; a failed piece logs its description; the quote tests move from `test_server.py` to `test_describe.py`)

```diff
diff --git a/adapters/speech/kokoro/test_describe.py b/adapters/speech/kokoro/test_describe.py
new file mode 100644
index 0000000..81493a2
--- /dev/null
+++ b/adapters/speech/kokoro/test_describe.py
@@ -0,0 +1,40 @@
+import json
+import unittest
+from pathlib import Path
+
+from describe import describe, quote
+
+EXAMPLES = json.loads((Path(__file__).resolve().parent / "tests" / "describe_examples.json").read_text())["examples"]
+
+
+class DescribeTest(unittest.TestCase):
+    def test_describes_each_shared_example_as_the_desktop_app_does(self) -> None:
+        for example in EXAMPLES:
+            text = example["text"] * example.get("repeat", 1)
+            with self.subTest(text=text[:40]):
+                self.assertEqual(describe(text), example["about"])
+
+    def test_never_holds_a_word_of_the_text(self) -> None:
+        about = describe("Quorvel bramishes the tindlewort at Plaxmouth")
+        for word in ["Quorvel", "bramishes", "tindlewort", "Plaxmouth"]:
+            self.assertNotIn(word, about)
+
+
+class QuoteTest(unittest.TestCase):
+    def test_marks_the_start_of_a_text_on_one_line(self) -> None:
+        self.assertEqual(quote("Short."), "«Short.»")
+        self.assertEqual(quote("Two\n  lines\there."), "«Two lines here.»")
+        self.assertEqual(quote("x" * 60), "«" + "x" * 40 + "…»")
+
+    def test_the_text_cannot_end_the_marker_early(self) -> None:
+        self.assertEqual(quote("He said «stop» and left."), "«He said ‹stop› and left.»")
+        self.assertEqual(quote("»"), "«›»")
+
+    def test_drops_control_and_direction_characters(self) -> None:
+        quoted = quote("a\x1b[31mb‮c")
+        self.assertNotIn("\x1b", quoted)
+        self.assertNotIn("‮", quoted)
+
+
+if __name__ == "__main__":
+    unittest.main()
diff --git a/adapters/speech/kokoro/test_server.py b/adapters/speech/kokoro/test_server.py
index 99f39cf..85abd98 100644
--- a/adapters/speech/kokoro/test_server.py
+++ b/adapters/speech/kokoro/test_server.py
@@ -433,15 +433,17 @@ class ServerTest(unittest.TestCase):
             self.speak({"text": "Hi there.", "voice": "af_heart"})
             self.speak({"text": "Hi.", "voice": "zz_nobody"})
         lines = "\n".join(logs.output)
-        self.assertRegex(lines, r'made 9 characters in [\d.]+s · "Hi there\."')
-        self.assertIn('from the cache · 9 characters · "Hi there."', lines)
+        self.assertRegex(lines, r"made 9 characters in [\d.]+s · «Hi there\.»")
+        self.assertIn("from the cache · 9 characters · «Hi there.»", lines)
         self.assertIn("WARNING:voisynk.server:speech request failed: 400 Unknown voice 'zz_nobody'", lines)
 
     def test_logs_a_failed_synthesis_as_an_error(self) -> None:
         self.start(FakeSynth(fail=kokoro_engine.SynthesisError("Kokoro gave no word timings.")))
         with self.assertLogs("voisynk.server", level="ERROR") as logs:
             self.speak({"text": "Hi.", "voice": "af_heart"})
-        [line] = logs.output
+        [about, line] = logs.output
+        # What kind of text it was, never the text: a report keeps this line.
+        self.assertEqual(about, "ERROR:voisynk.server:piece that failed: about: 3 characters · Latin · longest word 2 letters")
         self.assertTrue(line.startswith("ERROR:voisynk.server:speech request failed: 500 Kokoro gave no word timings."))
         self.assertIn("Traceback", line)  # a 500 is a bug or a Kokoro failure: keep its cause
 
@@ -639,16 +641,6 @@ class LogFormatTest(unittest.TestCase):
         self.assertEqual(self.line(logging.WARNING, "slow"), "11:05:02  WARNING  slow")
         self.assertEqual(self.line(logging.ERROR, "broke"), "11:05:02  ERROR  broke")
 
-    def test_quotes_the_start_of_a_text_on_one_line(self) -> None:
-        self.assertEqual(server.quote("Short."), '"Short."')
-        self.assertEqual(server.quote("Two\n  lines\there."), '"Two lines here."')
-        self.assertEqual(server.quote("x" * 60), '"' + "x" * 40 + '…"')
-
-    def test_drops_control_and_direction_characters(self) -> None:
-        quoted = server.quote("a\x1b[31mb\u202ec")
-        self.assertNotIn("\x1b", quoted)
-        self.assertNotIn("\u202e", quoted)
-
 
 class KeepWarmTest(unittest.TestCase):
     """macOS pages an idle engine out, and the first reading after a pause then waits seconds for it to return."""
@@ -887,7 +879,7 @@ class GpuMemoryTest(unittest.TestCase):
             words = kokoro_engine.synthesize("Hello.", "af_heart", Path(tmp) / "out.wav")
             self.assertGreater((Path(tmp) / "out.wav").stat().st_size, 44)
         self.assertEqual(words, [])
-        self.assertIn("no word timestamps", logs.output[0])
+        self.assertIn("no word timestamps for «Hello.» (voice af_heart)", logs.output[0])
 
 
 class QuietPhonemizerTest(unittest.TestCase):
diff --git a/adapters/speech/kokoro/tests/describe_examples.json b/adapters/speech/kokoro/tests/describe_examples.json
new file mode 100644
index 0000000..9fc3222
--- /dev/null
+++ b/adapters/speech/kokoro/tests/describe_examples.json
@@ -0,0 +1,74 @@
+{
+  "what": "Texts and what describe() says about them: adapters/speech/kokoro/describe.py and apps/desktop/src/reading/describe.ts must both give these. \"repeat\": the text is that many copies of \"text\".",
+  "examples": [
+    {
+      "text": "Hello there.",
+      "about": "about: 12 characters · Latin · longest word 5 letters"
+    },
+    {
+      "text": "",
+      "about": "about: 0 characters"
+    },
+    {
+      "text": "Привет, мир! Hello.",
+      "about": "about: 19 characters · Cyrillic, Latin · longest word 6 letters"
+    },
+    {
+      "text": "Call 555-0100 or visit https://example.com/help today.",
+      "about": "about: 54 characters · Latin · numbers, a web address · longest word 19 letters"
+    },
+    {
+      "text": "Write to sam@example.org 🙂",
+      "about": "about: 26 characters · Latin · an email address, emoji · longest word 13 letters"
+    },
+    {
+      "text": "Café déjà vu — 5 € only",
+      "about": "about: 23 characters · Latin · numbers, symbols, accented letters · longest word 4 letters"
+    },
+    {
+      "text": "Line one\nLine two\r\nLine three",
+      "about": "about: 29 characters · Latin · line breaks · longest word 5 letters"
+    },
+    {
+      "text": "日本語のテキストと漢字",
+      "about": "about: 11 characters · Chinese/Japanese · longest word 11 letters"
+    },
+    {
+      "text": "안녕하세요 שלום مرحبا नमस्ते สวัสดี Ελληνικά",
+      "about": "about: 39 characters · Greek, Arabic, Korean, Hebrew, Devanagari, Thai · accented letters · longest word 8 letters"
+    },
+    {
+      "text": "x² + y² = z²",
+      "about": "about: 12 characters · Latin · symbols · longest word 1 letter"
+    },
+    {
+      "text": "12345",
+      "about": "about: 5 characters · numbers"
+    },
+    {
+      "text": "😀😀",
+      "about": "about: 2 characters · emoji"
+    },
+    {
+      "text": "été",
+      "about": "about: 5 characters · Latin · accented letters · longest word 3 letters"
+    },
+    {
+      "text": "Բարեւ",
+      "about": "about: 5 characters · other · longest word 5 letters"
+    },
+    {
+      "text": "ab",
+      "repeat": 617,
+      "about": "about: 1,234 characters · Latin · longest word 1,234 letters"
+    },
+    {
+      "text": "www.example.com «quoted» ‹kept›",
+      "about": "about: 31 characters · Latin · a web address · longest word 13 letters"
+    },
+    {
+      "text": "I",
+      "about": "about: 1 character · Latin · longest word 1 letter"
+    }
+  ]
+}
```

- [ ] **Step 2: Run the tests: they fail**

Run: `cd adapters/speech/kokoro && .venv/bin/python -m unittest 2>&1 | tail -3`
Expected: `Ran 120 tests …` and `FAILED (failures=2, errors=2)`: `test_describe` can't import `describe`, the failed piece has no description line, and the log lines still use `"…"`.

- [ ] **Step 3: The code**

```diff
diff --git a/adapters/speech/kokoro/describe.py b/adapters/speech/kokoro/describe.py
new file mode 100644
index 0000000..42965a2
--- /dev/null
+++ b/adapters/speech/kokoro/describe.py
@@ -0,0 +1,97 @@
+"""What the log may say about a text that's read: its start, marked, and a description that never holds the text.
+
+The desktop app builds a report from the log when the person asks to send one, and leaves out everything between
+« and »: so every place that writes read text to the log quotes it with `quote`. `describe` says what kind of text it
+was instead (its length, writing systems and kinds of characters), and is kept in step with the desktop app's
+reading/describe.ts by one list of examples (tests/describe_examples.json).
+"""
+
+import re
+import unicodedata
+
+# How much of a text its log line quotes: enough to tell which piece of a reading it is.
+QUOTE_LENGTH = 40
+
+# The writing systems a description names, in the order that breaks a tie; letters of any other are "other".
+SCRIPTS = ["Latin", "Cyrillic", "Greek", "Arabic", "Hebrew", "Devanagari", "Chinese/Japanese", "Korean", "Thai"]
+# The first word of a letter's Unicode name, for each (Python has no script property; the names start with it).
+NAMES = {
+    "LATIN": "Latin",
+    "CYRILLIC": "Cyrillic",
+    "GREEK": "Greek",
+    "ARABIC": "Arabic",
+    "HEBREW": "Hebrew",
+    "DEVANAGARI": "Devanagari",
+    "CJK": "Chinese/Japanese",
+    "HIRAGANA": "Chinese/Japanese",
+    "KATAKANA": "Chinese/Japanese",
+    "HANGUL": "Korean",
+    "THAI": "Thai",
+}
+# Accents are counted on these: other scripts' vowel signs are marks too, and aren't accents.
+ACCENTED = {"Latin", "Cyrillic", "Greek"}
+WEB_ADDRESS = re.compile(r"https?://\S|www\.\S", re.IGNORECASE)
+EMAIL_ADDRESS = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")
+
+
+def quote(text: str) -> str:
+    """The start of `text` on one line, between « and », for the log (reports leave out what's between them)."""
+    flat = " ".join("".join(c if c.isprintable() else " " for c in text).split())
+    # Inside, « and » become ‹ and ›, so the text can't end the marker early.
+    flat = flat.replace("«", "‹").replace("»", "›")
+    return f"«{flat[:QUOTE_LENGTH]}…»" if len(flat) > QUOTE_LENGTH else f"«{flat}»"
+
+
+def script(letter: str) -> str:
+    """The writing system of `letter`."""
+    return NAMES.get(unicodedata.name(letter, "").split(" ")[0], "other")
+
+
+def emoji(ch: str) -> bool:
+    """Emoji, by block (the same blocks as describe.ts): Miscellaneous Symbols and Dingbats, and U+1F000 to U+1FAFF."""
+    return 0x2600 <= ord(ch) <= 0x27BF or 0x1F000 <= ord(ch) <= 0x1FAFF
+
+
+def accented(text: str) -> bool:
+    """Whether a Latin, Cyrillic or Greek letter of `text` carries an accent (a combining mark, once decomposed)."""
+    base = None
+    for ch in unicodedata.normalize("NFD", text):
+        if unicodedata.category(ch) == "Mn":
+            if base is not None and base.isalpha() and script(base) in ACCENTED:
+                return True
+        else:
+            base = ch
+    return False
+
+
+def count(n: int, one: str, many: str) -> str:
+    return f"{n:,} {one if n == 1 else many}"
+
+
+def describe(text: str) -> str:
+    """'about: 96 characters · Latin, Cyrillic · numbers, a web address, emoji · longest word 31 letters'."""
+    parts = [count(len(text), "character", "characters")]
+    letters: dict[str, int] = {}
+    for ch in text:
+        if ch.isalpha():
+            letters[script(ch)] = letters.get(script(ch), 0) + 1
+    order = SCRIPTS + ["other"]
+    scripts = sorted(letters, key=lambda name: (-letters[name], order.index(name)))
+    if scripts:
+        parts.append(", ".join(scripts))
+    found = [
+        ("numbers", any(unicodedata.category(ch) == "Nd" for ch in text)),
+        ("a web address", WEB_ADDRESS.search(text) is not None),
+        ("an email address", EMAIL_ADDRESS.search(text) is not None),
+        ("emoji", any(emoji(ch) for ch in text)),
+        ("symbols", any(unicodedata.category(ch).startswith("S") and not emoji(ch) for ch in text)),
+        ("accented letters", accented(text)),
+        ("line breaks", "\n" in text or "\r" in text),
+    ]
+    contains = [name for name, present in found if present]
+    if contains:
+        parts.append(", ".join(contains))
+    longest = max((sum(ch.isalpha() for ch in word) for word in text.split()), default=0)
+    if longest:
+        parts.append(f"longest word {count(longest, 'letter', 'letters')}")
+    return "about: " + " · ".join(parts)
diff --git a/adapters/speech/kokoro/kokoro_engine.py b/adapters/speech/kokoro/kokoro_engine.py
index ce4c99d..3a2ec93 100644
--- a/adapters/speech/kokoro/kokoro_engine.py
+++ b/adapters/speech/kokoro/kokoro_engine.py
@@ -14,6 +14,8 @@ from collections.abc import Callable
 from importlib.metadata import version
 from pathlib import Path
 
+from describe import quote
+
 # Let operations the Apple GPU (MPS) lacks run on the CPU instead of failing. Must be set before torch loads.
 os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
 
@@ -205,7 +207,7 @@ def synthesize(text: str, voice: str, wav_path: Path) -> list[dict]:
     if offset == 0:
         raise SynthesisError(f"Kokoro produced no audio for voice {voice}.")
     if not words:
-        log.warning("Kokoro gave audio but no word timestamps for %r (voice %s); it plays without highlighting", text[:60], voice)
+        log.warning("Kokoro gave audio but no word timestamps for %s (voice %s); it plays without highlighting", quote(text), voice)
     took = time.perf_counter() - started
     log.debug(
         "synthesized %.1fs of audio in %.1fs (%.1fx real-time speed) · first chunk %.1fs · %s",
diff --git a/adapters/speech/kokoro/server.py b/adapters/speech/kokoro/server.py
index 018dbf7..8ffd1c7 100644
--- a/adapters/speech/kokoro/server.py
+++ b/adapters/speech/kokoro/server.py
@@ -37,6 +37,7 @@ from typing import Any
 
 import kokoro_engine
 from cache_secret import load_secret
+from describe import describe, quote
 from speech_cache import SpeechCache
 
 HERE = Path(__file__).resolve().parent
@@ -53,14 +54,6 @@ RANGE = re.compile(r"bytes=(\d*)-(\d*)")
 Synthesize = Callable[[str, str, Path], list[dict]]
 
 log = logging.getLogger("voisynk.server")
-# How much of a text its log line quotes: enough to tell which piece of a reading it is.
-QUOTE_LENGTH = 40
-
-
-def quote(text: str) -> str:
-    """The start of `text` on one line, in quotes, for the log."""
-    flat = " ".join("".join(c if c.isprintable() else " " for c in text).split())
-    return f'"{flat[:QUOTE_LENGTH]}…"' if len(flat) > QUOTE_LENGTH else f'"{flat}"'
 
 
 class LogFormat(logging.Formatter):
@@ -182,6 +175,8 @@ class SpeechService:
                 os.replace(tmp_wav, self.cache_dir / f"{key}.wav")
             except Exception as err:  # SynthesisError, or anything unexpected from the synthesizer
                 tmp_wav.unlink(missing_ok=True)
+                # What kind of text it was, for a report: the failure's own line (just after) may not say.
+                log.error("piece that failed: %s", describe(text))
                 raise RequestError(500, str(err)) from err
             result = {
                 "text": text,
diff --git a/apps/desktop/src-tauri/tauri.bundle.json b/apps/desktop/src-tauri/tauri.bundle.json
index 4ef80bd..1770115 100644
--- a/apps/desktop/src-tauri/tauri.bundle.json
+++ b/apps/desktop/src-tauri/tauri.bundle.json
@@ -9,6 +9,7 @@
       "../../../adapters/speech/kokoro/kokoro_engine.py": "engines/kokoro/kokoro_engine.py",
       "../../../adapters/speech/kokoro/speech_cache.py": "engines/kokoro/speech_cache.py",
       "../../../adapters/speech/kokoro/cache_secret.py": "engines/kokoro/cache_secret.py",
+      "../../../adapters/speech/kokoro/describe.py": "engines/kokoro/describe.py",
       "../../../adapters/speech/kokoro/voices.txt": "engines/kokoro/voices.txt",
       "../../../adapters/speech/kokoro/pyproject.toml": "engines/kokoro/pyproject.toml",
       "../../../adapters/speech/kokoro/uv.lock": "engines/kokoro/uv.lock",
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd adapters/speech/kokoro && .venv/bin/python -m unittest 2>&1 | tail -3`
Expected: `Ran 124 tests` and `OK`.
Run: `cd apps/desktop/src-tauri && cargo test --lib bundles_every_file 2>&1 | grep "test result"`
Expected: `ok. 1 passed` (`describe.py` is bundled).

- [ ] **Step 5: Commit**

```bash
git add adapters/speech/kokoro/describe.py adapters/speech/kokoro/test_describe.py adapters/speech/kokoro/tests/describe_examples.json adapters/speech/kokoro/server.py adapters/speech/kokoro/kokoro_engine.py adapters/speech/kokoro/test_server.py apps/desktop/src-tauri/tauri.bundle.json
git commit -m "feat(engine): read text in the log is marked «…», and a failed piece says what kind of text it was, never the text"
```

---

### Task 2: The reading header marks its quote and describes the text

**Files:** Create `apps/desktop/src/reading/describe.ts`, `describe.test.ts`. Modify `apps/desktop/src/reading/logbook.ts`, `logbook.test.ts`.

- [ ] **Step 1: The tests** (`describe` against the same shared examples; the header's quote line in `«…»`, with the swap, and its `about:` line)

```diff
diff --git a/apps/desktop/src/reading/describe.test.ts b/apps/desktop/src/reading/describe.test.ts
new file mode 100644
index 0000000..0c6753b
--- /dev/null
+++ b/apps/desktop/src/reading/describe.test.ts
@@ -0,0 +1,20 @@
+import { describe as group, expect, it } from "vitest";
+import shared from "../../../../adapters/speech/kokoro/tests/describe_examples.json?raw";
+import { describe } from "./describe";
+
+// The same list the engine's test_describe.py reads: the engine and the app describe a text alike.
+const examples = (JSON.parse(shared) as { examples: { text: string; repeat?: number; about: string }[] }).examples;
+
+group("describe", () => {
+  it("describes each shared example as the engine does", () => {
+    expect(examples.length).toBeGreaterThan(10);
+    for (const example of examples) {
+      expect(describe(example.text.repeat(example.repeat ?? 1)), example.text.slice(0, 40)).toBe(example.about);
+    }
+  });
+
+  it("never holds a word of the text", () => {
+    const about = describe("Quorvel bramishes the tindlewort at Plaxmouth");
+    for (const word of ["Quorvel", "bramishes", "tindlewort", "Plaxmouth"]) expect(about).not.toContain(word);
+  });
+});
diff --git a/apps/desktop/src/reading/logbook.test.ts b/apps/desktop/src/reading/logbook.test.ts
index d665575..ac387b5 100644
--- a/apps/desktop/src/reading/logbook.test.ts
+++ b/apps/desktop/src/reading/logbook.test.ts
@@ -8,10 +8,15 @@ describe("readingHeader", () => {
     const text = "The three steps of perception are\nsensation, organisation and interpretation, in that order.";
     expect(readingHeader(at, "Safari", "Heart", text)).toBe(
       "\n── 11:05:02 · New reading from Safari · Heart · 92 characters ──\n" +
-        '   "The three steps of perception are sensation, organisation and interpre…"',
+        "   «The three steps of perception are sensation, organisation and interpre…»\n" +
+        "   about: 92 characters · Latin · line breaks · longest word 14 letters",
     );
   });
 
+  it("marks the quote, so a report leaves it out, and the text can't end the mark early", () => {
+    expect(readingHeader(at, "Safari", "Heart", "He said «stop» twice.").split("\n")[2]).toBe("   «He said ‹stop› twice.»");
+  });
+
   it("names the clipboard and the screen as places, and counts with separators", () => {
     expect(readingHeader(at, "Clipboard", "Heart", "Hi.")).toContain("New reading from the clipboard ·");
     expect(readingHeader(at, "Screen", "Heart", "Hi.")).toContain("New reading from the screen ·");
```

- [ ] **Step 2: Run the tests: they fail**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep -E "Test Files|Tests "`
Expected: `Test Files  2 failed | 11 passed (13)` and `Tests  2 failed | 93 passed (95)` (`describe.ts` doesn't exist; the header still quotes with `"`).

- [ ] **Step 3: The code**

```diff
diff --git a/apps/desktop/src/reading/describe.ts b/apps/desktop/src/reading/describe.ts
new file mode 100644
index 0000000..9ef6167
--- /dev/null
+++ b/apps/desktop/src/reading/describe.ts
@@ -0,0 +1,78 @@
+// What the log may say about a text that's read, instead of the text: its length, its writing systems and the kinds of
+// characters in it. A report keeps this line, so the person's text never needs to be in one. The engine says the same
+// in describe.py: both are checked against one list of examples (adapters/speech/kokoro/tests/describe_examples.json).
+
+/** The writing systems a description names, in the order that breaks a tie; letters of any other are "other". */
+const SCRIPTS: [string, RegExp][] = [
+  ["Latin", /\p{Script=Latin}/u],
+  ["Cyrillic", /\p{Script=Cyrillic}/u],
+  ["Greek", /\p{Script=Greek}/u],
+  ["Arabic", /\p{Script=Arabic}/u],
+  ["Hebrew", /\p{Script=Hebrew}/u],
+  ["Devanagari", /\p{Script=Devanagari}/u],
+  ["Chinese/Japanese", /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u],
+  ["Korean", /\p{Script=Hangul}/u],
+  ["Thai", /\p{Script=Thai}/u],
+];
+const ORDER = [...SCRIPTS.map(([name]) => name), "other"];
+/** Accents are counted on these: other scripts' vowel signs are marks too, and aren't accents. */
+const ACCENTED = new Set(["Latin", "Cyrillic", "Greek"]);
+const LETTER = /\p{L}/u;
+const MARK = /\p{Mn}/u;
+const WEB_ADDRESS = /https?:\/\/\S|www\.\S/i;
+const EMAIL_ADDRESS = /[^\s@]+@[^\s@]+\.[^\s@]+/;
+
+function script(letter: string): string {
+  return SCRIPTS.find(([, pattern]) => pattern.test(letter))?.[0] ?? "other";
+}
+
+/** Emoji, by block (the same blocks as describe.py): Miscellaneous Symbols and Dingbats, and U+1F000 to U+1FAFF. */
+function emoji(ch: string): boolean {
+  const code = ch.codePointAt(0)!;
+  return (code >= 0x2600 && code <= 0x27bf) || (code >= 0x1f000 && code <= 0x1faff);
+}
+
+/** Whether a Latin, Cyrillic or Greek letter of `text` carries an accent (a combining mark, once decomposed). */
+function accented(text: string): boolean {
+  let base: string | null = null;
+  for (const ch of text.normalize("NFD")) {
+    if (MARK.test(ch)) {
+      if (base !== null && LETTER.test(base) && ACCENTED.has(script(base))) return true;
+    } else {
+      base = ch;
+    }
+  }
+  return false;
+}
+
+function count(n: number, one: string, many: string): string {
+  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
+}
+
+/** "about: 96 characters · Latin, Cyrillic · numbers, a web address, emoji · longest word 31 letters". Characters are
+ * counted as the engine counts them (an emoji is one), so both say the same. */
+export function describe(text: string): string {
+  const chars = [...text];
+  const parts = [count(chars.length, "character", "characters")];
+  const letters = new Map<string, number>();
+  for (const ch of chars) {
+    if (LETTER.test(ch)) letters.set(script(ch), (letters.get(script(ch)) ?? 0) + 1);
+  }
+  const scripts = [...letters.keys()].sort((a, b) => letters.get(b)! - letters.get(a)! || ORDER.indexOf(a) - ORDER.indexOf(b));
+  if (scripts.length) parts.push(scripts.join(", "));
+  const found: [string, boolean][] = [
+    ["numbers", chars.some((ch) => /\p{Nd}/u.test(ch))],
+    ["a web address", WEB_ADDRESS.test(text)],
+    ["an email address", EMAIL_ADDRESS.test(text)],
+    ["emoji", chars.some(emoji)],
+    ["symbols", chars.some((ch) => /\p{S}/u.test(ch) && !emoji(ch))],
+    ["accented letters", accented(text)],
+    ["line breaks", /[\n\r]/.test(text)],
+  ];
+  const contains = found.filter(([, present]) => present).map(([name]) => name);
+  if (contains.length) parts.push(contains.join(", "));
+  // A reduce, not Math.max(...): a long text has more words than a call takes arguments.
+  const longest = text.split(/\s+/).reduce((most, word) => Math.max(most, [...word].filter((ch) => LETTER.test(ch)).length), 0);
+  if (longest) parts.push(`longest word ${count(longest, "letter", "letters")}`);
+  return `about: ${parts.join(" · ")}`;
+}
diff --git a/apps/desktop/src/reading/logbook.ts b/apps/desktop/src/reading/logbook.ts
index 0748c47..84d2665 100644
--- a/apps/desktop/src/reading/logbook.ts
+++ b/apps/desktop/src/reading/logbook.ts
@@ -2,6 +2,7 @@
 // reading is easy to find among the engine's own lines: a header where a reading starts, a note when the voice changes
 // or the engine restarts, and how the highlight in the app went.
 import type { HighlightState } from "../tauri";
+import { describe } from "./describe";
 
 /** How much of a reading its header quotes. */
 const QUOTE_LENGTH = 70;
@@ -18,12 +19,14 @@ function from(source: string): string {
   return `from ${source}`;
 }
 
-/** The header of a new reading: a blank line, then when, from where, in which voice, how long and how it starts. */
+/** The header of a new reading: a blank line, then when, from where, in which voice and how long; how it starts,
+ * between « and » (a report leaves out what's between them, and this whole line); and what kind of text it is, which
+ * a report keeps. Inside the quote, « and » become ‹ and ›, so the text can't end the mark early. */
 export function readingHeader(now: Date, source: string, voice: string, text: string): string {
-  const flat = text.split(/\s+/).filter(Boolean).join(" ");
+  const flat = text.split(/\s+/).filter(Boolean).join(" ").replaceAll("«", "‹").replaceAll("»", "›");
   const start = flat.length > QUOTE_LENGTH ? `${flat.slice(0, QUOTE_LENGTH)}…` : flat;
   const length = text.length.toLocaleString("en-US");
-  return `\n── ${clock(now)} · New reading ${from(source)} · ${voice} · ${length} characters ──\n   "${start}"`;
+  return `\n── ${clock(now)} · New reading ${from(source)} · ${voice} · ${length} characters ──\n   «${start}»\n   ${describe(text)}`;
 }
 
 /** The note when the voice changes: the same text is read again, from the same place. */
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd apps/desktop && npx vitest run 2>&1 | grep -E "Test Files|Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: `Test Files  13 passed (13)`, `Tests  97 passed (97)`, `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/reading/describe.ts apps/desktop/src/reading/describe.test.ts apps/desktop/src/reading/logbook.ts apps/desktop/src/reading/logbook.test.ts
git commit -m "feat(desktop): a reading's header marks its quote «…» and says what kind of text it is"
```

---

### Task 3: A report, built from the log and cleaned of what was read

**Files:** Create `apps/desktop/src-tauri/src/report.rs`. Modify `apps/desktop/src-tauri/src/lib.rs` (`mod report`, allowed to be unused until Task 5).

- [ ] **Step 1: The tests** (`clean`: marked text, an unclosed marker, the header's quote line, quoted text in other lines, a traceback frame kept, the home folder, nothing else changed; the 80 lines ending at `log_end`, the engine's last start added once, the 16 KB cut, a short log, an unreadable log; the preview exactly; the event field by field, with no `user`, `server_name`, `contexts` or `request`; the envelope; the DSN; the last 20 problems, and none without the key; the kinds' names; times and event ids; the Mac's versions)

```diff
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index 4f01004..4eaae74 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -10,6 +10,8 @@ mod highlight;
 mod paths;
 mod placement;
 mod prepare;
+#[allow(dead_code)] // used by the app from Task 5 of the plan on; until then only its tests do
+mod report;
 mod settings;
 mod setup;
 mod updates;
diff --git a/apps/desktop/src-tauri/src/report.rs b/apps/desktop/src-tauri/src/report.rs
new file mode 100644
index 0000000..c19a88f
--- /dev/null
+++ b/apps/desktop/src-tauri/src/report.rs
@@ -0,0 +1,253 @@
+#[cfg(test)]
+mod tests {
+    use super::*;
+    use std::time::Duration;
+
+    const HOME: &str = "/Users/sam";
+
+    fn cleaned(line: &str) -> Option<String> {
+        clean_in(line, HOME)
+    }
+
+    #[test]
+    fn leaves_out_everything_the_person_read() {
+        // Marked where it's written: the engine's lines and the reading header.
+        assert_eq!(cleaned("18:43:36  made 82 characters in 0.7s · «Quorvel bramishes the tindl…»").unwrap(), "18:43:36  made 82 characters in 0.7s · [text]");
+        assert_eq!(cleaned("from the cache · 3 characters · «Hi.» and «again»").unwrap(), "from the cache · 3 characters · [text] and [text]");
+        assert_eq!(cleaned("cut short · «Quorvel bramishes").unwrap(), "cut short · ");
+        assert_eq!(cleaned("   «Quorvel bramishes the tindlewort at Plaxmouth»"), None, "the header's quote line");
+        // Lines we didn't write: anything quoted.
+        assert_eq!(cleaned("WARNING  unknown word 'Quorvel' in \"bramishes it\"").unwrap(), "WARNING  unknown word [text] in [text]");
+        assert_eq!(cleaned("ValueError: can't read 'Plaxmouth's tindlewort' at all").unwrap(), "ValueError: can't read [text] at all");
+        // A traceback keeps its files; the home folder is ~.
+        assert_eq!(
+            cleaned("  File \"/Users/sam/Voisynk/kokoro_engine.py\", line 190, in synthesize").unwrap(),
+            "  File \"~/Voisynk/kokoro_engine.py\", line 190, in synthesize"
+        );
+        assert_eq!(cleaned("cache /Users/sam/Library/Caches/Voisynk/speech").unwrap(), "cache ~/Library/Caches/Voisynk/speech");
+        assert_eq!(cleaned("Couldn't read /Users/alex/notes.txt: denied").unwrap(), "Couldn't read ~/notes.txt: denied");
+        // Nothing else changes.
+        for line in [
+            "── 18:43:36 · New reading from Safari · Heart · 1,204 characters ──",
+            "   about: 1,204 characters · Latin · numbers, a web address · longest word 14 letters",
+            "── The speech engine stopped (signal: 9 (SIGKILL)); starting it again ──",
+            "Couldn't load the settings: it's gone, isn't it",
+            "",
+        ] {
+            assert_eq!(cleaned(line).unwrap(), line);
+        }
+    }
+
+    /// A log of `count` numbered lines, with the engine's start line as line `start` (counting from 1), if any.
+    fn log(count: usize, start: Option<usize>) -> Vec<u8> {
+        let line = |n: usize| {
+            if Some(n) == start {
+                "18:41:02  engine on http://127.0.0.1:53211 · device mps · cache /Users/sam/Library/Caches/Voisynk/speech".to_string()
+            } else {
+                format!("line {n}")
+            }
+        };
+        (1..=count).map(|n| line(n) + "\n").collect::<String>().into_bytes()
+    }
+
+    /// Where line `n` of `log` ends.
+    fn end_of(log: &[u8], n: usize) -> u64 {
+        log.iter().enumerate().filter(|(_, byte)| **byte == b'\n').nth(n - 1).unwrap().0 as u64 + 1
+    }
+
+    #[test]
+    fn takes_the_80_lines_that_end_at_the_problem_and_the_engines_last_start_once() {
+        let bytes = log(200, Some(5));
+        let chosen = choose_lines(Ok(bytes.clone()), end_of(&bytes, 150));
+        let lines = chosen.lines.unwrap();
+        assert_eq!((lines.len(), lines[0].as_str(), lines[79].as_str()), (80, "line 71", "line 150"));
+        assert_eq!(chosen.start.unwrap(), "18:41:02  engine on http://127.0.0.1:53211 · device mps · cache ~/Library/Caches/Voisynk/speech");
+        assert_eq!(chosen.device.unwrap(), "mps");
+        // Among the 80 already: not added again.
+        let chosen = choose_lines(Ok(bytes.clone()), end_of(&bytes, 50));
+        assert_eq!((chosen.start, chosen.lines.unwrap().len()), (None, 50), "a log shorter than 80 lines gives them all");
+        // No start line at all.
+        let bytes = log(10, None);
+        assert_eq!(choose_lines(Ok(bytes.clone()), bytes.len() as u64), Lines { start: None, lines: Some((1..=10).map(|n| format!("line {n}")).collect()), device: None });
+    }
+
+    #[test]
+    fn cuts_the_lines_from_the_top_to_16_kb() {
+        let long = |n: usize| format!("{n:03} {}\n", "x".repeat(496)); // 501 bytes with its newline
+        let bytes: Vec<u8> = (1..=80).map(long).collect::<String>().into_bytes();
+        let lines = choose_lines(Ok(bytes.clone()), bytes.len() as u64).lines.unwrap();
+        assert_eq!(lines.len(), 32); // 32 × 501 bytes = 16,032 ≤ 16,384
+        assert!(lines[0].starts_with("049 ") && lines[31].starts_with("080 "));
+    }
+
+    #[test]
+    fn says_so_when_the_log_could_not_be_read() {
+        let chosen = choose_lines(Err(std::io::Error::other("gone")), 100);
+        assert_eq!(chosen, Lines { start: None, lines: None, device: None });
+        let report = Report::build(&problem(Kind::EngineStopped, ""), Err(std::io::Error::other("gone")), &versions());
+        assert!(report.preview().ends_with("── The log before it ──\n(the log couldn't be read)"));
+    }
+
+    fn versions() -> Versions {
+        Versions { voisynk: "0.2.0".into(), macos: "15.6.1".into(), model: "Mac15,3".into(), chip: "Apple M3".into() }
+    }
+
+    fn problem(kind: Kind, detail: &str) -> Problem {
+        Problem {
+            id: 1,
+            kind,
+            shown: "The speech engine stopped unexpectedly.".into(),
+            detail: detail.into(),
+            at: UNIX_EPOCH + Duration::from_secs(1_763_145_816),
+            log: PathBuf::from("/nowhere/engine.log"),
+            log_end: 0,
+        }
+    }
+
+    fn sample() -> Report {
+        let text = [
+            "18:41:02  engine on http://127.0.0.1:53211 · device mps · cache /Users/sam/Library/Caches/Voisynk/speech",
+            "18:41:09  warm-up done in 6.1s",
+            "",
+            "── 18:43:36 · New reading from Safari · Heart · 1,204 characters ──",
+            "   «Quorvel bramishes the tindlewort at Plaxmouth»",
+            "   about: 1,204 characters · Latin · longest word 10 letters",
+            "18:43:36  made 82 characters in 0.7s · «Quorvel bramishes»",
+            "── The speech engine stopped again after a restart (signal: 9 (SIGKILL)) ──",
+            "",
+        ]
+        .join("\n");
+        let mut problem = problem(Kind::EngineStopped, "The engine exited with status 9");
+        problem.log_end = text.len() as u64;
+        Report::build(&problem, Ok(text.into_bytes()), &versions())
+    }
+
+    #[test]
+    fn shows_the_report_exactly_as_it_will_be_sent() {
+        let report = sample();
+        assert_eq!(
+            report.preview(),
+            "The speech engine stopped unexpectedly.\n\
+             Detail: The engine exited with status 9\n\
+             \n\
+             Voisynk 0.2.0 · macOS 15.6.1 · Mac15,3 (Apple M3)\n\
+             \n\
+             ── The log before it (7 lines) ──\n\
+             18:41:02  engine on http://127.0.0.1:53211 · device mps · cache ~/Library/Caches/Voisynk/speech\n\
+             18:41:09  warm-up done in 6.1s\n\
+             \n\
+             ── 18:43:36 · New reading from Safari · Heart · 1,204 characters ──\n\
+             \u{20}  about: 1,204 characters · Latin · longest word 10 letters\n\
+             18:43:36  made 82 characters in 0.7s · [text]\n\
+             ── The speech engine stopped again after a restart (signal: 9 (SIGKILL)) ──"
+        );
+        assert_eq!(report.text(), report.preview(), "no note");
+        let noted = report.with_note("  It stopped after I switched voices.\n");
+        assert_eq!(noted.text(), format!("{}\n\n── Your note ──\nIt stopped after I switched voices.", noted.preview()));
+        assert_eq!(sample().with_note(&"é".repeat(1500)).note.chars().count(), NOTE_LIMIT);
+    }
+
+    #[test]
+    fn the_event_holds_the_report_and_nothing_about_the_person() {
+        let report = sample().with_note("After switching voices.");
+        let event = report.event("0123456789abcdef0123456789abcdef", false);
+        let fields: Vec<&str> = event.as_object().unwrap().keys().map(String::as_str).collect();
+        assert_eq!(fields, ["environment", "event_id", "extra", "fingerprint", "level", "message", "platform", "release", "tags", "timestamp"]);
+        assert_eq!(event["event_id"], "0123456789abcdef0123456789abcdef");
+        assert_eq!(event["timestamp"], "2025-11-14T18:43:36Z", "when it happened, not when it's sent");
+        assert_eq!(event["level"], "error");
+        assert_eq!(event["platform"], "other");
+        assert_eq!(event["release"], "voisynk@0.2.0");
+        assert_eq!(event["environment"], "production");
+        assert_eq!(event["message"], "The speech engine stopped unexpectedly.");
+        assert_eq!(event["fingerprint"], json!(["engine-stopped"]));
+        assert_eq!(event["tags"], json!({ "kind": "engine-stopped", "macos": "15.6.1", "mac_model": "Mac15,3", "chip": "Apple M3", "device": "mps" }));
+        assert_eq!(event["extra"], json!({ "detail": "The engine exited with status 9", "lines": report.lines_text(), "note": "After switching voices." }));
+        for absent in ["user", "server_name", "contexts", "request"] {
+            assert!(event.get(absent).is_none(), "{absent}");
+        }
+        assert!(!event.to_string().contains("Quorvel"));
+        let crash = Report { kind: Kind::Crash, ..sample() }.event("x", true);
+        assert_eq!((crash["level"].as_str(), crash["environment"].as_str()), (Some("fatal"), Some("development")));
+    }
+
+    #[test]
+    fn wraps_the_event_in_an_envelope() {
+        let event = json!({ "event_id": "0123456789abcdef0123456789abcdef", "message": "x" });
+        let sent = UNIX_EPOCH + Duration::from_secs(1_763_150_000);
+        let envelope = String::from_utf8(envelope(&event, sent)).unwrap();
+        let lines: Vec<&str> = envelope.lines().collect();
+        assert_eq!(lines.len(), 3);
+        assert_eq!(serde_json::from_str::<Value>(lines[0]).unwrap(), json!({ "event_id": "0123456789abcdef0123456789abcdef", "sent_at": "2025-11-14T19:53:20Z" }));
+        assert_eq!(serde_json::from_str::<Value>(lines[1]).unwrap(), json!({ "type": "event" }));
+        assert_eq!(serde_json::from_str::<Value>(lines[2]).unwrap(), event);
+        assert!(envelope.ends_with('\n'));
+    }
+
+    #[test]
+    fn reads_the_sentry_key() {
+        let dsn = Dsn::parse("https://abc123@o45.ingest.us.sentry.io/678").unwrap();
+        assert_eq!(dsn, Dsn { scheme: "https".into(), key: "abc123".into(), host: "o45.ingest.us.sentry.io".into(), project: "678".into() });
+        assert_eq!(dsn.url(), "https://o45.ingest.us.sentry.io/api/678/envelope/");
+        assert_eq!(dsn.auth("0.2.0"), "Sentry sentry_version=7, sentry_key=abc123, sentry_client=voisynk/0.2.0");
+        assert_eq!(dsn.address(), "o45.ingest.us.sentry.io:443");
+        let local = Dsn::parse("http://k:secret@127.0.0.1:9000/1").unwrap();
+        assert_eq!((local.key.as_str(), local.url(), local.address()), ("k", "http://127.0.0.1:9000/api/1/envelope/".into(), "127.0.0.1:9000".into()));
+        for wrong in ["", "abc", "https://o45.ingest.sentry.io/678", "ftp://k@host/1", "https://k@host/", "https://k@ho st/1"] {
+            assert_eq!(Dsn::parse(wrong), None, "{wrong}");
+        }
+    }
+
+    #[test]
+    fn keeps_the_last_20_problems_and_none_without_the_sentry_key() {
+        let reports = Reports::new(Dsn::parse("https://k@sentry.example/1"));
+        let ids: Vec<ProblemId> = (0..25).map(|n| reports.keep(Kind::EngineRead, "x", &format!("detail {n}"), PathBuf::from("/l"), n).unwrap()).collect();
+        assert_eq!(reports.problem(ids[4]), None, "too old");
+        let kept = reports.problem(ids[5]).unwrap();
+        assert_eq!((kept.kind, kept.detail.as_str(), kept.log_end), (Kind::EngineRead, "detail 5", 5));
+        assert!(reports.problem(ids[24]).is_some());
+        let unkeyed = Reports::new(None);
+        assert_eq!(unkeyed.keep(Kind::EngineRead, "x", "y", PathBuf::from("/l"), 0), None);
+        assert_eq!(unkeyed.problem(1), None);
+    }
+
+    #[test]
+    fn names_each_kind_as_reports_group_them() {
+        let all = [
+            Kind::EngineStopped, Kind::EngineStart, Kind::EngineSetup, Kind::EngineRemoveOld, Kind::MissingPart, Kind::EngineRead,
+            Kind::AudioPlay, Kind::CacheRead, Kind::CacheClear, Kind::Voices, Kind::VoiceDownload, Kind::UpdateVerify, Kind::UpdateGet,
+            Kind::HelperSelection, Kind::HelperScreen, Kind::HelperPermissions, Kind::SettingsLoad, Kind::VoiceStatus,
+            Kind::LaunchAtLogin, Kind::Crash,
+        ];
+        let names: Vec<String> = all.iter().map(|kind| kind.name()).collect();
+        assert_eq!(
+            names,
+            [
+                "engine-stopped", "engine-start", "engine-setup", "engine-remove-old", "missing-part", "engine-read", "audio-play",
+                "cache-read", "cache-clear", "voices", "voice-download", "update-verify", "update-get", "helper-selection",
+                "helper-screen", "helper-permissions", "settings-load", "voice-status", "launch-at-login", "crash"
+            ]
+        );
+        assert_eq!(serde_json::from_str::<Kind>("\"engine-read\"").unwrap(), Kind::EngineRead);
+        assert!(serde_json::from_str::<Kind>("\"anything\"").is_err(), "a window can't make up a kind");
+    }
+
+    #[test]
+    fn writes_times_and_makes_event_ids_as_sentry_takes_them() {
+        assert_eq!(rfc3339(UNIX_EPOCH), "1970-01-01T00:00:00Z");
+        assert_eq!(rfc3339(UNIX_EPOCH + Duration::from_secs(951_782_400)), "2000-02-29T00:00:00Z");
+        assert_eq!(rfc3339(UNIX_EPOCH + Duration::from_secs(1_798_761_599)), "2026-12-31T23:59:59Z");
+        let (a, b) = (new_event_id(), new_event_id());
+        assert!(a.len() == 32 && a.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()), "{a}");
+        assert_ne!(a, b);
+    }
+
+    #[test]
+    fn reads_the_versions_of_this_mac() {
+        let versions = Versions::of_this_mac("0.2.0");
+        assert_eq!(versions.voisynk, "0.2.0");
+        assert!(versions.macos.split('.').all(|part| part.parse::<u32>().is_ok()), "{}", versions.macos);
+        assert_ne!(versions.model, "unknown");
+        assert_ne!(versions.chip, "unknown");
+    }
+}
```

- [ ] **Step 2: Run the tests: they fail**

Run: `cd apps/desktop/src-tauri && cargo test --lib report:: 2>&1 | grep -E "^error" | head -3`
Expected: errors such as ``cannot find struct, variant or union type `Dsn` in this scope`` and ``could not compile `voisynk-desktop` (lib test)``.

- [ ] **Step 3: The code** (everything above the tests in `report.rs`)

```diff
diff --git a/apps/desktop/src-tauri/src/report.rs b/apps/desktop/src-tauri/src/report.rs
index c19a88f..3b25d8a 100644
--- a/apps/desktop/src-tauri/src/report.rs
+++ b/apps/desktop/src-tauri/src/report.rs
@@ -1,3 +1,438 @@
+//! Report this problem: when something goes wrong that shouldn't, the person can send a report to Sentry, and sees all
+//! of it first. A reportable failure is logged as a problem (`Reports::keep`), which notes where the log ended right
+//! after it; a report is built from the log up to there, cleaned of anything the person read (`clean`), and holds the
+//! plain message, its detail, the lines, the versions and the person's note. Nothing is sent unless they click Send.
+//! A build without the Sentry key (VOISYNK_SENTRY_DSN, read when the app is built) keeps no problems and can't report.
+
+use std::collections::VecDeque;
+use std::path::PathBuf;
+use std::process::Command;
+use std::sync::Mutex;
+use std::time::{SystemTime, UNIX_EPOCH};
+
+use serde::{Deserialize, Serialize};
+use serde_json::{json, Value};
+
+/// What a reportable problem is: it groups reports in Sentry (their fingerprint) and labels them. Each reportable
+/// message is given its kind where it's written; a message without one can't be reported.
+#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
+#[serde(rename_all = "kebab-case")]
+pub enum Kind {
+    EngineStopped,
+    EngineStart,
+    EngineSetup,
+    EngineRemoveOld,
+    MissingPart,
+    EngineRead,
+    AudioPlay,
+    CacheRead,
+    CacheClear,
+    Voices,
+    VoiceDownload,
+    UpdateVerify,
+    UpdateGet,
+    HelperSelection,
+    HelperScreen,
+    HelperPermissions,
+    SettingsLoad,
+    VoiceStatus,
+    LaunchAtLogin,
+    Crash,
+}
+
+impl Kind {
+    /// Its name in reports: "engine-stopped", …
+    pub fn name(self) -> String {
+        serde_json::to_value(self).ok().and_then(|name| name.as_str().map(String::from)).unwrap_or_default()
+    }
+}
+
+/// A problem's number, which the windows hold beside its message (no number: no Report button).
+pub type ProblemId = u64;
+
+/// A reportable failure, as it was when it happened: a report clicked ten minutes later is still about it.
+#[derive(Clone, Debug, PartialEq)]
+pub struct Problem {
+    pub id: ProblemId,
+    pub kind: Kind,
+    /// What the window said, in plain words.
+    pub shown: String,
+    /// Its details, as logged.
+    pub detail: String,
+    pub at: SystemTime,
+    /// The log its lines are in, and where it ended right after the problem was logged.
+    pub log: PathBuf,
+    pub log_end: u64,
+}
+
+/// How many problems are kept: an older one's button says it's too old to report.
+const KEPT: usize = 20;
+
+/// The Sentry project reports go to: where to send them, and the public key that lets them in.
+#[derive(Clone, Debug, PartialEq)]
+pub struct Dsn {
+    /// "https", or "http" for a test's fake Sentry.
+    pub scheme: String,
+    pub key: String,
+    /// The host, with its port if the DSN has one.
+    pub host: String,
+    pub project: String,
+}
+
+impl Dsn {
+    /// "https://<key>@<host>/<project>", as Sentry shows it; None if it isn't one.
+    pub fn parse(dsn: &str) -> Option<Dsn> {
+        let (scheme, rest) = dsn.trim().split_once("://")?;
+        let (key, place) = rest.split_once('@')?;
+        let key = key.split(':').next()?; // an old DSN's ":secret" isn't needed
+        let (host, path) = place.split_once('/')?;
+        let project = path.trim_end_matches('/').rsplit('/').next()?;
+        let fine = |part: &str| !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || "-._:".contains(c));
+        if !["https", "http"].contains(&scheme) || !fine(key) || !fine(host) || !fine(project) {
+            return None;
+        }
+        Some(Dsn { scheme: scheme.into(), key: key.into(), host: host.into(), project: project.into() })
+    }
+
+    /// The Sentry key this copy of the app was built with, if any.
+    pub fn built_in() -> Option<Dsn> {
+        option_env!("VOISYNK_SENTRY_DSN").and_then(Dsn::parse)
+    }
+
+    /// Where an envelope is posted.
+    pub fn url(&self) -> String {
+        format!("{}://{}/api/{}/envelope/", self.scheme, self.host, self.project)
+    }
+
+    /// The X-Sentry-Auth header.
+    pub fn auth(&self, version: &str) -> String {
+        format!("Sentry sentry_version=7, sentry_key={}, sentry_client=voisynk/{version}", self.key)
+    }
+
+    /// What answering means the host is online: its port 443 (or the DSN's own port).
+    pub fn address(&self) -> String {
+        if self.host.contains(':') { self.host.clone() } else { format!("{}:443", self.host) }
+    }
+}
+
+/// The problems logged since launch (the last 20), and the Sentry key, without which none are kept.
+pub struct Reports {
+    pub dsn: Option<Dsn>,
+    problems: Mutex<VecDeque<Problem>>,
+    next: Mutex<ProblemId>,
+}
+
+impl Reports {
+    pub fn new(dsn: Option<Dsn>) -> Reports {
+        Reports { dsn, problems: Mutex::new(VecDeque::new()), next: Mutex::new(1) }
+    }
+
+    /// Keep a problem just logged (`log_end`: where `log` ended right after it); its id, or None in a build that
+    /// can't report.
+    pub fn keep(&self, kind: Kind, shown: &str, detail: &str, log: PathBuf, log_end: u64) -> Option<ProblemId> {
+        self.dsn.as_ref()?;
+        let id = {
+            let mut next = self.next.lock().unwrap();
+            *next += 1;
+            *next - 1
+        };
+        let problem = Problem { id, kind, shown: shown.into(), detail: detail.into(), at: SystemTime::now(), log, log_end };
+        let mut problems = self.problems.lock().unwrap();
+        problems.push_back(problem);
+        if problems.len() > KEPT {
+            problems.pop_front();
+        }
+        Some(id)
+    }
+
+    /// Problem `id`, while it's among the last 20.
+    pub fn problem(&self, id: ProblemId) -> Option<Problem> {
+        self.problems.lock().unwrap().iter().find(|problem| problem.id == id).cloned()
+    }
+}
+
+/// How many log lines before a problem a report holds, and how many bytes of lines at most.
+const LINES: usize = 80;
+const LINES_LIMIT: usize = 16 * 1024;
+
+/// What replaces read text, and what's left out of the lines when the log couldn't be read.
+const TEXT: &str = "[text]";
+const UNREADABLE: &str = "(the log couldn't be read)";
+
+/// The home folder, which a report says as "~".
+fn home() -> String {
+    std::env::var("HOME").unwrap_or_default()
+}
+
+/// A log line (or a detail, or a crash's message) as a report holds it, or None to leave it out: never anything the
+/// person read. `clean_in` with the home folder.
+pub fn clean(line: &str) -> Option<String> {
+    clean_in(line, &home())
+}
+
+/// `clean`, with `home` as the home folder:
+/// 1. everything between « and » becomes [text] (what the app and the engine read, marked where it's written), and a
+///    line that opens « but never closes it is cut at the «;
+/// 2. a reading header's quote line (three spaces, then «) is left out;
+/// 3. in what's left, anything in "…" or '…' becomes [text]: lines we didn't write (Python's errors, libraries'
+///    warnings) might hold a piece of the text. A traceback's frame lines keep their file;
+/// 4. the home folder becomes ~.
+pub fn clean_in(line: &str, home: &str) -> Option<String> {
+    if line.starts_with("   «") {
+        return None;
+    }
+    let mut kept = String::new();
+    let mut rest = line;
+    while let Some(open) = rest.find('«') {
+        kept.push_str(&unquoted(&rest[..open]));
+        match rest[open..].find('»') {
+            Some(close) => {
+                kept.push_str(TEXT);
+                rest = &rest[open + close + '»'.len_utf8()..];
+            }
+            None => {
+                rest = "";
+                break;
+            }
+        }
+    }
+    kept.push_str(&unquoted(rest));
+    Some(without_home(&kept, home))
+}
+
+/// `part` with anything in "…" or '…' as [text], unless it's a traceback's frame line (`  File "…", line 3, in x`),
+/// whose quotes hold a file. A quote opens where a word doesn't go on before it (so "couldn't" isn't one) and closes
+/// where a word doesn't go on after it.
+fn unquoted(part: &str) -> String {
+    if part.trim_start().starts_with("File \"") && part.contains("\", line ") {
+        return part.to_string();
+    }
+    let chars: Vec<char> = part.chars().collect();
+    let mut out = String::new();
+    let mut i = 0;
+    while i < chars.len() {
+        let c = chars[i];
+        let opens = (c == '"' || c == '\'') && (i == 0 || !chars[i - 1].is_alphanumeric());
+        let close = opens.then(|| (i + 1..chars.len()).find(|&j| chars[j] == c && chars.get(j + 1).is_none_or(|next| !next.is_alphanumeric()))).flatten();
+        match close {
+            Some(close) => {
+                out.push_str(TEXT);
+                i = close + 1;
+            }
+            None => {
+                out.push(c);
+                i += 1;
+            }
+        }
+    }
+    out
+}
+
+/// `text` with the home folder, and any other /Users/<name>, as ~.
+fn without_home(text: &str, home: &str) -> String {
+    let mut text = if home.len() > 1 { text.replace(home, "~") } else { text.to_string() };
+    while let Some(start) = text.find("/Users/") {
+        let name = &text[start + "/Users/".len()..];
+        let end = name.find(|c: char| c == '/' || c.is_whitespace() || "\"':,;)]".contains(c)).unwrap_or(name.len());
+        text.replace_range(start..start + "/Users/".len() + end, "~");
+    }
+    text
+}
+
+/// The lines a report holds: up to 80 cleaned lines that end where the problem was logged, the engine's last start
+/// line before them (if it isn't among them), and the device that start used. `lines` is None when the log couldn't
+/// be read.
+#[derive(Clone, Debug, PartialEq)]
+pub struct Lines {
+    pub start: Option<String>,
+    pub lines: Option<Vec<String>>,
+    pub device: Option<String>,
+}
+
+/// The lines for a problem whose log ended at `end`, from the log's bytes (`log`), at most 16 KB of them (cut from
+/// the top of the 80).
+pub fn choose_lines(log: std::io::Result<Vec<u8>>, end: u64) -> Lines {
+    let Ok(bytes) = log else { return Lines { start: None, lines: None, device: None } };
+    let end = (end as usize).min(bytes.len());
+    let text = String::from_utf8_lossy(&bytes[..end]);
+    let all: Vec<&str> = text.lines().collect();
+    let first = all.len().saturating_sub(LINES);
+    let last_start = all.iter().rposition(|line| crate::engine::engine_url(line).is_some());
+    let device = last_start.and_then(|i| device_of(all[i]));
+    let start = last_start.filter(|&i| i < first).and_then(|i| clean(all[i]));
+    let mut lines: Vec<String> = all[first..].iter().filter_map(|line| clean(line)).collect();
+    let size = |lines: &[String]| start.as_ref().map_or(0, |start| start.len() + 1) + lines.iter().map(|line| line.len() + 1).sum::<usize>();
+    while !lines.is_empty() && size(&lines) > LINES_LIMIT {
+        lines.remove(0);
+    }
+    Lines { start, lines: Some(lines), device }
+}
+
+/// The device ("mps", "cpu", "auto") in the engine's start line ("engine on http://… · device mps · cache …").
+fn device_of(line: &str) -> Option<String> {
+    let rest = &line[line.find(" · device ")? + " · device ".len()..];
+    Some(rest.split(" · ").next()?.trim().to_string())
+}
+
+/// What a report says about the app and the Mac.
+#[derive(Clone, Debug, PartialEq)]
+pub struct Versions {
+    pub voisynk: String,
+    pub macos: String,
+    pub model: String,
+    pub chip: String,
+}
+
+impl Versions {
+    /// This Mac's, from sysctl ("unknown" for anything it doesn't say).
+    pub fn of_this_mac(voisynk: &str) -> Versions {
+        let sysctl = |name: &str| {
+            Command::new("/usr/sbin/sysctl")
+                .args(["-n", name])
+                .output()
+                .ok()
+                .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_string())
+                .filter(|said| !said.is_empty())
+                .unwrap_or_else(|| "unknown".into())
+        };
+        Versions {
+            voisynk: voisynk.into(),
+            macos: sysctl("kern.osproductversion"),
+            model: sysctl("hw.model"),
+            chip: sysctl("machdep.cpu.brand_string"),
+        }
+    }
+}
+
+/// The most of a note a report takes, in characters.
+pub const NOTE_LIMIT: usize = 1000;
+
+/// A report, as the person sees it and as it's sent.
+#[derive(Clone, Debug, PartialEq)]
+pub struct Report {
+    pub kind: Kind,
+    pub at: SystemTime,
+    pub message: String,
+    pub detail: String,
+    pub lines: Lines,
+    pub versions: Versions,
+    pub note: String,
+}
+
+impl Report {
+    /// The report for `problem`, from the bytes of its log, without a note.
+    pub fn build(problem: &Problem, log: std::io::Result<Vec<u8>>, versions: &Versions) -> Report {
+        Report {
+            kind: problem.kind,
+            at: problem.at,
+            message: problem.shown.clone(),
+            detail: clean(&problem.detail).unwrap_or_default(),
+            lines: choose_lines(log, problem.log_end),
+            versions: versions.clone(),
+            note: String::new(),
+        }
+    }
+
+    /// With the person's note (its first 1,000 characters, without the spaces around it).
+    pub fn with_note(mut self, note: &str) -> Report {
+        self.note = note.trim().chars().take(NOTE_LIMIT).collect::<String>().trim_end().to_string();
+        self
+    }
+
+    /// The lines as one text: the engine's last start, then the log before the problem.
+    pub fn lines_text(&self) -> String {
+        let mut text = String::new();
+        if let Some(start) = &self.lines.start {
+            text.push_str(&format!("── The engine's last start ──\n{start}\n\n"));
+        }
+        match &self.lines.lines {
+            Some(lines) => text.push_str(&format!("── The log before it ({} lines) ──\n{}", lines.len(), lines.join("\n"))),
+            None => text.push_str(&format!("── The log before it ──\n{UNREADABLE}")),
+        }
+        text
+    }
+
+    /// The report as the window shows it, without the note: what's sent is exactly this, and the note.
+    pub fn preview(&self) -> String {
+        let v = &self.versions;
+        let detail = if self.detail.is_empty() { String::new() } else { format!("\nDetail: {}", self.detail) };
+        format!(
+            "{}{detail}\n\nVoisynk {} · macOS {} · {} ({})\n\n{}",
+            self.message,
+            v.voisynk,
+            v.macos,
+            v.model,
+            v.chip,
+            self.lines_text()
+        )
+    }
+
+    /// The whole report as text: the preview, then the note, if there is one (the window adds it as it's typed, the
+    /// same way: reportText in report.ts).
+    pub fn text(&self) -> String {
+        if self.note.is_empty() { self.preview() } else { format!("{}\n\n── Your note ──\n{}", self.preview(), self.note) }
+    }
+
+    /// The Sentry event for this report, with id `event_id`; `development`: a dev build. Nothing about the person or
+    /// the Mac beyond the versions: no user, server name, contexts or request.
+    pub fn event(&self, event_id: &str, development: bool) -> Value {
+        let v = &self.versions;
+        json!({
+            "event_id": event_id,
+            "timestamp": rfc3339(self.at),
+            "level": if self.kind == Kind::Crash { "fatal" } else { "error" },
+            "platform": "other",
+            "release": format!("voisynk@{}", v.voisynk),
+            "environment": if development { "development" } else { "production" },
+            "message": self.message,
+            "fingerprint": [self.kind.name()],
+            "tags": {
+                "kind": self.kind.name(),
+                "macos": v.macos,
+                "mac_model": v.model,
+                "chip": v.chip,
+                "device": self.lines.device.clone().unwrap_or_else(|| "unknown".into()),
+            },
+            "extra": { "detail": self.detail, "lines": self.lines_text(), "note": self.note },
+        })
+    }
+}
+
+/// The envelope that carries `event` to Sentry, sent at `sent_at`: its header, the item's header, the event.
+pub fn envelope(event: &Value, sent_at: SystemTime) -> Vec<u8> {
+    let header = json!({ "event_id": event["event_id"], "sent_at": rfc3339(sent_at) });
+    format!("{header}\n{}\n{event}\n", json!({ "type": "event" })).into_bytes()
+}
+
+/// A new event id: 32 random hex characters.
+pub fn new_event_id() -> String {
+    let mut bytes = [0u8; 16];
+    let read = std::fs::File::open("/dev/urandom").and_then(|mut random| std::io::Read::read_exact(&mut random, &mut bytes));
+    if read.is_err() {
+        // Not expected on a Mac; the time and the process still make a different id for each report.
+        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
+        bytes = (now ^ ((std::process::id() as u128) << 64)).to_le_bytes();
+    }
+    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
+}
+
+/// `time` as RFC 3339 in UTC, to the second: "2026-11-14T18:43:36Z".
+pub fn rfc3339(time: SystemTime) -> String {
+    let secs = time.duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs());
+    let (days, rest) = (secs / 86_400, secs % 86_400);
+    // Days since 1970-01-01 to a date (Howard Hinnant's civil_from_days).
+    let z = days as i64 + 719_468;
+    let era = z.div_euclid(146_097);
+    let doe = z.rem_euclid(146_097);
+    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
+    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
+    let mp = (5 * doy + 2) / 153;
+    let day = doy - (153 * mp + 2) / 5 + 1;
+    let month = if mp < 10 { mp + 3 } else { mp - 9 };
+    let year = yoe + era * 400 + if month <= 2 { 1 } else { 0 };
+    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z", rest / 3600, rest % 3600 / 60, rest % 60)
+}
+
 #[cfg(test)]
 mod tests {
     use super::*;
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result"`
Expected: `ok. 148 passed`. Then `cargo clippy --all-targets 2>&1 | grep -c "^warning"` prints 0, and so does `cargo build 2>&1 | grep -c "^warning"`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/report.rs apps/desktop/src-tauri/src/lib.rs
git commit -m "feat(desktop): a report built from the log, cleaned of anything read, with the versions; the Sentry event and envelope"
```

---

### Task 4: The waiting list and the sender

**Files:** Modify `apps/desktop/src-tauri/src/report.rs`, `Cargo.toml` (and `Cargo.lock`, which cargo writes).

- [ ] **Step 1: The tests** (with a fake Sentry, a `TcpListener` in the test: stored whole, oldest first; 200 deletes, and the request is the envelope with the auth header; no connection, 503 and 429 keep, with Retry-After, and every try carries the same event id; 400 deletes and logs the reason cut to 200 bytes; what each answer means; 30 days, the cap of 10, a `.part` never sent; the sender thread at launch and when woken)

```diff
diff --git a/apps/desktop/src-tauri/src/report.rs b/apps/desktop/src-tauri/src/report.rs
index 3b25d8a..c998704 100644
--- a/apps/desktop/src-tauri/src/report.rs
+++ b/apps/desktop/src-tauri/src/report.rs
@@ -436,7 +436,6 @@ pub fn rfc3339(time: SystemTime) -> String {
 #[cfg(test)]
 mod tests {
     use super::*;
-    use std::time::Duration;
 
     const HOME: &str = "/Users/sam";
 
@@ -685,4 +684,176 @@ mod tests {
         assert_ne!(versions.model, "unknown");
         assert_ne!(versions.chip, "unknown");
     }
+
+    // MARK: the waiting list and the sender
+
+    /// A fake Sentry on 127.0.0.1: it answers each request with the next of `answers` (a status and its body; a 429
+    /// says Retry-After: 120), the last one again once they run out, and keeps each request as (head, body).
+    struct FakeSentry {
+        dsn: Dsn,
+        requests: std::sync::Arc<Mutex<Vec<(String, String)>>>,
+    }
+
+    fn fake_sentry(answers: Vec<(u16, String)>) -> FakeSentry {
+        use std::io::{BufRead, BufReader, Read, Write};
+        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
+        let port = listener.local_addr().unwrap().port();
+        let requests = std::sync::Arc::new(Mutex::new(Vec::new()));
+        let kept = requests.clone();
+        thread::spawn(move || {
+            for (n, stream) in listener.incoming().enumerate() {
+                let Ok(mut stream) = stream else { return };
+                let mut reader = BufReader::new(stream.try_clone().unwrap());
+                let mut head = String::new();
+                loop {
+                    let mut line = String::new();
+                    if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
+                        break;
+                    }
+                    head.push_str(&line);
+                }
+                let length = head.lines().find_map(|line| line.to_lowercase().strip_prefix("content-length:").map(|n| n.trim().parse::<usize>().unwrap())).unwrap_or(0);
+                let mut body = vec![0; length];
+                reader.read_exact(&mut body).unwrap();
+                kept.lock().unwrap().push((head, String::from_utf8(body).unwrap()));
+                let (status, said) = answers[n.min(answers.len() - 1)].clone();
+                let wait = if status == 429 { "Retry-After: 120\r\n" } else { "" };
+                let _ = write!(stream, "HTTP/1.1 {status} X\r\nContent-Length: {}\r\n{wait}Connection: close\r\n\r\n{said}", said.len());
+            }
+        });
+        FakeSentry { dsn: Dsn::parse(&format!("http://k@127.0.0.1:{port}/1")).unwrap(), requests }
+    }
+
+    fn outbox(name: &str) -> Outbox {
+        let dir = std::env::temp_dir().join(format!("voisynk-reports-{name}-{}", std::process::id()));
+        let _ = fs::remove_dir_all(&dir);
+        Outbox::new(dir)
+    }
+
+    /// Store an event with a new id, written `age` ago; its id.
+    fn stored(outbox: &Outbox, age: Duration) -> String {
+        let id = new_event_id();
+        outbox.store(&json!({ "event_id": id, "message": "x" })).unwrap();
+        let file = fs::File::options().write(true).open(outbox.dir.join(format!("{id}.json"))).unwrap();
+        file.set_modified(SystemTime::now() - age).unwrap();
+        id
+    }
+
+    fn ids(outbox: &Outbox) -> Vec<String> {
+        outbox.waiting().iter().map(|path| path.file_stem().unwrap().to_string_lossy().into_owned()).collect()
+    }
+
+    #[test]
+    fn stores_each_report_whole_and_lists_the_oldest_first() {
+        let outbox = outbox("store");
+        let newer = stored(&outbox, Duration::from_secs(10));
+        let older = stored(&outbox, Duration::from_secs(20));
+        assert_eq!(ids(&outbox), [older.clone(), newer]);
+        let event: Value = serde_json::from_slice(&fs::read(outbox.dir.join(format!("{older}.json"))).unwrap()).unwrap();
+        assert_eq!(event, json!({ "event_id": older, "message": "x" }), "the event exactly as it will be sent");
+        assert_eq!(fs::read_dir(&outbox.dir).unwrap().count(), 2, "no .part left behind");
+        assert!(outbox.store(&json!({ "message": "no id" })).is_err());
+        fs::remove_dir_all(&outbox.dir).unwrap();
+    }
+
+    #[test]
+    fn sends_the_waiting_reports_and_deletes_what_sentry_took() {
+        let sentry = fake_sentry(vec![(200, "{}".into())]);
+        let outbox = outbox("delivered");
+        let id = stored(&outbox, Duration::from_secs(5));
+        assert_eq!(send_waiting(&outbox, &sentry.dsn, "0.2.0", &|_| panic!("nothing to log")), None);
+        assert!(outbox.waiting().is_empty());
+        let requests = sentry.requests.lock().unwrap();
+        let (head, body) = &requests[0];
+        assert!(head.starts_with("POST /api/1/envelope/ HTTP/1.1\r\n"), "{head}");
+        assert!(head.to_lowercase().contains("x-sentry-auth: sentry sentry_version=7, sentry_key=k, sentry_client=voisynk/0.2.0\r\n"), "{head}");
+        assert!(head.to_lowercase().contains("content-type: application/x-sentry-envelope\r\n"), "{head}");
+        let lines: Vec<&str> = body.lines().collect();
+        assert_eq!(serde_json::from_str::<Value>(lines[0]).unwrap()["event_id"], id.as_str());
+        assert_eq!(serde_json::from_str::<Value>(lines[2]).unwrap(), json!({ "event_id": id, "message": "x" }));
+        fs::remove_dir_all(&outbox.dir).unwrap();
+    }
+
+    #[test]
+    fn keeps_a_report_sentry_could_not_take_yet_with_the_same_event_id() {
+        let outbox = outbox("later");
+        let id = stored(&outbox, Duration::from_secs(5));
+        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap(); // closed again at once
+        let offline = Dsn::parse(&format!("http://k@{closed}/1")).unwrap();
+        assert_eq!(send_waiting(&outbox, &offline, "0.2.0", &|_| panic!("nothing to log")), None);
+        assert_eq!(ids(&outbox), std::slice::from_ref(&id), "no connection: kept");
+        let sentry = fake_sentry(vec![(503, "down".into()), (429, "slow down".into()), (200, "{}".into())]);
+        assert_eq!(send_waiting(&outbox, &sentry.dsn, "0.2.0", &|_| panic!("nothing to log")), None);
+        assert_eq!(ids(&outbox), std::slice::from_ref(&id), "503: kept");
+        assert_eq!(send_waiting(&outbox, &sentry.dsn, "0.2.0", &|_| panic!("nothing to log")), Some(Duration::from_secs(120)));
+        assert_eq!(ids(&outbox), std::slice::from_ref(&id), "429: kept, and Sentry's wait is kept");
+        assert_eq!(send_waiting(&outbox, &sentry.dsn, "0.2.0", &|_| panic!("nothing to log")), None);
+        assert!(outbox.waiting().is_empty());
+        // Every try carried the same event, so Sentry counts it once even if an answer was lost.
+        let sent: Vec<Value> = sentry.requests.lock().unwrap().iter().map(|(_, body)| serde_json::from_str(body.lines().nth(2).unwrap()).unwrap()).collect();
+        assert_eq!(sent.len(), 3);
+        assert!(sent.iter().all(|event| event["event_id"] == id.as_str()));
+        fs::remove_dir_all(&outbox.dir).unwrap();
+    }
+
+    #[test]
+    fn deletes_a_report_sentry_refuses_and_logs_why() {
+        let reason = format!("{{\"detail\":\"bad envelope\"}}{}", "é".repeat(200));
+        let sentry = fake_sentry(vec![(400, reason.clone())]);
+        let outbox = outbox("refused");
+        stored(&outbox, Duration::from_secs(5));
+        let logged = Mutex::new(Vec::new());
+        send_waiting(&outbox, &sentry.dsn, "0.2.0", &|line| logged.lock().unwrap().push(line.to_string()));
+        assert!(outbox.waiting().is_empty());
+        let logged = logged.into_inner().unwrap();
+        let kept = &reason[..199]; // 200 bytes would cut an "é" in half
+        assert_eq!(logged, [format!("Sentry refused a report (400: {kept})")]);
+        fs::remove_dir_all(&outbox.dir).unwrap();
+    }
+
+    #[test]
+    fn says_what_each_answer_means() {
+        assert_eq!(outcome(200, None, b""), Sent::Delivered);
+        assert_eq!(outcome(429, Some(" 30 "), b""), Sent::Later { after: Some(Duration::from_secs(30)) });
+        assert_eq!(outcome(429, Some("Wed, 21 Oct 2026 07:28:00 GMT"), b""), Sent::Later { after: Some(Duration::from_secs(60)) });
+        assert_eq!(outcome(502, None, b"bad gateway"), Sent::Later { after: None });
+        assert_eq!(outcome(413, None, b" too big \n"), Sent::Refused("413: too big".into()));
+    }
+
+    #[test]
+    fn drops_reports_older_than_30_days_and_beyond_10_and_never_sends_a_part() {
+        let outbox = outbox("tidy");
+        let expired = stored(&outbox, Duration::from_secs(31 * 24 * 60 * 60));
+        let mut ages: Vec<String> = (1..=11).map(|n| stored(&outbox, Duration::from_secs(1000 - n))).collect(); // oldest first
+        fs::write(outbox.dir.join("0123456789abcdef0123456789abcdef.json.part"), b"{\"event_id\":\"half").unwrap();
+        outbox.tidy(SystemTime::now());
+        ages.remove(0);
+        assert_eq!(ids(&outbox), ages, "the expired one and the oldest beyond 10 are gone");
+        assert!(!ids(&outbox).contains(&expired));
+        let sentry = fake_sentry(vec![(200, "{}".into())]);
+        send_waiting(&outbox, &sentry.dsn, "0.2.0", &|_| {});
+        assert_eq!(sentry.requests.lock().unwrap().len(), 10, "the .part isn't sent");
+        assert!(outbox.dir.join("0123456789abcdef0123456789abcdef.json.part").exists(), "a .part being written is left alone");
+        fs::remove_dir_all(&outbox.dir).unwrap();
+    }
+
+    #[test]
+    fn the_sender_sends_at_launch_and_when_a_report_is_stored() {
+        let sentry = fake_sentry(vec![(200, "{}".into())]);
+        let outbox = outbox("sender");
+        stored(&outbox, Duration::from_secs(5));
+        let sender = start_sender(outbox.clone(), sentry.dsn.clone(), "0.2.0".into(), |_| {});
+        let sent = |count: usize| {
+            let deadline = Instant::now() + Duration::from_secs(5);
+            while Instant::now() < deadline && (sentry.requests.lock().unwrap().len() < count || !outbox.waiting().is_empty()) {
+                thread::sleep(Duration::from_millis(20));
+            }
+            sentry.requests.lock().unwrap().len() == count && outbox.waiting().is_empty()
+        };
+        assert!(sent(1), "at launch");
+        stored(&outbox, Duration::ZERO);
+        sender.wake();
+        assert!(sent(2), "once stored");
+        fs::remove_dir_all(&outbox.dir).unwrap();
+    }
 }
```

- [ ] **Step 2: Run the tests: they fail**

Run: `cd apps/desktop/src-tauri && cargo test --lib report:: 2>&1 | grep -E "^error" | head -3`
Expected: errors such as ``cannot find function `send_waiting` in this scope``.

- [ ] **Step 3: The code**

```diff
diff --git a/apps/desktop/src-tauri/Cargo.toml b/apps/desktop/src-tauri/Cargo.toml
index 58dc31f..2a31fdf 100644
--- a/apps/desktop/src-tauri/Cargo.toml
+++ b/apps/desktop/src-tauri/Cargo.toml
@@ -25,6 +25,10 @@ sha2 = "0.10"
 # Reading an update's archive (Voisynk.app.tar.gz) before it's installed, to prepare its speech engine.
 flate2 = "1"
 tar = "0.4"
+# Sending a report to Sentry (report.rs): the HTTP client the updater already builds, with the features it already
+# has, so nothing new is compiled. rustls only to install its ring provider before the first client, as the updater does.
+reqwest = { version = "0.13", default-features = false, features = ["rustls-no-provider"] }
+rustls = { version = "0.23", default-features = false, features = ["ring"] }
 
 [target.'cfg(target_os = "macos")'.dependencies]
 dispatch2 = "0.3"
diff --git a/apps/desktop/src-tauri/src/report.rs b/apps/desktop/src-tauri/src/report.rs
index c998704..c3e5622 100644
--- a/apps/desktop/src-tauri/src/report.rs
+++ b/apps/desktop/src-tauri/src/report.rs
@@ -5,10 +5,13 @@
 //! A build without the Sentry key (VOISYNK_SENTRY_DSN, read when the app is built) keeps no problems and can't report.
 
 use std::collections::VecDeque;
-use std::path::PathBuf;
+use std::fs;
+use std::io;
+use std::path::{Path, PathBuf};
 use std::process::Command;
-use std::sync::Mutex;
-use std::time::{SystemTime, UNIX_EPOCH};
+use std::sync::{mpsc, Mutex};
+use std::thread;
+use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
 
 use serde::{Deserialize, Serialize};
 use serde_json::{json, Value};
@@ -433,6 +436,191 @@ pub fn rfc3339(time: SystemTime) -> String {
     format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z", rest / 3600, rest % 3600 / 60, rest % 60)
 }
 
+// MARK: - the waiting list and the sender
+
+/// How long a report waits to be sent at most (Sentry doesn't take events much older), how many wait at most, and how
+/// long a try may take.
+const EXPIRY: Duration = Duration::from_secs(30 * 24 * 60 * 60);
+const WAITING_LIMIT: usize = 10;
+const SEND_TIMEOUT: Duration = Duration::from_secs(15);
+/// How often the sender looks whether Sentry's host answers while reports wait, and for how long each time.
+const RETRY_EVERY: Duration = Duration::from_secs(30);
+const ONLINE_TIMEOUT: Duration = Duration::from_secs(3);
+/// How long a 429 without a readable Retry-After keeps the sender waiting.
+const RETRY_AFTER_DEFAULT: Duration = Duration::from_secs(60);
+/// How much of Sentry's reason for refusing a report goes to the log.
+const REASON_LIMIT: usize = 200;
+
+/// The reports waiting to be sent: one file per report, `<event id>.json` in `<app data>/reports`, holding the Sentry
+/// event exactly as it will be sent. Clicking Send stores it here; the sender sends it when it can.
+#[derive(Clone, Debug)]
+pub struct Outbox {
+    pub dir: PathBuf,
+}
+
+impl Outbox {
+    pub fn new(dir: PathBuf) -> Outbox {
+        Outbox { dir }
+    }
+
+    /// Store `event`: written to a .part file, then renamed, so a half-written report is never sent.
+    pub fn store(&self, event: &Value) -> io::Result<()> {
+        let id = event["event_id"].as_str().filter(|id| id.chars().all(|c| c.is_ascii_hexdigit()) && !id.is_empty());
+        let id = id.ok_or_else(|| io::Error::other("the event has no id"))?;
+        fs::create_dir_all(&self.dir)?;
+        let part = self.dir.join(format!("{id}.json.part"));
+        fs::write(&part, serde_json::to_vec(event)?)?;
+        fs::rename(&part, self.dir.join(format!("{id}.json")))
+    }
+
+    /// The reports waiting, oldest first.
+    pub fn waiting(&self) -> Vec<PathBuf> {
+        let Ok(entries) = fs::read_dir(&self.dir) else { return vec![] };
+        let mut found: Vec<(SystemTime, PathBuf)> = entries
+            .filter_map(Result::ok)
+            .map(|entry| entry.path())
+            .filter(|path| path.extension().is_some_and(|extension| extension == "json"))
+            .map(|path| (modified(&path), path))
+            .collect();
+        found.sort();
+        found.into_iter().map(|(_, path)| path).collect()
+    }
+
+    /// Delete the reports that waited 30 days, the oldest beyond 10, and .part files left by a quit mid-write.
+    pub fn tidy(&self, now: SystemTime) {
+        let old = |path: &Path, age: Duration| now.duration_since(modified(path)).is_ok_and(|waited| waited > age);
+        if let Ok(entries) = fs::read_dir(&self.dir) {
+            for path in entries.filter_map(Result::ok).map(|entry| entry.path()) {
+                if path.extension().is_some_and(|extension| extension == "part") && old(&path, Duration::from_secs(3600)) {
+                    let _ = fs::remove_file(path);
+                }
+            }
+        }
+        let waiting: Vec<PathBuf> = self.waiting().into_iter().filter(|path| !old(path, EXPIRY) || fs::remove_file(path).is_err()).collect();
+        for path in waiting.iter().take(waiting.len().saturating_sub(WAITING_LIMIT)) {
+            let _ = fs::remove_file(path);
+        }
+    }
+}
+
+/// When the file at `path` was last written (the epoch if that can't be read).
+fn modified(path: &Path) -> SystemTime {
+    fs::metadata(path).and_then(|meta| meta.modified()).unwrap_or(UNIX_EPOCH)
+}
+
+/// What came of trying to send a report.
+#[derive(Debug, PartialEq)]
+pub enum Sent {
+    /// Sentry has it: it's deleted.
+    Delivered,
+    /// No connection, a timeout, 429 or 5xx: kept for the next try, not before `after` if Sentry asked.
+    Later { after: Option<Duration> },
+    /// Any other answer: Sentry won't take it, so it's deleted; the status and reason go to the log.
+    Refused(String),
+}
+
+/// What Sentry's answer (`status`, its Retry-After and its body) means for the report.
+pub fn outcome(status: u16, retry_after: Option<&str>, body: &[u8]) -> Sent {
+    match status {
+        200..=299 => Sent::Delivered,
+        429 => Sent::Later { after: Some(retry_after.and_then(|after| after.trim().parse().ok()).map_or(RETRY_AFTER_DEFAULT, Duration::from_secs)) },
+        500..=599 => Sent::Later { after: None },
+        _ => {
+            let reason = String::from_utf8_lossy(body);
+            let reason = reason.trim();
+            let mut end = reason.len().min(REASON_LIMIT);
+            while !reason.is_char_boundary(end) {
+                end -= 1;
+            }
+            Sent::Refused(format!("{status}: {}", &reason[..end]))
+        }
+    }
+}
+
+/// Post `event` to Sentry (`dsn`), as this `version` of the app: one try of at most 15 s.
+pub fn send(dsn: &Dsn, version: &str, event: &Value) -> Sent {
+    // Installed once for the whole app, as the updater does before its first request.
+    if rustls::crypto::CryptoProvider::get_default().is_none() {
+        let _ = rustls::crypto::ring::default_provider().install_default();
+    }
+    let body = envelope(event, SystemTime::now());
+    let request = async {
+        let client = reqwest::Client::builder().timeout(SEND_TIMEOUT).user_agent(format!("voisynk/{version}")).build()?;
+        let response = client
+            .post(dsn.url())
+            .header("X-Sentry-Auth", dsn.auth(version))
+            .header("Content-Type", "application/x-sentry-envelope")
+            .body(body)
+            .send()
+            .await?;
+        let status = response.status().as_u16();
+        let retry_after = response.headers().get("retry-after").and_then(|value| value.to_str().ok()).map(String::from);
+        let body = response.bytes().await.unwrap_or_default();
+        Ok::<_, reqwest::Error>(outcome(status, retry_after.as_deref(), &body))
+    };
+    tauri::async_runtime::block_on(request).unwrap_or(Sent::Later { after: None })
+}
+
+/// Try every waiting report, oldest first, until one has to wait (Sentry is out of reach, or asks to wait). Refusals
+/// go to `log`. Returns how long Sentry asked to wait, if it did.
+pub fn send_waiting(outbox: &Outbox, dsn: &Dsn, version: &str, log: &dyn Fn(&str)) -> Option<Duration> {
+    outbox.tidy(SystemTime::now());
+    for path in outbox.waiting() {
+        let Some(event) = fs::read(&path).ok().and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok()) else {
+            let _ = fs::remove_file(&path); // unreadable: it could never be sent
+            continue;
+        };
+        match send(dsn, version, &event) {
+            Sent::Delivered => {
+                let _ = fs::remove_file(&path);
+            }
+            Sent::Refused(reason) => {
+                let _ = fs::remove_file(&path);
+                log(&format!("Sentry refused a report ({reason})"));
+            }
+            Sent::Later { after } => return after,
+        }
+    }
+    None
+}
+
+/// Wakes the sender when a report is stored.
+#[derive(Clone)]
+pub struct Sender(mpsc::Sender<()>);
+
+impl Sender {
+    pub fn wake(&self) {
+        let _ = self.0.send(());
+    }
+}
+
+/// Start the sender: one thread that sends the waiting reports at launch, when one is stored (`Sender::wake`), and
+/// every 30 s while any wait once Sentry's host answers. Quitting doesn't wait for it: what's left goes at the next
+/// launch.
+pub fn start_sender(outbox: Outbox, dsn: Dsn, version: String, log: impl Fn(&str) + Send + 'static) -> Sender {
+    let (wake, woken) = mpsc::channel();
+    thread::spawn(move || {
+        // Not before: when Sentry asked to wait (a 429's Retry-After).
+        let mut not_before = Instant::now();
+        let mut due = true; // at launch
+        loop {
+            if due && Instant::now() >= not_before {
+                if let Some(after) = send_waiting(&outbox, &dsn, &version, &log) {
+                    not_before = Instant::now() + after;
+                }
+            }
+            // While reports wait, look every 30 s whether Sentry's host answers; else sleep until one is stored.
+            let woke = if outbox.waiting().is_empty() { woken.recv().map_err(|_| mpsc::RecvTimeoutError::Disconnected) } else { woken.recv_timeout(RETRY_EVERY) };
+            due = match woke {
+                Ok(()) => true,
+                Err(mpsc::RecvTimeoutError::Timeout) => crate::engine::reachable(&dsn.address(), ONLINE_TIMEOUT),
+                Err(mpsc::RecvTimeoutError::Disconnected) => return,
+            };
+        }
+    });
+    Sender(wake)
+}
+
 #[cfg(test)]
 mod tests {
     use super::*;
```

Check that nothing new is built (the features the updater already has): before and after the change, `cargo tree -e features --prefix none | sed 's/ (\*)//' | sort -u` gives the same list.

- [ ] **Step 4: Run the tests: all pass**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result"`
Expected: `ok. 155 passed`; clippy and the build without warnings. `git diff --stat Cargo.lock` shows 2 lines added (`reqwest` and `rustls` in voisynk-desktop's dependencies).

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/report.rs apps/desktop/src-tauri/Cargo.toml apps/desktop/src-tauri/Cargo.lock
git commit -m "feat(desktop): reports wait on the Mac, one file each, and a sender posts them to Sentry when it can"
```

---

### Task 5: Failures that shouldn't happen are logged as problems

**Files:** Modify `apps/desktop/src-tauri/src/engine.rs`, `updates.rs`, `lib.rs`, `report.rs`, `build.rs`, `capabilities/{panel,reader,settings,welcome}.json`; `apps/desktop/src/tauri.ts`, `reading/plain.ts`, `reading/plain.test.ts`, `reading/useReading.ts`, `settings/CacheRow.tsx`, `settings/SettingsWindow.tsx`, `welcome/Welcome.tsx`.

Every message in the spec's "Offer Report" column now goes through `Engine::problem` (the engine's: engine-stopped, engine-start, engine-setup, engine-remove-old, missing-part, voice-download), `note_problem` (helper-selection, helper-screen, helper-permissions and a missing helper, update-verify, update-get, launch-at-login) or the windows' `logProblem` (engine-read, audio-play, voices, cache-read, cache-clear, settings-load, voice-status), and what carries it carries the id: `EngineStatus::InstallFailed`/`Failed { problem }`, `UpdateState::Failed { problem }`, the helper's failure (`HelperFailure`, flattened, so the windows see `{ kind, error, problem }`) and a refused setting (`Refusal { error, problem }`). The "don't" column stays on `log_detail`/`logDetail`, or has no kind (`failure_kind`, `updates::failure`). The windows only log here; Task 6 shows the buttons.

- [ ] **Step 1: The tests** (the statuses' JSON with `problem`; `after_setup` carries it; where the log ends after a line; which update failures can be reported; the ledger keeps the problem; which setup failures can be reported; storing the report that was shown, with the note, and "too old" and an unwritable folder; the helper's failure and the refusal as JSON; `log_problem` allowed for the panel, the reader, Settings and Welcome; plain.ts logs each failure with its kind)

```diff
diff --git a/apps/desktop/src-tauri/src/engine.rs b/apps/desktop/src-tauri/src/engine.rs
index ac518b9..5dd4fcc 100644
--- a/apps/desktop/src-tauri/src/engine.rs
+++ b/apps/desktop/src-tauri/src/engine.rs
@@ -914,7 +914,7 @@ mod tests {
         assert_eq!(menu_label(&installing(Step::Files, 90, false)), "Setting up the voice… 45%");
         assert_eq!(menu_label(&installing(Step::Files, 90, true)), "Updating the voice… 45%");
         assert_eq!(menu_label(&EngineStatus::Installing { step: Step::Files, done: 0, total: 0, update: false }), "Setting up the voice…");
-        assert_eq!(menu_label(&EngineStatus::InstallFailed { error: "x".into() }), "Setup failed (see Settings)");
+        assert_eq!(menu_label(&EngineStatus::InstallFailed { error: "x".into(), problem: None }), "Setup failed (see Settings)");
         assert_eq!(menu_label(&EngineStatus::WaitingForInternet { update: true }), "Waiting for the internet…");
         assert_eq!(menu_label(&EngineStatus::Ready { url: "u".into() }), "Engine: ready");
     }
@@ -941,6 +941,16 @@ mod tests {
         fs::remove_dir_all(&dir).unwrap();
     }
 
+    #[test]
+    fn says_where_the_log_ends_right_after_a_line() {
+        let path = std::env::temp_dir().join(format!("voisynk-log-end-{}", std::process::id()));
+        fs::write(&path, "earlier\n").unwrap();
+        let mut file = OpenOptions::new().append(true).open(&path).unwrap();
+        assert_eq!(append_line(&mut file, "── Setup failed: x ──").unwrap(), 8 + "── Setup failed: x ──\n".len() as u64);
+        assert_eq!(fs::read_to_string(&path).unwrap(), "earlier\n── Setup failed: x ──\n");
+        fs::remove_file(path).unwrap();
+    }
+
     #[test]
     fn finds_the_engine_address_in_its_start_up_line() {
         let line = "18:40:52  engine on http://127.0.0.1:61234 · device auto · cache /Users/x/Library/Caches/voisynk/speech";
@@ -972,8 +982,10 @@ mod tests {
         let json = serde_json::json!({ "state": "installing", "step": "files", "done": 5, "total": 9, "update": true });
         assert_eq!(serde_json::to_value(&installing).unwrap(), json);
         assert_eq!(serde_json::from_value::<EngineStatus>(json).unwrap(), installing);
-        let failed = serde_json::to_value(EngineStatus::InstallFailed { error: "e".into() }).unwrap();
-        assert_eq!(failed, serde_json::json!({ "state": "installFailed", "error": "e" }));
+        let failed = serde_json::to_value(EngineStatus::InstallFailed { error: "e".into(), problem: Some(7) }).unwrap();
+        assert_eq!(failed, serde_json::json!({ "state": "installFailed", "error": "e", "problem": 7 }));
+        let failed = serde_json::to_value(EngineStatus::Failed { error: "e".into(), problem: None }).unwrap();
+        assert_eq!(failed, serde_json::json!({ "state": "failed", "error": "e", "problem": null }), "no Report button");
         let waiting = serde_json::to_value(EngineStatus::WaitingForInternet { update: false }).unwrap();
         assert_eq!(waiting, serde_json::json!({ "state": "waitingForInternet", "update": false }));
     }
@@ -982,15 +994,16 @@ mod tests {
     fn waits_for_the_internet_only_when_setup_could_not_reach_it() {
         let lines = |lines: &[&str]| lines.iter().map(|line| line.to_string()).collect::<VecDeque<_>>();
         let waiting = Some(EngineStatus::WaitingForInternet { update: true });
-        let after = |stop, said: &VecDeque<String>, update| after_setup(setup_failure(stop, said), update);
+        let after = |stop, said: &VecDeque<String>, update| after_setup(setup_failure(stop, said), update, Some(3));
         let voice_offline = || Stop::Offline(Failure::new(download::VOICE_OFFLINE, "Couldn't reach huggingface.co for config.json"));
         assert_eq!(after(voice_offline(), &lines(&[]), true), waiting);
         let no_dns = lines(&["  Caused by: dns error", "  Caused by: failed to lookup address information"]);
         assert_eq!(after(setup::packages_failed(), &no_dns, true), waiting);
         let broken = lines(&["error: Failed to build `x`"]);
-        assert_eq!(after(setup::packages_failed(), &broken, true), Some(EngineStatus::InstallFailed { error: "Couldn't set up the speech engine. Try again.".into() }));
+        let failed = Some(EngineStatus::InstallFailed { error: "Couldn't set up the speech engine. Try again.".into(), problem: Some(3) });
+        assert_eq!(after(setup::packages_failed(), &broken, true), failed, "with the problem it was logged as");
         let full = Stop::Failed(Failure::new(download::DISK_FULL, "Couldn't save x (curl exit 23: Failure writing output to destination)"));
-        assert_eq!(after(full, &no_dns, false), Some(EngineStatus::InstallFailed { error: "Your Mac's disk is full. Free some space, then try again.".into() }));
+        assert_eq!(after(full, &no_dns, false), Some(EngineStatus::InstallFailed { error: "Your Mac's disk is full. Free some space, then try again.".into(), problem: Some(3) }));
         assert_eq!(after(Stop::Cancelled, &no_dns, true), None);
     }
 
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index 4eaae74..005d788 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -1170,7 +1170,7 @@ mod tests {
 
     #[test]
     fn each_window_may_call_only_the_commands_it_uses() {
-        let reading = ["engine_status", "get_settings", "log_note", "repair_engine", "restart_engine", "show_log", "update_settings"];
+        let reading = ["engine_status", "get_settings", "log_note", "log_problem", "repair_engine", "restart_engine", "show_log", "update_settings"];
         let with = |extra: &[&str]| {
             let mut all: Vec<String> = reading.iter().chain(extra).map(|c| c.to_string()).collect();
             all.sort();
@@ -1192,6 +1192,7 @@ mod tests {
                 "get_settings",
                 "install_update",
                 "log_note",
+                "log_problem",
                 "open_permission_settings",
                 "permissions",
                 "repair_engine",
@@ -1203,7 +1204,7 @@ mod tests {
         );
         assert_eq!(
             allowed(welcome),
-            ["engine_status", "get_settings", "log_note", "open_permission_settings", "permissions", "repair_engine", "restart_engine", "show_log"]
+            ["engine_status", "get_settings", "log_note", "log_problem", "open_permission_settings", "permissions", "repair_engine", "restart_engine", "show_log"]
         );
 
         assert_eq!(window_permissions(panel), ["core:window:allow-hide", "core:window:allow-start-dragging"]);
@@ -1224,7 +1225,7 @@ mod tests {
                 commands.push(name);
             }
         }
-        assert_eq!(commands.len(), 18, "found: {commands:?}");
+        assert_eq!(commands.len(), 21, "found: {commands:?}");
         let build = include_str!("../build.rs");
         for name in commands {
             assert!(build.contains(&format!("\"{name}\",")), "{name} is not declared in build.rs");
@@ -1261,6 +1262,18 @@ mod tests {
         }
     }
 
+    #[test]
+    fn a_failure_reaches_the_windows_with_the_problem_it_was_logged_as() {
+        let failed = HelperFailure { error: HelperError::Failed { error: helper::SELECTION_FAILED.into() }, problem: Some(4) };
+        let json = serde_json::json!({ "kind": "failed", "error": "Couldn't get the selected text. Try again.", "problem": 4 });
+        assert_eq!(serde_json::to_value(failed).unwrap(), json);
+        let missing = HelperFailure { error: HelperError::Permission { code: "accessibility".into(), error: "Needs Accessibility.".into() }, problem: None };
+        let json = serde_json::json!({ "kind": "permission", "code": "accessibility", "error": "Needs Accessibility.", "problem": null });
+        assert_eq!(serde_json::to_value(missing).unwrap(), json);
+        let refused = Refusal { error: "Couldn't change launch at login. Try again.".into(), problem: Some(2) };
+        assert_eq!(serde_json::to_value(refused).unwrap(), serde_json::json!({ "error": "Couldn't change launch at login. Try again.", "problem": 2 }));
+    }
+
     #[test]
     fn opens_only_text_and_markdown_files() {
         for path in ["/Users/x/notes.txt", "README.md", "/a/b/Guide.Markdown", "SHOUT.TXT", "x.MD"] {
diff --git a/apps/desktop/src-tauri/src/report.rs b/apps/desktop/src-tauri/src/report.rs
index c3e5622..dc97ed6 100644
--- a/apps/desktop/src-tauri/src/report.rs
+++ b/apps/desktop/src-tauri/src/report.rs
@@ -854,6 +854,45 @@ mod tests {
         assert!(serde_json::from_str::<Kind>("\"anything\"").is_err(), "a window can't make up a kind");
     }
 
+    #[test]
+    fn only_the_setup_failures_that_should_not_happen_can_be_reported() {
+        use crate::{download, setup};
+        assert_eq!(failure_kind(setup::SETUP_FAILED), Some(Kind::EngineSetup));
+        assert_eq!(failure_kind(setup::MISSING), Some(Kind::MissingPart));
+        assert_eq!(failure_kind(download::VOICE_FAILED), Some(Kind::VoiceDownload));
+        for known in [download::DISK_FULL, download::VOICE_OFFLINE, setup::ENGINE_OFFLINE, "Voisynk's voice isn't available on this Mac yet."] {
+            assert_eq!(failure_kind(known), None, "{known}");
+        }
+    }
+
+    #[test]
+    fn stores_the_report_the_person_saw_with_their_note() {
+        let dir = std::env::temp_dir().join(format!("voisynk-store-{}", std::process::id()));
+        let _ = fs::remove_dir_all(&dir);
+        fs::create_dir_all(&dir).unwrap();
+        let log = dir.join("engine.log");
+        fs::write(&log, "18:43:36  made 3 characters in 0.1s · «Hi.»\n── The speech engine stopped again ──\nlater\n").unwrap();
+        let reports = Reports::new(Dsn::parse("https://k@sentry.example/1"));
+        let end = fs::metadata(&log).unwrap().len() - "later\n".len() as u64;
+        let id = reports.keep(Kind::EngineStopped, "The speech engine stopped unexpectedly.", "The speech engine stopped again", log.clone(), end).unwrap();
+        let preview = reports.report(id, &versions()).unwrap();
+        assert_eq!(preview.lines.lines.as_deref().unwrap(), ["18:43:36  made 3 characters in 0.1s · [text]", "── The speech engine stopped again ──"]);
+        let outbox = Outbox::new(dir.join("reports"));
+        let event_id = reports.store(id, "After a voice change.", &versions(), &outbox, false).unwrap();
+        let event: Value = serde_json::from_slice(&fs::read(outbox.dir.join(format!("{event_id}.json"))).unwrap()).unwrap();
+        assert_eq!(event, preview.with_note("After a voice change.").event(&event_id, false), "what was shown, and the note");
+        // Too old (or never kept): nothing is stored.
+        assert_eq!(reports.store(999, "", &versions(), &outbox, false).unwrap_err().shown, TOO_OLD);
+        assert_eq!(Reports::new(None).store(id, "", &versions(), &outbox, false).unwrap_err().shown, TOO_OLD);
+        // A reports folder that can't be written: said plainly, the reason for the log.
+        let blocked = Outbox::new(log.clone());
+        let failed = reports.store(id, "", &versions(), &blocked, false).unwrap_err();
+        assert_eq!(failed.shown, "Couldn't send the report. Try again.");
+        assert!(failed.detail.starts_with("Couldn't store a report: "), "{}", failed.detail);
+        assert_eq!(fs::read_dir(&outbox.dir).unwrap().count(), 1);
+        fs::remove_dir_all(dir).unwrap();
+    }
+
     #[test]
     fn writes_times_and_makes_event_ids_as_sentry_takes_them() {
         assert_eq!(rfc3339(UNIX_EPOCH), "1970-01-01T00:00:00Z");
diff --git a/apps/desktop/src-tauri/src/updates.rs b/apps/desktop/src-tauri/src/updates.rs
index 8144d2a..e0b1a64 100644
--- a/apps/desktop/src-tauri/src/updates.rs
+++ b/apps/desktop/src-tauri/src/updates.rs
@@ -417,7 +417,7 @@ mod tests {
         assert_eq!(available("0.2.0").menu_label().as_deref(), Some("Update to 0.2.0…"));
         let downloading = UpdateState::Downloading { version: "0.2.0".into(), percent: Some(40) };
         assert_eq!(downloading.menu_label().as_deref(), Some("Update to 0.2.0…"));
-        let failed = UpdateState::Failed { error: "x".into(), version: Some("0.2.0".into()) };
+        let failed = UpdateState::Failed { error: "x".into(), version: Some("0.2.0".into()), problem: None };
         assert_eq!(failed.menu_label().as_deref(), Some("Update to 0.2.0…"));
         assert_eq!(UpdateState::Preparing { version: "0.2.0".into() }.menu_label().as_deref(), Some("Update to 0.2.0…"));
         for none in [
@@ -425,7 +425,7 @@ mod tests {
             UpdateState::Checking,
             UpdateState::UpToDate,
             UpdateState::WaitingForReading { version: "0.2.0".into() },
-            UpdateState::Failed { error: "x".into(), version: None },
+            UpdateState::Failed { error: "x".into(), version: None, problem: None },
         ] {
             assert_eq!(none.menu_label(), None, "{none:?}");
         }
@@ -438,8 +438,11 @@ mod tests {
         assert_eq!(ledger.state, UpdateState::Checking);
         assert!(!ledger.start_check(false), "one check at a time");
         let offline = "Couldn't reach the update server. Check your internet connection.";
-        ledger.finish_check(Checked::Failed(offline.into()), true);
-        assert_eq!(ledger.state, UpdateState::Failed { error: offline.into(), version: None });
+        ledger.finish_check(Checked::Failed(offline.into(), None), true);
+        assert_eq!(ledger.state, UpdateState::Failed { error: offline.into(), version: None, problem: None });
+        assert!(ledger.start_check(true));
+        ledger.finish_check(Checked::Failed("Couldn't get the update. Try again later.".into(), Some(5)), true);
+        assert_eq!(ledger.state, UpdateState::Failed { error: "Couldn't get the update. Try again later.".into(), version: None, problem: Some(5) });
         assert!(ledger.start_check(true));
         ledger.finish_check(newer("0.2.0"), true);
         assert_eq!(ledger.state, available("0.2.0"));
@@ -450,7 +453,7 @@ mod tests {
         let mut ledger = Ledger { state: available("0.2.0"), ..Ledger::default() };
         assert!(ledger.start_check(false));
         assert_eq!(ledger.state, available("0.2.0"), "the menu item stays");
-        ledger.finish_check(Checked::Failed("offline".into()), false);
+        ledger.finish_check(Checked::Failed("offline".into(), None), false);
         assert_eq!(ledger.state, available("0.2.0"));
         assert!(ledger.start_check(false));
         ledger.finish_check(Checked::Current, false);
@@ -474,8 +477,10 @@ mod tests {
         assert!(ledger.start_install("0.2.0"));
         ledger.progress(Some(40));
         assert_eq!(ledger.state, UpdateState::Downloading { version: "0.2.0".into(), percent: Some(40) });
-        ledger.install_failed("0.2.0", "The update couldn't be verified.".into());
-        assert_eq!(ledger.state, UpdateState::Failed { error: "The update couldn't be verified.".into(), version: Some("0.2.0".into()) });
+        ledger.install_failed("0.2.0", "The update couldn't be verified.".into(), Some(4));
+        assert_eq!(ledger.state, UpdateState::Failed { error: "The update couldn't be verified.".into(), version: Some("0.2.0".into()), problem: Some(4) });
+        let json = serde_json::to_value(&ledger.state).unwrap();
+        assert_eq!(json, serde_json::json!({ "state": "failed", "error": "The update couldn't be verified.", "version": "0.2.0", "problem": 4 }));
         assert!(ledger.start_install("0.2.0"), "Retry");
     }
 
@@ -490,7 +495,7 @@ mod tests {
         assert_eq!(ledger.state, UpdateState::Preparing { version: "0.2.0".into() });
         assert!(!ledger.start_check(true), "no check while preparing");
         assert!(!ledger.start_install("0.2.0"), "no second install");
-        ledger.install_failed("0.2.0", "Couldn't download the speech engine. Check your internet connection.".into());
+        ledger.install_failed("0.2.0", "Couldn't download the speech engine. Check your internet connection.".into(), None);
         assert!(ledger.start_install("0.2.0"), "Retry");
     }
 
@@ -557,10 +562,11 @@ mod tests {
     #[test]
     fn says_what_went_wrong_in_plain_words() {
         use tauri_plugin_updater::Error;
-        assert_eq!(failure(&Error::MissingSignedVersion), "The update couldn't be verified.");
-        assert_eq!(failure(&Error::Network("timed out".into())), "Couldn't reach the update server. Check your internet connection.");
-        assert_eq!(failure(&Error::ReleaseNotFound), "Couldn't get the update. Try again later.");
-        assert_eq!(failure(&Error::Io(std::io::ErrorKind::StorageFull.into())), "Your Mac's disk is full. Free some space, then try again.");
-        assert_eq!(failure(&Error::Io(std::io::ErrorKind::PermissionDenied.into())), "Couldn't get the update. Try again later.");
+        // Each with whether it may be reported: not when the cause is known (the internet, a full disk).
+        assert_eq!(failure(&Error::MissingSignedVersion), ("The update couldn't be verified.", Some(Kind::UpdateVerify)));
+        assert_eq!(failure(&Error::Network("timed out".into())), ("Couldn't reach the update server. Check your internet connection.", None));
+        assert_eq!(failure(&Error::ReleaseNotFound), ("Couldn't get the update. Try again later.", Some(Kind::UpdateGet)));
+        assert_eq!(failure(&Error::Io(std::io::ErrorKind::StorageFull.into())), ("Your Mac's disk is full. Free some space, then try again.", None));
+        assert_eq!(failure(&Error::Io(std::io::ErrorKind::PermissionDenied.into())), ("Couldn't get the update. Try again later.", Some(Kind::UpdateGet)));
     }
 }
diff --git a/apps/desktop/src/reading/plain.test.ts b/apps/desktop/src/reading/plain.test.ts
index 3f352ad..1803ad6 100644
--- a/apps/desktop/src/reading/plain.test.ts
+++ b/apps/desktop/src/reading/plain.test.ts
@@ -10,18 +10,19 @@ import {
   SPEECH_FAILED,
   VOICES_FAILED,
 } from "./plain";
+import type { ProblemKind } from "../tauri";
 import { UNREACHABLE } from "./statusLine";
 
-/** A log that keeps its lines. */
+/** A log that keeps what it's given: each failure's kind (which a report groups it by), what was shown, and its detail. */
 function log() {
-  const lines: string[] = [];
-  return { lines, note: (line: string) => void lines.push(line) };
+  const lines: [ProblemKind, string, string][] = [];
+  return { lines, note: (kind: ProblemKind, shown: string, detail: string) => void lines.push([kind, shown, detail]) };
 }
 
 const failing = (text: string) => () => Promise.reject(new Error(text));
 
 describe("plainEngine", () => {
-  it("says a failed request in plain words and logs the engine's own", async () => {
+  it("says a failed request in plain words and logs the engine's own, as a problem that may be reported", async () => {
     const { lines, note } = log();
     const engine = plainEngine(
       {
@@ -33,8 +34,12 @@ describe("plainEngine", () => {
     await expect(engine.voices()).rejects.toThrow(VOICES_FAILED);
     await expect(engine.synthesize({ text: "Hi", voice: "af_heart" })).rejects.toThrow(SPEECH_FAILED);
     expect(lines).toEqual([
-      "Couldn't get the voices: The speech engine at http://127.0.0.1:61234/api gave an unexpected answer to /voices.",
-      "The speech engine couldn't read a piece of text: Speech engine error: RuntimeError: MPS backend out of memory",
+      ["voices", VOICES_FAILED, "Couldn't get the voices: The speech engine at http://127.0.0.1:61234/api gave an unexpected answer to /voices."],
+      [
+        "engine-read",
+        SPEECH_FAILED,
+        "The speech engine couldn't read a piece of text: Speech engine error: RuntimeError: MPS backend out of memory",
+      ],
     ]);
   });
 
@@ -86,9 +91,9 @@ describe("plainAudio", () => {
     emit({ type: "playing" });
     expect(heard).toEqual([{ type: "error", message: PLAY_FAILED }, { type: "playing" }]);
     expect(lines).toEqual([
-      "Couldn't load the speech: Could not load audio: http://127.0.0.1:61234/api/audio/x.wav (MEDIA_ERR_SRC_NOT_SUPPORTED)",
-      "Couldn't play the speech: Could not load audio: http://127.0.0.1:61234/api/audio/x.wav (MEDIA_ERR_SRC_NOT_SUPPORTED)",
-      "Couldn't play the speech: Could not play audio: http://127.0.0.1:61234/api/audio/x.wav (MEDIA_ERR_DECODE)",
+      ["audio-play", PLAY_FAILED, "Couldn't load the speech: Could not load audio: http://127.0.0.1:61234/api/audio/x.wav (MEDIA_ERR_SRC_NOT_SUPPORTED)"],
+      ["audio-play", PLAY_FAILED, "Couldn't play the speech: Could not load audio: http://127.0.0.1:61234/api/audio/x.wav (MEDIA_ERR_SRC_NOT_SUPPORTED)"],
+      ["audio-play", PLAY_FAILED, "Couldn't play the speech: Could not play audio: http://127.0.0.1:61234/api/audio/x.wav (MEDIA_ERR_DECODE)"],
     ]);
     expect(plain.currentTime()).toBe(4.5);
   });
@@ -110,8 +115,8 @@ describe("plainCache", () => {
     await expect(cache.stats()).rejects.toThrow(CACHE_READ_FAILED);
     await expect(cache.clear()).rejects.toThrow(CACHE_CLEAR_FAILED);
     expect(lines).toEqual([
-      "Couldn't read the speech cache: Couldn't read the speech cache: [Errno 13] Permission denied",
-      "Couldn't clear the speech cache: HTTP 500",
+      ["cache-read", CACHE_READ_FAILED, "Couldn't read the speech cache: Couldn't read the speech cache: [Errno 13] Permission denied"],
+      ["cache-clear", CACHE_CLEAR_FAILED, "Couldn't clear the speech cache: HTTP 500"],
     ]);
     const down = plainCache({ stats: failing("The speech engine isn't answering. Restart it above."), clear: failing("x") }, note, [
       "The speech engine isn't answering. Restart it above.",
```

- [ ] **Step 2: Run the tests: they fail**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep -E "^error" | head -3`
Expected: errors such as `this enum variant takes 1 argument but 2 arguments were supplied`.
Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests "`
Expected: `Tests  3 failed | 94 passed (97)`.

- [ ] **Step 3: The code**

```diff
diff --git a/apps/desktop/src-tauri/build.rs b/apps/desktop/src-tauri/build.rs
index 24cdbcf..2af7371 100644
--- a/apps/desktop/src-tauri/build.rs
+++ b/apps/desktop/src-tauri/build.rs
@@ -6,6 +6,9 @@ const COMMANDS: &[&str] = &[
     "repair_engine",
     "show_log",
     "log_note",
+    "log_problem",
+    "report_preview",
+    "send_report",
     "get_settings",
     "update_settings",
     "permissions",
diff --git a/apps/desktop/src-tauri/capabilities/panel.json b/apps/desktop/src-tauri/capabilities/panel.json
index 3b14961..7c26518 100644
--- a/apps/desktop/src-tauri/capabilities/panel.json
+++ b/apps/desktop/src-tauri/capabilities/panel.json
@@ -14,6 +14,7 @@
     "allow-repair-engine",
     "allow-show-log",
     "allow-log-note",
+    "allow-log-problem",
     "allow-get-settings",
     "allow-update-settings",
     "allow-open-permission-settings",
diff --git a/apps/desktop/src-tauri/capabilities/reader.json b/apps/desktop/src-tauri/capabilities/reader.json
index 09b1e69..71f9715 100644
--- a/apps/desktop/src-tauri/capabilities/reader.json
+++ b/apps/desktop/src-tauri/capabilities/reader.json
@@ -12,6 +12,7 @@
     "allow-repair-engine",
     "allow-show-log",
     "allow-log-note",
+    "allow-log-problem",
     "allow-get-settings",
     "allow-update-settings",
     "allow-open-text-file",
diff --git a/apps/desktop/src-tauri/capabilities/settings.json b/apps/desktop/src-tauri/capabilities/settings.json
index f4073d2..587a66b 100644
--- a/apps/desktop/src-tauri/capabilities/settings.json
+++ b/apps/desktop/src-tauri/capabilities/settings.json
@@ -12,6 +12,7 @@
     "allow-repair-engine",
     "allow-show-log",
     "allow-log-note",
+    "allow-log-problem",
     "allow-get-settings",
     "allow-update-settings",
     "allow-permissions",
diff --git a/apps/desktop/src-tauri/capabilities/welcome.json b/apps/desktop/src-tauri/capabilities/welcome.json
index c3a9f37..faef426 100644
--- a/apps/desktop/src-tauri/capabilities/welcome.json
+++ b/apps/desktop/src-tauri/capabilities/welcome.json
@@ -13,6 +13,7 @@
     "allow-repair-engine",
     "allow-show-log",
     "allow-log-note",
+    "allow-log-problem",
     "allow-get-settings",
     "allow-permissions",
     "allow-open-permission-settings"
diff --git a/apps/desktop/src-tauri/src/engine.rs b/apps/desktop/src-tauri/src/engine.rs
index 5dd4fcc..21f6485 100644
--- a/apps/desktop/src-tauri/src/engine.rs
+++ b/apps/desktop/src-tauri/src/engine.rs
@@ -14,7 +14,7 @@ use std::collections::VecDeque;
 use std::fs::{self, File, OpenOptions};
 use std::io::{BufRead, BufReader, Read, Write};
 use std::net::{TcpStream, ToSocketAddrs};
-use std::path::Path;
+use std::path::{Path, PathBuf};
 use std::process::{Child, Command, Stdio};
 use std::sync::{Arc, Mutex};
 use std::thread;
@@ -25,24 +25,26 @@ use tauri::{AppHandle, Emitter};
 
 use crate::catalog::{self, FileEntry};
 use crate::download::{self, Failure, Stop};
+use crate::report::{self, Kind, ProblemId, Reports};
 use crate::setup::{self, Install, Needs, Step};
 
 /// After this many minutes without reading, the engine speaks a short word to stay in memory (about 0.5 s of work).
 const KEEP_WARM_MINUTES: &str = "3";
 
-/// What the windows show about the engine; emitted as "engine-status" on every change.
+/// What the windows show about the engine; emitted as "engine-status" on every change. A failure carries the problem
+/// it was logged as (`problem`), when it can be reported: the windows then offer Report.
 #[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
 #[serde(tag = "state", rename_all = "camelCase")]
 pub enum EngineStatus {
     /// Setting the engine up: `step`, and for the files `done` of `total` bytes. `update`: an earlier install existed.
     Installing { step: Step, done: u64, total: u64, update: bool },
-    InstallFailed { error: String },
+    InstallFailed { error: String, problem: Option<ProblemId> },
     /// Setup couldn't reach the internet: it runs again by itself once the Mac is online. `update`: as for Installing.
     WaitingForInternet { update: bool },
     Starting,
     Ready { url: String },
     Stopped,
-    Failed { error: String },
+    Failed { error: String, problem: Option<ProblemId> },
 }
 
 /// The engine's address from its start-up line ("engine on http://127.0.0.1:8787 · device …"), if this is it.
@@ -120,6 +122,9 @@ pub struct Engine {
     emitted: Arc<Mutex<u64>>,
     /// The engine log (`Paths::log`): setup's and the engine's output, and the app's notes on what is read.
     log: Option<Arc<Mutex<File>>>,
+    log_path: PathBuf,
+    /// The problems logged, which the windows can report.
+    reports: Arc<Reports>,
     /// The setup threads that may still be running (a cancelled one can outlast the next one's start by a moment),
     /// so quitting can wait for them (`shutdown`). Nothing else is locked under it.
     setup_threads: Arc<Mutex<Vec<thread::JoinHandle<()>>>>,
@@ -130,7 +135,8 @@ pub struct Engine {
 
 impl Engine {
     /// `origin`: the app's window origin, which the engine must allow (--allow-origin). `log`: the engine log.
-    pub fn new(app: AppHandle, install: Result<Install, Failure>, origin: String, log: &Path) -> Self {
+    /// `reports`: where problems are kept.
+    pub fn new(app: AppHandle, install: Result<Install, Failure>, origin: String, log: &Path, reports: Arc<Reports>) -> Self {
         let inner = Inner {
             child: None,
             status: EngineStatus::Stopped,
@@ -149,6 +155,8 @@ impl Engine {
             lifecycle: Arc::new(Mutex::new(())),
             emitted: Arc::new(Mutex::new(0)),
             log: open_log(log),
+            log_path: log.to_path_buf(),
+            reports,
             setup_threads: Arc::new(Mutex::new(Vec::new())),
             voice: Arc::new(Mutex::new(String::new())),
         }
@@ -166,6 +174,25 @@ impl Engine {
         }
     }
 
+    /// Log `detail` (as a note: "── detail ──") for a failure the windows show as `shown`, and keep it as a problem of
+    /// `kind` that can be reported, noting where the log ends right after it. Its id, or None in a build that can't
+    /// report.
+    pub fn problem(&self, kind: Kind, shown: &str, detail: &str) -> Option<ProblemId> {
+        let end = self.log.as_ref().and_then(|log| append_line(&mut log.lock().unwrap(), &format!("── {detail} ──")).ok());
+        self.reports.keep(kind, shown, detail, self.log_path.clone(), end.unwrap_or(0))
+    }
+
+    /// `problem` when the failure has a kind (it shouldn't happen), else only the note.
+    fn logged(&self, kind: Option<Kind>, shown: &str, detail: &str) -> Option<ProblemId> {
+        match kind {
+            Some(kind) => self.problem(kind, shown, detail),
+            None => {
+                self.note(&format!("── {detail} ──"));
+                None
+            }
+        }
+    }
+
     pub fn status(&self) -> EngineStatus {
         self.inner.lock().unwrap().status.clone()
     }
@@ -228,14 +255,14 @@ impl Engine {
             self.note("── Repairing the speech engine: its environment is installed again ──");
             if let Err(err) = install.forget_environment() {
                 // Busy: a setup (perhaps this app's own, cancelled just now) still holds setup.lock, and says so itself.
-                let error = match err.kind() {
-                    std::io::ErrorKind::WouldBlock => err.to_string(),
+                let (error, problem) = match err.kind() {
+                    std::io::ErrorKind::WouldBlock => (err.to_string(), None),
                     _ => {
-                        self.note(&format!("── Couldn't remove the old environment: {err} ──"));
-                        "Couldn't remove the old speech engine. Try again.".into()
+                        let shown = "Couldn't remove the old speech engine. Try again.";
+                        (shown.into(), self.problem(Kind::EngineRemoveOld, shown, &format!("Couldn't remove the old environment: {err}")))
                     }
                 };
-                return self.report(EngineStatus::InstallFailed { error });
+                return self.report(EngineStatus::InstallFailed { error, problem });
             }
         }
         self.inner.lock().unwrap().restarts = 0;
@@ -296,16 +323,16 @@ impl Engine {
         let install = match &self.install {
             Ok(install) => install,
             Err(failure) => {
-                self.note(&format!("── No speech engine: {} ──", failure.detail));
-                return self.report(EngineStatus::Failed { error: failure.shown.clone() });
+                let problem = self.logged(report::failure_kind(&failure.shown), &failure.shown, &format!("No speech engine: {}", failure.detail));
+                return self.report(EngineStatus::Failed { error: failure.shown.clone(), problem });
             }
         };
         match install.needs() {
             Ok(Needs::Nothing) => self.spawn(install, device),
             Ok(Needs::Setup { .. }) => self.set_up(install, device, was_installed || install.ever_installed()),
             Err(err) => {
-                self.note(&format!("── Couldn't read the speech engine's uv.lock: {err} ──"));
-                self.report(EngineStatus::InstallFailed { error: setup::MISSING.into() })
+                let problem = self.problem(Kind::MissingPart, setup::MISSING, &format!("Couldn't read the speech engine's uv.lock: {err}"));
+                self.report(EngineStatus::InstallFailed { error: setup::MISSING.into(), problem })
             }
         }
     }
@@ -333,14 +360,16 @@ impl Engine {
                 Err(stop) => {
                     let last_lines = engine.inner.lock().unwrap().last_lines.clone();
                     let stop = setup_failure(stop, &last_lines);
-                    if let Stop::Failed(failure) | Stop::Offline(failure) = &stop {
-                        engine.note(&format!("── Setup failed: {} ──", failure.detail));
-                    }
+                    let problem = match &stop {
+                        Stop::Failed(failure) => engine.logged(report::failure_kind(&failure.shown), &failure.shown, &format!("Setup failed: {}", failure.detail)),
+                        Stop::Offline(failure) => engine.logged(None, &failure.shown, &format!("Setup failed: {}", failure.detail)),
+                        Stop::Cancelled => None,
+                    };
                     let mut inner = engine.inner.lock().unwrap();
                     if inner.generation != generation || inner.closed {
                         return;
                     }
-                    let Some(status) = after_setup(stop, update) else { return };
+                    let Some(status) = after_setup(stop, update, problem) else { return };
                     let waiting = matches!(status, EngineStatus::WaitingForInternet { .. });
                     let change = inner.set_status(status);
                     drop(inner);
@@ -392,8 +421,8 @@ impl Engine {
         self.note("── Starting the speech engine ──");
         let voice = self.voice.lock().unwrap().clone();
         let spawned = engine_command(install, device, &voice, &self.origin, std::process::id()).spawn().map_err(|err| {
-            self.note(&format!("── Couldn't start the speech engine: {err} ──"));
-            "Couldn't start the speech engine. Repair installs it again.".to_string()
+            let shown = "Couldn't start the speech engine. Repair installs it again.";
+            (shown.to_string(), self.problem(Kind::EngineStart, shown, &format!("Couldn't start the speech engine: {err}")))
         });
         let mut inner = self.inner.lock().unwrap();
         inner.generation += 1;
@@ -402,8 +431,8 @@ impl Engine {
         let generation = inner.generation;
         let mut child = match spawned {
             Ok(child) => child,
-            Err(error) => {
-                let change = inner.set_status(EngineStatus::Failed { error });
+            Err((error, problem)) => {
+                let change = inner.set_status(EngineStatus::Failed { error, problem });
                 drop(inner);
                 return self.publish(change);
             }
@@ -481,10 +510,11 @@ impl Engine {
                     engine.respawn(&device, generation);
                 }
                 AfterExit::Fail => {
-                    // Its last lines are in the log, just above.
-                    let change = inner.set_status(EngineStatus::Failed { error: "The speech engine stopped unexpectedly.".into() });
+                    // Its last lines are in the log, just above. (Logging only takes the log's lock and the problems'.)
+                    let shown = "The speech engine stopped unexpectedly.";
+                    let problem = engine.problem(Kind::EngineStopped, shown, &format!("The speech engine stopped again after a restart ({ended})"));
+                    let change = inner.set_status(EngineStatus::Failed { error: shown.into(), problem });
                     drop(inner);
-                    engine.note(&format!("── The speech engine stopped again after a restart ({ended}) ──"));
                     engine.publish(change);
                 }
             }
@@ -692,12 +722,13 @@ fn disk_full(last_lines: &VecDeque<String>) -> bool {
 }
 
 /// What a setup that stopped with `stop` (as `setup_failure` words it) leaves the windows: waiting for the internet
-/// when it couldn't reach it, else its failure in plain words; None when it was cancelled.
-pub fn after_setup(stop: Stop, update: bool) -> Option<EngineStatus> {
+/// when it couldn't reach it, else its failure in plain words, with the problem it was logged as (`problem`); None
+/// when it was cancelled.
+pub fn after_setup(stop: Stop, update: bool, problem: Option<ProblemId>) -> Option<EngineStatus> {
     match stop {
         Stop::Cancelled => None,
         Stop::Offline(_) => Some(EngineStatus::WaitingForInternet { update }),
-        Stop::Failed(failure) => Some(EngineStatus::InstallFailed { error: failure.shown }),
+        Stop::Failed(failure) => Some(EngineStatus::InstallFailed { error: failure.shown, problem }),
     }
 }
 
@@ -759,6 +790,12 @@ pub fn menu_label(status: &EngineStatus) -> String {
     }
 }
 
+/// Write `text` as a line at the end of the log `file`; where the log ends after it.
+fn append_line(file: &mut File, text: &str) -> std::io::Result<u64> {
+    writeln!(file, "{text}")?;
+    Ok(file.metadata()?.len())
+}
+
 /// Move the log at `path` to `<path>.1` (replacing an older one) when it's over `limit` bytes, so a new one starts.
 fn rotate_log(path: &Path, limit: u64) {
     if fs::metadata(path).is_ok_and(|meta| meta.len() > limit) {
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index 005d788..f264cca 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -10,17 +10,17 @@ mod highlight;
 mod paths;
 mod placement;
 mod prepare;
-#[allow(dead_code)] // used by the app from Task 5 of the plan on; until then only its tests do
 mod report;
 mod settings;
 mod setup;
 mod updates;
 
+use std::cell::Cell;
 use std::io::Read;
 use std::path::{Path, PathBuf};
 use std::str::FromStr;
 use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
-use std::sync::{mpsc, Mutex};
+use std::sync::{mpsc, Arc, Mutex, OnceLock};
 use std::thread;
 use std::time::{Duration, Instant};
 
@@ -40,6 +40,7 @@ use helper::{Capture, HelperError, Permissions, Selection};
 use highlight::{screen_start_line, start_line, Ending, HighlightEvent, HighlightSession, HighlightState, Span};
 use paths::Paths;
 use placement::{place, Rect};
+use report::{Kind, Outbox, ProblemId, Reports, Versions};
 use settings::{HighlightSettings, Settings};
 use setup::Install;
 use updates::{UpdateState, Updates};
@@ -66,6 +67,12 @@ struct AppState {
     /// The menu-bar items that show the two shortcuts.
     read_item: MenuItem<Wry>,
     pick_item: MenuItem<Wry>,
+    /// The problems that can be reported, the reports waiting to be sent, and the sender (None without the Sentry
+    /// key). The versions a report names, read from the Mac the first time one is built.
+    reports: Arc<Reports>,
+    outbox: Outbox,
+    sender: Option<report::Sender>,
+    versions: OnceLock<Versions>,
 }
 
 /// A reading under way (AppState.reading); dropping it, however the work ends, lets the next one start.
@@ -87,6 +94,15 @@ fn log_detail(app: &AppHandle, detail: &str) {
     }
 }
 
+/// A failure that shouldn't happen, which the windows show as `shown` and may offer to report: its detail goes to the log
+/// as `log_detail`'s does, and it's kept as a problem of `kind`. Its id, or None in a build without the Sentry key.
+/// (The windows' command for this is `log_problem`.)
+fn note_problem(app: &AppHandle, kind: Kind, shown: &str, detail: &str) -> Option<ProblemId> {
+    let detail = log_detail_text(detail);
+    eprintln!("Voisynk: {detail}");
+    app.try_state::<AppState>()?.engine.problem(kind, shown, &detail)
+}
+
 /// A detail as the log takes it: its first 4 KB, should one ever carry much more than an error (what's read, say).
 fn log_detail_text(detail: &str) -> String {
     let kept = truncate(detail, LOG_NOTE_LIMIT);
@@ -319,8 +335,30 @@ fn read_in_panel(app: &AppHandle, text: String, source: String, anchor: Option<R
     }
 }
 
+/// A helper failure as the windows get it: the helper's error, and the problem it was logged as (when it can be
+/// reported: not a missing permission).
+#[derive(Clone, Debug, Serialize)]
+struct HelperFailure {
+    #[serde(flatten)]
+    error: HelperError,
+    problem: Option<ProblemId>,
+}
+
+/// Run the helper with `args` (helper::run): its failure said as `shown`, and logged as a problem of `kind`, or of
+/// missing-part when the helper isn't in the app.
+fn run_helper<T: for<'de> serde::Deserialize<'de>>(app: &AppHandle, args: &[&str], shown: &str, kind: Kind) -> Result<T, HelperFailure> {
+    let helper = app.state::<AppState>().paths.helper.clone();
+    if let Err(missing) = &helper {
+        let problem = note_problem(app, Kind::MissingPart, missing, &format!("The macOS helper is missing: {missing}"));
+        return Err(HelperFailure { error: HelperError::Failed { error: missing.clone() }, problem });
+    }
+    let problem = Cell::new(None);
+    let result = helper::run::<T>(&helper, args, shown, &|detail| problem.set(note_problem(app, kind, shown, detail)));
+    result.map_err(|error| HelperFailure { error, problem: problem.get() })
+}
+
 /// A helper failure, shown in the panel: a missing permission offers to open System Settings.
-fn report(app: &AppHandle, error: HelperError) {
+fn report(app: &AppHandle, error: HelperFailure) {
     show_panel(app, None, false);
     let _ = app.emit_to("panel", "helper-error", error);
 }
@@ -400,8 +438,7 @@ fn read_selection(app: AppHandle) {
         if let Some(ending) = end_highlight(&app) {
             ending.wait(HIGHLIGHT_END_WAIT);
         }
-        let helper = app.state::<AppState>().paths.helper.clone();
-        match helper::run::<Selection>(&helper, &["selection"], helper::SELECTION_FAILED, &|detail| log_detail(&app, detail)) {
+        match run_helper::<Selection>(&app, &["selection"], helper::SELECTION_FAILED, Kind::HelperSelection) {
             Ok(selection) => {
                 let text = selection.text.clone();
                 let session = new_highlight(&app, &text);
@@ -622,6 +659,58 @@ fn log_note(state: State<AppState>, text: String) {
     state.engine.note(truncate(&text, LOG_NOTE_LIMIT));
 }
 
+/// A window's failure that shouldn't happen (`note_problem`): its detail to the log, and the problem's id, or None in
+/// a build that can't report. A kind the app doesn't know is refused.
+#[tauri::command]
+fn log_problem(app: AppHandle, kind: Kind, shown: String, detail: String) -> Option<ProblemId> {
+    note_problem(&app, kind, &shown, &detail)
+}
+
+/// The versions a report names: this Voisynk's, and the Mac's (read once).
+fn versions(app: &AppHandle) -> Versions {
+    let state = app.state::<AppState>();
+    state.versions.get_or_init(|| Versions::of_this_mac(&app.package_info().version.to_string())).clone()
+}
+
+/// What the report window shows for a problem: the report as it will be sent (without the note, which the window adds
+/// as it's typed), or that it's too old.
+#[derive(Serialize)]
+#[serde(tag = "state", rename_all = "camelCase")]
+enum Preview {
+    Shown { problem: ProblemId, message: String, text: String },
+    TooOld { message: String },
+}
+
+/// The report for problem `problem`, as the report window shows it.
+#[tauri::command(async)]
+fn report_preview(app: AppHandle, problem: ProblemId) -> Preview {
+    match app.state::<AppState>().reports.report(problem, &versions(&app)) {
+        Some(report) => Preview::Shown { problem, message: report.message.clone(), text: report.preview() },
+        None => Preview::TooOld { message: report::TOO_OLD.into() },
+    }
+}
+
+/// Send the report for problem `problem` with the person's `note`: it's stored for the sender, which sends it now or
+/// once the Mac is online, and this returns at once. Err: what the window says (the reason goes to the log).
+#[tauri::command(async)]
+fn send_report(app: AppHandle, problem: ProblemId, note: String) -> Result<(), String> {
+    let state = app.state::<AppState>();
+    match state.reports.store(problem, &note, &versions(&app), &state.outbox, tauri::is_dev()) {
+        Ok(_) => {
+            if let Some(sender) = &state.sender {
+                sender.wake();
+            }
+            Ok(())
+        }
+        Err(failure) => {
+            if !failure.detail.is_empty() {
+                log_detail(&app, &failure.detail);
+            }
+            Err(failure.shown)
+        }
+    }
+}
+
 /// The spoken word and its sentence, from the panel, for highlight session `session`: words from another reading's
 /// panel, still on their way, are dropped.
 #[tauri::command]
@@ -666,10 +755,18 @@ fn get_settings(state: State<AppState>) -> Settings {
     state.settings.lock().unwrap().clone()
 }
 
+/// Why a change in Settings couldn't be applied: in plain words, and the problem it was logged as, if it can be
+/// reported.
+#[derive(Debug, Serialize)]
+struct Refusal {
+    error: String,
+    problem: Option<ProblemId>,
+}
+
 /// Save `next`, applying what changed: shortcuts are re-registered (a key that can't be registered keeps the
 /// old one and returns an error), a new device restarts the engine, and launch at login is turned on or off.
 #[tauri::command]
-fn update_settings(app: AppHandle, state: State<AppState>, next: Settings) -> Result<Settings, String> {
+fn update_settings(app: AppHandle, state: State<AppState>, next: Settings) -> Result<Settings, Refusal> {
     let previous = state.settings.lock().unwrap().clone();
     let next = next.checked();
     let mut saved = next.clone();
@@ -693,7 +790,7 @@ fn update_settings(app: AppHandle, state: State<AppState>, next: Settings) -> Re
             }
             Err(err) => {
                 log_detail(&app, &format!("Couldn't register the shortcut {new}: {err}"));
-                problem = Some(format!("Couldn't use {new} as a shortcut. Another app may already use it."));
+                problem = Some(Refusal { error: format!("Couldn't use {new} as a shortcut. Another app may already use it."), problem: None });
                 if slot == 0 { saved.shortcuts.read_selection = old.clone() } else { saved.shortcuts.pick_from_screen = old.clone() }
             }
         }
@@ -702,8 +799,9 @@ fn update_settings(app: AppHandle, state: State<AppState>, next: Settings) -> Re
         let autostart = app.autolaunch();
         let result = if next.launch_at_login { autostart.enable() } else { autostart.disable() };
         if let Err(err) = result {
-            log_detail(&app, &format!("Couldn't change launch at login: {err}"));
-            problem = Some("Couldn't change launch at login. Try again.".into());
+            let shown = "Couldn't change launch at login. Try again.";
+            let id = note_problem(&app, Kind::LaunchAtLogin, shown, &format!("Couldn't change launch at login: {err}"));
+            problem = Some(Refusal { error: shown.into(), problem: id });
             saved.launch_at_login = previous.launch_at_login;
         }
     }
@@ -740,16 +838,15 @@ fn update_settings(app: AppHandle, state: State<AppState>, next: Settings) -> Re
     }
     let _ = app.emit("settings-changed", saved.clone());
     match problem {
-        Some(message) => Err(message),
+        Some(refusal) => Err(refusal),
         None => Ok(saved),
     }
 }
 
 /// Which permissions the helper has (async: it runs the helper, off the main thread).
 #[tauri::command(async)]
-fn permissions(app: AppHandle) -> Result<Permissions, HelperError> {
-    let helper = app.state::<AppState>().paths.helper.clone();
-    helper::run::<Permissions>(&helper, &["permissions"], helper::PERMISSIONS_FAILED, &|detail| log_detail(&app, detail))
+fn permissions(app: AppHandle) -> Result<Permissions, HelperFailure> {
+    run_helper::<Permissions>(&app, &["permissions"], helper::PERMISSIONS_FAILED, Kind::HelperPermissions)
 }
 
 /// Open System Settings at the pane for `code` ("accessibility" or "screen-recording").
@@ -783,9 +880,8 @@ fn picker_done(app: AppHandle, rect: Option<Rect>) {
     thread::spawn(move || {
         let _reading = reading;
         thread::sleep(Duration::from_millis(150)); // let the overlay leave the screen before capturing it
-        let helper = app.state::<AppState>().paths.helper.clone();
         let arg = format!("{},{},{},{}", area.x, area.y, area.width, area.height);
-        match helper::run::<Capture>(&helper, &["capture-text", "--rect", &arg], helper::SCREEN_FAILED, &|detail| log_detail(&app, detail)) {
+        match run_helper::<Capture>(&app, &["capture-text", "--rect", &arg], helper::SCREEN_FAILED, Kind::HelperScreen) {
             Ok(capture) => {
                 end_highlight(&app);
                 // Highlighted on the screen, where text recognition saw the words, when it gave their rectangles.
@@ -1013,6 +1109,9 @@ pub fn run() {
             repair_engine,
             show_log,
             log_note,
+            log_problem,
+            report_preview,
+            send_report,
             get_settings,
             update_settings,
             permissions,
@@ -1037,13 +1136,20 @@ pub fn run() {
             create_windows(&handle)?;
             let (read_item, pick_item) = create_tray(&handle, &settings.shortcuts)?;
             let paths = app_paths(&handle);
-            let engine = Engine::new(handle.clone(), engine_install(&paths), window_origin(), &paths.log);
+            let reports = Arc::new(Reports::new(report::Dsn::built_in()));
+            let engine = Engine::new(handle.clone(), engine_install(&paths), window_origin(), &paths.log, reports.clone());
             // What's missing from the app, for the log (the windows say "Part of Voisynk is missing").
             for (part, found) in [("voisynk-mac (the macOS helper)", &paths.helper), ("uv", &paths.uv)] {
                 if let Err(error) = found {
                     engine.note(&format!("── Not found: {part}: {error} ──"));
                 }
             }
+            // Reports clicked Send on earlier and not sent yet go now, or once the Mac is online.
+            let outbox = Outbox::new(paths.data.join("reports"));
+            let sender = reports.dsn.clone().map(|dsn| {
+                let log = handle.clone();
+                report::start_sender(outbox.clone(), dsn, handle.package_info().version.to_string(), move |line| log_detail(&log, line))
+            });
             app.manage(AppState {
                 paths,
                 engine: engine.clone(),
@@ -1057,6 +1163,10 @@ pub fn run() {
                 bar_height: Mutex::new(BAR_HEIGHT),
                 read_item,
                 pick_item,
+                reports,
+                outbox,
+                sender,
+                versions: OnceLock::new(),
             });
 
             for key in [&settings.shortcuts.read_selection, &settings.shortcuts.pick_from_screen] {
diff --git a/apps/desktop/src-tauri/src/report.rs b/apps/desktop/src-tauri/src/report.rs
index dc97ed6..a59014b 100644
--- a/apps/desktop/src-tauri/src/report.rs
+++ b/apps/desktop/src-tauri/src/report.rs
@@ -16,6 +16,9 @@ use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
 use serde::{Deserialize, Serialize};
 use serde_json::{json, Value};
 
+use crate::download::{self, Failure};
+use crate::setup;
+
 /// What a reportable problem is: it groups reports in Sentry (their fingerprint) and labels them. Each reportable
 /// message is given its kind where it's written; a message without one can't be reported.
 #[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
@@ -50,9 +53,25 @@ impl Kind {
     }
 }
 
+/// The kind of a setup or download failure (download::Failure), which reaches the windows as one of a few messages,
+/// each written once as a constant: only these three can be reported. Any other (the disk full, the internet out of
+/// reach, or a message added later) can't be until it's added here.
+pub fn failure_kind(shown: &str) -> Option<Kind> {
+    match shown {
+        setup::SETUP_FAILED => Some(Kind::EngineSetup),
+        setup::MISSING => Some(Kind::MissingPart),
+        download::VOICE_FAILED => Some(Kind::VoiceDownload),
+        _ => None,
+    }
+}
+
 /// A problem's number, which the windows hold beside its message (no number: no Report button).
 pub type ProblemId = u64;
 
+/// What the report window says for a problem no longer kept, and when a report couldn't be stored to send.
+pub const TOO_OLD: &str = "This problem is too old to report. If it happens again, report it then.";
+pub const STORE_FAILED: &str = "Couldn't send the report. Try again.";
+
 /// A reportable failure, as it was when it happened: a report clicked ten minutes later is still about it.
 #[derive(Clone, Debug, PartialEq)]
 pub struct Problem {
@@ -152,6 +171,23 @@ impl Reports {
     pub fn problem(&self, id: ProblemId) -> Option<Problem> {
         self.problems.lock().unwrap().iter().find(|problem| problem.id == id).cloned()
     }
+
+    /// The report for problem `id`, from its log as it is now (its lines end where they ended at the problem), or None
+    /// when it's too old.
+    pub fn report(&self, id: ProblemId, versions: &Versions) -> Option<Report> {
+        let problem = self.problem(id)?;
+        Some(Report::build(&problem, fs::read(&problem.log), versions))
+    }
+
+    /// Store the report for problem `id`, with the person's `note`, in `outbox` for the sender; its event id. The
+    /// report is built again as the preview was, so what's sent is what was shown. Err: what the window says, and the
+    /// reason for the log.
+    pub fn store(&self, id: ProblemId, note: &str, versions: &Versions, outbox: &Outbox, development: bool) -> Result<String, Failure> {
+        let report = self.report(id, versions).ok_or_else(|| Failure::new(TOO_OLD, ""))?.with_note(note);
+        let event_id = new_event_id();
+        outbox.store(&report.event(&event_id, development)).map_err(|err| Failure::new(STORE_FAILED, format!("Couldn't store a report: {err}")))?;
+        Ok(event_id)
+    }
 }
 
 /// How many log lines before a problem a report holds, and how many bytes of lines at most.
@@ -370,8 +406,9 @@ impl Report {
         )
     }
 
-    /// The whole report as text: the preview, then the note, if there is one (the window adds it as it's typed, the
-    /// same way: reportText in report.ts).
+    /// The whole report as text: the preview, then the note, if there is one. The window adds the note as it's typed,
+    /// the same way (reportText in report.ts); the tests check this is what it shows.
+    #[cfg(test)]
     pub fn text(&self) -> String {
         if self.note.is_empty() { self.preview() } else { format!("{}\n\n── Your note ──\n{}", self.preview(), self.note) }
     }
diff --git a/apps/desktop/src-tauri/src/updates.rs b/apps/desktop/src-tauri/src/updates.rs
index e0b1a64..b97e32d 100644
--- a/apps/desktop/src-tauri/src/updates.rs
+++ b/apps/desktop/src-tauri/src/updates.rs
@@ -18,6 +18,7 @@ use tauri_plugin_updater::{Update, UpdaterExt};
 use crate::engine::Engine;
 use crate::paths::Paths;
 use crate::prepare::{self, Stopped};
+use crate::report::{Kind, ProblemId};
 
 /// How often the app looks for a new version while "Check for updates automatically" is on.
 pub const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);
@@ -45,7 +46,8 @@ pub enum UpdateState {
     /// Installed: Voisynk restarts when no window is reading aloud.
     WaitingForReading { version: String },
     /// `version`: the update being installed when it failed (Retry installs it again); None for a failed check.
-    Failed { error: String, version: Option<String> },
+    /// `problem`: the problem it was logged as, when it can be reported.
+    Failed { error: String, version: Option<String>, problem: Option<ProblemId> },
 }
 
 impl UpdateState {
@@ -70,7 +72,8 @@ impl UpdateState {
 pub enum Checked {
     Newer { version: String, notes: String },
     Current,
-    Failed(String),
+    /// What Settings says, and the problem it was logged as (if it can be reported).
+    Failed(String, Option<ProblemId>),
 }
 
 /// Everything that decides what Settings shows and when Voisynk restarts, behind one lock: the restart is decided
@@ -107,8 +110,8 @@ impl Ledger {
         match checked {
             Checked::Newer { version, notes } => self.state = UpdateState::Available { version, notes },
             Checked::Current => self.state = UpdateState::UpToDate,
-            Checked::Failed(error) if by_hand => self.state = UpdateState::Failed { error, version: None },
-            Checked::Failed(_) => {}
+            Checked::Failed(error, problem) if by_hand => self.state = UpdateState::Failed { error, version: None, problem },
+            Checked::Failed(..) => {}
         }
         true
     }
@@ -135,8 +138,8 @@ impl Ledger {
         }
     }
 
-    pub fn install_failed(&mut self, version: &str, error: String) {
-        self.state = UpdateState::Failed { error, version: Some(version.into()) };
+    pub fn install_failed(&mut self, version: &str, error: String, problem: Option<ProblemId>) {
+        self.state = UpdateState::Failed { error, version: Some(version.into()), problem };
     }
 
     /// The update is installed; whether to restart now (no window is reading aloud).
@@ -188,19 +191,35 @@ pub fn due(last: Option<SystemTime>, now: SystemTime) -> bool {
     last.is_none_or(|last| now.duration_since(last).map_or(true, |since| since >= CHECK_EVERY))
 }
 
-/// What Settings says for an updater error, in plain words (the caller logs the error itself: crate::log_detail).
-pub fn failure(err: &tauri_plugin_updater::Error) -> &'static str {
+/// What Settings says for an updater error, in plain words, and its kind when it can be reported (not when the cause
+/// is known: the internet, a full disk). The caller logs the error itself: `logged`.
+pub fn failure(err: &tauri_plugin_updater::Error) -> (&'static str, Option<Kind>) {
     use tauri_plugin_updater::Error;
     match err {
         Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) | Error::SignedVersionMismatch { .. } | Error::MissingSignedVersion => {
-            "The update couldn't be verified."
+            ("The update couldn't be verified.", Some(Kind::UpdateVerify))
         }
-        Error::Reqwest(_) | Error::Network(_) => "Couldn't reach the update server. Check your internet connection.",
-        Error::Io(err) if err.kind() == std::io::ErrorKind::StorageFull => crate::download::DISK_FULL,
-        _ => "Couldn't get the update. Try again later.",
+        Error::Reqwest(_) | Error::Network(_) => ("Couldn't reach the update server. Check your internet connection.", None),
+        Error::Io(err) if err.kind() == std::io::ErrorKind::StorageFull => (crate::download::DISK_FULL, None),
+        _ => ("Couldn't get the update. Try again later.", Some(Kind::UpdateGet)),
     }
 }
 
+/// Log the updater error `err` (`doing`: what was being done) as a problem when it can be reported, else as a detail;
+/// what Settings says, and the problem's id.
+fn logged(app: &AppHandle, err: &tauri_plugin_updater::Error, doing: &str) -> (String, Option<ProblemId>) {
+    let (shown, kind) = failure(err);
+    let detail = format!("Updates: {doing}: {err}");
+    let problem = match kind {
+        Some(kind) => crate::note_problem(app, kind, shown, &detail),
+        None => {
+            crate::log_detail(app, &detail);
+            None
+        }
+    };
+    (shown.into(), problem)
+}
+
 /// The ledger, the update the last check found (the plugin's, to install), whether an update's engine is being
 /// prepared or the update installed (`busy`: quitting waits for it), and whether the app is quitting (which stops them).
 #[derive(Default)]
@@ -258,8 +277,8 @@ pub async fn check(app: &AppHandle, by_hand: bool) {
         }
         Ok(None) => (Checked::Current, Some(None)),
         Err(err) => {
-            crate::log_detail(app, &format!("Updates: couldn't check: {err}"));
-            (Checked::Failed(failure(&err).into()), None)
+            let (shown, problem) = logged(app, &err, "couldn't check");
+            (Checked::Failed(shown, problem), None)
         }
     };
     if updates.change(app, |ledger| ledger.finish_check(checked, by_hand)) {
@@ -279,7 +298,7 @@ pub async fn install(app: &AppHandle, bundle: &Path, paths: Paths, engine: Engin
         return;
     }
     if let Some(reason) = refusal(bundle) {
-        return updates.change(app, |ledger| ledger.install_failed(&version, reason.into()));
+        return updates.change(app, |ledger| ledger.install_failed(&version, reason.into(), None));
     }
     let mut done = 0u64;
     let progress = |chunk: usize, total: Option<u64>| {
@@ -289,8 +308,8 @@ pub async fn install(app: &AppHandle, bundle: &Path, paths: Paths, engine: Engin
     let archive = match update.download(progress, || {}).await {
         Ok(archive) => archive,
         Err(err) => {
-            crate::log_detail(app, &format!("Updates: couldn't download {version}: {err}"));
-            return updates.change(app, |ledger| ledger.install_failed(&version, failure(&err).into()));
+            let (shown, problem) = logged(app, &err, &format!("couldn't download {version}"));
+            return updates.change(app, |ledger| ledger.install_failed(&version, shown, problem));
         }
     };
     let prepared = {
@@ -304,10 +323,10 @@ pub async fn install(app: &AppHandle, bundle: &Path, paths: Paths, engine: Engin
     let archive = match prepared {
         Ok((Ok(()), archive)) => archive,
         Ok((Err(None), _)) => return, // quitting
-        Ok((Err(Some(error)), _)) => return updates.change(app, |ledger| ledger.install_failed(&version, error)),
+        Ok((Err(Some(error)), _)) => return updates.change(app, |ledger| ledger.install_failed(&version, error, None)),
         Err(err) => {
             crate::log_detail(app, &format!("Updates: preparing {version} stopped: {err}"));
-            return updates.change(app, |ledger| ledger.install_failed(&version, "Preparing the speech engine stopped unexpectedly. Try again.".into()));
+            return updates.change(app, |ledger| ledger.install_failed(&version, "Preparing the speech engine stopped unexpectedly. Try again.".into(), None));
         }
     };
     // Marked busy before looking at `quitting`, so a quit either stops the install here or waits for it to end: the
@@ -325,8 +344,8 @@ pub async fn install(app: &AppHandle, bundle: &Path, paths: Paths, engine: Engin
             }
         }
         Err(err) => {
-            crate::log_detail(app, &format!("Updates: couldn't install {version}: {err}"));
-            updates.change(app, |ledger| ledger.install_failed(&version, failure(&err).into()));
+            let (shown, problem) = logged(app, &err, &format!("couldn't install {version}"));
+            updates.change(app, |ledger| ledger.install_failed(&version, shown, problem));
         }
     }
 }
diff --git a/apps/desktop/src/reading/plain.ts b/apps/desktop/src/reading/plain.ts
index 4990ae7..0b46014 100644
--- a/apps/desktop/src/reading/plain.ts
+++ b/apps/desktop/src/reading/plain.ts
@@ -2,6 +2,7 @@
 // and its own words (the engine's, the audio element's: addresses, error codes, Python's exceptions) go to the log.
 import type { CacheCleared, CacheStats } from "@voisynk/browser";
 import type { AudioPort, SpeechEngine } from "@voisynk/core";
+import type { ProblemKind } from "../tauri";
 
 export const SPEECH_FAILED = "The speech engine couldn't read this. Try again.";
 export const VOICES_FAILED = "Couldn't get the voices. Try again.";
@@ -9,8 +10,9 @@ export const PLAY_FAILED = "Couldn't play the speech. Try again.";
 export const CACHE_READ_FAILED = "Couldn't read the speech cache. Try again.";
 export const CACHE_CLEAR_FAILED = "Couldn't clear the speech cache. Try again.";
 
-/** Where a failure's own words go: the engine log. */
-export type Log = (detail: string) => void;
+/** Where a failure goes: its own words (`detail`) to the engine log, as a problem of `kind` that may be reported, which
+ * the window shows as `shown`. Each of these failures shouldn't happen, so each can be reported. */
+export type Log = (kind: ProblemKind, shown: string, detail: string) => void;
 
 /** An error's own words. */
 function said(err: unknown): string {
@@ -18,17 +20,17 @@ function said(err: unknown): string {
 }
 
 /**
- * `work`, failing with `shown` in place of its own words, which go to `log` after `what`. A load a newer one
- * replaced (an AbortError) and the messages in `keep` (plain already, like an engine that isn't answering) pass
- * through as they are.
+ * `work`, failing with `shown` in place of its own words, which go to `log` after `what`, as a problem of `kind`. A
+ * load a newer one replaced (an AbortError) and the messages in `keep` (plain already, like an engine that isn't
+ * answering) pass through as they are.
  */
-async function plainly<T>(work: () => Promise<T>, shown: string, what: string, log: Log, keep: string[]): Promise<T> {
+async function plainly<T>(work: () => Promise<T>, shown: string, kind: ProblemKind, what: string, log: Log, keep: string[]): Promise<T> {
   try {
     return await work();
   } catch (err) {
     if (err instanceof DOMException && err.name === "AbortError") throw err;
     if (keep.includes(said(err))) throw err;
-    log(`${what}: ${said(err)}`);
+    log(kind, shown, `${what}: ${said(err)}`);
     throw new Error(shown, { cause: err });
   }
 }
@@ -36,18 +38,18 @@ async function plainly<T>(work: () => Promise<T>, shown: string, what: string, l
 /** `engine`, its failures in plain words. `keep`: messages already plain, passed through. */
 export function plainEngine(engine: SpeechEngine, log: Log, keep: string[] = []): SpeechEngine {
   return {
-    voices: () => plainly(() => engine.voices(), VOICES_FAILED, "Couldn't get the voices", log, keep),
+    voices: () => plainly(() => engine.voices(), VOICES_FAILED, "voices", "Couldn't get the voices", log, keep),
     synthesize: (request) =>
-      plainly(() => engine.synthesize(request), SPEECH_FAILED, "The speech engine couldn't read a piece of text", log, keep),
+      plainly(() => engine.synthesize(request), SPEECH_FAILED, "engine-read", "The speech engine couldn't read a piece of text", log, keep),
   };
 }
 
 /** `audio`, its failures in plain words. */
 export function plainAudio(audio: AudioPort, log: Log): AudioPort {
   return {
-    load: (source) => plainly(() => audio.load(source), PLAY_FAILED, "Couldn't load the speech", log, []),
+    load: (source) => plainly(() => audio.load(source), PLAY_FAILED, "audio-play", "Couldn't load the speech", log, []),
     preload: (source) => audio.preload(source),
-    play: () => plainly(() => audio.play(), PLAY_FAILED, "Couldn't play the speech", log, []),
+    play: () => plainly(() => audio.play(), PLAY_FAILED, "audio-play", "Couldn't play the speech", log, []),
     pause: () => audio.pause(),
     seek: (seconds) => audio.seek(seconds),
     currentTime: () => audio.currentTime(),
@@ -55,7 +57,7 @@ export function plainAudio(audio: AudioPort, log: Log): AudioPort {
     onEvent: (listener) =>
       audio.onEvent((event) => {
         if (event.type !== "error") return listener(event);
-        log(`Couldn't play the speech: ${event.message}`);
+        log("audio-play", PLAY_FAILED, `Couldn't play the speech: ${event.message}`);
         listener({ type: "error", message: PLAY_FAILED });
       }),
   };
@@ -70,7 +72,7 @@ interface Cache {
 /** `cache`, its failures in plain words. `keep`: messages already plain, passed through. */
 export function plainCache(cache: Cache, log: Log, keep: string[] = []): Cache {
   return {
-    stats: () => plainly(() => cache.stats(), CACHE_READ_FAILED, "Couldn't read the speech cache", log, keep),
-    clear: () => plainly(() => cache.clear(), CACHE_CLEAR_FAILED, "Couldn't clear the speech cache", log, keep),
+    stats: () => plainly(() => cache.stats(), CACHE_READ_FAILED, "cache-read", "Couldn't read the speech cache", log, keep),
+    clear: () => plainly(() => cache.clear(), CACHE_CLEAR_FAILED, "cache-clear", "Couldn't clear the speech cache", log, keep),
   };
 }
diff --git a/apps/desktop/src/reading/useReading.ts b/apps/desktop/src/reading/useReading.ts
index 07380a8..d56a6df 100644
--- a/apps/desktop/src/reading/useReading.ts
+++ b/apps/desktop/src/reading/useReading.ts
@@ -12,7 +12,7 @@ import {
   type SpeechEngine,
 } from "@voisynk/core";
 import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
-import { commands, logDetail, message, type EngineStatus, type Settings } from "../tauri";
+import { commands, message, problemLog, type EngineStatus, type Settings } from "../tauri";
 import { engineRestarted, readingHeader, voiceChange } from "./logbook";
 import { plainAudio, plainEngine } from "./plain";
 import { UNREACHABLE } from "./statusLine";
@@ -56,7 +56,7 @@ export interface Reading {
  * settings. Starting to play here pauses every other window (one reading at a time).
  */
 export function useReading(): Reading {
-  const reader = useMemo(() => createReader(plainAudio(createHtmlAudio(new Audio()), logDetail)), []);
+  const reader = useMemo(() => createReader(plainAudio(createHtmlAudio(new Audio()), problemLog())), []);
   const [state, setState] = useState(reader.getState());
   const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
   const [settings, setSettings] = useState<Settings | null>(null);
@@ -77,7 +77,7 @@ export function useReading(): Reading {
   // A client per engine run: the engine picks a new port each time it starts, so a restart means a new URL.
   const url = engine.state === "ready" ? engine.url : null;
   const client: SpeechEngine | null = useMemo(
-    () => (url ? plainEngine(createHttpEngine(`${url}/api`, { unreachable: UNREACHABLE }), logDetail, [UNREACHABLE]) : null),
+    () => (url ? plainEngine(createHttpEngine(`${url}/api`, { unreachable: UNREACHABLE }), problemLog(), [UNREACHABLE]) : null),
     [url],
   );
 
diff --git a/apps/desktop/src/settings/CacheRow.tsx b/apps/desktop/src/settings/CacheRow.tsx
index c30a391..65e994b 100644
--- a/apps/desktop/src/settings/CacheRow.tsx
+++ b/apps/desktop/src/settings/CacheRow.tsx
@@ -1,7 +1,7 @@
 import { createHttpCache, type CacheCleared } from "@voisynk/browser";
 import { useEffect, useMemo, useRef, useState } from "react";
 import { plainCache } from "../reading/plain";
-import { logDetail, message, type EngineStatus } from "../tauri";
+import { message, problemLog, type EngineStatus } from "../tauri";
 import { cacheSummary, type CacheState } from "./cache";
 
 // Not the reading windows' UNREACHABLE: there, Restart is below the message; in Settings it is above this row.
@@ -11,7 +11,7 @@ const CACHE_UNREACHABLE = "The speech engine isn't answering. Restart it above."
 export function CacheRow({ engine }: { engine: EngineStatus }) {
   const url = engine.state === "ready" ? engine.url : null;
   const cache = useMemo(
-    () => (url ? plainCache(createHttpCache(`${url}/api`, { unreachable: CACHE_UNREACHABLE }), logDetail, [CACHE_UNREACHABLE]) : null),
+    () => (url ? plainCache(createHttpCache(`${url}/api`, { unreachable: CACHE_UNREACHABLE }), problemLog(), [CACHE_UNREACHABLE]) : null),
     [url],
   );
   const [state, setState] = useState<CacheState>({ state: "unavailable" });
diff --git a/apps/desktop/src/settings/SettingsWindow.tsx b/apps/desktop/src/settings/SettingsWindow.tsx
index 1733438..363e04b 100644
--- a/apps/desktop/src/settings/SettingsWindow.tsx
+++ b/apps/desktop/src/settings/SettingsWindow.tsx
@@ -5,7 +5,7 @@ import { engineSummary } from "../reading/setup";
 import { settingsActions, waitingForInternet } from "../reading/statusLine";
 import {
   commands,
-  logDetail,
+  logProblem,
   message,
   type EngineStatus,
   type HighlightSettings,
@@ -63,8 +63,9 @@ export function SettingsWindow() {
     // An event heard is at least as new as the first fetch's answer, which then mustn't overwrite it.
     let heard = false;
     commands.getSettings().then(show, (err) => {
-      logDetail(`Couldn't load the settings: ${message(err)}`);
-      setProblem("Couldn't load the settings. Try again.");
+      const shown = "Couldn't load the settings. Try again.";
+      void logProblem("settings-load", shown, `Couldn't load the settings: ${message(err)}`);
+      setProblem(shown);
     });
     const stops = [
       listen<Settings>("settings-changed", (event) => show(event.payload)),
diff --git a/apps/desktop/src/tauri.ts b/apps/desktop/src/tauri.ts
index 6a448c1..01f1142 100644
--- a/apps/desktop/src/tauri.ts
+++ b/apps/desktop/src/tauri.ts
@@ -1,19 +1,44 @@
 // The app's side of the window ↔ app boundary: typed wrappers for the commands and events in src-tauri/src/lib.rs.
 import { invoke } from "@tauri-apps/api/core";
+import type { Log } from "./reading/plain";
 
 /** Setup's steps: installing the engine's Python environment, then downloading its files. */
 export type SetupStep = "environment" | "files";
 
+/** What a reportable problem is (report.rs Kind): it groups reports. Only failures that shouldn't happen have one. */
+export type ProblemKind =
+  | "engine-stopped"
+  | "engine-start"
+  | "engine-setup"
+  | "engine-remove-old"
+  | "missing-part"
+  | "engine-read"
+  | "audio-play"
+  | "cache-read"
+  | "cache-clear"
+  | "voices"
+  | "voice-download"
+  | "update-verify"
+  | "update-get"
+  | "helper-selection"
+  | "helper-screen"
+  | "helper-permissions"
+  | "settings-load"
+  | "voice-status"
+  | "launch-at-login"
+  | "crash";
+
+/** A failure carries the problem it was logged as (`problem`), when it can be reported; null: no Report button. */
 export type EngineStatus =
   /** Setting the engine up; for the files, `done` of `total` bytes. `update`: an earlier install existed. */
   | { state: "installing"; step: SetupStep; done: number; total: number; update: boolean }
-  | { state: "installFailed"; error: string }
+  | { state: "installFailed"; error: string; problem?: number | null }
   /** Setup couldn't reach the internet: it runs again by itself once the Mac is online. */
   | { state: "waitingForInternet"; update: boolean }
   | { state: "starting" }
   | { state: "ready"; url: string }
   | { state: "stopped" }
-  | { state: "failed"; error: string };
+  | { state: "failed"; error: string; problem?: number | null };
 
 export interface Shortcuts {
   readSelection: string;
@@ -63,8 +88,8 @@ export type UpdateState =
   | { state: "preparing"; version: string }
   /** Installed: Voisynk restarts when no window is reading aloud. */
   | { state: "waitingForReading"; version: string }
-  /** `version`: the update being installed when it failed; null for a failed check. */
-  | { state: "failed"; error: string; version: string | null };
+  /** `version`: the update being installed when it failed; null for a failed check. `problem`: as for EngineStatus. */
+  | { state: "failed"; error: string; version: string | null; problem?: number | null };
 
 /** Core's Range in the copied text, as the highlight in the app takes it. */
 export interface Span {
@@ -93,8 +118,11 @@ export interface Permissions {
   screenRecording: boolean;
 }
 
-/** Why the macOS helper gave no result: a missing permission (code "accessibility" or "screen-recording"), or a failure. */
-export type HelperError = { kind: "permission"; code: string; error: string } | { kind: "failed"; error: string };
+/** Why the macOS helper gave no result: a missing permission (code "accessibility" or "screen-recording"), or a failure,
+ * with the problem it was logged as (`problem`, as for EngineStatus). */
+export type HelperError = ({ kind: "permission"; code: string; error: string } | { kind: "failed"; error: string }) & {
+  problem?: number | null;
+};
 
 /** Text for the panel to read ("read" event). */
 export interface ReadPayload {
@@ -129,8 +157,10 @@ export const commands = {
   /** Opens the engine log in Console. */
   showLog: () => invoke<void>("show_log"),
   logNote: (text: string) => invoke<void>("log_note", { text }),
+  /** Logs a failure that shouldn't happen: its id, or null in a build that can't report. */
+  logProblem: (kind: ProblemKind, shown: string, detail: string) => invoke<number | null>("log_problem", { kind, shown, detail }),
   getSettings: () => invoke<Settings>("get_settings"),
-  /** Rejects with a message when a change couldn't be applied; "settings-changed" then carries what was saved. */
+  /** Rejects with { error, problem } when a change couldn't be applied; "settings-changed" then carries what was saved. */
   updateSettings: (next: Settings) => invoke<Settings>("update_settings", { next }),
   permissions: () => invoke<Permissions>("permissions"),
   openPermissionSettings: (code: string) => invoke<void>("open_permission_settings", { code }),
@@ -158,6 +188,24 @@ export function logDetail(detail: string): void {
   void commands.logNote(`── ${detail} ──`).catch(() => {});
 }
 
+/** A failure that shouldn't happen, shown as `shown`: its own words go to the engine log, as logDetail's do, and it's
+ * kept as a problem of `kind` that may be reported. Resolves to its id, or null (a build that can't report). */
+export function logProblem(kind: ProblemKind, shown: string, detail: string): Promise<number | null> {
+  return commands.logProblem(kind, shown, detail).catch(() => null);
+}
+
+/** The Log plain.ts's wrappers take, for a window: each failure is logged as a problem (logProblem), and `onProblem` is
+ * given what was shown with the problem's id once it's known. */
+export function problemLog(onProblem: (shown: string, problem: number | null) => void = () => {}): Log {
+  return (kind, shown, detail) => void logProblem(kind, shown, detail).then((problem) => onProblem(shown, problem));
+}
+
+/** The problem a rejected command's error carries (a helper failure, a refused setting), or null. */
+export function problemOf(err: unknown): number | null {
+  if (err && typeof err === "object" && "problem" in err && typeof err.problem === "number") return err.problem;
+  return null;
+}
+
 /** A readable message for anything thrown, including the helper's and commands' error objects. */
 export function message(err: unknown): string {
   if (err instanceof Error) return err.message;
diff --git a/apps/desktop/src/welcome/Welcome.tsx b/apps/desktop/src/welcome/Welcome.tsx
index c70bf4d..300e2bd 100644
--- a/apps/desktop/src/welcome/Welcome.tsx
+++ b/apps/desktop/src/welcome/Welcome.tsx
@@ -6,7 +6,7 @@ import { setupCount, welcomeLine } from "../reading/setup";
 import { engineActions } from "../reading/statusLine";
 import { shortcutLabel } from "../settings/accelerator";
 import { PermissionList } from "../settings/PermissionList";
-import { commands, logDetail, message, type EngineStatus, type Settings } from "../tauri";
+import { commands, logProblem, message, type EngineStatus, type Settings } from "../tauri";
 
 /** The first launch: the voice being set up, and the two permissions to grant meanwhile. */
 export function Welcome() {
@@ -32,14 +32,16 @@ export function Welcome() {
       .then(() => commands.engineStatus())
       .then((status) => live && !heard && setEngine(status))
       .catch((err) => {
-        logDetail(`Couldn't get the voice's status: ${message(err)}`);
-        if (live) setStatusProblem("Couldn't get the voice's status. Try again.");
+        const shown = "Couldn't get the voice's status. Try again.";
+        void logProblem("voice-status", shown, `Couldn't get the voice's status: ${message(err)}`);
+        if (live) setStatusProblem(shown);
       });
     commands.getSettings().then(
       (saved) => live && setSettings(saved),
       (err) => {
-        logDetail(`Couldn't load the settings: ${message(err)}`);
-        if (live) setSettingsProblem("Couldn't load the settings. Try again.");
+        const shown = "Couldn't load the settings. Try again.";
+        void logProblem("settings-load", shown, `Couldn't load the settings: ${message(err)}`);
+        if (live) setSettingsProblem(shown);
       },
     );
     return () => {
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result"`
Expected: `ok. 159 passed`; clippy and the build without warnings.
Run: `cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok`
Expected: `Tests  97 passed (97)`, `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/engine.rs apps/desktop/src-tauri/src/updates.rs apps/desktop/src-tauri/src/lib.rs apps/desktop/src-tauri/src/report.rs apps/desktop/src-tauri/build.rs apps/desktop/src-tauri/capabilities/panel.json apps/desktop/src-tauri/capabilities/reader.json apps/desktop/src-tauri/capabilities/settings.json apps/desktop/src-tauri/capabilities/welcome.json apps/desktop/src/tauri.ts apps/desktop/src/reading/plain.ts apps/desktop/src/reading/plain.test.ts apps/desktop/src/reading/useReading.ts apps/desktop/src/settings/CacheRow.tsx apps/desktop/src/settings/SettingsWindow.tsx apps/desktop/src/welcome/Welcome.tsx
git commit -m "feat(desktop): failures that shouldn't happen are logged as problems, and what shows them carries their ids"
```

---

### Task 6: The Report button and the report window

**Files:** Create `apps/desktop/report.html`, `src/report/report.ts`, `report.test.ts`, `ReportWindow.tsx`, `ReportButton.tsx`, `main.tsx`, `src-tauri/capabilities/report.json`. Modify `src-tauri/src/lib.rs`, `build.rs`, `capabilities/{panel,reader,settings,welcome}.json`, `vite.config.ts`, `src/app.css`, `src/tauri.ts`, `reading/statusLine.ts`, `statusLine.test.ts`, `EngineActions.tsx`, `ReadingView.tsx`, `useReading.ts`, `settings/SettingsWindow.tsx`, `CacheRow.tsx`, `UpdatesSection.tsx`, `PermissionList.tsx`, `welcome/Welcome.tsx`, `panel/Panel.tsx`.

The window (`report`, 440 × 420, not resizable) is made hidden at launch like Settings, and closing it hides it. `open_report` shows it for a problem and tells it ("report-open"), replacing whatever it showed; it also asks `report_preview(null)` when it loads. Send stores the report (`send_report`), and "report-sent" takes that problem's Report buttons away in every window.

- [ ] **Step 1: The tests** (Report offered for an engine failure with a problem, and for the reading's failure while the line shows it, never for one without; the report text with the note at its end, as `report.rs` makes it; the note's 1,000 characters; "Report sent. Thank you." once stored, offline included, and closing after 2 s; "Couldn't send the report. Try again."; Not now for a crash; too old; the report window's capability; `open_report` allowed for the panel, the reader, Settings and Welcome; the preview's JSON)

```diff
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index f264cca..3e7cb6c 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -1280,7 +1280,7 @@ mod tests {
 
     #[test]
     fn each_window_may_call_only_the_commands_it_uses() {
-        let reading = ["engine_status", "get_settings", "log_note", "log_problem", "repair_engine", "restart_engine", "show_log", "update_settings"];
+        let reading = ["engine_status", "get_settings", "log_note", "log_problem", "open_report", "repair_engine", "restart_engine", "show_log", "update_settings"];
         let with = |extra: &[&str]| {
             let mut all: Vec<String> = reading.iter().chain(extra).map(|c| c.to_string()).collect();
             all.sort();
@@ -1291,6 +1291,7 @@ mod tests {
         let picker = include_str!("../capabilities/picker.json");
         let settings = include_str!("../capabilities/settings.json");
         let welcome = include_str!("../capabilities/welcome.json");
+        let report = include_str!("../capabilities/report.json");
         assert_eq!(allowed(panel), with(&["fit_panel", "highlight_end", "highlight_word", "open_permission_settings", "set_playing"]));
         assert_eq!(allowed(reader), with(&["open_text_file", "set_playing"]));
         assert_eq!(allowed(picker), ["picker_done"]);
@@ -1304,6 +1305,7 @@ mod tests {
                 "log_note",
                 "log_problem",
                 "open_permission_settings",
+                "open_report",
                 "permissions",
                 "repair_engine",
                 "restart_engine",
@@ -1314,11 +1316,24 @@ mod tests {
         );
         assert_eq!(
             allowed(welcome),
-            ["engine_status", "get_settings", "log_note", "log_problem", "open_permission_settings", "permissions", "repair_engine", "restart_engine", "show_log"]
+            [
+                "engine_status",
+                "get_settings",
+                "log_note",
+                "log_problem",
+                "open_permission_settings",
+                "open_report",
+                "permissions",
+                "repair_engine",
+                "restart_engine",
+                "show_log"
+            ]
         );
+        assert_eq!(allowed(report), ["report_preview", "send_report"]);
 
         assert_eq!(window_permissions(panel), ["core:window:allow-hide", "core:window:allow-start-dragging"]);
         assert_eq!(window_permissions(welcome), ["core:window:allow-hide"]);
+        assert_eq!(window_permissions(report), ["core:window:allow-hide"]);
         for none in [reader, picker, settings] {
             assert!(window_permissions(none).is_empty());
         }
@@ -1335,7 +1350,7 @@ mod tests {
                 commands.push(name);
             }
         }
-        assert_eq!(commands.len(), 21, "found: {commands:?}");
+        assert_eq!(commands.len(), 22, "found: {commands:?}");
         let build = include_str!("../build.rs");
         for name in commands {
             assert!(build.contains(&format!("\"{name}\",")), "{name} is not declared in build.rs");
@@ -1380,6 +1395,9 @@ mod tests {
         let missing = HelperFailure { error: HelperError::Permission { code: "accessibility".into(), error: "Needs Accessibility.".into() }, problem: None };
         let json = serde_json::json!({ "kind": "permission", "code": "accessibility", "error": "Needs Accessibility.", "problem": null });
         assert_eq!(serde_json::to_value(missing).unwrap(), json);
+        let preview = Preview::Shown { problem: 4, message: "Voisynk quit unexpectedly last time.".into(), text: "…".into(), crash: true };
+        let json = serde_json::json!({ "state": "shown", "problem": 4, "message": "Voisynk quit unexpectedly last time.", "text": "…", "crash": true });
+        assert_eq!(serde_json::to_value(preview).unwrap(), json);
         let refused = Refusal { error: "Couldn't change launch at login. Try again.".into(), problem: Some(2) };
         assert_eq!(serde_json::to_value(refused).unwrap(), serde_json::json!({ "error": "Couldn't change launch at login. Try again.", "problem": 2 }));
     }
diff --git a/apps/desktop/src/reading/statusLine.test.ts b/apps/desktop/src/reading/statusLine.test.ts
index 31ac41f..a89cccf 100644
--- a/apps/desktop/src/reading/statusLine.test.ts
+++ b/apps/desktop/src/reading/statusLine.test.ts
@@ -1,5 +1,5 @@
 import { describe, expect, it } from "vitest";
-import { engineActions, settingsActions, statusLine, UNREACHABLE } from "./statusLine";
+import { engineActions, reportFor, settingsActions, statusLine, UNREACHABLE } from "./statusLine";
 
 const ready = { state: "ready", url: "http://127.0.0.1:9000" } as const;
 const fine = { engine: ready, error: null, state: { error: null } };
@@ -87,3 +87,31 @@ describe("settingsActions", () => {
     expect(settingsActions({ state: "installing", step: "files", done: 1, total: 2, update: false })).toEqual(["log"]);
   });
 });
+
+describe("Report", () => {
+  it("is offered for an engine failure that was logged as a problem, and not for one that wasn't", () => {
+    const failed = { state: "failed", error: "The speech engine stopped unexpectedly.", problem: 3 } as const;
+    expect(engineActions({ ...fine, engine: failed })).toEqual(["restart", "repair", "report"]);
+    expect(reportFor({ ...fine, engine: failed })).toBe(3);
+    const setup = { state: "installFailed", error: "Couldn't set up the speech engine. Try again.", problem: 2 } as const;
+    expect(engineActions({ ...fine, engine: setup })).toEqual(["retry", "report"]);
+    const offline = { state: "installFailed", error: "Couldn't download the voice. Check your internet connection.", problem: null } as const;
+    expect(engineActions({ ...fine, engine: offline })).toEqual(["retry"]);
+    expect(reportFor({ ...fine, engine: offline })).toBeNull();
+    expect(settingsActions(failed)).toEqual(["restart", "repair", "log", "report"]);
+    expect(settingsActions(setup)).toEqual(["retry", "log", "report"]);
+    expect(settingsActions(offline)).toEqual(["retry", "log"]);
+  });
+
+  it("is offered for the reading's failure while the line shows it", () => {
+    const problem = { shown: "The speech engine couldn't read this. Try again.", problem: 7 };
+    expect(engineActions({ ...fine, state: { error: problem.shown }, problem })).toEqual(["report"]);
+    expect(reportFor({ ...fine, error: "Couldn't get the voices. Try again.", problem: { shown: "Couldn't get the voices. Try again.", problem: 8 } })).toBe(8);
+    // Another line now, or a problem that can't be reported (a build without the Sentry key).
+    expect(reportFor({ ...fine, error: "Nothing to read.", problem })).toBeNull();
+    expect(reportFor({ ...fine, problem })).toBeNull();
+    expect(reportFor({ ...fine, state: { error: problem.shown }, problem: { ...problem, problem: null } })).toBeNull();
+    // The engine's state comes first, as on the line.
+    expect(reportFor({ ...fine, engine: { state: "stopped" }, state: { error: problem.shown }, problem })).toBeNull();
+  });
+});
diff --git a/apps/desktop/src/report/report.test.ts b/apps/desktop/src/report/report.test.ts
new file mode 100644
index 0000000..aaeea53
--- /dev/null
+++ b/apps/desktop/src/report/report.test.ts
@@ -0,0 +1,56 @@
+import { describe, expect, it } from "vitest";
+import type { Preview } from "../tauri";
+import { buttons, CLOSE_AFTER, NOTE_LIMIT, opened, reportText, send, SENT, typed } from "./report";
+
+const text = "The speech engine stopped unexpectedly.\n\nVoisynk 0.2.0 · macOS 15.6.1 · Mac15,3 (Apple M3)\n\n── The log before it (2 lines) ──\na\nb";
+const shown: Preview = { state: "shown", problem: 4, message: "The speech engine stopped unexpectedly.", text, crash: false };
+
+describe("reportText", () => {
+  it("shows the report as it will be sent, with the note at its end once there is one (as report.rs does)", () => {
+    expect(reportText(text, "")).toBe(text);
+    expect(reportText(text, "  \n ")).toBe(text);
+    expect(reportText(text, "  It stopped after I switched voices.\n")).toBe(`${text}\n\n── Your note ──\nIt stopped after I switched voices.`);
+  });
+});
+
+describe("the report window", () => {
+  it("opens on the problem's message, with an empty note, and Cancel and Send", () => {
+    const view = opened(shown);
+    expect(view).toEqual({ state: "open", problem: 4, message: shown.message, text, crash: false, note: "", error: null, sending: false });
+    expect(buttons(view)).toEqual({ dismiss: "Cancel", send: true });
+  });
+
+  it("asks about a crash with Not now in place of Cancel", () => {
+    const view = opened({ ...shown, crash: true, message: "Voisynk quit unexpectedly last time." });
+    expect(buttons(view)).toEqual({ dismiss: "Not now", send: true });
+  });
+
+  it("takes a note of up to 1,000 characters, and shows it at the end of what will be sent as it's typed", () => {
+    const view = typed(opened(shown), "After a voice change.");
+    expect(view.state === "open" && reportText(view.text, view.note)).toBe(`${text}\n\n── Your note ──\nAfter a voice change.`);
+    const long = typed(opened(shown), "é".repeat(1500));
+    expect(long.state === "open" && [...long.note].length).toBe(NOTE_LIMIT);
+    expect(NOTE_LIMIT).toBe(1000);
+  });
+
+  it("says Report sent. Thank you. once the report is stored, online or not, and closes 2 s later", async () => {
+    const asked: [number, string][] = [];
+    const view = await send(typed(opened(shown), "Note."), async (problem, note) => void asked.push([problem, note]));
+    expect(view).toEqual({ state: "sent" });
+    expect(asked).toEqual([[4, "Note."]]);
+    expect(SENT).toBe("Report sent. Thank you.");
+    expect(CLOSE_AFTER).toBe(2000);
+  });
+
+  it("says so when the report couldn't be stored, and Send can be pressed again", async () => {
+    const view = await send(opened(shown), () => Promise.reject("Couldn't send the report. Try again."));
+    expect(view).toMatchObject({ state: "open", error: "Couldn't send the report. Try again.", sending: false });
+    expect(buttons(view).send).toBe(true);
+  });
+
+  it("says a problem is too old to report, with nothing to send", () => {
+    const view = opened({ state: "tooOld", message: "This problem is too old to report. If it happens again, report it then." });
+    expect(view).toEqual({ state: "tooOld", message: "This problem is too old to report. If it happens again, report it then." });
+    expect(buttons(view)).toEqual({ dismiss: "Cancel", send: false });
+  });
+});
```

- [ ] **Step 2: Run the tests: they fail**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep -E "^error" | head -3`
Expected: ``couldn't read `src/../capabilities/report.json` `` and ``variant `Preview::Shown` has no field named `crash` ``.
Run: `cd apps/desktop && npx vitest run 2>&1 | grep -E "Test Files|Tests "`
Expected: `Test Files  2 failed | 12 passed (14)` and `Tests  2 failed | 97 passed (99)`.

- [ ] **Step 3: The code**

```diff
diff --git a/apps/desktop/report.html b/apps/desktop/report.html
new file mode 100644
index 0000000..3fd02e1
--- /dev/null
+++ b/apps/desktop/report.html
@@ -0,0 +1,13 @@
+<!doctype html>
+<html lang="en">
+  <head>
+    <meta charset="UTF-8" />
+    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
+    <title>Report this problem</title>
+    <link rel="stylesheet" href="/src/app.css" />
+  </head>
+  <body class="settings">
+    <div id="root"></div>
+    <script type="module" src="/src/report/main.tsx"></script>
+  </body>
+</html>
diff --git a/apps/desktop/src-tauri/build.rs b/apps/desktop/src-tauri/build.rs
index 2af7371..1ffacc7 100644
--- a/apps/desktop/src-tauri/build.rs
+++ b/apps/desktop/src-tauri/build.rs
@@ -9,6 +9,7 @@ const COMMANDS: &[&str] = &[
     "log_problem",
     "report_preview",
     "send_report",
+    "open_report",
     "get_settings",
     "update_settings",
     "permissions",
diff --git a/apps/desktop/src-tauri/capabilities/panel.json b/apps/desktop/src-tauri/capabilities/panel.json
index 7c26518..7147701 100644
--- a/apps/desktop/src-tauri/capabilities/panel.json
+++ b/apps/desktop/src-tauri/capabilities/panel.json
@@ -15,6 +15,7 @@
     "allow-show-log",
     "allow-log-note",
     "allow-log-problem",
+    "allow-open-report",
     "allow-get-settings",
     "allow-update-settings",
     "allow-open-permission-settings",
diff --git a/apps/desktop/src-tauri/capabilities/reader.json b/apps/desktop/src-tauri/capabilities/reader.json
index 71f9715..7d80e40 100644
--- a/apps/desktop/src-tauri/capabilities/reader.json
+++ b/apps/desktop/src-tauri/capabilities/reader.json
@@ -13,6 +13,7 @@
     "allow-show-log",
     "allow-log-note",
     "allow-log-problem",
+    "allow-open-report",
     "allow-get-settings",
     "allow-update-settings",
     "allow-open-text-file",
diff --git a/apps/desktop/src-tauri/capabilities/report.json b/apps/desktop/src-tauri/capabilities/report.json
new file mode 100644
index 0000000..8d98734
--- /dev/null
+++ b/apps/desktop/src-tauri/capabilities/report.json
@@ -0,0 +1,14 @@
+{
+  "$schema": "../gen/schemas/desktop-schema.json",
+  "identifier": "report",
+  "description": "The report window: shows a problem's report as it will be sent, and sends it.",
+  "windows": [
+    "report"
+  ],
+  "permissions": [
+    "core:default",
+    "core:window:allow-hide",
+    "allow-report-preview",
+    "allow-send-report"
+  ]
+}
diff --git a/apps/desktop/src-tauri/capabilities/settings.json b/apps/desktop/src-tauri/capabilities/settings.json
index 587a66b..a381eb0 100644
--- a/apps/desktop/src-tauri/capabilities/settings.json
+++ b/apps/desktop/src-tauri/capabilities/settings.json
@@ -13,6 +13,7 @@
     "allow-show-log",
     "allow-log-note",
     "allow-log-problem",
+    "allow-open-report",
     "allow-get-settings",
     "allow-update-settings",
     "allow-permissions",
diff --git a/apps/desktop/src-tauri/capabilities/welcome.json b/apps/desktop/src-tauri/capabilities/welcome.json
index faef426..1cca12d 100644
--- a/apps/desktop/src-tauri/capabilities/welcome.json
+++ b/apps/desktop/src-tauri/capabilities/welcome.json
@@ -14,6 +14,7 @@
     "allow-show-log",
     "allow-log-note",
     "allow-log-problem",
+    "allow-open-report",
     "allow-get-settings",
     "allow-permissions",
     "allow-open-permission-settings"
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index 3e7cb6c..fff33fa 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -73,6 +73,8 @@ struct AppState {
     outbox: Outbox,
     sender: Option<report::Sender>,
     versions: OnceLock<Versions>,
+    /// The problem the report window shows.
+    report_open: Mutex<Option<ProblemId>>,
 }
 
 /// A reading under way (AppState.reading); dropping it, however the work ends, lets the next one start.
@@ -241,6 +243,12 @@ fn create_windows(app: &AppHandle) -> tauri::Result<()> {
         .resizable(false)
         .visible(false)
         .build()?;
+    WebviewWindowBuilder::new(app, "report", WebviewUrl::App("report.html".into()))
+        .title("Report this problem")
+        .inner_size(440.0, 420.0)
+        .resizable(false)
+        .visible(false)
+        .build()?;
     Ok(())
 }
 
@@ -673,23 +681,39 @@ fn versions(app: &AppHandle) -> Versions {
 }
 
 /// What the report window shows for a problem: the report as it will be sent (without the note, which the window adds
-/// as it's typed), or that it's too old.
+/// as it's typed; `crash`: it asks about the last run, with Not now), that it's too old, or nothing yet.
 #[derive(Serialize)]
 #[serde(tag = "state", rename_all = "camelCase")]
 enum Preview {
-    Shown { problem: ProblemId, message: String, text: String },
+    Shown { problem: ProblemId, message: String, text: String, crash: bool },
     TooOld { message: String },
+    Nothing,
 }
 
-/// The report for problem `problem`, as the report window shows it.
+/// The report for problem `problem` (None: the one the window was opened for), as the report window shows it.
 #[tauri::command(async)]
-fn report_preview(app: AppHandle, problem: ProblemId) -> Preview {
-    match app.state::<AppState>().reports.report(problem, &versions(&app)) {
-        Some(report) => Preview::Shown { problem, message: report.message.clone(), text: report.preview() },
+fn report_preview(app: AppHandle, problem: Option<ProblemId>) -> Preview {
+    let state = app.state::<AppState>();
+    let Some(problem) = problem.or(*state.report_open.lock().unwrap()) else { return Preview::Nothing };
+    match state.reports.report(problem, &versions(&app)) {
+        Some(report) => Preview::Shown { problem, message: report.message.clone(), text: report.preview(), crash: report.kind == Kind::Crash },
         None => Preview::TooOld { message: report::TOO_OLD.into() },
     }
 }
 
+/// Show the report window for problem `problem`, in place of whatever it showed.
+fn show_report(app: &AppHandle, problem: ProblemId) {
+    *app.state::<AppState>().report_open.lock().unwrap() = Some(problem);
+    let _ = app.emit_to("report", "report-open", problem);
+    show_and_focus(app, "report");
+}
+
+/// A Report button: the report window, for problem `problem`.
+#[tauri::command]
+fn open_report(app: AppHandle, problem: ProblemId) {
+    show_report(&app, problem);
+}
+
 /// Send the report for problem `problem` with the person's `note`: it's stored for the sender, which sends it now or
 /// once the Mac is online, and this returns at once. Err: what the window says (the reason goes to the log).
 #[tauri::command(async)]
@@ -700,6 +724,8 @@ fn send_report(app: AppHandle, problem: ProblemId, note: String) -> Result<(), S
             if let Some(sender) = &state.sender {
                 sender.wake();
             }
+            // Its Report buttons go away.
+            let _ = app.emit("report-sent", problem);
             Ok(())
         }
         Err(failure) => {
@@ -1112,6 +1138,7 @@ pub fn run() {
             log_problem,
             report_preview,
             send_report,
+            open_report,
             get_settings,
             update_settings,
             permissions,
@@ -1167,6 +1194,7 @@ pub fn run() {
                 outbox,
                 sender,
                 versions: OnceLock::new(),
+                report_open: Mutex::new(None),
             });
 
             for key in [&settings.shortcuts.read_selection, &settings.shortcuts.pick_from_screen] {
diff --git a/apps/desktop/src/app.css b/apps/desktop/src/app.css
index ec1494c..d328dad 100644
--- a/apps/desktop/src/app.css
+++ b/apps/desktop/src/app.css
@@ -97,3 +97,12 @@ body.picker { background: transparent; }
 .engine-actions { display: flex; gap: 8px; }
 .welcome-done { display: flex; justify-content: flex-end; margin-top: 18px; }
 button:disabled, button[aria-disabled="true"] { opacity: 0.5; cursor: default; }
+
+/* Report this problem */
+.report-page { display: flex; flex-direction: column; gap: 8px; height: 100vh; }
+.report-page .report-message { margin: 0; font-weight: 600; }
+.report-page textarea { width: 100%; min-height: 64px; background: var(--bg-soft); border: 1px solid var(--border); border-radius: 8px; padding: 6px 8px; resize: none; }
+.report-page details { min-height: 0; display: flex; flex-direction: column; }
+.report-page .report-text { margin: 6px 0 0; max-height: 150px; overflow: auto; white-space: pre-wrap; font-size: 11px; background: var(--bg-soft); border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; }
+.report-page p { margin: 0; }
+.report-buttons { display: flex; justify-content: flex-end; gap: 8px; margin-top: auto; }
diff --git a/apps/desktop/src/panel/Panel.tsx b/apps/desktop/src/panel/Panel.tsx
index 60a4ea3..aeb9355 100644
--- a/apps/desktop/src/panel/Panel.tsx
+++ b/apps/desktop/src/panel/Panel.tsx
@@ -4,6 +4,7 @@ import { useEffect, useEffectEvent, useRef, useState } from "react";
 import { highlightNote } from "../reading/logbook";
 import { ReadingView } from "../reading/ReadingView";
 import { useReading } from "../reading/useReading";
+import { ReportButton } from "../report/ReportButton";
 import { commands, type HelperError, type HighlightEvent, type ReadPayload } from "../tauri";
 import { closeAfterEnd, finish, onState, onTick, openFull, settle, shrink, start, type Highlight } from "./mode";
 
@@ -193,6 +194,7 @@ export function Panel() {
               Open Settings
             </button>
           )}
+          <ReportButton problem={problem.problem} />
         </p>
       )}
       {!notice && !problem && <ReadingView reading={reading} compact={bar} maxTextHeight={MAX_HEIGHT - 140} />}
diff --git a/apps/desktop/src/reading/EngineActions.tsx b/apps/desktop/src/reading/EngineActions.tsx
index 9afc553..b39f1ae 100644
--- a/apps/desktop/src/reading/EngineActions.tsx
+++ b/apps/desktop/src/reading/EngineActions.tsx
@@ -1,22 +1,27 @@
+import { ReportButton } from "../report/ReportButton";
 import { commands } from "../tauri";
 import type { EngineAction } from "./statusLine";
 
-const BUTTONS: Record<EngineAction, { label: string; run: () => Promise<void> }> = {
+const BUTTONS: Record<Exclude<EngineAction, "report">, { label: string; run: () => Promise<void> }> = {
   retry: { label: "Retry", run: commands.restartEngine },
   restart: { label: "Restart engine", run: commands.restartEngine },
   repair: { label: "Repair", run: commands.repairEngine },
   log: { label: "Show log", run: commands.showLog },
 };
 
-/** A button for each thing that can be done about the engine. */
-export function EngineActions({ actions }: { actions: EngineAction[] }) {
+/** A button for each thing that can be done about the engine; Report opens the report window for `problem`. */
+export function EngineActions({ actions, problem = null }: { actions: EngineAction[]; problem?: number | null }) {
   return (
     <>
-      {actions.map((action) => (
-        <button key={action} type="button" onClick={() => void BUTTONS[action].run()}>
-          {BUTTONS[action].label}
-        </button>
-      ))}
+      {actions.map((action) =>
+        action === "report" ? (
+          <ReportButton key={action} problem={problem} />
+        ) : (
+          <button key={action} type="button" onClick={() => void BUTTONS[action].run()}>
+            {BUTTONS[action].label}
+          </button>
+        ),
+      )}
     </>
   );
 }
diff --git a/apps/desktop/src/reading/ReadingView.tsx b/apps/desktop/src/reading/ReadingView.tsx
index d58724e..7ed716f 100644
--- a/apps/desktop/src/reading/ReadingView.tsx
+++ b/apps/desktop/src/reading/ReadingView.tsx
@@ -2,7 +2,7 @@ import { voiceLabel } from "@voisynk/browser";
 import type { Range as TextRange } from "@voisynk/core";
 import { useEffect, useRef, useState } from "react";
 import { EngineActions } from "./EngineActions";
-import { engineActions, statusLine } from "./statusLine";
+import { engineActions, reportFor, statusLine } from "./statusLine";
 import { caretAt, clickedOffset, wordAround } from "./text";
 import type { Reading } from "./useReading";
 
@@ -131,7 +131,7 @@ export function ReadingView({
         {status && (!compact || problem) && (
           <p className={`reading-status${problem ? " problem" : ""}`}>
             {status}
-            <EngineActions actions={engineActions(reading)} />
+            <EngineActions actions={engineActions(reading)} problem={reportFor(reading)} />
           </p>
         )}
       </div>
diff --git a/apps/desktop/src/reading/statusLine.ts b/apps/desktop/src/reading/statusLine.ts
index 863c6f7..f7b216d 100644
--- a/apps/desktop/src/reading/statusLine.ts
+++ b/apps/desktop/src/reading/statusLine.ts
@@ -12,11 +12,19 @@ export function waitingForInternet(update: boolean): string {
     : "Voisynk needs the internet to set up the speech engine. It finishes by itself when you're online.";
 }
 
-/** What can be done about the engine: retry its setup, restart it, repair it (install it again), or open its log. */
-export type EngineAction = "retry" | "restart" | "repair" | "log";
+/** What can be done about the engine: retry its setup, restart it, repair it (install it again), open its log, or
+ * report its problem. */
+export type EngineAction = "retry" | "restart" | "repair" | "log" | "report";
 
-/** What the status line looks at. */
-type Seen = Pick<Reading, "engine" | "error"> & { state: Pick<ReaderState, "error"> };
+/** A failure the window showed, in plain words, and the problem it was logged as (null: it can't be reported). */
+export interface Shown {
+  shown: string;
+  problem: number | null;
+}
+
+/** What the status line looks at: the engine, the reading's problems, and the reading's last failure that was logged as
+ * a problem (`problem`). */
+type Seen = Pick<Reading, "engine" | "error"> & { state: Pick<ReaderState, "error">; problem?: Shown | null };
 
 /** The status line: setup and problems (the engine first, then the text, then the Reader), else a word on a slow wait. */
 export function statusLine(reading: Seen, slow: boolean): string | null {
@@ -35,19 +43,33 @@ export function statusLine(reading: Seen, slow: boolean): string | null {
   return null;
 }
 
+/** The problem behind the status line, which Report sends: the engine's failure's, else the reading's last failure
+ * while the line shows it. Null when what's shown can't be reported. */
+export function reportFor({ engine, error, state, problem }: Seen): number | null {
+  if (engine.state === "installFailed" || engine.state === "failed") return engine.problem ?? null;
+  if (engine.state === "installing" || engine.state === "waitingForInternet" || engine.state === "stopped") return null;
+  const line = error ?? state.error;
+  return line !== null && problem?.shown === line ? problem.problem : null;
+}
+
 /** The buttons the status line offers (the panel's and Welcome's): for a failed setup or engine, a stopped engine, or one
- * that isn't answering. Never the log: its technical details are for Settings, which offers it. */
-export function engineActions({ engine, error, state }: Seen): EngineAction[] {
-  if (engine.state === "installFailed" || engine.state === "waitingForInternet") return ["retry"];
-  if (engine.state === "failed") return ["restart", "repair"];
+ * that isn't answering; Report for a failure that shouldn't happen. Never the log: its technical details are for
+ * Settings, which offers it. */
+export function engineActions(seen: Seen): EngineAction[] {
+  const { engine, error, state } = seen;
+  const report: EngineAction[] = reportFor(seen) === null ? [] : ["report"];
+  if (engine.state === "installFailed" || engine.state === "waitingForInternet") return ["retry", ...report];
+  if (engine.state === "failed") return ["restart", "repair", ...report];
   if (engine.state === "stopped" || error === UNREACHABLE || state.error === UNREACHABLE) return ["restart"];
-  return [];
+  return report;
 }
 
-/** The buttons Settings offers: a restart (Retry after a failed setup) and the log, only the log while setting up; Repair after a failure. */
+/** The buttons Settings offers: a restart (Retry after a failed setup) and the log, only the log while setting up; Repair
+ * after a failure, and Report when it can be reported. */
 export function settingsActions(engine: EngineStatus): EngineAction[] {
   if (engine.state === "installing") return ["log"]; // a restart would cancel the setup under way
-  if (engine.state === "installFailed" || engine.state === "waitingForInternet") return ["retry", "log"];
-  if (engine.state === "failed") return ["restart", "repair", "log"];
+  const report: EngineAction[] = (engine.state === "installFailed" || engine.state === "failed") && engine.problem != null ? ["report"] : [];
+  if (engine.state === "installFailed" || engine.state === "waitingForInternet") return ["retry", "log", ...report];
+  if (engine.state === "failed") return ["restart", "repair", "log", ...report];
   return ["restart", "log"];
 }
diff --git a/apps/desktop/src/reading/useReading.ts b/apps/desktop/src/reading/useReading.ts
index d56a6df..d9ca896 100644
--- a/apps/desktop/src/reading/useReading.ts
+++ b/apps/desktop/src/reading/useReading.ts
@@ -15,7 +15,7 @@ import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } fro
 import { commands, message, problemLog, type EngineStatus, type Settings } from "../tauri";
 import { engineRestarted, readingHeader, voiceChange } from "./logbook";
 import { plainAudio, plainEngine } from "./plain";
-import { UNREACHABLE } from "./statusLine";
+import { UNREACHABLE, type Shown } from "./statusLine";
 
 /** Text to read, how to read it, and where it came from (an app's name, "Clipboard", "Screen", …). */
 interface Choice {
@@ -41,6 +41,9 @@ export interface Reading {
   voices: string[];
   /** A problem with the text itself (e.g. "Nothing to read."), shown in the status line. */
   error: string | null;
+  /** The last failure of the engine, its audio or its voices that was logged as a problem: Report is offered while the
+   * status line shows it. */
+  problem: Shown | null;
   /** Text opened while the engine starts: shown at once, read as soon as the engine is ready. */
   pending: string | null;
   /** Read `text` (from `source`, for the log) from the start: now if the engine is ready, else as soon as it is. */
@@ -56,7 +59,10 @@ export interface Reading {
  * settings. Starting to play here pauses every other window (one reading at a time).
  */
 export function useReading(): Reading {
-  const reader = useMemo(() => createReader(plainAudio(createHtmlAudio(new Audio()), problemLog())), []);
+  const [problem, setProblem] = useState<Shown | null>(null);
+  // Each failure is logged as a problem; the status line offers Report while it shows that failure.
+  const log = useMemo(() => problemLog((shown, id) => setProblem({ shown, problem: id })), []);
+  const reader = useMemo(() => createReader(plainAudio(createHtmlAudio(new Audio()), log)), [log]);
   const [state, setState] = useState(reader.getState());
   const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
   const [settings, setSettings] = useState<Settings | null>(null);
@@ -77,8 +83,8 @@ export function useReading(): Reading {
   // A client per engine run: the engine picks a new port each time it starts, so a restart means a new URL.
   const url = engine.state === "ready" ? engine.url : null;
   const client: SpeechEngine | null = useMemo(
-    () => (url ? plainEngine(createHttpEngine(`${url}/api`, { unreachable: UNREACHABLE }), problemLog(), [UNREACHABLE]) : null),
-    [url],
+    () => (url ? plainEngine(createHttpEngine(`${url}/api`, { unreachable: UNREACHABLE }), log, [UNREACHABLE]) : null),
+    [url, log],
   );
 
   // Announce the reading when it starts to play (not when it loads), so the other windows pause; and tell the app
@@ -222,6 +228,7 @@ export function useReading(): Reading {
     settings,
     voices,
     error,
+    problem,
     pending,
     open(text, format, source) {
       const choice = { text, format, source };
diff --git a/apps/desktop/src/report/ReportButton.tsx b/apps/desktop/src/report/ReportButton.tsx
new file mode 100644
index 0000000..0dfc6ba
--- /dev/null
+++ b/apps/desktop/src/report/ReportButton.tsx
@@ -0,0 +1,33 @@
+import { listen } from "@tauri-apps/api/event";
+import { useSyncExternalStore } from "react";
+import { commands } from "../tauri";
+
+/** The problems whose reports this window has seen sent ("report-sent"), kept for the window's life: a button that
+ * shows again later (the status line's comes and goes) stays away. */
+const sent = new Set<number>();
+const watchers = new Set<() => void>();
+let listening = false;
+
+function watch(changed: () => void): () => void {
+  if (!listening) {
+    listening = true;
+    void listen<number>("report-sent", (event) => {
+      sent.add(event.payload);
+      for (const watcher of watchers) watcher();
+    });
+  }
+  watchers.add(changed);
+  return () => void watchers.delete(changed);
+}
+
+/** Report, beside a failure that shouldn't happen: opens the report window for its problem. Not shown without a
+ * problem (a build without the Sentry key, or a failure whose cause is known), nor once its report is sent. */
+export function ReportButton({ problem }: { problem: number | null | undefined }) {
+  const done = useSyncExternalStore(watch, () => problem != null && sent.has(problem));
+  if (problem === null || problem === undefined || done) return null;
+  return (
+    <button type="button" onClick={() => void commands.openReport(problem)}>
+      Report
+    </button>
+  );
+}
diff --git a/apps/desktop/src/report/ReportWindow.tsx b/apps/desktop/src/report/ReportWindow.tsx
new file mode 100644
index 0000000..58c02d8
--- /dev/null
+++ b/apps/desktop/src/report/ReportWindow.tsx
@@ -0,0 +1,86 @@
+import { listen } from "@tauri-apps/api/event";
+import { getCurrentWindow } from "@tauri-apps/api/window";
+import { useEffect, useState } from "react";
+import { commands } from "../tauri";
+import { buttons, CLOSE_AFTER, NOTE_LIMIT, opened, reportText, send, SENT, typed, type ReportView } from "./report";
+
+/** Report this problem: the problem's message, an optional note, what will be sent, and Send. One window at a time: a
+ * second Report replaces what it shows ("report-open"). */
+export function ReportWindow() {
+  const [view, setView] = useState<ReportView>({ state: "loading" });
+
+  useEffect(() => {
+    let live = true;
+    const show = (problem: number | null) =>
+      void commands.reportPreview(problem).then((preview) => live && setView(opened(preview)), () => {});
+    const stop = listen<number>("report-open", (event) => show(event.payload));
+    // Listen first, then ask: a report opened in between is then heard rather than lost.
+    void stop.then(() => show(null));
+    return () => {
+      live = false;
+      void stop.then((unlisten) => unlisten());
+    };
+  }, []);
+
+  // Sent: the window closes by itself.
+  useEffect(() => {
+    if (view.state !== "sent") return;
+    const timer = setTimeout(() => void getCurrentWindow().hide(), CLOSE_AFTER);
+    return () => clearTimeout(timer);
+  }, [view.state]);
+
+  const close = () => void getCurrentWindow().hide();
+  const { dismiss, send: canSend } = buttons(view);
+  if (view.state === "loading") return null;
+  if (view.state === "sent") {
+    return (
+      <div className="settings-page report-page">
+        <p role="status">{SENT}</p>
+      </div>
+    );
+  }
+  return (
+    <div className="settings-page report-page">
+      <p className="report-message">{view.message}</p>
+      {view.state === "open" && (
+        <>
+          <label htmlFor="report-note">What were you doing? (optional)</label>
+          <textarea
+            id="report-note"
+            maxLength={NOTE_LIMIT}
+            value={view.note}
+            onChange={(event) => setView((current) => typed(current, event.target.value))}
+          />
+          <details>
+            <summary>What will be sent</summary>
+            <pre className="report-text">{reportText(view.text, view.note)}</pre>
+          </details>
+          <p className="settings-soft">Nothing you've read is included.</p>
+          {view.error && (
+            <p className="settings-problem" role="alert">
+              {view.error}
+            </p>
+          )}
+        </>
+      )}
+      <div className="report-buttons">
+        <button type="button" onClick={close}>
+          {dismiss}
+        </button>
+        {canSend && view.state === "open" && (
+          <button
+            type="button"
+            aria-disabled={view.sending}
+            onClick={() => {
+              if (view.sending) return;
+              setView({ ...view, sending: true, error: null });
+              void send(view, commands.sendReport).then(setView);
+            }}
+          >
+            Send
+          </button>
+        )}
+      </div>
+    </div>
+  );
+}
diff --git a/apps/desktop/src/report/main.tsx b/apps/desktop/src/report/main.tsx
new file mode 100644
index 0000000..98b1528
--- /dev/null
+++ b/apps/desktop/src/report/main.tsx
@@ -0,0 +1,4 @@
+import { createRoot } from "react-dom/client";
+import { ReportWindow } from "./ReportWindow";
+
+createRoot(document.getElementById("root")!).render(<ReportWindow />);
diff --git a/apps/desktop/src/report/report.ts b/apps/desktop/src/report/report.ts
new file mode 100644
index 0000000..b4cfbf2
--- /dev/null
+++ b/apps/desktop/src/report/report.ts
@@ -0,0 +1,62 @@
+// What the report window shows and does, apart from React: the report as it will be sent (with the person's note at
+// its end, as they type it), Cancel or Not now, and Send, which stores the report for the sender and says it's sent.
+import type { Preview } from "../tauri";
+
+/** The most of a note a report takes, in characters (report.rs NOTE_LIMIT). */
+export const NOTE_LIMIT = 1000;
+/** What the window says once Send has stored the report, online or not; it then closes after CLOSE_AFTER ms. */
+export const SENT = "Report sent. Thank you.";
+export const CLOSE_AFTER = 2000;
+
+export type ReportView =
+  /** Nothing asked for yet. */
+  | { state: "loading" }
+  /** A report to send: `crash` asks about the last run, with Not now. `error`: Send couldn't store it. */
+  | { state: "open"; problem: number; message: string; text: string; crash: boolean; note: string; error: string | null; sending: boolean }
+  | { state: "sent" }
+  | { state: "tooOld"; message: string };
+
+/** The note as a report takes it: without the spaces around it, its first 1,000 characters. */
+function kept(note: string): string {
+  return [...note.trim()].slice(0, NOTE_LIMIT).join("").trimEnd();
+}
+
+/** The report exactly as it will be sent: the preview, then the note once there is one (report.rs Report::text). */
+export function reportText(text: string, note: string): string {
+  const said = kept(note);
+  return said ? `${text}\n\n── Your note ──\n${said}` : text;
+}
+
+/** The window for what report_preview gave. */
+export function opened(preview: Preview): ReportView {
+  switch (preview.state) {
+    case "shown":
+      return { state: "open", problem: preview.problem, message: preview.message, text: preview.text, crash: preview.crash, note: "", error: null, sending: false };
+    case "tooOld":
+      return { state: "tooOld", message: preview.message };
+    case "nothing":
+      return { state: "loading" };
+  }
+}
+
+/** The note as typed, up to 1,000 characters. */
+export function typed(view: ReportView, note: string): ReportView {
+  return view.state === "open" ? { ...view, note: [...note].slice(0, NOTE_LIMIT).join("") } : view;
+}
+
+/** Send: `sendReport` stores the report for the sender and returns at once, whether or not the Mac is online. Sent,
+ * or the window again with what went wrong. */
+export async function send(view: ReportView, sendReport: (problem: number, note: string) => Promise<void>): Promise<ReportView> {
+  if (view.state !== "open") return view;
+  try {
+    await sendReport(view.problem, view.note);
+    return { state: "sent" };
+  } catch (err) {
+    return { ...view, error: typeof err === "string" ? err : "Couldn't send the report. Try again.", sending: false };
+  }
+}
+
+/** The window's buttons: Cancel (Not now after a crash), and whether Send is there. */
+export function buttons(view: ReportView): { dismiss: "Cancel" | "Not now"; send: boolean } {
+  return { dismiss: view.state === "open" && view.crash ? "Not now" : "Cancel", send: view.state === "open" };
+}
diff --git a/apps/desktop/src/settings/CacheRow.tsx b/apps/desktop/src/settings/CacheRow.tsx
index 65e994b..3bc07d5 100644
--- a/apps/desktop/src/settings/CacheRow.tsx
+++ b/apps/desktop/src/settings/CacheRow.tsx
@@ -1,6 +1,8 @@
 import { createHttpCache, type CacheCleared } from "@voisynk/browser";
 import { useEffect, useMemo, useRef, useState } from "react";
 import { plainCache } from "../reading/plain";
+import type { Shown } from "../reading/statusLine";
+import { ReportButton } from "../report/ReportButton";
 import { message, problemLog, type EngineStatus } from "../tauri";
 import { cacheSummary, type CacheState } from "./cache";
 
@@ -10,10 +12,12 @@ const CACHE_UNREACHABLE = "The speech engine isn't answering. Restart it above."
 /** Settings' speech cache row: its size, refreshed whenever Settings comes to the front, and "Clear cache". */
 export function CacheRow({ engine }: { engine: EngineStatus }) {
   const url = engine.state === "ready" ? engine.url : null;
-  const cache = useMemo(
-    () => (url ? plainCache(createHttpCache(`${url}/api`, { unreachable: CACHE_UNREACHABLE }), problemLog(), [CACHE_UNREACHABLE]) : null),
-    [url],
-  );
+  /** The last failure logged as a problem: Report is offered while it's the one shown. */
+  const [logged, setLogged] = useState<Shown | null>(null);
+  const cache = useMemo(() => {
+    const log = problemLog((shown, problem) => setLogged({ shown, problem }));
+    return url ? plainCache(createHttpCache(`${url}/api`, { unreachable: CACHE_UNREACHABLE }), log, [CACHE_UNREACHABLE]) : null;
+  }, [url]);
   const [state, setState] = useState<CacheState>({ state: "unavailable" });
   const [cleared, setCleared] = useState<CacheCleared | null>(null);
   const [clearing, setClearing] = useState(false);
@@ -91,7 +95,7 @@ export function CacheRow({ engine }: { engine: EngineStatus }) {
       </div>
       {summary.problem && (
         <p className="settings-problem settings-refusal" role="alert">
-          {summary.problem}
+          {summary.problem} <ReportButton problem={logged?.shown === summary.problem ? logged.problem : null} />
         </p>
       )}
     </>
diff --git a/apps/desktop/src/settings/PermissionList.tsx b/apps/desktop/src/settings/PermissionList.tsx
index 5724bac..7d0abca 100644
--- a/apps/desktop/src/settings/PermissionList.tsx
+++ b/apps/desktop/src/settings/PermissionList.tsx
@@ -1,5 +1,6 @@
 import { useEffect, useState } from "react";
-import { commands, message, type Permissions } from "../tauri";
+import { ReportButton } from "../report/ReportButton";
+import { commands, message, problemOf, type Permissions } from "../tauri";
 
 const PERMISSIONS: { code: string; label: string; granted: (p: Permissions) => boolean }[] = [
   { code: "accessibility", label: "Accessibility (read selected text)", granted: (p) => p.accessibility },
@@ -10,6 +11,7 @@ const PERMISSIONS: { code: string; label: string; granted: (p: Permissions) => b
 export function PermissionList() {
   const [permissions, setPermissions] = useState<Permissions | null>(null);
   const [problem, setProblem] = useState<string | null>(null);
+  const [problemId, setProblemId] = useState<number | null>(null);
 
   useEffect(() => {
     function refresh() {
@@ -18,7 +20,10 @@ export function PermissionList() {
           setPermissions(next);
           setProblem(null);
         },
-        (err) => setProblem(message(err)),
+        (err) => {
+          setProblem(message(err));
+          setProblemId(problemOf(err));
+        },
       );
     }
     refresh();
@@ -52,7 +57,7 @@ export function PermissionList() {
       })}
       {problem && (
         <p className="settings-problem" role="alert">
-          {problem}
+          {problem} <ReportButton problem={problemId} />
         </p>
       )}
     </>
diff --git a/apps/desktop/src/settings/SettingsWindow.tsx b/apps/desktop/src/settings/SettingsWindow.tsx
index 363e04b..88d25a4 100644
--- a/apps/desktop/src/settings/SettingsWindow.tsx
+++ b/apps/desktop/src/settings/SettingsWindow.tsx
@@ -2,11 +2,13 @@ import { listen } from "@tauri-apps/api/event";
 import { useEffect, useRef, useState } from "react";
 import { EngineActions } from "../reading/EngineActions";
 import { engineSummary } from "../reading/setup";
+import { ReportButton } from "../report/ReportButton";
 import { settingsActions, waitingForInternet } from "../reading/statusLine";
 import {
   commands,
   logProblem,
   message,
+  problemOf,
   type EngineStatus,
   type HighlightSettings,
   type HighlightStyle,
@@ -52,6 +54,8 @@ export function SettingsWindow() {
   const recordingButton = useRef<HTMLButtonElement | null>(null);
   const [refusal, setRefusal] = useState<string | null>(null);
   const [problem, setProblem] = useState<string | null>(null);
+  /** The problem behind `problem`, when it can be reported. */
+  const [problemId, setProblemId] = useState<number | null>(null);
 
   function show(next: Settings) {
     latest.current = next;
@@ -64,7 +68,7 @@ export function SettingsWindow() {
     let heard = false;
     commands.getSettings().then(show, (err) => {
       const shown = "Couldn't load the settings. Try again.";
-      void logProblem("settings-load", shown, `Couldn't load the settings: ${message(err)}`);
+      void logProblem("settings-load", shown, `Couldn't load the settings: ${message(err)}`).then(setProblemId);
       setProblem(shown);
     });
     const stops = [
@@ -90,8 +94,12 @@ export function SettingsWindow() {
     const next = { ...latest.current, ...changes };
     show(next);
     setProblem(null);
+    setProblemId(null);
     // On a rejection, "settings-changed" brings back what was saved.
-    commands.updateSettings(next).then(show, (err) => setProblem(message(err)));
+    commands.updateSettings(next).then(show, (err) => {
+      setProblem(message(err));
+      setProblemId(problemOf(err));
+    });
   }
 
   function saveHighlight(changes: Partial<HighlightSettings>) {
@@ -140,7 +148,7 @@ export function SettingsWindow() {
     return problem ? (
       <div className="settings-page">
         <p className="settings-problem" role="alert">
-          {problem}
+          {problem} <ReportButton problem={problemId} />
         </p>
       </div>
     ) : null;
@@ -277,7 +285,10 @@ export function SettingsWindow() {
           {engine.state === "waitingForInternet" && <span className="settings-soft"> · {waitingForInternet(engine.update)}</span>}
         </span>
         <span className="engine-actions">
-          <EngineActions actions={settingsActions(engine)} />
+          <EngineActions
+            actions={settingsActions(engine)}
+            problem={engine.state === "failed" || engine.state === "installFailed" ? engine.problem : null}
+          />
         </span>
       </div>
       <CacheRow engine={engine} />
@@ -294,7 +305,7 @@ export function SettingsWindow() {
       <PermissionList />
       {problem && (
         <p className="settings-problem" role="alert">
-          {problem}
+          {problem} <ReportButton problem={problemId} />
         </p>
       )}
     </div>
diff --git a/apps/desktop/src/settings/UpdatesSection.tsx b/apps/desktop/src/settings/UpdatesSection.tsx
index de94016..585c86a 100644
--- a/apps/desktop/src/settings/UpdatesSection.tsx
+++ b/apps/desktop/src/settings/UpdatesSection.tsx
@@ -1,6 +1,7 @@
 import { getVersion } from "@tauri-apps/api/app";
 import { listen } from "@tauri-apps/api/event";
 import { useEffect, useRef, useState } from "react";
+import { ReportButton } from "../report/ReportButton";
 import { commands, message, type UpdateState } from "../tauri";
 import { updateSummary } from "./updates";
 
@@ -57,6 +58,7 @@ export function UpdatesSection({ automatic, onAutomatic }: { automatic: boolean;
         <span>
           {summary.line}
           {summary.problem && <span className="settings-problem"> · {summary.problem}</span>}
+          {update.state === "failed" && <ReportButton problem={update.problem} />}
         </span>
         {summary.action && (
           <button type="button" onClick={() => run(summary.action!.run)}>
diff --git a/apps/desktop/src/tauri.ts b/apps/desktop/src/tauri.ts
index 01f1142..d94ad54 100644
--- a/apps/desktop/src/tauri.ts
+++ b/apps/desktop/src/tauri.ts
@@ -140,6 +140,13 @@ export interface OpenedFile {
   format: "text" | "markdown";
 }
 
+/** What the report window shows (report_preview): the report as it will be sent, without the note; that the problem is
+ * too old to report; or nothing asked for yet. `crash`: it's about the last run quitting unexpectedly. */
+export type Preview =
+  | { state: "shown"; problem: number; message: string; text: string; crash: boolean }
+  | { state: "tooOld"; message: string }
+  | { state: "nothing" };
+
 /** A box in points. */
 export interface Rect {
   x: number;
@@ -159,6 +166,12 @@ export const commands = {
   logNote: (text: string) => invoke<void>("log_note", { text }),
   /** Logs a failure that shouldn't happen: its id, or null in a build that can't report. */
   logProblem: (kind: ProblemKind, shown: string, detail: string) => invoke<number | null>("log_problem", { kind, shown, detail }),
+  /** Opens the report window for problem `problem`. */
+  openReport: (problem: number) => invoke<void>("open_report", { problem }),
+  /** The report for `problem` (null: the one the window was opened for), as it will be sent. */
+  reportPreview: (problem: number | null) => invoke<Preview>("report_preview", { problem }),
+  /** Stores the report with the note for sending, and returns at once; rejects with what to say if it couldn't. */
+  sendReport: (problem: number, note: string) => invoke<void>("send_report", { problem, note }),
   getSettings: () => invoke<Settings>("get_settings"),
   /** Rejects with { error, problem } when a change couldn't be applied; "settings-changed" then carries what was saved. */
   updateSettings: (next: Settings) => invoke<Settings>("update_settings", { next }),
diff --git a/apps/desktop/src/welcome/Welcome.tsx b/apps/desktop/src/welcome/Welcome.tsx
index 300e2bd..de1f24e 100644
--- a/apps/desktop/src/welcome/Welcome.tsx
+++ b/apps/desktop/src/welcome/Welcome.tsx
@@ -3,7 +3,8 @@ import { getCurrentWindow } from "@tauri-apps/api/window";
 import { useEffect, useState } from "react";
 import { EngineActions } from "../reading/EngineActions";
 import { setupCount, welcomeLine } from "../reading/setup";
-import { engineActions } from "../reading/statusLine";
+import { engineActions, reportFor } from "../reading/statusLine";
+import { ReportButton } from "../report/ReportButton";
 import { shortcutLabel } from "../settings/accelerator";
 import { PermissionList } from "../settings/PermissionList";
 import { commands, logProblem, message, type EngineStatus, type Settings } from "../tauri";
@@ -14,6 +15,9 @@ export function Welcome() {
   const [settings, setSettings] = useState<Settings | null>(null);
   const [statusProblem, setStatusProblem] = useState<string | null>(null);
   const [settingsProblem, setSettingsProblem] = useState<string | null>(null);
+  /** The problems behind those two, when they can be reported. */
+  const [statusProblemId, setStatusProblemId] = useState<number | null>(null);
+  const [settingsProblemId, setSettingsProblemId] = useState<number | null>(null);
 
   useEffect(() => {
     let live = true;
@@ -33,14 +37,14 @@ export function Welcome() {
       .then((status) => live && !heard && setEngine(status))
       .catch((err) => {
         const shown = "Couldn't get the voice's status. Try again.";
-        void logProblem("voice-status", shown, `Couldn't get the voice's status: ${message(err)}`);
+        void logProblem("voice-status", shown, `Couldn't get the voice's status: ${message(err)}`).then((id) => live && setStatusProblemId(id));
         if (live) setStatusProblem(shown);
       });
     commands.getSettings().then(
       (saved) => live && setSettings(saved),
       (err) => {
         const shown = "Couldn't load the settings. Try again.";
-        void logProblem("settings-load", shown, `Couldn't load the settings: ${message(err)}`);
+        void logProblem("settings-load", shown, `Couldn't load the settings: ${message(err)}`).then((id) => live && setSettingsProblemId(id));
         if (live) setSettingsProblem(shown);
       },
     );
@@ -69,7 +73,7 @@ export function Welcome() {
       </div>
       {(statusProblem ?? settingsProblem) && (
         <p className="settings-problem" role="alert">
-          {statusProblem ?? settingsProblem}
+          {statusProblem ?? settingsProblem} <ReportButton problem={statusProblem ? statusProblemId : settingsProblemId} />
         </p>
       )}
       {/* The count is outside the live region: it changes up to four times a second. */}
@@ -82,7 +86,10 @@ export function Welcome() {
         ))}
       {busy && <p className="settings-soft">This happens once. You can close this window: setup carries on.</p>}
       <div className="engine-actions">
-        <EngineActions actions={engineActions({ engine, error: null, state: { error: null } })} />
+        <EngineActions
+          actions={engineActions({ engine, error: null, state: { error: null } })}
+          problem={reportFor({ engine, error: null, state: { error: null } })}
+        />
       </div>
 
       <h2>Permissions</h2>
diff --git a/apps/desktop/vite.config.ts b/apps/desktop/vite.config.ts
index a520c69..9e950c0 100644
--- a/apps/desktop/vite.config.ts
+++ b/apps/desktop/vite.config.ts
@@ -15,6 +15,7 @@ export default defineConfig({
         picker: resolve(import.meta.dirname, "picker.html"),
         settings: resolve(import.meta.dirname, "settings.html"),
         welcome: resolve(import.meta.dirname, "welcome.html"),
+        report: resolve(import.meta.dirname, "report.html"),
       },
     },
   },
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result"`
Expected: `ok. 159 passed`; clippy and the build without warnings.
Run: `cd apps/desktop && npx vitest run 2>&1 | grep -E "Test Files|Tests " && npx tsc --noEmit -p . && echo tsc ok && npx vite build 2>&1 | grep -E "report|built in"`
Expected: `Test Files  14 passed (14)`, `Tests  106 passed (106)`, `tsc ok`, and `dist/report.html` among the pages built (`dist/` is ignored).

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/report.html apps/desktop/vite.config.ts apps/desktop/src/app.css apps/desktop/src/tauri.ts apps/desktop/src/report/report.ts apps/desktop/src/report/report.test.ts apps/desktop/src/report/ReportWindow.tsx apps/desktop/src/report/ReportButton.tsx apps/desktop/src/report/main.tsx apps/desktop/src/reading/statusLine.ts apps/desktop/src/reading/statusLine.test.ts apps/desktop/src/reading/EngineActions.tsx apps/desktop/src/reading/ReadingView.tsx apps/desktop/src/reading/useReading.ts apps/desktop/src/settings/SettingsWindow.tsx apps/desktop/src/settings/CacheRow.tsx apps/desktop/src/settings/UpdatesSection.tsx apps/desktop/src/settings/PermissionList.tsx apps/desktop/src/welcome/Welcome.tsx apps/desktop/src/panel/Panel.tsx apps/desktop/src-tauri/src/lib.rs apps/desktop/src-tauri/build.rs apps/desktop/src-tauri/capabilities/panel.json apps/desktop/src-tauri/capabilities/reader.json apps/desktop/src-tauri/capabilities/settings.json apps/desktop/src-tauri/capabilities/welcome.json apps/desktop/src-tauri/capabilities/report.json
git commit -m "feat(desktop): a Report button beside those failures, and a report window that shows all that will be sent"
```

---

### Task 7: After a crash, the next launch asks

**Files:** Modify `apps/desktop/src-tauri/src/report.rs`, `engine.rs`, `lib.rs`, `build.rs`.

At launch, first thing: the panic hook (`catch_panics`), then `Running::begin` (was the last run's `running` note still there?), then where the log ended (`log_before_open`, before the engine opens the log and may move it aside). With the Sentry key, a crash becomes a `crash` problem (`keep_crash`: "Voisynk quit unexpectedly last time.", the panic's file, line and cleaned message when there is one) and the report window opens with it, with Not now. `RunEvent::Exit` removes the note. The test build's trigger: with `VOISYNK_TEST_CRASH` set when it's built, `build.rs` sets the `voisynk_test_crash` cfg, and the menu gets "Crash Voisynk (test build)", which panics on the main thread; without it, that code isn't compiled.

- [ ] **Step 1: The tests** (the note found at the next launch and removed on a normal quit; a crash problem from the panic note and the log as it ended, asked once, a stale panic note ignored, none without the key; a panic in a child process writes `crash.json`; where the last run's lines are once the log is opened)

```diff
diff --git a/apps/desktop/src-tauri/src/engine.rs b/apps/desktop/src-tauri/src/engine.rs
index 21f6485..9ccf2cf 100644
--- a/apps/desktop/src-tauri/src/engine.rs
+++ b/apps/desktop/src-tauri/src/engine.rs
@@ -978,6 +978,18 @@ mod tests {
         fs::remove_dir_all(&dir).unwrap();
     }
 
+    #[test]
+    fn knows_where_the_last_runs_lines_are_once_the_log_is_opened() {
+        let dir = std::env::temp_dir().join(format!("voisynk-log-before-{}", std::process::id()));
+        fs::create_dir_all(&dir).unwrap();
+        let log = dir.join("engine.log");
+        fs::write(&log, "short").unwrap();
+        assert_eq!(log_before_open(&log, 10), log);
+        fs::write(&log, "a little too long").unwrap();
+        assert_eq!(log_before_open(&log, 10), dir.join("engine.log.1"), "opening it moves it there");
+        fs::remove_dir_all(&dir).unwrap();
+    }
+
     #[test]
     fn says_where_the_log_ends_right_after_a_line() {
         let path = std::env::temp_dir().join(format!("voisynk-log-end-{}", std::process::id()));
diff --git a/apps/desktop/src-tauri/src/report.rs b/apps/desktop/src-tauri/src/report.rs
index a59014b..8274e44 100644
--- a/apps/desktop/src-tauri/src/report.rs
+++ b/apps/desktop/src-tauri/src/report.rs
@@ -1120,4 +1120,81 @@ mod tests {
         assert!(sent(2), "once stored");
         fs::remove_dir_all(&outbox.dir).unwrap();
     }
+
+    // MARK: crashes
+
+    fn data_dir(name: &str) -> PathBuf {
+        let dir = std::env::temp_dir().join(format!("voisynk-crash-{name}-{}", std::process::id()));
+        let _ = fs::remove_dir_all(&dir);
+        fs::create_dir_all(&dir).unwrap();
+        dir
+    }
+
+    #[test]
+    fn a_run_that_did_not_quit_normally_is_found_at_the_next_launch() {
+        let data = data_dir("running");
+        let first = Running::begin(&data);
+        assert_eq!(first.crashed, None, "the first launch");
+        let note: Value = serde_json::from_slice(&fs::read(data.join("running")).unwrap()).unwrap();
+        assert_eq!(note["pid"], std::process::id());
+        // It ended some other way: the next launch finds the note, and when that run started.
+        let second = Running::begin(&data);
+        assert_eq!(second.crashed, Some(UNIX_EPOCH + Duration::from_secs(note["started"].as_u64().unwrap())));
+        second.end(); // a normal quit
+        assert!(!data.join("running").exists());
+        assert_eq!(Running::begin(&data).crashed, None);
+        fs::remove_dir_all(data).unwrap();
+    }
+
+    #[test]
+    fn a_crash_is_reported_from_its_panic_note_and_the_log_as_it_ended() {
+        let data = data_dir("problem");
+        let log = data.join("engine.log");
+        fs::write(&log, "18:41:02  engine on http://127.0.0.1:1 · device cpu · cache /c\n── 18:43:36 · New reading from Safari · Heart · 9 characters ──\n   «Hi there.»\n").unwrap();
+        let end = fs::metadata(&log).unwrap().len();
+        let started = SystemTime::now() - Duration::from_secs(60);
+        let note = json!({ "time": SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs(), "place": "src/lib.rs:12", "message": "index out of bounds" });
+        fs::write(data.join("crash.json"), note.to_string()).unwrap();
+        let reports = Reports::new(Dsn::parse("https://k@sentry.example/1"));
+        let id = keep_crash(&reports, &data, started, log.clone(), end).unwrap();
+        let problem = reports.problem(id).unwrap();
+        assert_eq!((problem.kind, problem.shown.as_str()), (Kind::Crash, "Voisynk quit unexpectedly last time."));
+        assert_eq!(problem.detail, "Panicked at src/lib.rs:12: index out of bounds");
+        assert!(!data.join("crash.json").exists(), "asked once: it isn't asked about again");
+        let report = reports.report(id, &versions()).unwrap();
+        assert_eq!(report.lines.lines.as_ref().unwrap().len(), 2, "the log as it ended, without what was read");
+        assert_eq!(report.event("x", false)["level"], "fatal");
+        // A native crash, a Force Quit or a power cut leaves no panic note; a panic in a run that then quit normally
+        // left one that isn't about this crash.
+        let stale = json!({ "time": 1, "place": "src/old.rs:1", "message": "old" });
+        fs::write(data.join("crash.json"), stale.to_string()).unwrap();
+        let id = keep_crash(&reports, &data, started, log.clone(), end).unwrap();
+        assert_eq!(reports.problem(id).unwrap().detail, "");
+        assert!(!data.join("crash.json").exists());
+        // Without the Sentry key: nothing to ask.
+        assert_eq!(keep_crash(&Reports::new(None), &data, started, log, end), None);
+        fs::remove_dir_all(data).unwrap();
+    }
+
+    #[test]
+    fn a_panic_writes_where_it_happened_and_its_cleaned_message() {
+        if let Some(data) = std::env::var_os("VOISYNK_TEST_PANIC_INTO") {
+            catch_panics(PathBuf::from(data));
+            panic!("couldn't read '/Users/sam/notes.txt' for «Quorvel bramishes»");
+        }
+        // In a child process (this test again), so the panic ends that process, not this one.
+        let data = data_dir("panic");
+        let child = Command::new(std::env::current_exe().unwrap())
+            .args(["--exact", "report::tests::a_panic_writes_where_it_happened_and_its_cleaned_message", "--test-threads=1"])
+            .env("VOISYNK_TEST_PANIC_INTO", &data)
+            .output()
+            .unwrap();
+        assert!(!child.status.success());
+        let note: Value = serde_json::from_slice(&fs::read(data.join("crash.json")).unwrap()).unwrap();
+        assert!(note["place"].as_str().unwrap().starts_with("src/report.rs:"), "{note}");
+        assert_eq!(note["message"], "couldn't read [text] for [text]");
+        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
+        assert!(now - note["time"].as_u64().unwrap() < 60);
+        fs::remove_dir_all(data).unwrap();
+    }
 }
```

- [ ] **Step 2: Run the tests: they fail**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep -E "^error" | head -3`
Expected: errors such as ``cannot find function `keep_crash` in this scope`` and ``cannot find function `log_before_open` in this scope``.

- [ ] **Step 3: The code**

```diff
diff --git a/apps/desktop/src-tauri/build.rs b/apps/desktop/src-tauri/build.rs
index 1ffacc7..a727fa1 100644
--- a/apps/desktop/src-tauri/build.rs
+++ b/apps/desktop/src-tauri/build.rs
@@ -26,6 +26,13 @@ const COMMANDS: &[&str] = &[
 ];
 
 fn main() {
+    // A test build's hidden way to crash (a menu item), to check the crash report: only when VOISYNK_TEST_CRASH is set
+    // as it's built.
+    println!("cargo::rustc-check-cfg=cfg(voisynk_test_crash)");
+    println!("cargo::rerun-if-env-changed=VOISYNK_TEST_CRASH");
+    if std::env::var_os("VOISYNK_TEST_CRASH").is_some() {
+        println!("cargo::rustc-cfg=voisynk_test_crash");
+    }
     tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)))
         .expect("failed to run the Tauri build script");
 }
diff --git a/apps/desktop/src-tauri/src/engine.rs b/apps/desktop/src-tauri/src/engine.rs
index 9ccf2cf..fa866bb 100644
--- a/apps/desktop/src-tauri/src/engine.rs
+++ b/apps/desktop/src-tauri/src/engine.rs
@@ -65,7 +65,7 @@ pub fn is_ready(line: &str) -> bool {
 pub const LAST_LINES: usize = 12;
 
 /// How big the engine log grows before a new one starts (the old one is kept as engine.log.1).
-const LOG_LIMIT: u64 = 10 * 1024 * 1024;
+pub const LOG_LIMIT: u64 = 10 * 1024 * 1024;
 
 /// How often setup's progress reaches the windows at most.
 const PROGRESS_EVERY: Duration = Duration::from_millis(250);
@@ -796,6 +796,18 @@ fn append_line(file: &mut File, text: &str) -> std::io::Result<u64> {
     Ok(file.metadata()?.len())
 }
 
+/// Where the log at `path` will be once it's opened (`open_log`, with `limit`): `<path>.1` if that moves it, so the
+/// lines of the run before this one can be found after the engine opens the log.
+pub fn log_before_open(path: &Path, limit: u64) -> PathBuf {
+    if fs::metadata(path).is_ok_and(|meta| meta.len() > limit) {
+        let mut old = path.as_os_str().to_owned();
+        old.push(".1");
+        PathBuf::from(old)
+    } else {
+        path.to_path_buf()
+    }
+}
+
 /// Move the log at `path` to `<path>.1` (replacing an older one) when it's over `limit` bytes, so a new one starts.
 fn rotate_log(path: &Path, limit: u64) {
     if fs::metadata(path).is_ok_and(|meta| meta.len() > limit) {
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index fff33fa..d2477b3 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -75,6 +75,8 @@ struct AppState {
     versions: OnceLock<Versions>,
     /// The problem the report window shows.
     report_open: Mutex<Option<ProblemId>>,
+    /// This run's note in the data folder, removed by a normal quit (report::Running).
+    running: report::Running,
 }
 
 /// A reading under way (AppState.reading); dropping it, however the work ends, lets the next one start.
@@ -1064,6 +1066,9 @@ fn create_tray(app: &AppHandle, keys: &settings::Shortcuts) -> tauri::Result<(Me
     let quit = MenuItem::with_id(app, "quit", "Quit Voisynk", true, None::<&str>)?;
     let separator = || PredefinedMenuItem::separator(app);
     let menu = Menu::with_items(app, &[&read, &pick, &clipboard, &separator()?, &open, &settings, &separator()?, &status, &quit])?;
+    // Only in a test build (VOISYNK_TEST_CRASH set when it's built: build.rs): a way to check the crash report.
+    #[cfg(voisynk_test_crash)]
+    menu.append(&MenuItem::with_id(app, "test-crash", "Crash Voisynk (test build)", true, None::<&str>)?)?;
     // Shown above Settings… only while there's an update to install.
     let update = MenuItem::with_id(app, "update", "", true, None::<&str>)?;
     let (shown_menu, handle) = (menu.clone(), app.clone());
@@ -1115,6 +1120,8 @@ fn create_tray(app: &AppHandle, keys: &settings::Shortcuts) -> tauri::Result<(Me
                 let _ = app.emit_to("settings", "show-updates", ());
             }
             "quit" => app.exit(0),
+            #[cfg(voisynk_test_crash)]
+            "test-crash" => panic!("A test crash, asked for from the menu"),
             _ => {}
         })
         .build(app)?;
@@ -1158,11 +1165,16 @@ pub fn run() {
             app.set_activation_policy(tauri::ActivationPolicy::Accessory); // menu bar only: no Dock icon
 
             let handle = app.handle().clone();
+            // First, before anything writes to the log: did the last run quit normally, and where did its log end?
+            let paths = app_paths(&handle);
+            report::catch_panics(paths.data.clone());
+            let running = report::Running::begin(&paths.data);
+            let last_log = engine::log_before_open(&paths.log, engine::LOG_LIMIT);
+            let last_log_end = std::fs::metadata(&last_log).map_or(0, |meta| meta.len());
             app.manage(Updates::default());
             let settings = load_settings(&handle);
             create_windows(&handle)?;
             let (read_item, pick_item) = create_tray(&handle, &settings.shortcuts)?;
-            let paths = app_paths(&handle);
             let reports = Arc::new(Reports::new(report::Dsn::built_in()));
             let engine = Engine::new(handle.clone(), engine_install(&paths), window_origin(), &paths.log, reports.clone());
             // What's missing from the app, for the log (the windows say "Part of Voisynk is missing").
@@ -1177,6 +1189,8 @@ pub fn run() {
                 let log = handle.clone();
                 report::start_sender(outbox.clone(), dsn, handle.package_info().version.to_string(), move |line| log_detail(&log, line))
             });
+            // It ended some other way: ask whether to report it (only a build with the Sentry key keeps the problem).
+            let crash = running.crashed.and_then(|started| report::keep_crash(&reports, &paths.data, started, last_log, last_log_end));
             app.manage(AppState {
                 paths,
                 engine: engine.clone(),
@@ -1195,7 +1209,11 @@ pub fn run() {
                 sender,
                 versions: OnceLock::new(),
                 report_open: Mutex::new(None),
+                running,
             });
+            if let Some(crash) = crash {
+                show_report(&handle, crash);
+            }
 
             for key in [&settings.shortcuts.read_selection, &settings.shortcuts.pick_from_screen] {
                 if let Ok(shortcut) = Shortcut::from_str(key) {
@@ -1237,6 +1255,7 @@ pub fn run() {
         .expect("error while building Voisynk")
         .run(|app, event| {
             if let RunEvent::Exit = event {
+                app.state::<AppState>().running.end(); // a normal quit: the next launch won't ask about a crash
                 updates::cancel(app); // first: stopping the engine can take seconds
                 end_highlight(app);
                 app.state::<AppState>().engine.shutdown();
diff --git a/apps/desktop/src-tauri/src/report.rs b/apps/desktop/src-tauri/src/report.rs
index 8274e44..b05a9de 100644
--- a/apps/desktop/src-tauri/src/report.rs
+++ b/apps/desktop/src-tauri/src/report.rs
@@ -152,13 +152,18 @@ impl Reports {
     /// Keep a problem just logged (`log_end`: where `log` ended right after it); its id, or None in a build that
     /// can't report.
     pub fn keep(&self, kind: Kind, shown: &str, detail: &str, log: PathBuf, log_end: u64) -> Option<ProblemId> {
+        self.keep_at(kind, shown, detail, SystemTime::now(), log, log_end)
+    }
+
+    /// `keep`, for a problem that happened `at`.
+    pub fn keep_at(&self, kind: Kind, shown: &str, detail: &str, at: SystemTime, log: PathBuf, log_end: u64) -> Option<ProblemId> {
         self.dsn.as_ref()?;
         let id = {
             let mut next = self.next.lock().unwrap();
             *next += 1;
             *next - 1
         };
-        let problem = Problem { id, kind, shown: shown.into(), detail: detail.into(), at: SystemTime::now(), log, log_end };
+        let problem = Problem { id, kind, shown: shown.into(), detail: detail.into(), at, log, log_end };
         let mut problems = self.problems.lock().unwrap();
         problems.push_back(problem);
         if problems.len() > KEPT {
@@ -658,6 +663,75 @@ pub fn start_sender(outbox: Outbox, dsn: Dsn, version: String, log: impl Fn(&str
     Sender(wake)
 }
 
+// MARK: - crashes
+
+/// What the report window says about a run that ended unexpectedly.
+pub const CRASHED: &str = "Voisynk quit unexpectedly last time.";
+
+/// The note a run keeps in the data folder while it runs (`running`: its process and when it started). A normal quit
+/// removes it, so a launch that finds it knows the last run ended some other way: a panic, a native crash, being
+/// killed for memory, a Force Quit or a power cut.
+pub struct Running {
+    path: PathBuf,
+    /// When the last run started, if it ended unexpectedly.
+    pub crashed: Option<SystemTime>,
+}
+
+impl Running {
+    /// At launch, before anything writes to the log: look for the last run's note, then write this run's.
+    pub fn begin(data: &Path) -> Running {
+        let path = data.join("running");
+        let crashed = fs::read(&path).ok().map(|bytes| {
+            let started = serde_json::from_slice::<Value>(&bytes).ok().and_then(|note| note["started"].as_u64());
+            started.map_or(UNIX_EPOCH, |secs| UNIX_EPOCH + Duration::from_secs(secs))
+        });
+        let started = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs());
+        let _ = fs::create_dir_all(data);
+        let _ = fs::write(&path, json!({ "pid": std::process::id(), "started": started }).to_string());
+        Running { path, crashed }
+    }
+
+    /// A normal quit (RunEvent::Exit).
+    pub fn end(&self) {
+        let _ = fs::remove_file(&self.path);
+    }
+}
+
+/// Write down a panic in Voisynk's Rust as `<data>/crash.json`: when, where in the code (file and line), and its
+/// message, cleaned as a report's lines are. Then the default hook runs (release builds unwind, so this always runs).
+pub fn catch_panics(data: PathBuf) {
+    let default = std::panic::take_hook();
+    std::panic::set_hook(Box::new(move |info| {
+        let place = info.location().map(|at| format!("{}:{}", at.file(), at.line())).unwrap_or_default();
+        let payload = info.payload();
+        let message = payload.downcast_ref::<&str>().map(|said| said.to_string()).or_else(|| payload.downcast_ref::<String>().cloned()).unwrap_or_default();
+        let time = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs());
+        let note = json!({ "time": time, "place": place, "message": clean(&message).unwrap_or_default() });
+        let _ = fs::create_dir_all(&data);
+        let _ = fs::write(data.join("crash.json"), note.to_string());
+        default(info);
+    }));
+}
+
+/// The last run, which started at `started`, ended unexpectedly: keep a crash problem, from its panic note (if it left
+/// one during that run) and the log as it ended (`log`, up to `log_end`). The panic note is removed, so the crash is
+/// asked about once. Its id, or None in a build that can't report.
+pub fn keep_crash(reports: &Reports, data: &Path, started: SystemTime, log: PathBuf, log_end: u64) -> Option<ProblemId> {
+    let path = data.join("crash.json");
+    let note = fs::read(&path).ok().and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok());
+    let _ = fs::remove_file(&path);
+    let panicked = note.and_then(|note| {
+        let at = UNIX_EPOCH + Duration::from_secs(note["time"].as_u64()?);
+        let (place, message) = (note["place"].as_str()?, note["message"].as_str()?);
+        // A panic on a worker thread doesn't end the app: one from before the last run started isn't this crash.
+        (at >= started).then(|| (at, format!("Panicked at {place}: {message}")))
+    });
+    // When it happened: the panic, else the log's last line, else the last run's start.
+    let at = panicked.as_ref().map(|(at, _)| *at).or_else(|| fs::metadata(&log).and_then(|meta| meta.modified()).ok()).unwrap_or(started);
+    let detail = panicked.map(|(_, detail)| detail).unwrap_or_default();
+    reports.keep_at(Kind::Crash, CRASHED, &detail, at, log, log_end)
+}
+
 #[cfg(test)]
 mod tests {
     use super::*;
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result"`
Expected: `ok. 163 passed`; clippy and the build without warnings, and `VOISYNK_TEST_CRASH=1 cargo clippy 2>&1 | grep -c "^warning"` prints 0 too (then run `cargo build` once more without it).

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/report.rs apps/desktop/src-tauri/src/engine.rs apps/desktop/src-tauri/src/lib.rs apps/desktop/src-tauri/build.rs
git commit -m "feat(desktop): after Voisynk quits unexpectedly, the next launch asks to report it, with where a panic happened"
```

---

### Task 8: The test that proves it

**Files:** Modify `apps/desktop/src-tauri/src/report.rs` (tests only).

The real engine (the linked `.venv`, `--device cpu --no-warm-up`, a fresh cache) reads "Quorvel bramishes the tindlewort at Plaxmouth." twice, after the app's header for that reading (written by the test as `logbook.ts` writes it). The model comes from the Hugging Face cache through `--models-dir`, with `af_bella`'s voice file replaced by one that can't be read: in `af_heart` it reads (a "made … «…»" line), in `af_bella` it fails inside Kokoro (a description line, a traceback, a 500). The test logs that failure as the reading window does, builds the report with a note, and fails if any word of the sentence is in its text or its Sentry event. It also checks the log on the Mac still has the sentence, and that the report has the `[text]` and `about:` lines in its place. About 10 s.

- [ ] **Step 1: The test**

```diff
diff --git a/apps/desktop/src-tauri/src/report.rs b/apps/desktop/src-tauri/src/report.rs
index b05a9de..aac8958 100644
--- a/apps/desktop/src-tauri/src/report.rs
+++ b/apps/desktop/src-tauri/src/report.rs
@@ -1271,4 +1271,128 @@ mod tests {
         assert!(now - note["time"].as_u64().unwrap() < 60);
         fs::remove_dir_all(data).unwrap();
     }
+
+    // MARK: the test that proves it
+
+    /// A made-up sentence: none of its words can turn up in a report by chance.
+    const SENTENCE: &str = "Quorvel bramishes the tindlewort at Plaxmouth.";
+
+    /// The engine, stopped however the test ends.
+    struct EngineRun(std::process::Child);
+
+    impl Drop for EngineRun {
+        fn drop(&mut self) {
+            let _ = self.0.kill();
+            let _ = self.0.wait();
+        }
+    }
+
+    /// Kokoro's model as the engine loads it (`--models-dir`), from the Hugging Face cache, with `broken` voice's file
+    /// replaced by one that can't be read: a piece in that voice fails inside Kokoro, as a real failure does. The other
+    /// voices the engine lists are taken from the cache when it has them; one it lacks is never loaded (no warm-up), so
+    /// a stand-in will do.
+    fn models_with_a_broken_voice(engine_dir: &Path, into: &Path, broken: &str) -> PathBuf {
+        let hub = std::env::var_os("HF_HOME").map_or_else(|| PathBuf::from(home()).join(".cache/huggingface"), PathBuf::from).join("hub");
+        let snapshots = hub.join("models--hexgrad--Kokoro-82M/snapshots");
+        let snapshot = fs::read_dir(&snapshots)
+            .ok()
+            .and_then(|entries| {
+                entries.filter_map(Result::ok).map(|entry| entry.path()).find(|path| path.join("kokoro-v1_0.pth").is_file() && path.join("voices/af_heart.pt").is_file())
+            })
+            .unwrap_or_else(|| panic!("Kokoro's model isn't in {}: run the engine once and read something (cd adapters/speech/kokoro && uv run server.py)", snapshots.display()));
+        let models = into.join("models");
+        fs::create_dir_all(models.join("voices")).unwrap();
+        for file in ["config.json", "kokoro-v1_0.pth"] {
+            std::os::unix::fs::symlink(snapshot.join(file), models.join(file)).unwrap();
+        }
+        let voices = fs::read_to_string(engine_dir.join("voices.txt")).unwrap();
+        for voice in voices.lines().filter_map(|line| line.split('#').next()).map(str::trim).filter(|voice| !voice.is_empty()) {
+            let (file, cached) = (models.join("voices").join(format!("{voice}.pt")), snapshot.join("voices").join(format!("{voice}.pt")));
+            if voice == broken || !cached.is_file() {
+                fs::write(file, "not a voice").unwrap();
+            } else {
+                std::os::unix::fs::symlink(cached, file).unwrap();
+            }
+        }
+        models
+    }
+
+    /// POST `body` to the engine at `address` ("127.0.0.1:port"): its status and its body.
+    fn post(address: &str, path: &str, body: &str) -> (u16, String) {
+        use std::io::{Read, Write};
+        let mut stream = std::net::TcpStream::connect(address).unwrap();
+        stream.set_read_timeout(Some(Duration::from_secs(180))).unwrap();
+        write!(stream, "POST {path} HTTP/1.1\r\nHost: {address}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
+        let mut answer = String::new();
+        stream.read_to_string(&mut answer).unwrap();
+        let status = answer.split(' ').nth(1).and_then(|code| code.parse().ok()).unwrap_or(0);
+        (status, answer.split_once("\r\n\r\n").map(|(_, body)| body.to_string()).unwrap_or_default())
+    }
+
+    /// The test that proves it: the real engine reads a made-up sentence, once well and once with a failure, beside the
+    /// app's header for that reading, and the report built from that log holds no word of the sentence.
+    #[test]
+    fn a_report_from_the_real_engine_holds_no_word_of_what_was_read() {
+        let engine_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../adapters/speech/kokoro");
+        let python = engine_dir.join(".venv/bin/python");
+        assert!(python.is_file(), "the engine's .venv isn't there: link it (the plan's Task 0)");
+        let dir = std::env::temp_dir().join(format!("voisynk-proof-{}", std::process::id()));
+        let _ = fs::remove_dir_all(&dir);
+        fs::create_dir_all(&dir).unwrap();
+        let models = models_with_a_broken_voice(&engine_dir, &dir, "af_bella");
+        let log_path = dir.join("engine.log");
+        // The reading's header, as the app writes it (logbook.ts readingHeader), then the engine's lines after it.
+        let header = format!(
+            "\n── 18:43:36 · New reading from Safari · Heart · 46 characters ──\n   «{SENTENCE}»\n   about: 46 characters · Latin · longest word 10 letters\n"
+        );
+        fs::write(&log_path, header).unwrap();
+        let log = fs::OpenOptions::new().append(true).open(&log_path).unwrap();
+        let mut command = Command::new(&python);
+        command
+            .current_dir(&engine_dir)
+            .args(["server.py", "--port", "0", "--no-warm-up", "--device", "cpu", "--exit-with", &std::process::id().to_string()])
+            .arg("--models-dir")
+            .arg(&models)
+            .arg("--cache-dir")
+            .arg(dir.join("cache"))
+            .stdout(log.try_clone().unwrap())
+            .stderr(log);
+        let _engine = EngineRun(command.spawn().unwrap());
+        let deadline = Instant::now() + Duration::from_secs(60);
+        let address = loop {
+            let text = fs::read_to_string(&log_path).unwrap();
+            if let Some(url) = text.lines().find_map(crate::engine::engine_url) {
+                break url.trim_start_matches("http://").to_string();
+            }
+            assert!(Instant::now() < deadline, "the engine didn't start:\n{text}");
+            thread::sleep(Duration::from_millis(100));
+        };
+        let read = |voice: &str| post(&address, "/api/speech", &json!({ "text": SENTENCE, "voice": voice }).to_string());
+        assert_eq!(read("af_heart").0, 200);
+        let (status, failed) = read("af_bella");
+        assert_eq!(status, 500, "{failed}");
+        // The failure, as the reading window logs it (plain.ts, through log_problem).
+        let error = serde_json::from_str::<Value>(&failed).unwrap()["error"].as_str().unwrap().to_string();
+        let detail = format!("The speech engine couldn't read a piece of text: {error}");
+        let mut file = fs::OpenOptions::new().append(true).open(&log_path).unwrap();
+        std::io::Write::write_all(&mut file, format!("── {detail} ──\n").as_bytes()).unwrap();
+        let end = fs::metadata(&log_path).unwrap().len();
+
+        let reports = Reports::new(Dsn::parse("https://k@sentry.example/1"));
+        let id = reports.keep(Kind::EngineRead, "The speech engine couldn't read this. Try again.", &detail, log_path.clone(), end).unwrap();
+        let report = reports.report(id, &Versions::of_this_mac("0.2.0")).unwrap().with_note("It stopped on the second voice.");
+        let sent = format!("{}\n{}", report.text(), report.event(&new_event_id(), false));
+        let log = fs::read_to_string(&log_path).unwrap();
+        assert!(log.contains("made 46 characters") && log.contains("piece that failed"), "the engine read it, and failed once:\n{log}");
+        assert!(log.contains("Quorvel"), "the log on the Mac keeps how each reading starts");
+        for word in SENTENCE.trim_end_matches('.').split(' ').filter(|word| word.len() > 3) {
+            assert!(!sent.to_lowercase().contains(&word.to_lowercase()), "{word} is in the report:\n{sent}");
+        }
+        // What stands in for the text is there.
+        assert!(sent.contains("made 46 characters in") && sent.contains("· [text]"), "{sent}");
+        assert!(sent.contains("piece that failed: about: 46 characters · Latin · longest word 10 letters"), "{sent}");
+        assert!(sent.contains("   about: 46 characters · Latin · longest word 10 letters"), "{sent}");
+        drop(_engine);
+        fs::remove_dir_all(dir).unwrap();
+    }
 }
```

- [ ] **Step 2: Run it: it passes** (the code is all there; to see it bite, make `clean_in` return the line unchanged: it fails with "Quorvel is in the report", then undo that)

Run: `cd apps/desktop/src-tauri && cargo test --lib 2>&1 | grep "test result"`
Expected: `ok. 164 passed`; clippy without warnings.

- [ ] **Step 3: Commit**

```bash
git add apps/desktop/src-tauri/src/report.rs
git commit -m "test(desktop): a report built from the real engine's log holds no word of a made-up sentence it read"
```

---
### Task 9: Every suite, the README, the check on the user's Mac, and the decision log

**Files:** Modify `README.md`, `TECHNICAL_DECISION.md`.

- [ ] **Step 1: Every suite**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
(cd interfaces/browser && npx vitest run 2>&1 | grep "Tests ")
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep "test result" | head -1)
(cd apps/desktop/src-tauri && cargo clippy --all-targets 2>&1 | grep -c "^warning"; cargo build 2>&1 | grep -c "^warning")
(cd adapters/macos && swift test 2>&1 | grep -E "Executed .* tests" | tail -1)
(cd adapters/speech/kokoro && .venv/bin/python -m unittest 2>&1 | tail -1)
```

Expected: Core 357, desktop 106 and `tsc ok`, browser 19, Rust 164, then 0 and 0, Swift 128, engine `OK` (124).

- [ ] **Step 2: The README** (the spec's privacy line; the proof test's needs; the Sentry key when building, and the one setting in Sentry)

````diff
diff --git a/README.md b/README.md
index 3759fb3..cb58d96 100644
--- a/README.md
+++ b/README.md
@@ -3,6 +3,8 @@
 A free, offline reading tool: it reads text aloud and highlights each word as it is spoken.
 See [PROJECT_DEFINITION.md](PROJECT_DEFINITION.md), [ARCHICTECTURE.md](ARCHICTECTURE.md) and [TECHNICAL_DECISION.md](TECHNICAL_DECISION.md).
 
+Voisynk sends nothing by itself. If something goes wrong, you can send a report: you see all of it first, and it never includes what you've read.
+
 ## Layout
 
 | Folder | What it is |
@@ -50,6 +52,10 @@ npx tauri dev                                    # the menu-bar app: ⌥Space re
 (cd src-tauri && cargo test)                     # the app's Rust tests
 ```
 
+One Rust test runs the real engine (a report built from its log holds nothing it read): it needs the engine's `.venv` (`cd adapters/speech/kokoro && uv sync`) and Kokoro's model in the Hugging Face cache, which the engine downloads when it starts with `uv run server.py`.
+
+"Report this problem" sends to a Sentry project whose key (its DSN) is read when the app is built: `VOISYNK_SENTRY_DSN="https://…" npx tauri dev`, and the same for `npm run package` and `npm run release`. A build without it shows no Report buttons and sends nothing. In that Sentry project, turn on "Prevent Storing of IP Addresses" once (Settings → Security & Privacy).
+
 Launch at login only works with a built app (below); turn it off before going back to `tauri dev`, as a dev build's login item opens blank windows.
 
 macOS asks for Accessibility (to read the selection) and Screen Recording (to read the screen). While developing, it gives them to the app Voisynk was started from, such as Terminal or VS Code. The engine's log, with a header for each reading, is in `~/Library/Logs/Voisynk/engine.log` (`~/Library/Logs/Voisynk Dev/engine.log` under `tauri dev`).
````

- [ ] **Step 3: The user's check on the Mac** (the spec's four steps; the user follows them, and tells what they saw)

Once: a free Sentry account and a project (platform "Other" if Sentry lists it, else "Rust": it only picks the setup instructions). Copy its DSN (Settings → Client Keys (DSN)); in Settings → Security & Privacy, turn on "Prevent Storing of IP Addresses" and add `lines` and `detail` to "Safe Fields". Set the key and start Voisynk in the same Terminal window (`echo ${VOISYNK_SENTRY_DSN:+the key is set}` should print), from the worktree:

```bash
cd /Users/usmansalami/projects/voisynk/.worktrees/report-problem/apps/desktop
export VOISYNK_SENTRY_DSN='https://…@….ingest.sentry.io/…'   # the project's DSN
```

To make the engine fail, kill it, then kill its automatic restart before that is ready (once ready, the restart count starts again, so a second kill later only restarts it again): `pkill -9 -f 'server.py --models-dir'; sleep 1; pkill -9 -f 'server.py --models-dir'`.

1. **Online:** `npx tauri dev`; once "Engine: ready", read something (select text, ⌥Space), then make the engine fail. The panel (or Settings) says "The speech engine stopped unexpectedly." with Restart engine, Repair and **Report**. Click Report: the window shows the message, a note box and "Nothing you've read is included."; open "What will be sent": the versions, the engine's start line, the log lines with each reading's start as `[text]` and its `about:` line, the home folder as `~`. Type a note: it shows at the end as it's typed. Send: "Report sent. Thank you.", and the window closes 2 s later; the Report button is gone. In Sentry, within a minute: an issue "The speech engine stopped unexpectedly." with the tags `kind: engine-stopped`, `macos`, `mac_model`, `chip`, `device`, the detail, lines and note under Additional Data, no IP address or user, and nothing from the reading.
2. **Offline:** Wi-Fi off; Restart engine, then fail it again as in 1. Report, Send: "Report sent. Thank you." `ls ~/Library/Application\ Support/Voisynk\ Dev/reports` shows one `<id>.json`. Wi-Fi on: within about a minute the file is gone and the report is in Sentry, timed when the engine failed (before it arrived).
3. **Crash:** quit; `VOISYNK_TEST_CRASH=1 npx tauri dev`; in the menu, "Crash Voisynk (test build)": Voisynk quits. Run `VOISYNK_TEST_CRASH=1 npx tauri dev` again: the report window opens with "Voisynk quit unexpectedly last time.", **Not now** and Send; "What will be sent" starts with `Detail: Panicked at src/lib.rs:…: A test crash, asked for from the menu`. Send: in Sentry with level `fatal` and `kind: crash`. Quit from the menu and start again: nothing is asked. Crash once more, click Not now, quit, start again: nothing is asked.
4. **No key:** quit; `unset VOISYNK_SENTRY_DSN; npx tauri dev` (cargo rebuilds without the key); fail the engine as in 1: "The speech engine stopped unexpectedly." with Restart engine and Repair, and no Report anywhere.

Then: `rm -rf ~/Library/Application\ Support/Voisynk\ Dev/reports`, and `cargo build` once more in `src-tauri` without either variable.

- [ ] **Step 4: The decision log**

Append to `TECHNICAL_DECISION.md`, after §31, filling **Found while checking** with anything Step 3 turned up:

```markdown
# 32. Report this problem (2026-11-15)

Follows §31's "the log quotes what people read", and closes its "reporting a problem from the app". Spec: `docs/superpowers/specs/2026-11-14-report-a-problem-design.md`.

- **To Sentry, one request per report, built by the app:** an envelope posted to the project's endpoint with reqwest (already built for the updater: nothing new compiles), holding what the report window showed. Not Sentry's SDKs (built to collect things by themselves, each to be switched off and kept off), nor email or GitHub issues.
- **Only after Send, only for failures that shouldn't happen:** each reportable message has a kind where it's written (20 kinds; setup's and downloads' through a list of three constants), and only those are logged as problems (`Engine::problem`, the windows' `log_problem`), which note where the log ended right after them. The windows show Report beside them, in the panel, Settings and Welcome. Failures whose cause is known (the internet, a full disk, a shortcut in use, a file) don't offer it. A build without `VOISYNK_SENTRY_DSN` keeps no problems: no buttons, no crash question, nothing sent.
- **Nothing read is ever sent:** read text is marked `«…»` where it's written (the engine's `quote`, the reading header) and becomes `[text]` in a report; a second pass replaces anything quoted in lines we didn't write (Python's errors, libraries' warnings); the home folder becomes `~`. A description stands in for the text (length, writing systems, kinds of characters, longest word), from `describe.py` and `describe.ts`, held to one list of examples. A test runs the real engine on a made-up sentence and fails if any word of it is in the report.
- **What a report holds:** the plain message, its detail, up to 80 cleaned log lines before it (16 KB at most), the engine's last start line, the Voisynk and macOS versions, the Mac model and chip, and the person's note. No user, server name, contexts or request; Sentry is set not to keep the IP address.
- **Offline:** Send stores the report (one file each in `reports/`, written then renamed) and says "Report sent. Thank you." either way; a sender sends at launch, when one is stored, and every 30 s once Sentry's host answers. 429 and 5xx keep it (Retry-After respected), other refusals delete it and log why; at most 30 days and 10 waiting.
- **Crashes:** a `running` note a normal quit removes. At the next launch the report window asks "Voisynk quit unexpectedly last time.", with the log as it ended and, for a panic in Voisynk's Rust, the file and line from `crash.json` (a panic hook writes it). Asked once.
- **Rejected:** keeping only log lines of shapes we know (it drops tracebacks, often the point); the text itself, even as an opt-in; "Couldn't send, try again" when offline; a "Save report…" file.
- **In Sentry, once:** "Prevent Storing of IP Addresses".
- **Found while checking:** (from Task 9 Step 3)

**Closed from §31:** reporting a problem from the app.

**Still open:** `npm run release` doesn't check for the Sentry key (a release built without it can't report); native crash stacks; the helper's own crashes; the Developer ID and notarization (the Apple account); the clean-Mac test; Intel, Windows and Linux; uv's download cache in `~/Library/Caches`; the installed engine's slower first piece on the Apple GPU (§23); the GitHub token before the first real release.
```

- [ ] **Step 5: Commit**

```bash
git add README.md TECHNICAL_DECISION.md
git commit -m "docs: decision log §32, report this problem; the README's privacy line and the Sentry key"
```
