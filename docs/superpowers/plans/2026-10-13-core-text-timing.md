# Core Text and Timing Library Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create the `@voisynk/core` package with the experiment's validated text and timing code plus a small `Timeline` facade, and make the Day 3 experiment use it.

**Architecture:** Build the facade first, inside the experiment (Tasks 1–2), so it is tested and in use before anything moves. Then turn the repo into an npm workspace (Task 3). Then move the modules into `core/` with `git mv` (Task 4). Each commit leaves the tests passing. Task 5 proves nothing changed: the speakable output is byte-identical, and the word-range digests on the real Kokoro output are identical.

**Tech Stack:** TypeScript 7 (strict), Vitest 5, Vite 8, tsx, npm workspaces (npm 11, Node 24). Markdown parsing uses mdast-util-from-markdown with GFM.

**Spec:** `docs/superpowers/specs/2026-10-13-core-text-timing-design.md`

**Commits:** use the messages given. Do **not** add a `Co-Authored-By` trailer or any other attribution.

**Every code block in this plan was run in a prototype.** Edits are given as exact "Replace … with …" pairs; each `Replace` text appears exactly once in its file.

---

## File map

| File | Task | Responsibility |
| --- | --- | --- |
| `experiments/day3-timing/web/src/types.ts` | 1, 4 | Task 1 adds the facade types. Task 4 moves the file to `core/src/timing/types.ts`; the experiment gets a new `types.ts` with `SpeechResult` only. |
| `experiments/day3-timing/web/src/timeline.ts` (+ test) | 1, 4 | The facade: `buildTimeline` and its queries. Moves to `core/src/timing/` in Task 4. |
| `experiments/day3-timing/web/src/main.ts` | 2, 4 | The page uses one `Timeline` instead of four parallel arrays. Imports from `@voisynk/core` after Task 4. |
| `experiments/day3-timing/web/src/voices.ts` (+ test) | 2 | Keeps `voiceLabel` only. |
| `package.json`, `package-lock.json` (root) | 3, 4 | The npm workspace and its single lockfile. |
| `core/package.json`, `core/tsconfig.json`, `core/tsconfig.test.json` | 4 | The package, and its no-DOM/no-Node source typecheck. |
| `core/src/index.ts` | 4 | The public API, and nothing else. |
| `core/src/text/**`, `core/src/timing/**` | 4 | The moved modules. |
| `core/fixtures/inputs/*` | 4 | Copies of the 7 sample inputs, which Core's tests read. |
| `experiments/day3-timing/web/scripts/prepare.ts` | 4 | Imports from `@voisynk/core`. |
| `experiments/day3-timing/FINDINGS.md` | 5 | Records that the code now lives in Core. |

---

### Task 0: Worktree, generated audio and baselines

Nothing in this task is committed. Everything it creates is in gitignored folders.

**Files:**
- Create (gitignored): `experiments/day3-timing/out/` (copied), `experiments/day3-timing/out/.verify/counts-before.ts`, `experiments/day3-timing/out/.verify/counts-before.txt`, `experiments/day3-timing/out/.verify/before/`

- [ ] **Step 1: Create the worktree**

From the repo root, `/Users/usmansalami/projects/voisynk`. `.worktrees/` is already in `.gitignore`.

```bash
git worktree add .worktrees/core-text-timing -b feature/core-text-timing main
cd .worktrees/core-text-timing
```

All later paths are relative to this worktree root.

- [ ] **Step 2: Install the experiment's dependencies and run its tests**

```bash
cd experiments/day3-timing/web
npm ci --prefer-offline
npx vitest run
npx tsc --noEmit
cd ../../..
```

Expected: `Tests  172 passed (172)`, and `tsc` prints nothing.

- [ ] **Step 3: Copy the generated audio and timings from the old worktree**

Regenerating them would take about 24 minutes. These files are gitignored (about 140MB).

```bash
cp -R ../day3-timing-experiment/experiments/day3-timing/out experiments/day3-timing/out
ls experiments/day3-timing/out/*_*.json | wc -l
```

Expected: `42` (7 samples × 6 voices).

- [ ] **Step 4: Write the baseline counting script**

Create `experiments/day3-timing/out/.verify/counts-before.ts`. It uses the OLD hand-wired pipeline. For every sample and voice, it prints counts plus a digest of every word's spoken range, source range and the sentence starts.

```ts
// Throwaway: per sample and voice, word counts plus a digest of every range, using the OLD pipeline.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { mapWords } from "../../web/src/align";
import { sentenceStarts } from "../../web/src/sentences";
import { toSourceWords } from "../../web/src/speakable/map";

const OUT = new URL("../", import.meta.url);
const read = (name: string) => JSON.parse(readFileSync(new URL(name, OUT), "utf8"));
const range = (w: { charStart: number; charEnd: number }) => (w.charStart < 0 ? null : [w.charStart, w.charEnd]);
for (const file of readdirSync(OUT).filter((f) => /^\w+\.\w+_\w+\.json$/.test(f)).sort()) {
  const st = read(`${file.split(".")[0]}.speakable.json`);
  const spoken = mapWords(st.speakable, read(file).words);
  const source = toSourceWords(st, spoken).words;
  const starts = sentenceStarts(st.speakable, spoken);
  const digest = createHash("sha256")
    .update(JSON.stringify([spoken.map(range), source.map(range), starts]))
    .digest("hex")
    .slice(0, 12);
  const unplaced = spoken.filter((w) => w.charStart < 0).length;
  const noSource = source.filter((w, i) => w.charStart < 0 && spoken[i].charStart >= 0).length;
  console.log(`${file} words=${spoken.length} unplaced=${unplaced} noSource=${noSource} sentences=${starts.length} ${digest}`);
}
```

- [ ] **Step 5: Capture the baselines**

```bash
cd experiments/day3-timing/web
for f in ../inputs/*.txt ../inputs/*.md; do npm run --silent speakable -- "$f" >/dev/null; done
mkdir -p ../out/.verify/before
cp ../out/*.speakable.json ../out/.verify/before/
cp -R ../out/speakable ../out/.verify/before/
npx tsx ../out/.verify/counts-before.ts > ../out/.verify/counts-before.txt
wc -l < ../out/.verify/counts-before.txt
grep -c 'unplaced=0 noSource=0' ../out/.verify/counts-before.txt
cd ../../..
```

