# Audio Names a Web Page Can't Work Out: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a cached piece's name mixes in a secret kept in the cache folder, so a web page can no longer work out the name of a text's audio and check with `<audio src>` whether that text was read aloud.

**Architecture:** a new engine module, `cache_secret.py`, loads the secret from `<cache>/secret`, making it once (written to a temporary file, then linked into place so two engines starting together agree on one). `SpeechService.key` becomes HMAC-SHA256 with the secret as the key over what it hashed before. A new `open_cache` in `server.py` sets up the cache at start: make it, load the secret, clear the old pieces when the secret is new, trim.

**Tech Stack:** Python 3.12 with `unittest` (the Kokoro engine, `adapters/speech/kokoro`, run with `uv`); one line of the desktop app's bundle list, checked by a Rust test.

**Spec:** `docs/superpowers/specs/2026-11-05-audio-privacy-design.md`.

**Prototyped:** every task was built and tested in a scratch clone first; the patches below are that code, and applying them in order to a fresh copy of the branch reproduces it exactly (checked). Counts: engine 105 → 112 → 118; Rust 95 (its bundle test now also covers `cache_secret.py`); Core 357, desktop 69, Swift 128 and browser 19 unchanged. A real engine start on a folder holding an old piece logged the new secret and cleared it; a second start kept the secret and logged nothing about it; `secret` was `-rw-------`.

**How the patches apply:** each is a complete `git diff`, applied with `git apply` from the worktree's root (`/Users/usmansalami/projects/voisynk/.worktrees/audio-privacy`) on top of the previous task's commit: its tests first (Step 1), its code second (Step 3). Save a patch to a file in the scratchpad and apply that file; don't retype it.

**Commits:** no Co-Authored-By or any other attribution line. Stage files by name (`git add <paths>`), never `git add -A` or `git add .`: the worktree's `adapters/speech/kokoro/.venv` is a link to the main checkout's environment and must not be committed.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `adapters/speech/kokoro/cache_secret.py` (new) | `load_secret(folder) -> (secret, made)`: reads `secret`, makes it once, replaces a damaged one, falls back to a secret for this run. |
| `adapters/speech/kokoro/server.py` | `SpeechService` takes the secret; `key()` is an HMAC; `open_cache(folder, **options)` sets the cache up at start; `main()` uses it. |
| `apps/desktop/src-tauri/tauri.bundle.json` | Bundles `cache_secret.py` with the engine (the Rust test `bundles_every_file_the_engine_runs_from` fails without it). |
| `adapters/speech/kokoro/test_cache_secret.py` (new) | The secret's rules. |
| `adapters/speech/kokoro/test_server.py` | Names depend on the secret; a name worked out the old way is 404; `open_cache`. |
| `adapters/speech/kokoro/test_speech_cache.py` | Clear and the trim leave `secret` alone. |

---

### Task 1: The cache's secret

**Files:**
- Create: `adapters/speech/kokoro/cache_secret.py`, `adapters/speech/kokoro/test_cache_secret.py`
- Modify: `adapters/speech/kokoro/test_speech_cache.py` (`test_leaves_other_files_alone`), `apps/desktop/src-tauri/tauri.bundle.json`

- [ ] **Step 1: Write the tests**

Apply from the worktree's root:

