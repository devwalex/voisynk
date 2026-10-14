# Core: Text and Timing Library

> Status: Approved design
> Date: 2026-10-13
> Core sub-project 1 of 4. Builds on the Day 3 experiment (`experiments/day3-timing/`), whose text and timing code is validated by 172 tests and by listening.

## Goal

Start the real `core/` package. Move the experiment's pure text and timing logic into it, add a small public API on top, and make the experiment use Core instead of keeping its own copy.

## The four Core sub-projects

| # | Sub-project | Summary |
| --- | --- | --- |
| **1** | **Text and timing library (this spec)** | Speakable text, sentences, word mapping, time → word, sentence seeking. Pure functions, no I/O. |
| 2 | Reader | A state machine that runs on any platform: play, pause, resume, stop, seek and speed; current word and sentence; events. It drives audio through a port. |
| 3 | Speech engine boundary | A `SpeechEngine` interface, plus a live Kokoro adapter running as a local Python process. Handles chunking for long text. |
| 4 | Desktop app | Tauri + React. Meets the MVP success criterion. |

Each one gets its own spec → plan → build cycle, in this order.

## Decisions

| Decision | Choice |
| --- | --- |
| The experiment after the move | **It imports from `core/`.** Its own copies of the moved modules are deleted. The page stays as the listening harness for Core changes. |
| Packaging | **npm workspaces, Core used as TypeScript source.** No build step. `exports` points at `src/index.ts`. |
| Public API | **Existing internals move unchanged, with a thin facade on top.** The facade is `buildTimeline` → `Timeline`, plus query functions. Internals aren't exported. |
| API style | Plain data plus functions, not classes. A `Timeline` is serializable. |
| Behavior | **No behavior changes.** The issues deferred in FINDINGS stay deferred. |

## Layout

```text
voisynk/
├── package.json            # NEW: private, workspaces: ["core", "experiments/day3-timing/web"]
├── package-lock.json       # NEW: the single lockfile (replaces web/package-lock.json)
├── core/
│   ├── package.json        # "@voisynk/core", type: module, exports → ./src/index.ts
│   ├── tsconfig.json       # source only: lib ["ES2022"], types []: no DOM, no Node
│   ├── tsconfig.test.json  # extends it; adds Node types; includes *.test.ts
│   ├── fixtures/inputs/    # copies of the 7 experiment inputs, used by tests
│   └── src/
│       ├── index.ts        # the public API, nothing else
│       ├── text/
│       │   ├── speakable/  # blocks, build, builder, code, detectors, invariants, lexicon,
│       │   │               # map, markdown, markdownText, scan, types (+ tests)
│       │   └── sentences.ts (+ test)
│       └── timing/
│           ├── types.ts    # TimedWord, MappedWord, Range, SpeechTiming, TimelineWord, Timeline
│           ├── align.ts, lookup.ts, seek.ts (+ tests)
│           └── timeline.ts # NEW: the facade (+ test)
└── experiments/day3-timing/web/
    ├── package.json        # adds "@voisynk/core"; drops the Markdown deps and @types/mdast
    ├── scripts/prepare.ts  # imports from @voisynk/core
    └── src/
        ├── main.ts         # uses the facade
        └── voices.ts       # voiceLabel only (+ its 2 tests)
```

- **Files move with `git mv`**, so `git log --follow` keeps their history. Their code is unchanged except for import paths.
- **`MappedWord` stays internal.** `align.ts`, `sentences.ts` and `speakable/map.ts` still use it. It moves from the experiment's `types.ts` into `core/src/timing/types.ts`. `SpeechResult` stays in the experiment, because it describes the experiment's JSON file format.
- **Core's tsconfig leaves out the DOM and Node libraries.** That enforces architecture Rule 2 ("Core does not know the platform") at compile time. `Intl.Segmenter` is part of ES2022 and still works.
  - Three tests (`sentences`, `speakable/build`, `speakable/markdown`) read sample files with `node:fs`.
  - Tests therefore get a second config, `tsconfig.test.json`, which adds Node types and is used only for `*.test.ts`.
  - Core's `typecheck` script runs both configs: `tsc -p tsconfig.json && tsc -p tsconfig.test.json`.
