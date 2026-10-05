# Day 3 Timing Experiment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove that Kokoro's native word timestamps can drive accurate word-by-word highlighting of the original text in a browser page.

**Architecture:** A Python script (`speech/generate.py`) runs Kokoro on a text file. It writes a WAV file and a `SpeechResult` JSON containing `{text, audio, sampleRate, words[{text,start,end}]}` into `out/`. A Vite + vanilla TypeScript page loads the JSON and maps the timed words onto character ranges of the source text (`align.ts`). It then plays the WAV in `<audio>` and highlights the word at `audio.currentTime` (`lookup.ts`) on each animation frame.

**Tech Stack:** Python 3.12, `uv`, `kokoro`, `soundfile`, `numpy`; Node 24, Vite, TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-10-05-day3-timing-experiment-design.md`

**Conventions:**
- All paths below are relative to the repo root `/Users/usmansalami/projects/voisynk`. The experiment lives in `experiments/day3-timing/`.
- Every commit message ends with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. The commit commands below pass it as a second `-m`.
- `out/`, `node_modules/` and `.venv/` are already in the root `.gitignore`.

---

## File Map

| File | Responsibility |
| --- | --- |
| `experiments/day3-timing/inputs/hello.txt` | Clean one-sentence input |
| `experiments/day3-timing/inputs/messy.txt` | Paragraph that stresses text normalization |
| `experiments/day3-timing/speech/pyproject.toml` | uv project: kokoro, soundfile, numpy, pip |
| `experiments/day3-timing/speech/.python-version` | Pins Python 3.12 |
| `experiments/day3-timing/speech/generate.py` | Text file → `out/<name>.wav` + `out/<name>.json` |
| `experiments/day3-timing/web/package.json` | Scripts and dev dependencies |
| `experiments/day3-timing/web/tsconfig.json` | Strict TS config |
| `experiments/day3-timing/web/vite.config.ts` | Serves `../out` as static files |
| `experiments/day3-timing/web/index.html` | Page shell, controls, styles |
| `experiments/day3-timing/web/src/types.ts` | `SpeechResult`, `TimedWord`, `MappedWord` |
| `experiments/day3-timing/web/src/lookup.ts` | `wordAt(words, time)`: binary search |
| `experiments/day3-timing/web/src/lookup.test.ts` | Tests for `wordAt` |
| `experiments/day3-timing/web/src/align.ts` | `mapWords(source, words)`: timed words → char ranges |
| `experiments/day3-timing/web/src/align.test.ts` | Tests for `mapWords` |
| `experiments/day3-timing/web/src/main.ts` | DOM, audio, controls, highlight loop |
| `experiments/day3-timing/FINDINGS.md` | Experiment results |

---

### Task 1: Scaffold the web project and shared types

**Files:**
- Create: `experiments/day3-timing/web/package.json`
- Create: `experiments/day3-timing/web/tsconfig.json`
- Create: `experiments/day3-timing/web/vite.config.ts`
- Create: `experiments/day3-timing/web/src/types.ts`

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "voisynk-day3-web",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  }
}
```

- [ ] **Step 2: Install dev dependencies**

Run:
```bash
cd experiments/day3-timing/web && npm install -D vite typescript vitest
```
Expected: `added N packages`, and `package.json` now has a `devDependencies` block containing `vite`, `typescript` and `vitest`.

- [ ] **Step 3: Create `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": ["vite/client"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true
  },
  "include": ["src", "vite.config.ts"]
}
```

- [ ] **Step 4: Create `vite.config.ts`**

```ts
import { defineConfig } from "vite";

// Generated wav/json files live in ../out and are served from the site root,
// e.g. /hello.json and /hello.wav.
export default defineConfig({
  publicDir: "../out",
});
```

- [ ] **Step 5: Create `src/types.ts`**

```ts
/** A single spoken word with its position on the audio timeline (seconds). */
export interface TimedWord {
  text: string;
  start: number;
  end: number;
}

/** What a speech engine produces. Written by speech/generate.py as JSON. */
export interface SpeechResult {
  /** Exact source text that was synthesized. */
  text: string;
  /** Audio file name, relative to the JSON file. */
  audio: string;
  sampleRate: number;
  words: TimedWord[];
}

/** A timed word placed onto the source text. charStart/charEnd are -1 when unmapped. */
export interface MappedWord extends TimedWord {
  charStart: number;
  /** Exclusive. */
  charEnd: number;
}
```