Expected: both counts are `42`. The first lines look like `blocks.af_bella.json words=131 unplaced=0 noSource=0 sentences=21 6186a801103d`.

---

### Task 1: Timeline facade (built inside the experiment)

**Files:**
- Modify: `experiments/day3-timing/web/src/types.ts` (whole file shown)
- Create: `experiments/day3-timing/web/src/timeline.ts`
- Test: `experiments/day3-timing/web/src/timeline.test.ts`

- [ ] **Step 1: Add the facade types**

Replace the whole of `experiments/day3-timing/web/src/types.ts` with the following. It adds an import of `SpeakableText` at the top and four new types at the end; the existing three types are unchanged.

```ts
import type { SpeakableText } from "./speakable/types";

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

/** What Core needs from any speech engine: the exact text it spoke and the timed words. */
export interface SpeechTiming {
  text: string;
  words: readonly TimedWord[];
}

/** A range of characters. `end` is exclusive. */
export interface Range {
  start: number;
  end: number;
}

/** One timed word, placed on both the speakable text and the source text. */
export interface TimelineWord {
  /** The word as the engine reported it. */
  text: string;
  /** Seconds on the audio timeline. */
  start: number;
  end: number;
  /** Where the word sits in the speakable text. null: alignment could not place it. */
  spoken: Range | null;
  /** Where the word sits in the source text. null: unplaced, or placed only on inserted text. */
  source: Range | null;
}

/** Everything needed to follow one piece of speech through its text. */
export interface Timeline {
  speakable: SpeakableText;
  /** Same order and length as the engine's words. */
  words: TimelineWord[];
  /** Indices into `words` where sentences start, ascending. */
  sentenceStarts: number[];
}
```

- [ ] **Step 2: Write the failing tests**

Create `experiments/day3-timing/web/src/timeline.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mapWords } from "./align";
import { sentenceStarts } from "./sentences";
import { identitySpeakable, toSpeakable } from "./speakable/build";
import { toSourceWords } from "./speakable/map";
import type { SpeakableText } from "./speakable/types";
import {
  buildTimeline,
  nextSentence,
  previousSentence,
  RESTART_THRESHOLD,
  wordAt,
  wordAtSpokenOffset,
} from "./timeline";
import type { TimedWord } from "./types";

/** Timed words one second apart: word i plays from i to i + 0.5. */
const timed = (...texts: string[]): TimedWord[] => texts.map((text, i) => ({ text, start: i, end: i + 0.5 }));

/** A timeline for prose read exactly as written. */
const prose = (text: string, ...words: string[]) =>
  buildTimeline(identitySpeakable(text), { text, words: timed(...words) });

describe("buildTimeline", () => {
  it("places prose words in both texts", () => {
    const timeline = prose("Hello there world.", "Hello", "there", "world.");
    expect(timeline.words[1]).toEqual({
      text: "there",
      start: 1,
      end: 1.5,
      spoken: { start: 6, end: 11 },
      source: { start: 6, end: 11 },
    });
  });

  it("maps every word of a technical piece to the whole piece in the source", () => {
    const st = toSpeakable("Run npm install first.");
    expect(st.speakable).toBe("Run N P M install first.");
    const timeline = buildTimeline(st, { text: st.speakable, words: timed("Run", "N", "P", "M", "install", "first.") });
    expect(timeline.words.slice(1, 4).map((w) => [w.spoken, w.source])).toEqual([
      [{ start: 4, end: 5 }, { start: 4, end: 7 }],
      [{ start: 6, end: 7 }, { start: 4, end: 7 }],
      [{ start: 8, end: 9 }, { start: 4, end: 7 }],
    ]);
    expect(timeline.words[4].source).toEqual({ start: 8, end: 15 });
  });

  it("gives a word it cannot place no ranges", () => {
    const timeline = prose("Hello world.", "Hello", "banana", "world.");
    expect(timeline.words[1]).toMatchObject({ text: "banana", spoken: null, source: null });
    expect(timeline.words[2].source).toEqual({ start: 6, end: 11 }); // trailing "." is not part of the match
  });

  it("keeps a spoken range but no source range for a word on inserted text", () => {
    // "x" exists only in the speakable text: no segment covers spoken offset 2.
    const st: SpeakableText = {
      source: "a b",
      speakable: "a x b",
      segments: [
        { kind: "verbatim", sourceStart: 0, sourceEnd: 1, spokenStart: 0, spokenEnd: 1 },
        { kind: "verbatim", sourceStart: 2, sourceEnd: 3, spokenStart: 4, spokenEnd: 5 },
      ],
    };
    const timeline = buildTimeline(st, { text: st.speakable, words: timed("a", "x", "b") });
    expect(timeline.words[1]).toMatchObject({ spoken: { start: 2, end: 3 }, source: null });
    expect(timeline.words[2].source).toEqual({ start: 2, end: 3 });
  });

  it("finds where sentences start", () => {
    const timeline = prose("One. Two three. Four.", "One.", "Two", "three.", "Four.");
    expect(timeline.sentenceStarts).toEqual([0, 1, 3]);
  });

  it("keeps the speakable text it was built from", () => {
    const st = identitySpeakable("Hi.");
    expect(buildTimeline(st, { text: "Hi.", words: timed("Hi.") }).speakable).toBe(st);
  });

  it("throws when the speech was made from different text", () => {
    expect(() => buildTimeline(identitySpeakable("Hello world."), { text: "Goodbye.", words: [] })).toThrow(
      "Speech timing was generated from different text than this speakable text.",
    );
  });

  it("accepts text that differs only by surrounding whitespace", () => {
    const st = identitySpeakable("Hi there.\n");
    expect(() => buildTimeline(st, { text: "  Hi there.", words: timed("Hi", "there.") })).not.toThrow();
  });

  it("handles no text and no words", () => {
    expect(buildTimeline(identitySpeakable(""), { text: "", words: [] })).toEqual({
      speakable: identitySpeakable(""),
      words: [],
      sentenceStarts: [],
    });
  });
});

describe("buildTimeline on the sample inputs", () => {
  const INPUTS = new URL("../../inputs/", import.meta.url);
  const samples = ["blocks.txt", "code.txt", "complex.txt", "hello.txt", "long.txt", "messy.txt", "readme.md"];

  it.each(samples)("matches the hand-wired pipeline for %s", (name) => {
    const source = readFileSync(new URL(name, INPUTS), "utf8").trim();
    const st = toSpeakable(source, { format: name.endsWith(".md") ? "markdown" : "text" });
    // One timed word per whitespace-separated token, like an engine that splits on spaces.
    const words = timed(...st.speakable.split(/\s+/).filter(Boolean));

    const spoken = mapWords(st.speakable, words);
    const placed = toSourceWords(st, spoken).words;
    const range = (w: { charStart: number; charEnd: number }) =>
      w.charStart < 0 ? null : { start: w.charStart, end: w.charEnd };

    const timeline = buildTimeline(st, { text: st.speakable, words });
    expect(timeline.words.length).toBeGreaterThan(0);
    expect(timeline.words.map((w) => w.spoken)).toEqual(spoken.map(range));
    expect(timeline.words.map((w) => w.source)).toEqual(placed.map(range));
    expect(timeline.sentenceStarts).toEqual(sentenceStarts(st.speakable, spoken));
  });
});

describe("timeline queries", () => {
  // Sentences start at words 0, 1 and 3; word i plays from i to i + 0.5.
  const timeline = prose("One. Two three. Four.", "One.", "Two", "three.", "Four.");
  const empty = prose("");

  it("finds the word at a time", () => {
    expect(wordAt(timeline, -1)).toBe(-1);
    expect(wordAt(timeline, 1.2)).toBe(1);
    expect(wordAt(timeline, 1.7)).toBe(1);
    expect(wordAt(empty, 0)).toBe(-1);
  });

  it("goes back a sentence near its start and restarts it later on", () => {
    expect(previousSentence(timeline, 1.5)).toBe(0);
    expect(previousSentence(timeline, 1 + RESTART_THRESHOLD + 0.5)).toBe(1);
    expect(previousSentence(empty, 0)).toBe(0);
  });

  it("goes forward a sentence until the last one", () => {
    expect(nextSentence(timeline, 0.5)).toBe(1);
    expect(nextSentence(timeline, 1.5)).toBe(3);
    expect(nextSentence(timeline, 3.5)).toBeNull();
    expect(nextSentence(empty, 0)).toBeNull();
  });
});

describe("wordAtSpokenOffset", () => {
  // "Hello there big world": Hello@0, there@6, ("bog" can't be placed), world@16
  const timeline = prose("Hello there big world", "Hello", "there", "bog", "world");

  it("finds the word at an exact offset", () => {
    expect(wordAtSpokenOffset(timeline, 6)).toBe(1);
  });

  it("finds the next word when the offset falls between words", () => {
    expect(wordAtSpokenOffset(timeline, 3)).toBe(1);
  });

  it("skips words it could not place", () => {
    expect(timeline.words[2].spoken).toBeNull();
    expect(wordAtSpokenOffset(timeline, 7)).toBe(3);
  });

  it("returns -1 past the end or for no words", () => {
    expect(wordAtSpokenOffset(timeline, 17)).toBe(-1);
    expect(wordAtSpokenOffset(prose(""), 0)).toBe(-1);
  });
});
```

