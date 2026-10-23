# Desktop App (macOS)

> Status: Approved design, updated from the prototype
> Date: 2026-10-18, updated 2026-10-23 with what trying the prototype changed (FINDINGS §7h)
> Core sub-project 4a, the app shell. Builds on the speech engine (`2026-10-15-speech-engine-design.md`) and fast first audio (`2026-10-17-fast-first-audio-design.md`).
> The desktop app is split into separate projects: **A. app shell** (this spec), **B. packaging** (installer, signing, no Python install: a frozen sidecar or ONNX spike), **C. storage and cache** (size cap per platform, compressed audio, "Clear cache"), and **D. reading quality** (the FINDINGS §7g and §7h listening findings).

## Goal

A macOS menu-bar app that reads text from anywhere, with the moving word highlighted:
- **Read selection:** select text in any app and press a shortcut.
- **Pick from screen:** drag a box over any part of the screen. Voisynk recognises the text on-device and reads it.
- **Read clipboard**, and a reader window for pasted text or a `.txt`/`.md` file.

It runs from the repository on the developer's Mac. Making it installable by anyone is sub-project B.

## Decisions

| Decision | Choice |
| --- | --- |
| Ways to pick text | **Both:** select-then-shortcut, and a box picker with OCR. Plus paste, open a file, and the clipboard. |
| Where the highlight appears | **In a small Voisynk panel** that shows the picked text, keeping its lines and list items. Highlighting in place on the original text, always or where possible, is for later. |
| Platforms | **macOS first.** Windows and Linux are later projects: a sibling helper each, with no change to Core or the UI. |
| App shape | **A menu-bar app** with no Dock icon, plus a reader window on demand. The panel and the picker show on whichever desktop (Space) is current, above every window, full-screen apps included. |
| Engine life cycle | **Start it with the app and keep it running and warm** (about 2 GB of memory). After 3 idle minutes it speaks one short word, so macOS keeps it in memory. An idle exit is a possible later setting. |
| Panel position | **A setting:** next to the picked text (the default; below it, or above if there's no room), next to the mouse pointer, or a corner of the screen (top left, top right, bottom left, bottom right). "Next to the text" uses the pointer when the app reports no position. |
| Reading starts | **At once (autoplay, a setting, on by default).** Off: the text shows and waits for play. |
| Settings | Changeable shortcuts, autoplay, panel position, engine device (Auto / CPU / Apple GPU) and launch at login. Voice and speed are always remembered. |
| Waiting | **A turning ring around the play button**, from the first moment. Words only for a wait over 3 s or a problem. A glow on the text was tried and dropped: most waits are 1–1.5 s, too short for it to read as anything but a flash of yellow. |
| Where the macOS-specific code lives | **A small Swift helper** (`voisynk-mac`) that the app runs. Rust is used for the app's backbone, mostly through official Tauri plugins. Python stays speech only. |

## Layout

```text
apps/desktop/                     # NEW: the Tauri v2 app (npm workspace @voisynk/desktop)
├── src-tauri/                    # Rust: menu bar, windows, shortcuts, settings, engine and helper processes
│   ├── src/engine.rs             # start/stop the speech engine, read its port and readiness, restart once, the log
│   ├── src/helper.rs             # run voisynk-mac and parse its JSON
│   ├── src/placement.rs          # where the panel goes (pure, unit-tested)
│   └── src/settings.rs           # defaults and the settings file (tauri-plugin-store)
└── src/                          # React + TypeScript
    ├── reading/ReadingView.tsx   # the shared reading view: text, highlights, controls, status
    ├── reading/useReading.ts     # one window's Reader over the engine, following its status and the settings
    ├── reading/logbook.ts        # the lines the app adds to the engine log
    ├── panel/  reader/  picker/  settings/   # one entry per window
interfaces/browser/               # NEW workspace @voisynk/browser: htmlAudio.ts, httpEngine.ts and voices.ts, moved from the experiment
adapters/macos/                   # NEW Swift package: the voisynk-mac helper (+ swift test)
adapters/speech/kokoro/           # + --allow-origin, Host check, --exit-with, --keep-warm, GPU memory, a readable log (+ tests)
core/                             # public API tidied; bullets and built-in property names fixed (below)
experiments/day3-timing/web/      # imports the browser adapters from @voisynk/browser
```

## The Swift helper (`adapters/macos`)

`voisynk-mac` is a command-line tool. It writes one JSON object to stdout and exits.
- **Exit codes:** 0 on success. 2 when a permission is missing, as `{"error": "...", "code": "accessibility" | "screen-recording"}`. 1 for other failures, as `{"error": "..."}`.
- **Coordinates:** global screen points with the origin at the top-left of the main display, the same as Accessibility and Tauri's logical positions.
- **Minimum macOS:** 15.2, for `SCScreenshotManager.captureImage(in:)`, which captures a screen rect directly.
- **Package:** a library, `VoisynkMacCore` (reading order, recognition, JSON output; tested), and the `voisynk-mac` executable (the system calls).

| Command | Output |
| --- | --- |
| `selection` | `{"text": "...", "bounds": {x, y, width, height} or null, "app": "Safari", "method": "copy" or "accessibility"}`. `text` is "" when nothing is selected. `bounds` is always present. |
| `capture-text --rect x,y,width,height` | `{"text": "...", "lines": n}`: the recognised text of that screen area. |
| `permissions` | `{"accessibility": true/false, "screenRecording": true/false}` |

- **`selection`:** the text comes from the app's own copy, because some apps' Accessibility text runs paragraphs together ("perception.The three steps", read as "perception dot The"), and the copy keeps the line breaks.
  - **Where it is:** the helper asks the frontmost app's focused element for `AXSelectedText`, and for the bounds of `AXSelectedTextRange` through `AXBoundsForRange`. Bounds count only when that text isn't empty.
  - **The copy:**
    - saves every pasteboard item, with all its types
    - posts ⌘C as a key event
    - waits up to 500 ms for the pasteboard's change count to move
    - reads the string
    - restores the saved items exactly

    `method` is `"copy"`. When copying gives nothing, the Accessibility text is used, with `method` `"accessibility"`. Both need Accessibility.
- **`capture-text`:**
  - Captures the rect with ScreenCaptureKit (`SCScreenshotManager.captureImage(in:)`).
  - Runs Vision's `VNRecognizeTextRequest` (accurate, with language correction), through the library's `recognizeText(in:)`.
  - **Reading order:** orders the observations top to bottom, then left to right, and groups them into lines.
    - The lines of one paragraph are joined with a space: Core treats a line start as a sentence start, so wrapped lines kept apart would cut sentences.
    - A word hyphenated at a line end is rejoined ("exam-" + "ple"), unless the next line starts with a capital or a digit ("Wi-" + "Fi" stays).
    - A line that starts a list item keeps its own line: a bullet or dash, or a number of up to 3 digits with "." or ")", then a space.
    - A vertical gap larger than 1.2 × the median line height starts a new paragraph (a blank line).
  - Needs Screen Recording. Without it, the helper asks macOS to show its prompt, then exits with code 2.
- **Tests:** `swift test` covers reading order (lines, paragraphs, hyphens, list items) as a pure function over boxes, the JSON encoding, the rect parser, and real recognition of text drawn into an image. The system calls are checked by the verification checklist.

## The app's backbone (`src-tauri`, Rust)

- **App shape:**
  - The activation policy is Accessory: no Dock icon and no app menu.
  - A tray icon with the menu: Read selection (shortcut) · Pick from screen (shortcut) · Read clipboard · Open Voisynk window… · Settings… · `Engine: <state>` · Quit Voisynk.
- **Windows,** created hidden at start and shown on demand:
  - `panel`: no frame, always on top, not in the window switcher, about 420 px wide. Its height follows its content, up to 480 px; the text scrolls inside.
  - `reader`: a normal window.
  - `picker`: transparent and borderless, covering the screen under the mouse pointer.
  - `settings`: 520 × 600.
- **Every desktop:** the panel and the picker are visible on all workspaces, and float above full-screen apps. On macOS that's the window's collection behaviour (can join all Spaces, full-screen auxiliary, stationary, ignores the window cycle) and the status-window level (25), set through `objc2-app-kit`.
- **Plugins:** `global-shortcut`, `autostart`, `store`, `clipboard-manager` and `dialog`. The chosen file is read by the app's own `read_text_file` command.
- **Flows:**
  - **Read selection:** run `voisynk-mac selection`, then:
    - place the panel (the panel position setting)
    - show it
    - emit `read` with `{text, format: "text", source: app}` to the panel

    An empty text shows "Nothing selected" in the panel.
  - **Pick from screen:**
    - show `picker` on the screen under the pointer
    - the picker returns a rect, or nothing on Esc
    - hide it, then run `voisynk-mac capture-text --rect …`
    - place the panel next to the rect, and emit `read` with the source "Screen"

    An empty text shows "No text found".
  - **Read clipboard:** read the clipboard's text, place the panel next to the mouse pointer, and emit `read` with the source "Clipboard".
  - **Missing permission** (helper exit code 2): the panel shows which permission is missing and why. Its button opens the matching System Settings pane (`x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility` or `…?Privacy_ScreenCapture`).
- **Panel placement** (`placement.rs`, pure functions):
  - **Next to the text:** 8 points below the bounds, or 8 points above when the room below on that display is too small. With no bounds, 16 points right of and below the mouse pointer.
  - **Next to the pointer:** 16 points right of and below it.
  - **A corner:** 16 points in from that corner of the display's work area (not under the menu bar or the Dock).
  - The panel is always kept within the display, horizontally and vertically.
- **The engine** (`engine.rs`):
  - **Start:** at app start, in `<repo>/adapters/speech/kokoro`, run `uv run server.py --port 0 --device <setting> --allow-origin <the app's window origin> --exit-with <the app's process id> --keep-warm 3`.
    - The origin is `http://localhost:1420` while developing with the Vite dev server, and `tauri://localhost` for a built app.
    - `--exit-with`: if the app crashes or is killed, the engine (about 2 GB) doesn't stay behind.
    - `--keep-warm 3`: macOS pages an idle engine out of memory, and the next reading waited 1–16 s for it to come back.
    - `<repo>` comes from the `VOISYNK_REPO` environment variable, or else the repository the app was built from.
  - **Log:** the app opens `~/Library/Logs/Voisynk/engine.log` once, to append to. The engine's stdout and stderr go there, and so do notes from the windows (the `log_note` command). From stderr, the app reads `engine on http://127.0.0.1:<port>` (the URL) and `warm-up done` (ready).
  - **Status:** it emits `engine-status` with `{state: "starting" | "ready" | "stopped" | "failed", url?, error?}`. The windows read the current status on load.
  - **Changing the device** restarts the engine.
  - **An unexpected exit** restarts it once. A second exit leaves the state as `failed`, with its last 12 log lines.
  - **Quitting the app** sends SIGTERM and waits up to 5 s, then kills.
  - **`uv` not found** gives `failed`, with "Install uv to run the speech engine: https://docs.astral.sh/uv/".
- **Settings** (`settings.rs`, through `tauri-plugin-store`):
  - `voice` (default `af_heart`) and `speed` (default 1)
  - `shortcuts.readSelection` (default `Alt+Space`) and `shortcuts.pickFromScreen` (default `Alt+Shift+Space`)
  - `device` (default `auto`) and `launchAtLogin` (default false)
  - `autoplay` (default true)
  - `panelPosition`: `text` (default), `pointer`, `top-left`, `top-right`, `bottom-left` or `bottom-right`

  A missing or unreadable value takes its default. A changed shortcut is unregistered and re-registered at once. A shortcut that can't be registered keeps the old one, with an error in Settings. Every change is emitted as `settings-changed`.
- **One reading at a time:** a window that starts reading emits `reading-started`, and the other windows pause their Reader.

## The UI (`src`, React + TypeScript)

- **`ReadingView`:** given a Reader and a speech document, it shows:
  - the source text as one plain text node, keeping its lines (`white-space: pre-wrap`), with CSS Custom Highlights (yellow word over a faint grey sentence, the word at a higher priority)
  - caret click-to-seek, as in the experiment page. While the clicked text's audio is on its way, the clicked word shows as the current word.
  - auto-scroll to keep the current word in view
  - controls: previous sentence · play/pause · next sentence · stop · speed · voice. Play is round, so a ring can turn around it.
  - **waiting:** while the engine starts with text to read, the first words are made, or the reading is buffering, a ring turns around play. After 3 s of one wait, a soft status line says "Getting the voice ready…" (the engine is starting) or "Almost ready…".
  - **a status line for problems:** the engine stopped or failed (with "Restart engine"), a problem with the text ("Nothing to read."), or the Reader's error.
- **`useReading`:** one window's reading.
  - It reuses Core as the page does: `createSpeechDocument`, then `reader.load`, or `reader.replace` for a voice change. Voice and speed changes are saved to the settings.
  - **Autoplay:** when the setting is on, it plays once the load lands, unless something newer took over or the user already pressed play.
  - **Text opened while the engine starts** shows at once, and is read as soon as the engine is ready.
  - **The log:** each new reading adds a header to the engine log, and a voice change adds a note (below).
- **Engine client:** `@voisynk/browser`'s `createHttpEngine(base)` now also accepts an absolute base (`http://127.0.0.1:<port>/api`). It resolves the engine's root-relative audio URLs against it. The experiment keeps `"/api"` through its proxy.
- **Panel:** `ReadingView`, with "From <app>" and ✕ (Esc too). New `read` events replace the reading.
- **Reader window:** a paste box with Text/Markdown, Read, and "Open file…" (`.txt` or `.md`, through the dialog plugin), above `ReadingView`.
- **Picker:** a full-screen transparent page with a crosshair cursor. Dragging draws the box, releasing the mouse returns the rect, and Esc cancels.
- **Settings:**
  - shortcut fields that record the next key combination pressed
  - an Autoplay switch and a Panel position select
  - an Engine device select
  - a Launch at login switch
  - the two permissions, with their state and an "Open Settings" button each

## The engine log

`~/Library/Logs/Voisynk/engine.log` is for people: it should be easy to see what was read, and where each reading starts.

```text
── 11:05:02 · New reading from Safari · Heart (US, female) · 1,240 characters ──
   "The three steps of perception are sensation, organisation and interpre…"
11:05:02  made 99 characters in 0.5s · "The three steps of perception are sensat…"
11:05:04  made 215 characters in 1.2s · "Organisation is how the brain arranges…"
11:05:10  from the cache · 372 characters · "Interpretation gives the patterns…"
11:08:57  kept the voice ready (0.4s)
── 11:09:30 · Same text, now in the voice Bella (UK, female) ──
```

- **The app's lines** (`logbook.ts`, unit-tested):
  - A new reading: a blank line, then the time, where it came from, the voice, the length, and its first 70 characters on one line.
  - The sources read as: "from Safari" (an app), "from the clipboard", "from the screen", "from the Voisynk window" or "from the file notes.md".
  - A voice change: the time and the new voice.
- **The engine's lines:** `HH:MM:SS  message`. Warnings and errors say so (`11:05:02  WARNING  …`).
  - One line per piece: "made N characters in Ts" or "from the cache", with its first 40 characters on one line.
  - The keep-warm: "kept the voice ready (Ts)".
  - Kokoro's speed figures ("synthesized 8.1s of audio in 0.6s…") are at debug level.

## Speech engine changes (`adapters/speech/kokoro`)

- **`--allow-origin ORIGIN`** (repeatable):
  - When a request's `Origin` header is an allowed origin, the response carries `Access-Control-Allow-Origin: <origin>` and `Vary: Origin`.
  - An `OPTIONS` preflight from an allowed origin gets `204`, with `Access-Control-Allow-Methods: GET, POST`, `Access-Control-Allow-Headers: Content-Type` and `Access-Control-Max-Age: 600`.
  - Any request with an `Origin` that isn't allowed gets `403`. Requests without `Origin` (curl, the Vite proxy) are unaffected.
- **Host check:** a request whose `Host` header isn't `127.0.0.1:<port>` or `localhost:<port>` gets `403`. That blocks DNS rebinding (TECHNICAL_DECISION §20). The experiment's Vite proxy sends the target's host (`changeOrigin: true`).
- **`--exit-with PID`:** the engine checks every second whether that process still exists, and stops itself (SIGTERM to itself) once it's gone.
- **`--keep-warm MINUTES`:** after each MINUTES without a request, the engine speaks "Ready." into a temporary file and throws it away, under the synthesis lock. It isn't activity: `--idle-exit`, if set, still happens.
  - **Measured:** the first request after 12 and 20 idle minutes took 3.6 s and 1.3 s without it, and 0.8 s and 0.6 s with it (warm: about 0.45 s). Each keep-warm takes about 0.3–0.5 s.
- **GPU memory:** after each synthesis on the Apple GPU, the engine empties PyTorch's MPS cache (`torch.mps.empty_cache()`), even when synthesis failed.
  - **Why:** PyTorch kept every request's GPU buffers for reuse, but each text has its own length, so they were almost never reused. The engine grew about 45 MB a request and reached 14 GB in a day, and macOS swapped it out.
  - **Measured:** it now stays at about 2 GB over 200 requests of varying length, and it's no slower.
- **Audio without word timings:** when Kokoro gives audio but no word timestamps for a text, the engine logs a warning and returns the audio with `"words": []`. The text then plays without highlighting, instead of failing the whole reading.
- **The log:** as above.
- **Tests** cover:
  - an allowed origin, both a POST and the preflight
  - a disallowed origin
  - no origin
  - a bad Host header
  - `--exit-with`: noticing a process that ended, and telling a live process from a gone one
  - the keep-warm: it repeats after each quiet spell, leaves the engine alone while requests keep coming, and doesn't hold off idle exit; it speaks one short word
  - the GPU cache emptied after each synthesis, also a failed one, and only on the Apple GPU
  - the log lines: the request lines with their quotes, the quote itself, and the line format

## Core and shared code

- **`core/src/index.ts`** stops exporting the old whole-text timeline facade: `buildTimeline`, `Timeline`, `wordAt`, `wordAtSpokenOffset`, the top-level `nextSentence` and `previousSentence`, and `RESTART_THRESHOLD`. `buildTimeline` stays internal as the test reference. `TimelineWord` stays exported.
- **`DocumentOptions`** is renamed `SpeechDocumentOptions`, and exported.
- **The dead `sentenceStarts`** is deleted, and its tests use `sentenceStartsAt(sentenceBoundaries(text), words)`.
- **Bullets aren't spoken.** Kokoro dropped word timings when it was given "•", "◦" or "*" to say, so whole pieces played without highlighting. In the speakable text:
  - a bullet or dash at a line start, followed by a blank, is silent: `•◦▪‣●○■□▸►–*-`
  - a round or arrow bullet between blanks inside a line (`•◦‣●○▸►`, as copied web text often has) becomes a pause ("."), so the items don't run together
- **Built-in property names read as words.** Core's tables of pronunciations and symbol and operator names are plain objects, which also inherit JavaScript's built-in properties. "constructor" was read as "function Object() { [native code] }". Every lookup now goes through `lookup(table, key)`, which counts only the table's own entries (`Object.hasOwn`). A test runs every built-in property name through Core.
- **`interfaces/browser/`** becomes the `@voisynk/browser` workspace with `htmlAudio.ts`, `httpEngine.ts` and `voices.ts` (voice labels, used by both voice selects). The experiment imports from it, and its test script passes with no tests of its own (`vitest run --passWithNoTests`).

## Error handling

| Situation | What the user sees |
| --- | --- |
| Engine still warming up | The text, and the ring on play. After 3 s, "Getting the voice ready…". Reading starts when it's ready. |
| A wait over 3 s | "Almost ready…", in soft grey |
| Engine stopped or failed twice | The panel shows the error and the last log lines, with "Restart engine". |
| `uv` missing | "Install uv to run the speech engine: https://docs.astral.sh/uv/" |
| Missing Accessibility or Screen Recording | The panel explains which and why, with "Open Settings" |
| Nothing selected, or no text in the box | "Nothing selected" or "No text found", in the panel for 2 s |
| A shortcut already taken | Settings shows the error and keeps the previous shortcut |
| The helper fails (exit 1) | Its error message in the panel |
| Audio without word timings | It plays without highlighting; the engine log has a warning |

## Testing

- **`swift test`:** reading order (lines, paragraphs, hyphens, list items), the JSON output, the rect parser, and real recognition of drawn text.
- **`cargo test`:**
  - panel placement (below, above, clamped to the display, next to the pointer, each corner of the work area)
  - parsing the engine's log lines (the URL and readiness), and its status as JSON
  - parsing the helper's JSON: a selection with and without bounds, a missing permission against other failures
  - settings defaults, and stored settings with missing values or garbage
- **Engine Python tests:** as listed above, on top of the existing ones.
- **Frontend `vitest`:** the click helpers (`wordAround`, `clickedOffset`), the picker's drag box, shortcut recording (`accelerator`, `shortcutLabel`) and the log lines (`logbook`).
- **Core:** bullets in the speakable text, and every built-in property name.
- **The existing suites stay green** after the Core tidy-up and the move to `@voisynk/browser`: Core, the experiment, the engine's tests, and every workspace's typecheck.
- **The UI** is checked by using it (below).

## Verification (before calling it done)

- **Read selection:** in Safari, Chrome, TextEdit, VS Code, Notes and Terminal. The clipboard must come back exactly as it was. Paragraphs and list items must keep their lines (no "perception dot The"). The panel must sit where the panel position setting says.
- **Pick from screen:** on a web page, an image and a scanned PDF. Wrapped lines read as one sentence; list items stay separate.
- **Read clipboard,** and the reader window with pasted text and an opened `.md` file.
- **Every desktop:** the panel and the picker show on the current Space, and above a full-screen app.
- **First run:** the permission prompts, and the "Open Settings" buttons.
- **Settings:** change both shortcuts (they work at once), turn autoplay off and on, and try every panel position.
- **Device:** switching it restarts the engine on the new device (see the log).
- **Launch at login:** works.
- **Quit:** leaves no `server.py` process running, also when the app is killed.
- **Staying fast:** after 15 idle minutes, a new reading starts in under 1 s on the Apple GPU (see the log). The engine stays near 2 GB after a long session (Activity Monitor).
- **The log:** each reading has its header, and its pieces show their first words.
- **Reading:** in the panel and the window, everything the experiment page does still works (highlighting, click-to-seek, skips, voice switch, speed, stop), and only one reading plays at a time. A text with bullets, and one with "constructor", read correctly.

## Before starting (one-time)

- **Rust:** install the toolchain with `rustup`. It needs the internet.
- **Packages:** the first install of the Tauri npm packages and Rust crates needs the internet.
- **Xcode:** already installed. It provides Swift and the macOS frameworks.
- **Permissions while developing:** macOS gives Accessibility and Screen Recording to the app Voisynk is launched from, such as Terminal or VS Code. The packaged app gets its own in sub-project B.

## Out of scope

- Highlighting in place on the original text, always or where possible.
- A glow on the text while waiting (tried in the prototype, dropped; see Decisions).
- Windows and Linux.
- Packaging: an installer, code signing, and running without a Python setup or the repository (B).
- Cache limits, compressed audio and "Clear cache" (C).
- The reading-quality fixes from listening (D): FINDINGS §7g, and the open items in §7h.
- An engine idle-exit setting.
- PDF or EPUB import, a reading history or library, and mobile.
