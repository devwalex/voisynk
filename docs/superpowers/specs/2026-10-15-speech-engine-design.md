# Core: Speech Engine Boundary

> Status: Approved design
> Date: 2026-10-15
> Core sub-project 3 of 4. Builds on the text and timing library (`2026-10-13-core-text-timing-design.md`) and the Reader (`2026-10-14-core-reader-design.md`).

## Goal

Read any text without generating audio ahead of time. Core gets a `SpeechEngine` interface and a `prepareSpeech` function. Kokoro runs as a long-lived local Python HTTP server behind that interface. The Day 3 page sends both its samples and pasted text through the live engine.

## Measured on this Mac (Kokoro 0.9.4, CPU, `af_heart`)

| Measure | Value |
| --- | --- |
| Cold start | Imports about 5.3 s, plus model load about 2.7 s |
| Speed with the model loaded | 0.15–0.21× real time |
| `hello` (2.3 s of audio) | First chunk after 0.5 s; whole text after 0.5 s |
| `long` (74 s) | First chunk after 2.4 s; whole text after 11.9 s |
| `complex` (105 s) | First chunk after 3.3 s; whole text after 16.1 s |
| Memory after the model loads | About 1.0 GB |
| Peak memory during a 105 s text | About 2.0 GB |
| On disk | Python environment 909 MB (torch 553 MB); model file 327 MB, plus about 0.5 MB per voice |

**On the Apple GPU (MPS), added after listening:** once warm, 0.06–0.11× real time (the 105 s `complex` in about 7 s, `long` in about 4 s), with the first chunk after 0.6–1.9 s and timings identical to the CPU's. The first run after start is several times slower while the GPU compiles its kernels, which the warm-up pays. A cold start is about 4–5 s of imports, 1 s to load the model, and 2–7 s per language for pronunciation setup; the warm-up pays that too (10–17 s in all).

## Decisions

| Decision | Choice |
| --- | --- |
| How generation fits playback | **Whole text, then play.** One request returns one audio file and its timings, so the Reader is unchanged. The wait is about 15% of the audio length. Segmented or streamed playback will be its own later sub-project. |
| Transport | **A local HTTP server in Python**, long-lived so the model loads once. It listens on `127.0.0.1` only. In development, Vite forwards `/api` to it. Later it becomes the Tauri sidecar. |
| Returning audio | **A disk cache with stable URLs.** Results are keyed by engine version, voice and text. The server owns the files, so clients never free anything, and a cache hit needs no model. |
| Memory when idle | **The model loads in a background warm-up at start** (`--no-warm-up`: on the first cache miss instead). **The server can exit when idle** (`--idle-exit N`). During playback the engine only serves the finished audio file, with long-lived cache headers, so the browser rarely needs it again. |
| Device (added after listening) | **The fastest available:** the Apple GPU (MPS), then an NVIDIA GPU (CUDA), then the CPU; `--device` overrides. On the CPU a long pasted text took about 20 s. Machines without a GPU keep CPU speed, so fast first audio, designed CPU-first, is the next sub-project. |
| Page scope | **Everything goes through the live engine:** the 7 samples, and a new "Your text" box (Text or Markdown). Voices come from the engine. The page no longer uses `out/`. |
| Reader status while generating | **None in the Reader.** The page shows "Generating speech…". The Reader gets `unload()`, which closes the known gap in FINDINGS. |
| Packaging | **Out of scope.** Shipping a frozen-Python sidecar versus an ONNX engine is decided in the packaging sub-project, after a spike. This is recorded in TECHNICAL_DECISION.md. |

## Layout

