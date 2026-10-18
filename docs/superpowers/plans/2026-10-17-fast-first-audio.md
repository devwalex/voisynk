# Fast First Audio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Start reading about a second after pressing Read, on any machine, by speaking the text in pieces: Core cuts it at sentence ends, makes the pieces in the background, and the Reader plays them back to back.

**Architecture:**
- **Core, text side:** `cutPiece` decides where each piece ends: a run's first piece is at most 100 characters, and each next one at most twice the piece before, up to 400. `placeWords` places one piece's timings on the whole text, consulting only that piece's segments.
- **Core, speech side:** `createSpeechDocument` makes pieces one request at a time through the unchanged `SpeechEngine`, with `need()` to jump the queue and `cancel()`.
- **Core, Reader:** it plays a document piece by piece. Positions are text offsets (`seekTo`), it gains a `"buffering"` status, and it asks its `AudioPort` to `preload` the next piece.
- **Page:** it renders the text once, highlights with the CSS Custom Highlight API, and finds clicks with `caretPositionFromPoint`.

**Tech Stack:**
- TypeScript 7 (strict), Vitest 5, Vite 8, npm workspaces, and `tsx` for the verification script.
- The Kokoro engine from `adapters/speech/kokoro`, unchanged.

**Spec:** `docs/superpowers/specs/2026-10-17-fast-first-audio-design.md`

**Commits:** use the messages given. Do **not** add a `Co-Authored-By` trailer or any other attribution.

**Every code block was run in a prototype:**
- Each commit's tests and typecheck were checked on their own; Task 4 leaves only the page's typecheck failing, and Task 5 fixes it.
- With the real engine, all 7 samples were complete on the CPU and on the Apple GPU: no more unmapped words than the reference, and audio length within 2%.
- First audio was 0.4–1.7 s on the CPU and 0.2–0.7 s on the Apple GPU, against 0.5–16 s before.
- Edits are exact "Replace … with …" pairs. Each `Replace` text appears exactly once in its file.

**npm safety:** install with `--offline`. Never interrupt a running `npm install` or `npm ci`, because npm rolls back by deleting `node_modules`.

---

## File map

| File | Task | Responsibility |
| --- | --- | --- |
| `core/src/search.ts` | 1 | `firstNot`: the binary search the new code shares |
| `core/src/text/sentences.ts` | 1 | exports `sentenceBoundaries` and `sentenceStartsAt` |
| `core/src/speech/pieces.ts` (+ test) | 1 | `cutPiece`, `FIRST_PIECE`, `MAX_PIECE`, `nextSize`, `SAYABLE` |
| `core/src/timing/place.ts` (+ test) | 2 | `placeWords`: one piece's words on the whole text |
| `core/src/text/speakable/map.ts` (+ test) | 2 | `spokenOffsetOf`: a source offset (a click) to a speakable offset |
| `core/src/timing/timeline.ts` | 2 | `buildTimeline` now places the whole text with `placeWords` |
| `core/src/speech/types.ts`, `document.ts` (+ test) | 3 | `SpeechPiece`, `SpeechDocument`, `createSpeechDocument` |
| `core/src/reader/types.ts`, `reader.ts` (+ test) | 4 | the Reader plays a document; `AudioPort.preload`; `"buffering"`; `seekTo` |
| `core/src/reader/fakeAudio.ts`, `fakeDocument.ts` | 4 | test doubles: records `preload`; a document whose pieces appear on demand |
| `core/src/speech/prepare.ts` (+ test) | 4 | Deleted: the document replaces it |
| `experiments/day3-timing/web/src/htmlAudio.ts` | 5 | `preload()` fetches the next audio into the browser cache |
| `experiments/day3-timing/web/index.html`, `src/main.ts` | 5 | one plain-text render, CSS highlights, caret clicks, documents |
| `TECHNICAL_DECISION.md`, `FINDINGS.md`, `README.md` | 6 | §21, §7g, and Core's description |

---

### Task 0: Worktree

No commit.

- [ ] **Step 1: Create the worktree and install**

From `/Users/usmansalami/projects/voisynk`:

```bash
git worktree add .worktrees/fast-first-audio -b feature/fast-first-audio main
cd .worktrees/fast-first-audio
npm ci --offline
npm test
npm run typecheck
```

Expected: tests report `Tests  270 passed (270)` for Core and `Tests  2 passed (2)` for the experiment. The typecheck exits 0.

- [ ] **Step 2: Copy the reference output, which Task 7 uses**

```bash
mkdir -p experiments/day3-timing/out/.verify
cp ../day3-timing-experiment/experiments/day3-timing/out/*.af_heart.* experiments/day3-timing/out/
ls experiments/day3-timing/out/*.af_heart.json | wc -l
```

Expected: `7`. `out/` is gitignored. All later paths are relative to the worktree root.

---

### Task 1: Cutting the text into pieces

**Files:**
- Create: `core/src/search.ts`, `core/src/speech/pieces.ts`
- Test: `core/src/speech/pieces.test.ts`
- Modify: `core/src/text/sentences.ts`

- [ ] **Step 1: Share the sentence boundaries**

The piece cutter needs the sentence boundaries that `sentenceStarts` computes internally. Placing a piece's words needs to find sentence starts from boundaries already computed. In `core/src/text/sentences.ts`:

Edit 1 of 2. Replace:

```ts
/**
 * Offsets in `text` where a sentence starts: the splitter's boundaries (except after an
 * abbreviation or a line-leading list number) and every line start.
 */
function boundaries(text: string): number[] {
  const starts = new Set<number>();
  for (const { index } of segmenter.segment(text)) {
```

with:

```ts
/**
 * Offsets in `text` where a sentence starts, ascending: the splitter's boundaries (except after an
 * abbreviation or a line-leading list number) and every line start. Includes 0.
 */
export function sentenceBoundaries(text: string): number[] {
  const starts = new Set<number>();
  for (const { index } of segmenter.segment(text)) {
```

Edit 2 of 2. Replace:

```ts
 */
export function sentenceStarts(speakable: string, words: readonly MappedWord[]): number[] {
  const starts: number[] = [];
  let w = 0;
  for (const boundary of boundaries(speakable)) {
    while (w < words.length && (words[w].charStart < 0 || words[w].charStart < boundary)) w++;
    if (w === words.length) break;
```

with:

```ts
 */
export function sentenceStarts(speakable: string, words: readonly MappedWord[]): number[] {
  return sentenceStartsAt(sentenceBoundaries(speakable), words);
}

/**
 * Like `sentenceStarts`, with the boundaries already found (by `sentenceBoundaries`). Only the
 * boundaries matter that fall among the words, so a piece of a longer text can pass just its own.
 * The first word always starts a sentence.
 */
export function sentenceStartsAt(boundaries: readonly number[], words: readonly MappedWord[]): number[] {
  const starts: number[] = [];
  let w = 0;
  for (const boundary of boundaries) {
    while (w < words.length && (words[w].charStart < 0 || words[w].charStart < boundary)) w++;
    if (w === words.length) break;
```

- [ ] **Step 2: Add the shared binary search**

`core/src/search.ts`:

```ts
/**
 * Index of the first item for which `before` is false (items.length if none). `items` must be ordered
 * so that `before` is true for a prefix and false for the rest.
 */
export function firstNot<T>(items: readonly T[], before: (item: T) => boolean): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (before(items[mid])) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
```

- [ ] **Step 3: Write the failing tests**

`core/src/speech/pieces.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { sentenceBoundaries } from "../text/sentences";
import { cutPiece, FIRST_PIECE, MAX_PIECE, nextSize } from "./pieces";

/** A run's size rule: FIRST_PIECE, then nextSize of the piece before. */
const runSize = (previous: string | null) => (previous === null ? FIRST_PIECE : nextSize(previous.length));

/** The pieces a whole text is cut into, run from the start, as strings. */
function cutAll(text: string, size: (previous: string | null) => number = runSize): string[] {
  const boundaries = sentenceBoundaries(text);
  const pieces: string[] = [];
  for (let from = 0; from < text.length; ) {
    const end = cutPiece(text, boundaries, from, text.length, size(pieces.at(-1) ?? null));
    pieces.push(text.slice(from, end));
    from = end;
  }
  return pieces;
}

/** `n` sentences of exactly `length` characters each, including the space after them. */
function sentences(n: number, length: number): string {
  const one = "W".repeat(length - 2) + ". ";
  return one.repeat(n);
}

describe("piece sizes", () => {
  it("start at 100 and allow twice the previous piece, between 100 and 400", () => {
    expect([FIRST_PIECE, MAX_PIECE]).toEqual([100, 400]);
    expect([4, 60, 150, 300].map(nextSize)).toEqual([100, 120, 300, 400]);
  });
});

describe("cutPiece", () => {
  it("takes as many whole sentences as fit", () => {
    expect(cutAll("One two. Three four. Five six.", () => 21)).toEqual(["One two. Three four. ", "Five six."]);
  });

  it("grows the pieces of a run: 100, 200, then 400 characters", () => {
    const pieces = cutAll(sentences(40, 50));
    expect(pieces.map((p) => p.length)).toEqual([100, 200, 400, 400, 400, 400, 100]);
  });

  it("takes everything left when it fits", () => {
    expect(cutAll("Short. And done.", () => 100)).toEqual(["Short. And done."]);
  });

  it("grows from the piece before: after a short heading, a long sentence is cut within 100, then within twice that", () => {
    const pieces = cutAll(`Hi.\n${"word ".repeat(80)}end.`);
    expect(pieces.map((p) => p.length)).toEqual([4, 99, 195, 110]); // 195: the last space within 2 × 99
  });

  it("cuts a long sentence after its last clause that fits", () => {
    const text = "This first part is long, and this second part is long too; then it ends. Next.";
    // A cut at the last space that fits would come later, after "then".
    expect(cutAll(text, () => 66)).toEqual([
      "This first part is long, and this second part is long too;",
      " then it ends. Next.",
    ]);
  });

  it("cuts a long sentence with no clause at the last space that fits", () => {
    expect(cutAll("aaa bbb ccc ddd eee.", () => 10)).toEqual(["aaa bbb", " ccc ddd", " eee."]);
  });

  it("cuts after a dash, but never inside a number or at a no-break space", () => {
    const dash = "one part — and another part going on. End.";
    expect(dash.slice(0, cutPiece(dash, sentenceBoundaries(dash), 0, dash.length, 12))).toBe("one part —");
    expect(cutAll("Pay 3,000 now.", () => 8)).toEqual(["Pay", " 3,000", " now."]);
    expect(cutAll("aaaa 10\u00A0km bbbb.", () => 9)).toEqual(["aaaa", " 10\u00A0km", " bbbb."]);
  });

  it("takes a whole sentence that has no clause or space", () => {
    expect(cutAll(`${"x".repeat(30)}. Next one.`, () => 10)).toEqual([`${"x".repeat(30)}. `, "Next one."]);
  });

  it("joins text with nothing to say to the piece after it", () => {
    expect(cutAll("— — —. Then words. More.", () => 12)).toEqual(["— — —. Then words. ", "More."]);
  });

  it("joins trailing text with nothing to say to the last piece", () => {
    expect(cutAll("Words here. ...", () => 12)).toEqual(["Words here. ..."]);
  });

  it("never goes past `to`", () => {
    const text = "One. Two. Three. Four.";
    const end = cutPiece(text, sentenceBoundaries(text), 0, 9, 400);
    expect(text.slice(0, end)).toBe("One. Two.");
    const huge = `${"x".repeat(20)}. Next.`;
    expect(cutPiece(huge, sentenceBoundaries(huge), 0, 10, 5)).toBe(10);
  });

  it("starts anywhere, e.g. after a made piece", () => {
    const text = "One. Two. Three. Four.";
    const end = cutPiece(text, sentenceBoundaries(text), 5, text.length, 12);
    expect(text.slice(5, end)).toBe("Two. Three. ");
  });
});
```

- [ ] **Step 4: Run them to make sure they fail**

```bash
npx vitest run --root core src/speech/pieces.test.ts
```

Expected: FAIL with `Error: Cannot find module './pieces' imported from …/pieces.test.ts`.

- [ ] **Step 5: Implement**

`core/src/speech/pieces.ts`:

```ts
import { firstNot } from "../search";

/**
 * Piece sizes, in characters of speakable text. A run starts with a piece of at most FIRST_PIECE (about
 * 7 s of audio: 1–1.5 s of CPU), so reading starts fast. MAX_PIECE bounds how long a new text or voice
 * can wait behind a piece the engine has already started.
 */
export const FIRST_PIECE = 100;
export const MAX_PIECE = 400;

/**
 * The size limit for the piece after one of `length` characters: twice as long at most, so making it
 * stays ahead of playing that one; at least FIRST_PIECE, so a short heading isn't followed by tiny pieces.
 */
export function nextSize(length: number): number {
  return Math.min(MAX_PIECE, Math.max(FIRST_PIECE, 2 * length));
}

/** Text worth sending to an engine has a letter or digit. */
export const SAYABLE = /[\p{L}\p{N}]/u;

const CLAUSE_END = new Set([",", ";", ":", "—"]);
/** Whitespace a piece may be cut at: not a no-break space, which keeps "10 km" together. */
const BREAK = /[^\S\u00A0\u202F]/;

/** Index of the first boundary greater than `offset` (boundaries.length if none). */
function firstAfter(boundaries: readonly number[], offset: number): number {
  return firstNot(boundaries, (b) => b <= offset);
}

/** One cut by the size rules, ignoring whether the piece has anything to say. */
function cutOnce(text: string, boundaries: readonly number[], from: number, to: number, size: number): number {
  const limit = Math.min(from + size, to);
  if (limit === to) {
    // Everything left fits.
    return to;
  }
  // As many whole sentences as fit.
  const after = firstAfter(boundaries, from);
  const fits = firstAfter(boundaries, limit) - 1;
  if (fits >= after) return boundaries[fits];
  // One sentence longer than the limit: cut after a clause, else at a space, else take the whole sentence.
  for (let i = limit - 1; i > from; i--) {
    if (CLAUSE_END.has(text[i]) && BREAK.test(text[i + 1])) return i + 1;
  }
  for (let i = limit; i > from; i--) {
    if (BREAK.test(text[i])) return i;
  }
  return Math.min(boundaries[after] ?? to, to);
}

/**
 * Where a piece starting at `from` ends, never past `to`: as many whole sentences as fit in `size`
 * characters (at least one); inside a sentence longer than that, after the last clause (, ; : —) or at
 * the last space that fits. A piece always has something to say, and when what would be left before
 * `to` has nothing to say, the piece takes it too. `boundaries` come from `sentenceBoundaries(text)`.
 */
export function cutPiece(text: string, boundaries: readonly number[], from: number, to: number, size: number): number {
  let end = cutOnce(text, boundaries, from, to, size);
  // Only the newest stretch can hold the first thing to say: the text before it had none.
  for (let checked = from; end < to && !SAYABLE.test(text.slice(checked, end)); ) {
    checked = end;
    end = cutOnce(text, boundaries, end, to, size);
  }
  if (!SAYABLE.test(text.slice(end, to))) end = to;
  return end;
}
```

- [ ] **Step 6: Run everything**

```bash
npx vitest run --root core src/speech/pieces.test.ts
npm test
npm run typecheck
```

Expected: `Tests  13 passed (13)` for the file, then Core `283 passed (283)` and the experiment `2 passed (2)`. The typecheck exits 0.

- [ ] **Step 7: Commit**

```bash
git add core/src/search.ts core/src/speech/pieces.ts core/src/speech/pieces.test.ts core/src/text/sentences.ts
git commit -m "feat(core): cut speakable text into pieces at sentence ends"
```

---

### Task 2: Placing one piece's words on the whole text

`placeWords` lives in `timing/` next to `buildTimeline`, which it now serves: `timing/` must not import from `speech/`.

**Files:**
- Create: `core/src/timing/place.ts`
- Test: `core/src/timing/place.test.ts`, `core/src/text/speakable/map.test.ts`, `core/src/timing/timeline.test.ts`
- Modify: `core/src/text/speakable/map.ts`, `core/src/timing/timeline.ts`

- [ ] **Step 1: Write the failing tests**

`core/src/timing/place.test.ts`. Every piece placed on its own must match the whole text, at several piece sizes, and also when each piece's first word can't be placed:

