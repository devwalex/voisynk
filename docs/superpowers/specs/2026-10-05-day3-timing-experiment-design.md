# Day 3 Experiment: Kokoro Word Timing → Browser Highlighting

> Status: Approved design
> Date: 2026-10-05
> Related: [TECHNICAL_DECISION.md §18](../../../TECHNICAL_DECISION.md)

## Goal

Prove the hardest part of Voisynk in isolation, before building any real application:

```text
Text file → Kokoro (local) → audio.wav + word timings → browser <audio> → highlight current word
```

The experiment must answer one question:

> **Are Kokoro's native word timings good enough for the MVP, or do we need a separate aligner?**

The experiment is throwaway code, but `align.ts` and `lookup.ts` are written as prototypes of real Core functions.

## Decisions

| Decision | Choice |
| --- | --- |
| Timing source | Kokoro native timestamps only (no Piper, no aligner) |
| Playback / highlighting | Minimal browser page (Vite + vanilla TypeScript) |
| Input | Two fixed text files: one clean sentence, one messy paragraph |
| Matching spoken words to source text | TypeScript side (Core concern), not Python |
| Python tooling | `uv` |
| Web tooling | Vite, vanilla TS, Vitest |

**Why matching lives in TypeScript:** this follows Timing Independence. Any speech engine, or a future aligner, only produces a `SpeechResult`. Placing timed words onto the displayed text is the Core's job, so it is written once and reused for every engine.

## Structure

```text
experiments/day3-timing/
├── inputs/
│   ├── hello.txt          "Hello, welcome to Voisynk."
│   └── messy.txt          paragraph with Dr., $5, 3.14, 2026, quotes, em-dash, "e.g."
├── speech/                Python (uv project)
│   └── generate.py        text file → out/<name>.wav + out/<name>.json
├── web/                   Vite + vanilla TS
│   ├── index.html
│   └── src/
│       ├── types.ts       SpeechResult, TimedWord, MappedWord
│       ├── align.ts       mapWords(sourceText, words) → MappedWord[]
│       ├── lookup.ts      wordAt(mapped, time) → index | -1
│       └── main.ts        load files, render spans, wire audio + controls
├── out/                   generated wav/json (gitignored)
└── FINDINGS.md            written at the end
```

## Data Contract

The JSON file is the only thing that crosses from Python to TypeScript.

```ts
// out/<name>.json
interface SpeechResult {
  text: string;          // exact source text that was synthesized
  audio: string;         // "<name>.wav"
  sampleRate: number;
  words: TimedWord[];
}

interface TimedWord {
  text: string;          // word as reported by Kokoro
  start: number;         // seconds from start of audio
  end: number;           // seconds
}
```

TypeScript-only type:

```ts
interface MappedWord extends TimedWord {
  charStart: number;     // offset into SpeechResult.text; -1 if unmapped
  charEnd: number;       // exclusive; -1 if unmapped
}
```

## Units

### `speech/generate.py`

- Usage: `uv run generate.py <path-to-text-file>` writes `out/<basename>.wav` and `out/<basename>.json`.
- Runs Kokoro's pipeline (American English) over the whole text.
- Kokoro splits long text into chunks. For each chunk, it collects every token's text, start time and end time, and adds the chunk's offset (the total audio length so far) so that times run continuously across the whole file.
- Skips tokens that have no timestamps, or whose text has no letter or digit (punctuation such as `","` or `"$"`).
- Concatenates the chunk audio and writes a WAV file at Kokoro's sample rate (24 kHz).
- Prints a `word | start | end` table to stdout.
- **Fails loudly** (exits non-zero with a clear message) if Kokoro returns audio but no word timestamps. That outcome is itself a key finding.
- Dependencies: `kokoro`, `soundfile`. The first run downloads the model (~300MB).

### `web/src/align.ts`: `mapWords(sourceText, words): MappedWord[]`

- Pure function with no dependencies.
- Walks the source text and the timed words in order, using a cursor into the source text.
- Both the source text and each timed word are folded: lowercased, with curly apostrophes (‘ ’) changed to `'`. Each timed word is also stripped of leading and trailing non-letter/non-digit characters. The folded word is then searched for in the folded source, starting at the cursor.
- A match must start either at the start of a word (the preceding character is not a letter or digit) or exactly at the cursor. The cursor exception lets tokenizer splits map: Kokoro may split `"don't"` into `"do"` and `"n't"`, and both pieces land inside the source word. The word-start rule stops short words from matching inside other words, such as `"and"` inside `"Sandy"`.
- On a match, it records `charStart` and `charEnd` (which exclude surrounding punctuation automatically) and moves the cursor to `charEnd`.
- The forward search is limited to a window: the match must end within the next `3 × (misses + 1)` whitespace-separated source words from the cursor, where `misses` counts consecutive unmapped words and resets to 0 on a match. The base window stops one mismatch from making the matcher jump far ahead. Widening it lets a dropout of several words recover instead of leaving every later word unmapped.
- If there is no match within the window, or the normalized word is empty, the word gets `charStart = charEnd = -1`, the cursor does not move, and the word is reported as unmapped. Empty (punctuation-only) words don't count as misses.
- Known risks, to watch for in the experiment:
  - **Wrong far-ahead match:** after several misses, a wider window could match a common word far ahead (for example, a spoken "five" from "1.5" matching a later "five"). This only happens if Kokoro reports spoken-form words.
  - **Length-changing lowercasing:** a few Unicode characters (e.g. `"İ"`) change length when lowercased, which would shift ranges.
