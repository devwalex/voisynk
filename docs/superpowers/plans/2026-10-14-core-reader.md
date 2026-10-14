# Core Reader Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the Reader to `@voisynk/core`. It covers playback, reading state and change notifications through an audio port. The Day 3 page then drives all playback through it, using an `<audio>` adapter.

**Architecture:**
1. A pure refactor that gives `text/` and `timing/` a shared leaf module, `words.ts`.
2. A `sentenceAt` helper.
3. The Reader's types and an in-memory fake audio port.
4. `createReader`, built test-first against the fake.
5. In the experiment, an `HTMLAudioElement` adapter.
6. The page rewritten around the Reader.

Each commit leaves the tests and typecheck passing.

**Tech Stack:** TypeScript 7 (strict), Vitest 5, Vite 8, npm workspaces (npm 11, Node 24).

**Spec:** `docs/superpowers/specs/2026-10-14-core-reader-design.md`

**Commits:** use the messages given. Do **not** add a `Co-Authored-By` trailer or any other attribution.

**Every code block in this plan was run in a prototype.** Each commit's tests and typecheck were checked on their own. Edits are exact "Replace … with …" pairs, and each `Replace` text appears exactly once in its file.

**npm safety:** this sandbox may have no registry access. Install with `--offline`. Never interrupt a running `npm install` or `npm ci`: npm rolls back by deleting `node_modules`.

---

## File map

| File | Task | Responsibility |
| --- | --- | --- |
| `core/src/words.ts` | 1 | NEW leaf module: `TimedWord`, `MappedWord` and `Range`. It imports nothing. |
| `core/src/timing/types.ts` and the imports in 12 files | 1 | Use `../words`. After this, `text/` no longer imports `timing/`. |
| `core/src/timing/timeline.ts` (+ test) | 2 | `sentenceAt(timeline, wordIndex)`. Internal; not exported from `index.ts`. |
| `core/src/reader/types.ts` | 3 | `AudioSource`, `AudioEvent`, `AudioPort`, `ReaderStatus`, `ReaderState` and `Reader`. |
| `core/src/reader/fakeAudio.ts` (+ test) | 3 | An in-memory `AudioPort` for tests: a manual clock, loads settled by hand, and a call log. Not exported. |
| `core/src/reader/reader.ts` (+ test) | 4 | `createReader(audio)`. |
| `core/src/index.ts` | 1, 4 | Re-points the word types (Task 1); exports the Reader (Task 4). |
| `experiments/day3-timing/web/src/htmlAudio.ts` | 5 | `createHtmlAudio(el): AudioPort`. |
| `experiments/day3-timing/web/src/main.ts` | 6 | Fetches and renders. Every playback control goes through the Reader. |
| `experiments/day3-timing/FINDINGS.md` | 7 | Records that TECHNICAL_DECISION §10–§12 are built, and the snapshots-not-events change. |

---

### Task 0: Worktree

No commit.

- [ ] **Step 1: Create the worktree and install**

From `/Users/usmansalami/projects/voisynk`:

```bash
git worktree add .worktrees/core-reader -b feature/core-reader main
cd .worktrees/core-reader
npm ci --offline
npm test
npm run typecheck
```

Expected: the install ends with `found 0 vulnerabilities`. Tests report `Tests  189 passed (189)` for Core and `Tests  2 passed (2)` for the experiment. The typecheck exits 0.

- [ ] **Step 2: Copy the generated audio, for the listening check**

```bash
cp -R ../day3-timing-experiment/experiments/day3-timing/out experiments/day3-timing/out
ls experiments/day3-timing/out/*_*.json | wc -l
```

Expected: `42`.

All later paths are relative to the worktree root.

---

### Task 1: Shared word types in `core/src/words.ts`

This is a pure refactor: only where types live, and the imports. No test changes beyond import paths.

**Files:**
- Create: `core/src/words.ts`
- Modify: `core/src/timing/types.ts`, `core/src/index.ts`
- Modify (imports only):
  - `core/src/timing/{align,lookup,seek,timeline}.ts`
  - `core/src/timing/{align,lookup,seek,timeline}.test.ts`
  - `core/src/text/sentences.ts` and `sentences.test.ts`
  - `core/src/text/speakable/map.ts`

- [ ] **Step 1: Create `core/src/words.ts`**

```ts
// Word types shared by text/ and timing/. This module imports nothing, so dependencies stay one-way.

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

/** A range of characters. `end` is exclusive. */
export interface Range {
  start: number;
  end: number;
}
```

- [ ] **Step 2: Remove the moved types from `core/src/timing/types.ts`**

Edit 1 of 3. Replace:

```ts
import type { SpeakableText } from "../text/speakable/types";
```

with:

```ts
import type { SpeakableText } from "../text/speakable/types";
import type { Range, TimedWord } from "../words";
```

Edit 2 of 3. Delete this block, together with the blank line that follows it:

```ts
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
```

Edit 3 of 3. Delete this block, together with the blank line that follows it:

```ts
/** A range of characters. `end` is exclusive. */
export interface Range {
  start: number;
  end: number;
}
```

- [ ] **Step 3: Re-point the imports**

Each of these is one exact replacement:

`core/src/timing/lookup.ts`:

Replace:

```ts
import type { TimedWord } from "./types";
```

with:

```ts
import type { TimedWord } from "../words";
```

`core/src/timing/lookup.test.ts`:

Replace:

```ts
import type { TimedWord } from "./types";
```

with:

```ts
import type { TimedWord } from "../words";
```

`core/src/timing/seek.ts`:

Replace:

```ts
import type { TimedWord } from "./types";
```

with:

```ts
import type { TimedWord } from "../words";
```

`core/src/timing/seek.test.ts`:

Replace:

```ts
import type { TimedWord } from "./types";
```

with:

```ts
import type { TimedWord } from "../words";
```

`core/src/timing/align.test.ts`:

Replace:

```ts
import type { TimedWord } from "./types";
```

with:

```ts
import type { TimedWord } from "../words";
```

`core/src/timing/timeline.test.ts`:

Replace:

```ts
import type { TimedWord } from "./types";
```

with:

```ts
import type { TimedWord } from "../words";
```

`core/src/timing/align.ts`:

Replace:

```ts
import type { MappedWord, TimedWord } from "./types";
```

with:

```ts
import type { MappedWord, TimedWord } from "../words";
```

`core/src/timing/timeline.ts`:

Replace:

```ts
import type { MappedWord, Range, SpeechTiming, Timeline } from "./types";
```

with:

```ts
import type { MappedWord, Range } from "../words";
import type { SpeechTiming, Timeline } from "./types";
```

`core/src/text/sentences.ts`:

Replace:

```ts
import type { MappedWord } from "../timing/types";
```

with:

```ts
import type { MappedWord } from "../words";
```

`core/src/text/sentences.test.ts`:

Replace:

```ts
import type { MappedWord } from "../timing/types";
```

with:

```ts
import type { MappedWord } from "../words";
```

`core/src/text/speakable/map.ts`:

Replace:

```ts
import type { MappedWord } from "../../timing/types";
```

with:

```ts
import type { MappedWord } from "../../words";
```

`core/src/index.ts`:

Replace:

```ts
export type { Range, SpeechTiming, TimedWord, Timeline, TimelineWord } from "./timing/types";
```

with:

```ts
export type { Range, TimedWord } from "./words";
export type { SpeechTiming, Timeline, TimelineWord } from "./timing/types";
```

- [ ] **Step 4: Check that `text/` no longer imports `timing/`, and run everything**

```bash
grep -rn "timing" core/src/text || echo "text/ does not import timing/"
npm test
npm run typecheck
```

Expected:
- `text/ does not import timing/`
- Tests: Core `189 passed (189)`, experiment `2 passed (2)`. These are unchanged counts.
- The typecheck exits 0.

- [ ] **Step 5: Commit**

```bash
git add core/src
git commit -m "refactor(core): shared word types in words.ts so text/ no longer imports timing/"
```

---

### Task 2: `sentenceAt`

**Files:**
- Modify: `core/src/timing/timeline.ts`
- Test: `core/src/timing/timeline.test.ts`

- [ ] **Step 1: Write the failing tests**

In `core/src/timing/timeline.test.ts`:

Replace:

```ts
  RESTART_THRESHOLD,
  wordAt,
```

with:

```ts
  RESTART_THRESHOLD,
  sentenceAt,
  wordAt,
```

