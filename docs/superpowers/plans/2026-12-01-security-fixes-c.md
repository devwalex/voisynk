# Security fixes C Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The engine answers only requests that carry the key the app made for this start. Audio files and an engine started by hand are the exceptions.

**Architecture:**
- The app makes a random key at each engine `spawn` and gives it to the engine in its environment (`VOISYNK_ENGINE_KEY`).
- The engine requires `Authorization: Bearer <key>` on every request except `/api/audio/…`.
- The app sends the key to the windows in `EngineStatus::Ready { url, key }`. The browser client sends the header.

**Tech Stack:** Python 3.12 (engine, `unittest`), Rust (Tauri app, `cargo test`), TypeScript (`@voisynk/browser` and `apps/desktop`, vitest).

Spec: `docs/superpowers/specs/2026-12-01-security-fixes-c-design.md`.

Worktree: `/Users/usmansalami/projects/voisynk/.worktrees/security-fixes-c`, branch `feature/security-fixes-c`. Commit messages have **no** Co-Authored-By trailer. For each task, write the tests first and see them fail before implementing.

---

### Task 1: The engine requires the key (server.py)

**Files:** modify `adapters/speech/kokoro/server.py`; test in `adapters/speech/kokoro/test_server.py`.

- [ ] **Step 1: Write the failing tests** in `test_server.py`. Read how its tests start a server (`self.start(...)`) and make requests (`self.speak`, raw `http.client`, …), then add tests that cover:
  - With `key="k" * 64`:
    - `POST /api/speech` with no `Authorization` gets 401 `{"error": "This engine answers only Voisynk."}`, and the fake synthesizer isn't called.
    - The same with `Authorization: Bearer wrong`, and with `Authorization: Basic <key>`.
    - `GET /api/voices`, `GET /api/cache` and `POST /api/cache/clear` with no key get 401, and the cache isn't cleared.
    - With `Authorization: Bearer <key>`, speech works.
    - The returned `audio` URL can be fetched with **no** header: 200, a WAV.
    - `OPTIONS /api/speech` from an allowed origin answers 204 with `Access-Control-Allow-Headers` containing `Authorization`.
    - A refusal is logged once, at warning, and the log holds neither the key nor the sent header.
  - Without a key (`key=None`, the default): every existing test passes unchanged. This is the same as today.
  - `main` removes `VOISYNK_ENGINE_KEY` from `os.environ` once read. Test this through a small function, e.g. `take_key(environ) -> str | None`, which pops it and treats an empty value as None.

- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd adapters/speech/kokoro && uv run --frozen python -m unittest test_server 2>&1 | tail -5`.

- [ ] **Step 3: Implement.**
  - `EngineServer.__init__` takes `key: str | None = None` and keeps it as `self.key`.
  - Add `def take_key(environ) -> str | None`. It pops `"VOISYNK_ENGINE_KEY"` and returns None for a missing or empty value.
  - In `main`, call `key = take_key(os.environ)` early, before anything that could print the environment, and pass `key=key` to `EngineServer`.
  - Add a `Handler` method:

```python
    def has_key(self) -> bool:
        """Refuse (401) a request without the key the app gave this engine (VOISYNK_ENGINE_KEY), when it has one: other
        programs on the Mac (another account, a sandboxed app) can reach this port too. Audio is the exception: its
        names can't be guessed (keyed with the cache's secret) and come only from /api/speech, and <audio> can't send
        a header."""
        key = self.server.key
        if key is None:
            return True
        sent = (self.headers.get("Authorization") or "").encode("utf-8", "replace")
        if hmac.compare_digest(sent, f"Bearer {key}".encode()):
            return True
        log.warning("refused a request without the engine's key")
        self.send_json(401, {"error": "This engine answers only Voisynk."})
        return False
