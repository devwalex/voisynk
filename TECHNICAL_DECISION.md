# Voisynk Day 3: Technical Decisions

## Goal

Turn the architecture from Day 2 into concrete technical decisions.

The goal is not to build the application yet.

The goal is to answer:

* What language should the Core use?
* How will speech generation work?
* How will word timing work?
* How will the Core communicate with speech engines?
* How will audio playback work?
* What should the MVP stack look like?
* What is the smallest experiment that proves the architecture works?

---

# 1. Runtime and Language

Voisynk will use **TypeScript for the Core** and **Python for TTS/AI components**.

```text
TypeScript
    ↓
Voisynk Core
    ↓
Speech Interface
    ↓
Python TTS / AI
```

## Why TypeScript for the Core?

The Core is primarily responsible for:

* text processing
* reading state
* playback state
* timing coordination
* speech engine orchestration
* events
* application logic

It does not need heavy numerical or machine-learning computation.

TypeScript is also a language I already know well.

Therefore, using TypeScript allows me to move faster while keeping the Core strongly typed.

## Why Python for TTS?

Most modern open-source TTS and AI models have strong Python support.

Python is therefore a better boundary for:

* TTS models
* speech processing
* audio processing
* alignment models
* future AI functionality

This gives Voisynk a clear separation:

```text
Application Logic
      ↓
TypeScript
      ↓
Speech Boundary
      ↓
AI / TTS
      ↓
Python
```

---

# 2. The Core Must Not Depend on a Specific TTS Model

Voisynk should not directly depend on:

```text
Qwen3-TTS
```

or:

```text
Piper
```

or:

```text
Kokoro
```

Instead:

```text
Voisynk Core
      ↓
Speech Engine Interface
      ↓
┌───────────────┬───────────────┬───────────────┐
│               │               │
Piper         Kokoro        Qwen3-TTS
```

The Core only knows that a Speech Engine can turn text into speech.

It should not care which model is doing the work.

This gives us **Speech Engine Replaceability**.

For example:

```text
Core → Piper
```

can later become:

```text
Core → Qwen3-TTS
```

without changing the Core's reading logic.

---

# 3. Local-First Architecture

The MVP should work completely locally.

There should be no requirement for:

* cloud APIs
* accounts
* authentication
* internet access
* remote servers
* uploading text

The basic flow is:

```text
Voisynk
   ↓
Local Speech Engine
   ↓
Local TTS Model
   ↓
Audio
```

This supports the project's principles:

* Offline first
* Privacy first
* Free
* Open source

---

# 4. TTS Engine Decision

Possible initial TTS candidates include:

* Piper
* Kokoro
* Qwen3-TTS

The decision should not be based only on voice quality.

Voisynk has an additional requirement:

> We need reliable word-level timing.

The important question is therefore:

```text
Can the engine produce:

Text → Audio + Word Timings
```

rather than only:

```text
Text → Audio
```

A TTS engine with excellent voice quality but poor timing support may require an additional alignment step.

Therefore, we should benchmark the candidates before committing to one.

---

# 5. Word Timing Is a Core Requirement

Voisynk is not simply:

```text
Text → Audio
```

It is:

```text
Text → Audio + Word Timing
```

The timing allows Voisynk to know which word is currently being spoken.

For example:

```text
Text:

Hello, welcome to Voisynk.
```

Could produce:

```text
Word              Start       End
-------------------------------------
Hello             0.00s       0.42s
welcome           0.50s       0.91s
to                0.95s       1.08s
Voisynk           1.12s       1.75s
```

During playback:

```text
Current audio time = 0.63s
```

Voisynk can determine:

```text
Current word = "welcome"
```

The UI can then highlight:

```text
Hello, [welcome] to Voisynk.
```

---

# 6. TTS Does Not Always Provide Timing

Some TTS systems can produce:

```text
Text
  ↓
Audio
```

but not:

```text
Text
  ↓
Audio + Word Timings
```

This creates an important architectural problem.

Voisynk therefore needs to separate:

**Speech generation**

from:

**Speech alignment**

---

# 7. Alignment Engine

The architecture becomes:

```text
                 Text
                   ↓
                TTS Engine
                   ↓
                 Audio
                   ↓
              Alignment
                   ↓
             Word Timings
```

If the TTS engine already provides timing:

```text
Text
 ↓
TTS
 ↓
Audio + Word Timings
```

No additional alignment is required.

If it does not:

```text
Text
 ↓
TTS
 ↓
Audio
 ↓
Aligner
 ↓
Word Timings
```

The Core should not care where the timing came from.

It only needs the final result:

```text
SpeechResult

    ├── audio
    │
    └── wordTimings
```

This gives us **Timing Independence**.

---

# 8. SpeechResult

Conceptually, the Core should receive something like:

```text
SpeechResult {
    audio,
    words: [
        {
            text,
            start,
            end
        }
    ]
}
```

For example:

```text
SpeechResult {
    audio: "speech.wav",

    words: [
        {
            text: "Hello",
            start: 0.00,
            end: 0.42
        },
        {
            text: "welcome",
            start: 0.50,
            end: 0.91
        },
        {
            text: "to",
            start: 0.95,
            end: 1.08
        },
        {
            text: "Voisynk",
            start: 1.12,
            end: 1.75
        }
    ]
}
```

The Core does not need to know whether these timings came from:

* the TTS engine
* an alignment model
* another timing algorithm

---

# 9. Audio

For the MVP, audio does not need to be complicated.

We can start with:

```text
WAV / PCM
```

There is no need to immediately optimize for:

* streaming
* compression
* advanced codecs
* remote audio delivery
* audio caching infrastructure

The first goal is simply:

```text
Generate audio
→
Play audio
→
Track playback time
```

Optimization can come later.

---

# 10. Reading State

Voisynk needs a central reading state.

Conceptually:

```text
ReaderState {
    document,
    currentWord,
    currentSentence,
    currentTime,
    isPlaying,
    speed
}
```

The Core should control this state.

The UI should display it.

For example:

```text
Core

currentWord = 15
currentTime = 8.42
isPlaying = true
speed = 1.0
```

The UI simply reflects that state.

---

# 11. Playback Controls

The Core should expose simple reading operations:

```text
play()
pause()
resume()
stop()

setSpeed()
```

The UI should not implement its own playback logic.

Instead:

```text
UI
 ↓
Core.play()
```

and:

```text
Core
 ↓
Playback
 ↓
State changes
 ↓
UI
```

---

# 12. Events

The Core can communicate important changes to the UI through events.

Examples:

```text
wordChanged
playbackStarted
playbackPaused
playbackStopped
```

For example:

```text
Audio time:
0.20s → word 1

0.50s → word 2

0.95s → word 3
```

The Core emits:

```text
wordChanged(1)
wordChanged(2)
wordChanged(3)
```

The UI then highlights the corresponding word.

---

# 13. Desktop Application

For the first real desktop UI, the proposed stack is:

```text
React
   +
Tauri
   +
TypeScript
```

However, the Core must not depend on Tauri.

The architecture should remain:

```text
             Voisynk Core
                  ↑
                  │
              Interface
                  │
                Tauri
                  │
                React
```

This is important because Voisynk eventually needs multiple interfaces:

```text
Desktop
Browser
Terminal
Mobile
```

The Core should remain reusable.

---

# 14. Proposed MVP Stack

| Layer                  | Technology                 |
| ---------------------- | -------------------------- |
| UI                     | React                      |
| Desktop Shell          | Tauri                      |
| Core                   | TypeScript                 |
| TTS / AI               | Python                     |
| Speech Boundary        | Local process/API boundary |
| Initial TTS Candidates | Piper / Kokoro             |
| Future Advanced TTS    | Qwen3-TTS                  |
| Audio                  | WAV / PCM                  |
| Storage                | None initially             |
| Database               | None                       |
| Cloud                  | None                       |
| Authentication         | None                       |
| Backend Server         | None                       |

---

# 15. Do Not Build a Node Backend Yet

Because I am a backend engineer, it may be tempting to create:

```text
React
   ↓
Node.js API
   ↓
Python API
   ↓
TTS
```

But the MVP does not need this.

Everything can initially run locally:

```text
Tauri / React
       ↓
Voisynk Core
       ↓
Local Speech Engine
       ↓
Local TTS
```

A separate local service/process boundary should only be introduced when it provides a real benefit.

The architecture should not become complicated just because I know backend development.

---

# 16. The Three Core Architectural Principles

After Day 3, Voisynk has three important principles.

## 1. Source Independence

Anything that can produce text should eventually be able to feed the Core.

```text
PDF
Web
Clipboard
OCR
Terminal
Text
   ↓
Text
   ↓
Voisynk Core
```

The Core does not care where the text came from.

---

## 2. Speech Engine Replaceability

The Core depends on a speech capability rather than a specific TTS model.

```text
Core
 ↓
Speech Engine
 ↓
Piper / Kokoro / Qwen3-TTS / Future Engine
```

Changing the speech engine should not require rewriting the Core.

---

## 3. Timing Independence

The Core needs word timing, but it should not care who produces it.

```text
TTS with timing
       ↓
Word Timings
```

or:

```text
TTS
 ↓
Audio
 ↓
Aligner
 ↓
Word Timings
```

Both should produce the same result for the Core:

```text
SpeechResult
 ├── Audio
 └── Word Timings
```

---

# 17. Current Architecture

The architecture after Day 3 is:

```text
                         INPUT
                           ↓
                          TEXT
                           ↓
                  ┌─────────────────┐
                  │  VOISYNK CORE   │
                  └────────┬────────┘
                           ↓
                     Speech Engine
                           ↓
                 ┌─────────┴─────────┐
                 ↓                   ↓
            TTS + Timing             TTS
                                      ↓
                                   Aligner
                                      ↓
                                Word Timings
                 └─────────┬─────────┘
                           ↓
                     SpeechResult
                    ┌──────┴──────┐
                    ↓             ↓
                  Audio      Word Timings
                    │             │
                    └──────┬──────┘
                           ↓
                          UI
                           ↓
                    Word Highlighting
```

---

# 18. Day 3 Experiment

Before building a polished application, prove the hardest part in isolation.

The experiment should be:

```text
"Hello, welcome to Voisynk."
            ↓
       Local TTS
            ↓
        audio.wav
            +
       word timings
            ↓
        Audio Playback
            ↓
     Current playback time
            ↓
      Determine current word
            ↓
       Print/highlight word
```

The experiment should prove that:

1. Local speech generation works.
2. Audio can be played locally.
3. Word timings can be obtained.
4. Playback time can be tracked.
5. The current word can be determined from playback time.
6. The current word can be highlighted.

Only after this works should we build the polished UI.

---

# 19. Day 3 Outcome

The most important realization from Day 3 is:

> Voisynk is not primarily a TTS application.

It is a **reading engine**.

TTS is one component.

The real experience is:

```text
Text
 ↓
Understand text structure
 ↓
Generate speech
 ↓
Know where speech is in the text
 ↓
Play speech
 ↓
Track reading position
 ↓
Highlight what is being read
```

The core product capability is therefore:

```text
Text + Speech + Timing + Playback
```

Everything else can eventually plug into this foundation.

---

# 20. Speech Engine (2026-10-15)

Kokoro (§4) now runs as a **local Python HTTP engine** behind Core's `SpeechEngine` interface (`adapters/speech/kokoro/server.py`). Core never fetches anything itself: `prepareSpeech` calls the interface, and the engine returns word timings plus an audio URL it owns.

Measured on the development Mac (CPU, `af_heart`):

| Measure | Value |
| --- | --- |
| Cold start | about 8 s (imports 5.3 s, model load 2.7 s), paid on the first request that misses the cache |
| Generation speed | 0.15–0.21× real time: a 105 s text takes about 16 s |
| On the Apple GPU (MPS, warm) | 0.06–0.11× real time: the same text takes about 7 s, with identical word timings; model load about 1 s |
| Memory | about 1.0 GB after the model loads (one model, shared by US and UK voices); about 2.0 GB peak during a 105 s text |
| On disk | Python environment 909 MB (torch 553 MB); model 327 MB, plus about 0.5 MB per voice |

The engine picks the fastest device by itself (Apple GPU, then NVIDIA, then CPU; `--device` overrides) and warms up in the background at start, because the first GPU run compiles kernels and is several times slower. It logs each step with its timing to stderr (`--log-level`). Machines without a GPU stay at CPU speed, so the next sub-project, fast first audio, is designed for the CPU first.

How it stays light: the model loads once (in the start-up warm-up, or on the first miss with `--no-warm-up`), results are cached on disk (a repeat takes about 1 ms and never loads the model), and `--idle-exit N` frees all of it after N idle minutes. During playback the engine only serves the finished audio file; its responses can be cached forever (the URLs are content hashes), so the browser rarely needs to ask again.

**Still to decide, in the packaging sub-project, after a short spike:** how the engine ships without a Python install.

- **Frozen Python sidecar** (for example PyInstaller, started by Tauri): the same code and timings we validated, but likely 1 GB or more per platform, mostly torch.
- **ONNX engine** (Rust in Tauri, or in the webview): much smaller, but whether it gives word timestamps, and whether its phonemizer matches misaki + espeak, is unproven.

Either one plugs in behind `SpeechEngine` without changing Core, the Reader or the UI.

Notes for that sub-project, from reviewing this one:

- **The webview's origin won't be the engine's.** Audio URLs are root-relative (`/api/audio/…`), the server sends no CORS headers, and it answers the browser's CORS preflight with 501. Tauri needs a proxy or custom protocol, or a CORS allowlist plus absolute audio URLs; plan it together with a `Host` allowlist against DNS rebinding. Cached JSON stores the audio URL, so a URL change needs per-response URLs or a cache-version bump.
- **Windows:** the macOS espeak workaround builds a folder of symlinks, which fails on Windows without Developer Mode, so it should run on macOS only. Windows has no SIGTERM, so exit handlers won't run there.
- **Linux:** torch pulls about 43 `nvidia-*` CUDA packages; a frozen sidecar needs the CPU-only torch index, which gives up CUDA. Whether to ship a GPU build is part of the size decision.
- **The warm-up costs memory at start:** the model (about 1 GB) loads as soon as the engine starts, not on the first request. With the app starting the engine on demand and `--idle-exit`, that's the right trade; decide when the app starts it.
- **Long texts:** the 100,000-character limit means about 20 minutes of synthesis holding the one-at-a-time lock, with no cancellation. A lower limit may be wiser until segmented synthesis exists.
- Leftover temporary files from a killed engine (`.*.tmp` in the cache, `espeak-data-*` in the temp folder) are worth sweeping at startup.

---

# 21. Reading in Pieces (2026-10-17)

Whole-text synthesis made the listener wait about 15% of the audio length on the CPU (8–20 s for a long pasted text). Now Core reads a text **in pieces**: `createSpeechDocument` cuts the speakable text at sentence ends, makes the pieces in the background through the unchanged `SpeechEngine`, one request at a time, and the Reader plays them back to back.

- **Sizes:** a run's first piece is at most 100 characters, and each next one at most twice as long as the piece before (at least 100, at most 400). The first piece is about 7 s of audio, so it's ready in about a second even on the CPU, and each next piece is made faster than the one before it plays (up to about 2.4× speed on the CPU; a piece after a very short one, such as a heading, can buffer briefly). A seek into unmade text starts a new run there.
- **Why in Core, not in the engine:** any engine (Kokoro today, maybe ONNX later) gets it for free; each piece is an ordinary cached request, so rereads and voice switches reuse pieces; and cancelling is just not asking for the rest.
- **Joins:** each piece is its own WAV, preloaded through the browser cache, with a short gap at sentence ends. Inaudible joins (MediaSource with Opus or AAC) stay possible behind the same interfaces if listening says they're needed.