Then append to the end of the file:

```ts

describe("sentenceAt", () => {
  // Sentences start at words 0, 1 and 3.
  const timeline = prose("One. Two three. Four.", "One.", "Two", "three.", "Four.");

  it("finds the sentence holding a word", () => {
    expect([0, 1, 2, 3].map((i) => sentenceAt(timeline, i))).toEqual([0, 1, 1, 2]);
  });

  it("returns -1 for no word or no sentences", () => {
    expect(sentenceAt(timeline, -1)).toBe(-1);
    expect(sentenceAt(prose(""), 0)).toBe(-1);
  });
});
```

- [ ] **Step 2: Run them to make sure they fail**

```bash
npx vitest run --root core src/timing/timeline.test.ts
```

Expected: FAIL. Both `sentenceAt` tests fail with `TypeError: sentenceAt is not a function`.

- [ ] **Step 3: Implement**

Append to the end of `core/src/timing/timeline.ts`:

```ts

/** Index into `sentenceStarts` of the sentence holding word `wordIndex`, or -1 for no word or no sentences. */
export function sentenceAt(timeline: Timeline, wordIndex: number): number {
  const starts = timeline.sentenceStarts;
  let lo = 0;
  let hi = starts.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= wordIndex) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}
```

- [ ] **Step 4: Run the tests to make sure they pass**

```bash
npx vitest run --root core src/timing/timeline.test.ts
npm test
npm run typecheck
```

Expected: `Tests  25 passed (25)` for the file. Then Core `191 passed (191)` and the experiment `2 passed (2)`. The typecheck exits 0.

- [ ] **Step 5: Commit**

```bash
git add core/src/timing/timeline.ts core/src/timing/timeline.test.ts
git commit -m "feat(core): sentenceAt finds the sentence holding a word"
```

---

### Task 3: Reader types and a fake audio port

**Files:**
- Create: `core/src/reader/types.ts`, `core/src/reader/fakeAudio.ts`
- Test: `core/src/reader/fakeAudio.test.ts`

- [ ] **Step 1: Create the types**

`core/src/reader/types.ts`:

```ts
import type { Timeline } from "../timing/types";

/** Something the audio adapter can load: a URL today. Sub-project 3 may widen this. */
export type AudioSource = string;

/** What the audio adapter reports. */
export type AudioEvent =
  | { type: "playing" }
  | { type: "paused" }
  | { type: "ended" }
  /** Fired only while playing, at the adapter's frame rate. */
  | { type: "tick" }
  /** A failure during playback (not during load or play, which reject instead). */
  | { type: "error"; message: string };

/**
 * The audio a Reader drives. Implemented per platform, e.g. around an HTMLAudioElement.
 * Events may arrive during a call (e.g. "playing" inside play()) or later; the Reader handles both.
 */
export interface AudioPort {
  /**
   * Stops any current audio and its ticks, resets the position to 0, and loads `source`.
   * Resolves once it can play; rejects with an Error on failure. May or may not emit "paused".
   * If a newer load starts first, this one must still settle, usually by rejecting (e.g. with an AbortError).
   */
  load(source: AudioSource): Promise<void>;
  /** A no-op when already playing. Rejects only on real failures; interruptions (a pause or load before play settles) resolve quietly. */
  play(): Promise<void>;
  /** A no-op, with no event, when already paused. */
  pause(): void;
  /** Moves to `seconds` of media time. Does not fire "tick". */
  seek(seconds: number): void;
  /** Media time in seconds, unaffected by the rate. Must answer synchronously. */
  currentTime(): number;
  setRate(rate: number): void;
  /** Returns an unsubscribe function. */
  onEvent(listener: (event: AudioEvent) => void): () => void;
}

/**
 * - "empty": nothing loaded. "loading": audio on its way.
 * - "stopped": loaded and not playing, at the beginning with no current word.
 * - "playing".
 * - "paused": loaded and not playing, somewhere after the beginning (after a pause or a seek).
 * - "ended": the audio played to its end; play() starts again from the beginning.
 */
export type ReaderStatus = "empty" | "loading" | "stopped" | "playing" | "paused" | "ended";

/** An immutable snapshot of a Reader. A new snapshot is made only when a field changes. */
export interface ReaderState {
  readonly status: ReaderStatus;
  /** The loaded (or loading) timeline; null when empty. */
  readonly timeline: Timeline | null;
  /** Index into timeline.words, or -1. */
  readonly currentWord: number;
  /** Index into timeline.sentenceStarts of the sentence holding currentWord, or -1. */
  readonly currentSentence: number;
  /** Playback rate. Kept across load and replace. Starts at 1. */
  readonly speed: number;
  /** Message of the most recent failure, or null. */
  readonly error: string | null;
}

/**
 * Plays one timeline's audio and tracks the reading position. See the Reader spec for exact behavior.
 * seekToWord and the sentence skips do nothing while the status is "empty" or "loading". During a replace,
 * play, pause and stop decide how the new speech starts; otherwise they too do nothing while loading.
 * setSpeed always applies, and the speed is kept across loads.
 */
export interface Reader {
  getState(): ReaderState;
  /**
   * Calls `listener` with each new snapshot (not with the current one). Returns an unsubscribe function.
   * Listeners must not throw: an exception propagates to whatever caused the change.
   */
  subscribe(listener: (state: ReaderState) => void): () => void;
  /** Current audio time in seconds (0 when empty). Not part of the state, so ticks don't spam listeners. */
  currentTime(): number;

  /** Load from the beginning, stopped. Never rejects: failures land in `error`. Resolves once the audio load settles, even if a newer load superseded it. */
  load(timeline: Timeline, source: AudioSource): Promise<void>;
  /** Load new speech for the same text, keeping the place and play/pause. Never rejects; resolves like `load`. */
  replace(timeline: Timeline, source: AudioSource): Promise<void>;
  /** Play or resume; from "ended", start again from the beginning. A failure lands in `error`. */
  play(): void;
  /** Pause; the status becomes "paused" when the audio reports it. */
  pause(): void;
  /** Pause and rewind to the beginning. */
  stop(): void;
  /** Jump to word `index` and highlight it; unless playing, the status becomes "paused". Does nothing for an index out of range. */
  seekToWord(index: number): void;
  /** Go back a sentence, or restart the current one when more than RESTART_THRESHOLD seconds into it. */
  previousSentence(): void;
  /** Skip to the next sentence; does nothing in the last one. */
  nextSentence(): void;
  /** Throws RangeError unless `rate` is a finite number above 0. */
  setSpeed(rate: number): void;
  /** Release the audio. Later commands do nothing, and getState() keeps the last snapshot (possibly "loading"). */
  dispose(): void;
}
```

- [ ] **Step 2: Write the failing tests for the fake**