- [ ] **Step 3: Run the tests to make sure they fail**

```bash
cd experiments/day3-timing/web && npx vitest run src/timeline.test.ts; cd ../../..
```

Expected: FAIL with `Error: Cannot find module './timeline' imported from …/src/timeline.test.ts`, and `Tests  no tests`.

- [ ] **Step 4: Write the facade**

Create `experiments/day3-timing/web/src/timeline.ts`:

```ts
import { mapWords } from "./align";
import { wordAt as wordAtTime } from "./lookup";
import { nextSentence as nextStart, previousSentence as previousStart } from "./seek";
import { sentenceStarts } from "./sentences";
import { toSourceWords } from "./speakable/map";
import type { SpeakableText } from "./speakable/types";
import type { MappedWord, Range, SpeechTiming, Timeline } from "./types";

export { RESTART_THRESHOLD } from "./seek";

function range(word: MappedWord): Range | null {
  return word.charStart < 0 ? null : { start: word.charStart, end: word.charEnd };
}

/**
 * Place a speech engine's timed words on the speakable text and the source text,
 * and find where sentences start. Throws if the speech was made from different text.
 */
export function buildTimeline(speakable: SpeakableText, timing: SpeechTiming): Timeline {
  // Engines may trim their input; trimming doesn't move word offsets.
  if (timing.text.trim() !== speakable.speakable.trim()) {
    throw new Error("Speech timing was generated from different text than this speakable text.");
  }
  const spoken = mapWords(speakable.speakable, timing.words);
  const placed = toSourceWords(speakable, spoken).words;
  return {
    speakable,
    words: timing.words.map((word, i) => ({
      text: word.text,
      start: word.start,
      end: word.end,
      spoken: range(spoken[i]),
      source: range(placed[i]),
    })),
    sentenceStarts: sentenceStarts(speakable.speakable, spoken),
  };
}

/** Index of the word being spoken at `time` (seconds), or -1 before the first word. */
export function wordAt(timeline: Timeline, time: number): number {
  return wordAtTime(timeline.words, time);
}

/** Word to jump to for "previous sentence" at `time`: restarts the sentence after RESTART_THRESHOLD seconds. */
export function previousSentence(timeline: Timeline, time: number): number {
  return previousStart(timeline.sentenceStarts, timeline.words, time);
}

/** Word to jump to for "next sentence" at `time`, or null when already in the last sentence. */
export function nextSentence(timeline: Timeline, time: number): number | null {
  return nextStart(timeline.sentenceStarts, timeline.words, time);
}

/**
 * Index of the first placed word at or after speakable offset `offset`, or -1 if there is none.
 * Keeps the reading position across voices, since every voice speaks the same speakable text.
 */
export function wordAtSpokenOffset(timeline: Timeline, offset: number): number {
  return timeline.words.findIndex((word) => word.spoken !== null && word.spoken.start >= offset);
}
```