```ts
import { describe, expect, it } from "vitest";
import { cutPiece } from "../speech/pieces";
import { sentenceBoundaries } from "../text/sentences";
import { toSpeakable } from "../text/speakable/build";
import type { TimedWord } from "../words";
import { placeWords } from "./place";
import { buildTimeline } from "./timeline";
import type { SpeechTiming } from "./types";

/** What a fake engine reports for `text`: each space-separated token as a word, half a second apart. */
function timingOf(text: string): SpeechTiming {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  return { text: text.trim(), words: tokens.map((token, i) => ({ text: token, start: i / 2, end: i / 2 + 0.4 })) };
}

/** Like `timingOf`, with a word the text doesn't have ("um") first, so the first word can't be placed. */
function hesitantTimingOf(text: string): SpeechTiming {
  const timing = timingOf(text);
  return { ...timing, words: [{ text: "um", start: 0, end: 0.1 }, ...timing.words] };
}

const SOURCE = "Run npm install first. Then open users.json, and check the `port` value!\n\nIt works? Yes. Done.";

describe("placeWords", () => {
  const st = toSpeakable(SOURCE, { format: "markdown" });
  const text = st.speakable;
  const boundaries = sentenceBoundaries(text);

  /**
   * Every piece of the text, cut at `size` characters and placed on its own, next to the whole text placed
   * by buildTimeline from the same words.
   */
  function placeAll(size: number, engine: (text: string) => SpeechTiming) {
    const pieces = [];
    const words: TimedWord[] = [];
    for (let from = 0; from < text.length; ) {
      const end = cutPiece(text, boundaries, from, text.length, size);
      const timing = engine(text.slice(from, end));
      pieces.push(placeWords(st, boundaries, from, end, timing));
      words.push(...timing.words);
      from = end;
    }
    return { pieces, whole: buildTimeline(st, { text: text.trim(), words }) };
  }

  const ranges = (words: { text: string; spoken: unknown; source: unknown }[]) =>
    words.map(({ text, spoken, source }) => ({ text, spoken, source }));

  for (const [name, engine] of [
    ["every word placed", timingOf],
    ["each piece's first word unplaced", hesitantTimingOf],
  ] as const) {
    for (const size of [7, 13, 30, 100]) {
      it(`places words exactly as buildTimeline does on the whole text (${name}, pieces of ${size})`, () => {
        const { pieces, whole } = placeAll(size, engine);
        expect(ranges(pieces.flatMap((p) => p.words))).toEqual(ranges(whole.words));
      });

      it(`starts a sentence at each piece's first word, and wherever the whole text does (${name}, pieces of ${size})`, () => {
        const { pieces, whole } = placeAll(size, engine);
        const starts: number[] = [];
        const firsts: number[] = [];
        let first = 0;
        for (const piece of pieces) {
          expect(piece.sentenceStarts[0]).toBe(0);
          starts.push(...piece.sentenceStarts.map((s) => s + first));
          firsts.push(first);
          first += piece.words.length;
        }
        expect(starts).toEqual([...new Set([...whole.sentenceStarts, ...firsts])].sort((a, b) => a - b));
      });
    }
  }

  it("keeps each piece's word times relative to its own audio", () => {
    const { pieces } = placeAll(30, timingOf);
    expect(pieces[0].words[0].start).toBe(0);
    expect(pieces[1].words[0].start).toBe(0);
  });

  it("consults only the segments and sentence boundaries around the piece", () => {
    const big = toSpeakable("See users.json now. ".repeat(500));
    let reads = 0;
    const counted = <T extends object>(items: T): T =>
      new Proxy(items, {
        get(target, key, receiver) {
          if (typeof key === "string" && /^\d+$/.test(key)) reads++;
          return Reflect.get(target, key, receiver);
        },
      });
    const bigBoundaries = sentenceBoundaries(big.speakable);
    const [start, end] = [bigBoundaries[250], bigBoundaries[252]];
    const timing = timingOf(big.speakable.slice(start, end));
    const placed = placeWords({ ...big, segments: counted(big.segments) }, counted(bigBoundaries), start, end, timing);
    expect(placed.words.every((w) => w.source !== null)).toBe(true);
    // A handful of binary-search steps and the few items in the piece, of thousands.
    expect(big.segments.length + bigBoundaries.length).toBeGreaterThan(1_500);
    expect(reads).toBeLessThan(100);
  });

  it("throws when the speech was made from different text", () => {
    expect(() => placeWords(st, boundaries, 0, 10, timingOf("Something else entirely."))).toThrow(
      "Speech timing was generated from different text than this speakable text.",
    );
  });
});
```

In `core/src/text/speakable/map.test.ts`:

Edit 1 of 2. Replace:

```ts
import { describe, expect, it } from "vitest";
import { toSpeakable } from "./build";
import { toSourceRange, toSourceWords } from "./map";

// source:    "see users.json now"
```

with:

```ts
import { describe, expect, it } from "vitest";
import { toSpeakable } from "./build";
import { spokenOffsetOf, toSourceRange, toSourceWords } from "./map";

// source:    "see users.json now"
```

Edit 2 of 2. Replace:

```ts
    expect(result.noSource).toEqual([0]);
  });
});
```

with:

```ts
    expect(result.noSource).toEqual([0]);
  });
});

describe("spokenOffsetOf", () => {
  it("matches an offset inside a verbatim segment exactly", () => {
    expect(spokenOffsetOf(st, 15)).toBe(st.speakable.indexOf("now"));
    expect(spokenOffsetOf(st, 16)).toBe(st.speakable.indexOf("now") + 1);
  });

  it("moves an offset inside a piece to the piece's spoken start", () => {
    const piece = st.segments.find((s) => s.kind === "piece" && s.sourceEnd - s.sourceStart > 1);
    expect(piece).toBeDefined();
    if (!piece) return;
    expect(spokenOffsetOf(st, piece.sourceStart + 1)).toBe(piece.spokenStart);
  });

  it("moves an offset at the edge of two segments to the second one, past any inserted space", () => {
    // "users" ends where "." starts in the source, but the speakable text has a space between them.
    const i = st.segments.findIndex((s, k) => s.spokenEnd !== st.segments[k + 1]?.spokenStart);
    const [first, second] = [st.segments[i], st.segments[i + 1]];
    expect(first.sourceEnd).toBe(second.sourceStart);
    expect(spokenOffsetOf(st, first.sourceEnd)).toBe(second.spokenStart);
  });

  it("moves an offset between segments to the next segment", () => {
    const md = toSpeakable("**bold** word", { format: "markdown" });
    expect(spokenOffsetOf(md, 0)).toBe(md.speakable.indexOf("bold"));
  });

  it("gives the speakable length after the last segment", () => {
    expect(spokenOffsetOf(st, 100)).toBe(st.speakable.length);
  });
});
```

In `core/src/timing/timeline.test.ts`, a guard that must keep passing once `buildTimeline` is rebuilt on `placeWords`:

Replace:

```ts
    const timeline = prose("One. Two three. Four.", "One.", "Two", "three.", "Four.");
    expect(timeline.sentenceStarts).toEqual([0, 1, 3]);
  });
```

with:

```ts
    const timeline = prose("One. Two three. Four.", "One.", "Two", "three.", "Four.");
    expect(timeline.sentenceStarts).toEqual([0, 1, 3]);
  });

  it("starts a sentence at the first placed word when the first word can't be placed", () => {
    expect(prose("One. Two.", "um", "One.", "Two.").sentenceStarts).toEqual([0, 1, 2]);
  });
```

- [ ] **Step 2: Run them to make sure they fail**

```bash
npx vitest run --root core src/timing/place.test.ts src/text/speakable/map.test.ts src/timing/timeline.test.ts
```

Expected: FAIL, `Tests  5 failed | 32 passed (37)`. `place.test.ts` fails to load with `Error: Cannot find module './place'`, and the 5 `spokenOffsetOf` tests fail (`spokenOffsetOf is not a function`). The new timeline test already passes.

- [ ] **Step 3: Add `spokenOffsetOf`**

In `core/src/text/speakable/map.ts`:

Edit 1 of 2. Replace:

```ts
import type { MappedWord } from "../../words";
import type { SpeakableText } from "./types";
```

with:

```ts
import { firstNot } from "../../search";
import type { MappedWord } from "../../words";
import type { SpeakableText } from "./types";
```

Edit 2 of 2. Replace:

```ts
  return { words: placed, noSource };
}
```

with:

```ts
  return { words: placed, noSource };
}

/**
 * Speakable offset for a source-text offset (e.g. a click). Inside a verbatim segment, the matching
 * offset; inside a piece, the piece's spoken start; between segments, the next segment's spoken start;
 * after the last segment, the speakable text's length.
 */
export function spokenOffsetOf(st: SpeakableText, sourceOffset: number): number {
  const segment = st.segments[firstNot(st.segments, (s) => s.sourceEnd <= sourceOffset)];
  if (!segment) return st.speakable.length;
  if (sourceOffset <= segment.sourceStart || segment.kind === "piece") return segment.spokenStart;
  return segment.spokenStart + (sourceOffset - segment.sourceStart);
}
```

- [ ] **Step 4: Implement `placeWords`**

`core/src/timing/place.ts`:

```ts
import { firstNot } from "../search";
import { sentenceStartsAt } from "../text/sentences";
import { toSourceWords } from "../text/speakable/map";
import type { Segment, SpeakableText } from "../text/speakable/types";
import { mapWords } from "./align";
import type { SpeechTiming, TimelineWord } from "./types";
import type { MappedWord, Range } from "../words";

/** One piece's words, placed on the whole text. */
export interface PlacedWords {
  words: TimelineWord[];
  /** Indices into `words` where sentences start, ascending; [0] is 0 when there are words. */
  sentenceStarts: number[];
}

function range(word: MappedWord): Range | null {
  return word.charStart < 0 ? null : { start: word.charStart, end: word.charEnd };
}

/** The segments whose spoken text overlaps [start, end), found by binary search. */
function overlapping(segments: readonly Segment[], start: number, end: number): Segment[] {
  const from = firstNot(segments, (s) => s.spokenEnd <= start);
  const to = firstNot(segments, (s) => s.spokenStart < end);
  return segments.slice(from, to);
}

/**
 * Place the timed words an engine spoke for speakable text [start, end) on the whole speakable and
 * source text, and find where its sentences start. Only the piece's own text, segments and boundaries
 * are consulted, so the work grows with the piece, not the text. Word times are left as they are.
 * `boundaries` come from `sentenceBoundaries(speakable.speakable)`. Throws if the speech was made
 * from different text.
 */
export function placeWords(
  speakable: SpeakableText,
  boundaries: readonly number[],
  start: number,
  end: number,
  timing: SpeechTiming,
): PlacedWords {
  const slice = speakable.speakable.slice(start, end);
  const text = slice.trim();
  // Engines may trim their input; trimming doesn't move word offsets.
  if (timing.text.trim() !== text) {
    throw new Error("Speech timing was generated from different text than this speakable text.");
  }
  const shift = start + slice.length - slice.trimStart().length;
  const spoken = mapWords(text, timing.words).map((word) =>
    word.charStart < 0 ? word : { ...word, charStart: word.charStart + shift, charEnd: word.charEnd + shift },
  );
  const local = { ...speakable, segments: overlapping(speakable.segments, start, end) };
  const placed = toSourceWords(local, spoken).words;
  // A boundary at `start` counts: when the piece's first word can't be placed, the first placed word starts a sentence.
  const own = boundaries.slice(firstNot(boundaries, (b) => b < start), firstNot(boundaries, (b) => b < end));
  return {
    words: timing.words.map((word, i) => ({
      text: word.text,
      start: word.start,
      end: word.end,
      spoken: range(spoken[i]),
      source: range(placed[i]),
    })),
    sentenceStarts: sentenceStartsAt(own, spoken),
  };
}
```

- [ ] **Step 5: Build the whole-text timeline the same way**

`buildTimeline` is placement for one piece spanning the whole text. Sharing the code keeps the two from drifting apart, and Step 1's first test compares them. In `core/src/timing/timeline.ts`:

Edit 1 of 2. Replace:

```ts
import { mapWords } from "./align";
import { wordAt as wordAtTime } from "./lookup";
import { nextSentence as nextStart, previousSentence as previousStart } from "./seek";
import { sentenceStarts } from "../text/sentences";
import { toSourceWords } from "../text/speakable/map";
import type { SpeakableText } from "../text/speakable/types";
import type { MappedWord, Range } from "../words";
import type { SpeechTiming, Timeline } from "./types";

export { RESTART_THRESHOLD } from "./seek";

function range(word: MappedWord): Range | null {
  return word.charStart < 0 ? null : { start: word.charStart, end: word.charEnd };
}

/**
```

with:

```ts
import { wordAt as wordAtTime } from "./lookup";
import { nextSentence as nextStart, previousSentence as previousStart } from "./seek";
import { placeWords } from "./place";
import { sentenceBoundaries } from "../text/sentences";
import type { SpeakableText } from "../text/speakable/types";
import type { SpeechTiming, Timeline } from "./types";

export { RESTART_THRESHOLD } from "./seek";

/**
```

Edit 2 of 2. Replace:

```ts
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
```

with:

```ts
 */
export function buildTimeline(speakable: SpeakableText, timing: SpeechTiming): Timeline {
  const text = speakable.speakable;
  return { speakable, ...placeWords(speakable, sentenceBoundaries(text), 0, text.length, timing) };
}
```

- [ ] **Step 6: Run everything**

```bash
npx vitest run --root core src/timing/place.test.ts src/text/speakable/map.test.ts
npm test
npm run typecheck
```

Expected:
- `Tests  30 passed (30)` for the two files.
- Core `308 passed (308)`: every earlier timeline test still passes with `buildTimeline` on `placeWords`.
- The experiment `2 passed (2)`. The typecheck exits 0.

- [ ] **Step 7: Commit**

```bash
git add core/src/timing/place.ts core/src/timing/place.test.ts core/src/text/speakable/map.ts core/src/text/speakable/map.test.ts core/src/timing/timeline.ts core/src/timing/timeline.test.ts
git commit -m "feat(core): place a piece's words on the whole text; spokenOffsetOf"
```

---

### Task 3: The speech document

**Files:**
- Create: `core/src/speech/document.ts`
- Test: `core/src/speech/document.test.ts`
- Modify: `core/src/speech/types.ts`, `core/src/index.ts`

- [ ] **Step 1: Add the types**

In `core/src/speech/types.ts`:

Edit 1 of 2. Replace:

```ts
import type { AudioSource } from "../reader/types";
import type { SpeechTiming } from "../timing/types";

/** What to say and in which voice. `text` is speakable text (see toSpeakable), already trimmed. */
```

with:

```ts
import type { AudioSource } from "../reader/types";
import type { SpeakableText } from "../text/speakable/types";
import type { SpeechTiming, TimelineWord } from "../timing/types";

/** What to say and in which voice. `text` is speakable text (see toSpeakable), already trimmed. */
```

Edit 2 of 2. Replace:

```ts
  synthesize(request: SpeechRequest): Promise<Speech>;
}
```

with:

```ts
  synthesize(request: SpeechRequest): Promise<Speech>;
}

/** One made piece of a speech document. */
export interface SpeechPiece {
  /** Speakable-text offsets of the text this piece speaks, [start, end). */
  start: number;
  end: number;
  audio: AudioSource;
  /** Placed on the whole speakable and source text; times in seconds from the start of this piece's audio. */
  words: TimelineWord[];
  /** Indices into `words` where sentences start, ascending; [0] is 0 when there are words. */
  sentenceStarts: number[];
}

/** "making" until every piece is made ("done"), the engine fails ("failed") or `cancel()` is called ("cancelled"). */
export type SpeechDocumentStatus = "making" | "done" | "failed" | "cancelled";

/** Speech for one text in one voice, made piece by piece in the background. */
export interface SpeechDocument {
  readonly speakable: SpeakableText;
  readonly voice: string;
  /** Offsets of the text to read: the speakable text without leading and trailing whitespace. */
  readonly textStart: number;
  readonly textEnd: number;
  status(): SpeechDocumentStatus;
  /** The first failure's message, or null. */
  error(): string | null;
  /** Made pieces ordered by start, never overlapping. A new array after each change. */
  pieces(): readonly SpeechPiece[];
  /** The made piece covering speakable offset `offset`, or null. */
  pieceAt(offset: number): SpeechPiece | null;
  /** Make the text at `offset` next. Does nothing if it's made, once the document has stopped making, or for an offset outside the text. */
  need(offset: number): void;
  /**
   * Called after each change: a piece made, or the status changed. Returns an unsubscribe function.
   * A listener that throws doesn't stop the document; the error is reported as an unhandled rejection.
   */
  onChange(listener: () => void): () => void;
  /** Stop making pieces. A request in flight is left to finish; its answer is ignored. */
  cancel(): void;
}
```

- [ ] **Step 2: Write the failing tests**

`core/src/speech/document.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { SpeechTiming } from "../timing/types";
import { createSpeechDocument } from "./document";
import type { SpeechDocument, SpeechEngine } from "./types";

/** What the fake engine reports for `text`: each space-separated token as a word, half a second apart. */
function timingOf(text: string): SpeechTiming {
  const tokens = text.split(/\s+/).filter(Boolean);
  return { text, words: tokens.map((token, i) => ({ text: token, start: i / 2, end: i / 2 + 0.4 })) };
}

/** A SpeechEngine whose requests wait until the test answers them, oldest first. */
function fakeEngine() {
  const pending: { text: string; settle(error?: Error): void }[] = [];
  const asked: string[] = [];
  const engine: SpeechEngine = {
    voices: async () => ["af_heart"],
    synthesize: ({ text }) => {
      asked.push(text);
      const audio = `${asked.length}.wav`;
      return new Promise((resolve, reject) => {
        pending.push({ text, settle: (error) => (error ? reject(error) : resolve({ timing: timingOf(text), audio })) });
      });
    },
  };
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  return {
    engine,
    /** Every request's text, in order. */
    asked,
    /** Requests not answered yet. */
    pending,
    /** Let the document start: it asks for its first piece once the current task is done. */
    started: flush,
    /** Answer the oldest pending request, then let the document react. */
    async answer(error?: Error): Promise<void> {
      await flush();
      const request = pending.shift();
      if (!request) throw new Error("no pending request");
      request.settle(error);
      await flush();
    },
    /** Answer requests until none is pending. */
    async answerAll(): Promise<void> {
      await flush();
      while (pending.length > 0) await this.answer();
    },
  };
}

/** `n` different sentences of exactly `length` characters each, including the space after them. */
function sentences(n: number, length: number): string {
  return Array.from({ length: n }, (_, i) => `S${String(i).padStart(3, "0")}${"w".repeat(length - 6)}. `).join("");
}

function count(document: SpeechDocument): () => number {
  let changes = 0;
  document.onChange(() => changes++);
  return () => changes;
}