`core/src/reader/fakeAudio.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { createFakeAudio } from "./fakeAudio";
import type { AudioEvent } from "./types";

function recorded() {
  const audio = createFakeAudio();
  const events: AudioEvent["type"][] = [];
  audio.onEvent((event) => events.push(event.type));
  return { audio, events };
}

describe("createFakeAudio", () => {
  it("settles a load only when the test says so", async () => {
    const { audio } = recorded();
    let done = false;
    const loading = audio.load("a.wav").then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    audio.resolveLoad("a.wav");
    await loading;
    expect(done).toBe(true);
    expect(() => audio.resolveLoad("a.wav")).toThrow("no pending load of a.wav");
  });

  it("rejects a load with the given message", async () => {
    const { audio } = recorded();
    const loading = audio.load("a.wav");
    audio.rejectLoad("a.wav", "404");
    await expect(loading).rejects.toThrow("404");
  });

  it("keeps two pending loads of the same source apart, oldest first", async () => {
    const { audio } = recorded();
    const settled: string[] = [];
    const first = audio.load("a.wav").then(() => settled.push("first"));
    const second = audio.load("a.wav").then(() => settled.push("second"));
    audio.resolveLoad("a.wav");
    await first;
    expect(settled).toEqual(["first"]);
    audio.resolveLoad("a.wav");
    await second;
    expect(settled).toEqual(["first", "second"]);
  });

  it("plays, ticks only while playing, pauses, and ends like Chrome", async () => {
    const { audio, events } = recorded();
    audio.advance(1);
    await audio.play();
    audio.advance(0.5);
    expect(audio.currentTime()).toBe(1.5);
    audio.pause();
    audio.advance(1);
    await audio.play();
    audio.end();
    expect(events).toEqual(["playing", "tick", "paused", "playing", "paused", "ended"]);
    expect(audio.playing).toBe(false);
  });

  it("doesn't repeat playing or paused events", async () => {
    const { audio, events } = recorded();
    await audio.play();
    await audio.play();
    audio.pause();
    audio.pause();
    expect(events).toEqual(["playing", "paused"]);
  });

  it("seeks without ticking", async () => {
    const { audio, events } = recorded();
    await audio.play();
    audio.seek(2);
    expect(audio.currentTime()).toBe(2);
    expect(events).toEqual(["playing"]);
  });

  it("stops playing and rewinds when a new load starts", async () => {
    const { audio, events } = recorded();
    await audio.play();
    audio.seek(3);
    void audio.load("b.wav");
    expect(events).toEqual(["playing", "paused"]);
    expect(audio.currentTime()).toBe(0);
  });

  it("keeps its playing flag in step with emitted events", async () => {
    const { audio, events } = recorded();
    await audio.play();
    audio.emit({ type: "paused" }); // e.g. an OS media key
    audio.advance(1); // no tick: not playing any more
    await audio.play(); // plays again, so "playing" is reported again
    expect(events).toEqual(["playing", "paused", "playing"]);
  });

  it("fails the next play once when asked, however play is called", async () => {
    const { audio, events } = recorded();
    audio.failNextPlay = new Error("blocked");
    const { play } = audio;
    await expect(play()).rejects.toThrow("blocked");
    expect(audio.failNextPlay).toBeNull();
    await audio.play();
    expect(events).toEqual(["playing"]);
  });

  it("stops calling a listener once it unsubscribes", async () => {
    const audio = createFakeAudio();
    const events: string[] = [];
    const unsubscribe = audio.onEvent((event) => events.push(event.type));
    await audio.play();
    unsubscribe();
    audio.pause();
    expect(events).toEqual(["playing"]);
  });

  it("logs every call", async () => {
    const { audio } = recorded();
    void audio.load("a.wav");
    await audio.play();
    audio.seek(1.5);
    audio.setRate(2);
    audio.pause();
    expect(audio.calls).toEqual(["load a.wav", "play", "seek 1.5", "rate 2", "pause"]);
  });
});
```

- [ ] **Step 3: Run them to make sure they fail**

```bash
npx vitest run --root core src/reader/fakeAudio.test.ts
```

Expected: FAIL with `Error: Cannot find module './fakeAudio' imported from …/fakeAudio.test.ts`.

- [ ] **Step 4: Write the fake**

`core/src/reader/fakeAudio.ts`:

```ts
import type { AudioEvent, AudioPort, AudioSource } from "./types";

/** An in-memory AudioPort for tests. Time moves only on `advance`; loads settle only when the test says so. */
export interface FakeAudio extends AudioPort {
  /** Every call made to the port, in order, e.g. "load a.wav", "play", "seek 1.5", "rate 2". */
  readonly calls: string[];
  /** Whether audio is currently playing. */
  readonly playing: boolean;
  /** When set, the next play() rejects with this error (and is then cleared). */
  failNextPlay: Error | null;
  /** Move time forward; fires "tick" while playing. */
  advance(seconds: number): void;
  /** Resolve the oldest pending load of `source`. */
  resolveLoad(source: AudioSource): void;
  /** Reject the oldest pending load of `source` with an Error carrying `message`. */
  rejectLoad(source: AudioSource, message: string): void;
  /** Reach the end of the audio the way Chrome does: "paused" (if playing), then "ended". */
  end(): void;
  /** Fire any event, as the platform would (e.g. an OS media key pausing playback). Keeps `playing` in step. */
  emit(event: AudioEvent): void;
}

export function createFakeAudio(): FakeAudio {
  const listeners = new Set<(event: AudioEvent) => void>();
  /** Loads not yet settled, oldest first. A source may appear more than once. */
  const pending: { source: AudioSource; resolve(): void; reject(err: Error): void }[] = [];
  const calls: string[] = [];
  let playing = false;
  let time = 0;
  let failNextPlay: Error | null = null;

  const emit = (event: AudioEvent) => {
    for (const listener of [...listeners]) listener(event);
  };
  const stopPlaying = () => {
    if (!playing) return;
    playing = false;
    emit({ type: "paused" });
  };
  const settle = (source: AudioSource) => {
    const index = pending.findIndex((load) => load.source === source);
    if (index < 0) throw new Error(`no pending load of ${source}`);
    return pending.splice(index, 1)[0];
  };

  return {
    calls,
    get playing() {
      return playing;
    },
    get failNextPlay() {
      return failNextPlay;
    },
    set failNextPlay(error) {
      failNextPlay = error;
    },
    load(source) {
      calls.push(`load ${source}`);
      stopPlaying();
      time = 0;
      return new Promise<void>((resolve, reject) => pending.push({ source, resolve, reject }));
    },
    play() {
      calls.push("play");
      const failure = failNextPlay;
      if (failure) {
        failNextPlay = null;
        return Promise.reject(failure);
      }
      if (!playing) {
        playing = true;
        emit({ type: "playing" });
      }
      return Promise.resolve();
    },
    pause() {
      calls.push("pause");
      stopPlaying();
    },
    seek(seconds) {
      calls.push(`seek ${seconds}`);
      time = seconds;
    },
    currentTime: () => time,
    setRate(rate) {
      calls.push(`rate ${rate}`);
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    advance(seconds) {
      time += seconds;
      if (playing) emit({ type: "tick" });
    },
    resolveLoad: (source) => settle(source).resolve(),
    rejectLoad: (source, message) => settle(source).reject(new Error(message)),
    end() {
      stopPlaying();
      emit({ type: "ended" });
    },
    emit(event) {
      if (event.type === "playing") playing = true;
      else if (event.type === "paused" || event.type === "ended") playing = false;
      emit(event);
    },
  };
}
```

- [ ] **Step 5: Run the tests to make sure they pass**

```bash
npx vitest run --root core src/reader/fakeAudio.test.ts
npm test
npm run typecheck
```

Expected: `Tests  11 passed (11)` for the file, then Core `202 passed (202)` and the experiment `2 passed (2)`. The typecheck exits 0. Core's source typecheck has no DOM or Node types, and it covers `fakeAudio.ts` too.

- [ ] **Step 6: Commit**

```bash
git add core/src/reader
git commit -m "feat(core): Reader types and an in-memory fake audio port for tests"
```

---

### Task 4: `createReader`, exported

**Files:**
- Create: `core/src/reader/reader.ts`
- Test: `core/src/reader/reader.test.ts`
- Modify: `core/src/index.ts`

- [ ] **Step 1: Write the failing tests**

