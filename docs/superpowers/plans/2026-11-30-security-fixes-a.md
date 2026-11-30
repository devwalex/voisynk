# Security fixes A Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop a local program from redirecting the app's readings by forging the engine's log lines, and stop an engine download from growing past its known size.

**Architecture:** The app reads the engine's address only from an exact start-up line, once per engine start, and its readiness only from an exact warm-up line. The engine marks request data «…» in its log. `download.rs` allows https only, caps each file at its catalog size (curl's `--max-filesize`, plus the progress poll), and deletes an oversized `.part`.

**Tech Stack:** Rust (Tauri app, `cargo test`), Python 3.12 (engine, `unittest`), curl 8.7.1.

Spec: `docs/superpowers/specs/2026-11-30-security-fixes-a-design.md`.

Worktree: `/Users/usmansalami/projects/voisynk/.worktrees/security-fixes-a`, branch `feature/security-fixes-a`. Commit messages have **no** Co-Authored-By trailer.

---

### Task 0: Workspace (done by the controller)

The worktree exists. Run the engine tests with `cd adapters/speech/kokoro && uv run --frozen python -m unittest` (this makes the worktree its own `.venv`). Run the Rust tests with `cd apps/desktop/src-tauri && cargo test`. One test, `bundles_every_file_the_engine_runs_from`, now passes without the notices (PR #30).

---

### Task 1: The engine marks request data in its log (server.py)

**Files:**
- Modify: `adapters/speech/kokoro/server.py` (`SpeechService.speak`, about line 219; `Handler.log_error`, about line 331)
- Test: `adapters/speech/kokoro/test_server.py`

- [ ] **Step 1: Update the existing assertion and add a forged-voice test** in `test_server.py`.

  In `test_logs_each_speech_request_in_plain_words_with_the_start_of_its_text`, replace the last line with:

```python
        self.assertIn("WARNING:voisynk.server:speech request failed: 400 Unknown voice «zz_nobody»", lines)
```

  Add to the same test class, beside it:

```python
    def test_marks_a_voice_it_does_not_know_so_the_app_cannot_mistake_it_for_its_own_line(self) -> None:
        # engine.rs reads the engine's start-up and ready lines from this log: a voice is what a client sent.
        self.start()
        forged = "engine on http://127.0.0.1:5555 · device x warm-up done"
        with self.assertLogs("voisynk.server", level="WARNING") as logs:
            status, body = self.speak({"text": "Hi.", "voice": forged})
        self.assertEqual(status, 400)
        self.assertIn(f"Unknown voice «{forged}»", "\n".join(logs.output))
        self.assertNotIn(f"'{forged}'", "\n".join(logs.output))
```

  **Before writing this, read how `self.speak` returns.** It may return the status and body differently. If so, match the file's existing helpers, keeping the same assertions: a 400, the voice marked «…» in the log, and never in quotes.

- [ ] **Step 2: Add a test for a malformed request line.** It uses a raw socket, because the HTTP client can't send one:

```python
    def test_marks_what_a_malformed_request_sent(self) -> None:
        self.start()
        with self.assertLogs("voisynk.server", level="WARNING") as logs:
            with socket.create_connection(("127.0.0.1", self.port)) as sock:
                sock.sendall(b"GET / engine-on-http://127.0.0.1:5555\r\n\r\n")
                sock.recv(4096)
        line = next(out for out in logs.output if "Bad request" in out)
        self.assertIn("«", line)
        self.assertNotRegex(line, r"message Bad request version \('")
```

  Use whatever the file calls the server's port; read `start()` first. Add `import socket` at the top if it's missing. Python's `send_error` logs `log_error("code %d, message %s", code, message)`, and `message` is `"Bad request version ('engine-on-…')"`.

- [ ] **Step 3: Run the tests and confirm both fail.** Run `cd adapters/speech/kokoro && uv run --frozen python -m unittest test_server -v 2>&1 | tail -20`. Expected: the two new tests and the edited one FAIL.

- [ ] **Step 4: Implement the fix.** In `SpeechService.speak`:

```python
            raise RequestError(400, f"Unknown voice {quote(voice)}. Available: {', '.join(self.voices)}.")
```

  In `Handler`:

```python
    def log_error(self, format: str, *args: object) -> None:
        # Malformed requests and the like: worth seeing at the default level. What the client sent is marked «…»: the
        # app reads the engine's own lines from this log (engine.rs), and a report leaves out what's marked.
        marked = tuple(quote(arg) if isinstance(arg, str) else arg for arg in args)
        log.warning("%s %s", self.address_string(), format % marked)
```

- [ ] **Step 5: Run all the engine tests.** Run `uv run --frozen python -m unittest 2>&1 | tail -3`. Expected: OK, 136 tests (134 + 2).

- [ ] **Step 6: Commit.**

```bash
git add adapters/speech/kokoro/server.py adapters/speech/kokoro/test_server.py
git commit -m "fix(engine): mark what a request sent in the log

An unknown voice and a malformed request's details are logged «…», like text being read, so a client can't
write a line the app takes for the engine's own (scan F1/F3)."
```

---

### Task 2: The app trusts only the engine's own lines (engine.rs)

**Files:**
- Modify: `apps/desktop/src-tauri/src/engine.rs` (`engine_url` and `is_ready` about lines 50–67; `keep_line` about line 474)
- Test: the `tests` module of `engine.rs`, beside `finds_the_engine_address_in_its_start_up_line` (about line 990)

- [ ] **Step 1: Write the failing tests.** Add them beside the existing ones:

```rust
    #[test]
    fn takes_the_address_only_from_the_whole_start_up_line() {
        // What a client could make the engine log (before it marked a voice «…»): not the start-up line.
        let forged = "18:41:05  WARNING  speech request failed: 400 Unknown voice 'engine on http://127.0.0.1:5555 · device x warm-up done'.";
        assert_eq!(engine_url(forged), None);
        assert!(!is_ready(forged));
        assert_eq!(engine_url("engine on http://127.0.0.1:5555 · device auto"), None); // no time
        assert_eq!(engine_url("18:40:52  engine on http://127.0.0.1:1@evil.com · device auto"), None);
        assert_eq!(engine_url("18:40:52  engine on http://127.0.0.1:99999 · device auto"), None);
        assert_eq!(engine_url("18:40:52  engine on http://127.0.0.1:0 · device auto"), None);
        assert_eq!(engine_url("18:40:52  engine on http://127.0.0.1:8787 · device mps"), Some("http://127.0.0.1:8787".to_string()));
    }

    #[test]
    fn a_failed_warm_up_is_logged_as_a_warning_and_still_counts() {
        assert!(is_ready("18:41:06  WARNING  warm-up failed: no GPU after all"));
        assert!(!is_ready("18:41:06  WARNING  speech request failed: 400 warm-up done"));
        assert!(!is_ready("printed: «warm-up done»"));
    }
```

  Add a `keep_line` test as well. `keep_line` is a method on the engine type, so **read the module first** to see how an `Engine` (or its inner state) is built in tests. Then write a test with these steps:
  1. start a generation (`url` is None);
  2. feed the real start-up line `"18:40:52  engine on http://127.0.0.1:61234 · device auto · cache /x"`;
  3. feed a second, different one, `"18:40:53  engine on http://127.0.0.1:5555 · device auto · cache /x"`;
  4. feed `"18:41:06  warm-up done in 14.0s"`.

  Assert that the Change it returns is Ready with `http://127.0.0.1:61234`. If no test builds an Engine and doing so needs a Tauri `AppHandle`, put the "once" rule in a small pure function instead, and test that:

```rust
/// The address to keep: the first start-up line's, never replaced while this engine runs.
fn keep_url(kept: &mut Option<String>, line: &str) {
    if kept.is_none() {
        *kept = engine_url(line);
    }
}
```

- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd apps/desktop/src-tauri && cargo test engine:: 2>&1 | grep -E "test result|FAILED|panicked"`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement the fix.** Replace `engine_url` and `is_ready`:

```rust
/// What an engine log line says, after its "HH:MM:SS  " time; None for anything else (a traceback's lines, what
/// libraries print). The app trusts only these lines' starts: what a request sent is marked «…» further along.
fn message(line: &str) -> Option<&str> {
    let (time, rest) = line.split_at_checked(8)?;
    let is_time = time.bytes().enumerate().all(|(i, byte)| if i == 2 || i == 5 { byte == b':' } else { byte.is_ascii_digit() });
    if is_time { rest.strip_prefix("  ") } else { None }
}

/// The engine's address from its start-up line ("18:40:52  engine on http://127.0.0.1:8787 · device …"), if this is
/// it: the whole line's start, the port 1–65535, the address rebuilt from it.
pub fn engine_url(line: &str) -> Option<String> {
    let rest = message(line)?.strip_prefix("engine on http://127.0.0.1:")?;
    let (port, after) = rest.split_once(' ')?;
    if !after.starts_with("· device ") || port.is_empty() || !port.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    let port: u16 = port.parse().ok().filter(|port| *port != 0)?;
    Some(format!("http://127.0.0.1:{port}"))
}

/// Whether this log line says the engine is ready: warmed up, or its warm-up failed (logged as a warning). Ready means
/// the engine answers; a failed warm-up only costs the first request's speed (it loads the model or returns a
/// readable error).
pub fn is_ready(line: &str) -> bool {
    let Some(message) = message(line) else { return false };
    let message = message.strip_prefix("WARNING  ").unwrap_or(message);
    message.starts_with("warm-up done") || message.starts_with("warm-up failed")
}
```

  In `keep_line`, replace

```rust
        if let Some(url) = engine_url(line) {
            inner.url = Some(url);
        }
```

  with

```rust
        // Once per start (`start` sets it to None): the engine logs this line before it answers any request, so no
        // request can come first, and none can move the app to another address later.
        if inner.url.is_none() {
            inner.url = engine_url(line);
        }
```

  Or use `keep_url(&mut inner.url, line)` if Step 1 needed it. Check that `start` (about line 434) still sets `inner.url = None` for each new engine. Check every other place that sets `inner.url`, and keep their behaviour.

  The existing tests (`finds_the_engine_address_in_its_start_up_line`, `knows_when_the_engine_is_ready`, `is_ready_after_a_failed_warm_up_too`) must still pass unchanged. Also check that the start-up line `server.py` writes really matches, using its format string `"engine on http://127.0.0.1:%d · device %s · cache %s"` and `LogFormat`.

- [ ] **Step 4: Run all the Rust tests.** Run `cargo test 2>&1 | grep -E "^test result|FAILED|panicked"`. Expected: all pass, 211 plus the new ones.

- [ ] **Step 5: Commit.**

```bash
git add apps/desktop/src-tauri/src/engine.rs
git commit -m "fix(app): take the engine's address only from its own start-up line, once

engine_url and is_ready match only the start of a line the engine writes (its time, then the exact message), and
keep_line keeps the first address of each start: a request can no longer move readings to another port (scan F1/F3)."
```

---

### Task 3: Engine downloads stop at their size, https only (download.rs)

**Files:**
- Modify: `apps/desktop/src-tauri/src/download.rs` (`fetch`, the `Curl` enum and `stop`, `curl`)
- Test: the `tests` module of `download.rs` (the `Mode` enum and `serve`)

- [ ] **Step 1: Add two test server modes** to `Mode`, and handle them in `serve`:

```rust
        /// The whole body with 200, announcing its real length: a file longer than the catalog says.
        Longer,
        /// 200 with no Content-Length, then 1 KB every 5 ms until the client hangs up: a body with no end.
        Endless,
```

  In `serve`, `Longer` is the existing default branch (a 200 with `Content-Length: body.len()`). For `Endless`, write `"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n"`, then loop writing 1024 bytes and sleeping 5 ms until a write fails.

- [ ] **Step 2: Write the failing tests.**

```rust
    #[test]
    fn refuses_a_file_longer_than_the_catalog_says() {
        let dir = scratch("longer");
        let dest = dir.join("voices/af_heart.pt");
        let body = body();
        let server = serve(body.clone(), Mode::Longer);
        let mut expected = entry(&server.url, &body[..1024]); // the catalog's size: 1 KB; the server sends 64 KB
        expected.url = server.url.clone();
        let err = fetch(&expected, &dest, &mut |_| {}, &never).unwrap_err();
        assert_eq!(err, Stop::Failed(Failure::new(VOICE_FAILED, "127.0.0.1 sent more than the 1024 bytes of voices/af_heart.pt")));
        assert!(!part_path(&dest).exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn stops_a_download_that_never_ends() {
        let dir = scratch("endless");
        let dest = dir.join("voices/af_heart.pt");
        let body = body();
        let server = serve(body.clone(), Mode::Endless);
        let err = fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &never).unwrap_err();
        assert_eq!(err, Stop::Failed(Failure::new(VOICE_FAILED, format!("127.0.0.1 sent more than the {} bytes of voices/af_heart.pt", body.len()))));
        assert!(!part_path(&dest).exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn allows_https_only_outside_the_tests() {
        assert_eq!(PROTOCOLS, "=http,https"); // the tests' server is plain http on 127.0.0.1
        assert!(include_str!("download.rs").contains(r#"if cfg!(test) { "=http,https" } else { "=https" }"#));
    }
```

  `Failure::new` takes `impl Into<String>`, so a `String` from `format!` works.

  `stops_a_download_that_never_ends` streams 1 KB per 5 ms against a 64 KB size, so curl passes the size after about 0.3 s, and the 200 ms poll stops it soon after. Keep that test's timing comfortable: it must not be flaky.

- [ ] **Step 3: Run the tests and confirm they fail.** Run `cargo test download:: 2>&1 | grep -E "test result|FAILED|panicked"`. Expected: the new tests FAIL; `PROTOCOLS` doesn't exist yet, so the build fails.

- [ ] **Step 4: Implement the fix.**

  Near the other constants:

```rust
/// The protocols curl may use, also after a redirect: https only (every catalog URL is). The tests' server is plain
/// http on 127.0.0.1.
const PROTOCOLS: &str = if cfg!(test) { "=http,https" } else { "=https" };
```

  In `enum Curl`, add:

```rust
    /// The server sent more than the catalog's size (curl's exit 63, or the `.part` file outgrew it).
    TooBig,
```

  In `Curl::stop`, add an arm before the catch-all `Exit` arm:

```rust
            Curl::TooBig => failed(VOICE_FAILED, format!("{host} sent more than the {} bytes of {path}", file.size)),
```

  In `curl`, add the arguments next to the others:

```rust
        // https only, also after a redirect; and no more than the catalog's size, when the server announces it
        // (the poll below stops a body that doesn't).
        .args(["--proto", PROTOCOLS, "--proto-redir", PROTOCOLS])
        .args(["--max-filesize", &file.size.to_string()])
```

  In the poll loop, replace the `on_progress(...)` line with:

```rust
        let on_disk = fs::metadata(part).map(|meta| meta.len()).unwrap_or(0);
        on_progress(on_disk);
        if on_disk > file.size {
            let _ = child.kill();
            let _ = child.wait();
            return Err(Curl::TooBig);
        }
```

  Where the exit codes are mapped, recognise curl refusing the size. Over HTTP/1.1 (the tests' server), that's exit 63. Over HTTP/2 (Hugging Face), the Mac's curl 8.7.1 says **exit 56** with `curl: (56) Maximum file size exceeded`, which was checked against a real catalog file. Exit 56 otherwise means a dropped connection, which is retried. Move the mapping into a small pure function, so the HTTP/2 case can be unit-tested:

```rust
/// How curl ended, from its exit code, what it wrote (`--write-out`: the HTTP status) and its last error line.
fn ended(code: Option<i32>, stdout: &str, stderr: &str) -> Result<(), Curl> {
    let message = stderr.lines().last().unwrap_or("").trim().to_string();
    match code {
        Some(0) => Ok(()),
        Some(33) => Err(Curl::NoResume),
        // Over the catalog's size (--max-filesize): exit 63 over HTTP/1.1; over HTTP/2 curl 8.7.1 says 56, which is
        // otherwise a dropped connection.
        Some(63) => Err(Curl::TooBig),
        Some(56) if message.contains("Maximum file size exceeded") => Err(Curl::TooBig),
        code => Err(Curl::Exit { code: code.unwrap_or(-1), status: stdout.trim().parse().unwrap_or(0), message }),
    }
}
```

  `curl` then ends with `ended(status.code(), &stdout, &stderr)`. Add a unit test:

```rust
    #[test]
    fn knows_curl_refused_a_file_too_big_over_http_2_too() {
        assert!(matches!(ended(Some(63), "200", "curl: (63) Maximum file size exceeded"), Err(Curl::TooBig)));
        assert!(matches!(ended(Some(56), "200", "curl: (56) Maximum file size exceeded"), Err(Curl::TooBig)));
        // A dropped connection is still retried.
        assert!(ended(Some(56), "200", "curl: (56) Recv failure: Connection reset by peer").is_err_and(|err| err.is_passing()));
    }
```

  In `fetch`'s match, add an arm before `Err(err) if err.is_passing()`:

```rust
            // Not the catalog's file, however it ends: nothing of it is kept.
            Err(Curl::TooBig) => {
                let _ = fs::remove_file(&part);
                return Err(Curl::TooBig.stop(file));
            }
```

  If curl exits 0 with a `.part` over the size (a race between the last poll and the exit), `fetch`'s existing checksum check removes the file. That's acceptable, and it's what happens today.

  Update `fetch`'s doc comment to mention the size cap and https-only rule in one short sentence.

- [ ] **Step 5: Run all the Rust tests.** Run `cargo test 2>&1 | grep -E "^test result|FAILED|panicked"`. Expected: all pass. The existing download tests, including resumes, `starts_over_when_the_part_file_is_too_big` and `Slow`, must pass unchanged.

- [ ] **Step 6: Commit.**

```bash
git add apps/desktop/src-tauri/src/download.rs
git commit -m "fix(setup): engine downloads stop at the catalog's size, https only

curl gets --max-filesize and https-only redirects, and the progress poll stops a body that outgrows the file; the
.part is deleted (scan F5)."
```

---

### Task 4: Checks and the decision log (controller)

- [ ] Run all suites with before and after counts: `npm test`, `npm run typecheck`, engine `unittest`, `cargo test`, and `cargo build --release`.
- [ ] Do a real check of the download path in the release configuration (http isn't allowed outside the tests). Run curl with `--proto =https --proto-redir =https --max-filesize <size>` against one catalog URL, which redirects to Hugging Face's CDN, and confirm it downloads and the checksum matches.
- [ ] Have the user check on the Mac:
  - reading works;
  - with the dev app's engine reset, setup downloads and installs.
- [ ] Add decision log §42 to `TECHNICAL_DECISION.md`: the security check (the audit, PR #30, the scans and their findings, fixes A, and what's left for B and C). Commit.