Measured on the development Mac, warm, all 7 samples with `af_heart`:

| | Before (whole text) | Now (first piece) |
| --- | --- | --- |
| CPU | 0.5–16 s before anything plays | 0.4–1.7 s (most about 1 s) |
| Apple GPU | 0.3–7 s | 0.2–0.7 s |

Every sample is complete: no more unmapped words than the whole-text reference, and the total audio length within 2% of it. CPU-only machines now start reading within about a second too; the GPU roughly halves that, and makes the whole text about twice as fast.

**Closed from §20:** long texts no longer hold the engine for minutes: each request is one piece of at most 400 characters, so a new text or voice waits for one piece at most.

**Still open:**
- An engine idle for a few minutes answers its next request 1–2 s slower on the CPU (the OS reclaims the idle process's memory). A keep-warm, or a re-warm when the page opens, would hide it.
- A piece in flight can't be cancelled inside the engine: a new text or voice can wait behind it for up to about 5 s on the CPU (the 400-character cap bounds it).

---

# 22. Desktop App (2026-10-23)

The first real interface is a **macOS menu-bar app** (Tauri v2 + React, as §13 proposed): select text anywhere and press ⌥Space, or drag a box over any part of the screen (⌥⇧Space), and a small panel next to the text reads it with the moving word highlighted. Spec: `docs/superpowers/specs/2026-10-18-desktop-app-design.md`.

- **Where the code lives:** Core is unchanged in shape (its API was tidied). The web-view adapters moved from the experiment into `@voisynk/browser`, which the app and the experiment share. Rust is the app's backbone: menu bar, windows, shortcuts, settings, and the engine and helper processes, mostly through official Tauri plugins. The macOS-specific work is a small Swift command-line helper, `voisynk-mac`, which the app runs and reads JSON from: the selected text (from the app's own ⌘C copy, with the clipboard restored; Accessibility for where it is) and the text in a screen rect (ScreenCaptureKit + Vision, on-device). Windows and Linux would get a sibling helper, with no change to Core or the UI.
- **The engine and the web view (closing the §20 note):** the app's windows call the engine directly. The engine sends CORS headers only to origins given with `--allow-origin` (the Vite dev server, or `tauri://localhost`), refuses other origins, and refuses any request whose `Host` isn't `127.0.0.1` or `localhost`, against DNS rebinding. `@voisynk/browser` makes the root-relative audio URLs absolute against the engine's address.
- **The engine's life:** the app starts it at launch on a free port and keeps it running. `--exit-with <app pid>` ends it if the app is killed.
- **Staying small and fast (measured on the development Mac):**
  - PyTorch kept every request's Apple GPU buffers, about 45 MB a request, since each text has its own length: the engine reached 14 GB in a day, swapped out, and the first request after a pause took 4–16 s. Emptying the MPS cache after each synthesis keeps it at about 2 GB, at no cost in speed.
  - macOS still pages an idle engine out within minutes on a busy Mac (first request 1.3–3.6 s after 12–20 idle minutes). `--keep-warm 3` speaks one short word after each 3 idle minutes, about 0.3–0.5 s of work, which keeps that at 0.6–0.8 s (warm: about 0.45 s).
- **The log** (`~/Library/Logs/Voisynk/engine.log`) is written for people: the app marks where each reading starts, and the engine logs one line per piece with the start of its text.

**Closed from §21:** the idle slowdown (the keep-warm).

**Still open:** a new reading still waits behind the previous reading's piece in flight; text copied from some pages starts with U+FFFC (FINDINGS §7h). Packaging (no Python install), the cache's size and format, and reading quality are the next sub-projects.

---

# 23. Packaging (2026-10-25)

Voisynk now installs from a `.dmg` (`npm run package -w apps/desktop`) and runs on an Apple Silicon Mac with no Python, no `uv` and no copy of the repository. Spec: `docs/superpowers/specs/2026-10-25-packaging-design.md`.

- **A small app, set up on first launch (closing the §20 question):** the app (61 MB; the `.dmg` 28 MB) carries the engine's code and `uv.lock`, the Swift helper and a pinned `uv`. Its first launch installs the engine into `~/Library/Application Support/Voisynk`: a Python that uv downloads, the locked packages, and the model and voices from one pinned Hugging Face revision, each file checked against its sha256. About 1.2 GB, under 4 minutes on the development Mac from an empty cache; offline after that. App updates stay small; the engine is set up again only when its `uv.lock` or file list changes (`installed.json` records both).
- **PyTorch stays (not ONNX):** the frozen-Python-vs-ONNX choice became "PyTorch, installed by uv", because the engine is downloaded once rather than shipped with every update, and the other models users may later choose between are PyTorch-only too. Running Kokoro on onnxruntime, still with misaki, is the likely route to Intel and older Macs.
- **An engine catalog** (`adapters/speech/catalog.json`) lists the engines, each with its own environment and files per platform (`macos-arm64`), ready for the model picker. Kokoro is the only entry.
- **The engine runs with its own Python** (`env/bin/python`), so a start never touches the network; the `uv run --offline` workaround from §22 is gone.
- **Signing:** a self-signed "Voisynk Local" certificate keeps macOS's Accessibility and Screen Recording grants across updates (an ad-hoc signature changes every build). Developer ID and notarization later need only another identity.
- **Lessons from the prototype:**
  - Python wrote `__pycache__` into the signed bundle's resources and broke its seal: the engine runs with `PYTHONDONTWRITEBYTECODE=1`, its packages' bytecode compiled at setup.
  - The first start after setup loads the model in about a minute (4 s later), as macOS checks the new libraries; the Welcome window says so.
  - Tauri's `.dmg` bundler scripts Finder and timed out; `hdiutil` makes the disk image.
  - Tauri checks `externalBin` on every build, so the bundle settings live in `tauri.bundle.json`, merged in only when packaging.
- **Tightened (from §22's review):** a strict CSP for the built app, one capability per window allowing only its own commands, and the reader's Open… dialog run from Rust.
- **From the reviews:**
  - Downloads retry in Rust, resuming from the `.part` file each time, until 3 retries in a row make no progress: curl's own `--retry` started the file over and didn't retry a dropped connection.
  - Quitting during setup cancels it and waits up to 3 s for it to end, so no download outlives the app and writes into the `.part` file the next launch resumes. Setup also checks for a cancel just before it records the install, and Repair takes `setup.lock`, so a cancelled setup never records an install that Repair has just removed.
  - A screen reader hears setup's steps, not every megabyte: the panel's line has no percentage, and the Welcome window's count sits outside its live region (and in the progress bar's `aria-valuetext`).
- **Found while verifying: Repair could leave a broken environment.** Finder writes `.DS_Store` files into folders it shows, so removing `env` in place stopped halfway ("Directory not empty"). uv won't install over a folder that isn't a Python environment, so every Retry failed. Repair now renames `env` aside before removing it, and setup removes what was set aside. Setup also starts an environment over when its Python is missing (half-removed, or the shared Python deleted); a working one is still updated in place.
- **Found while verifying: a slower first piece (to consider later):**
  - **What happens:** in the installed app, pieces took about twice as long as in development; a first piece took 1.4–2.6 s instead of 0.7–1.3 s.
  - **The cause:** on the Apple GPU, PyTorch compiles kernels for each exact frame count it hasn't run yet, about 0.6 s, almost all in the pitch predictor (`F0Ntrain`) and the decoder. macOS keeps the compiled kernels on disk per program. The development engine runs on python.org's Python, whose cache had months of frame counts in it (950 MB). The installed engine has its own Python with an empty cache, so almost every new length paid the compile.
  - **What it isn't:** nothing broke. Packages and torch are identical, and an engine started from the terminal is just as slow. A length it has seen before is as fast as in development (0.3–0.45 s). So it speeds up with use, but a new user would see slow starts for weeks.
- **Tried in a prototype (not built): rounding each piece's frame count up to a few fixed sizes.**
  - **How:** lengthen the closing pad token's duration up to the size, then cut the extra audio off. That's 31 sizes: steps of 32 frames up to 512, then about 6% apart, up to 1,632 frames (40 s). Compiled once in 21 s, a new sentence's first run took 0.41–0.52 s on average, against 0.77–0.81 s exact.
  - **Kokoro needs three changes** (it can pad text tokens but not frames), swapped in at runtime and leaving the installed package untouched:
    - The frame timeline gets the longer closing pause.
    - `AdaIN1d`'s instance norm averages over the real frames only. Padding alone made the audio 2–12% louder. The sums are matrix-vector products with a 0/1 mask, at the padded size so nothing new compiles. A first, elementwise version made the decoder twice as slow.
    - `F0Ntrain`'s bidirectional `shared` LSTM runs as its two directions, the backward one fed the real frames reversed through a fixed-size index. Padding alone moved pitch 30–160 cents on average.
  - **Measured against exact output:**
    - Pitch differs by 0.3–1 cent on average (about 5 cents is the threshold of hearing) and loudness by about 1%. Word timings are unchanged.
    - A one-word piece ("Yes.") differs by about 10 cents and is 5% louder.
    - A spectral distance stays at about 3.9 dB against 0 for identical output. That is phase drift from the tiny pitch difference: nudging exact pitch by 0.17 cents alone scores 2.5–3.1 dB.
  - **If we do it:** Apple GPU only (CPU and CUDA keep exact lengths); short sizes compiled in the warm-up, the rest a few at a time while idle; pieces over the largest size stay exact; a test comparing rounded and exact pitch on a fixed sentence, to catch a Kokoro upgrade.
  - **Alternatives:**
    - Copy Kokoro's model code into the engine and change it there.
    - Propose padding support to Kokoro itself.
    - Use a fixed-size runtime (Core ML with enumerated shapes, or ONNX) as another catalog engine.
    - Accept the warm-up.
    - Run the first piece on the CPU (0.4–1.2 s, no compile).

- **Found while verifying: an engine update needs the internet (to consider later).** A new `uv.lock` usually names package versions that aren't in uv's cache yet, so `uv sync` downloads them. A new Python version or new catalog files need the internet too. Repair works offline while the shared Python and uv's cache are still there; the cache sits in `~/Library/Caches`, which cleaner apps empty. Offline, `uv` fails while downloading, before it changes anything, so the old environment still works. But the app shows "setup failed" and doesn't start the engine ([engine.rs](apps/desktop/src-tauri/src/engine.rs), `set_up`), so there's no speech until the Mac is back online. Falling back isn't automatically safe either: the new app's engine code (`server.py`) may need the new packages. Two possible fixes:
  - Keep the previous engine code beside its environment and run that pair until the update succeeds.
  - Say the update needs the internet, and stay on the old version until it can run.

**Still open:** Developer ID, notarization and auto-update for other people's Macs; Intel, Windows and Linux; the installed engine's slower first piece on the Apple GPU (above); an engine update made offline leaves no speech (above); the cache's size and format (C) and reading quality (D) are next.

---

# 24. Speech cache (2026-10-28)

The speech cache (`~/Library/Caches/voisynk/speech`) no longer grows without end: it stays under 500 MB, plus whatever was used in the last hour, shrinks when the disk is low, and Settings shows its size with a "Clear cache" button. Spec: `docs/superpowers/specs/2026-10-28-cache-design.md`.

- **For speed only:** a piece read again plays at once instead of being made again. Losing a piece costs only the time to make it again, so the engine deletes pieces freely. Keeping readings to listen to later would be a separate feature.
- **500 MB, the piece used longest ago first:** about 2.9 hours of speech. A piece's last use is the later of its two files' modified times (another engine re-making a piece swaps in its `.wav` first); an answer from the cache and every audio request (each byte range) count as a use, and are marked before the piece is read. Just before deleting a piece, the engine reads its times again, so a piece used since the scan stays. The engine trims at start and after each new piece. It reads the folder each time rather than keeping a count, about 1,200 files at the limit, so a dev engine and the installed one can share the folder.
- **Pieces used in the last hour are never deleted**, by the limit, by low disk or by Clear. The reader makes a whole text's pieces ahead, as fast as the engine can (a 20-minute article in 2–4 minutes), so a piece can wait a long time before it is played; an hour covers readings up to about an hour. (The first design said 10 minutes, assuming only the playing and the next piece mattered; the branch's final review found the reader makes them all ahead.) A time more than an hour in the future (a clock set back, a restored backup) counts as old, so no piece becomes impossible to delete.
- **Low disk:** under 5 GB free on the cache's disk, the cache keeps only the pieces used in the last hour. New pieces are still made and played, then deleted once they're no longer in use. The engine logs when this starts and ends.
- **Clear cache** is `POST /api/cache/clear`, which must be JSON (`{}`) like `/api/speech`. Browsers then preflight it, which the engine allows only for the app's origin, so a web page can't clear the cache. `GET /api/cache` gives the size, the limit and whether the disk is low.
- **Settings** asks for the size when it is shown and after a clear. No refresh starts during a clear: the engine's size request doesn't wait for the clear, so it could read the folder before the deletion and make Clear look like it did nothing.
- **The cache never fails speech:** a piece that can't be marked as used (a read-only disk, a file owned by another user) is logged and still served; a trim logs its errors and carries on; an audio file deleted mid-request answers 404, and the engine opens the file before it answers, so a delete after that can't cut the reply short.
- **WAV stays** (mono, 16-bit, 24 kHz: 48 KB a second). With a limit, compressing would only add a codec to the engine and a decoding step before every play, for files that are deleted freely anyway.
- **The rules live in the engine** (`adapters/speech/kokoro/speech_cache.py`), the only program that writes the cache, so nothing races it, and the browser interface gets the limit too. A second engine moves the module to a shared place.

**Closed from §23:** the cache's size and format.

**Still open:** a reading longer than about an hour, or paused for longer, loses its unplayed pieces to a Clear or low disk and stops with "Could not load audio"; the reader asking the engine again for a missing piece is the first item of 4d; `/api/audio` answers requests that carry no `Origin`, so a web page that knows the engine's port could check with `<audio src>` whether a given text and voice were ever spoken (true before the cache too); the uv download cache (844 MB as Finder counts it; uv clones packages from it into the environment, so its real cost is unknown). Reading quality (D) and highlighting in place on the original text (E) are next.

---

# 25. Highlighting selections in place (2026-10-29)

When Voisynk reads a selection, the spoken word is now highlighted on the original text, in the app it came from, and the panel shrinks to a small bar of controls. Built from the probe (`experiments/in-place-highlight/FINDINGS.md`). Spec: `docs/superpowers/specs/2026-10-29-in-place-highlight-design.md`.

- **Three Accessibility ways, the first that places at least half the words:**
  - Plain ranges (AppKit text views: TextEdit, Notes, Xcode).
  - Text markers by index (WebKit: Safari, Mail), each word's range asked back for its text and shifted onto it when it's a little off.
  - Static text (Chromium, Electron, PDFs, VS Code in screen-reader mode): the page's text elements under the selection, looked through for at most 1 s.

  When none does, the app is asked to build its Accessibility tree (`AXManualAccessibility`, then `AXEnhancedUserInterface`), for up to 3 s each, and the switch that helped is set back when the reading ends. The copy is matched to the app's text forgivingly: the invisible characters some apps put in their text are skipped, and the match picks up again after a difference. A word that can't be matched just gets no highlight.