- [ ] **Step 5: Run the tests to make sure they pass**

```bash
cd experiments/day3-timing/web
npx vitest run src/timeline.test.ts
npx vitest run
npx tsc --noEmit
cd ../../..
```

Expected: `Tests  23 passed (23)` for the file, then `Tests  195 passed (195)` for the whole suite. `tsc` prints nothing.

- [ ] **Step 6: Commit**

```bash
git add experiments/day3-timing/web/src/types.ts experiments/day3-timing/web/src/timeline.ts experiments/day3-timing/web/src/timeline.test.ts
git commit -m "feat(day3): timeline facade over word mapping, sentences and seeking"
```

---

### Task 2: The page uses the facade

**Files:**
- Modify: `experiments/day3-timing/web/src/main.ts`
- Modify: `experiments/day3-timing/web/src/voices.ts` (whole file shown)
- Modify: `experiments/day3-timing/web/src/voices.test.ts` (whole file shown)

The four parallel arrays `words`, `noSource`, `starts` and `spokenWords` become one `timeline`. Nothing changes in the UI or in how it behaves.

- [ ] **Step 1: Edit `main.ts`**

Apply these edits to `experiments/day3-timing/web/src/main.ts`, in order.

Edit 1 of 11. Replace:

```ts
import { mapWords } from "./align";
import { wordAt } from "./lookup";
import { nextSentence, previousSentence } from "./seek";
import { sentenceStarts } from "./sentences";
import { identitySpeakable } from "./speakable/build";
import { toSourceWords } from "./speakable/map";
import type { SpeakableText } from "./speakable/types";
import type { MappedWord, SpeechResult } from "./types";
import { voiceLabel, wordAtSpoken } from "./voices";
```

with:

```ts
import { identitySpeakable } from "./speakable/build";
import type { SpeakableText } from "./speakable/types";
import { buildTimeline, nextSentence, previousSentence, wordAt, wordAtSpokenOffset } from "./timeline";
import type { SpeechResult, Timeline } from "./types";
import { voiceLabel } from "./voices";
```

Edit 2 of 11. Replace:

```ts
/** Timed words with charStart/charEnd in *source* coordinates. */
let words: MappedWord[] = [];
/** Indices of words that matched the speakable text but have no source characters. */
let noSource = new Set<number>();
/** Index of the first word of each sentence (see sentences.ts). */
let starts: number[] = [];
/** The same words positioned in the speakable text (identical across voices); used to keep the place on voice switch. */
let spokenWords: MappedWord[] = [];
```

with:

```ts
/** A timeline with no words, for when nothing is loaded. */
const EMPTY_TIMELINE = buildTimeline(identitySpeakable(""), { text: "", words: [] });
/** The loaded sample's words, placed on its speakable and source texts, with sentence starts. */
let timeline: Timeline = EMPTY_TIMELINE;
```

Edit 3 of 11. Replace:

```ts
  words.forEach((word, i) => {
    if (word.charStart < 0) return;
    if (last && word.charStart < last.end) {
      // Same source range as the previous word, e.g. spoken "N", "P", "M" all → "npm".
      if (word.charEnd > last.end) {
        last.span.textContent += text.slice(last.end, word.charEnd);
        last.end = word.charEnd;
        pos = word.charEnd;
      }
      spans.set(i, last.span);
      return;
    }
    textBox.append(text.slice(pos, word.charStart));
    const span = document.createElement("span");
    span.textContent = text.slice(word.charStart, word.charEnd);
    span.dataset.word = String(i); // first word of this span, for click-to-seek
    textBox.append(span);
    spans.set(i, span);
    last = { end: word.charEnd, span };
    pos = word.charEnd;
  });
  textBox.append(text.slice(pos));

  const unmapped = words.flatMap((w, i) => (w.charStart < 0 ? [{ ...w, noSource: noSource.has(i) }] : []));
```

with:

```ts
  const { words } = timeline;
  words.forEach(({ source }, i) => {
    if (!source) return;
    if (last && source.start < last.end) {
      // Same source range as the previous word, e.g. spoken "N", "P", "M" all → "npm".
      if (source.end > last.end) {
        last.span.textContent += text.slice(last.end, source.end);
        last.end = source.end;
        pos = source.end;
      }
      spans.set(i, last.span);
      return;
    }
    textBox.append(text.slice(pos, source.start));
    const span = document.createElement("span");
    span.textContent = text.slice(source.start, source.end);
    span.dataset.word = String(i); // first word of this span, for click-to-seek
    textBox.append(span);
    spans.set(i, span);
    last = { end: source.end, span };
    pos = source.end;
  });
  textBox.append(text.slice(pos));

  // A word with a spoken range but no source range was placed only on inserted text.
  const unmapped = words.flatMap((w) => (w.source ? [] : [{ ...w, noSource: w.spoken !== null }]));
```

Edit 4 of 11. Replace:

```ts
  highlight(wordAt(words, audio.currentTime));
  frame = requestAnimationFrame(tick);
```

with:

```ts
  highlight(wordAt(timeline, audio.currentTime));
  frame = requestAnimationFrame(tick);
```

Edit 5 of 11. Replace:

```ts
  if (words.length === 0 || !words[index]) return;
  audio.currentTime = words[index].start;
  highlight(wordAt(words, audio.currentTime));
```

with:

```ts
  const word = timeline.words[index];
  if (!word) return;
  audio.currentTime = word.start;
  highlight(wordAt(timeline, audio.currentTime));
```

Edit 6 of 11. Replace:

```ts
  seekTo(previousSentence(starts, words, audio.currentTime));
```

with:

```ts
  seekTo(previousSentence(timeline, audio.currentTime));
```

Edit 7 of 11. Replace:

```ts
  const next = nextSentence(starts, words, audio.currentTime);
```

with:

```ts
  const next = nextSentence(timeline, audio.currentTime);
```

Edit 8 of 11. Replace:

```ts
  for (let i = wordAt(words, audio.currentTime); i >= 0; i--) {
    const offset = spokenWords[i]?.charStart ?? -1;
    if (offset >= 0) return { offset, playing: !audio.paused };
  }
```

with:

```ts
  for (let i = wordAt(timeline, audio.currentTime); i >= 0; i--) {
    const { spoken } = timeline.words[i];
    if (spoken) return { offset: spoken.start, playing: !audio.paused };
  }
```

Edit 9 of 11. Replace:

```ts
  words = [];
  noSource = new Set();
  starts = [];
  spokenWords = [];
```

with:

```ts
  timeline = EMPTY_TIMELINE;
```

Edit 10 of 11. Replace:

```ts
    const st = fetched ?? identitySpeakable(result.text);
    // generate.py trims its input, so compare trimmed text; word offsets are unaffected.
    if (st.speakable.trim() !== result.text.trim()) {
      throw new Error(
        `${name}.${voice}.json was not generated from ${name}.speakable.json. ` +
          `Run experiments/day3-timing/generate-all.sh.`,
      );
    }
    spokenWords = mapWords(st.speakable, result.words);
    const placed = toSourceWords(st, spokenWords);
    words = placed.words;
    starts = sentenceStarts(st.speakable, spokenWords); // after words, so a seek never sees starts alone
    noSource = new Set(placed.noSource);
```

with:

```ts
    const st = fetched ?? identitySpeakable(result.text);
    try {
      timeline = buildTimeline(st, result);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`${name}.${voice}.json: ${reason} Run experiments/day3-timing/generate-all.sh.`);
    }
```

Edit 11 of 11. Replace:

```ts
      const index = wordAtSpoken(spokenWords, resume.offset);
```

with:

```ts
      const index = wordAtSpokenOffset(timeline, resume.offset);
```

- [ ] **Step 2: Remove `wordAtSpoken` from `voices.ts`**

`wordAtSpokenOffset` replaces it, and its 4 test cases already live in `timeline.test.ts`. Replace the whole of `experiments/day3-timing/web/src/voices.ts` with:

```ts
const REGIONS: Readonly<Record<string, string>> = { a: "US", b: "UK" };
const GENDERS: Readonly<Record<string, string>> = { f: "female", m: "male" };

/** "bm_george" → "George (UK, male)"; ids that don't follow Kokoro's English pattern come back unchanged. */
export function voiceLabel(id: string): string {
  const match = /^([ab])([fm])_(\w+)$/.exec(id);
  if (!match) return id;
  const [, region, gender, name] = match;
  return `${name[0].toUpperCase()}${name.slice(1)} (${REGIONS[region]}, ${GENDERS[gender]})`;
}
```

Replace the whole of `experiments/day3-timing/web/src/voices.test.ts` with:

```ts
import { describe, expect, it } from "vitest";
import { voiceLabel } from "./voices";

describe("voiceLabel", () => {
  it("names US and UK, female and male voices", () => {
    expect(voiceLabel("af_heart")).toBe("Heart (US, female)");
    expect(voiceLabel("am_michael")).toBe("Michael (US, male)");
    expect(voiceLabel("bf_emma")).toBe("Emma (UK, female)");
    expect(voiceLabel("bm_george")).toBe("George (UK, male)");
  });

  it("returns other ids unchanged", () => {
    expect(voiceLabel("zf_xiaobei")).toBe("zf_xiaobei");
    expect(voiceLabel("custom")).toBe("custom");
  });
});
```

- [ ] **Step 3: Run tests, typecheck and a build**

```bash
cd experiments/day3-timing/web
grep -n 'spokenWords\|noSource = \|starts = \|MappedWord\|wordAtSpoken(' src/main.ts
npx vitest run
npx tsc --noEmit
node --input-type=module -e '
import { build } from "vite";
await build({ publicDir: false, logLevel: "warn", build: { outDir: "../out/.verify/vite-check", emptyOutDir: true } });
'
ls ../out/.verify/vite-check/assets
cd ../../..
```

Expected:
- `grep` prints nothing.
- `Tests  191 passed (191)`.
- `tsc` prints nothing.
- The build prints nothing, and `ls` shows one `index-*.js`.

The build goes through Vite's API with `publicDir: false` so that it doesn't copy the 140MB of audio. The Vite CLI has no option for this.

- [ ] **Step 4: Commit**

```bash
git add experiments/day3-timing/web/src/main.ts experiments/day3-timing/web/src/voices.ts experiments/day3-timing/web/src/voices.test.ts
git commit -m "refactor(day3): page reads one timeline instead of parallel word arrays"
```

---

### Task 3: Root npm workspace

The experiment's lockfile becomes the root lockfile, with every installed version unchanged. Do not delete the lockfile and re-resolve: that would bump about 25 tooling packages, and it hangs when the npm registry can't be reached.

**Files:**
- Create: `package.json`
- Move: `experiments/day3-timing/web/package-lock.json` → `package-lock.json`

- [ ] **Step 1: Keep a copy of the old lockfile to compare against**

```bash
cp experiments/day3-timing/web/package-lock.json experiments/day3-timing/out/.verify/old-lock.json
```

- [ ] **Step 2: Create the root `package.json`**

```json
{
  "name": "voisynk",
  "private": true,
  "workspaces": [
    "experiments/day3-timing/web"
  ],
  "scripts": {
    "test": "npm test --workspaces",
    "typecheck": "npm run typecheck --workspaces"
  }
}
```

- [ ] **Step 3: Move the lockfile to the root and convert it**

The old root entry (`""`) becomes the workspace entry, and a link entry points `node_modules/voisynk-day3-web` at the workspace.

```bash
git mv experiments/day3-timing/web/package-lock.json package-lock.json
node -e '
const fs = require("node:fs");
const lock = JSON.parse(fs.readFileSync("package-lock.json", "utf8"));
const { "": web, ...deps } = lock.packages;
lock.name = "voisynk";
delete lock.version;
lock.packages = {
  "": { name: "voisynk", workspaces: ["experiments/day3-timing/web"] },
  "experiments/day3-timing/web": web,
  [`node_modules/${web.name}`]: { resolved: "experiments/day3-timing/web", link: true },
  ...deps,
};
fs.writeFileSync("package-lock.json", JSON.stringify(lock, null, 2) + "\n");
'
```

- [ ] **Step 4: Install from the root**

```bash
rm -rf experiments/day3-timing/web/node_modules
npm install --offline
```

