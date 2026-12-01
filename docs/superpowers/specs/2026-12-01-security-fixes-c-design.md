# Security fixes C: a key for the engine

Launch list #12, part 2, C. This fixes Claude Security scan finding F4 (LOW; decision log §42). It's the last fix from the scans.

## The problem

Any program that reaches the engine's port on 127.0.0.1 can use it. The engine refuses web pages (by Origin and Host), but not a program that sends no Origin. Such a program can:

- **Tell what was read, and when.** It sends a guessed sentence; a fast answer from the cache, with its first `made=` time, says the user had it read, and when.
- **Clear the user's speech cache** (`POST /api/cache/clear`).
- **Keep the engine busy** with long texts, which hold the one synthesis lock, so the user's reading waits.

A program running as the user gains nothing new from this: it can read the cache folder and the engine's environment anyway. This is for **other macOS accounts** and **sandboxed apps**, which can reach loopback but can't read the user's `~/Library` or another account's processes.

## The fix

**A key made for each engine start.**

- **The app (Rust):**
  - At each `spawn`, it makes 32 random bytes from `/dev/urandom`, in hex: 64 characters.
  - It gives them to the engine in its environment, `VOISYNK_ENGINE_KEY`, never on the command line, which other accounts can read with `ps`. The helper's `run-disclaimed` passes the environment through.
  - It keeps the key with the address, and resets both at each spawn.
  - `EngineStatus::Ready` becomes `{ url, key }`.
  - **The key can't end up in a log by mistake.** It's an `EngineKey` type that serializes as its string, for the windows and the tray, which reads the status back, but whose `Debug` prints `EngineKey(…)`.
- **The engine (Python):**
  - `main` reads `VOISYNK_ENGINE_KEY` and removes it from `os.environ`. `EngineServer(…, key=…)` keeps it.
  - With a key, every request needs `Authorization: Bearer <key>`, compared with `hmac.compare_digest`.
  - There's one exception: `GET /api/audio/<name>.wav`. Audio names are HMACs made with the cache's secret, so they can't be guessed, and they're learned only from `/api/speech`, which needs the key. An `<audio>` element can't send a header.
  - A request without the key gets **401** `{"error": "This engine answers only Voisynk."}`. It's checked after Host and Origin, before anything else, and before the request counts as activity for the idle exit. It's logged once per request at warning, with nothing the client sent.
  - Preflight (`OPTIONS`) allows the `Authorization` header (`Access-Control-Allow-Headers: Content-Type, Authorization`). The preflight itself carries no key, which is how CORS works.
  - **Without a key** (an engine started by hand, `uv run server.py`, for development and the browser interface), nothing changes.
- **The windows (TypeScript):**
  - `@voisynk/browser`'s `createHttpEngine` and `createHttpCache` take `options.key`. With one, every call sends `Authorization: Bearer <key>`. Audio URLs stay as they are.
  - The desktop's `EngineStatus` type has `ready: { url, key }`.
  - `useReading` and Settings' `CacheRow` pass `engine.key`, and rebuild their client when the url **or** the key changes.

**At a restart,** the engine gets a new port and a new key together in one `Ready`, as the port changes today. So a window holding the old key fails just as it does today with the old port, until the new `Ready` arrives.

## What doesn't change

Reading, voices, the cache's size and Clear in Settings, problem reports, the log's look, and an engine started by hand.

## Checks

- **Engine tests:**
  - with a key: no header, a wrong one, or a wrong scheme get 401, and nothing is synthesized or cleared;
  - the right one works;
  - `/api/audio` works without the key;
  - a preflight lists `Authorization`;
  - without a key, everything is as before;
  - `main` removes the variable.
- **Rust tests:**
  - the key is 64 hex characters and new at each start;
  - it's in the engine's environment and not its arguments;
  - `Ready` serializes `{state, url, key}` and reads back;
  - `Debug` of a `Ready` doesn't contain the key.
- **TypeScript tests:**
  - the header is sent on voices, speech, cache stats and clear when a key is given, and not without one;
  - audio URLs are unchanged.
- **The real engine,** started with a key: a request without the key is refused, and with it, speech works.
- **All suites,** before and after.
- **The user's Mac check,** in the dev app:
  - reading and changing voices;
  - Settings' cache size and Clear;
  - a restart (Restart in Settings) and reading again.