describe("createSpeechDocument", () => {
  it("throws 'Nothing to read.' without asking the engine", () => {
    const fake = fakeEngine();
    expect(() => createSpeechDocument(fake.engine, " — … ", { voice: "af_heart" })).toThrow("Nothing to read.");
    expect(fake.asked).toEqual([]);
  });

  it("covers the text without its surrounding whitespace", () => {
    const document = createSpeechDocument(fakeEngine().engine, "  Hello there.\n", { voice: "af_heart" });
    expect(document.speakable.speakable.slice(document.textStart, document.textEnd)).toBe("Hello there.");
    expect(document.voice).toBe("af_heart");
  });

  it("asks for one piece at a time, in order, each run growing 100, 200, then 400 characters", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(40, 50), { voice: "af_heart" });
    expect(fake.pending.length).toBe(0); // it starts once the current task is done
    await fake.started();
    expect(fake.pending.length).toBe(1);
    await fake.answer();
    expect(fake.pending.length).toBe(1);
    await fake.answerAll();
    expect(fake.asked.map((text) => text.length + 1)).toEqual([100, 200, 400, 400, 400, 400, 100]);
    expect(document.status()).toBe("done");
  });

  it("places each piece on the whole text, keeps pieces in order, and reports each change once", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, "One two. Three four. Five six.", { voice: "af_heart" });
    const changes = count(document);
    expect(document.pieces()).toEqual([]);
    const before = document.pieces();
    await fake.answer();
    expect(changes()).toBe(2); // the piece, then "done"
    expect(document.pieces()).not.toBe(before);
    const [piece] = document.pieces();
    expect(piece).toMatchObject({ start: 0, end: 30, audio: "1.wav", sentenceStarts: [0, 2, 4] });
    expect(piece.words[2]).toMatchObject({ text: "Three", spoken: { start: 9, end: 14 }, source: { start: 9, end: 14 } });
    expect(document.pieceAt(0)).toBe(piece);
    expect(document.pieceAt(29)).toBe(piece);
    expect(document.pieceAt(30)).toBeNull();
  });

  it("makes the text at need(offset) next, starting a new short run at that sentence", async () => {
    const fake = fakeEngine();
    const text = sentences(40, 50);
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    await fake.answer(); // [0, 100)
    expect(fake.pending[0].text.length + 1).toBe(200); // [100, 300) in flight
    document.need(1525); // inside the sentence at 1500
    await fake.answer(); // the in-flight piece is still kept
    expect(document.pieceAt(150)).not.toBeNull();
    expect(fake.pending.length).toBe(1);
    expect(text.indexOf(fake.pending[0].text)).toBe(1500);
    expect(fake.pending[0].text.length + 1).toBe(100);
    await fake.answer();
    expect(fake.pending[0].text.length + 1).toBe(200); // the new run grows
  });

  it("goes on past made pieces, then fills in the earliest gap at full size", async () => {
    const fake = fakeEngine();
    const text = sentences(20, 50); // 1,000 characters
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    await fake.started();
    document.need(500); // before anything is made: the first piece is already in flight
    await fake.answer(); // [0, 100)
    await fake.answer(); // [500, 600)
    await fake.answer(); // [600, 800)
    await fake.answer(); // [800, 1000)
    await fake.answer(); // the gap [100, 500), at 400
    expect(fake.asked.map((t) => [text.indexOf(t), t.length + 1])).toEqual([
      [0, 100],
      [500, 100],
      [600, 200],
      [800, 200],
      [100, 400],
    ]);
    expect(document.status()).toBe("done");
    expect(document.pieces().map((p) => [p.start, p.end])).toEqual([
      [0, 100],
      [100, 500],
      [500, 600],
      [600, 800],
      [800, 999], // the text ends before its trailing space
    ]);
  });

  it("does nothing for need() on made text, or outside the text", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(10, 50), { voice: "af_heart" });
    await fake.answer();
    document.need(50);
    document.need(-1);
    document.need(document.textEnd);
    document.need(5000);
    await fake.answer();
    expect(fake.asked.map((t) => t.length + 1)).toEqual([100, 200, 200]); // the run went on: no new 100
  });

  it("never leaves text with nothing to say in front of a new run", async () => {
    const fake = fakeEngine();
    const text = "One two. — — Three four. Five six.";
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    await fake.started();
    document.need(text.indexOf("Three"));
    expect(fake.pending.length).toBe(1); // still the first piece
    await fake.answerAll();
    expect(document.status()).toBe("done");
  });

  it("never sends text with nothing to say, even when need() lands just past the piece in flight", async () => {
    const fake = fakeEngine();
    const text = `${sentences(2, 49)}\n— —\n${sentences(4, 50)}`;
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    document.need(text.indexOf("— —") + 6); // just after the "— —" line, while the first piece is in flight
    await fake.answerAll();
    expect(document.status()).toBe("done");
    expect(fake.asked.filter((t) => !/[\p{L}\p{N}]/u.test(t))).toEqual([]);
  });

  it("starts where a need() made straight after creating it says", async () => {
    const fake = fakeEngine();
    const text = sentences(40, 50);
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    document.need(1525); // e.g. reader.replace() keeping the place in a new voice
    await fake.started();
    expect([text.indexOf(fake.pending[0].text), fake.pending[0].text.length + 1]).toEqual([1500, 100]);
  });

  it("asks for nothing when cancelled before it starts", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(10, 50), { voice: "af_heart" });
    document.cancel();
    await fake.started();
    expect(fake.asked).toEqual([]);
  });

  it("never starts a run on a stretch with nothing to say before a made piece", async () => {
    const fake = fakeEngine();
    const text = `${sentences(2, 49)}Mid sentence here.\n---\n${sentences(4, 50)}`;
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    await fake.started(); // [0, 98) in flight
    document.need(text.indexOf("S000", 120)); // the second block is made on its own
    await fake.answer();
    await fake.answer();
    document.need(text.indexOf("---") + 1); // inside the "---" line, right before that made piece
    await fake.answerAll();
    expect(document.status()).toBe("done");
    expect(fake.asked.filter((t) => !/[\p{L}\p{N}]/u.test(t))).toEqual([]);
  });

  it("does nothing for need() inside the piece in flight: the run keeps growing", async () => {
    const fake = fakeEngine();
    const text = sentences(40, 50);
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    await fake.answer(); // [0, 100); [100, 300) in flight
    document.need(150);
    await fake.answer();
    expect([text.indexOf(fake.pending[0].text), fake.pending[0].text.length + 1]).toEqual([300, 400]);
  });

  it("keeps filling gaps at full size after a short gap piece", async () => {
    const fake = fakeEngine();
    const text = sentences(40, 50); // 2,000 characters
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    await fake.started();
    document.need(250);
    await fake.answer(); // [0, 100)
    await fake.answer(); // [250, 350)
    document.need(1100);
    await fake.answer(); // [350, 550), then the new run starts
    await fake.answerAll();
    const asked = fake.asked.map((t) => [text.indexOf(t), t.length + 1]);
    expect(asked).toContainEqual([100, 150]); // a gap piece cut short by the made piece after it
    expect(asked).toContainEqual([550, 400]); // the next gap still gets full-size pieces
    expect(document.status()).toBe("done");
  });

  it("lets a listener call need(), cancel() or unsubscribe while it's being notified", async () => {
    const fake = fakeEngine();
    const text = sentences(10, 50);
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    const stop = document.onChange(() => {
      document.need(400);
      stop();
    });
    const later: string[] = [];
    document.onChange(() => later.push(document.status()));
    await fake.answer(); // [0, 100); the listener asks for 400 while [100, 300) is next
    expect(text.indexOf(fake.pending[0].text)).toBe(400);
    document.onChange(() => document.cancel());
    await fake.answer();
    expect(document.status()).toBe("cancelled");
    expect(fake.pending).toEqual([]);
    expect(later.at(-1)).toBe("cancelled");
  });

  it("keeps making pieces when a listener throws, and reports the error", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(10, 50), { voice: "af_heart" });
    const reported: unknown[] = [];
    const report = (reason: unknown) => reported.push(reason);
    process.on("unhandledRejection", report);
    try {
      document.onChange(() => {
        throw new Error("listener broke");
      });
      const seen: number[] = [];
      document.onChange(() => seen.push(document.pieces().length));
      await fake.answerAll();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(document.status()).toBe("done");
      expect(seen.at(-1)).toBe(document.pieces().length);
      expect(reported.length).toBeGreaterThan(0);
      expect((reported[0] as Error).message).toBe("listener broke");
    } finally {
      process.off("unhandledRejection", report);
    }
  });

  it("stops on cancel: ignores the answer in flight and asks for nothing more", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(10, 50), { voice: "af_heart" });
    await fake.started();
    const changes = count(document);
    document.cancel();
    expect(document.status()).toBe("cancelled");
    expect(changes()).toBe(1);
    await fake.answer();
    expect(document.pieces()).toEqual([]);
    expect(fake.pending).toEqual([]);
    expect(changes()).toBe(1);
    document.cancel();
    expect(changes()).toBe(1);
  });

  it("stops at the first failure, keeping the made pieces and the message", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(10, 50), { voice: "af_heart" });
    await fake.answer();
    await fake.answer(new Error("Speech engine not reachable"));
    expect(document.status()).toBe("failed");
    expect(document.error()).toBe("Speech engine not reachable");
    expect(document.pieces().length).toBe(1);
    expect(fake.pending).toEqual([]);
    document.need(400);
    expect(fake.pending).toEqual([]);
  });

  it("fails when the engine's timings are for different text", async () => {
    const mismatched: SpeechEngine = {
      voices: async () => ["af_heart"],
      synthesize: async () => ({ timing: timingOf("Something else."), audio: "x.wav" }),
    };
    const document = createSpeechDocument(mismatched, "One two.", { voice: "af_heart" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.status()).toBe("failed");
    expect(document.error()).toMatch(/different text/);
  });
});
```

- [ ] **Step 3: Run them to make sure they fail**

```bash
npx vitest run --root core src/speech/document.test.ts
```

Expected: FAIL with `Error: Cannot find module './document' imported from …/document.test.ts`.

- [ ] **Step 4: Implement**

`core/src/speech/document.ts`:

```ts
import { firstNot } from "../search";
import { sentenceBoundaries } from "../text/sentences";
import { type SourceFormat, toSpeakable } from "../text/speakable/build";
import { placeWords } from "../timing/place";
import { cutPiece, FIRST_PIECE, MAX_PIECE, nextSize, SAYABLE } from "./pieces";
import type { SpeechDocument, SpeechDocumentStatus, SpeechEngine, SpeechPiece } from "./types";

export interface DocumentOptions {
  voice: string;
  /** How to read the source. Default "text". */
  format?: SourceFormat;
}

/** A run of pieces: where its next piece starts, and that piece's size limit. */
interface Run {
  from: number;
  size: number;
  /** Filling in gaps after the text's end was reached: every piece may be full size. */
  fill: boolean;
}

function message(err: unknown): string {
  return err instanceof Error ? err.message || err.name : String(err);
}

/**
 * Rewrite `source` into speakable text and start making its speech, piece by piece, one request at a
 * time, as soon as the current task is done. Throws Error("Nothing to read.") when the speakable text has no letter or digit,
 * without calling the engine.
 *
 * A run starts with a short piece, and each next one may be twice as long (see nextSize). A run skips over
 * pieces already made and goes on after them; at the end of the text, making goes back to the earliest
 * unmade text. `need()` starts a new run at the sentence holding an offset.
 */
export function createSpeechDocument(engine: SpeechEngine, source: string, options: DocumentOptions): SpeechDocument {
  const speakable = toSpeakable(source, { format: options.format });
  const text = speakable.speakable;
  if (!SAYABLE.test(text)) throw new Error("Nothing to read.");
  const textStart = text.length - text.trimStart().length;
  const textEnd = text.trimEnd().length;
  const boundaries = sentenceBoundaries(text);
  const listeners = new Set<() => void>();
  let pieces: readonly SpeechPiece[] = [];
  let status: SpeechDocumentStatus = "making";
  let error: string | null = null;
  let run: Run = { from: textStart, size: FIRST_PIECE, fill: false };
  /** The piece being requested, if any. */
  let inFlight: { start: number; end: number } | null = null;

  function changed(): void {
    for (const listener of [...listeners]) {
      if (!listeners.has(listener)) continue;
      try {
        listener();
      } catch (err) {
        void Promise.reject(err); // report it, without stopping the document or the other listeners
      }
    }
  }

  /** Index of the first piece starting after `offset`. */
  const piecesUpTo = (offset: number) => firstNot(pieces, (p) => p.start <= offset);

  function pieceAt(offset: number): SpeechPiece | null {
    const piece = pieces[piecesUpTo(offset) - 1];
    return piece && offset < piece.end ? piece : null;
  }

  /** The first offset from `offset` on that no made piece covers. */
  function skipMade(offset: number): number {
    for (let piece = pieceAt(offset); piece; piece = pieceAt(offset)) offset = piece.end;
    return offset;
  }

  async function make(start: number, end: number): Promise<void> {
    let piece: SpeechPiece;
    try {
      const speech = await engine.synthesize({ text: text.slice(start, end).trim(), voice: options.voice });
      if (status !== "making") return; // cancelled while it was in flight
      piece = { start, end, audio: speech.audio, ...placeWords(speakable, boundaries, start, end, speech.timing) };
    } catch (err) {
      if (status !== "making") return;
      status = "failed";
      error = message(err);
      changed();
      return;
    }
    const at = piecesUpTo(start);
    pieces = [...pieces.slice(0, at), piece, ...pieces.slice(at)];
    changed();
  }

  /** Request the next piece, unless one is in flight or making has stopped. */
  function pump(): void {
    if (inFlight || status !== "making") return;
    run.from = skipMade(run.from);
    if (run.from >= textEnd) {
      const gap = skipMade(textStart);
      if (gap >= textEnd) {
        status = "done";
        changed();
        return;
      }
      run = { from: gap, size: MAX_PIECE, fill: true };
    }
    const current = run;
    const start = current.from;
    const end = cutPiece(text, boundaries, start, pieces[piecesUpTo(start)]?.start ?? textEnd, current.size);
    inFlight = { start, end };
    void make(start, end).then(() => {
      inFlight = null;
      if (run === current) {
        current.from = end;
        if (!current.fill) current.size = nextSize(end - start);
      }
      pump();
    });
  }

  function need(offset: number): void {
    if (status !== "making" || offset < textStart || offset >= textEnd || pieceAt(offset)) return;
    if (inFlight && inFlight.start <= offset && offset < inFlight.end) return; // already on its way
    // The unmade stretch holding `offset` starts where the last piece before it ends, made or in flight.
    const madeEnd = pieces[piecesUpTo(offset) - 1]?.end ?? textStart;
    const gapStart = inFlight && inFlight.end <= offset ? Math.max(madeEnd, inFlight.end) : madeEnd;
    let start = Math.max(gapStart, boundaries[firstNot(boundaries, (b) => b <= offset) - 1] ?? textStart);
    // The run's own stretch ends at the next piece after `offset`, made or in flight.
    const nextMade = pieces[piecesUpTo(offset)]?.start ?? textEnd;
    const stretchEnd = inFlight && inFlight.start > offset ? Math.min(nextMade, inFlight.start) : nextMade;
    // Never leave text with nothing to say on either side of the run's start: it couldn't be made on its own.
    if (!SAYABLE.test(text.slice(gapStart, start)) || !SAYABLE.test(text.slice(start, stretchEnd))) start = gapStart;
    if (run.from === start) return;
    run = { from: start, size: FIRST_PIECE, fill: false };
    pump();
  }

  // Start right after this task, so a need() made straight away (e.g. by reader.replace) decides where.
  void Promise.resolve().then(pump);
  return {
    speakable,
    voice: options.voice,
    textStart,
    textEnd,
    status: () => status,
    error: () => error,
    pieces: () => pieces,
    pieceAt,
    need,
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    cancel() {
      if (status !== "making") return;
      status = "cancelled";
      changed();
    },
  };
}
```

- [ ] **Step 5: Export it**

In `core/src/index.ts`:

Replace:

```ts
// Speech: turn source text into timed speech through a SpeechEngine, ready for a Reader.
export type { Speech, SpeechEngine, SpeechRequest } from "./speech/types";
export type { PrepareOptions, PreparedSpeech } from "./speech/prepare";
export { prepareSpeech } from "./speech/prepare";
```

with:

```ts
// Speech: turn source text into timed speech through a SpeechEngine, ready for a Reader.
export type {
  Speech,
  SpeechDocument,
  SpeechDocumentStatus,
  SpeechEngine,
  SpeechPiece,
  SpeechRequest,
} from "./speech/types";
export type { DocumentOptions } from "./speech/document";
export { createSpeechDocument } from "./speech/document";
export { spokenOffsetOf } from "./text/speakable/map";
export type { PrepareOptions, PreparedSpeech } from "./speech/prepare";
export { prepareSpeech } from "./speech/prepare";
```

- [ ] **Step 6: Run everything**

```bash
npx vitest run --root core src/speech/document.test.ts
npm test
npm run typecheck
```

Expected: `Tests  19 passed (19)` for the file, then Core `327 passed (327)` and the experiment `2 passed (2)`. The typecheck exits 0.

- [ ] **Step 7: Commit**

```bash
git add core/src/speech/document.ts core/src/speech/document.test.ts core/src/speech/types.ts core/src/index.ts
git commit -m "feat(core): speech documents made piece by piece in the background"
```

---

### Task 4: The Reader plays a document

This task changes the Reader's API. The experiment page uses the old one, so the page's typecheck fails from here until Task 5. Core's tests and typecheck pass.

**Files:**
- Create: `core/src/reader/fakeDocument.ts`
- Replace: `core/src/reader/reader.ts`, `core/src/reader/reader.test.ts` (whole files shown)
- Modify: `core/src/reader/types.ts`, `core/src/reader/fakeAudio.ts`, `core/src/index.ts`
- Delete: `core/src/speech/prepare.ts`, `core/src/speech/prepare.test.ts`

- [ ] **Step 1: The new types**

In `core/src/reader/types.ts`:

Edit 1 of 6. Replace:

```ts
import type { Timeline } from "../timing/types";

/** Something the audio adapter can load: a URL today. Sub-project 3 may widen this. */
export type AudioSource = string;
```

with:

```ts
import type { SpeechDocument } from "../speech/types";
import type { TimelineWord } from "../timing/types";
import type { Range } from "../words";

/** Something the audio adapter can load: a URL today. */
export type AudioSource = string;
```

Edit 2 of 6. Replace:

```ts
   */
  load(source: AudioSource): Promise<void>;
  /** A no-op when already playing. Rejects only on real failures; interruptions (a pause or load before play settles) resolve quietly. */
  play(): Promise<void>;
```

with:

```ts
   */
  load(source: AudioSource): Promise<void>;
  /** A hint that `source` is probably the next load(): start fetching it. The port may ignore it. */
  preload(source: AudioSource): void;
  /** A no-op when already playing. Rejects only on real failures; interruptions (a pause or load before play settles) resolve quietly. */
  play(): Promise<void>;
```

Edit 3 of 6. Replace:

```ts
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
```

with:

```ts
/**
 * - "empty": nothing loaded. "loading": waiting for new speech to start (after load or replace).
 * - "buffering": playback or a seek wants text that isn't made yet; it continues when it is.
 * - "stopped": loaded and not playing, at the beginning with no current word.
 * - "playing".
 * - "paused": not playing, somewhere after the beginning (after a pause or a seek).
 * - "ended": the speech played to its end; play() starts again from the beginning.
 */