Expected: `added … packages` and `found 0 vulnerabilities`, within a few seconds. If it fails with `ENOTCACHED`, run `npm install --prefer-offline` instead.

Never interrupt a running `npm install`. When an install is killed, npm rolls back by deleting the `node_modules` it was building. If an install seems stuck, let it finish or fail on its own.

- [ ] **Step 5: Check that no package version changed**

```bash
node -e '
const old = require("./experiments/day3-timing/out/.verify/old-lock.json").packages;
const now = require("./package-lock.json").packages;
const versions = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => k.startsWith("node_modules/")).map(([k, v]) => [k, v.version]));
const a = versions(old), b = versions(now);
const diff = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
diff.forEach((k) => console.log(k, a[k], "->", b[k]));
console.log("differences:", diff.length);
'
```

Expected: only `differences: 0`. Link entries have no version, so they never count. Any other line means a version changed: stop and investigate.

- [ ] **Step 6: Run the root scripts**

```bash
npm test
npm run typecheck
```

Expected: `Tests  191 passed (191)`, and the typecheck exits 0.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json  # git mv already staged the lockfile move
git commit -m "build: root npm workspace with a single lockfile"
```

---

### Task 4: Create `@voisynk/core` and move the code into it

**Files:**
- Move: `experiments/day3-timing/web/src/speakable/` → `core/src/text/speakable/`
- Move: `experiments/day3-timing/web/src/sentences{,.test}.ts` → `core/src/text/`
- Move: `experiments/day3-timing/web/src/{align,lookup,seek,timeline}{,.test}.ts` and `types.ts` → `core/src/timing/`
- Create: `core/package.json`, `core/tsconfig.json`, `core/tsconfig.test.json`, `core/src/index.ts`, `core/fixtures/inputs/*`
- Create: `experiments/day3-timing/web/src/types.ts` (new, `SpeechResult` only)
- Modify: `core/src/timing/types.ts`, `core/src/text/sentences{,.test}.ts`, `core/src/text/speakable/{map.ts,build.test.ts,markdown.test.ts}`, `core/src/timing/timeline{,.test}.ts`
- Modify: `experiments/day3-timing/web/src/main.ts`, `experiments/day3-timing/web/scripts/prepare.ts`, `experiments/day3-timing/web/package.json`, `package.json`, `package-lock.json`

- [ ] **Step 1: Move the files with `git mv` (keeps their history)**

```bash
W=experiments/day3-timing/web
mkdir -p core/src/text core/src/timing core/fixtures/inputs
git mv $W/src/speakable core/src/text/speakable
git mv $W/src/sentences.ts $W/src/sentences.test.ts core/src/text/
git mv $W/src/align.ts $W/src/align.test.ts $W/src/lookup.ts $W/src/lookup.test.ts \
  $W/src/seek.ts $W/src/seek.test.ts $W/src/timeline.ts $W/src/timeline.test.ts $W/src/types.ts core/src/timing/
cp experiments/day3-timing/inputs/* core/fixtures/inputs/
ls $W/src
```

Expected: `ls` shows only `main.ts  voices.test.ts  voices.ts`.

- [ ] **Step 2: Fix import paths and fixture paths in the moved files**

Only these files change. Every other moved file stays byte-for-byte the same.

`core/src/text/sentences.ts`:

Edit 1 of 1. Replace:

```ts
from "./types"
```

with:

```ts
from "../timing/types"
```

`core/src/text/sentences.test.ts`:

Edit 1 of 2. Replace:

```ts
from "./types"
```

with:

```ts
from "../timing/types"
```

Edit 2 of 2. Replace:

```ts
"../../inputs/long.txt"
```

with:

```ts
"../../fixtures/inputs/long.txt"
```

`core/src/text/speakable/map.ts`:

Edit 1 of 1. Replace:

```ts
from "../types"
```

with:

```ts
from "../../timing/types"
```

`core/src/text/speakable/build.test.ts`:

Edit 1 of 1. Replace:

```ts
"../../../inputs/"
```

with:

```ts
"../../../fixtures/inputs/"
```

`core/src/text/speakable/markdown.test.ts`:

Edit 1 of 1. Replace:

```ts
"../../../inputs/"
```

with:

```ts
"../../../fixtures/inputs/"
```

`core/src/timing/timeline.ts`:

Edit 1 of 3. Replace:

```ts
from "./sentences"
```

with:

```ts
from "../text/sentences"
```

Edit 2 of 3. Replace:

```ts
from "./speakable/map"
```

with:

```ts
from "../text/speakable/map"
```

Edit 3 of 3. Replace:

```ts
from "./speakable/types"
```

with:

```ts
from "../text/speakable/types"
```

`core/src/timing/timeline.test.ts`:

Edit 1 of 5. Replace:

```ts
from "./sentences"
```

with:

```ts
from "../text/sentences"
```

Edit 2 of 5. Replace:

```ts
from "./speakable/build"
```

with:

```ts
from "../text/speakable/build"
```

Edit 3 of 5. Replace:

```ts
from "./speakable/map"
```

with:

```ts
from "../text/speakable/map"
```

Edit 4 of 5. Replace:

```ts
from "./speakable/types"
```

with:

```ts
from "../text/speakable/types"
```

Edit 5 of 5. Replace:

```ts
"../../inputs/"
```

with:

```ts
"../../fixtures/inputs/"
```

- [ ] **Step 3: Core's `types.ts` drops `SpeechResult`, and the experiment gets its own**

Replace the whole of `core/src/timing/types.ts` with this. It changes the import path and removes `SpeechResult`:

```ts
import type { SpeakableText } from "../text/speakable/types";

/** A single spoken word with its position on the audio timeline (seconds). */
export interface TimedWord {
  text: string;
  start: number;
  end: number;
}

/** A timed word placed onto the source text. charStart/charEnd are -1 when unmapped. */
export interface MappedWord extends TimedWord {
  charStart: number;
  /** Exclusive. */
  charEnd: number;
}

/** What Core needs from any speech engine: the exact text it spoke and the timed words. */
export interface SpeechTiming {
  text: string;
  words: readonly TimedWord[];
}