`core/src/reader/reader.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { identitySpeakable } from "../text/speakable/build";
import { buildTimeline } from "../timing/timeline";
import type { Timeline } from "../timing/types";
import { createFakeAudio } from "./fakeAudio";
import { createReader } from "./reader";
import type { ReaderState } from "./types";

/** Prose read as written; word i plays from i to i + 0.5 seconds. */
function timelineOf(text: string, ...words: string[]): Timeline {
  return buildTimeline(identitySpeakable(text), {
    text,
    words: words.map((word, i) => ({ text: word, start: i, end: i + 0.5 })),
  });
}

// Sentences start at words 0, 1 and 3.
const STORY = timelineOf("One. Two three. Four.", "One.", "Two", "three.", "Four.");

/** A Reader with STORY loaded (stopped), plus every snapshot it publishes from then on. */
async function loadedReader(timeline: Timeline = STORY) {
  const audio = createFakeAudio();
  const reader = createReader(audio);
  const loading = reader.load(timeline, "a.wav");
  audio.resolveLoad("a.wav");
  await loading;
  const seen: ReaderState[] = [];
  reader.subscribe((state) => seen.push(state));
  return { audio, reader, seen };
}

/** Let promise callbacks (such as a rejected play) run. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("a new Reader", () => {
  it("starts empty", () => {
    const reader = createReader(createFakeAudio());
    expect(reader.getState()).toEqual({
      status: "empty",
      timeline: null,
      currentWord: -1,
      currentSentence: -1,
      speed: 1,
      error: null,
    });
    expect(Object.isFrozen(reader.getState())).toBe(true);
    expect(reader.currentTime()).toBe(0);
  });

  it("ignores playback commands while empty", () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    reader.play();
    reader.pause();
    reader.stop();
    reader.seekToWord(0);
    reader.previousSentence();
    reader.nextSentence();
    expect(audio.calls).toEqual([]);
    expect(reader.getState().status).toBe("empty");
  });
});

describe("load", () => {
  it("goes from loading to stopped and applies the speed", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const seen: ReaderState[] = [];
    reader.subscribe((state) => seen.push(state));
    const loading = reader.load(STORY, "a.wav");
    expect(reader.getState()).toMatchObject({ status: "loading", timeline: STORY });
    audio.resolveLoad("a.wav");
    await loading;
    expect(seen.map((s) => s.status)).toEqual(["loading", "stopped"]);
    expect(audio.calls).toEqual(["load a.wav", "rate 1"]);
  });

  it("ignores commands while loading", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    void reader.load(STORY, "a.wav");
    reader.play();
    reader.seekToWord(1);
    expect(audio.calls).toEqual(["load a.wav"]);
  });

  it("ignores a playing event that arrives while loading", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    void reader.load(STORY, "a.wav");
    audio.emit({ type: "playing" }); // e.g. from a play() just before the load
    expect(reader.getState().status).toBe("loading");
  });

  it("ends up empty with an error when the audio fails to load", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const loading = reader.load(STORY, "a.wav");
    audio.rejectLoad("a.wav", "Could not load audio: a.wav");
    await loading;
    expect(reader.getState()).toMatchObject({
      status: "empty",
      timeline: null,
      error: "Could not load audio: a.wav",
    });
  });

  it("lets the newest load win when an older one finishes last", async () => {
    const other = timelineOf("Other.", "Other.");
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const first = reader.load(STORY, "a.wav");
    const second = reader.load(other, "b.wav");
    audio.resolveLoad("b.wav");
    await second;
    audio.resolveLoad("a.wav");
    await first;
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: other });
  });

  it("stays loading when an older load finishes first", async () => {
    const other = timelineOf("Other.", "Other.");
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const first = reader.load(STORY, "a.wav");
    void reader.load(other, "b.wav");
    audio.resolveLoad("a.wav");
    await first;
    expect(reader.getState()).toMatchObject({ status: "loading", timeline: other });
  });

  it("ignores a failure of an older load", async () => {
    const other = timelineOf("Other.", "Other.");
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const first = reader.load(STORY, "a.wav");
    const second = reader.load(other, "b.wav");
    audio.rejectLoad("a.wav", "gone");
    audio.resolveLoad("b.wav");
    await Promise.all([first, second]);
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: other, error: null });
  });
});

describe("playing", () => {
  it("follows the audio's playing and paused events", async () => {
    const { reader, seen } = await loadedReader();
    reader.play();
    reader.pause();
    expect(seen.map((s) => s.status)).toEqual(["playing", "paused"]);
  });

  it("moves the current word and sentence on ticks, notifying only on change", async () => {
    const { audio, reader, seen } = await loadedReader();
    reader.play();
    audio.advance(0.2); // word 0
    audio.advance(0.2); // still word 0: no new snapshot
    audio.advance(0.7); // t = 1.1: word 1, sentence 1
    expect(seen.map((s) => [s.status, s.currentWord, s.currentSentence])).toEqual([
      ["playing", -1, -1],
      ["playing", 0, 0],
      ["playing", 1, 1],
    ]);
    expect(reader.currentTime()).toBeCloseTo(1.1);
  });

  it("ignores ticks unless playing", async () => {
    const { audio, reader } = await loadedReader();
    audio.seek(2.2); // the audio moved, but the Reader isn't playing (e.g. an adapter still ticking after a load)
    audio.emit({ type: "tick" });
    expect(reader.getState().currentWord).toBe(-1);
  });

  it("records a failed play as an error and keeps the status", async () => {
    const { audio, reader } = await loadedReader();
    audio.failNextPlay = new Error("NotAllowedError: autoplay blocked");
    reader.play();
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", error: "NotAllowedError: autoplay blocked" });
    reader.play();
    expect(reader.getState()).toMatchObject({ status: "playing", error: null });
  });

  it("follows a pause that came from outside, such as an OS media key", async () => {
    const { audio, reader } = await loadedReader();
    reader.play();
    audio.emit({ type: "paused" });
    expect(reader.getState().status).toBe("paused");
  });

  it("records a playback error and pauses", async () => {
    const { audio, reader } = await loadedReader();
    reader.play();
    audio.emit({ type: "error", message: "decode failed" });
    expect(reader.getState()).toMatchObject({ status: "paused", error: "decode failed" });
  });

  it("records a playback error without changing the status when not playing", async () => {
    const { audio, reader } = await loadedReader();
    audio.emit({ type: "error", message: "decode failed" });
    expect(reader.getState()).toMatchObject({ status: "stopped", error: "decode failed" });
  });

  it("ignores a play failure that arrives after a newer load", async () => {
    const { audio, reader } = await loadedReader();
    audio.failNextPlay = new Error("NotAllowedError: autoplay blocked");
    reader.play();
    const loading = reader.load(STORY, "b.wav"); // before the rejection arrives
    audio.resolveLoad("b.wav");
    await loading;
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", error: null });
  });

  it("ignores a play failure that arrives after dispose", async () => {
    const { audio, reader } = await loadedReader();
    audio.failNextPlay = new Error("NotAllowedError: autoplay blocked");
    reader.play();
    reader.dispose();
    await flush();
    expect(reader.getState().error).toBeNull();
  });

  it("falls back to the error's name when its message is empty", async () => {
    const { audio, reader } = await loadedReader();
    audio.failNextPlay = Object.assign(new Error(""), { name: "NotAllowedError" });
    reader.play();
    await flush();
    expect(reader.getState().error).toBe("NotAllowedError");
  });
});

describe("stop and end", () => {
  it("stops: rewinds, clears the word and stays stopped after the paused event", async () => {
    const { audio, reader, seen } = await loadedReader();
    reader.play();
    audio.advance(1.2);
    reader.stop();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: -1, currentSentence: -1 });
    expect(seen.map((s) => s.status)).toEqual(["playing", "playing", "stopped"]);
    expect(audio.calls.slice(-2)).toEqual(["pause", "seek 0"]);
  });

  it("keeps the last word when the audio ends, and starts over on play", async () => {
    const { audio, reader, seen } = await loadedReader();
    reader.play();
    audio.advance(3.2);
    audio.end();
    expect(reader.getState()).toMatchObject({ status: "ended", currentWord: 3, currentSentence: 2 });
    const before = seen.length;
    reader.play();
    expect(audio.calls.slice(-2)).toEqual(["seek 0", "play"]);
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: -1, currentSentence: -1 });
    // One snapshot for the rewind, one for "playing".
    expect(seen.slice(before).map((s) => [s.status, s.currentWord])).toEqual([
      ["ended", -1],
      ["playing", -1],
    ]);
  });

  it("keeps a seek made after the end: play continues from there", async () => {
    const { audio, reader } = await loadedReader();
    reader.play();
    audio.advance(3.2);
    audio.end();
    reader.seekToWord(1); // e.g. clicking a word after the end
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: 1 });
    reader.play();
    expect(audio.calls.slice(-2)).toEqual(["seek 1", "play"]);
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: 1 });
  });

  it("ignores an ended event while empty", () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    audio.emit({ type: "ended" });
    expect(reader.getState().status).toBe("empty");
  });
});

describe("seeking", () => {
  it("jumps to a word and highlights it while not playing, and is then paused there", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(2);
    expect(audio.calls.at(-1)).toBe("seek 2");
    // "stopped" means at the beginning; anywhere else is "paused".
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: 2, currentSentence: 1 });
  });

  it("keeps playing when seeking while playing", async () => {
    const { reader } = await loadedReader();
    reader.play();
    reader.seekToWord(2);
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: 2 });
  });

  it("ignores a word that doesn't exist", async () => {
    const { audio, reader } = await loadedReader();
    const before = audio.calls.length;
    reader.seekToWord(4);
    reader.seekToWord(-1);
    expect(audio.calls.length).toBe(before);
  });

  it("skips to the next sentence, and not past the last one", async () => {
    const { audio, reader } = await loadedReader();
    reader.nextSentence(); // t = 0 → word 1
    expect(reader.getState().currentWord).toBe(1);
    reader.nextSentence(); // t = 1 → word 3
    expect(reader.getState().currentWord).toBe(3);
    const before = audio.calls.length;
    reader.nextSentence(); // last sentence: nothing
    expect(audio.calls.length).toBe(before);
  });

  it("goes back a sentence near a sentence start, and restarts the sentence later on", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(3); // t = 3: the start of the last sentence
    reader.previousSentence();
    expect(reader.getState().currentWord).toBe(1);
    reader.play();
    audio.advance(1.5); // t = 2.5: 1.5s into the sentence that starts at word 1
    reader.previousSentence();
    expect(reader.getState().currentWord).toBe(1);
    expect(audio.currentTime()).toBe(1);
  });
});

describe("speed", () => {
  it("sets the audio rate and keeps it across loads", async () => {
    const { audio, reader } = await loadedReader();
    reader.setSpeed(1.5);
    expect(reader.getState().speed).toBe(1.5);
    const loading = reader.load(STORY, "b.wav");
    audio.resolveLoad("b.wav");
    await loading;
    expect(audio.calls.slice(-3)).toEqual(["rate 1.5", "load b.wav", "rate 1.5"]);
    expect(reader.getState().speed).toBe(1.5);
  });

  it("rejects a speed that isn't a number above 0", async () => {
    const { reader } = await loadedReader();
    for (const rate of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => reader.setSpeed(rate)).toThrow(RangeError);
    }
    expect(reader.getState().speed).toBe(1);
  });
});

describe("replace", () => {
  // The same text as STORY, but every word is 0.5s later (a slower voice).
  const SLOWER = buildTimeline(identitySpeakable("One. Two three. Four."), {
    text: "One. Two three. Four.",
    words: ["One.", "Two", "three.", "Four."].map((text, i) => ({ text, start: i + 0.5, end: i + 1 })),
  });

  async function replaced(reader: ReturnType<typeof createReader>, audio: ReturnType<typeof createFakeAudio>) {
    const replacing = reader.replace(SLOWER, "b.wav");
    audio.resolveLoad("b.wav");
    await replacing;
  }

  it("keeps the place while paused", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(2);
    await replaced(reader, audio);
    expect(reader.getState()).toMatchObject({ status: "paused", timeline: SLOWER, currentWord: 2 });
    expect(audio.currentTime()).toBe(2.5);
  });

  it("keeps the place and keeps playing", async () => {
    const { audio, reader } = await loadedReader();
    reader.play();
    audio.advance(1.2); // word 1
    await replaced(reader, audio);
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: 1 });
    expect(audio.currentTime()).toBe(1.5);
  });

  it("starts from the beginning, still playing, when no word was reached yet", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const late = buildTimeline(identitySpeakable("Hi there."), {
      text: "Hi there.",
      words: [
        { text: "Hi", start: 1, end: 1.5 },
        { text: "there.", start: 2, end: 2.5 },
      ],
    });
    const loading = reader.load(late, "a.wav");
    audio.resolveLoad("a.wav");
    await loading;
    reader.play();
    audio.advance(0.5); // before the first word
    const replacing = reader.replace(late, "b.wav");
    audio.resolveLoad("b.wav");
    await replacing;
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: -1 });
    expect(audio.currentTime()).toBe(0);
  });

  it("returns to the original place after two quick replaces", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(2);
    const first = reader.replace(STORY, "b.wav");
    const second = reader.replace(SLOWER, "c.wav");
    audio.resolveLoad("b.wav");
    audio.resolveLoad("c.wav");
    await Promise.all([first, second]);
    expect(reader.getState()).toMatchObject({ timeline: SLOWER, currentWord: 2 });
    expect(audio.currentTime()).toBe(2.5);
  });

  it("returns to the original place when a third replace follows a stale one", async () => {
    // The real adapter rejects a superseded load at once, so the stale replace finishes before the next one starts.
    const { audio, reader } = await loadedReader();
    reader.seekToWord(2);
    const first = reader.replace(STORY, "b.wav");
    const second = reader.replace(SLOWER, "c.wav");
    audio.rejectLoad("b.wav", "AbortError");
    await first;
    const third = reader.replace(SLOWER, "d.wav");
    audio.resolveLoad("c.wav");
    audio.resolveLoad("d.wav");
    await Promise.all([second, third]);
    expect(reader.getState()).toMatchObject({ timeline: SLOWER, currentWord: 2 });
  });

  it("starts the new speech paused when paused during a replace", async () => {
    const { audio, reader } = await loadedReader();
    reader.play();
    audio.advance(1.2); // word 1
    const replacing = reader.replace(SLOWER, "b.wav");
    reader.pause();
    audio.resolveLoad("b.wav");
    await replacing;
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: 1 });
    expect(audio.playing).toBe(false);
  });

  it("starts the new speech stopped at the beginning when stopped during a replace", async () => {
    const { audio, reader } = await loadedReader();
    reader.play();
    audio.advance(1.2);
    const replacing = reader.replace(SLOWER, "b.wav");
    reader.stop();
    audio.resolveLoad("b.wav");
    await replacing;
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: -1 });
    expect(audio.currentTime()).toBe(0);
  });

  it("plays the new speech when play is pressed during a replace", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(2);
    const replacing = reader.replace(SLOWER, "b.wav");
    reader.play();
    audio.resolveLoad("b.wav");
    await replacing;
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: 2 });
  });

  it("keeps the place for a replace started from a listener during the previous one", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(2);
    let nested: Promise<void> | null = null;
    reader.subscribe((state) => {
      if (!nested && state.timeline === SLOWER && state.status === "stopped") nested = reader.replace(STORY, "c.wav");
    });
    const outer = reader.replace(SLOWER, "b.wav");
    audio.resolveLoad("b.wav");
    await outer;
    const third = reader.replace(SLOWER, "d.wav"); // must still find the original place
    audio.resolveLoad("c.wav");
    audio.resolveLoad("d.wav");
    await Promise.all([nested, third]);
    expect(reader.getState()).toMatchObject({ timeline: SLOWER, currentWord: 2 });
  });

  it("acts like load when nothing is loaded", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const replacing = reader.replace(STORY, "a.wav");
    audio.resolveLoad("a.wav");
    await replacing;
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: STORY, currentWord: -1 });
  });

  it("acts like load while an ordinary load is still in progress", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    void reader.load(STORY, "a.wav");
    const replacing = reader.replace(SLOWER, "b.wav");
    audio.resolveLoad("b.wav");
    await replacing;
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: SLOWER, currentWord: -1 });
  });

  it("stays at the beginning when the new timeline can't place the old word", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(3);
    const short = timelineOf("One.", "One."); // offset 16 is past its last word
    const replacing = reader.replace(short, "b.wav");
    audio.resolveLoad("b.wav");
    await replacing;
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: short, currentWord: -1 });
  });

  it("ends up empty with an error when the new audio fails, and forgets the old place", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(2);
    const failing = reader.replace(SLOWER, "b.wav");
    audio.rejectLoad("b.wav", "Could not load audio: b.wav");
    await failing;
    expect(reader.getState()).toMatchObject({ status: "empty", error: "Could not load audio: b.wav" });
    const replacing = reader.replace(STORY, "c.wav"); // nothing loaded now: acts like load
    audio.resolveLoad("c.wav");
    await replacing;
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: -1 });
  });

  it("is overridden by a later ordinary load", async () => {
    const { audio, reader } = await loadedReader();
    reader.seekToWord(2);
    const replacing = reader.replace(SLOWER, "b.wav");
    const loading = reader.load(STORY, "c.wav");
    audio.resolveLoad("b.wav");
    audio.resolveLoad("c.wav");
    await Promise.all([replacing, loading]);
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: STORY, currentWord: -1 });
  });
});

describe("subscribe and dispose", () => {
  it("doesn't call a new listener until something changes, and unsubscribes", async () => {
    const { reader } = await loadedReader();
    const calls: ReaderState[] = [];
    const unsubscribe = reader.subscribe((state) => calls.push(state));
    expect(calls).toEqual([]);
    reader.seekToWord(1);
    unsubscribe();
    reader.seekToWord(2);
    expect(calls.map((s) => s.currentWord)).toEqual([1]);
  });

  it("doesn't call a listener unsubscribed, or disposed, during a notification", async () => {
    const { reader } = await loadedReader();
    const calls: string[] = [];
    let unsubscribeB = () => {};
    reader.subscribe(() => {
      calls.push("a");
      unsubscribeB();
    });
    unsubscribeB = reader.subscribe(() => calls.push("b"));
    reader.seekToWord(1);
    expect(calls).toEqual(["a"]);
    reader.subscribe(() => reader.dispose());
    reader.subscribe(() => calls.push("after dispose"));
    reader.seekToWord(2);
    expect(calls).toEqual(["a", "a"]);
  });

  it("publishes frozen snapshots", async () => {
    const { reader, seen } = await loadedReader();
    reader.seekToWord(1);
    expect(Object.isFrozen(seen[0])).toBe(true);
  });

  it("ignores pending loads, events and commands after dispose", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const seen: ReaderState[] = [];
    reader.subscribe((state) => seen.push(state));
    const loading = reader.load(STORY, "a.wav");
    reader.dispose();
    audio.resolveLoad("a.wav");
    await loading;
    audio.emit({ type: "playing" });
    reader.play();
    reader.setSpeed(2);
    expect(reader.getState().status).toBe("loading");
    expect(seen.map((s) => s.status)).toEqual(["loading"]);
    expect(audio.calls).toEqual(["load a.wav", "pause"]);
  });
});
```