export type ReaderStatus = "empty" | "loading" | "buffering" | "stopped" | "playing" | "paused" | "ended";

/** A sentence's place: from its first word to its last placed word. */
export interface SentenceRange {
  spoken: Range;
  /** null when none of its words is placed on the source text. */
  source: Range | null;
}

/** An immutable snapshot of a Reader. A new snapshot is made only when a field changes. */
export interface ReaderState {
  readonly status: ReaderStatus;
  /** The speech being read (or about to be); null when empty. */
  readonly document: SpeechDocument | null;
  /** The word being read, or last read; null at the beginning and while loading or buffering. */
  readonly currentWord: TimelineWord | null;
  /** The sentence holding currentWord, or null. */
  readonly currentSentence: SentenceRange | null;
  /** Playback rate. Kept across load and replace. Starts at 1. */
  readonly speed: number;
```

Edit 4 of 6. Replace:

```ts
/**
 * Plays one timeline's audio and tracks the reading position. See the Reader spec for exact behavior.
 * seekToWord and the sentence skips do nothing while the status is "empty" or "loading". During a replace,
 * play, pause and stop decide how the new speech starts; otherwise they too do nothing while loading.
 * setSpeed always applies, and the speed is kept across loads.
 */
export interface Reader {
```

with:

```ts
/**
 * Plays a speech document piece by piece and tracks the reading position. See the Reader and fast first
 * audio specs for exact behavior. seekTo does nothing while "empty" or "loading", and the sentence skips
 * also do nothing while buffering. During a replace, play, pause and stop decide how the new speech
 * starts; otherwise they too do nothing while loading. setSpeed always applies, and the speed is kept
 * across loads.
 */
export interface Reader {
```

Edit 5 of 6. Replace:

```ts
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
```

with:

```ts
   */
  subscribe(listener: (state: ReaderState) => void): () => void;

  /**
   * Read `document` from the beginning, stopped, once its first piece is made. The Reader owns it from
   * now on, and cancels it when another document replaces it, or on unload and dispose. Never rejects:
   * failures land in `error`. Resolves once reading can start, or has failed, or a newer load superseded it.
   */
  load(document: SpeechDocument): Promise<void>;
  /** Read new speech for the same text (e.g. another voice), keeping the place and play/pause. Never rejects; resolves like `load`. */
  replace(document: SpeechDocument): Promise<void>;
  /** Play or resume; from "ended", start again from the beginning. A failure lands in `error`. */
  play(): void;
```

Edit 6 of 6. Replace:

```ts
  /** Pause and rewind to the beginning. */
  stop(): void;
  /** Jump to word `index` and highlight it; unless playing, the status becomes "paused". Does nothing for an index out of range. */
  seekToWord(index: number): void;
  /** Go back a sentence, or restart the current one when more than RESTART_THRESHOLD seconds into it. */
  previousSentence(): void;
```

with:

```ts
  /** Pause and rewind to the beginning. */
  stop(): void;
  /**
   * Jump to the first word at or after speakable offset `spokenOffset`; unless playing, the status becomes
   * "paused". Text not made yet is made next, while buffering. Does nothing for an offset outside the text.
   */
  seekTo(spokenOffset: number): void;
  /** Go back a sentence, or restart the current one when more than RESTART_THRESHOLD seconds into it. */
  previousSentence(): void;
```

- [ ] **Step 2: Record `preload` in the fake audio**

In `core/src/reader/fakeAudio.ts`:

Replace:

```ts
      return new Promise<void>((resolve, reject) => pending.push({ source, resolve, reject }));
    },
    play() {
      calls.push("play");
```

with:

```ts
      return new Promise<void>((resolve, reject) => pending.push({ source, resolve, reject }));
    },
    preload(source) {
      calls.push(`preload ${source}`);
    },
    play() {
      calls.push("play");
```

- [ ] **Step 3: A fake document for the tests**

`core/src/reader/fakeDocument.ts`:

```ts
import { identitySpeakable } from "../text/speakable/build";
import type { SpeechDocument, SpeechDocumentStatus, SpeechPiece } from "../speech/types";

/** A SpeechDocument for tests: its pieces are planned up front, and each appears only when the test makes it. */
export interface FakeDocument extends SpeechDocument {
  /** Every need() offset, in order. */
  readonly needs: number[];
  /** Every planned piece, made or not, in order. */
  readonly plan: readonly SpeechPiece[];
  /** Make planned piece `index` (0-based). */
  make(index: number): void;
  /** Fail with `message`, as when the engine stops answering. */
  fail(message: string): void;
}

/**
 * A document reading `pieceTexts` joined together (include each piece's trailing space). Every
 * space-separated token is a word lasting 0.8 s, one per second from 0 in its piece's audio; a word ending
 * in . ! or ? ends a sentence. Piece `i`'s audio is `${name}${i}.wav`.
 */
export function createFakeDocument(pieceTexts: string[], name = "p"): FakeDocument {
  const text = pieceTexts.join("");
  const plan: SpeechPiece[] = [];
  let start = 0;
  pieceTexts.forEach((pieceText, i) => {
    const words: SpeechPiece["words"] = [];
    const sentenceStarts: number[] = [];
    let sentenceEnded = true;
    for (const match of pieceText.matchAll(/\S+/g)) {
      const at = start + (match.index ?? 0);
      const range = { start: at, end: at + match[0].length };
      if (sentenceEnded) sentenceStarts.push(words.length);
      sentenceEnded = /[.!?]$/.test(match[0]);
      words.push({ text: match[0], start: words.length, end: words.length + 0.8, spoken: range, source: range });
    }
    plan.push({ start, end: start + pieceText.length, audio: `${name}${i}.wav`, words, sentenceStarts });
    start += pieceText.length;
  });
  const textEnd = text.trimEnd().length;
  plan[plan.length - 1].end = textEnd;
  const listeners = new Set<() => void>();
  const needs: number[] = [];
  let made: SpeechPiece[] = [];
  let status: SpeechDocumentStatus = "making";
  let error: string | null = null;
  const changed = () => {
    for (const listener of [...listeners]) listener();
  };

  return {
    speakable: identitySpeakable(text),
    voice: name,
    textStart: 0,
    textEnd,
    needs,
    plan,
    status: () => status,
    error: () => error,
    pieces: () => made,
    pieceAt: (offset) => made.find((p) => p.start <= offset && offset < p.end) ?? null,
    need: (offset) => {
      needs.push(offset);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    cancel() {
      if (status !== "making") return;
      status = "cancelled";
      changed();
    },
    make(index) {
      made = [...made, plan[index]].sort((a, b) => a.start - b.start);
      if (made.length === plan.length) status = "done";
      changed();
    },
    fail(message) {
      status = "failed";
      error = message;
      changed();
    },
  };
}
```

- [ ] **Step 4: Replace the whole of `core/src/reader/reader.test.ts` with the failing tests**

```ts
import { describe, expect, it } from "vitest";
import { createFakeAudio } from "./fakeAudio";
import { createFakeDocument } from "./fakeDocument";
import { createReader } from "./reader";
import type { Reader, ReaderState } from "./types";

// Three pieces. Each word lasts 0.8 s, one per second from 0 in its piece's audio.
//   p0 [0, 16):  "One." "Two" "three."   sentences: One. | Two three.
//   p1 [16, 32): "Four." "Five" "six."   sentences: Four. | Five six.
//   p2 [32, 38): "Seven."
const TEXTS = ["One. Two three. ", "Four. Five six. ", "Seven."];
const at = (word: string) => TEXTS.join("").indexOf(word);

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const word = (reader: Reader) => reader.getState().currentWord?.text ?? null;
const status = (reader: Reader) => reader.getState().status;

function setup(name = "p") {
  const audio = createFakeAudio();
  const reader = createReader(audio);
  const document = createFakeDocument(TEXTS, name);
  const states: ReaderState[] = [];
  reader.subscribe((state) => states.push(state));
  /** The port calls made since the last time this was called. */
  const calls = () => audio.calls.splice(0);
  return { audio, reader, document, states, calls };
}

/** A Reader with the first piece made and loaded: "stopped" at the beginning. */
async function loaded(name = "p") {
  const t = setup(name);
  t.document.make(0);
  const done = t.reader.load(t.document);
  t.audio.resolveLoad(`${name}0.wav`);
  await done;
  t.calls();
  return t;
}

/** Like `loaded`, then playing. */
async function playing(name = "p") {
  const t = await loaded(name);
  t.reader.play();
  t.calls();
  return t;
}

describe("a new Reader", () => {
  it("starts empty", () => {
    const { reader } = setup();
    expect(reader.getState()).toEqual({
      status: "empty",
      document: null,
      currentWord: null,
      currentSentence: null,
      speed: 1,
      error: null,
    });
  });

  it("ignores playback commands while empty", () => {
    const { reader, calls } = setup();
    reader.play();
    reader.pause();
    reader.stop();
    reader.seekTo(0);
    reader.nextSentence();
    reader.previousSentence();
    expect(calls()).toEqual([]);
    expect(status(reader)).toBe("empty");
  });
});

describe("load", () => {
  it("waits for the first piece, then loads its audio and is stopped at the beginning", async () => {
    const { reader, document, audio, calls } = setup();
    const done = reader.load(document);
    expect(reader.getState()).toMatchObject({ status: "loading", document, currentWord: null });
    expect(document.needs).toEqual([0]);
    expect(calls()).not.toContain("play");
    document.make(0);
    expect(calls()).toEqual(["load p0.wav"]);
    audio.resolveLoad("p0.wav");
    await done;
    expect(calls()).toEqual(["rate 1"]);
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null, error: null });
  });

  it("starts at once when the first piece is already made", async () => {
    const { reader, document, audio, calls } = setup();
    document.make(0);
    const done = reader.load(document);
    expect(calls()).toEqual(["load p0.wav"]);
    audio.resolveLoad("p0.wav");
    await done;
    expect(status(reader)).toBe("stopped");
  });

  it("ignores commands while loading", async () => {
    const { reader, document, calls } = setup();
    void reader.load(document);
    calls();
    reader.play();
    reader.seekTo(at("Two"));
    reader.nextSentence();
    expect(calls()).toEqual([]);
    expect(status(reader)).toBe("loading");
  });

  it("preloads the next piece as soon as it's made", async () => {
    const { reader, document, calls } = await loaded();
    document.make(1);
    expect(calls()).toEqual(["preload p1.wav"]);
    document.make(2);
    expect(calls()).toEqual([]); // p2 comes after p1, not after the piece being read
    expect(status(reader)).toBe("stopped");
  });

  it("preloads the next piece again after moving away and back", async () => {
    const { reader, document, audio, calls } = await loaded();
    document.make(1);
    reader.seekTo(at("Five"));
    audio.resolveLoad("p1.wav");
    await flush();
    reader.seekTo(at("Two"));
    audio.resolveLoad("p0.wav");
    await flush();
    expect(calls().filter((c) => c === "preload p1.wav").length).toBe(2);
  });

  it("preloads at once when the next piece is made before the first one loads", async () => {
    const { reader, document, audio, calls } = setup();
    document.make(0);
    document.make(1);
    const done = reader.load(document);
    audio.resolveLoad("p0.wav");
    await done;
    expect(calls()).toEqual(["load p0.wav", "rate 1", "preload p1.wav"]);
  });

  it("ends up empty with an error when the first piece's audio fails to load", async () => {
    const { reader, document, audio } = setup();
    document.make(0);
    const done = reader.load(document);
    audio.rejectLoad("p0.wav", "Bad audio");
    await done;
    expect(reader.getState()).toMatchObject({ status: "empty", document: null, error: "Bad audio" });
    expect(document.status()).toBe("cancelled");
  });

  it("ends up empty with the document's error when it fails before the first piece", async () => {
    const { reader, document } = setup();
    const done = reader.load(document);
    document.fail("Speech engine not reachable");
    await done;
    expect(reader.getState()).toMatchObject({ status: "empty", document: null, error: "Speech engine not reachable" });
  });

  it("lets the newest load win, cancels the one it replaces, and settles the older promise", async () => {
    const a = setup("a");
    const b = createFakeDocument(TEXTS, "b");
    a.document.make(0);
    b.make(0);
    let firstDone = false;
    void a.reader.load(a.document).then(() => (firstDone = true));
    const second = a.reader.load(b);
    await flush();
    expect(firstDone).toBe(true);
    expect(a.document.status()).toBe("cancelled");
    a.audio.resolveLoad("a0.wav"); // stale
    await flush();
    expect(status(a.reader)).toBe("loading");
    a.audio.resolveLoad("b0.wav");
    await second;
    expect(a.reader.getState()).toMatchObject({ status: "stopped", document: b });
  });

  it("ignores a failure of an older load", async () => {
    const a = setup("a");
    const b = createFakeDocument(TEXTS, "b");
    a.document.make(0);
    b.make(0);
    void a.reader.load(a.document);
    void a.reader.load(b);
    a.audio.rejectLoad("a0.wav", "Old failure");
    await flush();
    expect(a.reader.getState()).toMatchObject({ status: "loading", error: null });
  });
});

describe("playing", () => {
  it("follows the audio's playing and paused events", async () => {
    const { reader, audio } = await loaded();
    reader.play();
    expect(status(reader)).toBe("playing");
    audio.emit({ type: "paused" }); // e.g. an OS media key
    expect(status(reader)).toBe("paused");
  });

  it("moves the current word and sentence on ticks, notifying only on change", async () => {
    const { reader, audio, states } = await playing();
    states.length = 0;
    audio.advance(0.5);
    expect(word(reader)).toBe("One.");
    expect(reader.getState().currentSentence).toEqual({ spoken: { start: 0, end: 4 }, source: { start: 0, end: 4 } });
    audio.advance(0.2);
    expect(states.length).toBe(1);
    audio.advance(0.5); // "Two": a new sentence
    const sentence = reader.getState().currentSentence;
    expect(sentence).toEqual({ spoken: { start: 5, end: 15 }, source: { start: 5, end: 15 } });
    audio.advance(1); // "three.": same sentence, same object
    expect(word(reader)).toBe("three.");
    expect(reader.getState().currentSentence).toBe(sentence);
  });

  it("ignores ticks unless playing", async () => {
    const { reader, audio } = await loaded();
    audio.advance(1);
    expect(word(reader)).toBeNull();
  });

  it("records a failed play as an error", async () => {
    const { reader, audio } = await loaded();
    audio.failNextPlay = new Error("Autoplay blocked");
    reader.play();
    await flush();
    expect(reader.getState()).toMatchObject({ error: "Autoplay blocked" });
  });

  it("records a playback error and pauses", async () => {
    const { reader, audio } = await playing();
    audio.emit({ type: "error", message: "Decode failed" });
    expect(reader.getState()).toMatchObject({ status: "paused", error: "Decode failed" });
  });

  it("plays on into the next piece when it's made, at the same speed", async () => {
    const { reader, document, audio, calls } = await playing();
    reader.setSpeed(1.5);
    document.make(1);
    calls();
    audio.end();
    expect(calls()).toEqual(["load p1.wav"]);
    audio.resolveLoad("p1.wav");
    await flush();
    expect(calls()).toEqual(["rate 1.5", "seek 0", "play"]);
    expect(status(reader)).toBe("playing");
    audio.advance(0.1);
    expect(word(reader)).toBe("Four.");
  });

  it("buffers at a piece's end when the next isn't made, then plays on when it is", async () => {
    const { reader, document, audio, calls } = await playing();
    audio.advance(2.5);
    audio.end();
    expect(reader.getState()).toMatchObject({ status: "buffering", currentWord: null });
    expect(document.needs).toContain(16);
    document.make(1);
    expect(calls()).toContain("load p1.wav");
    audio.resolveLoad("p1.wav");
    await flush();
    expect(status(reader)).toBe("playing");
  });

  it("ends after the last piece", async () => {
    const { reader, document, audio } = await playing();
    document.make(1);
    document.make(2);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    audio.end();
    audio.resolveLoad("p2.wav");
    await flush();
    audio.advance(0.5);
    audio.end();
    expect(reader.getState()).toMatchObject({ status: "ended", currentWord: expect.objectContaining({ text: "Seven." }) });
  });
});

describe("seekTo", () => {
  it("jumps to the first word at or after an offset in the piece being read, paused unless playing", async () => {
    const { reader, calls } = await loaded();
    reader.seekTo(at("three"));
    expect(calls()).toEqual(["seek 2"]);
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: expect.objectContaining({ text: "three." }) });
    reader.seekTo(at("One") + 2); // inside "One.": the next word
    expect(word(reader)).toBe("Two");
  });

  it("keeps playing when seeking while playing", async () => {
    const { reader } = await playing();
    reader.seekTo(at("Two"));
    expect(status(reader)).toBe("playing");
  });