```

  - In `do_GET`, right after `admitted()`, add `if not self.path.startswith("/api/audio/") and not self.has_key(): return`. That's **before** `with self.server.busy()`, so a refused request doesn't count as activity.
  - In `do_POST`, add `if not self.has_key(): return` right after `admitted()`.
  - In `do_OPTIONS`, `Access-Control-Allow-Headers` becomes `"Content-Type, Authorization"`.
  - Add the key to the module docstring at the top: a line saying requests need `Authorization: Bearer <key>` when the app gives a key, except audio.

- [ ] **Step 4: Run all the engine tests.** Run `uv run --frozen python -m unittest 2>&1 | tail -3`. Expected: OK. The baseline is 136.

- [ ] **Step 5: Commit.**

```bash
git add adapters/speech/kokoro/server.py adapters/speech/kokoro/test_server.py
git commit -m "fix(engine): answer only requests with the app's key

With VOISYNK_ENGINE_KEY set, every request but audio needs Authorization: Bearer <key> (compare_digest); others get
401 and do nothing. Audio names can't be guessed and come only from /api/speech. Started by hand: as before (scan F4)."
```

---

### Task 2: The app makes the key and hands it out (Rust)

**Files:** modify `apps/desktop/src-tauri/src/engine.rs`; check `lib.rs`'s `engine-status` listener, which must still parse the status.

- [ ] **Step 1: Write the failing tests** in `engine.rs`'s `tests`:
  - `reports_its_status_as_tagged_json`: `Ready { url, key: EngineKey("k…".into()) }` serializes to `{"state":"ready","url":…,"key":"k…"}` and reads back equal.
  - `format!("{:?}", EngineStatus::Ready { … })` doesn't contain the key, and does contain `EngineKey(…)`.
  - `new_key()` returns 64 lowercase hex characters, different on two calls.
  - `engine_command(&install(), …, &key)` has `VOISYNK_ENGINE_KEY` = the key among its envs, and the key isn't in its arguments. Update `runs_the_installed_engine_with_its_own_python_without_the_apps_permissions`'s env list to match.
  - If `keep_url` is tested with the address, the key travels with it: see Step 2.

- [ ] **Step 2: Implement.**

```rust
/// The key the engine answers to (VOISYNK_ENGINE_KEY; `Authorization: Bearer <key>`), new at each start: other
/// programs on the Mac can reach its port too. Sent to the windows with the address; never written to a log, so its
/// Debug doesn't show it.
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct EngineKey(pub String);

impl std::fmt::Debug for EngineKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("EngineKey(…)")
    }
}

/// 32 random bytes, in hex.
fn new_key() -> std::io::Result<EngineKey> {
    let mut bytes = [0u8; 32];
    std::fs::File::open("/dev/urandom")?.read_exact(&mut bytes)?;
    Ok(EngineKey(crate::download::hex(&bytes)))
}
```

  - `EngineStatus::Ready { url: String, key: EngineKey }`.
  - `Inner` gets `key: Option<EngineKey>`.
  - In `spawn`, make the key **before** building the command, and pass it to `engine_command(…, &key)`, which adds `.env("VOISYNK_ENGINE_KEY", &key.0)`. If `new_key()` fails, take the same `Kind::EngineStart` failure path as a failed spawn, shown "Couldn't start the speech engine. Repair installs it again.".
  - Where `spawn` resets `inner.url = None`, also set `inner.key = Some(key)`, for this spawn's engine only.
  - `keep_line` builds `Ready { url, key: inner.key.clone()? }`.
  - Follow how `install` fixtures and `engine_command` tests are written. Every other `EngineStatus::Ready { url }` in the code or tests (grep the crate) gets the key.
  - Check that nothing logs a status or `Inner` with `{:?}` in a way that would now show more. The Debug says `EngineKey(…)` anyway.
  - `lib.rs`'s `listen_any("engine-status", …)` deserializes the status for the tray. Make sure that still works: the key deserializes from its string.

- [ ] **Step 3: Run all the Rust tests.** Run `cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E "^test result|FAILED|panicked"`. Expected: all pass. The baseline is 222.

- [ ] **Step 4: Commit.**

```bash
git add apps/desktop/src-tauri
git commit -m "fix(app): give the engine a new key at each start, and the windows with its address

