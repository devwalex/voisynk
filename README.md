# Voisynk

A free, offline reading tool: it reads text aloud and highlights each word as it is spoken.
See [PROJECT_DEFINITION.md](PROJECT_DEFINITION.md), [ARCHICTECTURE.md](ARCHICTECTURE.md) and [TECHNICAL_DECISION.md](TECHNICAL_DECISION.md).

## Layout

| Folder | What it is |
| --- | --- |
| `core/` | `@voisynk/core`: speakable text, sentences and word timing with a `Timeline` API, and a `Reader` for playback state that drives audio through an `AudioPort`. TypeScript, no DOM or Node. |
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

The page needs generated audio in `experiments/day3-timing/out/` (gitignored). Create it with `experiments/day3-timing/generate-all.sh`.