  it("moves to another made piece and lands on the word", async () => {
    const { reader, document, audio, calls } = await loaded();
    document.make(1);
    calls();
    reader.seekTo(at("six"));
    expect(calls()).toEqual(["load p1.wav"]);
    audio.resolveLoad("p1.wav");
    await flush();
    expect(calls()).toEqual(["rate 1", "seek 2"]);
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: expect.objectContaining({ text: "six." }) });
  });

  it("buffers on text that isn't made, asks for it, then lands on the exact word and plays", async () => {
    const { reader, document, audio, calls } = await playing();
    reader.seekTo(at("Five"));
    expect(reader.getState()).toMatchObject({ status: "buffering", currentWord: null, currentSentence: null });
    expect(document.needs).toContain(at("Five"));
    expect(calls()).toEqual(["pause"]);
    document.make(1);
    audio.resolveLoad("p1.wav");
    await flush();
    expect(calls()).toEqual(["load p1.wav", "rate 1", "seek 1", "play"]);
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: expect.objectContaining({ text: "Five" }) });
  });

  it("is paused, not buffering, when seeking into unmade text while not playing", async () => {
    const { reader, document, audio } = await loaded();
    reader.seekTo(at("Five"));
    expect(status(reader)).toBe("paused");
    document.make(1);
    audio.resolveLoad("p1.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: expect.objectContaining({ text: "Five" }) });
  });

  it("pauses while a made piece's audio loads during play", async () => {
    const { reader, document, audio, calls } = await playing();
    document.make(1);
    reader.seekTo(at("six"));
    expect(status(reader)).toBe("playing");
    reader.pause();
    expect(status(reader)).toBe("paused");
    audio.resolveLoad("p1.wav");
    await flush();
    expect(calls()).not.toContain("play");
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: expect.objectContaining({ text: "six." }) });
  });

  it("lands without a word on a piece that has none", async () => {
    const t = setup();
    const document = createFakeDocument(["One. ", "   ", "Two. Three."]);
    document.make(0);
    document.make(1);
    document.make(2);
    const done = t.reader.load(document);
    t.audio.resolveLoad("p0.wav");
    await done;
    t.reader.seekTo(8); // "Two."
    t.audio.resolveLoad("p2.wav");
    await flush();
    t.reader.previousSentence(); // back into the empty piece
    t.audio.resolveLoad("p1.wav");
    await flush();
    expect(t.reader.getState()).toMatchObject({ status: "paused", currentWord: null });
  });

  it("pauses while buffering: lands paused when the piece comes, and play then plays", async () => {
    const { reader, document, audio, calls } = await playing();
    reader.seekTo(at("Five"));
    reader.pause();
    expect(status(reader)).toBe("paused");
    reader.play();
    expect(status(reader)).toBe("buffering");
    reader.pause();
    document.make(1);
    audio.resolveLoad("p1.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: expect.objectContaining({ text: "Five" }) });
    calls();
    reader.play();
    expect(calls()).toEqual(["play"]);
    expect(status(reader)).toBe("playing");
  });

  it("goes to the next piece's first word from after a piece's last word", async () => {
    const { reader, document } = await loaded();
    reader.seekTo(at("three.") + 6); // the space after "three."
    expect(document.needs).toContain(16);
  });

  it("ignores an offset outside the text", async () => {
    const { reader, calls } = await loaded();
    reader.seekTo(-1);
    reader.seekTo(38);
    expect(calls()).toEqual([]);
  });
});

describe("sentence skips", () => {
  it("skips to the next sentence in the piece, then to the next piece", async () => {
    const { reader, document, calls } = await loaded();
    reader.nextSentence();
    expect(word(reader)).toBe("Two");
    expect(calls()).toEqual(["seek 1"]);
    reader.nextSentence(); // last sentence of p0: on to p1, not made yet
    expect(document.needs).toContain(16);
    expect(status(reader)).toBe("paused");
  });

  it("does nothing in the text's last sentence", async () => {
    const { reader, document, audio } = await loaded();
    document.make(2);
    reader.seekTo(at("Seven"));
    audio.resolveLoad("p2.wav");
    await flush();
    const before = reader.getState();
    reader.nextSentence();
    expect(reader.getState()).toBe(before);
  });

  it("goes back a sentence near a sentence start, and restarts the sentence later on", async () => {
    const { reader, audio } = await playing();
    audio.advance(1.2); // "Two", 0.2 s into its sentence
    reader.previousSentence();
    expect(word(reader)).toBe("One.");
    audio.advance(1.5); // into "Two", 0.5 s in
    audio.advance(1.0); // "three.", 1.5 s into the sentence
    reader.previousSentence();
    expect(word(reader)).toBe("Two");
  });

  it("goes back from a piece's first sentence to the last sentence of the piece before", async () => {
    const { reader, document, audio, calls } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    audio.advance(0.3); // "Four."
    calls();
    reader.previousSentence();
    expect(calls()).toEqual(["load p0.wav"]);
    audio.resolveLoad("p0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: expect.objectContaining({ text: "Two" }) });
  });

  it("goes back into a piece that isn't made: buffers, then lands on that sentence's start", async () => {
    const { reader, document, audio } = await loaded();
    document.make(1);
    reader.seekTo(at("Four"));
    audio.resolveLoad("p1.wav");
    await flush();
    const fresh = createFakeDocument(TEXTS, "q");
    fresh.make(1);
    void reader.replace(fresh);
    audio.resolveLoad("q1.wav");
    await flush();
    expect(word(reader)).toBe("Four.");
    reader.play();
    reader.previousSentence();
    expect(status(reader)).toBe("buffering");
    expect(fresh.needs).toContain(15);
    fresh.make(0);
    audio.resolveLoad("q0.wav");
    await flush();
    expect(word(reader)).toBe("Two");
  });

  it("ignores skips while buffering", async () => {
    const { reader, calls } = await playing();
    reader.seekTo(at("Five"));
    calls();
    reader.nextSentence();
    reader.previousSentence();
    expect(calls()).toEqual([]);
    expect(status(reader)).toBe("buffering");
  });
});

describe("stop and end", () => {
  it("stops in the first piece: rewinds and stays stopped after the paused event", async () => {
    const { reader, audio, calls } = await playing();
    audio.advance(1.5);
    reader.stop();
    expect(calls()).toEqual(["pause", "seek 0"]);
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null, currentSentence: null });
  });

  it("stops in a later piece: goes back to the first piece, stopped", async () => {
    const { reader, document, audio, calls } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    calls();
    reader.stop();
    expect(status(reader)).toBe("stopped");
    expect(calls()).toEqual(["pause", "load p0.wav"]);
    audio.resolveLoad("p0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("stops while buffering", async () => {
    const { reader, audio } = await playing();
    reader.seekTo(at("Five"));
    reader.stop();
    audio.resolveLoad("p0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("publishes one snapshot when play after the end also clears an error", async () => {
    const t = setup();
    const document = createFakeDocument(["One. Two."]);
    document.make(0);
    const done = t.reader.load(document);
    t.audio.resolveLoad("p0.wav");
    await done;
    t.reader.play();
    t.audio.advance(1.5);
    t.audio.emit({ type: "error", message: "glitch" });
    t.audio.end();
    t.states.length = 0;
    t.reader.play();
    expect(t.states[0]).toMatchObject({ status: "ended", currentWord: null, error: null });
  });

  it("starts over on play after the end", async () => {
    const t = setup();
    const document = createFakeDocument(["One. Two."]);
    document.make(0);
    const done = t.reader.load(document);
    t.audio.resolveLoad("p0.wav");
    await done;
    t.reader.play();
    t.audio.advance(1.5);
    t.audio.end();
    expect(status(t.reader)).toBe("ended");
    t.calls();
    t.reader.play();
    expect(t.calls()).toEqual(["seek 0", "play"]);
    expect(t.reader.getState()).toMatchObject({ status: "playing", currentWord: null });
  });

  it("starts over from the first piece when the end was in a later one", async () => {
    const { reader, document, audio, calls } = await playing();
    document.make(1);
    document.make(2);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    audio.end();
    audio.resolveLoad("p2.wav");
    await flush();
    audio.end();
    calls();
    reader.play();
    expect(calls()).toEqual(["load p0.wav"]);
    audio.resolveLoad("p0.wav");
    await flush();
    expect(status(reader)).toBe("playing");
  });

  it("keeps a seek made after the end: play continues from there", async () => {
    const t = setup();
    const document = createFakeDocument(["One. Two."]);
    document.make(0);
    const done = t.reader.load(document);
    t.audio.resolveLoad("p0.wav");
    await done;
    t.reader.play();
    t.audio.end();
    t.reader.seekTo(0);
    expect(status(t.reader)).toBe("paused");
    t.calls();
    t.reader.play();
    expect(t.calls()).toEqual(["play"]);
  });
});

describe("a failed document", () => {
  it("pauses with the error when playback needs text that will never be made", async () => {
    const { reader, document, audio } = await playing();
    audio.end();
    document.fail("Speech engine not reachable");
    expect(reader.getState()).toMatchObject({ status: "paused", error: "Speech engine not reachable" });
  });

  it("still seeks within made pieces, without reloading the one it was on", async () => {
    const { reader, document, calls } = await loaded();
    reader.seekTo(at("Five"));
    document.fail("Speech engine not reachable");
    calls();
    reader.seekTo(at("Two"));
    expect(calls()).toEqual(["seek 1"]);
    expect(word(reader)).toBe("Two");
  });

  it("doesn't fall back on a piece the port no longer holds", async () => {
    const { reader, document, audio, calls } = await playing();
    document.make(1);
    reader.seekTo(at("six")); // p1's audio starts loading
    reader.seekTo(at("Seven")); // unmade
    document.fail("Speech engine not reachable");
    audio.resolveLoad("p1.wav"); // stale: the port holds p1 now, not p0
    await flush();
    calls();
    reader.play();
    reader.nextSentence();
    expect(calls()).toEqual([]);
    expect(reader.getState()).toMatchObject({ status: "paused", error: "Speech engine not reachable" });
  });

  it("still plays and skips back over made pieces after stopping at a piece's end", async () => {
    const { reader, document, audio, calls } = await playing();
    audio.advance(2.5);
    audio.end();
    document.fail("Speech engine not reachable");
    calls();
    reader.previousSentence();
    expect(word(reader)).toBe("Two");
    reader.play();
    expect(calls()).toEqual(["seek 1", "play"]);
    expect(status(reader)).toBe("playing");
  });
});

describe("listeners acting while a piece lands", () => {
  it("settle load() when they only move on", async () => {
    const { reader, document, audio } = setup();
    document.make(0);
    let moved = false;
    reader.subscribe((state) => {
      if (!moved && state.status === "stopped") {
        moved = true;
        reader.seekTo(at("Seven")); // unmade
      }
    });
    let settled = false;
    void reader.load(document).then(() => (settled = true));
    audio.resolveLoad("p0.wav");
    await flush();
    expect(settled).toBe(true);
    expect(status(reader)).toBe("paused");
  });

  it("settle replace() when they only move on", async () => {
    const { reader, audio } = await loaded();
    reader.seekTo(at("three"));
    const next = createFakeDocument(TEXTS, "v");
    next.make(0);
    let moved = false;
    reader.subscribe((state) => {
      if (!moved && state.document === next && state.status === "paused") {
        moved = true;
        reader.seekTo(at("Seven")); // unmade
      }
    });
    let settled = false;
    void reader.replace(next).then(() => (settled = true));
    audio.resolveLoad("v0.wav");
    await flush();
    expect(settled).toBe(true);
  });

  it("keep a load they start on an empty-with-error snapshot pending", async () => {
    const { reader, document, audio } = setup();
    document.make(0);
    const fallback = createFakeDocument(TEXTS, "f");
    let settled = false;
    reader.subscribe((state) => {
      if (state.status === "empty" && state.error && !reader.getState().document) {
        void reader.load(fallback).then(() => (settled = true));
      }
    });
    void reader.load(document);
    audio.rejectLoad("p0.wav", "Bad audio");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "loading", document: fallback });
    expect(settled).toBe(false);
  });
});

describe("audio events while moving", () => {
  it("ignores an error from audio being replaced", async () => {
    const { reader, audio } = await playing();
    reader.seekTo(at("Five"));
    audio.emit({ type: "error", message: "old audio" });
    expect(reader.getState()).toMatchObject({ status: "buffering", error: null });
  });

  it("pauses audio that starts playing while buffering, e.g. from a media key", async () => {
    const { reader, audio, calls } = await playing();
    reader.seekTo(at("Five"));
    calls();
    audio.emit({ type: "playing" });
    expect(calls()).toEqual(["pause"]);
    expect(status(reader)).toBe("buffering");
  });

  it("is paused, not buffering, when the document fails inside need()", async () => {
    const { reader, document } = await playing();
    document.need = () => document.fail("boom");
    reader.seekTo(at("Five"));
    expect(reader.getState()).toMatchObject({ status: "paused", error: "boom" });
  });
});

describe("speed", () => {
  it("sets the audio rate and keeps it across loads", async () => {
    const { reader, audio, calls } = await loaded();
    reader.setSpeed(2);
    expect(calls()).toEqual(["rate 2"]);
    const next = createFakeDocument(TEXTS, "n");
    next.make(0);
    void reader.load(next);
    audio.resolveLoad("n0.wav");
    await flush();
    expect(calls()).toContain("rate 2");
    expect(reader.getState().speed).toBe(2);
  });

  it("rejects a speed that isn't a number above 0", async () => {
    const { reader } = await loaded();
    expect(() => reader.setSpeed(0)).toThrow(RangeError);
    expect(() => reader.setSpeed(Number.NaN)).toThrow(RangeError);
  });
});