```text
core/src/
├── speech/
│   ├── types.ts          # NEW: SpeechRequest, Speech, SpeechEngine
│   ├── prepare.ts        # NEW: prepareSpeech(engine, source, options)
│   └── prepare.test.ts   # NEW
├── reader/reader.ts      # + unload()   (types.ts: Reader.unload; reader.test.ts: tests)
└── index.ts              # + speech exports

adapters/speech/kokoro/   # NEW: the real engine (later the Tauri sidecar)
├── pyproject.toml        # the experiment's pinned dependencies, plus spaCy's en_core_web_sm (pinned) instead of pip
├── uv.lock
├── voices.txt            # the curated voice list (copied from the experiment)
├── kokoro_engine.py      # synthesize(text, voice, wav_path) → words (writes the WAV), taken from generate.py
├── server.py             # the HTTP server
└── test_server.py        # stdlib unittest, with a fake synthesizer (no model)

experiments/day3-timing/web/
├── vite.config.ts        # + proxy /api → VOISYNK_ENGINE_URL (default http://127.0.0.1:8787)
├── index.html            # + "Your text" box, a format choice, Read, and a status line
└── src/
    ├── httpEngine.ts     # NEW: createHttpEngine(base = "/api"): SpeechEngine
    ├── main.ts           # samples and your text both go through prepareSpeech
    └── types.ts          # DELETED: SpeechResult described the pre-generated JSON only
```

- **The HTTP client lives in the experiment.** `fetch` isn't in Core's ES2022-only types. It moves to `interfaces/` with the app, like `htmlAudio.ts`.
- **`generate.py` and `generate-all.sh` stay unchanged** as optional batch tools. Their `out/` files are the reference that the live engine must reproduce.
  - About 60 lines of synthesis code end up in both `generate.py` and `kokoro_engine.py`. This is accepted rather than linking the two Python projects.

## Core API

```ts
// core/src/speech/types.ts
/** What to say and in which voice. `text` is speakable text (see toSpeakable), already trimmed. */
export interface SpeechRequest {
  text: string;
  voice: string;
}

/** A speech engine's result: timings for the text it spoke, and audio a Reader can load. */
export interface Speech {
  timing: SpeechTiming;
  /** Owned by the engine (e.g. a URL to a cached file); callers never free it. */
  audio: AudioSource;
}

/** Turns speakable text into timed speech. Implemented per engine, e.g. over HTTP for Kokoro. */
export interface SpeechEngine {
  /** Voice ids this engine can use, in display order. Ids are opaque and stable. Rejects when the engine can't be reached. */
  voices(): Promise<string[]>;
  /**
   * Speak `request.text` exactly as given (no trimming or other normalising), in `request.voice`.
   * Resolves with `timing.text` equal to `request.text`, and words in speaking order with ascending
   * `start`, in seconds from the start of `audio`. The audio stays loadable at least while a Reader
   * holds it. Rejects with an Error whose message a user can read: for a voice not in voices(), an
   * unreachable engine, or a failed synthesis.
   */
  synthesize(request: SpeechRequest): Promise<Speech>;
}

// core/src/speech/prepare.ts
export interface PrepareOptions {
  voice: string;
  format?: SourceFormat; // default "text"
}

export interface PreparedSpeech {
  timeline: Timeline;
  audio: AudioSource;
}

/** Rewrite `source` into speakable text, synthesize it, and place the timings: ready for reader.load/replace. */
export function prepareSpeech(engine: SpeechEngine, source: string, options: PrepareOptions): Promise<PreparedSpeech>;
```

### How `prepareSpeech` works

1. `speakable = toSpeakable(source, { format })`.
2. If the speakable text has no letter or digit (`/[\p{L}\p{N}]/u`), reject with `Error("Nothing to read.")` without calling the engine. That covers blank text, punctuation only, and Markdown that leaves nothing to say.
3. `speech = await engine.synthesize({ text: speakable.speakable.trim(), voice })`. Core trims, so engines in other languages never have to agree with JavaScript on what whitespace is; engines speak the text exactly as given.
4. Return `{ timeline: buildTimeline(speakable, speech.timing), audio: speech.audio }`.
   - The engine returns the text exactly as sent; `buildTimeline` also tolerates surrounding whitespace.
   - A text mismatch rejects with `buildTimeline`'s error.
5. Engine errors propagate unchanged.

**New exports from `index.ts`:**
- types: `SpeechRequest`, `Speech`, `SpeechEngine`, `PrepareOptions`, `PreparedSpeech`
- function: `prepareSpeech`

