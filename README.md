# Voisynk

A free, offline reading tool: it reads text aloud and highlights each word as it is spoken.
See [PROJECT_DEFINITION.md](PROJECT_DEFINITION.md), [ARCHICTECTURE.md](ARCHICTECTURE.md) and [TECHNICAL_DECISION.md](TECHNICAL_DECISION.md).

## Layout

| Folder | What it is |
| --- | --- |
| `core/` | `@voisynk/core`: speakable text, sentences and word timing; speech documents made piece by piece through a `SpeechEngine`; and a `Reader` that plays them, driving audio through an `AudioPort`. TypeScript, no DOM or Node. |
| `adapters/speech/kokoro/` | The Kokoro speech engine: a local Python HTTP server behind Core's `SpeechEngine`. |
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
uv run server.py --help                      # --device (GPU when there is one), --no-warm-up, --log-level, --idle-exit
uv run python -m unittest                    # the engine's tests (no model needed)
```

`experiments/day3-timing/generate-all.sh` still generates audio ahead of time into `experiments/day3-timing/out/` (gitignored); the page no longer needs it.