/** A range of characters. `end` is exclusive. */
export interface Range {
  start: number;
  end: number;
}

/** One timed word, placed on both the speakable text and the source text. */
export interface TimelineWord {
  /** The word as the engine reported it. */
  text: string;
  /** Seconds on the audio timeline. */
  start: number;
  end: number;
  /** Where the word sits in the speakable text. null: alignment could not place it. */
  spoken: Range | null;
  /** Where the word sits in the source text. null: unplaced, or placed only on inserted text. */
  source: Range | null;
}

/** Everything needed to follow one piece of speech through its text. */
export interface Timeline {
  speakable: SpeakableText;
  /** Same order and length as the engine's words. */
  words: TimelineWord[];
  /** Indices into `words` where sentences start, ascending. */
  sentenceStarts: number[];
}
```

Create `experiments/day3-timing/web/src/types.ts`:

```ts
import type { TimedWord } from "@voisynk/core";

/** What a speech engine produces. Written by speech/generate.py as JSON. */
export interface SpeechResult {
  /** Exact source text that was synthesized. */
  text: string;
  /** Audio file name, relative to the JSON file. */
  audio: string;
  sampleRate: number;
  words: TimedWord[];
}
```

- [ ] **Step 4: Create the Core package files**

`core/package.json`. The dependency ranges are copied from the experiment:

```json
{
  "name": "@voisynk/core",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc -p tsconfig.json && tsc -p tsconfig.test.json"
  },
  "dependencies": {
    "decode-named-character-reference": "^1.3.0",
    "mdast-util-from-markdown": "^2.1.0",
    "mdast-util-gfm": "^3.1.0",
    "micromark-extension-gfm": "^3.0.0"
  },
  "devDependencies": {
    "@types/mdast": "^4.0.4",
    "@types/node": "^26.6.4",
    "typescript": "^7.0.2",
    "vitest": "^5.0.3"
  }
}
```

`core/tsconfig.json` checks the source with no DOM and no Node types, which enforces "Core does not know the platform":

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022"],
    "types": [],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true
  },
  "include": ["src"],
  "exclude": ["src/**/*.test.ts"]
}
```

`core/tsconfig.test.json` lets test files use `node:fs` to read fixtures:

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "types": ["node"]
  },
  "include": ["src"],
  "exclude": []
}
```

`core/src/index.ts`, the whole public API:

```ts
// The public API of @voisynk/core. Anything not exported here is internal and may change.

// Text: rewrite source text into what a speech engine should say, with a map back.
export type { Segment, SpeakableText } from "./text/speakable/types";
export type { SourceFormat } from "./text/speakable/build";
export { identitySpeakable, toSpeakable } from "./text/speakable/build";
export { findViolation } from "./text/speakable/invariants";