```diff
diff --git a/adapters/speech/kokoro/test_cache_secret.py b/adapters/speech/kokoro/test_cache_secret.py
new file mode 100644
index 0000000..9fdc267
--- /dev/null
+++ b/adapters/speech/kokoro/test_cache_secret.py
@@ -0,0 +1,92 @@
+"""Tests for cache_secret.py, with a temporary folder. Run: uv run python -m unittest -v"""
+
+import logging
+import os
+import shutil
+import stat
+import tempfile
+import unittest
+from pathlib import Path
+from unittest import mock
+
+import cache_secret
+from cache_secret import load_secret
+
+logging.getLogger("voisynk").addHandler(logging.NullHandler())  # keep log lines out of the test output
+
+
+class LoadSecretTest(unittest.TestCase):
+    def setUp(self) -> None:
+        self.folder = Path(tempfile.mkdtemp(prefix="voisynk-test-cache-secret-"))
+        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)
+        self.file = self.folder / "secret"
+
+    def names(self) -> list[str]:
+        return sorted(path.name for path in self.folder.iterdir())
+
+    def test_makes_a_secret_only_the_user_can_read(self) -> None:
+        secret, made = load_secret(self.folder)
+        self.assertTrue(made)
+        self.assertEqual(len(secret), 32)
+        self.assertEqual(self.file.read_text(), secret.hex())
+        self.assertEqual(stat.S_IMODE(self.file.stat().st_mode), 0o600)
+        self.assertEqual(self.names(), ["secret"])  # no temporary file left
+
+    def test_keeps_the_secret_from_one_start_to_the_next(self) -> None:
+        first, _ = load_secret(self.folder)
+        again, made = load_secret(self.folder)
+        self.assertEqual((again, made), (first, False))
+
+    def test_makes_a_different_secret_for_each_cache(self) -> None:
+        other = Path(tempfile.mkdtemp(prefix="voisynk-test-cache-secret-"))
+        self.addCleanup(shutil.rmtree, other, ignore_errors=True)
+        self.assertNotEqual(load_secret(self.folder)[0], load_secret(other)[0])
+
+    def test_uses_the_secret_of_another_engine_that_made_it_first(self) -> None:
+        theirs = "ab" * 32
+        link = os.link
+
+        def made_first(source: str, target: Path) -> None:  # the other engine links its file just before this one
+            Path(target).write_text(theirs)
+            link(source, target)
+
+        with mock.patch.object(cache_secret.os, "link", side_effect=made_first):
+            secret, made = load_secret(self.folder)
+        self.assertEqual((secret, made), (bytes.fromhex(theirs), False))
+        self.assertEqual(self.file.read_text(), theirs)
+        self.assertEqual(self.names(), ["secret"])
+
+    def test_replaces_a_secret_that_isnt_one_and_says_so(self) -> None:
+        for damaged in ("ab" * 31, "AB" * 32, "ab" * 32 + "\n", "not a secret"):
+            self.file.write_text(damaged)
+            with self.assertLogs("voisynk.cache", "WARNING") as logs:
+                secret, made = load_secret(self.folder)
+            self.assertTrue(made, damaged)
+            self.assertEqual(self.file.read_text(), secret.hex())
+            self.assertIn("isn't one", logs.output[0])
+            self.assertEqual(self.names(), ["secret"])
+
+    def test_a_folder_that_cant_be_written_gives_a_secret_for_this_run(self) -> None:
+        self.folder.chmod(0o500)
+        self.addCleanup(self.folder.chmod, 0o700)
+        with self.assertLogs("voisynk.cache", "WARNING") as logs:
+            secret, made = load_secret(self.folder)
+        self.assertEqual((len(secret), made), (32, False))
+        self.assertIn("couldn't keep the secret for the cache's names", logs.output[0])
+        self.assertIn("pieces are cached until the engine stops", logs.output[0])
+        self.assertEqual(self.names(), [])
+        self.assertNotEqual(load_secret(self.folder)[0], secret)  # a new one each run
+
+    def test_a_secret_that_cant_be_read_gives_a_secret_for_this_run(self) -> None:
+        self.file.write_text("ab" * 32)
+        self.file.chmod(0)
+        self.addCleanup(self.file.chmod, 0o600)
+        with self.assertLogs("voisynk.cache", "WARNING") as logs:
+            secret, made = load_secret(self.folder)
+        self.assertEqual((len(secret), made), (32, False))
+        self.assertNotEqual(secret, bytes.fromhex("ab" * 32))
+        self.assertIn("couldn't keep the secret", logs.output[0])
+
+
+if __name__ == "__main__":
+    unittest.main()
diff --git a/adapters/speech/kokoro/test_speech_cache.py b/adapters/speech/kokoro/test_speech_cache.py
index 63331ec..e5ad693 100644
--- a/adapters/speech/kokoro/test_speech_cache.py
+++ b/adapters/speech/kokoro/test_speech_cache.py
@@ -141,10 +141,12 @@ class SpeechCacheTest(unittest.TestCase):
         self.assertEqual(list(self.folder.iterdir()), [new])
 
     def test_leaves_other_files_alone(self) -> None:
-        (self.folder / ".DS_Store").write_bytes(b"x")
-        os.utime(self.folder / ".DS_Store", (0, 0))
+        for name in (".DS_Store", "secret"):  # secret: cache_secret.py's
+            (self.folder / name).write_bytes(b"x")
+            os.utime(self.folder / name, (0, 0))
         self.cache.clear()
-        self.assertEqual([path.name for path in self.folder.iterdir()], [".DS_Store"])
+        self.cache.trim()
+        self.assertEqual(sorted(path.name for path in self.folder.iterdir()), [".DS_Store", "secret"])
 
     def test_clear_deletes_everything_not_in_use_and_says_how_much(self) -> None:
         self.put(1, size=300, used=START - 700)
```