- **Test fixtures belong to Core.** The 7 files in `experiments/day3-timing/inputs/` are copied into `core/fixtures/inputs/`, and Core's tests read only from there. That way Core never depends on the experiment's folder. The experiment keeps its own `inputs/` for `generate-all.sh`.
- **Dependencies:** `mdast-util-from-markdown`, `mdast-util-gfm`, `micromark-extension-gfm` and `decode-named-character-reference` move to Core's `dependencies`. `@types/mdast` moves to Core's `devDependencies`. Core also gets its own `typescript`, `vitest` and `@types/node` (for test files only) dev dependencies, at the same versions the experiment uses. The existing lockfile becomes the root lockfile, so every installed version stays exactly the same. The experiment keeps Vite, tsx, Vitest, TypeScript and `@types/node`.
- **`voiceLabel` stays in the experiment.** It parses Kokoro voice IDs, so it belongs in the Kokoro adapter (sub-project 3), not in Core.
- **Root scripts:**
  - `npm test`: `npm test --workspaces`
  - `npm run typecheck`: `npm run typecheck --workspaces`
  - The page is still started with `npm run dev -w experiments/day3-timing/web`.

## Public API

`core/src/index.ts` exports exactly this:

```ts
// Text
export type { SpeakableText, Segment } from "./text/speakable/types";
export type { SourceFormat } from "./text/speakable/build";
export { toSpeakable, identitySpeakable } from "./text/speakable/build";
export { findViolation } from "./text/speakable/invariants";

// Timing
export type { TimedWord, SpeechTiming, Range, TimelineWord, Timeline } from "./timing/types";
export {
  buildTimeline,
  wordAt,
  previousSentence,
  nextSentence,
  wordAtSpokenOffset,
  RESTART_THRESHOLD,
} from "./timing/timeline";
```

`toSpeakable` keeps its current name and signature: `toSpeakable(source, { format? }) → SpeakableText`.

### New types

```ts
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

export interface Timeline {
  speakable: SpeakableText;
  /** Same order and length as the engine's words. */
  words: TimelineWord[];
  /** Indices into `words` where sentences start, ascending. */
  sentenceStarts: number[];
}
```

**Why `SpeechTiming` and not `SpeechResult`:** how Core represents audio is a sub-project 3 decision. `buildTimeline` only needs the text and the words. Any experiment `SpeechResult` already fits `SpeechTiming`, so the loaded JSON can be passed straight in.

**The two kinds of null.** These keep the experiment's two highlight styles:

| `spoken` | `source` | Meaning | Old experiment state |
| --- | --- | --- | --- |
| null | null | Alignment could not place the word | `charStart === -1` after `mapWords` |
| Range | null | Placed, but only on inserted speakable text | the index is in `noSource` |
| Range | Range | Normal | |

### `buildTimeline(speakable: SpeakableText, timing: SpeechTiming): Timeline`

1. If `timing.text.trim() !== speakable.speakable.trim()`, throw an `Error` with this message: `Speech timing was generated from different text than this speakable text.` Speech engines may trim their input, and trimming doesn't affect word offsets.
2. `mapped = mapWords(speakable.speakable, timing.words)`
3. `placed = toSourceWords(speakable, mapped)`
4. `sentenceStarts = sentenceStarts(speakable.speakable, mapped)`
5. Build each `words[i]`:
   - `text`, `start` and `end` come from `timing.words[i]`.
   - `spoken` is `mapped[i]`'s range, or `null` when `charStart < 0`.
   - `source` is `placed.words[i]`'s range, or `null` when `charStart < 0`.

It throws nothing else.

### Queries

Each one is a thin wrapper around existing code:

| Function | Returns | Behavior |
| --- | --- | --- |
| `wordAt(timeline, time)` | word index, or −1 | `lookup.wordAt(timeline.words, time)` |
| `previousSentence(timeline, time)` | word index | `seek.previousSentence(timeline.sentenceStarts, timeline.words, time)` |
| `nextSentence(timeline, time)` | word index, or `null` | `seek.nextSentence(timeline.sentenceStarts, timeline.words, time)` |
| `wordAtSpokenOffset(timeline, offset)` | word index, or −1 | First word with `spoken !== null && spoken.start >= offset`. Replaces `voices.wordAtSpoken`. |

`RESTART_THRESHOLD` is re-exported from `seek.ts` unchanged.

### Not exported