### `reader.unload()`

`Reader.unload(): void` returns the Reader to the initial state, except `speed`, which is kept: `status "empty"`, `timeline null`, `currentWord -1`, `currentSentence -1`, `error null`.

- It takes a new load id, so any pending load or replace becomes stale.
- It drops any pending resume point.
- It calls `audio.pause()` unless the status was already `"empty"`.
- It does nothing after `dispose()`.
- Because the status is `"empty"`, every playback command is a no-op afterwards, which closes the "old audio plays behind the error" gap.

## The engine server

**Running it:** `cd adapters/speech/kokoro && uv run server.py [--port 8787] [--idle-exit MINUTES] [--cache-dir PATH] [--device auto|cpu|mps|cuda] [--no-warm-up] [--log-level debug|info|warning]`.

- It uses only Python's standard library for the server (`http.server.ThreadingHTTPServer`).
- It binds to `127.0.0.1`.
- **Logging:** Python `logging` to stderr, at `--log-level` (default `info`). One line per event: startup (port, device setting, cache folder), model load (device, seconds including imports), each language's pronunciation setup, each synthesis (audio length, seconds, speed as a multiple of real time, first chunk), warm-up, each speech request (voice, characters, cache hit or miss, time, words), failures (`5xx` at error with the traceback, `4xx` at warning) and idle exit. Plain HTTP request lines are logged at `debug`; malformed requests at warning. torch's and Kokoro's start-up warnings, and the Hugging Face Hub's model-file checks, show only at `debug`, and the phonemizer's "words count mismatch" warnings never.

| Endpoint | Response |
| --- | --- |
| `GET /api/voices` | `200 ["af_heart", …]`: the ids in `voices.txt`, in file order |
| `POST /api/speech` with JSON `{text, voice}` | `200 {text, voice, sampleRate, audio: "/api/audio/<key>.wav", words: [{text, start, end}]}`. `text` is spoken and returned exactly as sent (no trimming). `words` has the same shape and rounding as `generate.py`. |
| `GET /api/audio/<key>.wav` | `200` with the WAV (`audio/wav`, `Cache-Control: public, max-age=31536000, immutable`, since keys are content hashes), or `404`. A single byte `Range` gets `206` with `Content-Range`, or `416` when it lies outside the file; `Accept-Ranges: bytes` is always sent, and the file is streamed. Browsers need ranges to seek. |

### Errors

The body is JSON: `{error: "<message>"}`.

| Case | Status |
| --- | --- |
| A body that isn't JSON, a missing or non-string `text` or `voice`, `text` that is only whitespace, text that isn't valid Unicode (a lone surrogate), or a `Content-Length` that isn't ASCII digits | `400` |
| A POST whose `Content-Type` isn't `application/json` | `415`. Browsers send text/plain cross-site without a CORS preflight; requiring JSON forces one, which this server never allows, so other pages can't make it synthesize. |
| A body over 2 MB (`MAX_BODY`), rejected before it's read | `413` |
| `text` over 100,000 characters | `413` |
| A `voice` not in `voices.txt` | `400` |
| Kokoro raises, produces no audio, or produces no word timestamps | `500` |
| An unknown path | `404` |
| A key that isn't 64 lowercase hex characters (this blocks path traversal) | `404` |

### Cache

- **Key:** `sha256(ENGINE_VERSION + "\0" + voice + "\0" + text)` in hex. `ENGINE_VERSION` is a constant in `kokoro_engine.py` that includes the Kokoro and misaki (phonemizer) package versions.
- **Location:** `--cache-dir`, else `$XDG_CACHE_HOME/voisynk/speech`, else `~/Library/Caches/voisynk/speech` on macOS, else `~/.cache/voisynk/speech`.
- **Files:** `<key>.json` (the response body) and `<key>.wav`. Both are written to a temporary file and renamed.
- **Lookup:** a hit is answered from disk without loading the model.
- **Size:** no limit yet.

### Model and memory