// Timing: follow timed speech through the speakable and source texts.
export type { Range, SpeechTiming, TimedWord, Timeline, TimelineWord } from "./timing/types";
export {
  buildTimeline,
  nextSentence,
  previousSentence,
  RESTART_THRESHOLD,
  wordAt,
  wordAtSpokenOffset,
} from "./timing/timeline";
```

- [ ] **Step 5: Point the experiment at `@voisynk/core`**

`experiments/day3-timing/web/src/main.ts`:

Edit 1 of 1. Replace:

```ts
import { identitySpeakable } from "./speakable/build";
import type { SpeakableText } from "./speakable/types";
import { buildTimeline, nextSentence, previousSentence, wordAt, wordAtSpokenOffset } from "./timeline";
import type { SpeechResult, Timeline } from "./types";
```

with:

```ts
import {
  buildTimeline,
  identitySpeakable,
  nextSentence,
  previousSentence,
  type SpeakableText,
  type Timeline,
  wordAt,
  wordAtSpokenOffset,
} from "@voisynk/core";
import type { SpeechResult } from "./types";
```

`experiments/day3-timing/web/scripts/prepare.ts`:

Edit 1 of 1. Replace:

```ts
import { toSpeakable } from "../src/speakable/build";
import { findViolation } from "../src/speakable/invariants";
```

with:

```ts
import { findViolation, toSpeakable } from "@voisynk/core";
```

Replace the whole of `experiments/day3-timing/web/package.json` with this. The Markdown dependencies and `@types/mdast` move to Core:

```json
{
  "name": "voisynk-day3-web",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "test": "vitest run",
    "typecheck": "tsc --noEmit",
    "speakable": "tsx scripts/prepare.ts"
  },
  "devDependencies": {
    "@types/node": "^26.6.4",
    "tsx": "^4.23.15",
    "typescript": "^7.0.2",
    "vite": "^8.3.2",
    "vitest": "^5.0.3"
  },
  "dependencies": {
    "@voisynk/core": "*"
  }
}
```

Replace the whole of the root `package.json` with this, which adds `core` to `workspaces`:

```json
{
  "name": "voisynk",
  "private": true,
  "workspaces": [
    "core",
    "experiments/day3-timing/web"
  ],
  "scripts": {
    "test": "npm test --workspaces",
    "typecheck": "npm run typecheck --workspaces"
  }
}
```

- [ ] **Step 6: Install and check that no version changed**

```bash
npm install --offline
ls -l node_modules/@voisynk
node -e '
const old = require("./experiments/day3-timing/out/.verify/old-lock.json").packages;
const now = require("./package-lock.json").packages;
const versions = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => k.startsWith("node_modules/")).map(([k, v]) => [k, v.version]));
const a = versions(old), b = versions(now);
const diff = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
diff.forEach((k) => console.log(k, a[k], "->", b[k]));
console.log("differences:", diff.length);
'
```

Expected:
- `ls` shows `core -> ../../core` (a symlink).
- The version check prints only `differences: 0`.

- [ ] **Step 7: Run all tests and typechecks**

```bash
npm test
npm run typecheck
```

Expected:
- Core: `Test Files  13 passed (13)`, `Tests  189 passed (189)`.
- Experiment: `Test Files  1 passed (1)`, `Tests  2 passed (2)`.
- Both typechecks exit 0. Core's runs `tsc -p tsconfig.json && tsc -p tsconfig.test.json`.

- [ ] **Step 8: Check that the platform guard really fails**

Temporarily add a line that uses the DOM and Node to a Core source file, check that the typecheck fails, then restore the file:

```bash
cd core
echo 'export const probe = () => [document.title, process.cwd()];' >> src/timing/lookup.ts
npx tsc -p tsconfig.json; echo "exit $?"
git checkout -- src/timing/lookup.ts
npx tsc -p tsconfig.json && echo CLEAN
cd ..
```

Expected: errors `Cannot find name 'document'` and `Cannot find name 'process'`, then `exit 1` (TypeScript 7 exits 1 on type errors), then `CLEAN`.

Note: `git checkout --` restores from the index, which already holds the moved file. Run `git status` and confirm `lookup.ts` shows only as a rename.

- [ ] **Step 9: Check that the page still builds**

```bash
cd experiments/day3-timing/web
node --input-type=module -e '
import { build } from "vite";
await build({ publicDir: false, logLevel: "warn", build: { outDir: "../out/.verify/vite-check", emptyOutDir: true } });
'
grep -l 'Speech timing was generated' ../out/.verify/vite-check/assets/*.js
cd ../../..
```

Expected: the build prints nothing, and `grep` prints one `../out/.verify/vite-check/assets/index-*.js` path. That means Core's source was bundled through the workspace link.

- [ ] **Step 10: Commit**

```bash
git add -A core experiments/day3-timing/web package.json package-lock.json
git status --short
git commit -m "feat(core): @voisynk/core text and timing library; experiment imports it"
```

Before committing, check `git status --short`. It must show:
- renames (`R`) for every moved file
- `A` for the new Core files and the 7 fixtures
- `M` for `main.ts`, `prepare.ts`, the two `package.json`s and `package-lock.json`
- `A` for the experiment's new `src/types.ts` (git may instead show it as `M`, paired with an `R` for the move)

Nothing under `experiments/day3-timing/out/` or any `node_modules/` may appear.

---

### Task 5: Prove nothing changed, and record it

**Files:**
- Create (gitignored): `experiments/day3-timing/out/.verify/counts-after.ts`
- Modify: `experiments/day3-timing/FINDINGS.md`

- [ ] **Step 1: Speakable output is byte-identical**

```bash
cd experiments/day3-timing/web
for f in ../inputs/*.txt ../inputs/*.md; do npm run --silent speakable -- "$f" >/dev/null || echo "FAILED $f"; done
for f in ../out/.verify/before/*.speakable.json; do cmp -s "$f" "../out/$(basename "$f")" || echo "DIFF $f"; done
diff -r ../out/.verify/before/speakable ../out/speakable && echo "SPEAKABLE BYTE-IDENTICAL"
cd ../../..
```

Expected: only `SPEAKABLE BYTE-IDENTICAL`. There must be no `FAILED` or `DIFF` lines.

- [ ] **Step 2: Timeline ranges are identical on the real Kokoro output**

Create `experiments/day3-timing/out/.verify/counts-after.ts`. It prints the same format as `counts-before.ts`, but uses `buildTimeline` from `@voisynk/core`:

```ts
// Throwaway: per sample and voice, word counts plus a digest of every range, using @voisynk/core.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { buildTimeline, type Range } from "@voisynk/core";

const OUT = new URL("../", import.meta.url);
const read = (name: string) => JSON.parse(readFileSync(new URL(name, OUT), "utf8"));
const range = (r: Range | null) => (r ? [r.start, r.end] : null);
for (const file of readdirSync(OUT).filter((f) => /^\w+\.\w+_\w+\.json$/.test(f)).sort()) {
  const timeline = buildTimeline(read(`${file.split(".")[0]}.speakable.json`), read(file));
  const { words, sentenceStarts } = timeline;
  const digest = createHash("sha256")
    .update(JSON.stringify([words.map((w) => range(w.spoken)), words.map((w) => range(w.source)), sentenceStarts]))
    .digest("hex")
    .slice(0, 12);
  const unplaced = words.filter((w) => !w.spoken).length;
  const noSource = words.filter((w) => w.spoken && !w.source).length;
  console.log(`${file} words=${words.length} unplaced=${unplaced} noSource=${noSource} sentences=${sentenceStarts.length} ${digest}`);
}
```

```bash
cd experiments/day3-timing/web
npx tsx ../out/.verify/counts-after.ts > ../out/.verify/counts-after.txt
diff ../out/.verify/counts-before.txt ../out/.verify/counts-after.txt && echo "COUNTS AND DIGESTS IDENTICAL"
cd ../../..
```

Expected: `COUNTS AND DIGESTS IDENTICAL`, across 42 lines.

- [ ] **Step 3: Record the move in FINDINGS §8**

In `experiments/day3-timing/FINDINGS.md`, replace:

```markdown
- **New, under Text Processing:** a **speakable-text layer** with source-range mapping is required for technical text (code, file names, URLs, symbols). Built and validated in §7a. It should move into `core/text/` with the next Core work.
```

with:

```markdown
- **New, under Text Processing:** a **speakable-text layer** with source-range mapping is required for technical text (code, file names, URLs, symbols). Built and validated in §7a. It should move into `core/text/` with the next Core work.
  - **Done (2026-10-13):** the speakable layer and sentences now live in `core/src/text/`, and word mapping, lookup and seeking in `core/src/timing/`, as the `@voisynk/core` package. The page uses Core's `buildTimeline` facade. The speakable output for all 7 inputs is byte-identical, and the word ranges for all 42 sample × voice files are identical.
```

```bash
git add experiments/day3-timing/FINDINGS.md
git commit -m "docs(day3): note that the text and timing code moved to core"
```

- [ ] **Step 4: The user listens (manual)**

```bash
npm run dev -w experiments/day3-timing/web
```

Open the printed URL in Chrome. Ask the user to check:
- word highlighting stays in sync on `long`, `code`, `readme` and `complex`
- clicking a word jumps there and plays
- ⏮/⏭ and ←/→ skip by sentence; ⏮ restarts the sentence after 1s
- Space plays and pauses
- switching voices mid-sentence keeps the place and the play/pause state
- speed changes work
- the "unmapped words" list says `none` for every sample

Report what the user says. If anything differs from before, stop and debug with superpowers:systematic-debugging before going further.