- [ ] **Step 2: Run them to make sure they fail**

```bash
npx vitest run --root core src/reader/reader.test.ts
```

Expected: FAIL with `Error: Cannot find module './reader' imported from …/reader.test.ts`.

- [ ] **Step 3: Write the Reader**

`core/src/reader/reader.ts`:

```ts
import {
  nextSentence as nextSentenceStart,
  previousSentence as previousSentenceStart,
  sentenceAt,
  wordAt,
  wordAtSpokenOffset,
} from "../timing/timeline";
import type { Timeline } from "../timing/types";
import type { AudioEvent, AudioPort, AudioSource, Reader, ReaderState } from "./types";

const INITIAL: ReaderState = Object.freeze({
  status: "empty",
  timeline: null,
  currentWord: -1,
  currentSentence: -1,
  speed: 1,
  error: null,
});

/** Where `replace` returns to once the new speech has loaded. */
interface ResumePoint {
  /** Speakable offset of the word to return to, or null to start from the beginning. */
  offset: number | null;
  playing: boolean;
}

type LoadResult = "loaded" | "failed" | "stale";

function message(err: unknown): string {
  return err instanceof Error ? err.message || err.name : String(err);
}

export function createReader(audio: AudioPort): Reader {
  let state = INITIAL;
  const listeners = new Set<(state: ReaderState) => void>();
  /** Bumped by every load, replace and dispose; a load whose id is no longer current is stale. */
  let loadId = 0;
  /** Set while a `replace` is loading, so a second quick replace returns to the first one's place. */
  let pendingResume: ResumePoint | null = null;
  let disposed = false;

  function set(changes: Partial<ReaderState>): void {
    const next = { ...state, ...changes };
    const keys = Object.keys(next) as (keyof ReaderState)[];
    if (keys.every((key) => next[key] === state[key])) return;
    state = Object.freeze(next);
    // Pass the live `state`: if a listener changes the Reader, every listener's last call still sees the latest one.
    for (const listener of [...listeners]) {
      if (listeners.has(listener)) listener(state); // skip one unsubscribed (or disposed) during this notification
    }
  }

  /** The loaded timeline while its audio can be controlled; null when empty, loading or disposed. */
  function controllable(): Timeline | null {
    if (disposed || state.status === "empty" || state.status === "loading") return null;
    return state.timeline;
  }

  function moveTo(timeline: Timeline, word: number): void {
    set({ currentWord: word, currentSentence: sentenceAt(timeline, word) });
  }

  function onEvent(event: AudioEvent): void {
    switch (event.type) {
      case "playing":
        if (controllable()) set({ status: "playing" });
        break;
      case "paused":
        if (state.status === "playing") set({ status: "paused" });
        break;
      case "ended":
        if (controllable()) set({ status: "ended" });
        break;
      case "tick": {
        // Only while playing: an adapter may still tick briefly after a load or pause.
        const timeline = state.status === "playing" ? state.timeline : null;
        if (timeline) moveTo(timeline, wordAt(timeline, audio.currentTime()));
        break;
      }
      case "error":
        set({ error: event.message, status: state.status === "playing" ? "paused" : state.status });
        break;
    }
  }
  const unsubscribe = audio.onEvent(onEvent);

  async function loadAudio(timeline: Timeline, source: AudioSource): Promise<LoadResult> {
    const id = ++loadId;
    set({ status: "loading", timeline, currentWord: -1, currentSentence: -1, error: null });
    try {
      await audio.load(source);
    } catch (err) {
      if (id !== loadId) return "stale";
      set({ status: "empty", timeline: null, error: message(err) });
      return "failed";
    }
    if (id !== loadId) return "stale";
    audio.setRate(state.speed);
    set({ status: "stopped" });
    // A listener may have started a newer load during that notification.
    return id === loadId ? "loaded" : "stale";
  }

  /** The place to return to after `replace`: the last placed word at or before the playhead. */
  function resumePoint(timeline: Timeline): ResumePoint {
    const playing = state.status === "playing";
    for (let i = wordAt(timeline, audio.currentTime()); i >= 0; i--) {
      const { spoken } = timeline.words[i];
      if (spoken) return { offset: spoken.start, playing };
    }
    return { offset: null, playing };
  }

  async function load(timeline: Timeline, source: AudioSource): Promise<void> {
    if (disposed) return;
    pendingResume = null;
    await loadAudio(timeline, source);
  }

  async function replace(timeline: Timeline, source: AudioSource): Promise<void> {
    if (disposed) return;
    let resume = pendingResume;
    if (!resume) {
      const current = controllable();
      // Nothing playable yet (empty, or an ordinary load in progress): there is no place to keep.
      if (!current) return load(timeline, source);
      resume = resumePoint(current);
    }
    pendingResume = resume;
    const result = await loadAudio(timeline, source);
    if (result === "stale") return;
    pendingResume = null;
    if (result === "failed") return;
    if (resume.offset !== null) {
      const index = wordAtSpokenOffset(timeline, resume.offset);
      if (index >= 0) seekToWord(index);
    }
    if (resume.playing) play();
  }

  function play(): void {
    if (!controllable()) {
      // During a replace: play once the new speech is ready.
      if (pendingResume) pendingResume.playing = true;
      return;
    }
    if (state.status === "ended") {
      audio.seek(0);
      set({ currentWord: -1, currentSentence: -1, error: null });
    } else {
      set({ error: null });
    }
    const id = loadId;
    audio.play().catch((err: unknown) => {
      // A failure that arrives after a newer load (or dispose) belongs to audio that is gone.
      if (id === loadId) set({ error: message(err) });
    });
  }

  function pause(): void {
    if (controllable()) audio.pause();
    else if (pendingResume) pendingResume.playing = false; // during a replace: start the new speech paused
  }

  function stop(): void {
    if (!controllable()) {
      // During a replace: start the new speech stopped, at the beginning.
      if (pendingResume) {
        pendingResume.offset = null;
        pendingResume.playing = false;
      }
      return;
    }
    // Set "stopped" first so the "paused" event that follows doesn't overwrite it.
    set({ status: "stopped", currentWord: -1, currentSentence: -1 });
    audio.pause();
    audio.seek(0);
  }

  function seekToWord(index: number): void {
    const timeline = controllable();
    const word = timeline?.words[index];
    if (!timeline || !word) return;
    audio.seek(word.start);
    const at = wordAt(timeline, word.start);
    // Unless playing, the audio is now paused at the word: "stopped" means at the beginning, and leaving
    // "ended" here makes a later play() continue from the seek instead of starting over.
    set({
      status: state.status === "playing" ? "playing" : "paused",
      currentWord: at,
      currentSentence: sentenceAt(timeline, at),
    });
  }

  function previousSentence(): void {
    const timeline = controllable();
    if (timeline) seekToWord(previousSentenceStart(timeline, audio.currentTime()));
  }

  function nextSentence(): void {
    const timeline = controllable();
    if (!timeline) return;
    const next = nextSentenceStart(timeline, audio.currentTime());
    if (next !== null) seekToWord(next);
  }

  function setSpeed(rate: number): void {
    if (!Number.isFinite(rate) || rate <= 0) throw new RangeError(`Speed must be a number above 0, got ${rate}.`);
    if (disposed) return;
    audio.setRate(rate);
    set({ speed: rate });
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    loadId++;
    pendingResume = null;
    unsubscribe();
    audio.pause();
    listeners.clear();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    currentTime: () => (state.status === "empty" ? 0 : audio.currentTime()),
    load,
    replace,
    play,
    pause,
    stop,
    seekToWord,
    previousSentence,
    nextSentence,
    setSpeed,
    dispose,
  };
}
```