- **Device:** chosen when the model loads (`--device auto`: MPS, then CUDA, then CPU), so the port opens without waiting for torch. A device asked for by name that this machine lacks stops the server at start with an error. `PYTORCH_ENABLE_MPS_FALLBACK=1` lets operations the Apple GPU lacks run on the CPU.
- **Warm-up:** a background thread loads the model and speaks one short sentence per language in `voices.txt`, holding the synthesis lock, so a first request waits for it rather than racing it. It counts as activity, so idle exit waits for it. A failed warm-up is logged and changes nothing. `--no-warm-up` loads on the first cache miss instead.
- **Lazy pieces:** each language's pipeline and the espeak data-path fix run on first use.
- **One model:** every language's pipeline (US `a`, UK `b`) shares one `KModel`. By default each pipeline would load its own 327 MB copy.
- **One synthesis at a time:** a lock serializes them. Concurrent requests wait. Cache hits don't take the lock.
- **Lower peak memory:** chunks are written to the WAV as they're produced, rather than collected and joined.

### Connections

- A socket read timeout (30 s by default) drops a client that stalls mid-request, without an answer, so it can't hold a handler, or idle exit, forever.
- A browser aborting an audio download mid-stream is normal and is ignored quietly.
- SIGTERM exits cleanly, so exit handlers run (the espeak workaround's temporary directory is removed).

### Idle exit

With `--idle-exit N`, a background timer shuts the server down N minutes after the last request finished. It's off by default.

## HTTP client (experiment)

`createHttpEngine(base = "/api"): SpeechEngine`:

- **`voices()`:** `GET {base}/voices`.
- **`synthesize(request)`:** `POST {base}/speech`. It returns `{ timing: { text, words }, audio: body.audio }`.
- **Errors:**
  - A network failure, or any response whose body isn't JSON (for example the dev proxy's error page when the engine is down), rejects with `Speech engine not reachable at /api. Start it with: cd adapters/speech/kokoro && uv run server.py`.
  - Any other non-OK response rejects with the server's `error` message, or `HTTP <status>`.
  - A 200 with the wrong shape (voices not an array of strings; speech without a string `audio`, an array `words`, or `text` equal to the request's) rejects with "The speech engine at /api gave an unexpected answer to …", rather than failing later in the Reader.
  - `base` must be exactly "/api" on the page's own origin, because the server answers with root-relative `/api/audio/…` URLs.

## Page changes (experiment)

**Inputs:**
- **Samples:** the 7 sample texts are bundled with `import.meta.glob("../../inputs/*", { query: "?raw", import: "default", eager: true })`. The format is Markdown for `.md`, otherwise text.
- **Your text:** a textarea, a Text/Markdown select, and a **Read** button.
- **Voices:** the voice dropdown is filled from `engine.voices()` at startup. It keeps `af_heart` as the default when present. If the engine is unreachable, the page shows the error, and Read and the sample dropdown retry.

**Opening text** (picking a sample, or Read):
1. Take a new request id (`requestId`), so only the newest choice ever renders, loads or reports an error.
2. `reader.unload()` and clear the text. The first time, wait for the voice list ("Connecting to the speech engine…"); all choices share one in-flight voices request.
3. Show "Generating speech…" and call `prepareSpeech`.
4. If still the newest choice, render it, show "Loading audio…", `reader.load`, then clear the status.
5. If still the newest choice, log `speech ready in X · audio loaded in Y (voice)` to the console.

**Changing voice:**
- With the same source text and format as what the Reader holds (`opened`; the last choice is `chosen`), it does `prepareSpeech` in the new voice and then `reader.replace`, which keeps the place. Otherwise it opens the text as above.

**On any failure** for the newest choice: `reader.unload()`, clear the text, show the error, and forget `opened`.

**Unchanged:**
- the controls and the keyboard
- highlighting and click-to-seek
- the unmapped list
- the spoken-text toggle
- the error box rules (Reader errors are shown and hidden as they change)

**Removed:** fetching `out/*.json`, `*.speakable.json` and `voices.json`; `fetchManifest`; `fillVoices`' manifest logic; `vite.config.ts`'s `publicDir: "../out"`.

## Testing

- **`core/src/speech/prepare.test.ts`,** with an in-test fake engine. It checks that:
  - the engine receives the speakable text, not the source (for example, `users.json` → "users dot json")
  - Markdown format is applied
  - blank text rejects with "Nothing to read." without calling the engine
  - the timeline is built from the engine's timing
  - the audio is passed through
  - an engine error propagates
  - a text mismatch propagates `buildTimeline`'s error
- **Reader `unload()`** tests in `reader.test.ts`:
  - from stopped, playing, paused and ended, to empty
  - the speed is kept
  - playback commands are no-ops afterwards
  - a pending load becomes stale
  - a pending replace's resume point is dropped
  - one snapshot is published
  - a later `load` works
  - it does nothing after `dispose`
- **`adapters/speech/kokoro/test_server.py`** (stdlib `unittest`). It runs the server in a thread on port 0, with a fake synthesizer and a temporary cache directory, and covers:
  - voices
  - a speech response's shape
  - `400` cases, and `413`
  - unknown voice
  - a synthesizer exception → `500`
  - cache miss then hit (the fake is called once)
  - audio served, unknown key `404`, and a traversal attempt `404`
  - the idle exit fires
  - logging: a miss, a hit and a `4xx` at info/warning, a `5xx` at error with its traceback, request lines only at debug, and the phonemizer kept quiet
  - the warm-up holds the lock, idle exit waits for it, a failed warm-up is harmless, and it speaks once per language
  - the device order (MPS, then CUDA, then CPU), and refusing a missing device, with torch's checks mocked
  - a cache entry without `words` is rebuilt
- **The HTTP client** has no unit tests. It's covered by verification.

## Verification (before calling it done)

1. Root `npm test` and `npm run typecheck` pass, and Core's no-DOM typecheck covers `speech/`. `uv run python -m unittest` passes in `adapters/speech/kokoro`.
2. **The live engine reproduces the reference timings:**
   - Run all 7 samples' speakable text with `af_heart`, and `long` with each of the other 5 voices, through `POST /api/speech`.
   - The `words` must equal the pre-generated `out/<name>.<voice>.json` words **exactly** (the prototype matched 12 of 12 with zero difference), and each WAV must have the same number of samples.
   - The audio itself is not compared sample by sample: Kokoro adds random noise, so the same text generated twice differs slightly while the timings and length stay identical.
3. **Cache:** repeating a request returns in under 100 ms and doesn't load the model. Check by starting a fresh server whose cache already holds the result.
4. **Idle exit:** `--idle-exit 1` exits about a minute after the last request.
5. **The user listens in Chrome:**
   - the Reader checklist on the samples, including seeking near the end of `long` (the audio now comes from the engine, which must serve byte ranges)
   - pasting text in both Text and Markdown
   - a voice switch on pasted text that keeps the place
   - opening the page with the engine stopped (a clear error; Play does nothing), then starting the engine and retrying

## Docs

- **TECHNICAL_DECISION.md:** a dated note.
  - Kokoro runs as a local Python HTTP engine behind `SpeechEngine`, with the measured numbers above.
  - Whether to ship a frozen-Python sidecar (about 1 GB or more) or an ONNX engine (smaller, but word timestamps and phonemizer quality are unproven) is decided in the packaging sub-project, after a spike.
- **FINDINGS §7f:** live speech, how fast it is, and how well it matches the reference.
- **README:** the engine command, next to the dev server command.

## Out of scope

- Segmented or streamed playback, and chunked first-audio.
- Packaging, the sidecar, ONNX, and code signing.
- A cache size limit.
- Voices beyond `voices.txt`, and non-English voices.
- Remembering the last text or voice.
- A Reader "generating" status.
- A request timeout on the page: a hung engine leaves "Generating speech…" up until another choice.
- Cancelling a synthesis that a newer choice has superseded (the page ignores its result; the engine still finishes it).
- DNS-rebinding protection (a `Host` allowlist). It conflicts with Vite's dev proxy, so it belongs with the sidecar in the packaging sub-project.