`mapWords`, `normalize`, `toSourceWords`, `toSourceRange`, `sentenceStarts`, the detectors, the lexicon, `SpeakableBuilder`, and the code-block and Markdown internals. Core's own modules and tests still use them. Keeping them out of `index.ts` means they can change later without breaking anyone who uses Core.

## Experiment changes

- **`main.ts`:**
  - One `timeline: Timeline` replaces `spokenWords`, `words`, `noSource` and `starts`. When nothing is loaded it holds an empty timeline (`EMPTY_TIMELINE`), so call sites need no null checks.
  - Loading calls `buildTimeline(st, result)`. If it throws, the page shows the error message plus the existing hint: "Run experiments/day3-timing/generate-all.sh."
  - Rendering uses `word.source` for highlight ranges. It applies the "unmapped" style when `spoken === null`, and the "no source" style when `spoken !== null && source === null`.
  - `currentResume()` walks back from `wordAt(timeline, t)` to the first word with a `spoken` range and uses `spoken.start`.
  - Seeking, sentence skipping and voice switching call the facade queries.
  - The UI and behavior don't change.
- **`scripts/prepare.ts`:** imports `toSpeakable` and `findViolation` from `@voisynk/core`. The output files and their format don't change.
- **`voices.ts`:** keeps `voiceLabel` only. The `wordAtSpoken` tests become `wordAtSpokenOffset` tests in Core.
- **`types.ts`:** keeps `SpeechResult` and imports `TimedWord` from `@voisynk/core`. `MappedWord` moves to Core, as described above.
- **`FINDINGS.md` §8:** add a note that the speakable layer and the timing code now live in `core/`.

## Testing

- **Moved tests:** 166 tests move with their modules. They must pass with only two kinds of change: import paths, and the fixture URL in the three tests that read inputs, which now points at `core/fixtures/inputs/`.
- **`voiceLabel`:** its 2 tests stay in the experiment.
- **`wordAtSpokenOffset`:** the 4 `wordAtSpoken` cases move to `timeline.test.ts`, rewritten against `Timeline` and keeping the same scenarios.
- **New `timeline.test.ts`:**
  - Each word carries both ranges, for prose and for a technical piece (for example `users.json`).
  - An unplaced word has `spoken` and `source` both `null`.
  - A word placed only on inserted text has `spoken` set and `source` `null`.
  - The mismatch error is thrown for different text, and isn't thrown when the texts differ only by surrounding whitespace.
  - `sentenceStarts` matches `sentenceStarts(speakable, mapWords(...))`.
  - Each query wrapper works, including on an empty timeline.
- **Equivalence test:**
  - Inputs: each file in `core/fixtures/inputs/`, run through `toSpeakable` (Markdown format for `.md`), plus synthetic timings (one `TimedWord` per whitespace-separated speakable token, with increasing times).
  - Check: `buildTimeline` gives the same ranges, nulls and sentence starts as the old hand-wired `mapWords → toSourceWords → sentenceStarts` pipeline.
  - Real Kokoro JSON is gitignored, so this test uses the synthetic timings.

## Verification (before calling it done)

1. `npm test` and `npm run typecheck` pass from the repo root. Core's source typecheck runs with no DOM lib and no Node types.
2. **Byte-identical speakable output.** Run `npm run speakable` on all 7 inputs before and after the change. Every `out/<name>.speakable.json` and `out/speakable/<name>.txt` must match byte for byte.
3. **Mapped-word counts match FINDINGS.** Use a throwaway script, not committed, run against the real `out/` JSON for every sample and voice. Every sample and voice must keep its current count of mapped words, for example readme 141/141 and code 163/163.
4. **The user listens.** In Chrome, check sync, click-to-seek, ⏮/⏭ and Space/←/→, switching voices mid-sentence, and speed.

## Working setup

- Implementation happens in a new worktree branched off `main`.
- The generated audio in `out/` (about 140MB, gitignored) gets copied from the existing `.worktrees/day3-timing-experiment` worktree instead of regenerated, which would take about 24 minutes.
- The old worktree stays as it is until the user decides what to do with it.

## Out of scope

- The Reader, playback and events (sub-project 2), the speech engine boundary (3), and the desktop app (4).
- The deferred speakable issues listed in FINDINGS §7a–§7e.
- Unbuilt speakable sub-projects: tables, verbosity, math and i18n.
- Publishing `@voisynk/core` to npm, or giving it a build step.
- Lint and format tooling.