- [ ] **Step 2: Run them: the new module's tests fail**

Run: `cd adapters/speech/kokoro && uv run python -m unittest test_cache_secret test_speech_cache`
Expected: `ERROR: test_cache_secret` with `ModuleNotFoundError: No module named 'cache_secret'`. The 23 `test_speech_cache` tests pass, `test_leaves_other_files_alone` included: it guards what's already true (Clear and the trim only delete entries and old `.tmp` files), so `secret` stays safe.

- [ ] **Step 3: Write the module and bundle it**

Apply from the worktree's root:

```diff
diff --git a/adapters/speech/kokoro/cache_secret.py b/adapters/speech/kokoro/cache_secret.py
new file mode 100644
index 0000000..70173ab
--- /dev/null
+++ b/adapters/speech/kokoro/cache_secret.py
@@ -0,0 +1,62 @@
+"""The cache's secret, mixed into the name of every piece it holds.
+
+Without it, a name is a hash of things a web page can know (the engine version, the voice, the text), so the page
+could work out the names of a text's pieces and ask /api/audio for them to learn whether that text was read aloud.
+The secret is kept in the cache folder, beside the audio it names: if the folder is emptied, both go together.
+"""
+
+import logging
+import os
+import re
+import secrets
+import tempfile
+from pathlib import Path
+
+FILE = "secret"
+SIZE = 32  # bytes; kept in the file as 64 hex characters
+SECRET = re.compile(rb"[0-9a-f]{64}")
+
+log = logging.getLogger("voisynk.cache")
+
+
+def load_secret(folder: Path) -> tuple[bytes, bool]:
+    """The cache's secret, and whether this call made it (the pieces already there can't be found then). Never raises:
+    a secret that can't be read or kept is used for this run only."""
+    path = folder / FILE
+    try:
+        try:
+            data = path.read_bytes()
+        except FileNotFoundError:
+            return _make(path, replace=False)
+        if SECRET.fullmatch(data):
+            return bytes.fromhex(data.decode()), False
+        log.warning("cache: the secret for the cache's names isn't one: making a new one")
+        return _make(path, replace=True)
+    except OSError as err:
+        log.warning(
+            "cache: couldn't keep the secret for the cache's names (%s): pieces are cached until the engine stops", err
+        )
+        return secrets.token_bytes(SIZE), False
+
+
+def _make(path: Path, replace: bool) -> tuple[bytes, bool]:
+    """A new secret, written whole to `path`, readable only by the user, and True; or, when another engine starting at
+    the same time made the file first, that engine's secret and False, so both use the same one."""
+    secret = secrets.token_bytes(SIZE)
+    fd, name = tempfile.mkstemp(dir=path.parent, prefix=".secret-", suffix=".tmp")  # mode 600
+    try:
+        with os.fdopen(fd, "wb") as file:
+            file.write(secret.hex().encode())
+        if replace:
+            os.replace(name, path)
+            return secret, True
+        try:
+            os.link(name, path)  # unlike a rename, fails when the file exists
+        except FileExistsError:
+            data = path.read_bytes()
+            if not SECRET.fullmatch(data):
+                raise OSError(f"another engine's {FILE} file isn't a secret") from None
+            return bytes.fromhex(data.decode()), False
+        return secret, True
+    finally:
+        Path(name).unlink(missing_ok=True)
diff --git a/apps/desktop/src-tauri/tauri.bundle.json b/apps/desktop/src-tauri/tauri.bundle.json
index a3ad6e1..54dff59 100644
--- a/apps/desktop/src-tauri/tauri.bundle.json
+++ b/apps/desktop/src-tauri/tauri.bundle.json
@@ -8,6 +8,7 @@
       "../../../adapters/speech/kokoro/server.py": "engines/kokoro/server.py",
       "../../../adapters/speech/kokoro/kokoro_engine.py": "engines/kokoro/kokoro_engine.py",
       "../../../adapters/speech/kokoro/speech_cache.py": "engines/kokoro/speech_cache.py",
+      "../../../adapters/speech/kokoro/cache_secret.py": "engines/kokoro/cache_secret.py",
       "../../../adapters/speech/kokoro/voices.txt": "engines/kokoro/voices.txt",
       "../../../adapters/speech/kokoro/pyproject.toml": "engines/kokoro/pyproject.toml",
       "../../../adapters/speech/kokoro/uv.lock": "engines/kokoro/uv.lock",
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd adapters/speech/kokoro && uv run python -m unittest test_cache_secret test_speech_cache`
Expected: `Ran 30 tests`, `OK`.