32 random bytes in VOISYNK_ENGINE_KEY (never in the arguments, which other accounts can see); Ready carries it.
EngineKey's Debug doesn't show it, so it can't reach a log by mistake (scan F4)."
```

---

### Task 3: The windows send the key (TypeScript)

**Files:**
- Modify: `interfaces/browser/src/httpEngine.ts`, with tests in `httpEngine.test.ts`.
- Modify: `apps/desktop/src/tauri.ts` (the `EngineStatus` type, about line 39).
- Modify: `apps/desktop/src/reading/useReading.ts` (about lines 89–92).
- Modify: `apps/desktop/src/settings/CacheRow.tsx` (about lines 16–21).
- Modify: any test fixture building a ready status (grep `state: "ready"` in `apps/desktop/src`).

- [ ] **Step 1: Write the failing tests** in `httpEngine.test.ts`. Follow its fetch-mocking style.
  - With `createHttpEngine("http://127.0.0.1:9/api", { key: "abc" })`:
    - `voices()` and `synthesize()` send `Authorization: Bearer abc`;
    - `synthesize` keeps `Content-Type: application/json`;
    - the returned audio URL is the same as without a key.
  - With `createHttpCache(…, { key: "abc" })`, `stats()` and `clear()` send the header.
  - Without a key, no `Authorization` header is sent.
  - For the desktop: where tests build `{ state: "ready", url }`, add `key`. If a test covers `useReading` or `CacheRow` making a client, assert that the key is passed. If none does, the type change and the typecheck cover it.

- [ ] **Step 2: Run the tests and confirm they fail.** Run `npm test -w interfaces/browser 2>&1 | tail -5`, or that package's own test command; read `package.json`.

- [ ] **Step 3: Implement.**
  - `createHttpEngine(base, options: { unreachable?: string; key?: string } = {})`, and the same for `createHttpCache`.
  - `engineCaller` takes the key and merges `Authorization: Bearer ${key}` into every call's headers. Keep the existing `Content-Type` headers.
  - Document the option in the doc comments: the desktop app's engine needs it, and an engine started by hand doesn't.
  - `tauri.ts`: `| { state: "ready"; url: string; key: string }`.
  - `useReading.ts`: `const key = engine.state === "ready" ? engine.key : null;`. Then `createHttpEngine(\`${url}/api\`, { unreachable: UNREACHABLE, key })`, with the memo's dependencies `[url, key, log]`.
  - `CacheRow.tsx`: the same, with `createHttpCache`.

- [ ] **Step 4: Run all the TypeScript tests and the type check.** Run `npm test 2>&1 | grep -E "Tests |FAIL"` and `npm run typecheck`. Expected: all pass. The baseline is 598.

- [ ] **Step 5: Commit.**

```bash
git add interfaces/browser apps/desktop/src
git commit -m "fix(windows): send the engine's key with every request

createHttpEngine and createHttpCache take options.key and send Authorization: Bearer <key>; the reading view and
Settings' cache row pass the one in Ready, and make a new client when it changes (scan F4)."
```

---

### Task 4: Checks and the decision log (controller)

- [ ] Run all suites, with counts before and after, plus `cargo build --release`.
- [ ] Check the real engine: start it through the helper with `VOISYNK_ENGINE_KEY`.
  - A request without the key gets 401.
  - With the key, speech works.
  - The audio URL plays without it.
- [ ] Have the user check on the Mac, in the dev app:
  - reading, changing the voice, ⌥-click;
  - Settings' cache size and Clear cache;
  - Restart in Settings, then reading again.
- [ ] Add decision log §44 and commit.