describe("replace", () => {
  /** A second document for the same text, in another voice. */
  const other = (name = "v") => createFakeDocument(TEXTS, name);

  it("keeps the place while paused: asks the new document for it, and lands there", async () => {
    const { reader, audio, document } = await loaded();
    reader.seekTo(at("three"));
    const next = other();
    const done = reader.replace(next);
    expect(reader.getState()).toMatchObject({ status: "loading", document: next });
    expect(next.needs).toEqual([at("three")]);
    expect(document.status()).toBe("cancelled");
    next.make(0);
    audio.resolveLoad("v0.wav");
    await done;
    expect(reader.getState()).toMatchObject({ status: "paused", currentWord: expect.objectContaining({ text: "three." }) });
  });

  it("keeps the place and keeps playing", async () => {
    const { reader, audio } = await playing();
    audio.advance(1.2);
    const next = other();
    next.make(0);
    void reader.replace(next);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: expect.objectContaining({ text: "Two" }) });
  });

  it("stays stopped at the beginning when nothing was read yet", async () => {
    const { reader, audio } = await loaded();
    const next = other();
    next.make(0);
    void reader.replace(next);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("keeps a place that was still buffering", async () => {
    const { reader, audio } = await playing();
    reader.seekTo(at("Five"));
    const next = other();
    void reader.replace(next);
    expect(next.needs).toEqual([at("Five")]);
    next.make(1);
    audio.resolveLoad("v1.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: expect.objectContaining({ text: "Five" }) });
  });

  it("keeps the place of the last placed word when the current word has no place", async () => {
    const { reader, document, audio } = await playing();
    document.plan[1].words[2].spoken = null; // "six." can't be placed
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    audio.advance(2.2); // on "six."
    expect(word(reader)).toBe("six.");
    const next = other();
    void reader.replace(next);
    expect(next.needs).toEqual([at("Five")]);
  });

  it("stays stopped when a replace follows a stop that is still going back to the first piece", async () => {
    const { reader, document, audio } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    reader.stop(); // loading p0 again
    const next = other();
    next.make(0);
    void reader.replace(next);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("lets a listener's newer load win while a piece lands: no old audio plays", async () => {
    const { reader, audio, calls } = await playing();
    audio.advance(1.2);
    const next = other();
    next.make(0);
    const newer = other("b");
    let started = false;
    reader.subscribe((state) => {
      if (!started && state.document === next && state.status === "paused") {
        started = true;
        void reader.load(newer);
      }
    });
    void reader.replace(next);
    calls();
    audio.resolveLoad("v0.wav");
    await flush();
    expect(calls()).not.toContain("play");
    expect(reader.getState()).toMatchObject({ status: "loading", document: newer });
  });

  it("lets a newer load started on the word notification win too", async () => {
    const { reader, audio } = await playing();
    audio.advance(1.2);
    const next = other();
    next.make(0);
    const newer = other("b");
    let started = false;
    reader.subscribe((state) => {
      if (!started && state.document === next && state.currentWord) {
        started = true;
        void reader.load(newer);
      }
    });
    void reader.replace(next);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "loading", document: newer });
  });

  it("goes back to the new speech's beginning on a stop during a replace from a later piece", async () => {
    const { reader, document, audio } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    const next = other();
    void reader.replace(next);
    reader.stop();
    expect(next.needs).toContain(0);
    expect(status(reader)).toBe("loading");
    next.make(1);
    expect(status(reader)).toBe("loading");
    next.make(0);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("drops the old place's landing on a stop during a replace", async () => {
    const { reader, document, audio } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    const next = other();
    next.make(1);
    void reader.replace(next); // v1's audio starts loading
    reader.stop();
    next.make(0);
    audio.resolveLoad("v1.wav"); // stale
    audio.resolveLoad("v0.wav");
    await flush();
    expect(status(reader)).toBe("stopped");
    reader.play();
    audio.advance(0.3);
    expect(word(reader)).toBe("One.");
  });

  it("shows stopped while a stop waits for the new speech's first piece", async () => {
    const { reader, document, audio } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    const next = other();
    next.make(1);
    void reader.replace(next);
    audio.resolveLoad("v1.wav");
    await flush();
    reader.stop();
    expect(next.needs).toContain(0);
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("buffers when play is pressed while a stop waits for the new speech's first piece", async () => {
    const { reader, document, audio } = await playing();
    document.make(1);
    audio.end();
    audio.resolveLoad("p1.wav");
    await flush();
    const next = other();
    next.make(1);
    void reader.replace(next);
    audio.resolveLoad("v1.wav");
    await flush();
    reader.stop();
    reader.play();
    expect(status(reader)).toBe("buffering");
    next.make(0);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(status(reader)).toBe("playing");
  });

  it("returns to the original place after two quick replaces", async () => {
    const { reader, audio } = await loaded();
    reader.seekTo(at("three"));
    void reader.replace(other("v"));
    const last = other("w");
    void reader.replace(last);
    expect(last.needs).toEqual([at("three")]);
    last.make(0);
    audio.resolveLoad("w0.wav");
    await flush();
    expect(word(reader)).toBe("three.");
  });

  it("follows play, pause and stop pressed during a replace", async () => {
    const { reader, audio } = await loaded();
    reader.seekTo(at("three"));
    const next = other();
    void reader.replace(next);
    reader.play();
    next.make(0);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(status(reader)).toBe("playing");

    const again = other("w");
    void reader.replace(again);
    reader.stop();
    again.make(0);
    audio.resolveLoad("w0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });

  it("acts like load when nothing is loaded, or while an ordinary load is in progress", async () => {
    const { reader, document, audio } = setup();
    void reader.load(document);
    const next = other();
    void reader.replace(next);
    expect(next.needs).toEqual([0]);
    next.make(0);
    audio.resolveLoad("v0.wav");
    await flush();
    expect(status(reader)).toBe("stopped");
  });

  it("is overridden by a later ordinary load", async () => {
    const { reader, audio } = await loaded();
    reader.seekTo(at("three"));
    void reader.replace(other("v"));
    const fresh = other("w");
    fresh.make(0);
    void reader.load(fresh);
    audio.resolveLoad("w0.wav");
    await flush();
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: null });
  });
});

describe("unload", () => {
  it("returns to empty, cancels the document, pauses the audio and keeps the speed", async () => {
    const { reader, document, calls } = await playing();
    reader.setSpeed(1.5);
    calls();
    reader.unload();
    expect(reader.getState()).toEqual({
      status: "empty",
      document: null,
      currentWord: null,
      currentSentence: null,
      speed: 1.5,
      error: null,
    });
    expect(document.status()).toBe("cancelled");
    expect(calls()).toEqual(["pause"]);
  });

  it("makes a pending load stale and settles its promise", async () => {
    const { reader, document, audio } = setup();
    document.make(0);
    const done = reader.load(document);
    reader.unload();
    await done;
    audio.resolveLoad("p0.wav");
    await flush();
    expect(status(reader)).toBe("empty");
  });

  it("ignores the document's later changes and audio errors", async () => {
    const { reader, document, audio, states } = await loaded();
    reader.unload();
    states.length = 0;
    document.make(1);
    audio.emit({ type: "error", message: "late" });
    expect(states).toEqual([]);
  });

  it("doesn't touch the audio when already empty", () => {
    const { reader, calls } = setup();
    reader.unload();
    expect(calls()).toEqual([]);
  });
});

describe("subscribe and dispose", () => {
  it("doesn't call a new listener until something changes, and unsubscribes", async () => {
    const { reader } = await loaded();
    const seen: ReaderState[] = [];
    const unsubscribe = reader.subscribe((state) => seen.push(state));
    expect(seen).toEqual([]);
    reader.setSpeed(2);
    unsubscribe();
    reader.setSpeed(3);
    expect(seen.map((s) => s.speed)).toEqual([2]);
  });

  it("publishes frozen snapshots", async () => {
    const { reader } = await loaded();
    expect(Object.isFrozen(reader.getState())).toBe(true);
  });

  it("cancels the document, and ignores pending loads, events and commands after dispose", async () => {
    const { reader, document, audio, states, calls } = await loaded();
    document.make(1);
    reader.seekTo(at("Four"));
    reader.dispose();
    expect(document.status()).toBe("cancelled");
    calls();
    states.length = 0;
    audio.resolveLoad("p1.wav");
    await flush();
    reader.play();
    reader.seekTo(0);
    reader.setSpeed(2);
    audio.emit({ type: "playing" });
    expect(states).toEqual([]);
    expect(calls()).toEqual([]);
  });
});
```

- [ ] **Step 5: Run them to make sure they fail**

```bash
npx vitest run --root core src/reader/reader.test.ts
```

Expected: FAIL, `Tests  77 failed | 1 passed (78)`. The old Reader takes a timeline and audio, not a document.

- [ ] **Step 6: Replace the whole of `core/src/reader/reader.ts` with:**

```ts
import type { SpeechDocument, SpeechPiece } from "../speech/types";
import { wordAt } from "../timing/lookup";
import { nextSentence as nextSentenceStart, previousSentence as previousSentenceStart, RESTART_THRESHOLD } from "../timing/seek";
import type { AudioEvent, AudioPort, Reader, ReaderState, SentenceRange } from "./types";

const INITIAL: ReaderState = Object.freeze({
  status: "empty",
  document: null,
  currentWord: null,
  currentSentence: null,
  speed: 1,
  error: null,
});

/**
 * Where the Reader is going: the start of new speech (after load or replace), or a place in another
 * piece (a seek, a skip, the end of a piece). It lasts until that piece is made and its audio loaded.
 */
interface Target {
  /** Speakable offset to land on. */
  offset: number;
  /** Play once there. */
  play: boolean;
  /** Land at the beginning, "stopped" (a load, or a stop). */
  stopped: boolean;
  /** Land on the start of the sentence holding `offset` (going back a sentence), not the word at or after it. */
  sentence: boolean;
  /** "load" and "replace" show "loading"; "move" shows "buffering" until the piece is made. */
  kind: "load" | "replace" | "move";
}

function message(err: unknown): string {
  return err instanceof Error ? err.message || err.name : String(err);
}

/** Index of the first word in `piece` placed at or after speakable offset `offset`, or -1. */
function firstWordFrom(piece: SpeechPiece, offset: number): number {
  return piece.words.findIndex((word) => word.spoken !== null && word.spoken.start >= offset);
}

/** Index into `piece.sentenceStarts` of the sentence holding word `index`. */
function sentenceOf(piece: SpeechPiece, index: number): number {
  let sentence = 0;
  while (sentence + 1 < piece.sentenceStarts.length && piece.sentenceStarts[sentence + 1] <= index) sentence++;
  return sentence;
}

/** Index of the word starting the sentence that holds speakable offset `offset` in `piece`. */
function sentenceStartAt(piece: SpeechPiece, offset: number): number {
  let last = 0;
  piece.words.forEach((word, i) => {
    if (word.spoken && word.spoken.start <= offset) last = i;
  });
  return piece.sentenceStarts[sentenceOf(piece, last)] ?? -1; // -1: a piece with no words
}

/** Sentence `sentence` of `piece`, from its first word to its last placed word; null if none is placed. */
function sentenceRange(piece: SpeechPiece, sentence: number): SentenceRange | null {
  const words = piece.words.slice(piece.sentenceStarts[sentence], piece.sentenceStarts[sentence + 1]);
  const spoken = words.flatMap((w) => (w.spoken ? [w.spoken] : []));
  const source = words.flatMap((w) => (w.source ? [w.source] : []));
  if (spoken.length === 0) return null;
  return {
    spoken: { start: spoken[0].start, end: spoken[spoken.length - 1].end },
    source: source.length === 0 ? null : { start: source[0].start, end: source[source.length - 1].end },
  };
}

export function createReader(audio: AudioPort): Reader {
  let state = INITIAL;
  const listeners = new Set<(state: ReaderState) => void>();
  let document: SpeechDocument | null = null;
  let stopWatching = () => {};
  // Where the Reader is: `piece` while playable; else heading for `target`, waiting for its piece to be made or
  // (`landing`) for its audio to load. `held` is the piece the port still holds while waiting: it stays playable if
  // the target never comes. So: target ⇒ !piece, landing ⇒ target, held ⇒ target && !landing.
  /** The piece whose audio the port holds, ready to play; null while empty or moving. */
  let piece: SpeechPiece | null = null;
  /** Where the Reader is going, while it waits for that piece or loads its audio. */
  let target: Target | null = null;
  /** Whether the target's audio is loading. */
  let landing = false;
  let held: SpeechPiece | null = null;
  /** The piece last handed to `audio.preload`. */
  let preloaded: SpeechPiece | null = null;
  /** The piece and sentence index behind state.currentSentence, so ticks reuse the same object. */
  let shown: { piece: SpeechPiece; sentence: number } | null = null;
  /** Bumped by every move (moveTo), audio load, unload and dispose; an audio load whose id is no longer current is stale. */
  let loadId = 0;
  /** Resolves the promise of the pending load or replace. */
  let finishLoad: (() => void) | null = null;
  let disposed = false;

  function set(changes: Partial<ReaderState>): void {
    if (disposed) return; // getState() keeps the last snapshot
    const next = { ...state, ...changes };
    const keys = Object.keys(next) as (keyof ReaderState)[];
    if (keys.every((key) => next[key] === state[key])) return;
    state = Object.freeze(next);
    // Pass the live `state`: if a listener changes the Reader, every listener's last call still sees the latest one.
    for (const listener of [...listeners]) {
      if (listeners.has(listener)) listener(state); // skip one unsubscribed (or disposed) during this notification
    }
  }

  function finish(): void {
    const resolve = finishLoad;
    finishLoad = null;
    resolve?.();
  }

  /** Show word `index` of `at` (none for -1), with any other `changes`, in one snapshot. */
  function showWord(at: SpeechPiece, index: number, changes: Partial<ReaderState> = {}): void {
    if (index < 0) {
      shown = null;
      set({ ...changes, currentWord: null, currentSentence: null });
      return;
    }
    const sentence = sentenceOf(at, index);
    const same = shown?.piece === at && shown.sentence === sentence;
    shown = { piece: at, sentence };
    set({ ...changes, currentWord: at.words[index], currentSentence: same ? state.currentSentence : sentenceRange(at, sentence) });
  }

  /** Let go of the document: stop listening to it and cancel it (unless it's `keep`), and forget where we were. */
  function release(keep: SpeechDocument | null = null): void {
    stopWatching();
    stopWatching = () => {};
    if (document !== keep) document?.cancel();
    document = null;
    piece = null;
    target = null;
    landing = false;
    held = null;
    preloaded = null;
    shown = null;
  }

  function failToEmpty(error: string): void {
    release();
    finish(); // first: a listener may start a new load on the snapshot below, and that one isn't settled yet
    set({ status: "empty", document: null, currentWord: null, currentSentence: null, error });
  }

  function preloadNext(): void {
    const next = piece && document?.pieceAt(piece.end);
    if (next && next !== preloaded) {
      preloaded = next;
      audio.preload(next.audio);
    }
  }

  /** Play from where the port is; a failure that arrives after a newer load belongs to audio that is gone. */
  function startPlaying(): void {
    const id = loadId;
    audio.play().catch((err: unknown) => {
      if (id === loadId) set({ error: message(err) });
    });
  }

  /** Load `next`'s audio and land on the target there. */
  async function land(next: SpeechPiece): Promise<void> {
    const id = ++loadId;
    const pending = finishLoad;
    landing = true;
    piece = null;
    held = null; // loading drops whatever the port held
    preloaded = null; // and a port may let its preload go once a load is ready
    try {
      await audio.load(next.audio);
    } catch (err) {
      if (id === loadId) failToEmpty(message(err));
      return;
    }
    if (id !== loadId || !target) return;
    /** Whether a listener moved the Reader on during the last notification; a mere move still lets this load or replace settle. */
    const movedOn = () => {
      if (id === loadId) return false;
      if (finishLoad === pending) finish();
      return true;
    };
    const to = target;
    target = null;
    landing = false;
    piece = next;
    audio.setRate(state.speed);
    if (to.stopped) {
      shown = null;
      set({ status: "stopped", currentWord: null, currentSentence: null });
    } else {
      const index = to.sentence ? sentenceStartAt(next, to.offset) : firstWordFrom(next, to.offset);
      if (index >= 0) audio.seek(next.words[index].start);
      showWord(next, index, { status: to.play && state.status === "playing" ? "playing" : "paused" });
    }
    if (movedOn()) return;
    if (to.play && !to.stopped) startPlaying();
    finish();
    preloadNext();
  }

  /** Land on the target if its piece is made; fail if it never will be. */
  function settle(): void {
    if (!target || landing || !document) return;
    const found = document.pieceAt(target.offset);
    if (found) {
      void land(found);
      return;
    }
    if (document.status() === "making") return;
    const error = document.error() ?? "The speech was cancelled.";
    if (target.kind === "move") {
      target = null;
      piece = held; // still in the port: it plays and skips as before
      held = null;
      set({ status: "paused", error });
    } else {
      failToEmpty(error);
    }
  }

  function onDocumentChange(): void {
    if (target) settle();
    else preloadNext();
  }

  /** Head for `to`: land at once if its piece is made, else ask for it and wait. */
  function moveTo(to: Target): void {
    if (!document) return;
    target = to;
    landing = false;
    loadId++; // an audio load in progress is now stale
    held = piece ?? held;
    piece = null;
    if (!document.pieceAt(to.offset)) {
      audio.pause(); // the "paused" event this may fire changes nothing: there's a target
      document.need(to.offset);
      if (target !== to) return; // the document changed, and was settled, during need()
      if (to.kind === "move") {
        shown = null;
        set({
          status: to.stopped ? "stopped" : to.play ? "buffering" : "paused",
          currentWord: null,
          currentSentence: null,
        });
      }
    }
    settle();
  }

  function onEvent(event: AudioEvent): void {
    switch (event.type) {
      case "playing":
        if (target) audio.pause(); // e.g. a media key while waiting: nothing should play behind "buffering"
        else if (piece) set({ status: "playing" });
        break;
      case "paused":
        if (state.status === "playing" && piece && !target) set({ status: "paused" });
        break;
      case "ended":
        if (!piece || target || !document) break;
        if (piece.end >= document.textEnd) set({ status: "ended" });
        else moveTo({ offset: piece.end, play: true, stopped: false, sentence: false, kind: "move" });
        break;
      case "tick": {
        // Only while playing: an adapter may still tick briefly after a load or pause.
        if (state.status !== "playing" || !piece || target) break;
        const index = wordAt(piece.words, audio.currentTime());
        if (index >= 0) showWord(piece, index);
        break;
      }
      case "error":
        // Nothing loaded, or moving on: the error belongs to audio that is gone or being replaced.
        if (state.status === "empty" || target) break;
        set({ error: event.message, status: state.status === "playing" ? "paused" : state.status });
        break;
    }
  }
  const unsubscribe = audio.onEvent(onEvent);

  /** Take `next` as the document and head for `to` in it. */
  function begin(next: SpeechDocument, to: Target): Promise<void> {
    finish(); // the previous load or replace is superseded
    let mine = () => {};
    const done = new Promise<void>((resolve) => {
      mine = resolve;
      finishLoad = resolve;
    });
    release(next);
    document = next;
    stopWatching = next.onChange(onDocumentChange);
    shown = null;
    set({ status: "loading", document: next, currentWord: null, currentSentence: null, error: null });
    // A listener may have started something newer during that notification.
    if (finishLoad === mine) moveTo(to);
    return done;
  }

  function load(next: SpeechDocument): Promise<void> {
    if (disposed) return Promise.resolve();
    return begin(next, { offset: next.textStart, play: false, stopped: true, sentence: false, kind: "load" });
  }

  function replace(next: SpeechDocument): Promise<void> {
    if (disposed) return Promise.resolve();
    // A second replace before the first one landed returns to the first one's place.
    if (target?.kind === "replace") return begin(next, { ...target });
    // Nothing playable yet (empty, or an ordinary load in progress): there is no place to keep.
    if (state.status === "empty" || state.status === "loading") return load(next);
    const offset = target ? target.offset : placeOfCurrentWord();
    const play = target ? target.play : state.status === "playing";
    return begin(next, {
      offset: offset ?? next.textStart,
      play,
      stopped: target ? target.stopped : offset === null && !play,
      sentence: target?.sentence ?? false,
      kind: "replace",
    });
  }

  /** Speakable offset of the last placed word at or before the current one (its piece's start if none), or null. */
  function placeOfCurrentWord(): number | null {
    const word = state.currentWord;
    if (!piece || !word) return null;
    for (let i = piece.words.indexOf(word); i >= 0; i--) {
      const spoken = piece.words[i].spoken;
      if (spoken) return spoken.start;
    }
    return piece.start;
  }

  function play(): void {
    if (disposed || !document) return;
    if (target) {
      if (target.kind === "load") return;
      target.play = true;
      target.stopped = false;
      const waiting = state.status === "paused" || state.status === "stopped";
      if (waiting && target.kind === "move" && !document.pieceAt(target.offset)) {
        set({ status: "buffering" });
      }
      return;
    }
    if (!piece) return;
    if (state.status === "ended" && piece.start === document.textStart) {
      audio.seek(0);
      shown = null;
      set({ error: null, currentWord: null, currentSentence: null });
      startPlaying();
      return;
    }
    set({ error: null });
    if (state.status === "ended") {
      moveTo({ offset: document.textStart, play: true, stopped: false, sentence: false, kind: "move" });
      return;
    }
    startPlaying();
  }

  function pause(): void {
    if (disposed) return;
    if (target) {
      if (target.kind === "load") return;
      target.play = false;
      if (target.kind === "move" && (state.status === "buffering" || state.status === "playing")) {
        set({ status: "paused" });
      }
      return;
    }
    if (piece) audio.pause();
  }

  function stop(): void {
    if (disposed || !document) return;
    if (target && target.kind !== "move") {
      // During a replace: start the new speech stopped, at the beginning (still "loading" until it lands).
      if (target.kind === "replace") {
        moveTo({ ...target, offset: document.textStart, play: false, stopped: true, sentence: false });
      }
      return;
    }
    // Set "stopped" first so the "paused" event that follows doesn't overwrite it.
    shown = null;
    set({ status: "stopped", currentWord: null, currentSentence: null });
    if (piece && piece.start === document.textStart) {
      audio.pause();
      audio.seek(0);
      return;
    }
    audio.pause();
    moveTo({ offset: document.textStart, play: false, stopped: true, sentence: false, kind: "move" });
  }

  /** Jump to word `index` of the current piece; unless playing, the status becomes "paused". */
  function seekWithin(at: SpeechPiece, index: number): void {
    audio.seek(at.words[index].start);
    // "stopped" means at the beginning, and leaving "ended" here makes a later play() continue from the seek.
    showWord(at, index, { status: state.status === "playing" ? "playing" : "paused" });
  }

  function seekTo(offset: number): void {
    if (disposed || !document || state.status === "empty" || state.status === "loading") return;
    if (offset < document.textStart || offset >= document.textEnd) return;
    const playing = target ? target.play : state.status === "playing";
    if (piece && !target && offset >= piece.start && offset < piece.end) {
      const index = firstWordFrom(piece, offset);
      if (index >= 0) return seekWithin(piece, index);
      if (piece.end >= document.textEnd) return; // after the last word: nothing to land on
      offset = piece.end;
    }
    if (document.pieceAt(offset)) set({ status: playing ? "playing" : "paused" });
    moveTo({ offset, play: playing, stopped: false, sentence: false, kind: "move" });
  }

  function previousSentence(): void {
    if (disposed || !piece || target || !document) return;
    const time = audio.currentTime();
    const { words, sentenceStarts } = piece;
    const inFirst = sentenceStarts.length < 2 || words[sentenceStarts[1]].start > time;
    const nearStart = words.length === 0 || time - words[0].start <= RESTART_THRESHOLD;
    if (inFirst && nearStart && piece.start > document.textStart) {
      // Back to the last sentence of the piece before.
      moveTo({ offset: piece.start - 1, play: state.status === "playing", stopped: false, sentence: true, kind: "move" });
      return;
    }
    if (words.length > 0) seekWithin(piece, previousSentenceStart(sentenceStarts, words, time));
  }

  function nextSentence(): void {
    if (disposed || !piece || target || !document) return;
    const next = nextSentenceStart(piece.sentenceStarts, piece.words, audio.currentTime());
    if (next !== null) seekWithin(piece, next);
    else if (piece.end < document.textEnd) seekTo(piece.end);
  }

  function setSpeed(rate: number): void {
    if (!Number.isFinite(rate) || rate <= 0) throw new RangeError(`Speed must be a number above 0, got ${rate}.`);
    if (disposed) return;
    audio.setRate(rate);
    set({ speed: rate });
  }

  function unload(): void {
    if (disposed) return;
    const wasEmpty = state.status === "empty";
    loadId++; // a pending audio load is now stale
    release();
    finish(); // first: a listener may start a new load on the snapshot below
    if (!wasEmpty) audio.pause(); // with no piece, the "paused" event this fires changes nothing
    set({ status: "empty", document: null, currentWord: null, currentSentence: null, error: null });
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    loadId++;
    release();
    finish();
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
    load,
    replace,
    play,
    pause,
    stop,
    seekTo,
    previousSentence,
    nextSentence,
    setSpeed,
    unload,
    dispose,
  };
}
```

- [ ] **Step 7: Drop `prepareSpeech`, and export the new types**

```bash
git rm -q core/src/speech/prepare.ts core/src/speech/prepare.test.ts
```

In `core/src/index.ts`:

Edit 1 of 2. Replace:

```ts
} from "./timing/timeline";

// Reader: play one timeline's audio through an AudioPort and track the reading position.
export type { AudioEvent, AudioPort, AudioSource, Reader, ReaderState, ReaderStatus } from "./reader/types";
export { createReader } from "./reader/reader";

// Speech: turn source text into timed speech through a SpeechEngine, ready for a Reader.
export type {
  Speech,
```

with:

```ts
} from "./timing/timeline";

// Reader: play a speech document piece by piece through an AudioPort and track the reading position.
export type {
  AudioEvent,
  AudioPort,
  AudioSource,
  Reader,
  ReaderState,
  ReaderStatus,
  SentenceRange,
} from "./reader/types";
export { createReader } from "./reader/reader";

// Speech: turn source text into timed speech through a SpeechEngine, piece by piece, ready for a Reader.
export type {
  Speech,
```

Edit 2 of 2. Replace:

```ts
export { createSpeechDocument } from "./speech/document";
export { spokenOffsetOf } from "./text/speakable/map";
export type { PrepareOptions, PreparedSpeech } from "./speech/prepare";
export { prepareSpeech } from "./speech/prepare";
```

with:

```ts
export { createSpeechDocument } from "./speech/document";
export { spokenOffsetOf } from "./text/speakable/map";
```

- [ ] **Step 8: Run Core's tests and typecheck**

```bash
npx vitest run --root core src/reader
npm test -w core
npm run typecheck -w core
```

Expected:
- `Tests  89 passed (89)` for `src/reader`: 78 in `reader.test.ts`, plus `fakeAudio.test.ts`.
- Core `337 passed (337)`.
- Core's typecheck exits 0.

Don't run the root typecheck yet: the page still uses `prepareSpeech` and `seekToWord` until Task 5.

- [ ] **Step 9: Commit**

```bash
git add core/src/reader core/src/index.ts
git commit -m "feat(core): the Reader plays a speech document piece by piece"
```

---

### Task 5: The page reads in pieces

**Files:**
- Modify: `experiments/day3-timing/web/src/htmlAudio.ts`, `experiments/day3-timing/web/index.html`
- Replace: `experiments/day3-timing/web/src/main.ts` (whole file shown)

- [ ] **Step 1: Preload in the audio adapter**

In `experiments/day3-timing/web/src/htmlAudio.ts`:

Edit 1 of 3. Replace:

```ts
  /** Settles the in-flight load, if any, when a newer load replaces it. */
  let cancelLoad: (() => void) | null = null;

  const tick = () => {
```

with:

```ts
  /** Settles the in-flight load, if any, when a newer load replaces it. */
  let cancelLoad: (() => void) | null = null;
  /** Fetches the audio a preload() named, so its load() comes from the browser cache (the engine's audio never changes). */
  let warm: HTMLAudioElement | null = null;

  const tick = () => {
```

Edit 2 of 3. Replace:

```ts
          done();
          loaded = true;
          resolve();
        };
```

with:

```ts
          done();
          loaded = true;
          // Whatever was preloaded is in the cache, or not needed: let the hidden element go.
          warm?.removeAttribute("src");
          warm?.load();
          resolve();
        };
```

Edit 3 of 3. Replace:

```ts
        el.src = source;
      });
    },
    play() {
```

with:

```ts
        el.src = source;
      });
    },
    preload(source) {
      if (!warm) {
        warm = new Audio();
        warm.preload = "auto";
      }
      warm.src = source;
    },
    play() {
```

- [ ] **Step 2: Style the highlights**

In `experiments/day3-timing/web/index.html`:

Replace:

```html
        font-size: 1.5rem;
        white-space: pre-wrap;
      }
      #text span {
        border-radius: 4px;
        cursor: pointer;
        transition: background-color 60ms linear;
      }
      #text span:hover {
        text-decoration: underline dotted;
      }
      #text span.active {
        background: #ffe066;
      }
      #error {
