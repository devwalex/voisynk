# Desktop App (macOS)

> Status: Approved design
> Date: 2026-10-18
> Core sub-project 4a, the app shell. Builds on the speech engine (`2026-10-15-speech-engine-design.md`) and fast first audio (`2026-10-17-fast-first-audio-design.md`).
> The desktop app is split into separate projects: **A. app shell** (this spec), **B. packaging** (installer, signing, no Python install: a frozen sidecar or ONNX spike), **C. storage and cache** (size cap per platform, compressed audio, "Clear cache"), and **D. reading quality** (the FINDINGS §7g listening findings).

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
| Where the highlight appears | **In a small Voisynk panel** that shows the picked text. Highlighting in place on the original text, always or where possible, is for later. |
| Platforms | **macOS first.** Windows and Linux are later projects: a sibling helper each, with no change to Core or the UI. |
| App shape | **A menu-bar app** with no Dock icon, plus a reader window on demand. |
| Engine life cycle | **Start it with the app and keep it running** (about 1 GB of memory). An idle exit is a possible later setting. |
| Panel position | **Next to the picked text** (below it, or above if there's no room). Next to the mouse pointer when the app reports no position. |
| Settings | Changeable shortcuts, launch at login, and engine device (Auto / CPU / Apple GPU). Voice and speed are always remembered. |
| Where the macOS-specific code lives | **A small Swift helper** (`voisynk-mac`) that the app runs. Rust is used for the app's backbone, mostly through official Tauri plugins. Python stays speech only. |

## Layout

```text
apps/desktop/                     # NEW: the Tauri v2 app (npm workspace @voisynk/desktop)
├── src-tauri/                    # Rust: menu bar, windows, shortcuts, settings, engine and helper processes
│   ├── src/engine.rs             # start/stop the speech engine, read its port and readiness, restart once
│   ├── src/helper.rs             # run voisynk-mac and parse its JSON
│   ├── src/placement.rs          # where the panel goes (pure, unit-tested)
│   └── src/settings.rs           # defaults and the settings file (tauri-plugin-store)
└── src/                          # React + TypeScript
    ├── reading/ReadingView.tsx   # the shared reading view: text, highlights, controls, status
    ├── panel/  reader/  picker/  settings/   # one entry per window
interfaces/browser/               # NEW workspace @voisynk/browser: htmlAudio.ts and httpEngine.ts, moved from the experiment
adapters/macos/                   # NEW Swift package: the voisynk-mac helper (+ swift test)
adapters/speech/kokoro/           # + --allow-origin, CORS preflight, Host check (+ tests)
core/                             # public API tidied (below); no behaviour change
experiments/day3-timing/web/      # imports the browser adapters from @voisynk/browser
```

## The Swift helper (`adapters/macos`)

`voisynk-mac` is a command-line tool. It writes one JSON object to stdout and exits.
- **Exit codes:** 0 on success. 2 when a permission is missing, as `{"error": "...", "code": "accessibility" | "screen-recording"}`. 1 for other failures, as `{"error": "..."}`.
- **Coordinates:** global screen points with the origin at the top-left of the main display, the same as Accessibility and Tauri's logical positions.
- **Minimum macOS:** 14, for `SCScreenshotManager`.

| Command | Output |
| --- | --- |
| `selection` | `{"text": "...", "bounds": {x, y, width, height} or null, "app": "Safari", "method": "accessibility" or "copy"}`. `text` is "" when nothing is selected. |
| `capture-text --rect x,y,width,height` | `{"text": "...", "lines": n}`: the recognised text of that screen area. |
| `permissions` | `{"accessibility": true/false, "screenRecording": true/false}` |

- **`selection`:**
  - Asks the frontmost app's focused element for `AXSelectedText`, and for the bounds of `AXSelectedTextRange` through `AXBoundsForRange`.
  - **The copy fallback:** if Accessibility returns no text, the helper:
    - saves every pasteboard item, with all its types
    - posts ⌘C as a key event
    - waits up to 500 ms for the pasteboard's change count to move
    - reads the string
    - restores the saved items exactly

    Bounds are null then. Both paths need Accessibility.
- **`capture-text`:**
  - Captures the rect with ScreenCaptureKit (`SCScreenshotManager`).
  - Runs Vision's `VNRecognizeTextRequest` (accurate, with language correction).
  - Orders the observations top to bottom, then left to right, and groups them into lines. A vertical gap larger than 1.2 × the median line height starts a new paragraph (a blank line).
  - Needs Screen Recording.
- **Tests:** `swift test` covers line ordering and paragraph grouping, as a pure function over boxes, and the JSON encoding. The real calls are checked by the verification checklist.

## The app's backbone (`src-tauri`, Rust)

- **App shape:**
  - The activation policy is Accessory: no Dock icon and no app menu.
  - A tray icon with the menu: Read selection (shortcut) · Pick from screen (shortcut) · Read clipboard · Open Voisynk window… · Settings… · `Engine: <state>` · Quit Voisynk.
- **Windows,** created hidden at start and shown on demand:
  - `panel`: no frame, always on top, not in the window switcher, about 420 px wide.
  - `reader`: a normal window.
  - `picker`: transparent and borderless, covering the screen under the mouse pointer.
  - `settings`.
- **Plugins:** `global-shortcut`, `autostart`, `store`, `clipboard-manager` and `dialog`, plus `fs` to read the chosen file.
- **Flows:**
  - **Read selection:** run `voisynk-mac selection`, then:
    - place the panel next to the selection
    - show it
    - emit `read` with `{text, format: "text", source: app}` to the panel

    An empty text shows "Nothing selected" in the panel.
  - **Pick from screen:**
    - show `picker` on the screen under the pointer
    - the picker returns a rect, or nothing on Esc
    - hide it, then run `voisynk-mac capture-text --rect …`
    - place the panel next to the rect, and emit `read`

    An empty text shows "No text found".
  - **Read clipboard:** read the clipboard's text, place the panel next to the mouse pointer, and emit `read`.
  - **Missing permission** (helper exit code 2): the panel shows which permission is missing and why. Its button opens the matching System Settings pane (`x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility` or `…?Privacy_ScreenCapture`).
- **Panel placement** (`placement.rs`, a pure function):
  - It places the panel 8 points below the bounds, or 8 points above when the room below on that display is too small.
  - It keeps the panel within the display horizontally and vertically.
  - With no bounds, it uses 16 points right of and below the mouse pointer, kept on screen the same way.
- **The engine** (`engine.rs`):
  - **Start:** at app start, in `<repo>/adapters/speech/kokoro`, run `uv run server.py --port 0 --device <setting> --allow-origin <the app's window origin>` (`http://localhost:1420` while developing with the Vite dev server, `tauri://localhost` for a built app). `<repo>` comes from the `VOISYNK_REPO` environment variable, or else the repository the app was built from.
  - **Output:** stdout and stderr are appended to `~/Library/Logs/Voisynk/engine.log`. From stderr, the app reads `engine on http://127.0.0.1:<port>` (the URL) and `warm-up done` (ready).
  - **Status:** it emits `engine-status` with `{state: "starting" | "ready" | "stopped" | "failed", url?, error?}`. The windows read the current status on load.
  - **Changing the device** restarts the engine.
  - **An unexpected exit** restarts it once. A second exit leaves the state as `failed`, with its last log lines.
  - **Quitting the app** sends SIGTERM and waits up to 5 s, then kills.
  - **`uv` not found** gives `failed`, with "Install uv: https://docs.astral.sh/uv/".
- **Settings** (`settings.rs`, through `tauri-plugin-store`):
  - `voice` (default `af_heart`) and `speed` (default 1)
  - `shortcuts.readSelection` (default `Alt+Space`) and `shortcuts.pickFromScreen` (default `Alt+Shift+Space`)
  - `device` (default `auto`) and `launchAtLogin` (default false)

  A changed shortcut is unregistered and re-registered at once. A shortcut that can't be registered keeps the old one, with an error in Settings.
- **One reading at a time:** a window that starts reading emits `reading-started`, and the other windows pause their Reader.

## The UI (`src`, React + TypeScript)

- **`ReadingView`:** given a Reader and a speech document, it shows:
  - the source text as one plain text node, with CSS Custom Highlights (yellow word over a faint grey sentence, the word at a higher priority)
  - caret click-to-seek, as in the experiment page
  - auto-scroll to keep the current word in view
  - controls: previous sentence · play/pause · next sentence · stop · speed · voice
  - a status line: "Starting the speech engine…" while the engine status isn't `ready`, then "Generating speech…", "Buffering…" or the error

  It reuses Core as the page does: `createSpeechDocument`, then `reader.load`, or `reader.replace` for a voice change. Voice and speed changes are saved to the settings.
- **Engine client:** `@voisynk/browser`'s `createHttpEngine(base)` now also accepts an absolute base (`http://127.0.0.1:<port>/api`). It resolves the engine's root-relative audio URLs against it. The experiment keeps `"/api"` through its proxy.
- **Panel:** `ReadingView`, with "From <app>" and ✕ (Esc too). New `read` events replace the reading.
- **Reader window:** a paste box with Text/Markdown, Read, and "Open file…" (`.txt` or `.md`, through the dialog plugin), above `ReadingView`.
- **Picker:** a full-screen transparent page with a crosshair cursor. Dragging draws the box, releasing the mouse returns the rect, and Esc cancels.
- **Settings:**
  - shortcut fields that record the next key combination pressed
  - an Engine device select
  - a Launch at login switch
  - the two permissions, with their state and an "Open Settings" button each

## Speech engine changes (`adapters/speech/kokoro`)

- **`--allow-origin ORIGIN`** (repeatable):
  - When a request's `Origin` header is an allowed origin, the response carries `Access-Control-Allow-Origin: <origin>` and `Vary: Origin`.
  - An `OPTIONS` preflight from an allowed origin gets `204`, with `Access-Control-Allow-Methods: GET, POST`, `Access-Control-Allow-Headers: Content-Type` and `Access-Control-Max-Age: 600`.
  - Any request with an `Origin` that isn't allowed gets `403`. Requests without `Origin` (curl, the Vite proxy) are unaffected.
- **Host check:** a request whose `Host` header isn't `127.0.0.1:<port>` or `localhost:<port>` gets `403`. That blocks DNS rebinding (TECHNICAL_DECISION §20).
- **Tests** cover:
  - an allowed origin, both a POST and the preflight
  - a disallowed origin
  - no origin
  - a bad Host header

## Core and shared code

- **`core/src/index.ts`** stops exporting the old whole-text timeline facade: `buildTimeline`, `Timeline`, `wordAt`, `wordAtSpokenOffset`, the top-level `nextSentence` and `previousSentence`, and `RESTART_THRESHOLD`. `buildTimeline` stays internal as the test reference. `TimelineWord` stays exported.
- **`DocumentOptions`** is renamed `SpeechDocumentOptions`.
- **The dead `sentenceStarts`** is deleted, and its tests use `sentenceStartsAt(sentenceBoundaries(text), words)`.
- **`interfaces/browser/`** becomes the `@voisynk/browser` workspace with `htmlAudio.ts`, `httpEngine.ts` and `voices.ts` (voice labels, used by both voice selects). The experiment imports from it.

## Error handling

| Situation | What the user sees |
| --- | --- |
| Engine still warming up | "Starting the speech engine…" in the panel or window. Reading starts when it's ready. |
| Engine failed twice | The panel shows the error and the last log lines, with "Restart engine". |
| `uv` missing | "Install uv: https://docs.astral.sh/uv/" |
| Missing Accessibility or Screen Recording | The panel explains which and why, with "Open Settings" |
| Nothing selected, or no text in the box | "Nothing selected" or "No text found", in the panel for 2 s |
| A shortcut already taken | Settings shows the error and keeps the previous shortcut |
| The helper fails (exit 1) | Its error message in the panel |

## Testing

- **`swift test`:** OCR line ordering and paragraph grouping, and the JSON output.
- **`cargo test`:**
  - panel placement (below, above, clamped to the display, next to the pointer)
  - parsing the engine's log lines (the URL and readiness)
  - settings defaults
- **Engine Python tests:** CORS, the preflight, the Host check and `--allow-origin`.
- **The existing suites stay green** after the Core tidy-up and the move to `@voisynk/browser`: Core, the experiment, the engine's 32 tests, and every workspace's typecheck.
- **The UI** is checked by using it (below).

## Verification (before calling it done)

- **Read selection:** in Safari, Chrome, TextEdit, VS Code and Terminal, including an app where only the copy fallback works. The clipboard must come back exactly as it was. The panel must sit next to the selection, or next to the mouse pointer.
- **Pick from screen:** on a web page, an image and a scanned PDF.
- **Read clipboard,** and the reader window with pasted text and an opened `.md` file.
- **First run:** the permission prompts, and the "Open Settings" buttons.
- **Shortcuts:** change both, and they work at once.
- **Device:** switching it restarts the engine on the new device (see the log).
- **Launch at login:** works.
- **Quit:** leaves no `server.py` process running.
- **Reading:** in the panel and the window, everything the experiment page does still works (highlighting, click-to-seek, skips, voice switch, speed, stop), and only one reading plays at a time.

## Before starting (one-time)

- **Rust:** install the toolchain with `rustup`. It needs the internet.
- **Packages:** the first install of the Tauri npm packages and Rust crates needs the internet.
- **Xcode:** already installed. It provides Swift and the macOS frameworks.
- **Permissions while developing:** macOS gives Accessibility and Screen Recording to the app Voisynk is launched from, such as Terminal or VS Code. The packaged app gets its own in sub-project B.

## Out of scope

- Highlighting in place on the original text, always or where possible.
- Windows and Linux.
- Packaging: an installer, code signing, and running without a Python setup or the repository (B).
- Cache limits, compressed audio and "Clear cache" (C).
- The reading-quality fixes from listening (D), apart from the "Starting the speech engine…" status.
- An engine idle exit or keep-warm setting.
- PDF or EPUB import, a reading history or library, and mobile.
