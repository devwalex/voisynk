# Voisynk

A free, offline reading tool: it reads text aloud and highlights each word as it is spoken.
See [PROJECT_DEFINITION.md](PROJECT_DEFINITION.md), [ARCHICTECTURE.md](ARCHICTECTURE.md) and [TECHNICAL_DECISION.md](TECHNICAL_DECISION.md).

## Layout

| Folder | What it is |
| --- | --- |
| `core/` | `@voisynk/core`: speakable text, sentences and word timing; speech documents made piece by piece through a `SpeechEngine`; and a `Reader` that plays them, driving audio through an `AudioPort`. TypeScript, no DOM or Node. |
| `interfaces/browser/` | `@voisynk/browser`: Core's adapters for a web view: audio through an `<audio>` element, the speech engine over HTTP, and voice labels. |
| `apps/desktop/` | The desktop app (Tauri + React): a macOS menu-bar app that reads selected text, a part of the screen, the clipboard or a file, with the moving word highlighted in a small panel. |
| `adapters/speech/kokoro/` | The Kokoro speech engine: a local Python HTTP server behind Core's `SpeechEngine`. |
| `adapters/macos/` | `voisynk-mac`, the desktop app's macOS helper (Swift): the selected text, the text in part of the screen (on-device OCR), and permissions. |
| `experiments/day3-timing/` | The Day 3 experiment: Kokoro speech generation (`speech/`) and a test page (`web/`) that uses Core. See its [FINDINGS.md](experiments/day3-timing/FINDINGS.md). |
| `docs/superpowers/` | Design specs and implementation plans. |

## Commands

Run these from the repo root, which is an npm workspace with one lockfile.

```bash
npm install                                  # installs every workspace (Node 24)
npm test                                     # tests for every workspace
npm run typecheck                            # typecheck for every workspace
npm test -w core                             # Core's tests only
npm run dev -w experiments/day3-timing/web   # the experiment page
```

The page reads text through the local speech engine. Start it in a second terminal (it needs [uv](https://docs.astral.sh/uv/); the first run downloads about 1 GB of Python packages and the Kokoro model):

```bash
cd adapters/speech/kokoro
uv run server.py                             # http://127.0.0.1:8787, cached in ~/Library/Caches/voisynk/speech
uv run server.py --help                      # --device (GPU when there is one), --no-warm-up, --log-level, --idle-exit,
                                             # and for the desktop app: --allow-origin, --exit-with, --keep-warm
uv run python -m unittest                    # the engine's tests (no model needed)
```

### The desktop app (macOS 15.2 or later)

It needs [Rust](https://rustup.rs), [uv](https://docs.astral.sh/uv/) and Xcode's Swift. The app starts the speech engine itself. Its first start needs the internet to download the engine's packages; later starts don't.

```bash
(cd adapters/macos && swift build -c release)   # the macOS helper; swift test runs its tests
# The app prefers the release build when there is one, so rebuild with -c release after changing the helper.
cd apps/desktop
npx tauri dev                                    # the menu-bar app: ⌥Space reads the selection, ⌥⇧Space picks from the screen
(cd src-tauri && cargo test)                     # the app's Rust tests
```

Launch at login only works with a built app (`npx tauri build`, then run `src-tauri/target/release/voisynk-desktop`); turn it off before going back to `tauri dev`, as a dev build's login item opens blank windows.

macOS asks for Accessibility (to read the selection) and Screen Recording (to read the screen). While developing, it gives them to the app Voisynk was started from, such as Terminal or VS Code. The engine's log, with a header for each reading, is in `~/Library/Logs/Voisynk/engine.log`.

`experiments/day3-timing/generate-all.sh` still generates audio ahead of time into `experiments/day3-timing/out/` (gitignored); the page no longer needs it.