- **A helper session per reading** (`voisynk-mac highlight`): Accessibility elements only work in the process that found them, so one long-running helper finds the words, follows them and draws the highlight, talking to the app in lines of JSON. Every session has an id, and anything for another session is dropped. It asks only for the current word and sentence, on each word and every 100 ms, so it follows scrolling. It ends with the reading, the panel closing or Voisynk quitting.
- **The drawing:** one see-through, click-through window per screen, above other windows: a fill (or underline, or outline) on the word and a faint band over the sentence's lines, in a colour from Settings. It's hidden while the word is off screen: outside the app's window, on no screen, or under another window.
- **The panel becomes a bar** (previous, play, next, speed, voice, open, close) while the word is highlighted in the app, and a reading in the app starts as the bar, with loading on play, so the full panel never shows only to shrink away. It opens in full when the words can't be placed or are lost, or the word stays off screen for 0.5 s. The user can open or shrink it in any reading. A panel placed in a bottom corner or above the text keeps its bottom edge as it resizes.
- **The app's own selection is taken away** once the words are placed, so its blue doesn't mix with the highlight. Chrome and VS Code accept a new selection through Accessibility and ignore it, so then as a person would: ← in editable text, else a click at the first word's left edge, only where nothing covers the app and not on a link or control, with the pointer put back.
- **⌥-click on a word in the app reads from there.** An event tap on a thread of its own takes only ⌥-clicks that land on the text's window with nothing in front of them (the Dock's screen-wide window doesn't count) and on a word. Every other click goes on to the app at once, and an ⌥-click waits at most 0.5 s.
- **The reading log** says how each reading went in the app: the way used, words placed and unmatched, how the selection was taken away, why the words weren't placed or were lost, and why an ⌥-click went on to the app.
- **Found while checking:**
  - WebKit can play an `<audio>` that has played to its end from its start after a seek, while its time stays at the target (seen once, after it sat ended for 30 s), so the highlight stuck while the audio carried on. A seek on an ended element now loads the source again (from the cache) before setting the time.
  - Brave's 0×0 word rectangles on a page opened before anything asked for positions lasted until the page was reloaded (probe step 1).
  - After a display was unplugged, the panel (made to float on every desktop) stayed on one desktop out of view until Voisynk restarted: the reading went on unseen, and the word in the app stopped moving, as a hidden web view runs no animation frames and so the reader got no ticks. The panel and the picker are now set to float on every desktop again each time they show (2026-11-01; not yet seen to happen again, which needs a display unplugged with Voisynk running).
    - It happened again without a display change (2026-11-05), and the cause was another: when another app leaves full screen, macOS keeps a menu-bar app's hidden floating windows (the panel and the picker, between readings) on the desktop it goes back to only, though they still say they're on every desktop. Setting it again didn't help, as the setting went off and on in one turn of the main thread, which doesn't reach macOS (both reproduced in a test app). It now goes off, then on in a later turn (on the main dispatch queue: Tauri's `run_on_main_thread` runs at once when called on the main thread), which puts the window back on every desktop: seen on the Mac, the panel stuck on one desktop showed on another and was back on every desktop.
  - The first reading after each launch fell back to the panel ("Voisynk is in front"), then, once the front was handed back, lost VS Code's selection. Tauri's web-view layer (wry) asks macOS to activate the app for every web view it creates (`NSApp.activate()`, "to keep the window on top"), all at launch. macOS doesn't grant it then, but holds it, and grants it the first time the app shows any window (key or not, even a non-activating panel) while the app that launched it is in front: with `tauri dev` run in VS Code's terminal, the first ⌥Space in VS Code. `deactivate()` and yielding the front don't cancel it (reproduced in a test app). Now:
    - At launch, the panel is shown unseen for 200 ms, which uses the request up, and the front goes back to the app that had it.
    - The selection carries its app's process id, which the highlight session uses instead of the app in front.
    - Voisynk still hands the front back to that app if it took it within a second of showing the panel.
    - Taking the selection away waits up to 0.5 s for the app to be in front again.

    An installed Voisynk is launched by macOS (at login, or from Finder), so this mostly affects development. Checked with an app-activation monitor: no front change at the first reading, with VS Code or Finder in front at launch.

**Closed from §24:** highlighting in place on the original text (E), for selections.

**Still open:**
- Screen-picker reads in place, from Vision's word boxes (4e step 2b).
- OCR for selections in apps that give no positions, or only 0×0 ones like Brave's already-open pages (4e step 2c).
- Asking Chromium browsers for positions early, so pages opened later have them.
- Whether a fresh Chrome needs its switch.
- ⌥-click finds the word by halving through the lines, so text in columns side by side may not be found.
- Reading quality (D) is next after 4e.

# 26. Highlighting screen picks in place (2026-11-01)

When Voisynk reads a box picked from the screen (⌥⇧Space), the spoken word is now highlighted on the screen inside the box, and the panel shows as the bar, as for a selection (§25). Spec: `docs/superpowers/specs/2026-11-01-screen-pick-highlight-design.md`.

- **The words' places come from the text recognition that read the box.** `capture-text` gives each word's start and end in the text (UTF-16, as the panel's spans) and its rectangles on the screen: Vision's `boundingBox(for:)` on the word's range of the line it came from, flipped to a top-left origin and scaled onto the box. A word rejoined across a hyphen has two rectangles; one Vision gives no rectangle for is left out and just isn't highlighted. Nothing is matched: the panel reads exactly the text the words came from.
- **A screen session in the same helper** (`voisynk-mac highlight`), chosen by its first line (the box, its words and the style, where a selection's has the text). It shares §25's drawing, line bands, ⌥-click and messages; it says placed "with text recognition" (the reading log leaves out the selection part, as there's none), draws the word and the sentence's bands cut to the box, and an ⌥-click on a word in the box reads from there (elsewhere in the box it goes on to the app; outside it isn't looked at).
- **What's under the box changing ends the highlight**, and the full panel opens. A picture has no way to follow a scroll, so the session watches the box instead: every 0.5 s it captures it with ScreenCaptureKit, without Voisynk's windows (the helper's and the desktop app's, by process) or the pointer, 160 px wide in greyscale, and compares it with the first. More than 1% of the pixels moving by more than 24 (of 255) is a change ("what's under the box changed"): a blinking cursor stays under it; a scroll, a window moving or coming over the box, or a video doesn't. Captures failing for 2 s (the screen locked, the display gone) end it too ("the screen can't be seen"), and so does one that hangs.
- **Telling the user to keep the page still:** the picker's hint says so, and while the box is read a frame in the highlight colour shows just outside it.
- **The panel is put away while the picker is open**, its reading paused as when it's closed: a full panel covered the screen being picked from, and would have been in the capture. It shows again with what was picked, or as it was if the pick is cancelled.
- **Found while checking:**
  - About half the sessions said lost as soon as the first word was drawn. A capture leaves out the windows it's given, and its window list was taken before the highlight's windows existed, so the highlight itself looked like a change. A capture started before the current highlight windows were made is now thrown away and taken again at once.
  - A capture that never came back would have kept the highlight up for good: one still out at the next check now counts as failed. After that, lost was said every 0.5 s; it's now said once.

**Closed from §25:** screen-picker reads in place (4e step 2b).

**Decided against (2026-11-03):** following a scroll in a screen pick, by recognising the box again and finding the words in their new places. Each recognition stalls the highlight for 0.2–0.5 s, words scrolled out of the box can't be shown, and repeated lines are easily matched to the wrong place; the frame and the picker's hint ask the user to keep the page still instead.

**Skipped (2026-11-03):** text recognition for selections in apps that give no positions, or only 0×0 ones like Brave's already-open pages (4e step 2c). The apps read most (Chrome, VS Code, Safari) give positions already, and in the others the highlight would have a screen pick's limits; such a selection is read in the full panel, as now.

**Still open:**
- A Voisynk window opened over the box while it's read isn't seen as a change, as Voisynk's windows are left out of the captures.
- Reading quality (D) is next after 4e.

# 27. Reading quality (2026-11-03)

Five fixes to how a reading sounds and responds. Spec: `docs/superpowers/specs/2026-11-03-reading-quality-design.md`.

- **A reading whose audio was cleared carries on.** Each piece's audio is a file in the engine's cache, and Clear, low disk or the 1-hour trim after a long pause can remove it mid-reading; the reading used to stop with an error. Now, when a piece's audio fails to load (or errors while it plays), the Reader asks the speech document to make the text again from that piece (`SpeechDocument.remake`: that piece and every one after it are dropped, as one missing file most likely means the cache was cleared, and a new short run starts there), shows buffering, and plays on from the same word. Each piece gets one retry until it plays through; a second failure, or a document that has failed, stops the reading with the error as before. The engine can't do this itself: it removes the text with the audio.
- **Audio made again has an address of its own.** The engine serves audio as immutable for a year, so its addresses now carry when the file was made (`/api/audio/<key>.wav?made=<ms>`, kept in the cached answer; any query is ignored when serving).
- **Pieces of at most 250 characters** (were 400). The engine can't stop a piece it has started, so a new reading or a click ahead waits for the piece in flight: on the user's Mac (Apple GPU, from the engine log) 121–250 characters take about 1.0 s, 251–400 about 1.7 s (2.6 s at worst).
- **A long sentence is cut only where a speaker would pause:** after its last clause end (, ; : —) within the piece's limit, else after its first one past it, else kept whole, all within 400 characters; only a longer sentence with no clause end in that span is cut at a space. A long sentence without commas starts a little later (about 1–1.5 s), the trade-off the user chose over breaks like "…Open-Source AI" | "Challenge…".
- **Text that isn't spoken:** Chrome's object mark "￼" (U+FFFC, where an image or icon sat) is dropped; ▪ ■ □ and "·" between blanks ("Home · About") are read as a full stop, like the round inline bullets.
- **The engine is ready sooner:** warm-up runs one language at a time, the user's voice's first (`--voice`, which the desktop app passes from Settings, and which keep-warm now uses too): "warm-up done" comes once that language is ready, about 7 s after start instead of 10.4 s on the user's Mac, and the other languages follow as steps of their own, with a request waiting for the lock let in between them.
- **Found while checking:**
  - A move whose piece was being made again, followed by the engine failing, left the Reader "paused" with nothing to play (its play button did nothing); a move with nothing to fall back on now ends empty with the error, as before.
  - A voice is passed as one argument (`--voice=NAME`), so a hand-edited voice starting with "-" can't stop the engine starting.
  - A new worktree has no built helper (`adapters/macos/.build`, gitignored): `tauri dev` from it said "The macOS helper isn't built" until it was built there.

**Closed from §24:** the reader re-requesting a missing piece.

**Closed from FINDINGS §7g/§7h:** a new reading or a click ahead waiting up to about 4 s behind the piece in flight (now about 1 s on the GPU); long sentences split mid-way; Chrome's "￼" and squares or "·" between words spoken; a reading at launch waiting for every language's warm-up.

**Still open:**
- A piece in flight still can't be cancelled (Kokoro can't stop part-way).
- An idle engine's first request on the CPU is still slower (the keep-warm covers the GPU case).
- The other §7h gaps: the clipboard, shortcuts, two columns.

# 28. Four fixes from using Voisynk (2026-11-03)

Four things the user noticed after 4d. Spec: `docs/superpowers/specs/2026-11-03-small-fixes-design.md`.

- **"id" is read "I D".** Inside a name it already was (`user_id`, `userId`); on its own ("the user id", "ID card") it went to Kokoro as written, which says it like the word "id", heard as "hid". It's no longer kept as a prose word, so the whole word in any case is spelled out; words that only contain it ("idea", "IDs", "valid") are untouched.
- **Mac key symbols are read as their names.** Kokoro says nothing for ⌘ ⌥ ⇧ ⌃ ↩ ⌫ ⇥ ⎋, so shortcut lists lost their keys. Each is now spoken as Command, Option, Shift, Control, Return, Delete, Tab or Escape, apart from the key after it ("⇧⌘P" → "Shift Command P"), and maps back to its symbol for the highlight.
- **The panel after a reading.** When a reading ends, the panel shrinks to the bar, which the highlight in the app no longer moves (so a late "off screen" can't open it again), and closes after 5 s unless the user points at it, clicks or types in it, plays again or starts another reading. The picker opening counts as touching it, so a cancelled pick doesn't bring back a panel that had closed while away.
- **The highlight follows only the text's own window.** The helper found the text's window among the on-screen ones by its process and frame, so two windows of one app with the same frame (VS Code maximised twice, or full screen in two Spaces) couldn't be told apart: after a switch, the other window was taken for the text's, and the highlight was drawn at the old word positions over it. The text's window is now found by its window number, from its Accessibility element through `_AXUIElementGetWindow` (a private call that window managers use; checked to give the same number as `kCGWindowNumber`), and by frame only when there's no number. After a switch the text's window is behind the other one or in another Space, so the word counts as off screen and the full panel opens, as for any covered text. ⌥-click uses the same check.
- **How this one was made:** the spec, plan and fixes are on a feature branch; from now on nothing is committed to main directly.

**Still open:**
- A key symbol glued after a letter ("Cmd⌘") isn't read: the detectors start only at a word start.
- Other short words that are acronyms in some texts ("us", "it").

# 29. Audio names a web page can't work out (2026-11-05)

Closes the last engine item §24 left open. Spec: `docs/superpowers/specs/2026-11-05-audio-privacy-design.md`.

- **Why:** `/api/audio` answers a request with no `Origin`, as an `<audio>` element sends, and a piece's name was a hash of public things (the engine version, the voice, the text). A web page that knew the engine's port could work out the names of a text's pieces and see whether their audio loaded: whether that text had been read aloud.
- **A secret in every name:** a name is now HMAC-SHA256, keyed with a 32-byte secret, over the same things; still 64 hex characters, so the addresses, Clear and the trim are unchanged. The secret is the file `secret` (mode 600) in the cache folder, beside the audio it names (`cache_secret.py`): if macOS empties Caches, both go.
- **Made once:** it's written to a temporary file and then linked into place, which fails if the file exists, so the development app and an installed Voisynk starting together use one secret. A damaged file is replaced; one that can't be read or written gives a secret for that run only, with a warning.
- **The old audio:** the start that makes the secret clears the cache, every piece, those in use too. Kept as Clear keeps them, they'd have stayed findable by their old names until the cache was full (the trim deletes only over the size limit); an open reading makes a missing piece again (§27). A clear that fails is logged, and the engine starts anyway.
- **Found in review:** that gap (the spec first kept the pieces in use); a damaged secret now goes through the same one-winner link as a missing one.
- **Rejected:** a token per engine start in the addresses (an open reading's addresses would break at a restart); refusing audio requests by `Sec-Fetch-Site` or `Referer` (the app's own panel, `tauri://localhost`, is cross-site too).
- **Checked on the user's Mac:** the first start made the secret and cleared the cache, once; readings play and highlight as before; after a restart the same text comes from the cache; `secret` is `-rw-------`.

**Closed from §24:** a web page checking with `<audio src>` whether a text was read.

**Still open:** the uv download cache (§24). Any program the user runs can still read the cache folder (out of scope: it could read the audio itself).

# 30. Updates that install themselves (2026-11-05)

Item 1 of what's left before Voisynk is for other people's Macs (§23's "Still open"), without the Apple account yet. Spec: `docs/superpowers/specs/2026-11-05-auto-update-design.md`.

- **Split in three:** a build ready for notarization, auto-update, and an engine update made offline. The first turned out to be done: Tauri signs with the hardened runtime by default, and the installed app had used it since Oct 28 (setup, screen picks, permissions). What was left of it, notarizing once there are Apple credentials, is folded in here. The third comes next. A clean-Mac test is skipped for now.
- **Releases on GitHub:** the repository becomes public (open source), and every copy checks `releases/latest/download/latest.json` at launch and every 6 hours ("Check for updates automatically" in Settings, on by default). A failed timed check is only logged.
- **Ask, then install:** a newer version shows as "Update to 0.2.0…" in the menu and in Settings' Updates section with its notes; "Update and restart" downloads it, checks it and replaces the app, then restarts at once, or when the reading stops (the panel and reader report when they play).
- **Tauri's updater plugin:** it checks the feed, verifies the archive with our update key (minisign; the private half in `~/.tauri`, its password in the keychain, both backed up) and swaps the app. `requireSignedVersion` is on from the first release: the signature carries the version, so a tampered feed can't offer an old, validly signed release as new. The plugin asks for an administrator password where the app's folder isn't writable; the disk image and a translocated copy get "Move Voisynk to Applications to update", and a development build is never replaced.
- **Signing stays "Voisynk Local"**, so updates keep the permissions; a Developer ID later is a new identity, and users will grant them once more at that update.
- **Releasing:** the version and `CHANGELOG.md` change through a PR (`npm run set-version`); `npm run release` on main checks everything first, builds, signs the update, writes `latest.json`, checks the archive's signature against the app's key and version, then tags and publishes through a draft (so `latest` never points at a half-uploaded release), with a GitHub token from the keychain. `--local` makes a test release served from 127.0.0.1, merging a test feed into the build's config (only then is plain http allowed).
- **Notarization, ready:** with an App Store Connect API key set, Tauri notarizes the app and `package.sh` the disk image.
- **Found in review:** a reading stopping while an install finished could leave the restart waiting forever (the state, the check and the playing windows are now one ledger behind one lock); `restart()` skipped the app's exit, so the engine wasn't stopped (now `request_restart()`); a development build would have offered to replace `target/debug`; a release stopped after pushing its tag couldn't be resumed; nothing checked the archive's signature before publishing.
- **Checked on the user's Mac** (0.1.0 updating to a test 0.1.1 served locally): the menu item and the notes appeared; "Update and restart" waited for the reading and restarted when it was paused; Settings then said 0.1.1, and the permissions were still granted; an archive changed after signing was refused ("The update couldn't be verified.") and the app stayed at 0.1.0.

**Still open:** an engine update made offline (sub-project 3); the Developer ID and notarization themselves (the Apple account); the clean-Mac test; Intel, Windows and Linux; the GitHub token, made before the first real release.

# 31. An engine update that doesn't need the internet at launch (2026-11-08)

Sub-project 3 of item 1, closing §23's "an engine update made offline leaves no speech". Spec: `docs/superpowers/specs/2026-11-08-offline-engine-update-design.md`.

- **Prepared during the update:** "Update and restart" downloads the update, then reads the new version's engine (its catalog and code) from the archive before installing it. A changed `uv.lock` is installed into `engines/<id>/envs/<lock>` (or `<lock>-2`, when the environment in use has that name after the user went back a version), beside the environment in use, and changed model or voice files are downloaded into `downloads/`. Settings says "Preparing the speech engine for 0.2.0…". The running engine is never touched.
- **Only the internet stops an install:** if preparing can't reach it, nothing is installed, the current version keeps speaking, and Retry resumes. Any other problem (say, a catalog or `uv.lock` this version can't read) is logged and the update installs anyway; the new version sets itself up at its start. Preparing is a head start and can never block updates for good.
- **Offline, as uv says it:** no DNS, no connection, or one that stalled or dropped partway, matched on uv 0.11's own words read across its wrapped lines (checked against test servers that stall and hang up). Not an HTTP error, a replaced certificate or a local timeout: waiting for the internet doesn't fix those.
- **Taken at the next start:** `installed.json` names the environment in use (none named: `env`, as before). A new version finds the environment marked ready for its lock (`.voisynk-ready`) and runs from it without uv; prepared files are moved in. Without one, the environment in use is updated in place, as before. The other environments, `downloads/` and the unpacked update code are then removed.
- **Cheap on disk:** uv clones its cached files (APFS), so a second environment cost about 0 MB and took 8 s on the user's Mac, offline.
- **Offline anyway** (installed by hand, or the prepared environment deleted): setup shows "Voisynk needs the internet once to update the speech engine. It finishes by itself when you're online.", not "setup failed", and tries again by itself once `files.pythonhosted.org` and the hosts of the catalog's files answer (every 30 s). A download that can't connect is its own failure (`Stop::Offline`).
- **Quitting** cancels preparing first thing (uv's process group is killed at once) and waits for an install under way.
- **Rejected:** keeping the previous version's engine running with the new app (every app change would have to keep working with older engines); only filling uv's cache ahead (cleaner apps empty `~/Library/Caches`); updating the environment in place before the restart (it changes files under an engine that's speaking).
- **Found in review** (three rounds): an unreadable future catalog would have blocked every Retry (hence the rule above); uv could outlive a quit; uv's real words for a stalled or dropped connection were missing, and a bare "timed out" matched a local compile timeout; two copies of the app shared the unpack folder; wheels come from files.pythonhosted.org, not pypi.org.
- **Checked on the user's Mac** (0.1.0 updating to a test 0.1.1 whose `uv.lock` adds one package, served locally): online, it prepared, restarted and spoke; offline while preparing, it said to check the connection, kept speaking, and Retry finished; installed by hand offline, it waited for the internet and set itself up within 30 s of Wi-Fi coming back.
- **Plain words on screen:** the check showed "Couldn't download the speech engine's Python or packages". Every message the windows show is now plain ("Couldn't download the speech engine. Check your internet connection.", "The speech engine stopped unexpectedly.", "Your Mac's disk is full…"); uv's, curl's, the engine's and the macOS helper's details go only to the engine log (a packaged app throws stderr away), capped, and never with the text being read. The reading panel and Welcome no longer offer "Show log"; Settings keeps it until problems can be reported from the app.
- **Found while checking:** the log quotes what people read (the start of each reading and of each sentence) and holds the user's home folder. A "Report this problem" that sends only the lines around an error, without readings and with the home folder as `~`, is the next item.

**Closed from §23:** an engine update made offline leaves no speech.

**Still open:** reporting a problem from the app; the Developer ID and notarization (the Apple account); the clean-Mac test; Intel, Windows and Linux; uv's download cache in `~/Library/Caches`; the installed engine's slower first piece on the Apple GPU (§23); the GitHub token before the first real release.

# 32. Report this problem (2026-11-16)

Follows §31's "the log quotes what people read", and closes its "reporting a problem from the app". Spec: `docs/superpowers/specs/2026-11-14-report-a-problem-design.md`; plan: `docs/superpowers/plans/2026-11-15-report-a-problem.md`.

- **To Sentry, one request per report, built by the app:** an envelope posted to the project's endpoint with reqwest (already built for the updater: nothing new compiles), holding exactly the report the window showed, plus the note. Not Sentry's SDKs: they are built to collect things by themselves, and each of those would have to be switched off and kept off. The key (the DSN) is read when the app is built (`VOISYNK_SENTRY_DSN`); a build without it shows no Report buttons, asks nothing after a crash, and sends nothing.
- **Only after Send, only for failures that shouldn't happen:** each reportable message gets one of 20 kinds where it's written (setup's and downloads' through a list of three constants), and only those are kept as problems, noting where the log ended right after their line. Known causes (no internet, a full disk, a shortcut in use, file problems, cancelling) offer no Report.
- **Nothing read is ever sent:**
  - Read text, and an opened file's whole path, are marked `«…»` where they're written: the engine's `quote`, the reading header, the app's file notes. A report turns them into `[text]`.
  - The engine also marks a library error's message in its tracebacks, uncaught errors, and anything libraries print. misaki prints words it can't say, for example.
  - A second pass covers lines we didn't write:
    - anything quoted becomes `[text]`, including Python's `b'…'`, curly quotes and backticks; a quote closes at its last mark, and one that never closes cuts the line;
    - an error's message after its kind becomes `[text]` (`ValueError: [text]`), with the lines that continue it;
    - the home folder becomes `~`.
  - A crash's panic message is kept only up to its first quote.
  - A description stands in for the text: its length, writing systems and kinds of characters (`describe.py` and `describe.ts`, held to one list of examples).
  - A test runs the real engine on a made-up sentence and fails if any of its words reach the report.
- **What a report holds:** the plain message, its detail, up to 80 cleaned log lines before it (16 KB at most), the engine's last start line, the Voisynk and macOS versions, the Mac model and chip, and the person's note. It holds no user, server name, contexts or request.
- **Offline:** Send stores the report and says "Report sent. Thank you." either way. Each report is one file in `reports/`, written then renamed, with a fixed event id so a resend counts once.
  - A sender tries at launch, when a report is stored, and every 30 s once Sentry's host answers.
  - 429 and 5xx keep the report: Retry-After is respected, up to an hour. Other answers delete it and log why. Redirects aren't followed.
  - Reports expire after 30 days, and at most 10 wait. Nothing about them appears in Settings, and a waiting report can't be cancelled: clicking Send means send (the user's choice).
- **Crashes:**
  - A `running` note is written at launch; a normal quit removes it.
  - At the next launch, the report window asks "Voisynk quit unexpectedly last time.", with the log as it ended. For a panic in Voisynk's Rust, it also shows the file and line from `crash.json`, which the panic hook writes for the first panic only.
  - It asks once per crash. Under `tauri dev`, where Ctrl+C and rebuilds never quit normally, it asks only after a panic.
- **In Sentry, once** (Settings → Security & Privacy):
  - turn on "Prevent Storing of IP Addresses";
  - add `lines` and `detail` to "Safe Fields". Sentry's `@password` rule matches words such as "token" or "secret" anywhere in a value, and blanks the whole field. The note keeps Sentry's scrubbing.
- **Rejected:** keeping only log lines of shapes we know (it drops tracebacks, often the point); the text itself, even as an opt-in; "Couldn't send, try again" when offline; a "Save report…" file; Sentry's SDKs.
- **Found in review** (six rounds):
  - **Paths that let text through:** an opened file's name in the reading header and in file notes; Python string prefixes, curly quotes, backticks and escaped quotes; library messages without quotes, and their continuation lines; a quote whose text holds its own closing mark; misaki's prints; uncaught engine errors.
  - **Bugs:** a panic in the cleaning on an accented letter before `": "`; a quadratic email pattern on long Japanese text; a quadratic quote search on lines of apostrophes; the report stored on Send rebuilt from a log that could have changed since the preview.
- **Checked on the user's Mac** with a real Sentry project, all through `tauri dev`:
  - online, a report arrived with the note and nothing read;
  - offline, it was stored and sent once Wi-Fi came back;
  - a test crash was asked about at the next launch and arrived as `fatal`, and nothing was asked again;
  - a build without the key showed no Report.
- **Found while checking:**
  - The key must be set in the same Terminal window as `npx tauri dev`. A build without it looks as if reporting does nothing, so the check now echoes it first.
  - Killing the engine twice only restarts it again unless the second kill comes before its restart is ready, since a ready engine starts its count again.
  - Sentry's `@password` rule blanked a report's lines after a Repair, because uv lists `tokenizers` (hence Safe Fields).
  - Sentry's platform list may not offer "Other"; "Rust" works the same.

**Closed from §31:** reporting a problem from the app.

**Still open:**
- `npm run release` doesn't check for the Sentry key, so a release built without it can't report.
- No native crash stacks, and nothing for the helper's own crashes.
- No single-instance guard: a second copy of the app sees the first's `running` note as a crash.
- The last few lines from an engine that exits can land in the log just after its problem was noted.
- From earlier sections: the Developer ID and notarization (the Apple account); the clean-Mac test; Intel, Windows and Linux; uv's download cache in `~/Library/Caches`; the installed engine's slower first piece on the Apple GPU (§23); the GitHub token before the first real release.

# 33. Rough edges, first batch (2026-11-18)

Closes most of FINDINGS §7h's "Known gaps" (kept open in §27 and §28), the panel's two-click buttons the user noticed, and §32's "no single-instance guard". Spec: `docs/superpowers/specs/2026-11-16-rough-edges-design.md`; plan: `docs/superpowers/plans/2026-11-16-rough-edges.md`.

- **The panel's buttons work on the first click.** The panel and the reader are built with `accept_first_mouse(true)`: the click that makes the window active also reaches the page (the user's choice). Rejected: a panel that never takes focus (a community plugin turning it into an NSPanel, its keyboard use untested).
- **The clipboard** (the helper; each decision a pure function in `VoisynkMacCore/Copying.swift`, tested in Swift):
  - ⌘C is posted on the key that types "c" with ⌘ held on the current layout (`UCKeyTranslate`), so Dvorak, Colemak and "Dvorak – QWERTY ⌘" copy; QWERTY's key code 8 when the layout can't be read.
  - VS Code, VS Code Insiders, Cursor, VSCodium and the JetBrains IDEs copy the whole line when nothing is selected: there, an empty selection from Accessibility means no copy, and the panel says "Nothing selected". Only for those apps: Accessibility is wrong about the selection in some others.
  - The wait for a copy is 1.5 s also when Accessibility didn't answer (Chromium, Electron), so a late copy is still put back.
  - The put-back is marked `org.nspasteboard.TransientType`, so clipboard-history apps don't record it again.
  - A clipboard holding `org.nspasteboard.ConcealedType` (a password manager's password) is left empty after the copy, not put back, so the manager's timed clear still happens (the user's choice).
- **Shortcuts:**
  - Both are unregistered while Settings records one (`pause_shortcuts`), so pressing one records it; they come back when recording ends or the Settings window hides (`resume_shortcuts`). `shortcuts::Registry` knows what it registered, so a change saved while paused isn't registered twice.
  - One another app has is said in the menu ("Read selection — shortcut unavailable") and under its row in Settings, and tried again at each resume (the user's choice). Rejected: opening Settings by itself; a notification (a new permission).
  - Settings sends one change at a time, each on what the last returned, and Rust holds the settings lock for a whole change. A shortcut given the other's keys is refused in Settings while recording ("⌥⇧Space is already the shortcut for Pick from screen."), and by `settings::without_same_keys` in Rust.
- **The screen picker cancels when another app takes focus,** once it has had focus, so the shortcuts work again.
- **After an engine restart,** only a reading playing in a window that shows is made again at once; any other (the hidden panel, a paused reader) is made again when play is pressed, from the same word.
- **One copy only** (`tauri-plugin-single-instance` 2.5.5, the first plugin added): launching Voisynk while it runs, from Finder, Spotlight or the login item, opens the running copy's Settings, and the new one quits before it writes its `running` note or starts anything. Opening it from Finder while it runs (macOS's Reopen) opens Settings too. A development copy and an installed one share the identifier, so they count as one: quit an installed Voisynk before `tauri dev`.
- **Found in review:** reopening from Finder or Spotlight did nothing; a duplicate shortcut was accepted while the shortcuts were paused (macOS had refused it before); a late cancel from a picker that had already answered; the settings and shortcuts locks held off the main thread while the shortcut plugin waits on it.
- **Checked on the user's Mac** through `tauri dev`: one click pauses; VS Code with nothing selected says "Nothing selected" (its Accessibility answers, so nothing more was needed for editors); recording takes ⌥Space and Esc gives it back; a shortcut another app has is said in the menu and in Settings; the picker closes when another app takes focus; opening Voisynk again opens Settings with no second icon; after the engine is killed, only the panel goes on, and the paused reader makes its speech on play.
- **Found while checking:**
  - Apple's Passwords app and Chrome copy a password as plain text, without `ConcealedType` (checked by listing the clipboard's types). It can't be told from ordinary text, so it's put back as it was, as before Voisynk touched it; neither app clears it later. Only managers that mark it (1Password, Bitwarden, KeePassXC) get the empty clipboard. Not guessed from the text: a wrong guess would empty an ordinary clipboard.
  - Pressing ⌥Space while recording a shortcut in another app (System Settings' Speak selection) runs Read selection there, and its ⌘C is what that app records. A global shortcut always comes first, and macOS doesn't say when another app records one: left as it is (the user's choice). To give Voisynk's keys to something else, change Voisynk's first.

**Closed from §32:** no single-instance guard.

**Still open:**
- Text in two columns, and the installed engine's slower first piece on the Apple GPU (the next batch of rough edges).
- A shortcut another app has is found only when macOS refuses it; some apps' shortcuts aren't refused.
- From earlier sections: `npm run release` doesn't check for the Sentry key; no native crash stacks; the Developer ID and notarization (the Apple account); the clean-Mac test; Intel, Windows and Linux; the GitHub token before the first real release.

# 34. The UI pass, phase 1: one look, a guided setup, the menu bar's dot (2026-11-19)

Follows the rough-edges spec's "the setup screens and the UI design pass (next project)". Spec: `docs/superpowers/specs/2026-11-17-ui-pass-design.md` (with its approved mockups); plan: `docs/superpowers/plans/2026-11-19-ui-pass-phase-1.md`.

- **One Native Mac look** (the user's choice): named colours in `app.css`, light and dark, and small shared parts in `src/ui/` (Group, Row, Button, Icon, Status, Keys, Progress) with `lucide-react` icons (ISC), each imported by name in `Icon.tsx`. The spoken word stays yellow (it matches the highlight in other apps); the sentence band turns soft blue. The old colour names are aliases with the new values until phase 2 moves the panel and Settings over. Rejected: Tailwind; a component library.
- **Setup, step by step** (the user's choice): Welcome, Permissions, Panel (five pictures in a radio group; "next to the pointer" is no longer offered), Try it; the voice's progress under every step. It shows at each launch until Finish or Done (a `setup` key beside `settings`: "started", then "finished"; someone who used Voisynk before counts as finished). Try it waits for the voice, with Finish available; it reads through the real shortcut and panel, and hears a reading start from the panel (`reading-started`, the panel's own event: Rust mustn't send one of that name, or the panel pauses itself). While setup shows, Voisynk has a Dock icon, and opening it again (Dock, Finder, Spotlight) brings setup back.
- **The menu bar icon says what's going on** (the user's choice): it stays a template image, and a 6 pt dot layer on the status item's button has its own colour: blue breathing while setting up (still with Reduce Motion), orange for something to do or wait for (Accessibility; the internet), red for a problem, green for an update. The most urgent shows. A line at the top of the menu, and the tooltip, say it in words; "Engine: ready" is gone. `tray_status.rs` decides (pure, tested), `menu_dot.rs` draws. Only Accessibility counts, and only once setup is finished (the user's choice): before that, setup's Permissions step asks for it, and an orange dot all through the first download would only alarm. Screen Recording doesn't count: it's for picking from the screen, which some people never use.
- **Report this problem** in the new look; same behaviour.
- **Changed from the spec:** "Waiting for the internet…" isn't clickable (nothing to do); a failed engine shares "The voice stopped. Restart"; a successful read marks Accessibility as allowed; the old `--border` aliases the buttons' edge colour, so the old buttons stay visible; green and orange text are darker (`--ok` #1e7b34, `--warn` #c93400) to read at 4.5:1 on white and on the grey background.
- **Checked on the user's Mac** through `tauri dev`: the dot shows and breathes, and stands still with Reduce Motion; a first launch counts the download with its bar and the menu's greyed top line; Permissions turns to "Allowed" on coming back; the panel's position picker (with the arrow keys) and the panel showing there; Try it before the voice is ready (Finish) and once it is (Done; Voisynk reads a selection in its own window); closing setup halfway brings it back at the next launch; no internet turns the dot orange with "Waiting for the internet…", and the download carries on; the voice stopping turns it red with "The voice stopped. Restart", which restarts it; Accessibility turned off turns it orange once setup is finished; Report this problem in its new look, sent; the panel and Settings readable in light and dark.
- **Found while checking:**
  - Setup was hard to find again after switching to another app: the Dock icon above.
  - The voice strip's warning icon sat off its line, and its buttons didn't wrap: fixed.
  - macOS asks to quit and reopen an app after Screen Recording is allowed: the Permissions step now says so. (Under `tauri dev` the permissions belong to the app that launched it, VS Code or Terminal.)
  - After the voice restarted by itself, the panel kept the red "isn't answering" until another reading (from before this pass). The old run's failure usually lands before the new run is ready (its audio element gives up on the old address in about 4 s; the warm-up takes about 8 s) and drops the reading, leaving only the failure. Now, while the voice starts again (by itself, or after Restart engine, which looked like it did nothing), the line says "Starting the voice again…" in grey, play shows its ring, and there's no Restart; once the new run is ready, a reading still held forgets the old run's failure (Core's Reader gains `clearError`), and one it dropped is made again paused at the last word read, in a window that shows. Whichever lands last, the new run or the old run's failure, does this (`afterOldRunFailed`, `startingAgain`). The panel's bar got space between that line and the controls.
  - Not fixed (from before this pass): "Next to the text" often covers the text it reads, since the panel goes where the mouse last landed: the next batch of rough edges. The highlight in the app doesn't show for a reading of Voisynk's own window (a pick from the screen does): an idea for phase 2.

**Still open:**
- Phase 2: the Shortcuts step and the shortcut recorder, the frosted panel, Settings in tabs (with the Kokoro-only model dropdown and the Highlight preview), the picker's new hint, removing "next to the pointer" and the Voisynk window, and the last of the old style.
- The new logo, and the icon moving while reading (with it).
- Rough edges, next batch: "Next to the text" covering the text.
- From earlier sections: text in two columns; the installed engine's slower first piece on the Apple GPU; `npm run release` doesn't check for the Sentry key; native crash stacks; the Developer ID and notarization (the Apple account); the clean-Mac test; Intel, Windows and Linux; the GitHub token before the first real release.

# 35. The UI pass, phase 2a: Settings in tabs, the shortcut recorder, and two removals (2026-11-20)

Spec: `docs/superpowers/specs/2026-11-17-ui-pass-design.md` §5, §6, §8, §10, §11; plan: `docs/superpowers/plans/2026-11-20-ui-pass-phase-2a.md`. Phase 2 was split in two (the user's choice): 2b is the frosted panel, the picker and the last of the old style.

- **Settings in five tabs** (General, Highlight, Voice, Permissions, Updates), one component each, in the shared parts, with switches (`role="switch"`) for the checkboxes and a tab bar that moves with ← and →. The window's title follows the tab, and a failed save stays on the tab it was made on. Opened for a reason it shows that tab: Rust sends `"show-tab"` (the menu's Accessibility line → Permissions, a failed setup → Voice, a shortcut another app has → General, an update → Updates); otherwise it keeps the tab it was on.
- **The shortcut recorder**, shared by Settings and setup's new Shortcuts step (setup has five steps): a field with a pencil and "Click to change", "Press keys…" and Esc while recording, ↺ back to the default. The refusals and "used by another app" show under the group, in one wording for both windows. Keys are named with symbols ("⌥[", "⌃⌥↑"), never their codes, in TS (`keyName`) and Rust (`key_name`) alike, and a shortcut another app already has is refused in plain words ("⌃⌥R is used by another app. Choose another shortcut."). Setup's Try it step says so when another app has Read selection's keys, rather than asking for a shortcut that does nothing. Setup's window may pause the shortcuts now, and closing it brings them back, as Settings. A save setup couldn't make shows Rust's refusal, or a plain fallback.
- **The menu bar dot turns orange** when another app has a shortcut's keys ("⌥Space is used by another app. Open Settings…"), once setup is finished, as Accessibility.
- **The Highlight tab's preview** draws "reads" as the helper does (Layer.swift's fill, underline and outline, and the band). **The speech model** is a pop-up of our own with Kokoro alone, ready for the multi-model project. **The Voice status** has four tones, blue while starting.
- **"Next to the pointer" goes:** a saved `"pointer"` reads as next to the text (a serde alias), keeping the rest of the settings. **The Voisynk window goes**, with Open… and its file dialog (`open_text_file`, `tauri-plugin-dialog`); Read clipboard stays.
- **Checked on the user's Mac** through `tauri dev`, all as expected: the tabs, their icons and the title, with ← and →; recording ⌃⌥R, refusing R alone, Esc, ↺ back to ⌥Space, and the new shortcut working in another app; General's switches and the panel pictures (Top right puts the panel top right); the Highlight preview following the style, the colour while dragging and the band; the Voice status icon, Restart showing blue "Starting" then green, Runs on, Clear cache and the model menu; Permissions, and the menu's Accessibility line opening Settings at Permissions; Updates; setup's "of 5" with the Shortcuts step; a saved `"pointer"` loading as Next to the text; no "Open Voisynk window…", with Read clipboard still reading; every tab in light and dark.
- **Found while checking:** nothing new.

**Still open:**
- Phase 2b: the frosted panel with icons, the picker's new hint, removing the last of the old style.
- The Voice tab's "Clear cache" and "Runs on: CPU / Apple GPU" are technical words on screen (from before this pass): to word plainly, or keep.
- Rough edges, next batch: "Next to the text" covering the text.
- The new logo, and the icon moving while reading.
- From earlier sections: text in two columns; the installed engine's slower first piece on the Apple GPU; `npm run release` doesn't check for the Sentry key; native crash stacks; the Developer ID and notarization; the clean-Mac test; Intel, Windows and Linux; the GitHub token before the first real release.

# 36. The UI pass, phase 2b: the panel with icons, the picker's hint, and the last of the old style (2026-11-23)

Spec: `docs/superpowers/specs/2026-11-17-ui-pass-design.md` §7, §9, §12; plan: `docs/superpowers/plans/2026-11-23-ui-pass-phase-2b.md`. This finishes the UI pass.

- **The panel is solid, with rounded corners:** the frosted look in the spec was built and tried (the Popover, then the under-window blur), and taken out after the user's look on the Mac: over a see-through window, WebKit draws text without smoothing, so all of it looked soft. macOS rounds the window's corners (`round_corners`) and the page stays solid. The window is exactly the box's size (it was 2 px taller).
- **The panel marks the word as the highlight in the app does** (`reading/marks.ts`): the Highlight settings' style (fill, underline or outline) and colour, and the sentence band only when it's on. The marks are boxes laid behind the text, one per line, so a word at a line's start is marked alone (it was measured with the space at the end of the line above, and outlined across both lines). The panel always marks the word, even with the highlight in the app off.
- **The voice is an icon** whose menu is the voice select, in the bar too, so a new user sees the voice can be changed; its name is in the tooltip.
- **Smaller** (the user's choice after seeing it): the bar is as wide as its controls, speed and the voice icon (about 240 pt), the full panel 360 × at most 360 with 15 pt text; the window changes width too, keeping its right edge in a right corner.
- **The panel's controls are icons** (shared `IconButton`, named by its label, with its key in the tooltip); play is the round blue button with the turning ring; speed and voice are pills (shared `Pill`, still native selects). The header has an icon before "From …"; the notice an info icon; a problem a warning icon, Open Settings, and Report as a link. A red status line has the warning icon too.
- **The picker's hint** is one dark box with an icon on each line, Esc as a key cap, and the "keep the page still" note smaller and softer; the screen dims a little more and the box is system blue with round corners.
- **The last of the old style goes:** Report and the engine buttons are the shared `Button` everywhere, so `--bg-soft`, `--border`, the browser's default button look and the Settings stopgap are gone.
- **Checked on the user's Mac** through `tauri dev`: the panel and the bar, solid with sharp text and round corners, staying on screen as they grow; the icon controls, the speed pill and the voice icon; the word marked in the Highlight settings' style and colour, a word at a line's start included; the notice and a problem line with their icons; the picker's hint and box; Settings and setup unchanged; light and dark.
- **Found while checking:** the frosted panel's text was soft (now solid); the bar and panel were too big (now smaller); the voice was gone from the bar (now an icon there); the panel's highlight didn't match the app's (now it follows the settings); a word at a line's start was outlined across two lines (now marked alone); the panel in a top corner grew up off the screen, from before this pass (on macOS a resize keeps the window's bottom edge, and `fit_panel` placed it again only when its place changed: now always); the picker's hint was too see-through to read over a dark window (now solid).
- **The Voice tab keeps "Clear cache" and "Runs on: CPU / Apple GPU"** as they are (the user's choice, asked since §34).

**Still open:**
- Rough edges, next batch: "Next to the text" covering the text.
- The new logo, and the icon moving while reading.
- From earlier sections: text in two columns; the installed engine's slower first piece on the Apple GPU; `npm run release` doesn't check for the Sentry key; native crash stacks; the Developer ID and notarization; the clean-Mac test; Intel, Windows and Linux; the GitHub token before the first real release.

# 37. "Next to the text" goes: the panel shows in a corner (2026-11-25)

Spec: `docs/superpowers/specs/2026-11-25-panel-placement-design.md`; plan: `docs/superpowers/plans/2026-11-25-panel-placement.md`. Needed before launch: "Next to the text" was the default, and often covered the text it read.

- **Why it covered the text:** many apps (browsers and web-based ones especially) don't give the selection's place, and the panel went by the pointer, which is on the text; a tall selection left no room above or below; and the bar, placed with room for itself only, was pushed onto the text when expanded near the screen's bottom.
- **Tried first, and dropped:** a smarter "Next to the text" (below, above, right of, left of the text, with room for the full panel, then a corner away from it; without the text's place, the corner away from the pointer). On the user's Mac, a reading in an app that doesn't give the selection's place went to a corner anyway, a different one each time. The user's call: remove the option, since it can't be reliable in every app.
- **Corners only, bottom right by default:** when the word is highlighted in the app, you follow it there; in the full panel, the panel shows the text with its own highlight. Neither needs the panel by the selection. Bottom right is clear of where reading starts, the menu bar and notifications. A saved "text" (or the older "pointer") loads as bottom right.
- **On screen:** setup's Panel step and Settings' General tab show the four corners in one row (a 2 × 2 grid was tried first, and was too big).
- **The helper still reports the selection's place;** the app no longer uses it to place the panel.
- **Checked on the user's Mac** through `tauri dev`: the saved "Next to the text" came back as Bottom right; readings show in the chosen corner and stay there as the bar expands; the four corners in Settings and setup.
- **Found while checking:** the smarter "Next to the text" put a reading in a corner anyway where the app didn't give the selection's place (hence the removal); the corners in a 2 × 2 grid were too big (now one row of four).

**Still open:**
- The new logo, and the icon moving while reading.
- Before launch: the Developer ID and notarization (the Apple account); the clean-Mac test; a licence; the GitHub token and the first real release; `npm run release` doesn't check for the Sentry key; the changelog and a README for users.
- From earlier sections: text in two columns; the installed engine's slower first piece on the Apple GPU; an engine update made offline leaves no speech (before the first engine update); native crash stacks; Intel, Windows and Linux.

# 38. The new logo, and the menu-bar icon moving while reading (2026-11-26)

Spec: `docs/superpowers/specs/2026-11-25-new-logo-design.md`; plan: `docs/superpowers/plans/2026-11-25-new-logo.md`. Needed before launch: the old logo was too close to other apps' marks.

- **The user's own logo:** four ideas were drawn up first and turned down; the user brought their own kit (a V with a folded corner and three sound lines, on a blue gradient), kept in `assets/brand/` as given (the app icons, the menu-bar templates and frames, the SVG sources, the web sizes and its README).
- **The colours stay as they are:** the logo keeps its own blue gradient, and the buttons and accents keep the Mac's blue (`#007aff`); the kit's brand accent isn't used (the user's choice).
- **The app icon is an Icon Composer icon** (`icons/Voisynk.icon`: the gradient, and the lines, V and fold as layers), so macOS 26 draws it in light, dark and tinted, and doesn't put it in a grey square as it does a plain icon. It's compiled into `Assets.car` and named by `CFBundleIconName`; before macOS 26 (from 15.2) the kit's `icon.icns` is used (`CFBundleIconFile`). The window icon is the kit's 512 px PNG.
- **`package.sh` compiles the icon, not Tauri:** Tauri's own `.icon` support runs `actool` inside `tauri build`, and there it failed every time ("attempt to insert nil object"); the same command, files and folder worked outside it, and the cause wasn't found (not the environment, the folder, the open-files limit or signals; a failed run's helper also made the next runs fail until it quit). So `package.sh` runs `xcrun actool` itself just before the build, with absolute paths, into `src-tauri/target/app-icon/`, stops with actool's output when there's no `Assets.car` (Xcode 26 is needed), and `tauri.bundle.json` adds it (`bundle.macOS.files`) with the icon's name (`Info.icon.plist`).
- **The menu-bar icon** is the kit's 18 pt template (36 px), still a template so macOS colours it for a light or dark menu bar, with the coloured dot on its corner as before.
- **It moves while reading** (`tray_motion.rs`): the kit's three frames, one every 180 ms, from the moment a reading plays or loads its next piece until it's paused or ends, told by the panel's `set_playing` (which setup's Try it reads in too); several windows count as one reading. With Reduce Motion on, the icon stays still (it keeps ticking, so turning Reduce Motion off mid-reading starts the motion). `set_icon` drops the template flag, so frames go through `set_icon_with_as_template`.
- **Not while the voice starts:** the moving lines look like sound, so they mean "reading to you" only; the voice getting ready already has the breathing blue dot (§34). The user's choice after asking.
- **The Welcome screen** shows the logo (64 pt) at the top, in place of the placeholder.
- **Checked on the user's Mac:** the built app's icon in Finder in light, dark and tinted; through `tauri dev`, the menu-bar icon in a light and a dark menu bar with its dot, the motion while reading, stopping on pause and at the end, and still with Reduce Motion; the Welcome screen with the logo.
- **Found while checking:** the highlight in the app still doesn't show for a reading of Voisynk's own window (§34): the user chose to have setup's Try it sentence mark the spoken word itself, in the chosen colour and style, rather than have the helper draw over Voisynk's own windows. Next, before launch.

**Still open:**
- Before launch: Try it marking the spoken word itself; the Developer ID and notarization (the Apple account); the clean-Mac test; a licence; a new update key, the GitHub token and the first real release; `npm run release` doesn't check for the Sentry key; the changelog and a README for users.
- From earlier sections: text in two columns; the installed engine's slower first piece on the Apple GPU; an engine update made offline leaves no speech (before the first engine update); native crash stacks; Intel, Windows and Linux.

# 39. Try it marks the spoken word itself; the model line counts the voices offered (2026-11-29)

Spec: `docs/superpowers/specs/2026-11-29-try-it-highlight-design.md`; plan: `docs/superpowers/plans/2026-11-29-try-it-highlight.md`. Needed before launch: setup's Try it is where a new user first sees the highlight, and it showed none on the sentence (reported 2026-11-20 at the UI pass check, §34, and left as an idea until now).

- **Why it didn't show:** the helper refuses Voisynk's own windows on purpose (`Session.swift`: "the text is in Voisynk itself"), so the highlight never lands on the panel; a reading of the sentence opened the full panel instead.
- **Setup marks the word itself** (option 1, the user's choice over making the helper draw on Voisynk's windows): Rust treats a reading of Voisynk's own window as a highlight session whose words go to the setup window instead of the helper (`try_it.rs`): "try-reading" (the text), "try-word" (the spans the panel sends), "try-end". Setup finds the text in its sentence (trimmed, its first place, so part of the sentence works) and answers with `try_it_answer`, which only setup may call; Rust turns the answer into the states the panel already knows (found: placed "with setup's own marks", then on screen; not found: not placed), so the panel didn't change. With setup closed, the panel opens in full, as before.
- **The marks** follow the Highlight settings' style, colour and band, through the panel's own `marks.ts` rules (`rangeIn` and `lines` moved there, shared by both); the page's selection is taken away when a reading is found, so its blue doesn't mix with the mark.
- **The panel shows as the bar** during Try it, as in any app where the highlight works (the user's choice), so the first reading shows what to expect everywhere.
- **A reading ends with its marks** when the highlight is turned off, setup is closed or finished, or Back leaves the step; each opens the full panel, as when an app's text goes away (found in review: the panel stayed the bar).
- **Every reading gets an answer:** setup listens on every step (another step answers "not found"), so the panel never waits; no timeout was added.
- **The model line said 28 voices,** Kokoro's English ones (20 American, 8 British, of its 54 in nine languages); Voisynk offers 6 (`voices.txt`): Kokoro's best-rated of each accent and gender (af_heart A, af_bella A-, af_nicole B-, bf_emma B-; am_michael C+ and bm_george C, the best of the men, whose voices rate lower in Kokoro's own grades). The line says 6, and a test counts `voices.txt` so the two can't drift.
- **Checked on the user's Mac** through `tauri dev`: Try it with the whole sentence (selection gone, word marked with the band, the bar in the corner, closing after the end), each style and colour and the band off, part of the sentence, the title (full panel), the highlight in the app off (full panel), Back, closing setup and turning the highlight off mid-reading (full panel, marks gone), a reading in another app unchanged, and the Voice tab's "6 voices".

**Still open:**
- Before launch: the Developer ID and notarization (the Apple account); the clean-Mac test; a licence; a new update key, the GitHub token and the first real release; `npm run release` doesn't check for the Sentry key; the changelog and a README for users.
- After launch, maybe: more voices (the C+ rated ones, after listening).
- From earlier sections: text in two columns; the installed engine's slower first piece on the Apple GPU; an engine update made offline leaves no speech (before the first engine update); native crash stacks; Intel, Windows and Linux.

# 40. Voisynk is MIT-licensed, and the app carries the notices for what it ships (2026-11-30)

Spec: `docs/superpowers/specs/2026-11-30-licence-design.md`; plan: `docs/superpowers/plans/2026-11-30-licence.md`. Needed before launch: there was no licence, so nobody could use the code, and the app didn't carry the licences of what it ships.

- **MIT** (the user's choice, over GPL-3 and Apache-2.0): anyone may use, change and share Voisynk, also in closed products. `LICENSE`, "Copyright (c) 2026 Usman Salami"; `license` in the four `package.json` files, `Cargo.toml` (with `publish = false`) and the engine's `pyproject.toml` (setup's record hashes only `uv.lock` and the catalog, so installed engines aren't set up again).
- **Why the choice was free:** the voice engine that setup downloads includes phonemizer and espeak-ng (GPL-3), loaded into the engine's process with Voisynk's scripts. MIT is a licence GPL-3 combines with, and Voisynk doesn't ship them (setup downloads each under its own licence), so they're no obstacle; keeping Voisynk closed would have been. The rest of the engine is Apache, MIT or BSD (Kokoro and misaki Apache-2.0), num2words LGPL.
- **`THIRD_PARTY_NOTICES.txt` in the app** (`Contents/Resources`), made by `package.sh` at each build so it can't go stale (`scripts/notices.mjs`): uv's licence (its download has none, so a copy is kept in `notices/uv-LICENSE-MIT`, to refresh with uv's version; uv is MIT OR Apache-2.0, used under MIT); the front-end packages in the app's pages (`apps/desktop`'s dependencies, peer dependencies and theirs, each with its own licence file; Voisynk's own left out; checked against a Vite build's source maps: every bundled package is listed); the Rust crates by cargo-about (Apple Silicon, without build and dev dependencies). About 390 KB.
- **Only seven licences are accepted for the crates,** those they use today (MIT, Apache-2.0, BSD-3-Clause, ISC, MPL-2.0, Unicode-3.0, Zlib): a crate with another one, or a front-end package without a licence file, stops the build until it's looked at.
- **Building needs cargo-about** (`cargo install cargo-about --locked --features cli`; installed by the user, as installing tools isn't left to the agent): `package.sh` checks for it first; it may fetch a licence text from a crate's repository when the crate ships none, so the build needs the network.
- **The README** has a Licence section and Credits: Kokoro and misaki for the voice; espeak-ng and phonemizer (GPL-3.0), downloaded by setup under their own licences, not included.
- **Not done:** a "Licences" screen in the app (the file inside it is what the licences ask for); the notices of the crates inside the uv binary itself (Astral's download doesn't carry them; uv's own licence is included, as is common).
- **Checked:** the signed app built by `package.sh` holds the notices (identical to the generated file; the signature verifies); a crate licence removed from the accepted list stops the build.

**Still open:**
- Before launch: the Developer ID and notarization (the Apple account); the clean-Mac test; a new update key, the GitHub token and the first real release; `npm run release` doesn't check for the Sentry key; the changelog and a README for users.
- After launch, maybe: more voices (the C+ rated ones, after listening).
- From earlier sections: text in two columns; the installed engine's slower first piece on the Apple GPU; an engine update made offline leaves no speech (before the first engine update); native crash stacks; Intel, Windows and Linux.

# 41. A README for people using Voisynk (2026-11-30)

Spec: `docs/superpowers/specs/2026-11-30-readme-design.md`; plan: `docs/superpowers/plans/2026-11-30-readme.md`. The README was written for developers; it's the page people land on, so it's now for people who want to use Voisynk.

- **The GitHub page is the download page** (the user's choice over a separate website for now); the user owns voisynk.app and is designing a site, which the README already links (a badge) before it resolves.
- **Everything for developers moved, unchanged, to `DEVELOPMENT.md`** (layout, commands, the desktop app, building, releasing).
- **The pitch isn't tied to the Mac:** "Reads any text aloud, and highlights each word as it speaks. Free, private, works offline." Only the download line says "Available for Mac now. Windows and Linux are planned."
- **The size, honestly:** the first launch downloads about 600 MB (the model and voices 330 MB, PyTorch 127 MB, Python and the other packages about 130 MB, from `uv.lock` and the catalog); "1.2 GB" was the space on disk (1.3 GB measured). Said once, with "then works offline"; the `.dmg` the Download link gets is 32 MB (a `package.sh` build), the app 68 MB.
- **A GIF and the demo video:** the user's screen recording made into `docs/readme/reading.gif` (ffmpeg, 1080 px shown at 720, 0.8 MB); the demo is on YouTube (GitHub doesn't play embedded players, and uploads are capped at 10 MB), shown as its own thumbnail (`docs/readme/demo.jpg`: YouTube served the custom thumbnail only in its 4:3 sizes, with bars, so it's cropped and kept in the repo).
- **Badges** (flat): release, platform, licence, downloads, website. Release and downloads read GitHub, so they show "repo not found" until the repo is public. No CI badge: there's no CI yet.
- **Sections:** what it does (with ⌥-click on a word to read from there, plain click in the panel), install, what you need, privacy (online by itself only to check for updates), the two permissions in plain words, help (shortcut, highlight, voice, uninstalling with its four folders), contributing, licence, credits.

**Still open:**
- Before launch: the Developer ID and notarization (applied 2026-11-30, waiting for Apple); the clean-Mac test; a new update key, the GitHub token and the first real release; `npm run release` doesn't check for the Sentry key; the changelog; a security check of the repo; Show log out of the app; a disk image that shows how to drag Voisynk into Applications; the website at voisynk.app.
- After launch: Homebrew; a Docker image; a smaller engine (ONNX); more voices (the C+ rated ones, after listening).
- From earlier sections: text in two columns; the installed engine's slower first piece on the Apple GPU; an engine update made offline leaves no speech (before the first engine update); native crash stacks; Intel, Windows and Linux.

# 42. A security check before launch (2026-11-30)

Spec: `docs/superpowers/specs/2026-11-30-security-fixes-a-design.md`; plan: `docs/superpowers/plans/2026-11-30-security-fixes-a.md`.

**The checks:**
- **gitleaks** over the whole git history (every branch, 550 commits): no secrets. Its 8 hits on disk were in Rust build output, which git ignores.
- **Dependency audits** (`npm audit`, `cargo audit`, `pip-audit` on the engine's lock for Python 3.12): fixed by patch and minor updates in PR #30:
  - vite 8.4.0;
  - cookie, tokio (1.54.0 was yanked), url and rustix;
  - certifi, filelock and setuptools in the engine.
  - The remaining cargo-audit warnings are unmaintained or unsound crates that are Linux-only or deep inside Tauri.
- **Claude Security** (the plugin, medium effort):
  - Run twice; both runs were cut short by the account's usage limit.
  - The first run read every component once (216 files); the second re-read six, followed 15 leads, and checked the first run's findings again.
  - The three leads left unfollowed were looked at by hand: nothing new.
  - Five findings, four problems, all real once checked against the code. None critical; each needs another program already running on the Mac.

**Fixed here (PR A):**
- **The engine's address (F1/F3, medium).**
  - A local program that reached the engine's port could make it log a line, through an unknown voice or a malformed request, that the app took for the engine's start-up and ready lines. The app then sent every text it read to that program's port.
  - Now the app takes the address only from a whole start-up line (its time, then `engine on http://127.0.0.1:<port> · device`), rebuilt from the port. It takes it once per start (`spawn` resets it, restarts included), and the engine logs that line before it answers any request. Ready counts only when a line's message starts with `warm-up done` or `warm-up failed`.
  - The engine marks what a request sent «…» in its log.
  - Either side alone closes the hole.
  - The real logs had three lines where read text holding "warm-up done" counted as ready; that's gone too.
- **Download sizes (F5, low).**
  - curl may use https only, also after a redirect (test builds also allow http and file, for their local servers). It gets `--max-filesize` with the catalog's size.
  - The progress poll stops a body that outgrows the file: curl's own cap counts only the current transfer, so the poll guards a resumed one.
  - The `.part` is deleted, and the log says "sent more than the N bytes".
  - The Mac's curl 8.7.1 reports the size refused over HTTP/2 as exit 56 (otherwise a dropped connection, which is retried); that's recognised by its message.

**Still open:**
- Security, next:
  - B: the engine's Python and packages live in a folder any program of the user's can write. Code planted there would run with Voisynk's Accessibility and Screen Recording grants. The fix is to start the engine (and uv) with that responsibility disclaimed.
  - C: any local program can use the engine without asking (tell whether a guessed sentence was read and when, clear the cache, keep it busy). The fix is a secret made at each launch, required on every request.
  - A scoped Claude Security scan of `server.py` and `engine.rs` after B and C, if wanted.
- The rest is as in §41: before launch, the Developer ID and notarization (waiting for Apple), the clean-Mac test, a new update key, the GitHub token and the first real release, the Sentry key check, the changelog, Show log out of the app, the disk image, and the website. After launch: Homebrew, and a Docker image.

# 43. The engine runs without Voisynk's permissions (2026-12-01)

Spec: `docs/superpowers/specs/2026-12-01-security-fixes-b-design.md`; plan: `docs/superpowers/plans/2026-12-01-security-fixes-b.md`. This is security fix B, scan finding F2 (§42).

**The problem.**
- The engine's Python and uv run from `~/Library/Application Support/Voisynk`, which any program the user runs can write to.
- macOS counts a program an app starts as part of that app, and gives it the app's grants.
- So code planted there (a `.pth` file, a changed package) would run with Voisynk's Accessibility and Screen Recording, without a prompt.
- Checked on this Mac: the engine's Python, started directly by a process holding both grants, had both (`AXIsProcessTrusted`, `CGPreflightScreenCaptureAccess`).

**The fix.**
- The helper gets a mode, `voisynk-mac run-disclaimed <program> [args…]`. It calls `posix_spawn` with responsibility disclaimed (`responsibility_spawnattrs_setdisclaim`, found at run time) and `POSIX_SPAWN_SETEXEC`, so it becomes the program:
  - the same process, so the app's pipes, process group, stopping and restarts don't change;
  - with no signal blocked, and every signal's default action;
  - with only the standard input, output and error passed on.
- The app starts the engine (`engine_command`) and uv (`uv_sync`: setup, and updates prepared ahead) through it.
- Rust's `Command` can't set the attribute; the helper is already signed, bundled, and found in development too.
- No helper, no start: there's no fallback to a direct start.
- The helper's own modes need the grants, and keep them.

**Checked.**
- Through `run-disclaimed`, the engine's Python and the helper itself (`permissions`) report neither grant, where a direct start reports both.
- The pid is kept, and only fds 0–2 are open.
- Signals that the parent ignored are back to their defaults.
- Bad arguments give one line on stderr and exit 127. That's never JSON on stdout, which is the engine's log, and the log can't take it for the engine's lines (§42).
- The Rust tests check the commands, refuse to start without a helper, and ask the real helper.
- To check again in the signed, notarized build (the clean-Mac test):
  - reading, and a first voice download;
  - no code-signing complaints about python or uv in Console;
  - no new permission prompts.

**Still open:** fix C (a per-launch secret for the engine), then the rest of §42's list.

# 44. A key for the engine (2026-12-01)

Spec: `docs/superpowers/specs/2026-12-01-security-fixes-c-design.md`; plan: `docs/superpowers/plans/2026-12-01-security-fixes-c.md`. This is security fix C, scan finding F4 (low), and the last fix from the scans (§42).

**The problem.** Any program that reached the engine's port could use it, because a program, unlike a web page, sends no Origin. It could:
- guess a sentence and learn from a fast cache answer, and its `made=` time, that the user had it read, and when;
- clear the cache;
- keep the engine busy.

**The user's choice: now, not after launch.** It was weighed honestly:
- It protects only against **other macOS accounts and sandboxed apps**. A program running as the user can read the key from the engine's starting environment (`ps -E` shows it, checked), and could read the cache folder anyway.
- It touches every layer: Rust, Python, the browser client and two screens.
- The key changes at each restart, alongside the port, which changes already.
- From now on, the key must never reach a log or a report.

**The fix.**
- **The app** makes 32 random bytes (`/dev/urandom`) at each `spawn`, and gives them to the engine as `VOISYNK_ENGINE_KEY` in its environment, never in its arguments, which `ps` shows other accounts. The helper's `run-disclaimed` passes the environment on.
- **`EngineStatus::Ready`** is `{ url, key }`, both reset together at each spawn.
- **`EngineKey`** serializes as its string, for the windows and the tray, but its `Debug` is `EngineKey(…)`, so a status logged by mistake doesn't show it.
- **The engine** takes the key out of its `os.environ` once read.
- **With a key,** every request but `GET /api/audio/…` needs `Authorization: Bearer <key>`, compared with `compare_digest`. Without it, the request gets 401 "This engine answers only Voisynk.", does nothing, doesn't count as activity, and is logged without anything it sent.
  - Audio is the exception: its names are keyed with the cache's secret, so they can't be guessed, and they come only from `/api/speech`. An `<audio>` element can't send a header.
  - Preflight allows `Authorization`.
- **An engine started by hand** has no key and answers as before. **The app passes `--require-key`,** so a key lost on the way, through a change to the helper or to how the engine is started, stops the engine instead of leaving it open; a test also checks that the helper passes the environment on.
- **The windows:** `createHttpEngine` and `createHttpCache` take `options.key` and send the header on every call. The reading view and Settings' cache row pass the one in `Ready`, and make a new client when it changes.

**Checked.** On the real engine, started with a key through the helper:
- speech and clear without the key, or with a wrong one, get 401, and nothing is cleared;
- with the key, it speaks;
- the audio URL plays without the key;
- the log shows the refusals and never the key.

**Still open:** the rest of §42's list.

# 45. The panel is a macOS panel: its menus open on the first click (2026-12-01)

Spec: `docs/superpowers/specs/2026-12-01-bar-panel-design.md`; plan: `docs/superpowers/plans/2026-12-01-bar-panel.md`.

**The bug** (found by the user, older than the security fixes):
- The speed and voice menus (native `<select>`s) closed as they opened on the first click, and stayed open on the second.
- The panel is `.focused(false)` with `.accept_first_mouse(true)`, so play and pause work on the first click (99b9c5c).
- The first click on a pill also opened its menu **and** activated Voisynk, and the activation closed the menu.

**The fix:**
- The panel window becomes a **non-activating `NSPanel` that can't become key**, with `tauri-nspanel` 2.1 (MIT OR Apache-2.0, macOS only; it adds `pastey`, also MIT OR Apache-2.0).
- A click on it no longer activates Voisynk, so the menu stays. That's how Spotlight-style panels work, and the app being read stays in front too.
- The same window has its class changed (`to_panel`), then `NonactivatingPanel` is added, before its level and corners are set (`float_everywhere`, `round_corners`).
- If that fails, it stays an ordinary window, as before, and the log says why. The windows are made before the log opens, so the failure is noted once the engine exists, as a missing helper or uv is.

**Why it can't become key.** A first try on a spike branch let the panel become key: the menus worked, but **in-app highlighting stopped**.
- The panel took the keyboard focus from the app being read (VS Code).
- That app then reported no focused element: the log said "Highlight in the app: not placed (the app reports no focused element)" at every reading.
- Voisynk fell back to the full panel, whose position also put the menu far from its pill.

With `can_become_key_window: false`, highlighting works again and the menus open on the first click. Nothing in the app focuses the panel.

**The other choice,** Voisynk's own drawn menus instead of native ones, wasn't needed: it would have been more code, and the menus would no longer be macOS's own.

# 46. Users don't see the log (2026-12-01)

Settings had a Show log button in every engine state: it opened the engine log in Console. Launch item 13 (the user, 2026-11-30): users shouldn't see logs. The log is technical (paths, Python's and uv's lines), against the rule that the screens use plain words, and it already reaches the developer the way it should: Report sends the lines that matter for a problem.

**What went:** the button, the `log` engine action, `commands.showLog`, the Rust command `show_log`, its entry in `build.rs`, and its permission in the Settings, panel and welcome capabilities. It's removed, not hidden: no window can ask the app to open the log. A test checks that, and the window permissions test no longer lists it.

**What stays:** the log is still written and kept to its size limit, and Report still reads it. Retry, Restart engine, Repair and Report are unchanged. While the voice is being set up, Settings' Speech engine row has no buttons (a restart would cancel the setup); its status and progress still show.

**The engine buttons wait for the engine** (found in the Mac check). Restart engine could be clicked again and again, even while the status said "Starting…", and each click queued a full stop and start (about 50 clicks gave about 50 restarts in a row).

- **The buttons:** after a click on Retry, Restart engine or Repair, the button says "Retrying…", "Restarting…" or "Repairing…", and the engine buttons ignore clicks until the engine shows how it went (ready with a new key, a failure, or waiting for the internet). This is `reading/pending.ts`, a pure function with its own tests.
- **The time limit:** after 30 s they work again even if the engine isn't there yet. The engine has no start time limit, so a stuck start must stay restartable.
- **The app:** while a restart or repair the user asked for is still being handled, another request (from any window, or the menu line) is dropped, not queued (`one_at_a_time`). The restart after the device setting changed always runs, so the engine does start on the new device.

# 47. The disk image shows how to install Voisynk (2026-12-01)

Spec: `docs/superpowers/specs/2026-12-01-designed-dmg-design.md`; plan: `docs/superpowers/plans/2026-12-01-designed-dmg.md`. Launch item #14.

**Before:** `package.sh` made the `.dmg` with `hdiutil` from a folder holding the app and a link to Applications. Opened, it showed a plain Finder window with the two icons wherever Finder put them.

**Now:** a window showing a 660 × 400 picture, with no toolbar or sidebar: Voisynk on the left, Applications on the right, a brand-blue arrow between them and "Drag Voisynk into Applications" under them, on a light wash (the user chose this look from three). The disk's own icon is Voisynk's.

- **The picture:** `assets/brand/dmg/background.svg`, rendered to `background.png` and `@2x` and committed; joined into one Retina TIFF in the image.
- **The layout: dmgbuild 2.0.0** (MIT; `ds_store` and `mac_alias`, same author, MIT), pinned with hashes in `apps/desktop/dmg/uv.lock` and run with the pinned uv. It writes Finder's window settings (`.DS_Store`) itself, so nothing scripts Finder and no Automation permission is asked. It copies the app with `ditto`, which keeps its signature. It runs at build time only: nothing of it ships, so `THIRD_PARTY_NOTICES.txt` doesn't change. It makes the image with `diskutil image`, so building needs macOS 14 or newer (the image itself opens on any macOS Voisynk runs on).
- **`scripts/make-dmg.sh`** makes the image, then mounts it read-only and checks it: the app's signature verifies (`codesign --verify --deep --strict`, its reason printed if not), Applications links to `/Applications`, and the layout, the Retina background and the disk icon are there. Every failure ends in one plain line. `package.sh` calls it; it also runs alone on an app already built (a trailing slash on the app's path is fine). `make-dmg.test.sh` runs it on a stand-in app, signed and tampered, and checks nothing is left mounted.

**Turned down:**
- Scripting Finder (Tauri's dmg bundler, `create-dmg`): times out without the Automation permission (§23).
- A `.DS_Store` arranged once by hand and committed: no dependency, but a binary nobody can review, which breaks silently if the volume name or picture path changes, and is redone by hand.

**Found by eye:** Finder counts the title bar (31 points on macOS 26) inside dmgbuild's window height, so a 400-point window cut the line under the icons off. The window is 431 points tall. Finder also shows its path bar (27 points) to someone who turned it on for every window, as the user has; the line, at 350, stays clear of it.

**Checked on the user's Mac:** a full `package.sh` build (signed "Voisynk Local", not notarized: no Apple credentials yet), its checks passing; the window in Dark and Light Mode: the picture sharp, the icons on the arrow's ends, the names and the line readable; a drag into Applications (the installed copy is the build's, same code hash), and Voisynk running from the build. `make-dmg.test.sh` passes.

# 48. A new update key (2026-12-02)

The update key signs every update; copies of Voisynk accept only updates signed with it. The old key (id `B00B5751DB8A3744`) and its password were printed in a debugging log on 2026-11-26, so anyone with that log could have signed an update. Launch item 10: a new key before the first release.

**What changed:** the new key (id `9A9AAEDE9BBE8E03`) replaces it, and `plugins.updater.pubkey` in `tauri.conf.json` is its public half. Nothing was ever published with the old key (no release, no tag), so no installed copy trusts it and none is cut off.

**How it was made:** the user made it in their own Terminal, outside any Claude session, and the password went straight into the keychain (`voisynk-updater-key`), never through a session. The checks used only the public half and a test signing that read the password from the keychain without printing it.

- **A test signing came first:** it signed a file with the key and the saved password, and the signature carried the new key's id.
- **Then a local release check** (`npm run release -- --local`): it built and signed the update, and the release script's own check confirmed the signature is by the key in `tauri.conf.json`.

**What went wrong on the way:**
- **The first new key's contents reached a session:** the key file was open and selected in VS Code, which passes the selection along. It was protected by its password, but it was made again anyway.
- **The second didn't match its saved password:** most likely a typo at a hidden prompt. It was made again, with the password pasted from the password manager.

**The saved password asks before it's read.** The file is readable only by the user, and it's locked with the password, but macOS doesn't guard `~/.tauri`: any program the user runs can copy the file. The password was the real lock, and it wasn't one: saved with `security add-generic-password`, it trusted the `security` tool, so any program running `security find-generic-password -w` got it with no prompt. It's now saved with `-T ""`, which trusts no program, so every read shows a macOS dialog. The release's signing is one such read: click Allow, not Always Allow.

DEVELOPMENT.md now says to paste the password, to check that it matches, to save it with `-T ""`, and not to open the key file in an editor.

The old key's files (`~/.tauri/voisynk-updater.key.old`, `.pub.old`) are deleted once this is merged.

# 49. What the first clean-Mac test found (2026-12-08)

The first run on a Mac other than the developer's: a friend's MacBook on macOS 27, with a build signed with the local certificate (not notarized) and with Report. Setup, the voice download and readings in WhatsApp, Antigravity and Chrome worked. Two things didn't.

**Chrome's first reading went to the panel.**
- The log said "the app reports no focused element; AXManualAccessibility refused; AXEnhancedUserInterface refused".
- `locate` waited for Chromium to build its Accessibility tree only after a switch was *accepted*. When both were refused, it gave up at once. But being asked is enough: Chrome builds the tree by itself, and the same text was placed 26 s later.
- **The fix:** when every switch is refused and the app still reports no focused element, `locate` waits the same 3 s. It's limited to "no focused element" because other apps refuse Chromium's switches too, and an app whose words just aren't found mustn't wait 3 s at every reading.

**Pick from screen never answered.**
- Every `capture-text` was stopped at the 15 s limit.
- The permission check had passed. macOS 27's "bypass the system private window picker" prompt showed once and was allowed quickly, and later picks still failed.
- It works on macOS 26.4.
- Either the screenshot (`SCScreenshotManager.captureImage(in:)`) or the text recognition (`VNRecognizeTextRequest`, `.accurate`, which may wait for an on-demand model on a fresh Mac) waits. The app couldn't tell which, because it dropped a stopped helper's stderr.

**First, the log says which step:**
- `capture-text` writes a line before and after each step to stderr, with sizes and seconds only, never text (`CaptureProgress`).
- `helper.rs` keeps a stopped helper's last stderr lines in its failure ("Its last words: …"). It reads them from a buffer that its reader thread fills as it goes, because a child of the helper may hold the pipe open after the helper is killed.

**The next run on that Mac said which step:** "took the picture in 0.08 s", then "recognising the text", and nothing after it. So `VNRecognizeTextRequest` (`.accurate` with language correction) never returns there.
- **A first fix didn't hold:** recognition ran in `within`, which gives up waiting after a budget (accurate 5 s, then fast 8 s), leaving a stuck perform on its thread. On that Mac the fast pass then didn't answer either ("accurate in 5 s, fast in 8 s").
- **`check-recognition` said why:** run alone, each in a fresh process, fast answered in 0.40 s and 0.06 s, and accurate (with or without correction) didn't finish in 20 s. Fast works by itself; a stuck accurate pass holds up every later Vision request in the same process.
- **The fix:** the accurate pass runs in a child, which can be killed.
  - `capture-text` passes the picture to `voisynk-mac recognize` as PNG on its stdin. No file is written, since it holds what was on the screen. The child's JSON answer comes back on its stdout.
  - The child gets 5 s, then it's stopped (SIGTERM, then SIGKILL), and the fast pass without correction runs in the helper itself, within 8 s. Both end inside the app's 15 s limit.
  - The helper finds its own file with `proc_pidpath`. Not `CommandLine.arguments[0]`, which is whatever the starter passed. Not `Bundle.main`, whose executable is the app's.
  - A fallback says so (`fellBack` in the JSON), and the log says so for that pick.
  - The progress lines name the mode. A failed child is described in the helper's own short phrases, never with anything it read.
- **`check-recognition`** reads a sentence it draws itself (no Screen Recording needed), each mode in a child of its own so a stuck one can't hold up the next: fast and accurate, each with and without correction, plus the newer `RecognizeTextRequest` and VisionKit's Live Text (`ImageAnalyzer`). If one of those two answers on macOS 27, it could replace the accurate pass.

**The run after that showed the accurate pass was getting ready, not broken.**
- In the first `check-recognition`, accurate didn't finish in 20 s, then accurate + correction, in the same process, answered in 7.58 s.
- In every run after it, all modes answered in under 0.25 s, each in a fresh process, and pick from screen worked.
- So macOS prepares the accurate model the first time it's asked, and then it stays ready for every process. Apple doesn't say whether that's a download or a local preparation.
- It seems to progress only while a process keeps waiting, so helpers stopped at 5 s or 15 s may have interrupted it each time.
- The pick that fell back to fast read jumbled text and placed a loose highlight.

**So a pick waits for the accurate pass instead of falling back to fast:**
- **Warm-up:** `voisynk-mac warm-recognition` runs the accurate pass with correction on the sample sentence, with no budget, and says how long it took. It needs no Screen Recording.
  - The app runs it in the background at every launch, with a 10-minute limit. On a first install that's while setup shows; nothing new shows in setup.
  - The log says how long it took at every launch ("Text recognition ready in 0.2 s"), so a report shows the check ran and how long a fresh Mac waited. It also says when it timed out or failed.
  - Its state lives in memory only (`recognition.rs`), so a macOS update that resets the model is caught at the next launch.
- **A pick during the warm-up waits for it:**
  - It waits up to 60 s, and the panel says "Getting ready to read the screen (first time only)…".
  - The panel is hidden again before the picture is taken.
  - If the warm-up still isn't done, that pick reads with `--fast`, and the log says so. The warm-up goes on.
  - After a warm-up that timed out or failed, the next pick starts another.
  - A pick never starts a second accurate pass beside a running warm-up.
- **The 5 s child and its fast fallback stay** as a safety net only. The session memory ("fast until Voisynk restarts") is gone.

**Also found:** the .dmg shows macOS's generic disk-image icon (to do later).

# 50. What the fresh-Mac test found (2026-12-16)

A second run on a Mac other than the developer's: a friend's M1 on macOS 27, with a build signed with the local certificate. Text recognition got ready and picks used it (§49). Watching the friend use it turned up ten things. The full spec is `docs/superpowers/specs/2026-12-17-fresh-mac-fixes-design.md`.

**1. Pick from screen read Voisynk's Settings, not the page.**
- Seen: a pick over Chrome, started from the menu. Settings came to the front after the drag, and the text read was Settings'.
- Cause: the first capture brings up macOS 27's one-time screen-capture prompt. Allowing it makes Voisynk the active app, macOS sends a reopen, and Voisynk shows Settings. `capture-text` took a picture of every window, so it read Settings.
- Fix: the picture leaves out Voisynk's own windows. `capture-text` uses a filter of the display holding the box, excluding the windows of the app that started it and its own, as `ScreenSession` already did. A reopen during a pick doesn't open Settings.
- A later fix went to the cause: the picker is a non-activating panel. It takes the pointer and keys without making Voisynk the active app, so Settings stays behind (160912c).

**2. The picker's hint was easy to miss.** It moved to the middle of the display, larger, on a solid backdrop. It is hidden while a box is drawn, since it would sit over the text being boxed. A countdown was turned down: the reading starts as soon as the box is drawn.

**3. The highlight stayed when the browser tab changed.**
- Cause: a background tab's page is still alive and still gives rectangles, so the highlight was neither "gone" nor "covered".
- Fix: each follow, ask the app what is at the spoken word's position. If the answer isn't part of the reading's page, the word counts as off screen. A container of the page counts as on the page. If the ask fails or the parent chain is cut off, that is no answer, not "the top", and today's behaviour stays.
- It runs on web pages only. Outside a browser, some apps answer with a view next to the text, which would hide the highlight for a whole reading.

**4. The highlight covered Voisynk's own Settings.** `windowsAbove` left out every window of Voisynk. Now its ordinary windows (Settings, setup) cover the highlight like any other app's. The panel and picker float higher and still don't. Only the frontmost window at a point counts, so a Voisynk window behind the app being read doesn't hide a word.

**5. "Launch at Startup".** The row reads "Launch at Startup", with the line "Automatically opens Voisynk when you start your Mac." These are the user's words. It is off by default and not offered in setup, for now (the user, 2026-12-18; spec §9a). Considered: a ticked box on setup's last step, a tick item in the menu bar menu, a one-time question later.

**6. The speech cache keeps itself.**
- "Saved speech" and "Clear cache" left Settings. Most text isn't read twice.
- Pieces unused for an hour are deleted. The engine checks at start, after each piece, and every 10 minutes while it runs, so an idle Mac clears too. The 500 MB limit and the low-disk rule stay as a backstop.
- Why an hour and not 30 minutes: the hour equals `PROTECT`. The cache protects pieces in use for 3600 s, because a long text's pieces are made ahead and must be there when played. The idle time must not be below that.
- A reading resumed after more than an hour makes its pieces again.

**7. "Runs on" left Settings.** Auto, CPU and Apple GPU is technical, and the engine picks the fastest. The `device` setting stays in the settings file and is still honoured, as a way out if the graphics chip gives trouble. Its default is still "auto".

**8. The two permissions read as different things.** The words are the user's:
- Accessibility: "Allows Voisynk to read text you select in other apps."
- Screen Recording: "Allows Voisynk to read text displayed anywhere on your screen."
- The line above them in the Permissions tab was removed.

**9. A slow start, and the first words not highlighted.**
- First measure, not guess. Each reading writes one line to the log: "Reading started: text X s · audio Y s · placed Z s". Times only, never text.
- On the user's Mac, the voice started 0.5-1.2 s after the shortcut (about 1.8 s for a pick). Words were placed 0.6-0.9 s after the shortcut, before the audio or at most 0.13 s after it. No reading would have missed its first words.
- On the friend's Mac, each piece cost about 1 s however short (9 characters: 1.0 s; 42: 1.2 s; 85: 1.0 s). A long first sentence with no clause made a long first piece (196 characters: 2.0 s). The missed first words were in Chromium browsers: in Brave the words were placed about 1 s after the audio started. §10 is the fix for that.
- A Chrome selection that starts on an image's name wasn't found in the page's text, so it wasn't placed.
- Decided by the user (2026-12-18): the §9 fixes wait until after launch. They are: a short first piece (cut at a clause within about 150 characters, else at a space near 100); the engine logging how long a piece's pronunciation and voice model take; and a selection that starts on an image's name.

**10. Chrome's first reading went to the panel.**
- Cause (likely): Chrome builds the Accessibility tree the highlight needs only once an app asks. `locate` waited 3 s, which wasn't enough on that Mac, and a reading not placed at its start stayed in the panel to its end.
- Fix, part one: a long-running helper, `voisynk-mac wake-browsers`, runs from Voisynk's launch until it quits. When a Chromium browser comes to the front, it asks it once per running copy for its focused element and window, which makes the browser build its tree. It reads no text and sets no switch.
- Fix, part two: a reading that isn't placed reads in the panel at once, and keeps trying in the background every 0.5 s for up to 30 s. In a Chromium browser, a switch it accepted is kept on during the tries and set back when they end. When the words are found, the highlight moves to the page and the log says "placed late, after N s". This helps any slow app, not only Chrome.
- The cost: Chrome with its tree on uses some more memory. It is on anyway once Voisynk has read from that Chrome.

# 51. Uninstall in one step (2026-12-23)

After the notarized fresh-Mac test, the user said the README's uninstall steps were too many: quit, drag to the Trash, then four folders by hand. The old list also missed six things Voisynk leaves behind. The user chose both ways to uninstall: a button in the app and a command. The full spec is `docs/superpowers/specs/2026-12-23-uninstall-design.md`.

**1. One script does it all.**
- `apps/desktop/src-tauri/resources/uninstall.sh` holds the list of what Voisynk leaves: its Application Support folders (the engine, its Python, the voice, problem reports, and the app's own data), the Caches, the Logs, the WebKit and HTTPStorages folders, the preferences file, the saved window state and the Launch at Startup file. It also runs `defaults delete`, since macOS keeps a cached copy of the preferences.
- The app carries the script, and each release uploads the same file as a release asset. The button and the command run the same code, so they can't drift apart.

**2. The permissions go first.** One `tccutil reset All` for Voisynk (it clears every permission it has, so the list can't drift; today Accessibility and Screen Recording) needs the app to be where macOS knows it, so it runs before anything is deleted. Without it, Voisynk stays in Privacy & Security's lists after the uninstall.

**3. The Trash, and how.**
- The app is moved to the Trash with `NSFileManager`, through `osascript -l JavaScript`. It asks for no permission, and it renames the item on a name clash, as Finder does.
- Terminal can't list `~/.Trash`, so the script doesn't try to look inside it.
- If the move fails, the script says "Almost done: drag Voisynk to the Trash." and not that it is done. When it works, it says "Voisynk is uninstalled."

**4. A fetched script, from the release asset.**
- The user chose the short command: `curl … | bash`, from `releases/latest/download/uninstall.sh`. It is the same file the app ships, and it carries the same trust as the download itself. The README links the script so anyone can read what it removes.
- It is for a Mac where the app is already gone. The button is the main way.

**5. The button, and the order of things.**
- Settings → General has "Uninstall…" at the bottom. It asks once.
- The script runs from a temp copy, detached, after the app quits, so it outlives the app it removes. Run with `--after`, it waits for the app to quit, then deletes its own temp copy when it ends.
- The script is started first, then Launch at Startup is turned off (a backstop: the script deletes the LaunchAgent itself), then the app quits. A failure before the script starts leaves the app as it was, with Launch at Startup on.
- Every `pgrep` and `pkill` in the script is limited to this user's processes (`-U <uid>`).
- Only one uninstall runs at a time.

**6. The test build only dry-runs.** A build run from `tauri dev` doesn't remove anything. It logs "Uninstall (test build): nothing removed; it would remove:" and the list, to `~/Library/Logs/Voisynk Dev/engine.log`, and quits. The script's test never reaches the real app either.

**7. Safety guards the reviews added.**
- It refuses to run as root, and refuses a home folder that isn't the current user's or is `/`.
- It checks that the app is really Voisynk: the name, Voisynk's bundle identifier, and not a symlink. An app moved while it runs, where its executable path can't be resolved, is refused, and so is one not named Voisynk*.app (the user sees "Couldn't uninstall Voisynk. Try again."). A copy installed somewhere other than Applications is accepted. A translocated copy (opened from the disk image or Downloads without moving) gets "Move Voisynk to Applications, open it from there, then try again.", with the technical reason in the log.
- It stops a running Voisynk and its engine only, matching the engine's own path and not any Python.
- It deletes only the listed paths, never a pattern.

# 52. The website (2026-12-29)

Voisynk needs a home on the web before the first release. The user asked for "a clean website unique and very slick". The README already links voisynk.app, and the user owns the domain. The design was worked out as mockups with the impeccable process. The user approved the home page on 2026-12-03 and the full set on 2026-12-29. The full spec is `docs/superpowers/specs/2026-12-29-website-design.md`; the look is recorded in `apps/web/DESIGN.md`.

**1. Astro, static, no framework.**
- `apps/web` is an Astro 7 site with static output: four pages (Home, Help, What's new, Privacy) and a 404. The interactive parts are small scripts, with no UI framework.
- `astro check` needs TypeScript 5 or 6, so `apps/web` pins TypeScript 6 for itself. The rest of the repo stays on 7.
- It is an npm workspace, so the root `npm test` and `npm run typecheck` cover it.

**2. The mockups were the source.**
- The approved mockups set the layout, type, colour, motion and copy. The build follows them, and they are deleted once it's done.
- The styles are three global stylesheets, not per-component styles, because the scenes' scripts create elements as they run (highlight marks, hints, keycaps), and scoped styles don't reach those.

**3. What changed from the mockups.**
- The Open Anyway guide went: releases are signed and notarized since PR #40, so macOS asks only "Are you sure you want to open it?". Home's install steps and Help say "click Open".
- Help's drawn Settings window gained the Uninstall group, as the app has it (PR #41). The words match the app: "Trash", not "Bin".
- "Hear it" plays Voisynk's real voice, not simulated timing.

**4. Facts in one file.**
- Every fact a page shows comes from `src/data/facts.ts`: version, sizes, requirements, shortcuts, voices, speeds, the download address and the uninstall command.
- The version is read from `tauri.conf.json` at build time, so a release changes nothing in the site. The shortcuts are tested against the app's own shortcut code.
- What's new is built from `CHANGELOG.md` at the repo root.

**5. No outside requests until the visitor acts.**
- No page contacts another site on load. The film loads `youtube-nocookie.com` only when Play is pressed, with a local poster until then. The download comes from GitHub when clicked.
- Fonts and pictures are on the site itself.
- `test/built.test.ts` checks the built pages for this, and for the facts and every internal link.
- The one exception is the visit counter (item 8), which Cloudflare adds when it serves the pages.

**6. The hero voice is Voisynk's own.**
- The hero's "Hear it" plays a recording made with Voisynk's engine (Kokoro, the af_heart voice), with the timing of each word, so the highlight follows the real voice.
- `apps/web/scripts/hero-voice.sh` makes both files: `public/hero/hero.m4a` and `src/data/hero-words.json`. Rerun it when the hero's words change.

**7. What the checks found.**
- Speed: the first Lighthouse mobile run gave the home page 33. The footer's moving dust ran from the start, off screen, and the app icons were large pictures. The dust now moves only while it's on screen and the page is visible, and the icons are WebP (638 KB down to 97 KB). The home page now scores 99, at 269 KB without the film.
- Contrast: dark mode's third text colour was lightened (`#858fa3`), for the Help table headers.
- Phones: Help's column and drawn reading bar overflowed at 390 px. The column now shrinks, and the reading bar is drawn smaller there.
- Lighthouse mobile: Home 99, 96, 100, 100; Help 100 on all four. Home's one accessibility finding is the words not yet read in the big reading section below the hero, which are pale by design.
- The impeccable finish review checked the build against the mockups and found it matched. Its fixes are in. What's left is recorded with a reason in `.impeccable/config.json`.

**8. Hosting and visit counts (decided by the user, 2027-01-01).**
- The site is hosted on Cloudflare Pages, built from GitHub on every push to main. The setup is in DEVELOPMENT.md.
- The user wanted to see visits to the site, not the app. Cloudflare Web Analytics counts them: it is free, uses no cookies and stores nothing on the visitor's device. It is switched on in the Pages project, and Cloudflare adds its small script to each page, so nothing in the code changes. Vercel was considered: its free plan limits how many visits its analytics records, counting clicks needs the paid plan, and the free plan is for non-commercial use only.
- The Privacy page names Cloudflare Pages as the host and says what the analytics counts. "No tracking" still holds for the app.
- Downloads are counted by GitHub, per release file: `Voisynk.dmg` for new downloads, the update archive for updates.