- [ ] **Step 6: Verify the toolchain works**

Run:
```bash
cd experiments/day3-timing/web && npm run typecheck && npx vitest run --passWithNoTests
```
Expected: `tsc` prints nothing and exits 0, and Vitest prints `No test files found, exiting with code 0`.

- [ ] **Step 7: Commit**

```bash
git add experiments/day3-timing/web/package.json experiments/day3-timing/web/package-lock.json experiments/day3-timing/web/tsconfig.json experiments/day3-timing/web/vite.config.ts experiments/day3-timing/web/src/types.ts
git commit -m "chore(day3): scaffold Vite + TS web project with SpeechResult types" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: `wordAt`, which finds the word at a playback time

**Files:**
- Create: `experiments/day3-timing/web/src/lookup.test.ts`
- Create: `experiments/day3-timing/web/src/lookup.ts`

**Behaviour:** returns the index of the last word whose `start <= time`. This returns `-1` before the first word or for an empty list. In a gap between words, it returns the previous word, so the highlight doesn't flicker. After the end, it returns the last word.

- [ ] **Step 1: Write the failing tests**

`experiments/day3-timing/web/src/lookup.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { wordAt } from "./lookup";
import type { TimedWord } from "./types";

const words: TimedWord[] = [
  { text: "Hello", start: 0.1, end: 0.4 },
  { text: "welcome", start: 0.5, end: 0.9 },
  { text: "to", start: 0.9, end: 1.0 },
  { text: "Voisynk", start: 1.2, end: 1.8 },
];