```

with:

```html
        font-size: 1.5rem;
        white-space: pre-wrap;
        cursor: pointer;
      }
      /* The sentence is a faint grey, so the yellow word always stands out. */
      ::highlight(sentence) {
        background-color: #f1f3f5;
      }
      ::highlight(word) {
        background-color: #ffe066;
      }
      #error {
```

- [ ] **Step 3: Replace the whole of `experiments/day3-timing/web/src/main.ts` with:**

```ts
import {
  createReader,
  createSpeechDocument,
  type Range as TextRange,
  type SourceFormat,
  type SpeechDocument,
  spokenOffsetOf,
} from "@voisynk/core";
import { createHtmlAudio } from "./htmlAudio";
import { createHttpEngine } from "./httpEngine";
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
const yourText = el<HTMLTextAreaElement>("your-text");
const formatSelect = el<HTMLSelectElement>("format");
const readButton = el<HTMLButtonElement>("read");
const statusLine = el<HTMLParagraphElement>("status");

/** Speaks text through the local engine (adapters/speech/kokoro/server.py, via Vite's /api proxy). */
const engine = createHttpEngine();
/** Plays the speech and tracks the reading position; the page only starts speech, renders and forwards input. */
const reader = createReader(createHtmlAudio(audio));
/** Voice to select first, when the engine has it. */
const DEFAULT_VOICE = "af_heart";
/** Bumped by every new choice of text, so a slow voices request can't open an older choice. */
let requestId = 0;
/**
 * The current word and sentence, drawn over the text node without changing it. The CSS Custom Highlight API
 * (and caretPositionFromPoint, for clicks) need Chrome 128+, Firefox 140+ or Safari 18.2+.
 */
const wordMark = new Highlight();
const sentenceMark = new Highlight();
wordMark.priority = 1; // painted over the sentence: overlapping highlights otherwise stack in registration order
CSS.highlights.set("word", wordMark);
CSS.highlights.set("sentence", sentenceMark);
/** The word last clicked, highlighted while the Reader buffers toward it. */
let clicked: TextRange | null = null;

/** Something to read: its source text and how to read it. */
interface Choice {
  source: string;
  format: SourceFormat;
}

/** The sample texts, bundled at build time: "hello" → its text and format (Markdown for .md). */
const SAMPLES: Record<string, Choice> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../../inputs/*", { query: "?raw", import: "default", eager: true }),
  ).map(([path, source]) => {
    const file = path.slice(path.lastIndexOf("/") + 1);
    const name = file.slice(0, file.lastIndexOf("."));
    return [name, { source: source.trim(), format: file.endsWith(".md") ? "markdown" : "text" }];
  }),
);

/** The text last chosen (a sample or your text); a voice change speaks it again. */
let chosen: Choice | null = null;
/** The text the Reader holds, so a voice change keeps the place only within the same text. */
let opened: Choice | null = null;