Run: `cd adapters/speech/kokoro && uv run python -m unittest 2>&1 | tail -3`
Expected: `Ran 112 tests`, `OK`.

Run: `cd apps/desktop/src-tauri && cargo test --offline bundles_every_file 2>&1 | grep "test result"`
Expected: `test result: ok. 1 passed`. (Without the bundle line it fails with "the bundle and adapters/speech/kokoro differ".)

- [ ] **Step 5: Commit**

```bash
git add adapters/speech/kokoro/cache_secret.py adapters/speech/kokoro/test_cache_secret.py adapters/speech/kokoro/test_speech_cache.py apps/desktop/src-tauri/tauri.bundle.json
git commit -m "feat(engine): a secret for the cache's names, kept in the cache folder and made once"
```

---

### Task 2: Names keyed with the secret, and the cache set up at start

**Files:**
- Modify: `adapters/speech/kokoro/server.py` (imports, `SpeechService.__init__` and `key`, new `open_cache` before `main`, `main`'s cache setup)
- Modify: `adapters/speech/kokoro/test_server.py` (`SECRET`, the `start` helper, a test in `ServerTest`, new classes `CacheNamesTest` and `OpenCacheTest`)

- [ ] **Step 1: Write the tests**

Apply from the worktree's root:

```diff
diff --git a/adapters/speech/kokoro/test_server.py b/adapters/speech/kokoro/test_server.py
index 49eae44..c206da1 100644
--- a/adapters/speech/kokoro/test_server.py
+++ b/adapters/speech/kokoro/test_server.py
@@ -1,6 +1,7 @@
 """Tests for server.py with a fake synthesizer: no model, no network. Run: uv run python -m unittest -v"""
 
 import argparse
+import hashlib
 import http.client
 import json
 import logging
@@ -23,6 +24,7 @@ import speech_cache
 logging.getLogger("voisynk").addHandler(logging.NullHandler())  # keep log lines out of the test output
 
 VOICES = ["af_heart", "bf_emma"]
+SECRET = bytes(range(32))  # the cache's secret, in place of cache_secret.py's
 WAV = b"RIFF fake wav"  # 13 bytes
 
 
@@ -72,7 +74,7 @@ class ServerTest(unittest.TestCase):
         self.cache_dir = cache_dir or Path(tempfile.mkdtemp(prefix="voisynk-test-cache-"))
         # Plenty of free space, so the tests don't depend on the disk they run on.
         cache = speech_cache.SpeechCache(self.cache_dir, limit=limit, free_bytes=lambda: 10**12)
-        service = server.SpeechService(cache, VOICES, self.synth, "test-engine/1")
+        service = server.SpeechService(cache, VOICES, self.synth, "test-engine/1", SECRET)
         self.server = server.EngineServer(("127.0.0.1", 0), service, idle, read_timeout, allowed_origins)
         self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
         self.thread.start()
@@ -196,6 +198,13 @@ class ServerTest(unittest.TestCase):
         self.assertEqual(self.speak({"text": "Hi there.", "voice": "af_heart"}), first)
         self.assertEqual(self.synth.calls, [])
 
+    def test_a_name_worked_out_from_the_text_alone_is_not_found(self) -> None:
+        self.start()
+        _, body = self.speak({"text": "Hi.", "voice": "af_heart"})
+        guess = hashlib.sha256("test-engine/1\0af_heart\0Hi.".encode()).hexdigest()  # the name before the secret
+        self.assertEqual(self.request("GET", f"/api/audio/{guess}.wav")[0], 404)
+        self.assertEqual(self.request("GET", body["audio"])[0], 200)
+
     def test_rebuilds_a_corrupt_cache_entry(self) -> None:
         self.start()
         _, first = self.speak({"text": "Hi.", "voice": "af_heart"})
@@ -523,6 +532,73 @@ class ServerTest(unittest.TestCase):
 
 
 
+class CacheNamesTest(unittest.TestCase):
+    def service(self, secret: bytes) -> server.SpeechService:
+        folder = Path(tempfile.mkdtemp(prefix="voisynk-test-cache-"))
+        self.addCleanup(shutil.rmtree, folder, ignore_errors=True)
+        return server.SpeechService(speech_cache.SpeechCache(folder), VOICES, FakeSynth(), "test-engine/1", secret)
+
+    def test_each_secret_gives_its_own_names(self) -> None:
+        one, other = self.service(b"a" * 32), self.service(b"b" * 32)
+        self.assertNotEqual(one.key("Hi.", "af_heart"), other.key("Hi.", "af_heart"))
+        self.assertEqual(one.key("Hi.", "af_heart"), self.service(b"a" * 32).key("Hi.", "af_heart"))
+        self.assertRegex(one.key("Hi.", "af_heart"), r"^[0-9a-f]{64}$")
+
+
+class OpenCacheTest(unittest.TestCase):
+    def setUp(self) -> None:
+        self.folder = Path(tempfile.mkdtemp(prefix="voisynk-test-cache-"))
+        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)
+
+    def put(self, key: str, age: float) -> None:
+        """A cached piece last used `age` seconds ago."""
+        moment = time.time() - age
+        for kind in ("json", "wav"):
+            path = self.folder / f"{key}.{kind}"
+            path.write_bytes(b"x")
+            os.utime(path, (moment, moment))
+
+    def open(self) -> tuple[speech_cache.SpeechCache, bytes]:
+        return server.open_cache(self.folder, free_bytes=lambda: 10**12)  # plenty of free space
+
+    def names(self) -> list[str]:
+        return sorted(path.name for path in self.folder.iterdir())
+
+    def test_a_new_secret_clears_the_pieces_cached_before_it_but_those_in_use(self) -> None:
+        old, recent = "1" * 64, "2" * 64
+        self.put(old, 2 * speech_cache.PROTECT)
+        self.put(recent, 60)
+        with self.assertLogs("voisynk", "INFO") as logs:
+            cache, secret = self.open()
+        self.assertEqual(self.names(), [f"{recent}.json", f"{recent}.wav", "secret"])
+        self.assertEqual((cache.folder, len(secret)), (self.folder, 32))
+        self.assertIn(
+            "cache: new secret for the cache's names: earlier pieces can't be found any more, so they're cleared",
+            "\n".join(logs.output),
+        )
+
+    def test_keeps_the_secret_and_the_pieces_from_one_start_to_the_next(self) -> None:
+        _, first = self.open()
+        self.put("1" * 64, 2 * speech_cache.PROTECT)
+        _, again = self.open()
+        self.assertEqual(again, first)
+        self.assertEqual(self.names(), ["1" * 64 + ".json", "1" * 64 + ".wav", "secret"])
+
+    def test_a_secret_for_this_run_only_clears_nothing(self) -> None:
+        self.put("1" * 64, 2 * speech_cache.PROTECT)
+        with mock.patch.object(server, "load_secret", return_value=(b"a" * 32, False)):
+            _, secret = self.open()
+        self.assertEqual(secret, b"a" * 32)
+        self.assertEqual(self.names(), ["1" * 64 + ".json", "1" * 64 + ".wav"])
+
+    def test_a_cache_that_cant_be_cleared_still_opens(self) -> None:
+        with mock.patch.object(speech_cache.SpeechCache, "clear", side_effect=PermissionError(13, "Permission denied")):
+            with self.assertLogs("voisynk.server", "WARNING") as logs:
+                _, secret = self.open()
+        self.assertEqual(len(secret), 32)
+        self.assertIn("cache: couldn't clear it: [Errno 13] Permission denied", logs.output[0])
+
+
 class WarmUpTest(unittest.TestCase):
     def test_steps_through_one_voice_per_language_the_users_first(self) -> None:
         steps = kokoro_engine.warm_up_steps(["af_heart", "am_adam", "bf_emma", "bm_george"], "bf_emma")
```

- [ ] **Step 2: Run them: they fail**

Run: `cd adapters/speech/kokoro && uv run python -m unittest test_server 2>&1 | tail -3`
Expected: `FAILED` with many errors: every test that starts a server gets `TypeError: SpeechService.__init__() takes 5 positional arguments but 6 were given`, and the `OpenCacheTest` ones `AttributeError: module 'server' has no attribute 'open_cache'` (or no `load_secret`).

- [ ] **Step 3: Use the secret in the server**

Apply from the worktree's root:

```diff
diff --git a/adapters/speech/kokoro/server.py b/adapters/speech/kokoro/server.py
index 00e091a..c61060c 100644
--- a/adapters/speech/kokoro/server.py
+++ b/adapters/speech/kokoro/server.py
@@ -20,6 +20,7 @@ Errors are JSON: {"error": "..."}.
 
 import argparse
 import hashlib
+import hmac
 import json
 import logging
 import os
@@ -30,10 +31,12 @@ import tempfile
 import threading
 import time
 from collections.abc import Callable
+from typing import Any
 from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
 from pathlib import Path
 
 import kokoro_engine
+from cache_secret import load_secret
 from speech_cache import SpeechCache
 
 HERE = Path(__file__).resolve().parent
@@ -123,18 +126,22 @@ class RequestError(Exception):
 class SpeechService:
     """Validation, the disk cache and synthesis, with no HTTP in it (so tests can fake synthesis)."""
 
-    def __init__(self, cache: SpeechCache, voices: list[str], synthesize: Synthesize, engine_version: str):
+    def __init__(
+        self, cache: SpeechCache, voices: list[str], synthesize: Synthesize, engine_version: str, secret: bytes
+    ):
         self.cache = cache
         self.cache_dir = cache.folder
         self.voices = voices
         self.synthesize = synthesize
         self.engine_version = engine_version
+        self.secret = secret
         # One synthesis at a time: there is one model, and parallel runs would double memory. Trimming and clearing
         # the cache take it too, so they never run alongside each other.
         self.lock = threading.Lock()
 
     def key(self, text: str, voice: str) -> str:
-        return hashlib.sha256(f"{self.engine_version}\0{voice}\0{text}".encode()).hexdigest()
+        # Keyed with the cache's secret, so a web page can't work out a piece's name to ask /api/audio for it.
+        return hmac.new(self.secret, f"{self.engine_version}\0{voice}\0{text}".encode(), hashlib.sha256).hexdigest()
 
     def speak(self, body: object) -> dict:
         """Answer a /api/speech body: from the cache, or by synthesizing. Raises RequestError."""
@@ -558,6 +565,21 @@ def chosen_voice(asked: str | None, voices: list[str]) -> str:
     return voices[0]
 
 
+def open_cache(folder: Path, **options: Any) -> tuple[SpeechCache, bytes]:
+    """The engine's cache (SpeechCache's `options`, for tests), trimmed, and the secret for its names. When the secret
+    is new, the pieces already there can't be found any more, so they're cleared (but those in use, as by Clear)."""
+    cache = SpeechCache(folder, **options)
+    secret, made = load_secret(folder)
+    if made:
+        log.info("cache: new secret for the cache's names: earlier pieces can't be found any more, so they're cleared")
+        try:
+            cache.clear()
+        except OSError as err:  # the cache never fails speech: the trim deletes them in time
+            log.warning("cache: couldn't clear it: %s", err)
+    cache.trim()
+    return cache, secret
+
+
 def main() -> None:
     parser = argparse.ArgumentParser(description="Voisynk's local Kokoro speech engine.")
     parser.add_argument("--port", type=int, default=8787)
@@ -603,9 +625,8 @@ def main() -> None:
             kokoro_engine.use_local_files(args.models_dir, voices)
         except ValueError as err:
             parser.error(str(err))
-    cache = SpeechCache(cache_dir)
-    cache.trim()
-    service = SpeechService(cache, voices, kokoro_engine.synthesize, kokoro_engine.ENGINE_VERSION)
+    cache, secret = open_cache(cache_dir)
+    service = SpeechService(cache, voices, kokoro_engine.synthesize, kokoro_engine.ENGINE_VERSION, secret)
     idle = args.idle_exit * 60 if args.idle_exit else None
     server = EngineServer(("127.0.0.1", args.port), service, idle, allowed_origins=frozenset(args.allow_origin))
     port = server.server_address[1]  # the real port, also when --port 0 asks for any free one
```

- [ ] **Step 4: Run the tests: all pass**

Run: `cd adapters/speech/kokoro && uv run python -m unittest 2>&1 | tail -3`
Expected: `Ran 118 tests`, `OK`.

- [ ] **Step 5: Start the engine for real, twice, on a folder holding an old piece**

```bash
cd adapters/speech/kokoro
C=$(mktemp -d); K=$(printf '1%.0s' {1..64})
for kind in json wav; do echo x > $C/$K.$kind; touch -t 202601010000 $C/$K.$kind; done
for run in 1 2; do uv run server.py --port 0 --no-warm-up --cache-dir $C & pid=$!; sleep 6; kill $pid; wait $pid; done
ls -l $C; rm -rf $C
```

Expected: the first start logs `cache: new secret for the cache's names: earlier pieces can't be found any more, so they're cleared` and `cache: cleared …`, then `engine on http://127.0.0.1:…`; the second logs only `engine on …`. `ls` shows only `secret`, `-rw-------`, 64 bytes.

- [ ] **Step 6: Commit**

```bash
git add adapters/speech/kokoro/server.py adapters/speech/kokoro/test_server.py
git commit -m "feat(engine): audio names keyed with the cache's secret, so a web page can't work them out"
```

---

### Task 3: Every suite, the user's check on the Mac, and the decision log

- [ ] **Step 1: Run every suite from the worktree**

```bash
npm install --offline
(cd core && npx vitest run 2>&1 | grep -E "Tests ")
(cd apps/desktop && npx vitest run 2>&1 | grep -E "Tests ")
(cd apps/desktop/src-tauri && cargo test --offline 2>&1 | grep "test result" | head -1)
(cd adapters/macos && swift test 2>&1 | tail -1)
(cd adapters/speech/kokoro && uv run python -m unittest 2>&1 | tail -1)
(cd interfaces/browser && npx vitest run 2>&1 | grep -E "Tests ")
```

Expected: Core 357, desktop 69, Rust 95, Swift 128, engine 121 (`OK`), browser 19, all passing.

- [ ] **Step 2: Set up the worktree for `tauri dev`**

```bash
(cd adapters/macos && swift build -c release)
ls -l adapters/speech/kokoro/.venv   # the link to the main checkout's environment
```

- [ ] **Step 3: The user's check on the Mac**

The user quits any running Voisynk, then runs `npm run tauri dev` in `apps/desktop` (from the worktree) and checks:

1. The engine log (Settings, or the terminal) says `cache: new secret for the cache's names: earlier pieces can't be found any more, so they're cleared` once, after the first start.
2. A reading plays and highlights as before.
3. After quitting and starting the app again, the log doesn't say it again, and the same text read again comes `from the cache`.
4. `ls -l ~/Library/Caches/voisynk/speech/secret` shows `-rw-------`.

- [ ] **Step 4: The decision log**

Append to `TECHNICAL_DECISION.md`, after §28:

```markdown
# 29. Audio names a web page can't work out (2026-11-05)

Closes the last engine item §24 left open. Spec: `docs/superpowers/specs/2026-11-05-audio-privacy-design.md`.

- **Why:** `/api/audio` answers a request with no `Origin`, as an `<audio>` element sends, and a piece's name was a hash of public things (the engine version, the voice, the text). A web page that knew the engine's port could work out the names of a text's pieces and see whether their audio loaded: whether that text had been read aloud.
- **A secret in every name:** a name is now HMAC-SHA256, keyed with a 32-byte secret, over the same things; still 64 hex characters, so the addresses, Clear and the trim are unchanged. The secret is the file `secret` (mode 600) in the cache folder, beside the audio it names (`cache_secret.py`): if macOS empties Caches, both go.
- **Made once:** it's written to a temporary file and then linked into place, which fails if the file exists, so the development app and an installed Voisynk starting together use one secret. A damaged file is replaced; one that can't be read or written gives a secret for that run only, with a warning.
- **The old audio:** the start that makes the secret clears the cache, every piece, those in use too. Kept as Clear keeps them, they'd have stayed findable by their old names until the cache was full (the trim deletes only over the size limit); an open reading makes a missing piece again (§27). A clear that fails is logged, and the engine starts anyway.
- **Found in review:** that gap (the spec first kept the pieces in use); a damaged secret now goes through the same one-winner link as a missing one.
- **Rejected:** a token per engine start in the addresses (an open reading's addresses would break at a restart); refusing audio requests by `Sec-Fetch-Site` or `Referer` (the app's own panel, `tauri://localhost`, is cross-site too).

**Closed from §24:** a web page checking with `<audio src>` whether a text was read.

**Still open:** the uv download cache (§24). Any program the user runs can still read the cache folder (out of scope: it could read the audio itself).
```

Fill in anything the user's check turned up as a **Found while checking** bullet before **Closed from §24**.

- [ ] **Step 5: Commit**

```bash
git add TECHNICAL_DECISION.md
git commit -m "docs: decision log §29, audio names a web page can't work out"
```

---

## What changed while executing

- The plan first said 113 engine tests after Task 1; it's 112 (105 + 7 in `test_cache_secret.py`).
- Review (after Task 2): the start-up clear kept the pieces in use, whose old names stayed guessable until the cache was full, as the trim deletes only over the limit. Fixed: `SpeechCache.clear(everything=True)`, used by `open_cache`; the spec is updated. Also: a non-OSError from that clear is logged instead of stopping the engine; a damaged secret is unlinked and made through the same link as a missing one; a test for a failure after the temporary file is made; the permission tests skip under root; `typing` imported in order. Engine 118 → 121. Task 3's expected engine count is 121.