- [ ] **Step 4: Run the tests to make sure they pass**

```bash
npx vitest run --root core src/reader/reader.test.ts
```

Expected: `Tests  48 passed (48)`.

- [ ] **Step 5: Export the Reader**

Append to the end of `core/src/index.ts`:

```ts

// Reader: play one timeline's audio through an AudioPort and track the reading position.
export type { AudioEvent, AudioPort, AudioSource, Reader, ReaderState, ReaderStatus } from "./reader/types";
export { createReader } from "./reader/reader";
```

- [ ] **Step 6: Run everything**

```bash
npm test
npm run typecheck
```

Expected: Core `250 passed (250)` across 15 files, and the experiment `2 passed (2)`. The typecheck exits 0.

- [ ] **Step 7: Commit**

```bash
git add core/src/reader/reader.ts core/src/reader/reader.test.ts core/src/index.ts
git commit -m "feat(core): createReader plays a timeline through an AudioPort and tracks the reading position"
```

---

### Task 5: `<audio>` adapter (experiment)

**Files:**
- Create: `experiments/day3-timing/web/src/htmlAudio.ts`

There's no unit test, because it is DOM code. It is checked by the typecheck now, and by the build and listening in Tasks 6–7.

- [ ] **Step 1: Write the adapter**

`experiments/day3-timing/web/src/htmlAudio.ts`:

