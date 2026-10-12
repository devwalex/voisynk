# Voice Switching

> Status: Approved design
> Date: 2026-10-12
> Experiment feature (Day 3 page). Builds on the speech pipeline (`speech/generate.py`), the speakable step, and seeking.

## Goal

Compare Kokoro voices by ear: pick a voice on the page, and switch voices mid-sentence without losing your place.

## Decisions

| Decision | Choice |
| --- | --- |
| When audio is made | **Ahead of time, per voice.** No server; switching is instant. A local on-demand speech server is a separate, later design. |
| Which voices | A curated default list (`speech/voices.txt`, 6 voices: US and UK, female and male). Any other voice can be added by hand, and the page shows whatever has been generated. |
| Switching mid-sentence | Continue from the **same word** (found by its position in the speakable text, which is identical for every voice), keeping play or pause. |
| Discovering voices | A manifest, `out/voices.json`, maintained by `generate.py` |
| Pipeline | **Every** sample goes through the speakable step (an identity map for plain prose), then `generate.py` synthesizes many files × many voices in **one process**, so Kokoro loads once. |

## Generation

### `speech/voices.txt`

```text
# Default voices for generate-all.sh: one Kokoro voice per line; "#" starts a comment.
af_heart    # US, female (previous default)
af_bella    # US, female
af_nicole   # US, female, softer
am_michael  # US, male
bf_emma     # UK, female
bm_george   # UK, male
```

### `speech/generate.py`

```bash
uv run generate.py [--voice V ...] [--voices-file PATH] FILE [FILE ...]
```

- **Voices** = the `--voice` values plus the lines of `--voices-file` (comments and blank lines stripped), deduplicated in order. If both are empty, the voice is `af_heart`.
- **Language** comes from the voice's first letter: `a` → American English, `b` → British English. One `KPipeline(lang_code=…)` is created per language, lazily, and reused. Any other first letter exits non-zero with `only English voices (a*, b*) are supported: <voice>`.
- For each file and each voice, synthesis works as today (chunk offsets, the timestamp filtering, and the "NO word timestamps" failure). It writes:
  - `out/<name>.<voice>.wav`
  - `out/<name>.<voice>.json`: `{ text, audio: "<name>.<voice>.wav", sampleRate, voice, words }`
- **Manifest:** after each file and voice is written, `out/voices.json` is read (or started as `{}`), `<voice>` is added to `<name>`'s sorted list, and the file is written back. Later runs accumulate.
  - The write goes to `voices.json.tmp`, which is then renamed, so an interrupted run never leaves a half-written manifest.
  - A damaged manifest exits with "…voices.json is damaged; delete it and re-run generate-all.sh".
- **Up-front checks:** every voice's language prefix is checked before any synthesis, so a typo in `voices.txt` fails immediately. A missing `--voices-file` exits with "voices file not found".
- **Errors:**
  - A voice Kokoro can't load exits non-zero, naming the voice.
  - A missing input file exits as today.
  - Files already written stay valid, and the manifest only lists completed outputs.
- It prints one summary line per file and voice (`<name> / <voice>: N words, Ts audio → …`). The old per-word table is dropped, because 48 tables would be noise.
- Voices are downloaded from Hugging Face on first use. An unknown voice exits with Kokoro's "Entry Not Found" error, naming the voice, and the manifest is left untouched.
- `out/<name>.wav` and `out/<name>.json` (no voice) are no longer written. Existing ones are ignored.

### `experiments/day3-timing/generate-all.sh`

```bash
#!/usr/bin/env bash
# Build speakable text for every input, then synthesize every default voice for every sample.
set -euo pipefail
cd "$(dirname "$0")/web"
for f in ../inputs/*.txt ../inputs/*.md; do npm run --silent speakable -- "$f"; done
cd ../speech
uv run generate.py --voices-file voices.txt ../out/speakable/*.txt
```

Estimated cost: 7 samples × 6 voices, about 15–25 minutes once, and about 150 MB in `out/` (gitignored).

## Page

### `src/voices.ts` (pure)

```ts
/** "bm_george" → "George (UK, male)"; unknown patterns fall back to the id. */
export function voiceLabel(id: string): string;

/** Index of the first word at or after speakable offset `offset` (unmapped words skipped), or -1. */
export function wordAtSpoken(words: readonly MappedWord[], offset: number): number;
```

`voiceLabel` parses `^([ab])([fm])_(\w+)$`:
- the region is `a` → US, `b` → UK
- the gender is `f` → female, `m` → male
- the name is capitalized

### `index.html` and `main.ts`

- **The voice dropdown:** `<select id="voice" aria-label="Voice">` goes right after the sample dropdown.
- **Startup:** fetch `/voices.json`. If it is missing, isn't JSON, or isn't an object of string arrays, show "No voices found. Run experiments/day3-timing/generate-all.sh first." and stop.
- **Choosing a voice for a sample:**
  - Each sample load fills the voice dropdown with `manifest[sample]`, labelled with `voiceLabel`.
  - The current voice is kept if it is available. Otherwise `af_heart` (the previous default) is used if available, else the first voice.
  - A sample with no voices shows "No audio for <sample>. Run generate-all.sh."
- **`load(sample, voice)`:**
  - fetches `/<sample>.<voice>.json` and `/<sample>.speakable.json`; the audio is `/<sample>.<voice>.wav`
  - keeps the existing checks: the stale-load guard and the trimmed-text comparison
  - keeps `spokenWords` (speakable-positioned) in page state for voice switching
- **Voice change:**
  1. Remember `offset = spokenWords[current word].charStart`, using the word at `audio.currentTime` (or nothing if before the first word), and remember whether audio was playing.
  2. Reload the same sample with the new voice.
  3. Find `i = wordAtSpoken(spokenWords, offset)`. If `i >= 0`, call `seekTo(i)`.
  4. Play if it was playing (only when the word was found).
  5. The resume point is kept as `pendingResume` until that load uses it, so a second switch during loading still keeps the place.
  6. A `play()` aborted by a quick reload (`AbortError`) isn't shown as an error.
- **Sample change:** loads from the start, as today.
- **Keys:** the voice dropdown is a `select`, so keyboard shortcuts are ignored while it's focused, the same as the other dropdowns.

## Testing

**Vitest (`src/voices.test.ts`):**
- `voiceLabel`:
  - `af_heart` → "Heart (US, female)"
  - `bm_george` → "George (UK, male)"
  - `am_michael` → "Michael (US, male)"
  - `zf_xiaobei` → `zf_xiaobei` (unknown pattern)
- `wordAtSpoken`:
  - an exact `charStart` match
  - an offset between words → the next word
  - past the end → `-1`
  - unmapped words are skipped
  - an empty list → `-1`

**End to end, after `generate-all.sh`:** a check script loops over every `manifest[sample]` voice. For each, the speakable text (trimmed) must equal `<sample>.<voice>.json` `text`, and `mapWords` + `toSourceWords` must give 0 unmapped and 0 no-source words. The manifest lists all 6 voices for all 8 samples.

## Success Criteria

1. The tests pass, `generate-all.sh` completes, and every sample × voice maps cleanly (the British voices included).
2. You confirm on the page:
   - the voice dropdown shows readable names
   - switching mid-sentence continues from the same word, keeping play or pause
   - each voice's highlight is in sync
   - seeking still works after switching
3. `FINDINGS.md` gets a "Voices" section, noting any voices with notably better or worse timing or pronunciation.

## Out of Scope

On-demand generation or a speech server, non-English voices, voice blending, and remembering the voice across page reloads.