function showError(message: string): void {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

function showStatus(message: string | null): void {
  statusLine.textContent = message ?? "";
  statusLine.hidden = message === null;
}

/** Show `text` as one plain text node: highlights and clicks address it by offset, so it never re-renders. */
function renderText(text: string): void {
  textBox.textContent = text;
  clicked = null;
  mark(wordMark, null);
  mark(sentenceMark, null);
}

/** Highlight source range `range` of the text (or nothing). */
function mark(highlight: Highlight, range: TextRange | null): void {
  highlight.clear();
  const node = textBox.firstChild;
  // Guarded, since this runs in a Reader listener, which must not throw: a range past the text is skipped.
  if (!range || !(node instanceof Text) || range.end > node.length) return;
  const dom = new Range();
  dom.setStart(node, range.start);
  dom.setEnd(node, range.end);
  highlight.add(dom);
}

/** The word (a run of non-spaces) around source offset `offset`, or null on a space. */
function wordAround(text: string, offset: number): TextRange | null {
  if (!/\S/.test(text[offset] ?? "")) return null;
  let start = offset;
  let end = offset;
  while (start > 0 && /\S/.test(text[start - 1])) start--;
  while (end < text.length && /\S/.test(text[end])) end++;
  return { start, end };
}

/** List the words placed so far that have no source range, and return how many there are. */
function listUnmapped(speech: SpeechDocument): number {
  const unmapped = speech.pieces().flatMap((piece) => piece.words.filter((w) => !w.source));
  // Placed in the speakable text only (e.g. a spoken symbol name), or not placed at all.
  const lines = unmapped.map((w) => `"${w.text}" (${w.spoken ? "inserted text" : "not placed"})`);
  const items = (lines.length > 0 ? lines : ["none"]).map((text) => {
    const item = document.createElement("li");
    item.textContent = text;
    return item;
  });
  unmappedList.replaceChildren(...items);
  return unmapped.length;
}

function togglePlay(): void {
  const { status } = reader.getState();
  if (status === "playing" || status === "buffering") reader.pause();
  else reader.play();
}

/** A readable message for anything thrown. */
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Milliseconds as "1.2s", for the console timing line. */
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** Clear the text from the screen. */
function clearView(): void {
  opened = null;
  renderText("");
  spokenBox.textContent = "";
  unmappedList.replaceChildren();
}

/** Unload the Reader and clear the text: nothing old stays playable or on screen. */
function clearText(): void {
  reader.unload();
  clearView();
}

/** Clear everything after something can't be read, and say why. */
function fail(error: string): void {
  clearText();
  showStatus(null);
  showError(error);
}

/** The voices request in flight, shared by every choice made while it runs. */
let voicesLoading: Promise<void> | null = null;

/** Fill the voice dropdown from the engine, once; rejects if the engine can't be reached. */
function loadVoices(): Promise<void> {
  if (voiceSelect.options.length > 0) return Promise.resolve();
  voicesLoading ??= engine
    .voices()
    .then((voices) => {
      if (voices.length === 0) throw new Error("The speech engine has no voices.");
      const first = voices.includes(DEFAULT_VOICE) ? DEFAULT_VOICE : voices[0];
      voiceSelect.replaceChildren(...voices.map((voice) => new Option(voiceLabel(voice), voice, false, voice === first)));
    })
    .finally(() => {
      voicesLoading = null;
    });
  return voicesLoading;
}

/** Log when `speech` first plays and when all of it is made (from `started`), and keep the unmapped list up to date. */
function watch(speech: SpeechDocument, voice: string, started: number): void {
  const stopReader = reader.subscribe((state) => {
    if (state.document === speech && state.status === "loading") return;
    if (state.document === speech) console.log(`first audio in ${seconds(performance.now() - started)} (${voice})`);
    stopReader();
  });
  const stopSpeech = speech.onChange(() => {
    // Cancelled (the Reader let go of it) or no longer the Reader's: stop following it.
    if (speech.status() === "cancelled" || reader.getState().document !== speech) return stopSpeech();
    const unmapped = listUnmapped(speech);
    if (speech.status() === "making") return;
    if (speech.status() === "done") {
      const words = speech.pieces().reduce((n, piece) => n + piece.words.length, 0);
      console.log(`all speech in ${seconds(performance.now() - started)} (${speech.pieces().length} pieces)`);
      console.log(`${words} timed words, ${unmapped} unmapped`);
    }
    stopSpeech();
  });
}

/**
 * Start speaking `choice` in `voice` and hand it to the Reader: `replace` (keeping the place) when the
 * Reader already holds this same text and `keepPlace` is set, otherwise `load` from the start.
 */
function open(choice: Choice, voice: string, keepPlace: boolean): void {
  errorBox.hidden = true;
  const sameText = keepPlace && opened?.source === choice.source && opened.format === choice.format;
  const started = performance.now(); // the document asks for its first piece as soon as it's made
  let speech: SpeechDocument;
  try {
    speech = createSpeechDocument(engine, choice.source, { voice, format: choice.format });
  } catch (err) {
    fail(message(err)); // "Nothing to read."
    return;
  }
  if (!sameText) {
    clearText();
    renderText(speech.speakable.source);
    spokenBox.textContent = speech.speakable.speakable;
    opened = choice;
  }
  void (sameText ? reader.replace(speech) : reader.load(speech));
  watch(speech, voice, started);
}

/** Read a new text from the start, in the selected voice (once the engine's voices are known). */
async function choose(choice: Choice): Promise<void> {
  chosen = choice;
  const id = ++requestId;
  errorBox.hidden = true;
  clearText();
  if (voiceSelect.options.length === 0) showStatus("Connecting to the speech engine…");
  try {
    await loadVoices();
  } catch (err) {
    if (id === requestId) fail(message(err));
    return;
  }
  if (id === requestId) open(choice, voiceSelect.value, false);
}

/** The Reader error on screen, if any, so it can be hidden again once the Reader clears it. */
let shownError: string | null = null;
reader.subscribe((state) => {
  if (state.currentWord) clicked = null;
  mark(wordMark, state.currentWord?.source ?? (state.status === "buffering" ? clicked : null));
  mark(sentenceMark, state.currentSentence?.source ?? null);
  playButton.textContent = state.status === "playing" || state.status === "buffering" ? "Pause" : "Play";
  if (state.status === "loading") showStatus("Generating speech…");
  else if (state.status === "buffering") showStatus("Buffering…");
  // "empty" without an error is the unload that starts a choice: keep "Connecting to the speech engine…" up.
  else if (state.status !== "empty" || state.error) showStatus(null);
  if (state.status === "empty" && state.error) clearView(); // the speech failed: nothing to read on screen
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
  if (window.getSelection()?.isCollapsed === false) return; // finishing a text selection, not a click
  const { document: speech, status: before } = reader.getState();
  if (!speech || before === "loading") return; // nothing to seek in yet
  const caret = document.caretPositionFromPoint(event.clientX, event.clientY);
  if (!caret || caret.offsetNode !== textBox.firstChild) return;
  const text = speech.speakable.source;
  // A click on a letter's right half puts the caret after it, so step back off a space onto the word.
  const at = caret.offset > 0 && !/\S/.test(text[caret.offset] ?? "") ? caret.offset - 1 : caret.offset;
  clicked = wordAround(text, at);
  // From the clicked word's start: seekTo lands on the first word at or after the offset.
  reader.seekTo(spokenOffsetOf(speech.speakable, clicked?.start ?? at));
  const { status } = reader.getState();
  if (status !== "playing" && status !== "buffering") reader.play(); // clicking a word means "read from here"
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
sampleSelect.addEventListener("change", () => void choose(SAMPLES[sampleSelect.value]));
readButton.addEventListener("click", () => {
  if (!yourText.value.trim()) {
    showError("Type or paste some text to read first.");
    return;
  }
  sampleSelect.selectedIndex = -1; // so picking any sample afterwards reads it, even the one shown before
  void choose({ source: yourText.value, format: formatSelect.value as SourceFormat });
});
voiceSelect.addEventListener("change", () => {
  if (chosen) open(chosen, voiceSelect.value, true);
});
const applyShowSpoken = () => {
  spokenBox.hidden = !showSpoken.checked;
};
showSpoken.addEventListener("change", applyShowSpoken);

applyShowSpoken();
applySpeed();
void choose(SAMPLES[sampleSelect.value]);
```

- [ ] **Step 4: Test, typecheck and build**

```bash
npm test
npm run typecheck
cd experiments/day3-timing/web
node --input-type=module -e '
import { build } from "vite";
await build({ logLevel: "warn", build: { outDir: "../out/.verify/vite-check", emptyOutDir: true } });
'
for s in "first audio in" "Buffering…" "caretPositionFromPoint"; do grep -l "$s" ../out/.verify/vite-check/assets/*.js >/dev/null && echo "bundled: $s"; done
cd ../../..
```

Expected:
- Core `337`, the experiment `2`, and the typecheck exits 0 for every workspace.
- The build prints at most a `[PLUGIN_TIMINGS]` notice, and then three `bundled:` lines.

- [ ] **Step 5: Commit**

```bash
git add experiments/day3-timing/web/src/htmlAudio.ts experiments/day3-timing/web/index.html experiments/day3-timing/web/src/main.ts
git commit -m "feat(day3): the page reads in pieces, with highlights and caret clicks"
```

---

### Task 6: Docs

**Files:**
- Modify: `TECHNICAL_DECISION.md`, `experiments/day3-timing/FINDINGS.md`, `README.md`, and two comments in `core/src/timing/types.ts`

- [ ] **Step 1: The decision note**

Append to the end of `TECHNICAL_DECISION.md`:

```markdown

---

# 21. Reading in Pieces (2026-10-17)

Whole-text synthesis made the listener wait about 15% of the audio length on the CPU (8–20 s for a long pasted text). Now Core reads a text **in pieces**: `createSpeechDocument` cuts the speakable text at sentence ends, makes the pieces in the background through the unchanged `SpeechEngine`, one request at a time, and the Reader plays them back to back.

- **Sizes:** a run's first piece is at most 100 characters, and each next one at most twice as long as the piece before (at least 100, at most 400). The first piece is about 7 s of audio, so it's ready in about a second even on the CPU, and each next piece is made faster than the one before it plays (up to about 2.4× speed on the CPU; a piece after a very short one, such as a heading, can buffer briefly). A seek into unmade text starts a new run there.
- **Why in Core, not in the engine:** any engine (Kokoro today, maybe ONNX later) gets it for free; each piece is an ordinary cached request, so rereads and voice switches reuse pieces; and cancelling is just not asking for the rest.
- **Joins:** each piece is its own WAV, preloaded through the browser cache, with a short gap at sentence ends. Inaudible joins (MediaSource with Opus or AAC) stay possible behind the same interfaces if listening says they're needed.

Measured on the development Mac, warm, all 7 samples with `af_heart`:

| | Before (whole text) | Now (first piece) |
| --- | --- | --- |
| CPU | 0.5–16 s before anything plays | 0.4–1.7 s (most about 1 s) |
| Apple GPU | 0.3–7 s | 0.2–0.7 s |

Every sample is complete: no more unmapped words than the whole-text reference, and the total audio length within 2% of it. CPU-only machines now start reading within about a second too; the GPU roughly halves that, and makes the whole text about twice as fast.

**Closed from §20:** long texts no longer hold the engine for minutes: each request is one piece of at most 400 characters, so a new text or voice waits for one piece at most.

**Still open:**
- An engine idle for a few minutes answers its next request 1–2 s slower on the CPU (the OS reclaims the idle process's memory). A keep-warm, or a re-warm when the page opens, would hide it.
- A piece in flight can't be cancelled inside the engine: a new text or voice can wait behind it for up to about 5 s on the CPU (the 400-character cap bounds it).
```

- [ ] **Step 2: Findings §7g, two gaps closed in §7f, and a §8 bullet**

In `experiments/day3-timing/FINDINGS.md`:

Edit 1 of 2. Replace:

```markdown
**Known gaps:**
- The wait grows with length (about 15% of the audio duration on the CPU, 6–11% on the Apple GPU); there's no streaming or first-chunk playback yet. That's the next sub-project, designed CPU-first.
- The engine process dies if espeak hits a fatal error.
- The cache has no size limit.
- A superseded request can't be cancelled: a long synthesis keeps the engine busy even after the page has moved on.
- Requests queue: the engine synthesizes one at a time, so choosing a long text and then a short one makes the short one wait (the long one is cached for later).
- The page has no request timeout: a hung engine leaves "Generating speech…" up until another choice.
- Building the timeline grows faster than linearly on very large texts (about 15 s for 200,000 words). That's small next to synthesis time today, but worth fixing before chunked synthesis.

## 8. Changes to TECHNICAL_DECISION.md
```

with:

```markdown
**Known gaps:**
- The wait grows with length (about 15% of the audio duration on the CPU, 6–11% on the Apple GPU); there's no streaming or first-chunk playback yet. That's the next sub-project, designed CPU-first. **Closed (2026-10-17):** the page now reads in pieces, so reading starts after the first piece (§7g).
- The engine process dies if espeak hits a fatal error.
- The cache has no size limit.
- A superseded request can't be cancelled: a long synthesis keeps the engine busy even after the page has moved on. **Partly closed (2026-10-17):** a request is now one piece, so a superseded text costs at most the piece in flight (about 5 s on the CPU) (§7g).
- Requests queue: the engine synthesizes one at a time, so choosing a long text and then a short one makes the short one wait (the long one is cached for later). **Partly closed (2026-10-17):** the wait is now one piece at most (§7g).
- The page has no request timeout: a hung engine leaves "Generating speech…" up until another choice.
- Building the timeline grows faster than linearly on very large texts (about 15 s for 200,000 words). That's small next to synthesis time today, but worth fixing before chunked synthesis. **Closed (2026-10-17):** placement now consults only each piece's own segments, so its cost grows with the piece (§7g).

## 7g. Fast first audio

Spec: `docs/superpowers/specs/2026-10-17-fast-first-audio-design.md`.

**How it works:** Core cuts the speakable text into pieces at sentence ends (a run starts at 100 characters at most, and each next piece may be twice the one before, up to 400) and makes them in the background through the unchanged engine, one request at a time. The Reader starts as soon as the first piece is made, plays the pieces back to back, and shows "buffering" when it reaches text that isn't made yet. A click on unmade text makes that sentence next.

**Results** (warm engine, fresh cache, all 7 samples with `af_heart`):

| Sample | First audio, CPU | First audio, Apple GPU | Pieces |
| --- | --- | --- | --- |
| hello | 0.55 s | 0.42 s | 1 |
| messy | 1.69 s | 0.71 s | 2 |
| long | 1.13 s | 0.42 s | 6 |
| code | 0.44 s | 0.20 s | 7 |
| complex | 0.55 s | 0.30 s | 9 |
| blocks | 1.05 s | 0.42 s | 4 |
| readme | 0.99 s | 0.50 s | 4 |

- **Complete:** every sample has no more unmapped words than the whole-text reference (all zero), and its total audio is within 2% of the reference's length. Word timings differ slightly from the reference, because sentences are synthesized separately.
- **The GPU roughly halves the first piece's time,** and makes the whole text about twice as soon (complex: 10 s instead of 18.5 s). An earlier prototype run measured 0.8–1.8 s on the GPU; the first piece is the same size in both, so that difference was most likely the engine's warm-up or idle state.
- **messy is the slowest start:** its first sentence is 92 characters of speakable text that speak for 9 s ("$5" → "five dollars", "3.14" → "three point one four").

**Pitfalls found:**
- An engine idle for a few minutes answers its next request slower on the CPU: 1.2 s instead of 0.5 s after 4 minutes, 2.4 s after 7. The OS reclaims the idle process's memory.

**Known gaps:**
- The idle slowdown above: a keep-warm, or a re-warm when the page opens, would hide it.
- A piece in flight can't be cancelled inside the engine, so a new text or voice can wait behind it for up to about 5 s on the CPU.
- While buffering after a click, the page highlights the clicked word itself; the Reader has no word to report until the piece is made.

## 8. Changes to TECHNICAL_DECISION.md
```

Edit 2 of 2. Replace:

```markdown
  - **Done (2026-10-13):** the speakable layer and sentences now live in `core/src/text/`, and word mapping, lookup and seeking in `core/src/timing/`, as the `@voisynk/core` package. The page uses Core's `buildTimeline` facade. The speakable output for all 7 inputs is byte-identical, and the word ranges for all 42 sample × voice files are identical.
- **§10–§12 (reading state, playback controls, events):** built as Core's Reader (`core/src/reader/`, 2026-10-14). The page drives all playback through it, via an `<audio>` adapter (`web/src/htmlAudio.ts`). One change from §12: UIs observe **state snapshots** (`getState`/`subscribe`) instead of named events such as `wordChanged`. A word change is a new snapshot whose `currentWord` differs. Known gap: the Reader has no unload command, so after a sample fails to load, the previous audio stays loaded (stopped) behind the error. Play, Space and ←/→ then still play that hidden sample, and the page's error stays on screen. **Closed (2026-10-16):** the page now calls `reader.unload()` before each new text and after any failure (§7f).
- **Speech engine (2026-10-15):** Kokoro runs as a local Python HTTP engine behind Core's `SpeechEngine`, with lazy loading, a disk cache and an optional idle exit. See TECHNICAL_DECISION.md §20 for the numbers, and for the packaging decision (frozen Python sidecar or ONNX) that is still open.
```

with:

```markdown
  - **Done (2026-10-13):** the speakable layer and sentences now live in `core/src/text/`, and word mapping, lookup and seeking in `core/src/timing/`, as the `@voisynk/core` package. The page uses Core's `buildTimeline` facade. The speakable output for all 7 inputs is byte-identical, and the word ranges for all 42 sample × voice files are identical.
- **§10–§12 (reading state, playback controls, events):** built as Core's Reader (`core/src/reader/`, 2026-10-14). The page drives all playback through it, via an `<audio>` adapter (`web/src/htmlAudio.ts`). One change from §12: UIs observe **state snapshots** (`getState`/`subscribe`) instead of named events such as `wordChanged`. A word change is a new snapshot whose `currentWord` differs. Known gap: the Reader has no unload command, so after a sample fails to load, the previous audio stays loaded (stopped) behind the error. Play, Space and ←/→ then still play that hidden sample, and the page's error stays on screen. **Closed (2026-10-16):** the page now calls `reader.unload()` before each new text and after any failure (§7f).
- **Reading in pieces (2026-10-17):** Core cuts text into pieces and the Reader starts after the first one, so first audio takes about a second instead of 8–20 s. See TECHNICAL_DECISION.md §21.
- **Speech engine (2026-10-15):** Kokoro runs as a local Python HTTP engine behind Core's `SpeechEngine`, with lazy loading, a disk cache and an optional idle exit. See TECHNICAL_DECISION.md §20 for the numbers, and for the packaging decision (frozen Python sidecar or ONNX) that is still open.
```

- [ ] **Step 3: The README and two stale comments**

In `README.md`:

Replace:

```markdown
| Folder | What it is |
| --- | --- |
| `core/` | `@voisynk/core`: speakable text, sentences and word timing with a `Timeline` API, and a `Reader` for playback state that drives audio through an `AudioPort`. TypeScript, no DOM or Node. |
| `adapters/speech/kokoro/` | The Kokoro speech engine: a local Python HTTP server behind Core's `SpeechEngine`. |
| `experiments/day3-timing/` | The Day 3 experiment: Kokoro speech generation (`speech/`) and a test page (`web/`) that uses Core. See its [FINDINGS.md](experiments/day3-timing/FINDINGS.md). |
```

with:

```markdown
| Folder | What it is |
| --- | --- |
| `core/` | `@voisynk/core`: speakable text, sentences and word timing; speech documents made piece by piece through a `SpeechEngine`; and a `Reader` that plays them, driving audio through an `AudioPort`. TypeScript, no DOM or Node. |
| `adapters/speech/kokoro/` | The Kokoro speech engine: a local Python HTTP server behind Core's `SpeechEngine`. |
| `experiments/day3-timing/` | The Day 3 experiment: Kokoro speech generation (`speech/`) and a test page (`web/`) that uses Core. See its [FINDINGS.md](experiments/day3-timing/FINDINGS.md). |
```

In `core/src/timing/types.ts`:

Edit 1 of 2. Replace:

```ts
import type { Range, TimedWord } from "../words";

/** What Core needs from any speech engine: the exact text it spoke (buildTimeline tolerates surrounding whitespace) and the timed words. */
export interface SpeechTiming {
  text: string;
```

with:

```ts
import type { Range, TimedWord } from "../words";

/** What Core needs from any speech engine: the exact text it spoke (placement tolerates surrounding whitespace) and the timed words. */
export interface SpeechTiming {
  text: string;
```

Edit 2 of 2. Replace:

```ts
}

/** Everything needed to follow one piece of speech through its text. */
export interface Timeline {
  speakable: SpeakableText;
```

with:

```ts
}

/** Everything needed to follow one whole-text speech through its text (buildTimeline). Speech documents use SpeechPiece instead. */
export interface Timeline {
  speakable: SpeakableText;
```

- [ ] **Step 4: Commit**

```bash
npm run typecheck
git add TECHNICAL_DECISION.md experiments/day3-timing/FINDINGS.md README.md core/src/timing/types.ts
git commit -m "docs: reading in pieces: decision note and findings"
```

---

### Task 7: Verify with the real engine, and listen

Nothing in this task is committed.

- [ ] **Step 1: Everything passes**

```bash
npm test
npm run typecheck
(cd adapters/speech/kokoro && uv run python -m unittest 2>&1 | tail -1)
```

Expected: Core `337`, the experiment `2`, the typecheck exits 0, and the engine's `OK` (32 tests). The first `uv run` in this worktree creates its Python environment.

- [ ] **Step 2: The verification script**

Create `experiments/day3-timing/out/.verify/first_audio.mts` (gitignored):

```ts
// Reads every sample through Core's speech document and the live engine, and compares with the
// whole-text reference. Run from the repo root: npx tsx experiments/day3-timing/out/.verify/first_audio.mts [port]
import { existsSync, readFileSync, statSync } from "node:fs";
import { buildTimeline, createSpeechDocument, type SpeechDocument, type SpeechEngine, toSpeakable } from "@voisynk/core";

const PORT = process.argv[2] ?? "8787";
const ENGINE = `http://127.0.0.1:${PORT}`;
const DAY3 = "experiments/day3-timing";
const VOICE = "af_heart";
const SAMPLES = ["hello", "messy", "long", "code", "complex", "blocks", "readme"];

const engine: SpeechEngine = {
  voices: async () => (await fetch(`${ENGINE}/api/voices`)).json(),
  async synthesize(request) {
    const response = await fetch(`${ENGINE}/api/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    return { timing: { text: body.text, words: body.words }, audio: `${ENGINE}${body.audio}` };
  },
};

/** Seconds of audio in a 24 kHz 16-bit mono WAV of `bytes` bytes (44-byte header). */
const seconds = (bytes: number) => (bytes - 44) / 48_000;

/** Resolves once `speech` has a piece, and once it is done (or stopped). */
function whenReady(speech: SpeechDocument): { first: Promise<number>; all: Promise<number> } {
  const started = performance.now();
  let first: (ms: number) => void = () => {};
  let all: (ms: number) => void = () => {};
  const result = { first: new Promise<number>((r) => (first = r)), all: new Promise<number>((r) => (all = r)) };
  speech.onChange(() => {
    if (speech.pieces().length > 0) first(performance.now() - started);
    if (speech.status() !== "making") all(performance.now() - started);
  });
  return result;
}

let ok = true;
for (const name of SAMPLES) {
  const file = existsSync(`${DAY3}/inputs/${name}.md`) ? `${name}.md` : `${name}.txt`;
  const source = readFileSync(`${DAY3}/inputs/${file}`, "utf8").trim();
  const format = file.endsWith(".md") ? "markdown" : "text";
  const speech = createSpeechDocument(engine, source, { voice: VOICE, format });
  const { first, all } = whenReady(speech);
  const firstMs = await first;
  const allMs = await all;
  if (speech.status() !== "done") throw new Error(`${name}: ${speech.error()}`);

  const words = speech.pieces().flatMap((p) => p.words);
  const unmapped = words.filter((w) => !w.source).length;
  let length = 0;
  for (const piece of speech.pieces()) length += seconds(Number((await fetch(piece.audio)).headers.get("content-length")));

  const reference = JSON.parse(readFileSync(`${DAY3}/out/${name}.${VOICE}.json`, "utf8"));
  const whole = buildTimeline(toSpeakable(source, { format }), reference);
  const referenceUnmapped = whole.words.filter((w) => !w.source).length;
  const referenceLength = seconds(statSync(`${DAY3}/out/${name}.${VOICE}.wav`).size);
  const lengthOff = Math.abs(length / referenceLength - 1);
  const good = unmapped <= referenceUnmapped && lengthOff <= 0.1;
  ok &&= good;
  console.log(
    `${name.padEnd(8)} first audio ${(firstMs / 1000).toFixed(2)}s · all ${(allMs / 1000).toFixed(1)}s in ` +
      `${speech.pieces().length} pieces · unmapped ${unmapped} (reference ${referenceUnmapped}) · ` +
      `${length.toFixed(1)}s of audio (reference ${referenceLength.toFixed(1)}s, ${(lengthOff * 100).toFixed(0)}% off) · ${good ? "ok" : "CHECK"}`,
  );
}
console.log(ok ? "all samples complete" : "SOME SAMPLES NEED A LOOK");
```

- [ ] **Step 3: On the CPU**

Start the engine on the CPU with a fresh cache, in the background with its log in a file:

```bash
cd adapters/speech/kokoro
uv run server.py --port 8799 --device cpu --cache-dir ../../../experiments/day3-timing/out/.verify/cache-cpu > ../../../experiments/day3-timing/out/.verify/engine-cpu.log 2>&1 &
cd ../../..
```

Wait until the log shows `warm-up done in …s` (about 15 s; longer on the environment's first start), then:

```bash
npx tsx experiments/day3-timing/out/.verify/first_audio.mts 8799
```

Expected:
- One line per sample, each ending `ok`, then `all samples complete`.
- `first audio` is about 1 s or less for most samples, and under about 2.5 s for all (0.4–1.7 s in the prototype). `messy` is slowest, because its first sentence speaks for 9 s.
- `unmapped 0 (reference 0)` throughout, and each sample's audio length within 2% of the reference.

The first sample can be slower if the engine sat idle for minutes: FINDINGS §7g. Then stop the engine:

```bash
pkill -f "server.py --port 8799"
```

- [ ] **Step 4: On the default device**

The same with the engine on its default device (the Apple GPU on a Mac):

```bash
cd adapters/speech/kokoro
uv run server.py --port 8800 --cache-dir ../../../experiments/day3-timing/out/.verify/cache-gpu > ../../../experiments/day3-timing/out/.verify/engine-gpu.log 2>&1 &
cd ../../..
```

After `warm-up done`:

```bash
npx tsx experiments/day3-timing/out/.verify/first_audio.mts 8800
pkill -f "server.py --port 8800"
```

Expected: the same checks pass. `first audio` is shorter than on the CPU (0.2–0.7 s in the prototype), and so is `all`.

- [ ] **Step 5: The user listens (manual)**

Start the engine (`cd adapters/speech/kokoro && uv run server.py`) and the page (`npm run dev -w experiments/day3-timing/web`). Ask the user to check in Chrome:
- **First audio:**
  - Paste a long text and press "Read your text", then Play. It starts in about a second.
  - The console shows `first audio in …` and later `all speech in … (N pieces)`.
- **Joins:** listen across several pieces. The pause at a join should sound like an ordinary sentence end.
- **Click far ahead** right after pressing Read: the clicked word is highlighted, "Buffering…" shows briefly, and reading continues from that exact word.
- **Voice switch mid-text:** the place is kept, and speech comes back in about a second.
- **Sentence skips (⏮ ⏭ ← →) across pieces,** both ways.
- **Stop, replay after the end, and speed** (1.5× on the CPU should keep up).
- **Engine stopped mid-text:** stop the engine while a long text plays. The made pieces still play, then the error appears.

If anything differs, stop and debug with superpowers:systematic-debugging.