```ts
import type { AudioEvent, AudioPort } from "@voisynk/core";

/**
 * An AudioPort around an <audio> element. Ticks come from requestAnimationFrame while playing, so they
 * pause in hidden tabs; that only delays the highlight, which catches up on the next frame.
 * Moves to interfaces/browser/ with the desktop app.
 */
export function createHtmlAudio(el: HTMLAudioElement): AudioPort {
  // load() waits for metadata, which preload="none" would never fetch.
  el.preload = "auto";
  const listeners = new Set<(event: AudioEvent) => void>();
  const emit = (event: AudioEvent) => {
    for (const listener of [...listeners]) listener(event);
  };
  let frame = 0;
  /** True once the current source has loaded, so a later element error is a playback failure. */
  let loaded = false;
  /** Settles the in-flight load, if any, when a newer load replaces it. */
  let cancelLoad: (() => void) | null = null;

  const tick = () => {
    // Schedule first, so a listener that pauses or loads during this tick cancels the right frame.
    frame = requestAnimationFrame(tick);
    emit({ type: "tick" });
  };
  const stopTicking = () => cancelAnimationFrame(frame);
  /** The element's own description of its current error, if any. */
  const detail = () => (el.error?.message ? ` (${el.error.message})` : "");
  el.addEventListener("play", () => {
    stopTicking();
    frame = requestAnimationFrame(tick);
    emit({ type: "playing" });
  });
  el.addEventListener("pause", () => {
    stopTicking();
    emit({ type: "paused" });
  });
  el.addEventListener("ended", () => {
    stopTicking();
    emit({ type: "ended" });
  });
  el.addEventListener("error", () => {
    if (!loaded) return;
    // A playback error leaves the element unpaused; pause it so ticks stop and a later play() starts it again.
    stopTicking();
    el.pause();
    emit({ type: "error", message: `Could not play audio: ${el.src}${detail()}` });
  });

  return {
    load(source) {
      cancelLoad?.();
      loaded = false;
      // Stop ticking now: setting src drops the "pause" event that el.pause() queues.
      stopTicking();
      el.pause();
      return new Promise<void>((resolve, reject) => {
        const done = () => {
          el.removeEventListener("loadedmetadata", onReady);
          el.removeEventListener("error", onError);
          cancelLoad = null;
        };
        const onReady = () => {
          done();
          loaded = true;
          resolve();
        };
        const onError = () => {
          done();
          reject(new Error(`Could not load audio: ${source}${detail()}`));
        };
        cancelLoad = () => {
          done();
          reject(new DOMException("A newer load started.", "AbortError"));
        };
        el.addEventListener("loadedmetadata", onReady);
        el.addEventListener("error", onError);
        el.src = source;
      });
    },
    play() {
      return el.play().catch((err: unknown) => {
        // A pause or a new load before play() settles aborts it; that's expected, not a failure.
        if (err instanceof DOMException && err.name === "AbortError") return;
        throw err;
      });
    },
    pause() {
      stopTicking();
      el.pause();
    },
    seek(seconds) {
      el.currentTime = seconds;
    },
    currentTime: () => el.currentTime,
    setRate(rate) {
      el.defaultPlaybackRate = rate;
      el.playbackRate = rate;
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
```

- [ ] **Step 2: Typecheck**

```bash
npm run typecheck
```

Expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add experiments/day3-timing/web/src/htmlAudio.ts
git commit -m "feat(day3): AudioPort adapter around an audio element"
```

---

### Task 6: The page plays through the Reader

**Files:**
- Modify: `experiments/day3-timing/web/src/main.ts` (whole file shown)

The page keeps fetching, the voice manifest, rendering the text, the unmapped list and its own fetch guard. It drops its frame loop, `pendingResume`/`currentResume`, its own seeking and stop logic, and the audio element listeners. The UI and behavior must stay the same.

- [ ] **Step 1: Replace the whole of `experiments/day3-timing/web/src/main.ts` with:**

```ts
import {
  buildTimeline,
  createReader,
  identitySpeakable,
  type SpeakableText,
  type TimelineWord,
} from "@voisynk/core";
import { createHtmlAudio } from "./htmlAudio";
import type { SpeechResult } from "./types";
import { voiceLabel } from "./voices";

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const sampleSelect = el<HTMLSelectElement>("sample");
const voiceSelect = el<HTMLSelectElement>("voice");
const playButton = el<HTMLButtonElement>("play");
const prevButton = el<HTMLButtonElement>("prev");
const nextButton = el<HTMLButtonElement>("next");
const stopButton = el<HTMLButtonElement>("stop");
const speedSelect = el<HTMLSelectElement>("speed");
const showSpoken = el<HTMLInputElement>("show-spoken");
const errorBox = el<HTMLParagraphElement>("error");
const textBox = el<HTMLParagraphElement>("text");
const spokenBox = el<HTMLPreElement>("spoken");
const unmappedList = el<HTMLUListElement>("unmapped");
const audio = el<HTMLAudioElement>("audio");

/** Plays the audio and tracks the reading position; the page only fetches, renders and forwards input. */
const reader = createReader(createHtmlAudio(audio));
/** Generated voices per sample, from out/voices.json. */
let manifest: Record<string, string[]> = {};
/** Voice to open a sample with when the current one isn't available there. */
const DEFAULT_VOICE = "af_heart";
let spans = new Map<number, HTMLSpanElement>();
let current = -1;
/** Bumped by every sample or voice change, so a slow fetch can't load over a newer choice. */
let fetchId = 0;