- Output has the same length and order as the `words` input.

### `web/src/lookup.ts`: `wordAt(words, time): number`

- Pure function with no dependencies.
- Binary search on `start` (input is ordered by `start`).
- Returns the index of the last word with `start <= time`. If the time falls in a gap between words, that is still the previous word, so the highlight doesn't flicker during pauses.
- Returns `-1` if the time is before the first word starts or the list is empty.
- After the last word ends, it keeps returning the last word.
- Unmapped words are still returned by index. The caller decides that they have no span to highlight.

### `web/src/main.ts`

- The only file that touches the DOM or `<audio>`.
- Vite serves `../out` as its public directory, so the page can fetch `/<name>.json` and `/<name>.wav`.
- A dropdown selects `hello` or `messy`.
- On load:
  1. fetch the JSON
  2. run `mapWords`
  3. render `SpeechResult.text` as text nodes, with one `<span data-i>` per mapped word
  4. list the unmapped words in a panel under the text
- Controls:
  - Play/Pause toggle
  - Stop, which pauses and sets `currentTime = 0`
  - a speed selector (0.75×, 1×, 1.5×) that sets `playbackRate`
- Highlighting: while playing, a `requestAnimationFrame` loop reads `audio.currentTime`, calls `wordAt`, and updates the highlight class only when the index changes. `timeupdate` is not used because it fires only about every 250ms.
- `audio.currentTime` is in media time, so the word timings stay valid at any `playbackRate`.

## Error Handling

Kept deliberately minimal:

- `generate.py`: fails loudly if there are no timestamps or the input file is missing.
- Page: a missing file or invalid JSON shows an error message in the page.
- Mapping failures never block playback. They only show up in the unmapped panel and the console.

## Testing

Vitest, TypeScript only.

`lookup.test.ts`:
- empty list → `-1`
- time before the first word → `-1`
- time exactly on a word's `start` → that word
- time in the gap between two words → the previous word
- time after the last word's `end` → the last word

`align.test.ts`:
- identical words → correct `charStart`/`charEnd`
- case and punctuation differences match (`"hello"` against `"Hello,"`); the range excludes the comma
- a normalized word that doesn't match (`"Doctor"` against `"Dr."`) gets `-1`, and the next word still maps correctly
- repeated words (`"the cat and the dog"`) map to the correct occurrence
- tokenizer splits (`"do"`, `"n't"` against `"don't"`) map to adjacent ranges
- a word that exists only beyond the window is not jumped to; a match ending in the 3rd word ahead maps, but not the 4th
- a punctuation-only word is unmapped
- an unmapped word doesn't move the cursor
- a word never matches inside another word (`"and"` against `"Sandy"`)
- after a dropped word, the widened window recovers on the next words
- curly and straight apostrophes are treated as the same
- `normalize` keeps inner punctuation (`"don't"`, `"3.14"`)

Python has no unit tests. `generate.py` is a thin wrapper and its printed table is the check.

## Success Criteria

1. `hello` plays and the highlighting is visibly in sync.
2. `messy` plays, and the unmapped panel lists exactly which normalization cases break the mapping. Zero unmapped words is ideal; a short, understood list is also a valid outcome.
3. Highlighting stays in sync at 0.75× and 1.5×.
4. `FINDINGS.md` records:
   - whether Kokoro's native timings are good enough for the MVP
   - which cases failed to map, and why
   - whether an aligner is needed
   - anything that should change in TECHNICAL_DECISION.md

## Assumption to Verify Early

Kokoro's tokenizer may keep the original written form (for example `"$5"`, `"Dr."`) as each token's text, and use the normalized form only for pronunciation. If so, matching is nearly trivial and most `-1` cases disappear. Verify this on the first run of `messy.txt`.

## Out of Scope

Tauri, React, Piper, any aligner, seeking, auto-scroll, sentence or paragraph highlighting, arbitrary text input, a server between page and Python, and any Core abstractions beyond `mapWords` and `wordAt`.