describe("wordAt", () => {
  it("returns -1 for an empty list", () => {
    expect(wordAt([], 1)).toBe(-1);
  });

  it("returns -1 before the first word starts", () => {
    expect(wordAt(words, 0)).toBe(-1);
    expect(wordAt(words, 0.09)).toBe(-1);
  });

  it("returns the word whose start is exactly the time", () => {
    expect(wordAt(words, 0.1)).toBe(0);
    expect(wordAt(words, 0.9)).toBe(2);
  });

  it("returns the word containing the time", () => {
    expect(wordAt(words, 0.7)).toBe(1);
    expect(wordAt(words, 1.5)).toBe(3);
  });

  it("returns the previous word in a gap between words", () => {
    expect(wordAt(words, 0.45)).toBe(0);
    expect(wordAt(words, 1.1)).toBe(2);
  });

  it("returns the last word after the last word ends", () => {
    expect(wordAt(words, 5)).toBe(3);
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `cd experiments/day3-timing/web && npx vitest run src/lookup.test.ts`
Expected: FAIL with an error like `Failed to resolve import "./lookup"`.

- [ ] **Step 3: Implement `lookup.ts`**

`experiments/day3-timing/web/src/lookup.ts`:
```ts
import type { TimedWord } from "./types";

/**
 * Index of the word being spoken at `time` (seconds), or -1 before the first word.
 * Gaps between words resolve to the previous word so the highlight doesn't flicker.
 * `words` must be ordered by `start`.
 */
export function wordAt(words: readonly TimedWord[], time: number): number {
  let lo = 0;
  let hi = words.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].start <= time) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}
```

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `cd experiments/day3-timing/web && npx vitest run src/lookup.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add experiments/day3-timing/web/src/lookup.ts experiments/day3-timing/web/src/lookup.test.ts
git commit -m "feat(day3): add wordAt time-to-word lookup" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: `mapWords`, which places timed words onto the source text

**Files:**
- Create: `experiments/day3-timing/web/src/align.test.ts`
- Create: `experiments/day3-timing/web/src/align.ts`

**Behaviour:** for each timed word, in order:
1. Normalize the word: lowercase it and strip leading and trailing characters that are not letters or digits.
2. If the result is empty, the word is unmapped.
3. Otherwise, search the lowercased source text for it from `cursor`.
4. If the match ends within the next 3 whitespace-separated source words from `cursor`, record `[idx, idx + len)` and move `cursor` to the match end.
5. Otherwise the word is unmapped (`-1`/`-1`) and `cursor` does not move.

Because this is a substring search, tokenizer splits like `"do"` + `"n't"` inside `"don't"` still map.

- [ ] **Step 1: Write the failing tests**

`experiments/day3-timing/web/src/align.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { mapWords } from "./align";
import type { TimedWord } from "./types";

/** Build timed words with dummy times; mapping ignores timing. */
const timed = (...texts: string[]): TimedWord[] =>
  texts.map((text, i) => ({ text, start: i, end: i + 0.5 }));

/** Pull just the [charStart, charEnd] pairs out of the result. */
const ranges = (source: string, texts: string[]) =>
  mapWords(source, timed(...texts)).map((w) => [w.charStart, w.charEnd]);

describe("mapWords", () => {
  it("maps identical words to their character ranges", () => {
    expect(ranges("Hello world", ["Hello", "world"])).toEqual([
      [0, 5],
      [6, 11],
    ]);
  });

  it("ignores case and excludes surrounding punctuation from the range", () => {
    expect(ranges("Hello, world.", ["hello", "world"])).toEqual([
      [0, 5],
      [7, 12],
    ]);
  });

  it("marks a normalized word as unmapped and recovers on the next word", () => {
    expect(ranges("Dr. Smith is here", ["Doctor", "Smith", "is", "here"])).toEqual([
      [-1, -1],
      [4, 9],
      [10, 12],
      [13, 17],
    ]);
  });

  it("maps repeated words to the correct occurrence", () => {
    expect(ranges("the cat and the dog", ["the", "cat", "and", "the", "dog"])).toEqual([
      [0, 3],
      [4, 7],
      [8, 11],
      [12, 15],
      [16, 19],
    ]);
  });

  it("maps tokenizer splits of one source word to adjacent ranges", () => {
    expect(ranges("I don't know", ["I", "do", "n't", "know"])).toEqual([
      [0, 1],
      [2, 4],
      [4, 7],
      [8, 12],
    ]);
  });

  it("does not jump to a match beyond the 3-word window", () => {
    expect(ranges("one two three four five six", ["six", "one"])).toEqual([
      [-1, -1],
      [0, 3],
    ]);
  });

  it("marks punctuation-only words as unmapped", () => {
    expect(ranges("Hi — there", ["Hi", "—", "there"])).toEqual([
      [0, 2],
      [-1, -1],
      [5, 10],
    ]);
  });

  it("keeps the original text and timing on each word", () => {
    const [word] = mapWords("Hello", [{ text: "Hello", start: 0.1, end: 0.4 }]);
    expect(word).toEqual({ text: "Hello", start: 0.1, end: 0.4, charStart: 0, charEnd: 5 });
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `cd experiments/day3-timing/web && npx vitest run src/align.test.ts`
Expected: FAIL with an error like `Failed to resolve import "./align"`.

- [ ] **Step 3: Implement `align.ts`**

`experiments/day3-timing/web/src/align.ts`:
```ts
import type { MappedWord, TimedWord } from "./types";

/** How many source words ahead of the cursor a match may end in. */
const WINDOW_WORDS = 3;

/** Lowercase and strip leading/trailing characters that aren't letters or digits. */
export function normalize(text: string): string {
  return text.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

/** Character offset where the `count`-th whitespace-separated word after `from` ends. */
function windowEnd(source: string, from: number, count: number): number {
  const word = /\S+/g;
  word.lastIndex = from;
  let end = from;
  for (let i = 0; i < count; i++) {
    const match = word.exec(source);
    if (!match) break;
    end = match.index + match[0].length;
  }
  return end;
}

/**
 * Place timed words (as reported by a speech engine) onto the source text.
 * Words that can't be found near the current position get charStart/charEnd = -1.
 */
export function mapWords(sourceText: string, words: readonly TimedWord[]): MappedWord[] {
  const haystack = sourceText.toLowerCase();
  let cursor = 0;

  return words.map((word) => {
    const needle = normalize(word.text);
    if (needle) {
      const idx = haystack.indexOf(needle, cursor);
      const limit = windowEnd(sourceText, cursor, WINDOW_WORDS);
      if (idx !== -1 && idx + needle.length <= limit) {
        cursor = idx + needle.length;
        return { ...word, charStart: idx, charEnd: cursor };
      }
    }
    return { ...word, charStart: -1, charEnd: -1 };
  });
}
```

- [ ] **Step 4: Run all tests and confirm they pass**

Run: `cd experiments/day3-timing/web && npm test`
Expected: PASS, 2 files and 14 tests.

- [ ] **Step 5: Typecheck**

Run: `cd experiments/day3-timing/web && npm run typecheck`
Expected: no output, exit code 0.

- [ ] **Step 6: Commit**

```bash
git add experiments/day3-timing/web/src/align.ts experiments/day3-timing/web/src/align.test.ts
git commit -m "feat(day3): add mapWords to place timed words onto source text" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Inputs and the Kokoro generation script

**Files:**
- Create: `experiments/day3-timing/inputs/hello.txt`
- Create: `experiments/day3-timing/inputs/messy.txt`
- Create: `experiments/day3-timing/speech/pyproject.toml`
- Create: `experiments/day3-timing/speech/.python-version`
- Create: `experiments/day3-timing/speech/generate.py`

**Notes for the engineer:**
- Kokoro's `KPipeline(lang_code="a")` is American English. Iterating `pipeline(text, voice=...)` yields one `Result` per chunk.
- Each `Result` has `.audio` (a torch tensor at 24 kHz) and `.tokens`. Each token has `.text`, `.start_ts` and `.end_ts`; timestamps are in seconds and relative to that chunk, and are `None` when unavailable.
- Kokoro's English tokenizer downloads the spaCy model `en_core_web_sm` on first use by shelling out to `pip`. A `uv` venv has no `pip` by default, so `pip` is listed as a dependency on purpose.
- The first run downloads the Kokoro model (~300MB) from Hugging Face.
- Python is pinned to 3.12 because Kokoro and its torch dependency don't reliably support 3.13+.

- [ ] **Step 1: Create the input files**

`experiments/day3-timing/inputs/hello.txt`:
```text
Hello, welcome to Voisynk.
```

`experiments/day3-timing/inputs/messy.txt` (one line):
```text
Dr. Smith paid $5 for 3.14 pounds of apples in 2026 — a bargain, e.g. compared to last year. "Don't worry," she said, "it's fine." The meeting is at 10:30 a.m. on Jan. 5th.
```

- [ ] **Step 2: Create `speech/.python-version`**

```text
3.12
```

- [ ] **Step 3: Create `speech/pyproject.toml`**

```toml
[project]
name = "voisynk-day3-speech"
version = "0.0.0"
requires-python = ">=3.10,<3.13"
dependencies = [
    "kokoro>=0.9.4",
    "soundfile>=0.12",
    "numpy>=1.26",
    # misaki (Kokoro's G2P) installs the spaCy model via pip on first run.
    "pip",
]
```

- [ ] **Step 4: Install the dependencies**

Run: `cd experiments/day3-timing/speech && uv sync`
Expected: uv creates `.venv` with Python 3.12 and installs kokoro, torch, etc. This may take a few minutes. It ends with `Installed N packages`.

- [ ] **Step 5: Create `speech/generate.py`**

```python
"""Generate speech and word timings for a text file with Kokoro.

Usage:
    uv run generate.py <path-to-text-file>

Writes ../out/<name>.wav and ../out/<name>.json (a SpeechResult).
"""

import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro import KPipeline

SAMPLE_RATE = 24_000
VOICE = "af_heart"
OUT_DIR = Path(__file__).resolve().parent.parent / "out"


def has_letter_or_digit(text: str) -> bool:
    return any(ch.isalnum() for ch in text)


def synthesize(text: str) -> tuple[np.ndarray, list[dict]]:
    """Run Kokoro over the whole text. Returns (audio, words) with times continuous across chunks."""
    pipeline = KPipeline(lang_code="a")
    chunks: list[np.ndarray] = []
    words: list[dict] = []
    offset = 0.0

    for result in pipeline(text, voice=VOICE):
        if result.audio is None:
            continue
        audio = result.audio.cpu().numpy()
        for token in result.tokens or []:
            if token.start_ts is None or token.end_ts is None:
                continue
            if not has_letter_or_digit(token.text):
                continue
            words.append(
                {
                    "text": token.text,
                    "start": round(offset + token.start_ts, 3),
                    "end": round(offset + token.end_ts, 3),
                }
            )
        chunks.append(audio)
        offset += len(audio) / SAMPLE_RATE

    if not chunks:
        sys.exit("Kokoro produced no audio.")
    if not words:
        sys.exit(
            "Kokoro produced audio but NO word timestamps. "
            "Native timing is unavailable with this kokoro version/language; record this in FINDINGS.md."
        )
    return np.concatenate(chunks), words


def print_table(words: list[dict]) -> None:
    print(f"{'word':<16} {'start':>7} {'end':>7}")
    print("-" * 32)
    for w in words:
        print(f"{w['text']:<16} {w['start']:>7.3f} {w['end']:>7.3f}")


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("usage: uv run generate.py <path-to-text-file>")
    src = Path(sys.argv[1])
    if not src.is_file():
        sys.exit(f"input file not found: {src}")

    text = src.read_text(encoding="utf-8").strip()
    name = src.stem
    audio, words = synthesize(text)

    OUT_DIR.mkdir(exist_ok=True)
    sf.write(OUT_DIR / f"{name}.wav", audio, SAMPLE_RATE)
    speech_result = {
        "text": text,
        "audio": f"{name}.wav",
        "sampleRate": SAMPLE_RATE,
        "words": words,
    }
    (OUT_DIR / f"{name}.json").write_text(json.dumps(speech_result, indent=2), encoding="utf-8")

    print_table(words)
    print(f"\n{len(words)} words, {len(audio) / SAMPLE_RATE:.2f}s audio → {OUT_DIR / name}.{{wav,json}}")


if __name__ == "__main__":
    main()
```

- [ ] **Step 6: Run on the missing-file path to check the error handling**

Run: `cd experiments/day3-timing/speech && uv run generate.py ../inputs/nope.txt; echo "exit=$?"`
Expected: `input file not found: ../inputs/nope.txt` and `exit=1`.

- [ ] **Step 7: Generate `hello`**

Run: `cd experiments/day3-timing/speech && uv run generate.py ../inputs/hello.txt`
Expected: the first run downloads the model and spaCy package, which takes a while. It then prints a table with 4 rows (`Hello`, `welcome`, `to`, `Voisynk`), with increasing `start` values all under about 3s, and finally `4 words, ...s audio → .../out/hello.{wav,json}`.

If it exits with "NO word timestamps", stop and report. That is a key experiment finding, and the rest of the plan depends on it.

- [ ] **Step 8: Generate `messy` and check the assumption**

Run: `cd experiments/day3-timing/speech && uv run generate.py ../inputs/messy.txt`
Expected: a table of about 30–45 rows. Check the `word` column and note in your report:
- Do tokens keep the written form (`Dr.`, `5`, `3.14`, `2026`, `10:30`) or the spoken form (`Doctor`, `five`, `three`, ...)?
- Is `Don't` one token or split into `Do` + `n't`?

This is the spec's "assumption to verify early". Keep the output for FINDINGS.md.

- [ ] **Step 9: Commit**

```bash
git add experiments/day3-timing/inputs experiments/day3-timing/speech/pyproject.toml experiments/day3-timing/speech/.python-version experiments/day3-timing/speech/uv.lock experiments/day3-timing/speech/generate.py
git commit -m "feat(day3): add Kokoro speech + word timing generator" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Playback page with live highlighting

**Files:**
- Create: `experiments/day3-timing/web/index.html`
- Create: `experiments/day3-timing/web/src/main.ts`

**Prerequisite:** Task 4 has produced `out/hello.{wav,json}` and `out/messy.{wav,json}`.

- [ ] **Step 1: Create `index.html`**

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Voisynk Timing Experiment</title>
    <style>
      body {
        font-family: system-ui, sans-serif;
        max-width: 720px;
        margin: 2rem auto;
        padding: 0 1rem;
        line-height: 1.6;
      }
      .controls {
        display: flex;
        gap: 0.5rem;
        margin-bottom: 1.5rem;
      }
      #text {
        font-size: 1.5rem;
        white-space: pre-wrap;
      }
      #text span {
        border-radius: 4px;
        transition: background-color 60ms linear;
      }
      #text span.active {
        background: #ffe066;
      }
      #error {
        color: #c92a2a;
      }
      #unmapped {
        font-family: ui-monospace, monospace;
        font-size: 0.9rem;
      }
    </style>
  </head>
  <body>
    <h1>Voisynk Day 3: Timing Experiment</h1>

    <div class="controls">
      <select id="sample" aria-label="Sample">
        <option value="hello">hello</option>
        <option value="messy">messy</option>
      </select>
      <button id="play">Play</button>
      <button id="stop">Stop</button>
      <select id="speed" aria-label="Speed">
        <option value="0.75">0.75×</option>
        <option value="1" selected>1×</option>
        <option value="1.5">1.5×</option>
      </select>
    </div>

    <p id="error" hidden></p>
    <p id="text"></p>

    <h2>Unmapped words</h2>
    <ul id="unmapped"></ul>

    <audio id="audio" preload="auto"></audio>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

- [ ] **Step 2: Create `src/main.ts`**

```ts
import { mapWords } from "./align";
import { wordAt } from "./lookup";
import type { MappedWord, SpeechResult } from "./types";

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const sampleSelect = el<HTMLSelectElement>("sample");
const playButton = el<HTMLButtonElement>("play");
const stopButton = el<HTMLButtonElement>("stop");
const speedSelect = el<HTMLSelectElement>("speed");
const errorBox = el<HTMLParagraphElement>("error");
const textBox = el<HTMLParagraphElement>("text");
const unmappedList = el<HTMLUListElement>("unmapped");
const audio = el<HTMLAudioElement>("audio");

let words: MappedWord[] = [];
let spans = new Map<number, HTMLSpanElement>();
let current = -1;
let frame = 0;

function showError(message: string): void {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

/** Render the source text with one span per mapped word, and list unmapped words. */
function render(text: string): void {
  textBox.replaceChildren();
  unmappedList.replaceChildren();
  spans = new Map();

  let pos = 0;
  words.forEach((word, i) => {
    if (word.charStart < 0) return;
    textBox.append(text.slice(pos, word.charStart));
    const span = document.createElement("span");
    span.textContent = text.slice(word.charStart, word.charEnd);
    textBox.append(span);
    spans.set(i, span);
    pos = word.charEnd;
  });
  textBox.append(text.slice(pos));

  const unmapped = words.filter((w) => w.charStart < 0);
  for (const w of unmapped) {
    const item = document.createElement("li");
    item.textContent = `"${w.text}" @ ${w.start.toFixed(2)}–${w.end.toFixed(2)}s`;
    unmappedList.append(item);
  }
  if (unmapped.length === 0) {
    const item = document.createElement("li");
    item.textContent = "none";
    unmappedList.append(item);
  }
  console.log(`${words.length} timed words, ${unmapped.length} unmapped`);
  if (unmapped.length) console.table(unmapped);
}

function highlight(index: number): void {
  if (index === current) return;
  spans.get(current)?.classList.remove("active");
  spans.get(index)?.classList.add("active");
  current = index;
}

function tick(): void {
  highlight(wordAt(words, audio.currentTime));
  frame = requestAnimationFrame(tick);
}

function stop(): void {
  audio.pause();
  audio.currentTime = 0;
  highlight(-1);
}

function applySpeed(): void {
  const rate = Number(speedSelect.value);
  audio.defaultPlaybackRate = rate;
  audio.playbackRate = rate;
}

async function load(name: string): Promise<void> {
  stop();
  errorBox.hidden = true;
  words = [];
  render("");
  try {
    const response = await fetch(`/${name}.json`);
    if (!response.ok) {
      throw new Error(`/${name}.json not found (HTTP ${response.status}). Run speech/generate.py first.`);
    }
    const result = (await response.json()) as SpeechResult;
    words = mapWords(result.text, result.words);
    render(result.text);
    audio.src = `/${result.audio}`;
    applySpeed();
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
}

audio.addEventListener("play", () => {
  playButton.textContent = "Pause";
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(tick);
});
audio.addEventListener("pause", () => {
  playButton.textContent = "Play";
  cancelAnimationFrame(frame);
});
audio.addEventListener("error", () => showError(`Could not load audio: ${audio.src}`));

playButton.addEventListener("click", () => {
  if (audio.paused) {
    audio.play().catch((err: unknown) => showError(`Playback failed: ${String(err)}`));
  } else {
    audio.pause();
  }
});
stopButton.addEventListener("click", stop);
speedSelect.addEventListener("change", applySpeed);
sampleSelect.addEventListener("change", () => void load(sampleSelect.value));

void load(sampleSelect.value);
```

- [ ] **Step 3: Typecheck and rerun the tests**

Run: `cd experiments/day3-timing/web && npm run typecheck && npm test`
Expected: `tsc` prints nothing, and Vitest passes 14 tests.

- [ ] **Step 4: Start the dev server and smoke-test it**

Run: `cd experiments/day3-timing/web && npm run dev`
Expected: Vite prints `Local: http://localhost:5173/`. In another shell, run:
```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:5173/hello.json
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:5173/hello.wav
```
Expected: `200` and `200`.

- [ ] **Step 5: Commit**

```bash
git add experiments/day3-timing/web/index.html experiments/day3-timing/web/src/main.ts
git commit -m "feat(day3): add playback page with live word highlighting" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Run the experiment and record findings

**Files:**
- Create: `experiments/day3-timing/FINDINGS.md`

This task needs a human to listen and watch. An agent can prepare everything, but the user must make the in-sync judgement.

- [ ] **Step 1: Manual check: `hello` at 1×**

With `npm run dev` running, open `http://localhost:5173/` and choose `hello`.
- The unmapped panel should say `none`.
- Press Play. Each of the 4 words should highlight as it is spoken.
- Record whether it looks in sync, or whether the highlight runs consistently early or late.

- [ ] **Step 2: Manual check: `hello` at 0.75× and 1.5×**

Change the speed, press Stop, then Play. Record whether the highlighting stays in sync at each speed.

- [ ] **Step 3: Manual check: `messy`**

Choose `messy`.
- Note every entry in the unmapped panel. The same list is in the browser console via `console.table`.
- Play at 1×. Record where the highlighting drifts or skips, especially around `$5`, `3.14`, `2026`, the em-dash, `e.g.`, the quotes, `10:30 a.m.` and `Jan. 5th`.

- [ ] **Step 4: Write `FINDINGS.md`**

Create `experiments/day3-timing/FINDINGS.md` with this structure, filled in with the actual observations from Steps 1–3 and Task 4 Step 8:

```markdown
# Day 3 Timing Experiment: Findings

Date: <run date>
Kokoro version: <from `uv pip show kokoro` in speech/>
Voice: af_heart

## 1. Do Kokoro native timings work?
<yes/no; were timestamps present for every spoken word?>

## 2. Sync quality (by eye)
| Sample | 0.75× | 1× | 1.5× | Notes |
| --- | --- | --- | --- | --- |
| hello | | | | |
| messy | | | | |

## 3. Token text: written or spoken form?
<what Task 4 Step 8 showed: e.g. "Dr." vs "Doctor", "Don't" split or not>

## 4. Unmapped words (messy)
| Kokoro word | Time | Why it didn't map |
| --- | --- | --- |

## 5. Verdict
- Native timings good enough for MVP: <yes/no>
- Separate aligner needed: <yes/no/later>
- Mapping changes needed in the Core: <list or none>

## 6. Changes to TECHNICAL_DECISION.md
<list, or "none">
```

- [ ] **Step 5: Commit**

```bash
git add experiments/day3-timing/FINDINGS.md
git commit -m "docs(day3): record timing experiment findings" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