function showError(message: string): void {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

/** Render the source text with one span per distinct source range, and list unmapped words. */
function render(words: readonly TimelineWord[], text: string): void {
  textBox.replaceChildren();
  unmappedList.replaceChildren();
  spans = new Map();
  current = -1;

  let pos = 0;
  let last: { end: number; span: HTMLSpanElement } | null = null;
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
  for (const w of unmapped) {
    const item = document.createElement("li");
    const reason = w.noSource ? " (no source)" : "";
    item.textContent = `"${w.text}" @ ${w.start.toFixed(2)}–${w.end.toFixed(2)}s${reason}`;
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

function togglePlay(): void {
  if (reader.getState().status === "playing") reader.pause();
  else reader.play();
}

async function fetchSpeech(name: string, voice: string): Promise<SpeechResult> {
  const response = await fetch(`/${name}.${voice}.json`);
  if (!response.ok) {
    throw new Error(`/${name}.${voice}.json not found (HTTP ${response.status}). Run generate-all.sh first.`);
  }
  return (await response.json()) as SpeechResult;
}

/**
 * out/voices.json, or null if it is missing, unreadable or malformed
 * (Vite answers missing files with index.html).
 */
async function fetchManifest(): Promise<Record<string, string[]> | null> {
  try {
    const response = await fetch("/voices.json");
    const isJson = response.headers.get("content-type")?.includes("json") ?? false;
    if (!response.ok || !isJson) return null;
    const data: unknown = await response.json();
    if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
    const valid = Object.values(data).every((v) => Array.isArray(v) && v.every((x) => typeof x === "string"));
    return valid ? (data as Record<string, string[]>) : null;
  } catch {
    return null;
  }
}

/** Fill the voice dropdown for `sample`, keeping the current voice if it exists there; returns the chosen voice. */
function fillVoices(sample: string): string | null {
  const voices = manifest[sample] ?? [];
  const fallback = voices.includes(DEFAULT_VOICE) ? DEFAULT_VOICE : voices[0];
  const keep = voices.includes(voiceSelect.value) ? voiceSelect.value : fallback;
  voiceSelect.replaceChildren(
    ...voices.map((voice) => new Option(voiceLabel(voice), voice, false, voice === keep)),
  );
  return keep ?? null;
}

/** The sample's speakable text, or null if it has none. Vite answers missing files with index.html. */
async function fetchSpeakable(name: string): Promise<SpeakableText | null> {
  const response = await fetch(`/${name}.speakable.json`);
  const isJson = response.headers.get("content-type")?.includes("json") ?? false;
  return response.ok && isJson ? ((await response.json()) as SpeakableText) : null;
}

/** The sample the Reader was last handed, so a voice change keeps the place only within one sample. */
let openedSample: string | null = null;

/** Silence the Reader and clear the text when a sample can't be shown. */
function clearSample(message: string): void {
  reader.stop();
  openedSample = null;
  render([], "");
  spokenBox.textContent = "";
  showError(message);
}

/**
 * Fetch a sample in a voice and hand it to the Reader: `load` for a new sample,
 * `replace` for a new voice of the same sample (which keeps the place).
 */
async function open(name: string, voice: string | null, keepPlace: boolean): Promise<void> {
  const id = ++fetchId;
  errorBox.hidden = true;
  if (!keepPlace) reader.stop(); // a new sample: silence the old one while this one loads
  if (!voice) {
    clearSample(`No audio for ${name}. Run experiments/day3-timing/generate-all.sh.`);
    return;
  }
  try {
    const [result, fetched] = await Promise.all([fetchSpeech(name, voice), fetchSpeakable(name)]);
    if (id !== fetchId) return; // a newer choice was made; let it win
    const st = fetched ?? identitySpeakable(result.text);
    let timeline;
    try {
      timeline = buildTimeline(st, result);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`${name}.${voice}.json: ${reason} Run experiments/day3-timing/generate-all.sh.`);
    }
    render(timeline.words, st.source);
    spokenBox.textContent = st.speakable;
    const source = `/${result.audio}`;
    // Keep the place only within the sample the Reader already holds (not after a failed or pending sample change).
    const sameSample = keepPlace && name === openedSample;
    openedSample = name;
    await (sameSample ? reader.replace(timeline, source) : reader.load(timeline, source));
  } catch (err) {
    if (id === fetchId) clearSample(err instanceof Error ? err.message : String(err));
  }
}

/** The Reader error on screen, if any, so it can be hidden again once the Reader clears it. */
let shownError: string | null = null;
reader.subscribe((state) => {
  highlight(state.currentWord);
  playButton.textContent = state.status === "playing" ? "Pause" : "Play";
  if (state.error !== shownError) {
    if (state.error) showError(state.error);
    else if (errorBox.textContent === shownError) errorBox.hidden = true; // unless a page error replaced it
    shownError = state.error;
  }
});

playButton.addEventListener("click", togglePlay);
prevButton.addEventListener("click", () => reader.previousSentence());
nextButton.addEventListener("click", () => reader.nextSentence());
textBox.addEventListener("click", (event) => {
  const span = (event.target as HTMLElement).closest<HTMLSpanElement>("span[data-word]");
  if (!span) return;
  if (window.getSelection()?.isCollapsed === false) return; // finishing a text selection, not a click
  reader.seekToWord(Number(span.dataset.word));
  if (reader.getState().status !== "playing") reader.play(); // clicking a word means "read from here"
});
document.addEventListener("keydown", (event) => {
  const target = event.target as HTMLElement;
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return; // no auto-repeat when held
  if (target.closest("select, input, textarea")) return;
  if (event.key === " ") {
    if (target.closest("button")) return; // a focused button handles Space itself
    event.preventDefault();
    togglePlay();
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    reader.previousSentence();
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    reader.nextSentence();
  }
});
stopButton.addEventListener("click", () => reader.stop());
const applySpeed = () => reader.setSpeed(Number(speedSelect.value));
speedSelect.addEventListener("change", applySpeed);
sampleSelect.addEventListener("change", () => void open(sampleSelect.value, fillVoices(sampleSelect.value), false));
voiceSelect.addEventListener("change", () => void open(sampleSelect.value, voiceSelect.value, true));
const applyShowSpoken = () => {
  spokenBox.hidden = !showSpoken.checked;
};
showSpoken.addEventListener("change", applyShowSpoken);

applyShowSpoken();
applySpeed();
void (async () => {
  const found = await fetchManifest();
  if (!found) {
    showError("No voices found. Run experiments/day3-timing/generate-all.sh first.");
    return;
  }
  manifest = found;
  await open(sampleSelect.value, fillVoices(sampleSelect.value), false);
})();
```

- [ ] **Step 2: Check that the old playback code is gone, then test, typecheck and build**

```bash
grep -nE 'requestAnimationFrame|pendingResume|currentResume|audio\.(play|pause|currentTime|playbackRate|src)|wordAt' experiments/day3-timing/web/src/main.ts || echo "no direct playback code left"
npm test
npm run typecheck
cd experiments/day3-timing/web
node --input-type=module -e '
import { build } from "vite";
await build({ publicDir: false, logLevel: "warn", build: { outDir: "../out/.verify/vite-check", emptyOutDir: true } });
'
grep -l 'Speed must be a number above 0' ../out/.verify/vite-check/assets/*.js
cd ../../..
```

Expected:
- `no direct playback code left`
- Core `250`, experiment `2`, and the typecheck exits 0.
- The build prints at most a `[PLUGIN_TIMINGS]` info notice. `grep` prints one `index-*.js` path, which means the Reader is in the bundle.

- [ ] **Step 3: Commit**

```bash
git add experiments/day3-timing/web/src/main.ts
git commit -m "refactor(day3): page plays through Core's Reader"
```

---

### Task 7: Record it, and listen

**Files:**
- Modify: `experiments/day3-timing/FINDINGS.md`

- [ ] **Step 1: Add a bullet to the end of FINDINGS §8**

Append this line to the end of `experiments/day3-timing/FINDINGS.md`. The file ends with the "Done (2026-10-13)" sub-bullet of §8.

```markdown
- **§10–§12 (reading state, playback controls, events):** built as Core's Reader (`core/src/reader/`, 2026-10-14). The page drives all playback through it, via an `<audio>` adapter (`web/src/htmlAudio.ts`). One change from §12: UIs observe **state snapshots** (`getState`/`subscribe`) instead of named events such as `wordChanged`. A word change is a new snapshot whose `currentWord` differs. Known gap: the Reader has no unload command, so after a sample fails to load, the previous audio stays loaded (stopped) behind the error. Play, Space and ←/→ then still play that hidden sample, and the page's error stays on screen.
```

```bash
git add experiments/day3-timing/FINDINGS.md
git commit -m "docs(day3): note that playback now runs through Core's Reader"
```

- [ ] **Step 2: The user listens (manual)**

```bash
npm run dev -w experiments/day3-timing/web
```

Open the printed URL in Chrome. Ask the user to check that each of these behaves exactly as before:
- Sync on `long`, `code`, `readme` and `complex`.
- Clicking a word jumps there and plays.
- ⏮/⏭ and ←/→ skip by sentence, and ⏮ restarts the current sentence after 1s.
- Space plays and pauses.
- Switching voices mid-sentence keeps the place and play/pause, including two quick switches in a row.
- Changing speed works, and stays the same after switching sample or voice.
- Stop rewinds and clears the highlight.
- Letting a sample play to the end, then pressing Play, starts again from the beginning.
- The "unmapped words" list says `none`.

If anything differs, stop and debug with superpowers:systematic-debugging.
