# Security fixes A: the engine's address, and download sizes

Launch list #12, part 2. The Claude Security scans (2026-11-30, two runs cut short by the usage limit, every component read once) found four problems; checked against the code, all four are real. This spec fixes the two small ones; the others get PRs of their own (B: the engine borrowing Voisynk's permissions; C: a per-launch secret for the engine).

## 1. The engine's address can be taken over (scan F1 and F3, MEDIUM)

**Now.** `engine.rs` `keep_line` reads every line the engine prints, for its whole life. `engine_url` takes an address from any line holding `engine on http://127.0.0.1:` (unless a `«` comes first), and replaces the one it has; `is_ready` is a substring test for `warm-up done` / `warm-up failed`. The engine logs request data unmarked in two places: `Unknown voice 'x'` (the voice's `repr`, `server.py` `speak`) and `log_error` (malformed requests). So a local program that reaches the engine's port (another macOS account, a sandboxed app) can POST a voice of `engine on http://127.0.0.1:5555 warm-up done`; the app then sends every text the user reads to port 5555.

**Fix, both sides:**

- **The app trusts only the engine's own lines.**
  - `engine_url` matches only a whole start-up line: `HH:MM:SS  engine on http://127.0.0.1:<port> · device …` at the start of the line, the port 1–65535; the address is rebuilt from the parsed port.
  - `is_ready` matches only a line whose message *starts* with `warm-up done` or `warm-up failed`, after the time and an optional `WARNING  `. That's how `warm-up failed` really looks: it's logged as a warning.
  - `keep_line` takes the address **once per start**: while `inner.url` is `None`, which `spawn` sets for each new engine, restarts after a crash included. The engine logs its start-up line before it handles any request (`server.py` `main`: the line, then `serve_forever`), so no request can come first.
- **The engine marks what a request sent.** `Unknown voice «x»` uses `quote` (as text being read already does), and `log_error` quotes its string arguments. The log stays readable, and a report leaves out what's marked.

Each side alone closes the hole; both are kept, so a future log line that echoes request data can't reopen it.

## 2. Engine downloads have no size cap (scan F5, LOW)

**Now.** `download.rs` `curl` writes whatever the server sends into `<file>.part`. The catalog gives each file's exact size, but nothing stops a longer body, and redirects may go to any protocol. A hijacked source, or an HTTPS-inspecting proxy the Mac trusts, could fill the disk; the `.part` is kept, and each launch tries again.

**Fix:**

- `--proto =https --proto-redir =https`: https only, also after a redirect. The tests' server is plain http on 127.0.0.1, so test builds allow `http,https`. All 8 catalog URLs are https.
- `--max-filesize <file.size>`: curl refuses a response that announces more (exit 63).
- While curl runs, the poll that reports progress also checks the `.part` file: past `file.size`, curl is stopped. This covers a body with no length announced.
- Too big, either way: the `.part` is deleted, and the windows say `VOICE_FAILED` ("Couldn't download the voice. Try again."). The log says `<host> sent more than the <size> bytes of <path>`.

## What doesn't change

Reading, the panel, setup, downloads that work today (resumes included), the log's look apart from «…» around a bad voice name or a malformed request's details, and the error message an API client gets for an unknown voice (`Unknown voice «zz».`, was `Unknown voice 'zz'.`; nothing parses it).

## Checks

- **Rust tests:**
  - the address isn't taken from a forged line, nor replaced after the first;
  - `warm-up failed` with `WARNING` counts as ready;
  - a body larger than announced, and an endless one, each fail with the `.part` gone.
- **Engine tests:** the unknown-voice warning and a malformed request line are logged marked.
- **All suites,** with the same before and after counts as PR #30.
- **The user's Mac check:** reading works, and a fresh engine download (setup) works.
